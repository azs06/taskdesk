package dev.taskdesk.mobile

import dev.taskdesk.mobile.api.ArgRow
import dev.taskdesk.mobile.api.ChatEvent
import dev.taskdesk.mobile.api.RowLabel
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.contentOrNull
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** The chat's steps (ToolGroups.kt): every case of shared/feed/toolgroup.cases.json (the same cases shared/feed/toolgroup.test.ts and
 *  ios/TaskdeskTests/ToolStepsTests.swift run), labels in the app's language, tool events as the phone listener sends them. */
class ToolGroupsTest {
    private val english: ToolTr = { k, v -> translate(Lang.EN, k, emptyMap(), *v.toList().toTypedArray()) }
    private val german: Map<String, String> by lazy {
        val dir = listOf(File("src/main/assets/i18n"), File("app/src/main/assets/i18n")).first { it.isDirectory }
        dir.listFiles { f -> f.name.startsWith("de-") && f.name.endsWith(".json") }!!.flatMap { I18n.parse(it.readText()).entries }.associate { it.key to it.value }
    }
    private val de: ToolTr = { k, v -> translate(Lang.DE, k, german, *v.toList().toTypedArray()) }

    @Test
    fun everyCase() {
        val text = javaClass.classLoader!!.getResource("toolgroup.cases.json")!!.readText()
        val cases = Json.parseToJsonElement(text).jsonObject["cases"]!!.jsonArray
        assertTrue(cases.size >= 10)
        for (c in cases) {
            val o = c.jsonObject
            val steps = o["steps"]!!.jsonArray.map { s ->
                val x = s.jsonObject
                fun str(k: String) = x[k]?.jsonPrimitive?.contentOrNull
                ToolGroups.Step(str("act"), str("labelKey"), x["source"]?.jsonObject?.get("name")?.jsonPrimitive?.contentOrNull, str("ran"))
            }
            assertEquals(o["name"]!!.jsonPrimitive.content, o["en"]!!.jsonPrimitive.content, ToolGroups.text(steps, Lang.EN, english))
        }
    }

    /** shared/items/toolargs.cases.json: the lines of an opened step from the rows the server sends. */
    @Test
    fun argLines() {
        val text = javaClass.classLoader!!.getResource("toolargs.cases.json")!!.readText()
        val json = Json { ignoreUnknownKeys = true }
        val cases = Json.parseToJsonElement(text).jsonObject["cases"]!!.jsonArray
        assertTrue(cases.size >= 6)
        for (c in cases) {
            val o = c.jsonObject
            val rows = json.decodeFromJsonElement(ListSerializer(ArgRow.serializer()), o["rows"]!!)
            val want = o["en"]!!.jsonArray.map { it.jsonPrimitive.content }
            assertEquals(o["name"]!!.jsonPrimitive.content, want, rows.map { ToolGroups.rowLine(it, english) })
        }
        val typed = ArgRow("2", "Typed “München”", 1, RowLabel("Typed “{text}”", mapOf("text" to "München")))
        assertEquals("„München“ getippt", ToolGroups.rowText(typed, de))
    }

    @Test
    fun germanKeepsNouns() {
        val steps = listOf(ToolGroups.Step("read", "Read {file}"), ToolGroups.Step("read", "Read {file}"), ToolGroups.Step("command", "Ran {command}"), ToolGroups.Step("agent"))
        assertEquals("2 Dateien gelesen, Befehl ausgeführt und 1 mehr", ToolGroups.text(steps, Lang.DE, de))
    }

    @Test
    fun everyGroupWordHasGerman() {
        val keys = ToolGroups.WORDS.values.flatMap { listOf(it.first, it.second) } + ToolGroups.MORE_KEY + ToolGroups.SOURCE_KEY + listOf("Running…", "(no output)", "A step failed", "Typed “{text}”", "Used the computer")
        for (k in keys) assertTrue("German for $k", german.containsKey(k))
    }

    /** Tool events as server/mobile.ts slimEvents sends them: the item model, short args, the command and the output. */
    @Test
    fun decodeAndLabel() {
        val json = """[{"id":"a","at":1,"kind":"tool","name":"mcp__cua_mac__run_steps","summary":"","act":"computer","label":"Clicked “Save” and 2 more steps","labelKey":"{sub} and {n} more steps","labelVars":{"n":"2"},"labelSub":{"key":"Clicked “{target}”","vars":{"target":"Save"}},"icon":"monitor","source":{"name":"Computer"},"kv":[{"k":"steps","v":""},{"k":"1","v":"Clicked “Save”","d":1,"label":{"key":"Clicked “{target}”","vars":{"target":"Save"}}}],"running":true},{"id":"b","at":2,"kind":"tool","name":"Bash","summary":"ls","act":"command","label":"Ran ls","labelKey":"Ran {command}","labelVars":{"command":"ls"},"icon":"terminal","kv":[{"k":"description","v":"List"}],"cmd":"ls","result":"a\nb","isError":true,"added":2,"removed":1},{"id":"c","at":3,"kind":"tool","name":"Read","summary":"/a/b.ts"},{"id":"d","at":4,"kind":"command","command":"pwd","where":"mac","exitCode":null}]"""
        val events = Json { ignoreUnknownKeys = true }.decodeFromString<List<ChatEvent>>(json)
        assertEquals("Clicked “Save” and 2 more steps", ToolGroups.label(events[0], english))
        assertEquals("„Save“ geklickt und 2 weitere Schritte", ToolGroups.label(events[0], de))
        assertEquals("Computer", events[0].source?.name)
        assertTrue(ToolGroups.running(events[0]))
        assertEquals(ArgRow("description", "List"), events[1].kv?.first())
        assertEquals(listOf("steps", "  1  Clicked “Save”"), events[0].kv!!.map { ToolGroups.rowLine(it, english) })
        assertEquals("ls", events[1].cmd)
        assertTrue(ToolGroups.failed(events[1]))
        assertFalse(ToolGroups.running(events[1]))
        assertEquals(2, events[1].added)
        assertEquals("an old server: the summary", "/a/b.ts", ToolGroups.label(events[2], english))
        assertEquals("computer", ToolGroups.kind(ToolGroups.step(events[0])))
        assertEquals("command", ToolGroups.kind(ToolGroups.step(events[1])))
        assertEquals("tool", ToolGroups.kind(ToolGroups.step(events[2])))
        assertEquals("mac", ToolGroups.kind(ToolGroups.step(events[3])))
        assertTrue(ToolGroups.running(events[3]))
    }

    @Test
    fun runsGroupToolsAndCommandsInARow() {
        fun ev(id: String, kind: String) = ChatEvent(id = id, kind = kind)
        val rows = listOf(ev("u", "user"), ev("t1", "tool"), ev("t2", "tool"), ev("c", "command"), ev("a", "assistant"), ev("t3", "tool"))
        val runs = ToolGroups.runs(rows)
        assertEquals(listOf("t1", "t3"), runs.keys.toList())
        assertEquals(listOf("t1", "t2", "c"), runs["t1"]!!.map { it.id })
        assertEquals(listOf("u", "t1", "a", "t3"), ToolGroups.collapse(rows, runs).map { it.id })
        assertTrue(ToolGroups.runs(emptyList()).isEmpty())
    }
}
