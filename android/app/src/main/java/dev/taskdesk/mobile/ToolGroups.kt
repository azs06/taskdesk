package dev.taskdesk.mobile

import dev.taskdesk.mobile.api.ArgRow
import dev.taskdesk.mobile.api.ChatEvent
import dev.taskdesk.mobile.gen.ItemStatus
import dev.taskdesk.mobile.gen.ReasoningItem

/** A translation: key and vars → text (ToolGroups). */
typealias ToolTr = (String, Map<String, Any?>) -> String

/**
 * The agent's steps in the chat, as on the web (web/toolgroup.ts) and the iPhone (ToolSteps.swift): a run of tool calls
 * as one group line ("Read 3 files, ran 2 commands"), each step as icon + label (the server sets them, web/toolitem.ts).
 * ToolGroupsTest runs shared/feed/toolgroup.cases.json. Pure; the views are ui/ToolSteps.kt.
 */
object ToolGroups {
    /** Which kind the line names first when two have as many steps. */
    val ORDER = listOf("edit", "create", "command", "read", "search", "websearch", "open", "click", "type", "screenshot", "browser", "computer", "agent", "message", "skill", "plan", "think", "src", "tool", "you", "mac", "orchestrator")

    /** One and many of each kind. */
    val WORDS: Map<String, Pair<String, String>> = mapOf(
        "edit" to ("Edited a file" to "Edited {n} files"),
        "create" to ("Created a file" to "Created {n} files"),
        "command" to ("Ran a command" to "Ran {n} commands"),
        "read" to ("Read a file" to "Read {n} files"),
        "search" to ("Searched" to "Searched {n} times"),
        "websearch" to ("Searched the web" to "Searched the web {n} times"),
        "open" to ("Opened a page" to "Opened {n} pages"),
        "click" to ("Clicked once" to "Clicked {n} times"),
        "type" to ("Typed once" to "Typed {n} times"),
        "screenshot" to ("Took a screenshot" to "Took {n} screenshots"),
        "browser" to ("Used the browser" to "Used the browser {n} times"),
        "computer" to ("Used the computer" to "Used the computer {n} times"),
        "agent" to ("Started a subagent" to "Started {n} subagents"),
        "message" to ("Messaged a subagent" to "Sent {n} messages to subagents"),
        "skill" to ("Used a skill" to "Used {n} skills"),
        "plan" to ("Updated the plan" to "Updated the plan {n} times"),
        "think" to ("Thought" to "Thought {n} times"),
        "tool" to ("Used a tool" to "Used {n} tools"),
        "you" to ("You ran a command" to "You ran {n} commands"),
        "mac" to ("Ran a command on the computer" to "Ran {n} commands on the computer"),
        "orchestrator" to ("The orchestrator stepped in" to "The orchestrator stepped in {n} times"),
    )

    /** A row of a step group: a tool call, a command the person ran from a card, an orchestrator note. */
    fun isStep(e: ChatEvent): Boolean = e.kind == "tool" || e.kind == "command" || e.kind == "orchestrator"

    /** A thinking step the chat must not draw yet (shared/items/thinking.ts liveThought). The working line already
     *  says "Thinking"; the row appears when the thought ends ("Thought for {time}", or "Thought" with no time). */
    fun isLiveThought(e: ChatEvent): Boolean {
        if (e.kind != "tool") return false
        val reasoning = e.item as? ReasoningItem
        val think = reasoning != null || e.act == "think" || e.name == "Thinking"
        if (!think) return false
        when (reasoning?.status) {
            ItemStatus.RUNNING, ItemStatus.PENDING -> return true
            ItemStatus.COMPLETED, ItemStatus.FAILED, ItemStatus.CANCELLED, ItemStatus.INTERRUPTED -> return false
            else -> {}
        }
        if (e.running == true) return true
        return e.result == null && e.running != false
    }
    const val MORE_KEY = "{list} and {n} more"
    const val SOURCE_KEY = "Used {name}"

    /** What the group line reads of a step. */
    data class Step(val act: String? = null, val labelKey: String? = null, val source: String? = null, val ran: String? = null)

    val appTr: ToolTr = { k, v -> tr(k, *v.toList().toTypedArray()) }

    fun step(e: ChatEvent): Step = when (e.kind) {
        "command" -> Step(ran = if (e.where == "mac") "mac" else "you")
        "orchestrator" -> Step(act = "orchestrator")
        else -> Step(e.act, e.labelKey, e.source?.name)
    }

    /** The kind a step counts as on the group line (web/toolgroup.ts groupKind). */
    fun kind(s: Step): String {
        s.ran?.let { return it }
        val key = s.labelKey.orEmpty()
        val act = s.act.orEmpty()
        return when (act) {
            "edit" -> if (key.startsWith("Created")) "create" else "edit"
            "web" -> if (key.startsWith("Searched")) "websearch" else "open"
            "browser", "computer" -> when {
                key.startsWith("Clicked") -> "click"
                key.startsWith("Typed") -> "type"
                key.startsWith("Took a screenshot") -> "screenshot"
                act == "browser" && key.startsWith("Opened") -> "open"
                else -> act
            }
            "agent" -> if (key.startsWith("Messaged")) "message" else "agent"
            "command", "read", "search", "skill", "plan", "think", "orchestrator" -> act
            else -> if (!s.source.isNullOrEmpty()) "src:" + s.source else "tool"
        }
    }

    private fun rank(k: String): Int = ORDER.indexOf(if (k.startsWith("src:")) "src" else k).let { if (it < 0) ORDER.size else it }

    /** The two kinds with the most steps (ties by ORDER) as (key, vars), and how many steps the rest has. */
    fun phrases(steps: List<Step>): Pair<List<Pair<String, Map<String, Any?>>>, Int> {
        val counts = LinkedHashMap<String, Int>()
        for (s in steps) kind(s).let { counts[it] = (counts[it] ?: 0) + 1 }
        // Thinking never leads the line while the run did other work too (web/toolgroup.ts).
        val kinds = counts.keys.sortedWith(compareBy<String> { it == "think" }.thenByDescending { counts[it]!! }.thenBy { rank(it) })
        val parts = kinds.take(2).map { k ->
            if (k.startsWith("src:")) SOURCE_KEY to mapOf<String, Any?>("name" to k.removePrefix("src:"))
            else {
                val n = counts[k]!!
                val w = WORDS[k]!!
                if (n == 1) w.first to emptyMap() else w.second to mapOf<String, Any?>("n" to n)
            }
        }
        return parts to kinds.drop(2).sumOf { counts[it]!! }
    }

    /** The group line in `lang`. English lower-cases each phrase after the first; German keeps its nouns. */
    fun text(steps: List<Step>, lang: Lang, t: ToolTr): String {
        val (parts, more) = phrases(steps)
        val list = parts.mapIndexed { i, p ->
            val s = t(p.first, p.second)
            if (i > 0 && lang == Lang.EN) s.replaceFirstChar { it.lowercaseChar() } else s
        }.joinToString(", ")
        return if (more > 0) t(MORE_KEY, mapOf("list" to list, "n" to more)) else list
    }

    /** A step's label in the app's language (web/toolgroup.ts stepLabel): its key with the vars and `{sub}`, else the
     *  English label, else the summary or the tool's name (an older server). */
    fun label(e: ChatEvent, t: ToolTr = appTr): String {
        e.labelKey?.let { key ->
            val vars = LinkedHashMap<String, Any?>(e.labelVars.orEmpty())
            e.labelSub?.let { vars["sub"] = t(it.key, it.vars.orEmpty()) }
            return t(key, vars)
        }
        // An older server: a command by its label, an orchestrator note by its action.
        if (e.kind == "orchestrator") return t(orchestratorKey(e.action), emptyMap())
        if (e.kind == "command") return e.label ?: e.command.orEmpty()
        return listOf(e.label, e.summary, e.name).firstOrNull { !it.isNullOrEmpty() }.orEmpty()
    }

    /** An orchestrator note's key by its action (web/stepnote.ts ORCH_KEYS), for an event an older server sent. */
    fun orchestratorKey(action: String?): String = when (action) {
        "continue" -> "Orchestrator: went on"
        "answer" -> "Orchestrator answered for you"
        else -> "Orchestrator: needs you"
    }

    /** A compaction's sizes in the app's language ("154k → 23k tokens", web/stepnote.ts), when the server sent them. */
    fun sizeText(e: ChatEvent, t: ToolTr = appTr): String? = e.sizeKey?.let { t(it, e.sizeVars.orEmpty()) }

    /** The text of one line of an opened step: a sub-step's label in the app's language, else its value. */
    fun rowText(r: ArgRow, t: ToolTr = appTr): String {
        val l = r.label ?: return r.v
        val vars = LinkedHashMap<String, Any?>(l.vars.orEmpty())
        l.sub?.let { vars["sub"] = t(it.key, it.vars.orEmpty()) }
        return t(l.key, vars)
    }

    /** One line as plain text (shared/items/toolargs.cases.json): two spaces per depth, the key, two spaces, the text. */
    fun rowLine(r: ArgRow, t: ToolTr): String {
        val text = rowText(r, t)
        return "  ".repeat(r.d ?: 0) + r.k + (if (text.isEmpty()) "" else "  $text")
    }

    fun failed(e: ChatEvent): Boolean = when (e.kind) { "command" -> (e.exitCode ?: 0) != 0; "orchestrator" -> false; else -> e.isError == true || e.sub?.status == "failed" }
    fun running(e: ChatEvent): Boolean = when (e.kind) { "command" -> e.exitCode == null; "orchestrator" -> false; else -> e.running == true }

    fun exitCode(e: ChatEvent): Int? {
        val cmd = e.item as? dev.taskdesk.mobile.gen.CommandItem
        if (cmd?.exitCode != null) return cmd.exitCode.toInt()
        return e.exitCode
    }

    sealed interface InlineDiff {
        data class Lines(val lines: List<Pair<Boolean, String>>) : InlineDiff
        data object TooLarge : InlineDiff
    }

    fun inlineDiff(e: ChatEvent): InlineDiff? {
        val fc = e.item as? dev.taskdesk.mobile.gen.FileChangeItem ?: return null
        val oldText = fc.oldText.orEmpty()
        val newText = fc.newText.orEmpty()
        if (oldText.isEmpty() && newText.isEmpty()) return null
        if (oldText.length + newText.length > 2048) return InlineDiff.TooLarge
        val oldLines = if (oldText.isEmpty()) emptyList() else oldText.split('\n')
        val newLines = if (newText.isEmpty()) emptyList() else newText.split('\n')
        if (oldLines.size + newLines.size > 40) return InlineDiff.TooLarge
        return InlineDiff.Lines(oldLines.map { false to it } + newLines.map { true to it })
    }

    /** Runs of steps in a row (tool calls, commands, orchestrator notes; web/chatitems.ts): each run's first row id → the run.
     *  A running subagent stays on its own row so it remains visible when its turn folds. */
    fun runs(rows: List<ChatEvent>): Map<String, List<ChatEvent>> {
        val out = LinkedHashMap<String, List<ChatEvent>>()
        var run = mutableListOf<ChatEvent>()
        fun flush() { if (run.isNotEmpty()) out[run.first().id] = run; run = mutableListOf() }
        for (e in rows) {
            if (!isStep(e)) { flush(); continue }
            if (TurnFold.isRunningSubagent(e)) {
                flush()
                out[e.id] = listOf(e)
            } else {
                run.add(e)
            }
        }
        flush()
        return out
    }

    /** The rows with each run reduced to its first row (it stands for the whole group). */
    fun collapse(rows: List<ChatEvent>, runs: Map<String, List<ChatEvent>>): List<ChatEvent> {
        val inner = runs.values.flatMap { it.drop(1) }.mapTo(HashSet()) { it.id }
        return if (inner.isEmpty()) rows else rows.filter { it.id !in inner }
    }
}
