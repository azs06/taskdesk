package dev.taskdesk.mobile

import dev.taskdesk.mobile.api.json
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** "In use" comes from the server (web/inuse.ts): one account across every agent; an older server without the field
 *  keeps each row's own rule. The same cases as the iPhone's ProviderAccountsTests.testInUseFromTheServer. */
class InUseStateTest {
    @Test fun readsTheServersAnswer() {
        val s = InUseState.of(json.parseToJsonElement("""{"providers":[],"inUse":{"agent":"codex","account":"codex-3"}}"""))
        assertTrue(s.known)
        assertEquals(true, s.row("codex-3"))
        assertEquals(false, s.row("codex"))
        assertEquals(false, s.claude(active = true))
        val none = InUseState.of(json.parseToJsonElement("""{"providers":[],"inUse":null}"""))
        assertTrue(none.known)
        assertEquals(false, none.claude(active = true))
        val old = InUseState.of(json.parseToJsonElement("""{"providers":[]}"""))
        assertFalse(old.known)
        assertNull(old.row("codex"))
        assertEquals(true, InUseState(true, "claude", "claude").claude(active = true))
    }

    @Test fun useForNewOnEveryReadyRowButTheOneInUse() {
        val v = AccountMenu.Viewer(true, "alice", true)
        val a = dev.taskdesk.mobile.api.ProviderUsage(id = "codex", kind = "codex", name = "Codex", ready = true, status = "ok")
        assertTrue(ProviderMenu.Item.UseFirst in ProviderMenu.accountItems(a, 0, a, v, inUse = false) { it })
        assertFalse(ProviderMenu.Item.UseFirst in ProviderMenu.accountItems(a, 0, a, v, inUse = true) { it })
        assertEquals("Use for new chats", ProviderMenu.label(ProviderMenu.Item.UseFirst))
    }
}
