package dev.taskdesk.mobile

import dev.taskdesk.mobile.api.ChatEvent
import dev.taskdesk.mobile.gen.ActivityItem
import dev.taskdesk.mobile.gen.AssistantMessageItem
import dev.taskdesk.mobile.gen.BrowserItem
import dev.taskdesk.mobile.gen.ChatItem
import dev.taskdesk.mobile.gen.CommandItem
import dev.taskdesk.mobile.gen.CompactionItem
import dev.taskdesk.mobile.gen.ComputerItem
import dev.taskdesk.mobile.gen.DynamicToolItem
import dev.taskdesk.mobile.gen.ErrorItem
import dev.taskdesk.mobile.gen.FileChangeItem
import dev.taskdesk.mobile.gen.ItemStatus
import dev.taskdesk.mobile.gen.NoticeItem
import dev.taskdesk.mobile.gen.ReasoningItem
import dev.taskdesk.mobile.gen.RequestItem
import dev.taskdesk.mobile.gen.SearchItem
import dev.taskdesk.mobile.gen.SubagentItem
import dev.taskdesk.mobile.gen.TodoListItem
import dev.taskdesk.mobile.gen.Tone
import dev.taskdesk.mobile.gen.UserMessageItem
import dev.taskdesk.mobile.gen.WebItem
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
        val tone: String? = null,
        val keep: Boolean? = null,
        val running: Boolean? = null,
        val files: List<String>? = null,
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
    )
    private val LIST_ITEM = Regex("""^[ \t]*(?:[-*+]|\d{1,3}[.)])[ \t]+\S""", RegexOption.MULTILINE)
    private val PARAGRAPH_BREAK = Regex("""\n[ \t]*\n""")

    /** An agent text that stays visible in a finished turn although more work came after it (shared/feed/turnfold.ts
     *  `substantive`): markdown structure, two or more list items, three or more paragraphs, or
     *  [SUBSTANTIVE_CHARS] characters. A single `[label](url)` link alone no longer makes a short text substantive. */
    fun substantive(text: String?): Boolean {
        val t = (text ?: "").trim()
        if (t.isEmpty()) return false
        if (t.length >= SUBSTANTIVE_CHARS) return true
        if (MARKS.any { it.containsMatchIn(t) }) return true
        if (LIST_ITEM.findAll(t).count() >= 2) return true
        return t.split(PARAGRAPH_BREAK).count { it.isNotBlank() } >= 3
    }

    /** A notice tone that stays visible (never folds, shown in Hide steps): `warn` or `danger`. */
    fun toneWarns(tone: String?): Boolean = tone == "warn" || tone == "danger"

    private val STEP_KINDS = setOf("tool", "command", "tools", "orchestrator")
    private val CARD_KINDS = setOf("ask", "done", "stack")
    fun isStep(r: Row) = r.kind in STEP_KINDS
    /** A grey line Hide steps leaves out too: the context compaction or a pre-folded turn. */
    private fun quietOut(r: Row) = isStep(r) || r.kind == "compact" || r.kind == "fold"
    private fun startsTurn(r: Row) = r.kind == "user" && r.by != "orchestrator" && r.queued != true && r.cardQ != true
    /** "Sent now: the current step was stopped": a queued message went in at once; the turn goes on. */
    private fun isSentNow(r: Row) = r.kind == "activity" && r.act == "stop" && (r.text ?: "").startsWith("Sent now")
    /** The person (or another task's agent) stopped the turn. */
    private fun isStop(r: Row) = r.kind == "activity" && r.act == "stop" && !isSentNow(r)
    private fun folds(r: Row) = (isStep(r) && r.running != true) || (r.kind == "status" && !toneWarns(r.tone)) || isStop(r) || isSentNow(r)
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
            // immediately before each card (with no step between it and the card) and every substantive text. Hide
            // steps keeps the last text before a Stop: it shows no fold line where the text could open again.
            val kept = HashSet<Int>()
            var last = -1
            var lastForCard = -1
            for (i in idx) {
                if (rows[i].kind == "assistant" && substantive(rows[i].text)) kept.add(i)
                if (rows[i].kind == "assistant") { last = i; lastForCard = i }
                else if (isStep(rows[i])) lastForCard = -1
                else if (rows[i].kind in CARD_KINDS) { if (lastForCard >= 0) kept.add(lastForCard); last = -1; lastForCard = -1 }
                else if (isStop(rows[i]) && mode != Mode.HIDE) { last = -1; lastForCard = -1 }
            }
            if (last >= 0) kept.add(last)
            val startAt = maxOf(rows[range.first].at ?: 0.0, if (rows[range.first].kind == "user") lastEnd else 0.0)
            for (i in idx) if (works(rows[i])) lastEnd = maxOf(lastEnd, lastAt(rows[i]))
            val held = idx.filter { i ->
                val r = rows[i]
                if (r.running == true) false
                else if (mode == Mode.FOLD && r.keep != null) !r.keep
                else if (mode == Mode.HIDE && r.keep != null && r.kind != "assistant" && !isStop(r)) !r.keep
                else if (mode == Mode.HIDE && r.kind == "assistant" && r.keep == true) false
                else folds(r) || (r.kind == "assistant" && i !in kept)
            }
            val heldSet = held.toHashSet()
            // Hide steps, a finished turn: the person's messages, the final answer, the cards (and errors, activity rows
            // such as "You stopped the agent"); no steps, no texts on the way, no fold line.
            if (mode == Mode.HIDE) { idx.filter { (it !in heldSet || isStop(rows[it])) && rows[it].kind != "compact" && rows[it].kind != "fold" }.forEach { out.add(Out.One(it)) }; return@forEachIndexed }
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

    /** Server-computed `keep` flag on a typed [ChatItem]. */
    fun itemKeep(it: ChatItem?): Boolean? = when (it) {
        is UserMessageItem -> it.keep
        is AssistantMessageItem -> it.keep
        is ReasoningItem -> it.keep
        is CommandItem -> it.keep
        is FileChangeItem -> it.keep
        is SearchItem -> it.keep
        is WebItem -> it.keep
        is BrowserItem -> it.keep
        is ComputerItem -> it.keep
        is DynamicToolItem -> it.keep
        is SubagentItem -> it.keep
        is TodoListItem -> it.keep
        is RequestItem -> it.keep
        is NoticeItem -> it.keep
        is ErrorItem -> it.keep
        is CompactionItem -> it.keep
        is ActivityItem -> it.keep
        else -> null
    }

    /** Whether an event is a running subagent that stays visible when its turn folds. */
    fun isRunningSubagent(e: ChatEvent): Boolean {
        val it = e.item
        if (it is SubagentItem) return it.status == ItemStatus.RUNNING
        return e.kind == "tool" && e.sub?.status == "running"
    }

    /** Edited file paths of one event (from `file_change` item, legacy edit fields, or a server-folded stub). */
    fun editedFilesOf(e: ChatEvent): List<String> {
        val it = e.item
        if (it is FileChangeItem && it.path.isNotEmpty()) return listOf(it.path)
        if (e.kind == "fold" && !e.files.isNullOrEmpty()) return e.files.filter { f -> f.isNotEmpty() }
        if (e.kind == "tool" && e.act == "edit") {
            val f = e.labelVars?.get("file")
            if (!f.isNullOrEmpty()) return listOf(f)
        }
        return emptyList()
    }

    private fun noticeTone(e: ChatEvent): String? {
        val it = e.item
        if (it is NoticeItem) {
            return when (it.tone) {
                Tone.INFO -> "info"
                Tone.RETRY -> "retry"
                Tone.WARN -> "warn"
                Tone.DANGER -> "danger"
                Tone.UNKNOWN -> e.tone
            }
        }
        return e.tone
    }

    /** What the chat shows: one event (a tool run stands for its group, ToolGroups.collapse) or a folded turn. */
    sealed interface Shown {
        val id: String
        data class One(val e: ChatEvent) : Shown { override val id: String get() = e.id }
        data class Turn(override val id: String, val events: List<ChatEvent>, val ms: Double?, val stopped: Boolean, val foldId: String? = null) : Shown
    }

    private fun toRow(e: ChatEvent, run: List<ChatEvent>?): Row {
        if (run != null) {
            val running = run.any(::isRunningSubagent)
            val allHaveKeep = run.isNotEmpty() && run.all { itemKeep(it.item) != null }
            val keep = if (allHaveKeep) run.any { itemKeep(it.item) == true } else null
            val files = run.flatMap(::editedFilesOf).distinct()
            // The agent's calls give the group's time; a group of only commands the person ran is theirs.
            val calls = run.filter { it.kind == "tool" }
            return if (calls.isEmpty()) Row(e.id, "tools", run.first().at, run.last().at, by = "you", keep = keep, running = if (running) true else null, files = files.ifEmpty { null })
            else Row(e.id, "tools", calls.first().at, calls.last().at, keep = keep, running = if (running) true else null, files = files.ifEmpty { null })
        }
        val activity = e.kind == "activity"
        val files = editedFilesOf(e)
        return Row(
            id = e.id,
            kind = e.kind,
            at = e.at,
            end = null,
            by = e.by,
            act = if (activity) e.act else null,
            text = if ((activity && e.act == "stop") || e.kind == "assistant" || e.kind == "status") e.text else null,
            queued = e.queued == true,
            cardQ = e.cardQ != null,
            tone = noticeTone(e),
            keep = itemKeep(e.item),
            running = if (isRunningSubagent(e)) true else null,
            files = files.ifEmpty { null },
        )
    }

    private fun toShown(e: ChatEvent): Shown =
        if (e.kind == "fold") Shown.Turn(e.id, emptyList(), e.ms, e.stopped == true, foldId = e.foldId)
        else Shown.One(e)

    /** The chat's rows (tool runs already collapsed, [runs] by their first row's id) in the person's mode. */
    fun shown(rows: List<ChatEvent>, runs: Map<String, List<ChatEvent>>, mode: Mode, live: Boolean, liveSince: Double?): List<Shown> {
        if (mode == Mode.ALL) return rows.map(::toShown)
        val read = rows.map { e -> toRow(e, runs[e.id]) }
        return fold(read, mode, live, liveSince).map {
            when (it) {
                is Out.One -> toShown(rows[it.i])
                is Out.Fold -> Shown.Turn(it.id, it.rows.map { i -> rows[i] }, it.ms, it.stopped, foldId = null)
            }
        }
    }

    /** Deduplicated edited file paths for each finished turn that edited files, keyed by the id of that turn's last
     *  shown item in [shownList]. */
    fun turnFiles(rows: List<ChatEvent>, runs: Map<String, List<ChatEvent>>, shownList: List<Shown>, live: Boolean, liveSince: Double?): Map<String, List<String>> {
        val read = rows.map { e -> toRow(e, runs[e.id]) }
        val turns = mutableListOf<IntRange>()
        var from = 0
        read.forEachIndexed { i, r ->
            if (startsTurn(r)) {
                if (i > from) turns.add(from until i)
                from = i
            }
        }
        if (from < read.size) turns.add(from until read.size)
        val shownKeyOf = HashMap<String, String>()
        for (s in shownList) {
            when (s) {
                is Shown.One -> shownKeyOf[s.id] = s.id
                is Shown.Turn -> {
                    shownKeyOf[s.id] = s.id
                    for (e in s.events) shownKeyOf[e.id] = s.id
                }
            }
        }
        val out = LinkedHashMap<String, List<String>>()
        turns.forEachIndexed { t, range ->
            val idx = range.toList()
            val running = live && (t == turns.lastIndex || (liveSince != null && idx.any { lastAt(read[it]) >= liveSince }))
            if (running) return@forEachIndexed
            val files = LinkedHashSet<String>()
            for (i in idx) read[i].files?.forEach { if (it.isNotEmpty()) files.add(it) }
            if (files.isEmpty()) return@forEachIndexed
            for (i in idx.reversed()) {
                val k = shownKeyOf[rows[i].id]
                if (k != null) { out[k] = files.toList(); break }
            }
        }
        return out
    }

    /** The "N files changed" line at the end of a turn that edited files. */
    fun filesChangedLabel(count: Int, tr: ToolTr): String =
        tr(if (count == 1) "{n} file changed" else "{n} files changed", mapOf("n" to count.toString()))
}
