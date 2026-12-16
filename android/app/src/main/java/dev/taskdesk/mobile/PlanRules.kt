package dev.taskdesk.mobile

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

/**
 * The agent's step list as the server keeps it (Task.plan: server/store.ts syncPlan reads Claude Code's
 * TaskCreate/TaskUpdate and TodoWrite, web/plan.ts), already in work order: done steps in the order they were finished,
 * then the ones in progress, then the open ones. The app only shows it (ui/Steps.kt); the same cases as the web and iOS
 * check it (shared/feed/workline.cases.json, PlanRulesTest). Pure.
 */
object PlanRules {
    @Serializable
    enum class Status(val wire: String) {
        @SerialName("pending") PENDING("pending"),
        @SerialName("in_progress") IN_PROGRESS("in_progress"),
        @SerialName("completed") COMPLETED("completed"),
    }

    /** `at`: when the step last moved on (1, 2, 3, …). A status this app does not know reads as open (the app's Json
     *  coerces it to the default), never as a failed decode of the whole task. */
    @Serializable
    data class Item(val id: String = "", val content: String = "", val activeForm: String? = null, val status: Status = Status.PENDING, val at: Int? = null) {
        /** What the step does right now while in progress, else its name. */
        val text: String get() = if (status == Status.IN_PROGRESS && !activeForm.isNullOrEmpty()) activeForm else content
    }
    data class Head(val done: Int, val of: Int, val index: Int)

    /** Steps show only when they help: two or more. */
    fun shows(plan: List<Item>?): Boolean = (plan?.size ?: 0) >= 2

    /** The step in progress (the newest one started, else the first open one) and the counts, for one line. */
    fun head(plan: List<Item>): Head {
        val done = plan.count { it.status == Status.COMPLETED }
        var index = plan.indexOfLast { it.status == Status.IN_PROGRESS }
        if (index < 0) index = plan.indexOfFirst { it.status != Status.COMPLETED }
        return Head(done, plan.size, index)
    }
}
