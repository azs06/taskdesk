package dev.taskdesk.mobile

import dev.taskdesk.mobile.api.ChatEvent
import kotlinx.serialization.Serializable

/**
 * How much of the agent's work the chat shows (the person's setting "Steps in the chat"): a port of web/turnfold.ts,
 * which has the rules; all three apps run web/turnfold.cases.json (TurnFoldTest). A finished turn folds into one line
 * "Worked for 2m 3s" (or "Stopped after 1m"), all steps show, or only messages and cards. A running turn never folds.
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
     *  happened (a group: its first call, `end` its last), and for messages who sent them. */
    @Serializable
    data class Row(
        val id: String,
        val kind: String,
        val at: Double? = null,
        val end: Double? = null,
        val by: String? = null,
        val act: String? = null,
        val queued: Boolean? = null,
        val cardQ: Boolean? = null,
    )

    /** One row of what the chat shows: a row of the input (its index) or a fold holding some of them. */
    sealed interface Out {
        data class One(val i: Int) : Out
        data class Fold(val id: String, val rows: List<Int>, val ms: Double?, val stopped: Boolean) : Out
    }

    private val STEP_KINDS = setOf("tool", "command", "tools", "orchestrator")
    private val CARD_KINDS = setOf("ask", "done", "stack")
    fun isStep(r: Row) = r.kind in STEP_KINDS
    private fun startsTurn(r: Row) = r.kind == "user" && r.by != "orchestrator" && r.queued != true && r.cardQ != true
    private fun isStop(r: Row) = r.kind == "activity" && r.act == "stop"
    private fun folds(r: Row) = isStep(r) || r.kind == "status" || isStop(r)
    private fun lastAt(r: Row) = r.end ?: r.at ?: 0.0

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
        turns.forEachIndexed { t, range ->
            val idx = range.toList()
            val running = live && (t == turns.lastIndex || (liveSince != null && idx.any { lastAt(rows[it]) >= liveSince }))
            // Hide steps while the turn runs: the agent's texts as they come, no step lines (the Working line shows the work).
            if (running) { idx.filter { mode != Mode.HIDE || !isStep(rows[it]) }.forEach { out.add(Out.One(it)) }; return@forEachIndexed }
            // The final answer: the last agent text with no card (it is the answer then) and no Stop after it.
            var final = -1
            for (i in idx) {
                if (rows[i].kind == "assistant") final = i else if (rows[i].kind in CARD_KINDS || isStop(rows[i])) final = -1
            }
            val held = idx.filter { folds(rows[it]) || (rows[it].kind == "assistant" && it != final) }
            val heldSet = held.toHashSet()
            // Hide steps, a finished turn: the person's messages, the final answer, the cards (and errors, activity rows
            // such as "You stopped the agent"); no steps, no texts on the way, no fold line.
            if (mode == Mode.HIDE) { idx.filter { it !in heldSet || isStop(rows[it]) }.forEach { out.add(Out.One(it)) }; return@forEachIndexed }
            if (held.none { isStep(rows[it]) || isStop(rows[it]) }) { idx.forEach { out.add(Out.One(it)) }; return@forEachIndexed }
            val start = rows[range.first].at ?: 0.0
            val end = idx.maxOf { lastAt(rows[it]) }
            val ms = if (start > 0 && end >= start) end - start else null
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
            if (run != null) Row(e.id, "tools", run.first().at, run.last().at)
            else Row(e.id, e.kind, e.at, null, e.by, if (e.kind == "activity") e.act else null, e.queued == true, e.cardQ != null)
        }
        return fold(read, mode, live, liveSince).map {
            when (it) {
                is Out.One -> Shown.One(rows[it.i])
                is Out.Fold -> Shown.Turn(it.id, it.rows.map { i -> rows[i] }, it.ms, it.stopped)
            }
        }
    }
}
