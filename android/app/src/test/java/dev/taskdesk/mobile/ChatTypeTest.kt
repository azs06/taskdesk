package dev.taskdesk.mobile

import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.em
import dev.taskdesk.mobile.api.ChatEvent
import dev.taskdesk.mobile.gen.ItemStatus
import dev.taskdesk.mobile.gen.ReasoningItem
import dev.taskdesk.mobile.ui.Md
import dev.taskdesk.mobile.ui.shownEvents
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** The chat's type scale: headings close to the body (h1 at most 1.4x), and orchestrator notes as one short line. */
class ChatTypeTest {
    @Test
    fun headingScaleStaysCloseToTheBody() {
        assertEquals(1.286f, Md.headingScale(1))
        assertEquals(1.143f, Md.headingScale(2))
        for (l in 3..6) assertEquals(1f, Md.headingScale(l))
        for (l in 1..6) assertTrue(Md.headingScale(l) <= 1.4f)
    }

    @Test
    fun headingsDropTheirHashesAndGetTheirSize() {
        val h1 = Md.inline("# Title", Color.Blue)
        assertEquals("Title", h1.text)
        assertEquals(1.286f.em, h1.spanStyles.first { it.item.fontSize.isEm }.item.fontSize)
        val h3 = Md.inline("### Small", Color.Blue)
        assertEquals("Small", h3.text)
        assertEquals(1f.em, h3.spanStyles.first { it.item.fontSize.isEm }.item.fontSize)
    }

    @Test
    fun orchestratorLabelsAreShort() {
        assertEquals("Orchestrator: went on", ToolGroups.orchestratorKey("continue"))
        assertEquals("Orchestrator answered for you", ToolGroups.orchestratorKey("answer"))
        assertEquals("Orchestrator: needs you", ToolGroups.orchestratorKey("escalate"))
        assertEquals("Orchestrator: needs you", ToolGroups.orchestratorKey(null))
    }

    @Test
    fun orchestratorNotesShowInTheChat() {
        val note = ChatEvent("o1", kind = "orchestrator", action = "continue", text = "Go on.", reason = "It stopped early.")
        assertEquals(listOf("o1"), shownEvents(listOf(note)).map { it.id })
    }

    @Test
    fun aRunningThoughtIsNotAChatRow() {
        val running = ChatEvent("t", kind = "tool", name = "Thinking", act = "think", running = true)
        val done = ChatEvent("d", kind = "tool", name = "Thinking", act = "think", result = "Looked it up.")
        val streaming = ChatEvent("s", kind = "tool", name = "Thinking", act = "think", result = "partial", item = ReasoningItem(status = ItemStatus.RUNNING))
        val read = ChatEvent("r", kind = "tool", name = "Read", act = "read", running = true)
        assertEquals(listOf("d", "r"), shownEvents(listOf(running, done, streaming, read)).map { it.id })
    }
}
