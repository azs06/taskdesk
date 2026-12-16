package dev.taskdesk.mobile

import dev.taskdesk.mobile.api.ChatEvent
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** The orchestrator's notes, the person's commands and compactions (web/stepnote.ts): every case of
 *  shared/items/stepnote.cases.json (the same cases shared/items/stepnote.test.ts and ios/TaskdeskTests/StepNoteTests.swift run), the line
 *  in English and German from the server's item, and which of them join a step group. */
class StepNoteTest {
    private val english: ToolTr = { k, v -> translate(Lang.EN, k, emptyMap(), *v.toList().toTypedArray()) }
    private val german: Map<String, String> by lazy {
        val dir = listOf(File("src/main/assets/i18n"), File("app/src/main/assets/i18n")).first { it.isDirectory }
        dir.listFiles { f -> f.name.startsWith("de-") && f.name.endsWith(".json") }!!.flatMap { I18n.parse(it.readText()).entries }.associate { it.key to it.value }
    }
    private val de: ToolTr = { k, v -> translate(Lang.DE, k, german, *v.toList().toTypedArray()) }
    private val json = Json { ignoreUnknownKeys = true }

    private fun line(e: ChatEvent, t: ToolTr): String {
        val l = ToolGroups.label(e, t)
        return ToolGroups.sizeText(e, t)?.let { "$l · $it" } ?: l
    }

    @Test
    fun everyCase() {
        val text = javaClass.classLoader!!.getResource("stepnote.cases.json")!!.readText()
        val cases = Json.parseToJsonElement(text).jsonObject["cases"]!!.jsonArray
        assertTrue(cases.size >= 10)
        for (c in cases) {
            val o = c.jsonObject
            val name = o["name"]!!.jsonPrimitive.content
            val ev = JsonObject(mapOf<String, JsonElement>("id" to JsonPrimitive("n"), "at" to JsonPrimitive(1)) + o["ev"]!!.jsonObject + o["item"]!!.jsonObject)
            val e = json.decodeFromJsonElement(ChatEvent.serializer(), ev)
            assertEquals(name, o["en"]!!.jsonPrimitive.content, line(e, english))
            assertEquals(name, o["de"]!!.jsonPrimitive.content, line(e, de))
            assertEquals(name, e.kind != "compact", ToolGroups.isStep(e))
        }
    }

    /** An older server sends no item: the orchestrator's note by its action, a command by its label. */
    @Test
    fun olderServer() {
        val o = ChatEvent(id = "o", at = 1.0, kind = "orchestrator", action = "answer")
        assertEquals("Orchestrator answered for you", ToolGroups.label(o, english))
        assertEquals(ToolGroups.Step(act = "orchestrator"), ToolGroups.step(o))
        val c = ChatEvent(id = "c", at = 1.0, kind = "command", label = "Run the tests", where = "mac")
        assertEquals("Run the tests", ToolGroups.label(c, english))
        assertEquals(ToolGroups.Step(ran = "mac"), ToolGroups.step(c))
    }

    /** Orchestrator notes join the run of steps around them; a compaction ends it. */
    @Test
    fun notesJoinTheRun() {
        val rows = listOf(
            ChatEvent(id = "t", kind = "tool", name = "Read"),
            ChatEvent(id = "o", kind = "orchestrator", action = "continue"),
            ChatEvent(id = "c", kind = "command", label = "x"),
            ChatEvent(id = "k", kind = "compact"),
            ChatEvent(id = "t2", kind = "tool", name = "Edit"),
        )
        assertEquals(mapOf("t" to listOf("t", "o", "c"), "t2" to listOf("t2")), ToolGroups.runs(rows).mapValues { (_, v) -> v.map { it.id } })
    }
}
