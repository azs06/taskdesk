package dev.taskdesk.mobile

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.double
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** A subagent's progress on its step (StepSub.kt): every case of shared/items/stepsub.cases.json (the same cases
 *  shared/items/stepsub.test.ts and ios/TaskdeskTests/StepSubTests.swift run), German, and a fuzz. */
class StepSubTest {
    private val english: ToolTr = { k, v -> translate(Lang.EN, k, emptyMap(), *v.toList().toTypedArray()) }
    private val german: Map<String, String> by lazy {
        val dir = listOf(File("src/main/assets/i18n"), File("app/src/main/assets/i18n")).first { it.isDirectory }
        dir.listFiles { f -> f.name.startsWith("de-") && f.name.endsWith(".json") }!!.flatMap { I18n.parse(it.readText()).entries }.associate { it.key to it.value }
    }
    private val de: ToolTr = { k, v -> translate(Lang.DE, k, german, *v.toList().toTypedArray()) }
    private val json = Json { ignoreUnknownKeys = true }

    @Test
    fun everyCase() {
        val text = javaClass.classLoader!!.getResource("stepsub.cases.json")!!.readText()
        val cases = Json.parseToJsonElement(text).jsonObject["cases"]!!.jsonArray
        assertTrue(cases.size >= 10)
        for (c in cases) {
            val o = c.jsonObject
            val raw = o["sub"]!!
            val sub = if (raw is JsonNull) null else json.decodeFromJsonElement(StepSub.serializer(), raw)
            assertEquals(o["name"]!!.jsonPrimitive.content, o["en"]!!.jsonPrimitive.content, StepSub.meta(sub, o["now"]!!.jsonPrimitive.double, english))
        }
    }

    @Test
    fun inGerman() {
        assertEquals("Läuft · 3 Werkzeugaufrufe · 2s", StepSub.meta(StepSub("running", toolUses = 3.0, startedAt = 1.0), 2001.0, de))
    }

    @Test
    fun fuzzNeverShowsBrokenNumbers() {
        val r = java.util.Random(7)
        val nums = listOf(null, 0.0, -1.0, 1.0, 2.5, Double.NaN, Double.POSITIVE_INFINITY, Double.NEGATIVE_INFINITY, 1e15, 1000.0, 60000.0)
        val states = listOf("running", "completed", "failed", "stopped", "x", "")
        repeat(3000) {
            val sub = StepSub(states[r.nextInt(states.size)], toolUses = nums[r.nextInt(nums.size)], startedAt = nums[r.nextInt(nums.size)], endedAt = nums[r.nextInt(nums.size)])
            val text = StepSub.meta(sub, listOf(0.0, 1000.0, 1e13, Double.NaN)[r.nextInt(4)], english)
            assertFalse(text, Regex("(?i)nan|inf|-\\d|· ·").containsMatchIn(text))
        }
    }
}
