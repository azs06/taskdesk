package dev.taskdesk.mobile

import dev.taskdesk.mobile.api.ChatEvent
import dev.taskdesk.mobile.api.NotePart

/** Taskdesk's own lines in the chat (web/noteitem.ts): a status line, an error, and the message Taskdesk sent the agent
 *  in the person's place. The server sets `labelKey` + `labelVars` (+ `labelSubs`), `icon` and `tone`; the app only
 *  translates (ui/NoteRow.kt draws). A text without a key (an engine's own words) shows as it came. All three apps run
 *  shared/items/noteitem.cases.json. */
object Notes {
    /** The line in the app's language (web noteText): the key with its vars, each sub translated first. */
    fun text(e: ChatEvent, t: ToolTr = ToolGroups.appTr): String {
        val key = e.labelKey ?: return e.text.orEmpty()
        return part(NotePart(key, e.labelVars, e.labelSubs), t)
    }

    fun part(p: NotePart, t: ToolTr): String {
        val vars = LinkedHashMap<String, Any?>(p.vars.orEmpty())
        p.subs.orEmpty().forEach { (k, sub) -> vars[k] = part(sub, t) }
        return t(p.key, vars)
    }

    /** The tone of a row: the server's, else by its kind (an older server). */
    fun tone(e: ChatEvent): String = e.tone ?: if (e.kind == "error") "danger" else "info"

    /** Whether the row is a note: a status line, an error, or a message Taskdesk sent in the person's place. */
    fun isNote(e: ChatEvent) = e.kind == "status" || e.kind == "error" || (e.kind == "user" && e.by == "system")
}
