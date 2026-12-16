package dev.taskdesk.mobile

import dev.taskdesk.mobile.api.ChatEvent
import dev.taskdesk.mobile.api.json
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** The card of a page or a visual: every case of web/linkcard.cases.json, the cases web/linkcard.test.ts and
 *  ios/TaskdeskTests/LinkCardTests.swift run too. */
class LinkCardTest {
    private val english: ToolTr = { k, v -> translate(Lang.EN, k, emptyMap(), *v.toList().toTypedArray()) }
    private val german: Map<String, String> by lazy {
        val dir = listOf(File("src/main/assets/i18n"), File("app/src/main/assets/i18n")).first { it.isDirectory }
        dir.listFiles { f -> f.name.startsWith("de-") && f.name.endsWith(".json") }!!.flatMap { I18n.parse(it.readText()).entries }.associate { it.key to it.value }
    }
    private val de: ToolTr = { k, v -> translate(Lang.DE, k, german, *v.toList().toTypedArray()) }

    @Test
    fun everyCase() {
        val cases = json.parseToJsonElement(javaClass.classLoader!!.getResource("linkcard.cases.json")!!.readText()).jsonObject["cases"]!!.jsonArray
        assertTrue(cases.size >= 10)
        for (c in cases) {
            val o = c.jsonObject
            val name = o["name"]!!.jsonPrimitive.content
            val ev = o["event"] as? JsonObject
            fun s(k: String) = (ev?.get(k) as? kotlinx.serialization.json.JsonPrimitive)?.takeIf { it.isString }?.contentOrNull
            val card = ev?.let { LinkCard.of(s("kind"), s("act"), s("url"), s("label"), s("title"), s("where")) }
            val want = o["card"]?.takeIf { it !is JsonNull }?.jsonObject
            assertEquals(name, want == null, card == null)
            if (card == null || want == null) continue
            assertEquals(name, want["kind"]!!.jsonPrimitive.content, card.kind.name.lowercase())
            val title = want["title"]!!.jsonObject
            val sub = want["sub"]!!.jsonObject
            assertEquals(name, title["en"]!!.jsonPrimitive.content, card.title.shown(english))
            assertEquals(name, title["de"]!!.jsonPrimitive.content, card.title.shown(de))
            assertEquals(name, sub["en"]!!.jsonPrimitive.content, card.sub.shown(english))
            assertEquals(name, sub["de"]!!.jsonPrimitive.content, card.sub.shown(de))
            assertEquals(name, want["url"]?.jsonPrimitive?.contentOrNull, card.url)
        }
    }

    /** A chat event as the app decodes it: a page's address and a visual's title come through. */
    @Test
    fun eventDecodes() {
        val text = """[{"id":"a","at":1,"kind":"activity","act":"page","text":"Opened a page","url":"https://example.com/x","label":"Docs"},
            {"id":"b","at":2,"kind":"activity","act":"widget","text":"Made a visual: Plan","title":"Plan","url":"/preview/t/w"}]"""
        val events = json.decodeFromString<List<ChatEvent>>(text)
        assertEquals("https://example.com/x", LinkCard.of(events[0])?.url)
        assertEquals(LinkCard.Words.Text("Plan"), LinkCard.of(events[1])?.title)
    }
}
