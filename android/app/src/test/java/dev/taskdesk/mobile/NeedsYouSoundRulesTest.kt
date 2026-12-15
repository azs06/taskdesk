package dev.taskdesk.mobile

import dev.taskdesk.mobile.push.NeedsYouSoundRules
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** "Sound when a task needs you" on Android (NeedsYouSoundRules): one notification channel per sound. */
class NeedsYouSoundRulesTest {
    @Test
    fun channelPerSound() {
        // The system's sound keeps the channel ids from before, so nothing changes for those who pick it.
        assertEquals("tasks", NeedsYouSoundRules.channelId("tasks", true, "system"))
        assertEquals("tasks-marimba", NeedsYouSoundRules.channelId("tasks", true, "marimba"))
        assertEquals("priority-knock", NeedsYouSoundRules.channelId("priority", true, "knock"))
        assertEquals("tasks-silent", NeedsYouSoundRules.channelId("tasks", false, "marimba"))
        // Nothing saved, or a pick that is no longer a choice: the chime, as on the web.
        assertEquals("tasks-chime", NeedsYouSoundRules.channelId("tasks", true, null))
        assertEquals("tasks-chime", NeedsYouSoundRules.channelId("tasks", true, "s-abc123"))
    }

    @Test
    fun everyChannelIsKnownSoTheOthersGo() {
        val all = NeedsYouSoundRules.allChannelIds("tasks")
        for (on in listOf(true, false)) for (pick in NeedsYouSoundRules.builtins + NeedsYouSoundRules.SYSTEM) {
            assertTrue(NeedsYouSoundRules.channelId("tasks", on, pick) in all)
        }
        assertEquals(all.size, all.toSet().size)
    }

    @Test
    fun everyBuiltinIsInResRaw() {
        val raw = listOf(File("src/main/res/raw"), File("app/src/main/res/raw")).first { it.isDirectory }
        for (id in NeedsYouSoundRules.builtins) assertTrue(id, File(raw, NeedsYouSoundRules.rawName(id) + ".wav").exists())
    }
}
