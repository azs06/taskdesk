package dev.taskdesk.mobile

import dev.taskdesk.mobile.api.TaskItem
import dev.taskdesk.mobile.api.json
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.decodeFromJsonElement
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** The working line and the step list: every case of shared/feed/workline.cases.json, the cases shared/feed/workline.test.ts and
 *  ios/TaskdeskTests/PlanTests.swift run too. */
class PlanRulesTest {
    private val cases by lazy { json.parseToJsonElement(javaClass.classLoader!!.getResource("workline.cases.json")!!.readText()).jsonObject }
    private val english: ToolTr = { k, v -> translate(Lang.EN, k, emptyMap(), *v.toList().toTypedArray()) }
    private val german: Map<String, String> by lazy {
        val dir = listOf(File("src/main/assets/i18n"), File("app/src/main/assets/i18n")).first { it.isDirectory }
        dir.listFiles { f -> f.name.startsWith("de-") && f.name.endsWith(".json") }!!.flatMap { I18n.parse(it.readText()).entries }.associate { it.key to it.value }
    }
    private val de: ToolTr = { k, v -> translate(Lang.DE, k, german, *v.toList().toTypedArray()) }

    @Test
    fun workingLine() {
        val list = cases["now"]!!.jsonArray
        assertTrue(list.size >= 10)
        for (c in list) {
            val o = c.jsonObject
            val name = o["name"]!!.jsonPrimitive.content
            val now = json.decodeFromJsonElement<TaskItem.NowLine>(o["now"]!!)
            assertEquals(name, o["en"]!!.jsonPrimitive.content, now.shown(english))
            assertEquals(name, o["de"]!!.jsonPrimitive.content, now.shown(de))
        }
    }

    @Test
    fun stepList() {
        val list = cases["plan"]!!.jsonArray
        assertTrue(list.size >= 5)
        for (c in list) {
            val o = c.jsonObject
            val name = o["name"]!!.jsonPrimitive.content
            val plan = o["plan"]?.takeIf { it !is JsonNull }?.let { json.decodeFromJsonElement<List<PlanRules.Item>>(it) }
            assertEquals(name, o["show"]!!.jsonPrimitive.booleanOrNull, PlanRules.shows(plan))
            val head = o["head"]?.takeIf { it !is JsonNull }?.jsonObject
            assertEquals(name, head?.let { "${it["done"]!!.jsonPrimitive.int}/${it["of"]!!.jsonPrimitive.int}/${it["index"]!!.jsonPrimitive.int}" },
                plan?.takeIf { it.isNotEmpty() }?.let { PlanRules.head(it) }?.let { "${it.done}/${it.of}/${it.index}" })
            assertEquals(name, o["text"]!!.jsonArray.map { it.jsonPrimitive.content }, plan?.map { it.text } ?: emptyList<String>())
        }
    }

    @Serializable private data class Wrap(val plan: List<PlanRules.Item>? = null, val now: TaskItem.NowLine? = null)

    /** A task as the app decodes it: the step list and the working line's key come through; an unknown status reads as
     *  open and does not break the task. */
    @Test
    fun taskDecodes() {
        val text = """{"plan":[{"id":"1","content":"A","status":"completed"},{"id":"2","content":"B","activeForm":"Doing B","status":"in_progress"},{"id":"3","content":"C","status":"blocked"}],
            "now":{"text":"Running pnpm test","key":"Running {command}","vars":{"command":"pnpm test"}}}"""
        val w = json.decodeFromString<Wrap>(text)
        assertEquals(listOf("A", "Doing B", "C"), w.plan?.map { it.text })
        assertEquals(PlanRules.Status.PENDING, w.plan?.last()?.status)
        assertEquals("Führt pnpm test aus", w.now?.shown(de))
    }
}
