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

/** Activity rows (web/activityitem.ts): every case of shared/items/activityitem.cases.json (the same cases
 *  shared/items/activityitem.test.ts and ios/TaskdeskTests/ActivityItemTests.swift run), the line and who in English and German
 *  from the server's item, and the icon. */
class ActivityItemTest {
    private val english: ToolTr = { k, v -> translate(Lang.EN, k, emptyMap(), *v.toList().toTypedArray()) }
    private val german: Map<String, String> by lazy {
        val dir = listOf(File("src/main/assets/i18n"), File("app/src/main/assets/i18n")).first { it.isDirectory }
        dir.listFiles { f -> f.name.startsWith("de-") && f.name.endsWith(".json") }!!.flatMap { I18n.parse(it.readText()).entries }.associate { it.key to it.value }
    }
    private val de: ToolTr = { k, v -> translate(Lang.DE, k, german, *v.toList().toTypedArray()) }
    private val json = Json { ignoreUnknownKeys = true }

    @Test
    fun everyCase() {
        val text = javaClass.classLoader!!.getResource("activityitem.cases.json")!!.readText()
        val cases = Json.parseToJsonElement(text).jsonObject["cases"]!!.jsonArray
        assertTrue(cases.size >= 12)
        for (c in cases) {
            val o = c.jsonObject
            val name = o["name"]!!.jsonPrimitive.content
            val ev = JsonObject(mapOf<String, JsonElement>("id" to JsonPrimitive("a"), "at" to JsonPrimitive(1), "kind" to JsonPrimitive("activity")) + o["ev"]!!.jsonObject + o["item"]!!.jsonObject)
            val e = json.decodeFromJsonElement(ChatEvent.serializer(), ev)
            assertEquals(name, o["en"]!!.jsonPrimitive.content, Activities.text(e, english))
            assertEquals(name, o["de"]!!.jsonPrimitive.content, Activities.text(e, de))
            o["whoEn"]?.let { w ->
                assertEquals(name, w.jsonPrimitive.content, Activities.who(e, english))
                assertEquals(name, o["whoDe"]!!.jsonPrimitive.content, Activities.who(e, de))
            }
            // An older server sends no icon: the act gives the same one.
            assertEquals(name, e.icon, Activities.icon(e.copy(icon = null)))
        }
    }

    /** An older server sends no item: the text and who as they came. */
    @Test
    fun olderServer() {
        val e = ChatEvent(id = "a", at = 1.0, kind = "activity", text = "Archived", who = "by Alice", act = "archive")
        assertEquals("Archived", Activities.text(e) { k, _ -> "!$k" })
        assertEquals("by Alice", Activities.who(e) { k, _ -> "!$k" })
        assertEquals("archive", Activities.icon(e))
        assertEquals("clock", Activities.icon(e.copy(act = "nothing")))
    }
}
