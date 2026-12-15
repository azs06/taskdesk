package dev.taskdesk.mobile

import kotlinx.serialization.Serializable

/** A subagent's progress on the step that started it (web/stepsub.ts; the same cases, shared/items/stepsub.cases.json).
 *  Closed, a quiet meta after the label ("Running · 12 tool uses · 1m 4s"); opened, its result summary. */
@Serializable
data class StepSub(
    val status: String = "",
    val toolUses: Double? = null,
    val tokens: Double? = null,
    val summary: String? = null,
    val startedAt: Double? = null,
    val endedAt: Double? = null,
) {
    companion object {
        /** A duration in short words that read the same in every language ("4s", "1m 4s", "1h 5m"; web/stepsub.ts stepTime). */
        fun time(ms: Double): String {
            val s = maxOf(1L, Math.round(ms / 1000))
            if (s < 60) return "${s}s"
            val m = s / 60
            if (m < 60) return if (s % 60 > 0) "${m}m ${s % 60}s" else "${m}m"
            val h = m / 60
            return if (m % 60 > 0) "${h}h ${m % 60}m" else "${h}h"
        }
        /** The meta line's parts in the app's language, joined by " · " ("" when there is nothing to say): the state
         *  (none when it finished well), the tool uses, the time it ran (to `now` while it runs). */
        fun meta(sub: StepSub?, now: Double, tr: ToolTr): String {
            if (sub == null) return ""
            val out = mutableListOf<String>()
            when (sub.status) {
                "running" -> out += tr("Running", emptyMap())
                "failed" -> out += tr("Failed", emptyMap())
                "stopped" -> out += tr("Stopped", emptyMap())
            }
            val n = sub.toolUses
            if (n != null && n.isFinite() && n > 0) out += if (n == 1.0) tr("1 tool use", emptyMap()) else tr("{n} tool uses", mapOf("n" to Math.round(n)))
            val start = sub.startedAt
            val end = if (sub.status == "running") now else sub.endedAt
            if (start != null && end != null && start.isFinite() && end.isFinite() && start > 0 && end >= start) out += time(end - start)
            return out.joinToString(" · ")
        }
    }
}
