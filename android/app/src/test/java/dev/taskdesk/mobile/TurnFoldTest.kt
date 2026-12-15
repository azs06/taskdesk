package dev.taskdesk.mobile

import dev.taskdesk.mobile.api.ChatEvent
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** The turn fold ("Steps in the chat", TurnFold.kt): every case of shared/feed/turnfold.cases.json (the same cases
 *  shared/feed/turnfold.test.ts and ios/TaskdeskTests/TurnFoldTests.swift run), the label in German, the chat's rows. */
class TurnFoldTest {
    private val english: ToolTr = { k, v -> translate(Lang.EN, k, emptyMap(), *v.toList().toTypedArray()) }
    private val german: Map<String, String> by lazy {
        val dir = listOf(File("src/main/assets/i18n"), File("app/src/main/assets/i18n")).first { it.isDirectory }
        dir.listFiles { f -> f.name.startsWith("de-") && f.name.endsWith(".json") }!!.flatMap { I18n.parse(it.readText()).entries }.associate { it.key to it.value }
    }
    private val de: ToolTr = { k, v -> translate(Lang.DE, k, german, *v.toList().toTypedArray()) }
    private val json = Json { ignoreUnknownKeys = true }

    @Test
    fun everyCase() {
        val text = javaClass.classLoader!!.getResource("turnfold.cases.json")!!.readText()
        val cases = Json.parseToJsonElement(text).jsonObject["cases"]!!.jsonArray
        assertTrue(cases.size >= 25)
        for (c in cases) {
            val o = c.jsonObject
            val rows = json.decodeFromJsonElement(ListSerializer(TurnFold.Row.serializer()), o["rows"]!!)
            val mode = TurnFold.Mode.of(o["mode"]!!.jsonPrimitive.content)!!
            val got = TurnFold.fold(rows, mode, o["live"]?.jsonPrimitive?.booleanOrNull ?: false, o["liveSince"]?.jsonPrimitive?.doubleOrNull).map {
                when (it) {
                    is TurnFold.Out.One -> rows[it.i].id
                    is TurnFold.Out.Fold -> "[" + TurnFold.label(it.ms, it.stopped, english) + ": " + it.rows.joinToString(" ") { i -> rows[i].id } + "]"
                }
            }
            val want = o["want"]!!.jsonArray.map { it.jsonPrimitive.content }
            assertEquals(o["name"]!!.jsonPrimitive.content, want, got)
        }
    }

    /** Which agent texts stay visible on the way (TurnFold.substantive), the same list as the web and iOS. */
    @Test
    fun substantive() {
        val text = javaClass.classLoader!!.getResource("turnfold.cases.json")!!.readText()
        val list = Json.parseToJsonElement(text).jsonObject["substantive"]!!.jsonArray
        assertTrue(list.size >= 20)
        for (c in list) {
            val o = c.jsonObject
            assertEquals(o["name"]!!.jsonPrimitive.content, o["want"]!!.jsonPrimitive.booleanOrNull, TurnFold.substantive(o["text"]!!.jsonPrimitive.content))
        }
        assertEquals(false, TurnFold.substantive(null))
    }

    /** Which notice tones warn (TurnFold.toneWarns), the same list as the web and iOS. */
    @Test
    fun toneWarns() {
        val text = javaClass.classLoader!!.getResource("turnfold.cases.json")!!.readText()
        val list = Json.parseToJsonElement(text).jsonObject["toneWarns"]!!.jsonArray
        assertTrue(list.size >= 4)
        for (c in list) {
            val o = c.jsonObject
            assertEquals(o["name"]!!.jsonPrimitive.content, o["want"]!!.jsonPrimitive.booleanOrNull, TurnFold.toneWarns(o["tone"]!!.jsonPrimitive.content))
        }
        assertEquals(false, TurnFold.toneWarns(null))
    }

    @Test
    fun turnFilesAndLabel() {
        val u = ChatEvent("u1", 1000.0, "user", text = "Edit", by = "person")
        val e1 = ChatEvent("t1", 2000.0, "tool", act = "edit", labelVars = mapOf("file" to "a.kt"))
        val e2 = ChatEvent("t2", 3000.0, "tool", act = "edit", labelVars = mapOf("file" to "b.kt"))
        val e3 = ChatEvent("t3", 3500.0, "tool", act = "edit", labelVars = mapOf("file" to "a.kt"))
        val a = ChatEvent("a1", 4000.0, "assistant", text = "Done.")
        val runs = mapOf("t1" to listOf(e1, e2, e3))
        val rows = listOf(u, e1, a)
        val shown = TurnFold.shown(rows, runs, TurnFold.Mode.FOLD, live = false, liveSince = null)
        val tf = TurnFold.turnFiles(rows, runs, shown, live = false, liveSince = null)
        assertEquals(mapOf("a1" to listOf("a.kt", "b.kt")), tf)
        assertEquals("1 file changed", TurnFold.filesChangedLabel(1, english))
        assertEquals("2 files changed", TurnFold.filesChangedLabel(2, english))
        assertEquals("1 Datei geändert", TurnFold.filesChangedLabel(1, de))
        assertEquals("2 Dateien geändert", TurnFold.filesChangedLabel(2, de))
    }

    @Test
    fun modeTimeAndGerman() {
        assertEquals(TurnFold.Mode.FOLD, TurnFold.mode(null, null))
        assertEquals(TurnFold.Mode.HIDE, TurnFold.mode(null, false))
        assertEquals(TurnFold.Mode.ALL, TurnFold.mode("all", false))
        assertEquals(TurnFold.Mode.FOLD, TurnFold.mode("nonsense", true))
        assertEquals(listOf("1s", "1s", "45s", "1m", "2m 3s", "1h", "1h 2m"), listOf(0.0, 400.0, 45_000.0, 60_000.0, 123_000.0, 3_600_000.0, 3_720_000.0).map(TurnFold::time))
        assertEquals("2m 3s gearbeitet", TurnFold.label(123_000.0, false, de))
        assertEquals("Gestoppt", TurnFold.label(null, true, de))
    }

    /** The chat's rows: a tool run counts as one step from its first call to its last; a running turn never folds. */
    @Test
    fun chatRows() {
        val u = ChatEvent("u1", 1000.0, "user", text = "Fix it", by = "person")
        val a1 = ChatEvent("a1", 2000.0, "assistant", text = "Looking.")
        val t1 = ChatEvent("t1", 3000.0, "tool")
        val t2 = ChatEvent("t2", 9000.0, "tool")
        val a2 = ChatEvent("a2", 10_000.0, "assistant", text = "Fixed.")
        val runs = mapOf("t1" to listOf(t1, t2))
        val rows = listOf(u, a1, t1, a2)
        val folded = TurnFold.shown(rows, runs, TurnFold.Mode.FOLD, live = false, liveSince = null)
        assertEquals(listOf("u1", "fold-a1", "a2"), folded.map { it.id })
        val turn = folded[1] as TurnFold.Shown.Turn
        assertEquals(listOf("a1", "t1"), turn.events.map { it.id })
        assertEquals("from the message to the answer", 9000.0, turn.ms)
        assertEquals(listOf("u1", "a1", "t1", "a2"), TurnFold.shown(rows, runs, TurnFold.Mode.FOLD, live = true, liveSince = null).map { it.id })
        assertEquals("Hide steps: the message and the final answer", listOf("u1", "a2"), TurnFold.shown(rows, runs, TurnFold.Mode.HIDE, live = false, liveSince = null).map { it.id })
        assertEquals("running: the texts as they come", listOf("u1", "a1", "a2"), TurnFold.shown(rows, runs, TurnFold.Mode.HIDE, live = true, liveSince = null).map { it.id })
    }
}
