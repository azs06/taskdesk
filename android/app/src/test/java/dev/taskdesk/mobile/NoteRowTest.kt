package dev.taskdesk.mobile

import dev.taskdesk.mobile.api.ChatEvent
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** Taskdesk's own lines in the chat (Notes.kt, ui/NoteRow.kt): every case of shared/items/noteitem.cases.json (the same cases
 *  shared/items/noteitem.test.ts and ios/TaskdeskTests/NoteRowTests.swift run), the line in English and German. */
class NoteRowTest {
    private val english: ToolTr = { k, v -> translate(Lang.EN, k, emptyMap(), *v.toList().toTypedArray()) }
    private val german: Map<String, String> by lazy {
        val dir = listOf(File("src/main/assets/i18n"), File("app/src/main/assets/i18n")).first { it.isDirectory }
        dir.listFiles { f -> f.name.startsWith("de-") && f.name.endsWith(".json") }!!.flatMap { I18n.parse(it.readText()).entries }.associate { it.key to it.value }
    }
    private val de: ToolTr = { k, v -> translate(Lang.DE, k, german, *v.toList().toTypedArray()) }
    private val json = Json { ignoreUnknownKeys = true }

    @Test
    fun everyCase() {
        val text = javaClass.classLoader!!.getResource("noteitem.cases.json")!!.readText()
        val cases = Json.parseToJsonElement(text).jsonObject["cases"]!!.jsonArray
        assertTrue(cases.size >= 12)
        for (c in cases) {
            val o = c.jsonObject
            val name = o["name"]!!.jsonPrimitive.content
            // The event as the server sends it: its kind, text and by with the item's fields.
            val ev = JsonObject(mapOf<String, JsonElement>("id" to JsonPrimitive("n"), "at" to JsonPrimitive(1)) + o["ev"]!!.jsonObject + o["item"]!!.jsonObject)
            val e = json.decodeFromJsonElement(ChatEvent.serializer(), ev)
            assertEquals(name, o["en"]!!.jsonPrimitive.content, Notes.text(e, english))
            assertEquals(name, o["de"]!!.jsonPrimitive.content, Notes.text(e, de))
            assertEquals(name, o["item"]!!.jsonObject["tone"]?.jsonPrimitive?.contentOrNull, Notes.tone(e))
            assertTrue(name, Notes.isNote(e))
        }
    }

    /** An older server sends no item: the text as it came, an error in red. */
    @Test
    fun olderServer() {
        val e = ChatEvent(id = "e", at = 1.0, kind = "error", text = "boom")
        assertEquals("boom", Notes.text(e, english))
        assertEquals("danger", Notes.tone(e))
        assertEquals("info", Notes.tone(ChatEvent(id = "s", at = 1.0, kind = "status", text = "x")))
    }
}
