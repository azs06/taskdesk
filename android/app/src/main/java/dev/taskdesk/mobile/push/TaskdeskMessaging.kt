package dev.taskdesk.mobile.push

import android.app.PendingIntent
import android.content.Intent
import androidx.core.app.NotificationCompat
import androidx.core.app.RemoteInput
import dev.taskdesk.mobile.ui.recommended
import androidx.core.app.NotificationManagerCompat
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import dev.taskdesk.mobile.MainActivity
import dev.taskdesk.mobile.R
import dev.taskdesk.mobile.TaskdeskApp

/**
 * FCM data messages from server/fcm.ts (the same fields as the iPhone's APNs payload), directly or sealed through
 * the push relay (PushSeal): the app builds the notification itself; a tap opens the task. `clear` (a retraction: the task no longer needs you) removes them.
 */
class TaskdeskMessaging : FirebaseMessagingService() {
    override fun onNewToken(token: String) = Push.register(this, token)

    override fun onMessageReceived(message: RemoteMessage) {
        // Through the push relay the data comes sealed (`e`, PushSeal): opened here with this phone's key.
        val d = PushSeal.dataOf(this, message.data) ?: return
        // Which saved server sent it (docs/multi-server-push.md); one this phone no longer has is ignored.
        val sid = d["sid"]?.takeIf { it.isNotEmpty() }
        val saved = dev.taskdesk.mobile.SavedServers.list(this)
        val entry = sid?.let { s -> saved.firstOrNull { it.id == s } }
        if (sid != null && entry == null && saved.isNotEmpty()) return
        val nm = NotificationManagerCompat.from(this)
        // A retraction clears only that server's notifications.
        d["clear"]?.split(',')?.filter { it.isNotBlank() }?.forEach { nm.cancel(Push.tag(sid, it), 1) }
        val title = d["title"] ?: return
        val taskId = d["taskId"]
        val open = Intent(this, MainActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP)
            .putExtra(MainActivity.EXTRA_TASK, taskId)
            .putExtra(MainActivity.EXTRA_OPEN, d["open"])
            .putExtra(MainActivity.EXTRA_GRANT, d["grant"])
            .putExtra(MainActivity.EXTRA_CLIP, d["clip"])
            .putExtra(MainActivity.EXTRA_SID, sid)
        // Each clip its own notification (clipboard_set, server/clipboard.ts), so a newer one does not replace it.
        val tag = Push.tag(sid, taskId ?: d["clip"]?.let { "clip-$it" } ?: d["open"] ?: "taskdesk")
        val pi = PendingIntent.getActivity(this, tag.hashCode(), open, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        // A priority task's card (push.ts `priority: "true"`): its own high-importance channel, shown as heads-up.
        val priority = taskId != null && d["priority"] == "true"
        val channel = when {
            // A task's channels play this phone's Needs you sound (NeedsYouSound).
            priority -> NeedsYouSound.channel(this, TaskdeskApp.CHANNEL_PRIORITY)
            taskId != null -> NeedsYouSound.channel(this, TaskdeskApp.CHANNEL_TASKS)
            else -> TaskdeskApp.CHANNEL_OTHER
        }
        val b = NotificationCompat.Builder(this, channel)
            .setSmallIcon(R.drawable.ic_stat)
            .setContentTitle(title)
            .setContentText(d["body"])
            .setStyle(NotificationCompat.BigTextStyle().bigText(d["body"]))
            .setSubText(d["subtitle"])
            .setAutoCancel(true)
            .setContentIntent(pi)
            .setPriority(if (priority) NotificationCompat.PRIORITY_MAX else if (d["urgent"] == "1" || taskId != null) NotificationCompat.PRIORITY_HIGH else NotificationCompat.PRIORITY_DEFAULT)
        if (priority) b.setCategory(NotificationCompat.CATEGORY_MESSAGE).setColor(0xFFB45309.toInt())
        // The card's buttons (server push.ts categoryOf, the iPhone's categories): the recommended option for a question,
        // Reply typed in the notification and Remind in 1 hour for every task's card, Archive for a done card.
        if (taskId != null) {
            // A Taskdesk-network server that is not the current one: its node would stop the current server's, so its
            // buttons open the app, which switches to it and does it there (an activity: Android does not let a
            // receiver open one after a notification's button).
            val inApp = entry?.mesh != null && entry.id != dev.taskdesk.mobile.SavedServers.current(this)
            fun action(name: String, mutable: Boolean = false, extra: Intent.() -> Unit): PendingIntent {
                // Reply's text is filled in by the system, so its intent must stay changeable.
                val flags = (if (mutable) PendingIntent.FLAG_MUTABLE else PendingIntent.FLAG_IMMUTABLE) or PendingIntent.FLAG_UPDATE_CURRENT
                val code = (tag + name).hashCode()
                return if (inApp) PendingIntent.getActivity(
                    this, code,
                    Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP)
                        .putExtra(MainActivity.EXTRA_ACTION, name).putExtra(MainActivity.EXTRA_TASK, taskId).putExtra(MainActivity.EXTRA_SID, sid)
                        .putExtra(NotificationActions.TASK, taskId).apply(extra),
                    flags,
                ) else PendingIntent.getBroadcast(
                    this, code,
                    Intent(this, NotificationActions::class.java).setAction(name).putExtra(NotificationActions.TASK, taskId).putExtra(NotificationActions.SID, sid).apply(extra),
                    flags,
                )
            }
            val answer = d["answer"]
            if (d["category"] == "td-ask-option" && answer != null) {
                b.addAction(0, recommended(answer).first.take(40), action(NotificationActions.ANSWER) { putExtra(NotificationActions.ASK, d["askId"]); putExtra(NotificationActions.TEXT, answer) })
            }
            val input = RemoteInput.Builder(NotificationActions.REPLY_TEXT).setLabel(dev.taskdesk.mobile.tr("Your answer")).build()
            b.addAction(
                NotificationCompat.Action.Builder(0, dev.taskdesk.mobile.tr("Reply"), action(NotificationActions.REPLY, mutable = true) { putExtra(NotificationActions.ASK, d["askId"]) })
                    .addRemoteInput(input).setAllowGeneratedReplies(false).build(),
            )
            b.addAction(0, dev.taskdesk.mobile.tr("Remind in 1 hour"), action(NotificationActions.REMIND) {})
            if (d["category"] == "td-done") b.addAction(0, dev.taskdesk.mobile.tr("Archive##verb"), action(NotificationActions.ARCHIVE) {})
        }
        // clipboard_set: Copy opens the app on the clip, which puts its text into the clipboard (MainActivity).
        if (d["open"] == "clipboard" && d["clip"] != null) b.addAction(0, dev.taskdesk.mobile.tr("Copy"), pi)
        val n = b.build()
        runCatching { nm.notify(tag, 1, n) } // SecurityException when notifications are not allowed: nothing to show
    }
}
