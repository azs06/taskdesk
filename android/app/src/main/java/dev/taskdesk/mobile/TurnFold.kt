package dev.taskdesk.mobile

import dev.taskdesk.mobile.api.ChatEvent
import kotlinx.serialization.Serializable

/**
 * How much of the agent's work the chat shows (the person's setting "Steps in the chat"): a port of web/turnfold.ts,
 * which has the rules; all three apps run shared/feed/turnfold.cases.json (TurnFoldTest). A finished turn folds into one line
 * "Worked for 2m 3s" (or "Stopped after 1m"), all steps show, or only messages, texts before cards, substantive texts and
 * cards. A running turn never folds.
 * Pure; the chat (ui/ChatScreen.kt) draws the fold line.
 */
object TurnFold {
    /** The setting's values: `fold` Fold finished turns, `all` Show all steps, `hide` Hide steps. */
    enum class Mode(val id: String, val label: String) {
        FOLD("fold", "Fold finished turns"), // i18n-ignore: tr() where shown
        ALL("all", "Show all steps"), // i18n-ignore: tr() where shown
        HIDE("hide", "Hide steps"); // i18n-ignore: tr() where shown

        companion object {
            fun of(v: String?): Mode? = entries.firstOrNull { it.id == v }
        }
    }

    /** What the fold reads of a chat row (web FoldRow): its kind (`tools` for a group of tool calls), when it
     *  happened (a group: the agent's first call, `end` its last; `by = "you"` for a group of only the person's
     *  commands), for messages who sent them, for an activity row its act and text, and for an agent text its text. */
    @Serializable
    data class Row(
        val id: String,
        val kind: String,
        val at: Double? = null,
        val end: Double? = null,
        val by: String? = null,
        val act: String? = null,
        val text: String? = null,
        val queued: Boolean? = null,
        val cardQ: Boolean? = null,
    )

    /** One row of what the chat shows: a row of the input (its index) or a fold holding some of them. */
    sealed interface Out {
        data class One(val i: Int) : Out
        data class Fold(val id: String, val rows: List<Int>, val ms: Double?, val stopped: Boolean) : Out
    }

    /** Texts this long (UTF-16 units, trimmed, as the web counts) or longer are substantive (web SUBSTANTIVE_CHARS has why). */
    const val SUBSTANTIVE_CHARS = 200
    private val MARKS = listOf(
        Regex("""^[ \t]*#{1,6}[ \t]+\S""", RegexOption.MULTILINE),
        Regex("""^[ \t]*(```|~~~)""", RegexOption.MULTILINE),
        Regex("""^[ \t]*\|?[ \t]*:?-{3,}:?[ \t]*\|""", RegexOption.MULTILINE),
        Regex("""^[ \t]*>[ \t]*\S""", RegexOption.MULTILINE),
        Regex("""\[[^\]\n]+\]\((?:https?:|mailto:|/)[^)\s]*\)"""),
    )
    private val LIST_ITEM = Regex("""^[ \t]*(?:[-*+]|\d{1,3}[.)])[ \t]+\S""", RegexOption.MULTILINE)
    private val PARAGRAPH_BREAK = Regex("""\n[ \t]*\n""")

    /** An agent text that stays visible in a finished turn although more work came after it (web turnfold.ts
     *  `substantive`): markdown structure, two or more list items, a [label](url) link, three or more paragraphs, or
     *  [SUBSTANTIVE_CHARS] characters. Short narration that only announces the next step folds. */
    fun substantive(text: String?): Boolean {
        val t = (text ?: "").trim()
        if (t.isEmpty()) return false
        if (t.length >= SUBSTANTIVE_CHARS) return true
        if (MARKS.any { it.containsMatchIn(t) }) return true
        if (LIST_ITEM.findAll(t).count() >= 2) return true
        return t.split(PARAGRAPH_BREAK).count { it.isNotBlank() } >= 3
    }

    private val STEP_KINDS = setOf("tool", "command", "tools", "orchestrator")
    private val CARD_KINDS = setOf("ask", "done", "stack")
    fun isStep(r: Row) = r.kind in STEP_KINDS
    /** A grey line Hide steps leaves out too: the context compaction. */
    private fun quietOut(r: Row) = isStep(r) || r.kind == "compact"
    private fun startsTurn(r: Row) = r.kind == "user" && r.by != "orchestrator" && r.queued != true && r.cardQ != true
    /** "Sent now: the current step was stopped": a queued message went in at once; the turn goes on. */
    private fun isSentNow(r: Row) = r.kind == "activity" && r.act == "stop" && (r.text ?: "").startsWith("Sent now")
    /** The person (or another task's agent) stopped the turn. */
    private fun isStop(r: Row) = r.kind == "activity" && r.act == "stop" && !isSentNow(r)
    private fun folds(r: Row) = isStep(r) || (r.kind == "status" && !statusWarns(r.text)) || isStop(r) || isSentNow(r)
    private val STATUS_RETRY = Regex("""\btrying again\b""", RegexOption.IGNORE_CASE)
    private val STATUS_WARN = Regex("""\b(?:error|failed|fails|could not|couldn't|cannot|can't|did not|didn't|refused|denied|not connected|offline|limit|send it|switch the account|sign in|log in|stop it|move it)\b""", RegexOption.IGNORE_CASE)
    /** A status line with a warning or an error the person may have to act on (web turnfold.ts `statusWarns`): it never
     *  folds and Hide steps shows it. A retry Taskdesk makes by itself ("Trying again in 30 s") is no warning. */
    fun statusWarns(text: String?): Boolean { val t = text ?: ""; return !STATUS_RETRY.containsMatchIn(t) && STATUS_WARN.containsMatchIn(t) }
    private fun lastAt(r: Row) = r.end ?: r.at ?: 0.0
    /** A row of the agent's work, for the turn's time (web turnfold.ts `works`). */
    private fun works(r: Row) = r.kind != "user" && r.kind != "status" && r.kind != "command" && !(r.kind == "activity" && !isStop(r)) && !(r.kind == "tools" && r.by == "you")

    /** How long the agent worked in a turn (web turnfold.ts workTime): a question on a card starts the clock again. */
    private fun workTime(rows: List<Row>, idx: List<Int>, start: Double): Double? {
        if (!(start > 0)) return null
        var total = 0.0
        var from = start
        var to = start
        for (i in idx.drop(1)) {
            val r = rows[i]
            val at = r.at ?: 0.0
            if (r.kind == "user" && r.cardQ == true && at > to) {
                total += to - from
                from = at
                to = at
            }
            if (!works(r)) continue
            val t = lastAt(r)
            if (t > to) to = t
        }
        total += to - from
        return if (total >= 0) total else null
    }

    /** The mode in effect: the person's choice, else by the Developer switch (off: Hide steps; on or unknown: Fold). */
    fun mode(saved: String?, developer: Boolean?): Mode = Mode.of(saved) ?: if (developer == false) Mode.HIDE else Mode.FOLD

    /** The chat's rows in [mode] (web foldTurns). [live]: the agent works now; [liveSince]: when its turn started
     *  (task.turnStartedAt): every turn with a row from then on still runs. Without it, the last turn runs. */
    fun fold(rows: List<Row>, mode: Mode, live: Boolean = false, liveSince: Double? = null): List<Out> {
        if (mode == Mode.ALL) return rows.indices.map { Out.One(it) }
        val turns = mutableListOf<IntRange>()
        var from = 0
        rows.forEachIndexed { i, r ->
            if (startsTurn(r)) {
                if (i > from) turns.add(from until i)
                from = i
            }
        }
        if (from < rows.size) turns.add(from until rows.size)
        val out = mutableListOf<Out>()
        var lastEnd = 0.0
        turns.forEachIndexed { t, range ->
            val idx = range.toList()
            val running = live && (t == turns.lastIndex || (liveSince != null && idx.any { lastAt(rows[it]) >= liveSince }))
            // Hide steps while the turn runs: the agent's texts as they come, no step lines (the Working line shows the work).
            if (running) { idx.filter { mode != Mode.HIDE || !quietOut(rows[it]) }.forEach { out.add(Out.One(it)) }; return@forEachIndexed }
            // The texts that stay: the final answer (the last agent text with no Stop after it), the last agent text
            // before each card and every substantive text. Hide steps keeps the last text before a Stop: it shows no fold
            // line where the text could open again.
            val kept = HashSet<Int>()
            var last = -1
            for (i in idx) {
                if (rows[i].kind == "assistant" && substantive(rows[i].text)) kept.add(i)
                if (rows[i].kind == "assistant") last = i
                else if (rows[i].kind in CARD_KINDS) { if (last >= 0) kept.add(last); last = -1 }
                else if (isStop(rows[i]) && mode != Mode.HIDE) last = -1
            }
            if (last >= 0) kept.add(last)
            val startAt = maxOf(rows[range.first].at ?: 0.0, if (rows[range.first].kind == "user") lastEnd else 0.0)
            for (i in idx) if (works(rows[i])) lastEnd = maxOf(lastEnd, lastAt(rows[i]))
            val held = idx.filter { folds(rows[it]) || (rows[it].kind == "assistant" && it !in kept) }
            val heldSet = held.toHashSet()
            // Hide steps, a finished turn: the person's messages, the final answer, the cards (and errors, activity rows
            // such as "You stopped the agent"); no steps, no texts on the way, no fold line.
            if (mode == Mode.HIDE) { idx.filter { (it !in heldSet || isStop(rows[it])) && rows[it].kind != "compact" }.forEach { out.add(Out.One(it)) }; return@forEachIndexed }
            // Nothing of the agent's to fold (no step of its own, no Stop): as it is.
            if (held.none { (isStep(rows[it]) && works(rows[it])) || isStop(rows[it]) }) { idx.forEach { out.add(Out.One(it)) }; return@forEachIndexed }
            val ms = workTime(rows, idx, startAt)
            val stopped = held.any { isStop(rows[it]) }
            for (i in idx) {
                if (i == held[0]) out.add(Out.Fold("fold-" + rows[i].id, held, ms, stopped))
                else if (i !in heldSet) out.add(Out.One(i))
            }
        }
        return out
    }

    /** A turn's time as "45s", "2m 3s", "1h 4m" (the same words in every language). */
    fun time(ms: Double): String {
        val s = maxOf(1L, Math.round(ms / 1000))
        if (s < 60) return "${s}s"
        val m = s / 60
        if (m < 60) return if (s % 60 > 0) "${m}m ${s % 60}s" else "${m}m"
        val h = m / 60
        return if (m % 60 > 0) "${h}h ${m % 60}m" else "${h}h"
    }

    /** The fold's line: "Worked for 2m 3s", "Stopped after 1m", or "Worked" without times (very old rows). */
    fun label(ms: Double?, stopped: Boolean, tr: ToolTr): String =
        if (ms == null) tr(if (stopped) "Stopped" else "Worked", emptyMap())
        else tr(if (stopped) "Stopped after {time}" else "Worked for {time}", mapOf("time" to time(ms)))

    /** What the chat shows: one event (a tool run stands for its group, ToolGroups.collapse) or a folded turn. */
    sealed interface Shown {
        val id: String
        data class One(val e: ChatEvent) : Shown { override val id: String get() = e.id }
        data class Turn(override val id: String, val events: List<ChatEvent>, val ms: Double?, val stopped: Boolean) : Shown
    }

    /** The chat's rows (tool runs already collapsed, [runs] by their first row's id) in the person's mode. */
    fun shown(rows: List<ChatEvent>, runs: Map<String, List<ChatEvent>>, mode: Mode, live: Boolean, liveSince: Double?): List<Shown> {
        if (mode == Mode.ALL) return rows.map { Shown.One(it) }
        val read = rows.map { e ->
            val run = runs[e.id]
            if (run != null) {
                // The agent's calls give the group's time; a group of only commands the person ran is theirs.
                val calls = run.filter { it.kind == "tool" }
                if (calls.isEmpty()) Row(e.id, "tools", run.first().at, run.last().at, by = "you")
                else Row(e.id, "tools", calls.first().at, calls.last().at)
            } else {
                val activity = e.kind == "activity"
                Row(e.id, e.kind, e.at, null, e.by, if (activity) e.act else null, if ((activity && e.act == "stop") || e.kind == "assistant" || e.kind == "status") e.text else null, e.queued == true, e.cardQ != null)
            }
        }
        return fold(read, mode, live, liveSince).map {
            when (it) {
                is Out.One -> Shown.One(rows[it.i])
                is Out.Fold -> Shown.Turn(it.id, it.rows.map { i -> rows[i] }, it.ms, it.stopped)
            }
        }
    }
}
