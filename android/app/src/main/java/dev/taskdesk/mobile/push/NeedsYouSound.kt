package dev.taskdesk.mobile.push

import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.ContentResolver
import android.content.Context
import android.media.AudioAttributes
import android.media.RingtoneManager
import android.net.Uri
import dev.taskdesk.mobile.R
import dev.taskdesk.mobile.TaskdeskApp
import dev.taskdesk.mobile.tr
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow

/**
 * "Sound when a task needs you" on this phone (Settings › Notifications), like the web's switch and Sound picker: a task's
 * notification plays one of Taskdesk's own sounds (res/raw, the web's built-ins made by scripts/phone-sounds.ts), the
 * system's sound, or none. The app builds every notification itself (TaskdeskMessaging), sealed or not, so the sound
 * comes from this phone's choice through the channel it posts to (NeedsYouSoundRules); in the foreground too. This
 * device only.
 */
object NeedsYouSound {
    private const val PREFS = "push"
    private const val ON = "soundOn"
    private const val PICK = "sound"
    private val _on = MutableStateFlow(true)
    private val _pick = MutableStateFlow(NeedsYouSoundRules.FALLBACK)
    private var loaded = false

    val on: StateFlow<Boolean> get() = _on
    val pick: StateFlow<String> get() = _pick

    fun load(ctx: Context) {
        if (loaded) return
        loaded = true
        val p = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        _on.value = p.getBoolean(ON, true)
        _pick.value = NeedsYouSoundRules.valid(p.getString(PICK, null))
    }

    /** Saves the switch and pick, and moves the task channels to the new sound. */
    fun set(ctx: Context, on: Boolean, pick: String) {
        load(ctx)
        _on.value = on
        _pick.value = NeedsYouSoundRules.valid(pick)
        ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putBoolean(ON, on).putString(PICK, _pick.value).apply()
        TaskdeskApp.createChannels(ctx)
    }

    /** The channel of a task's notification ("tasks" or "priority" as the base). */
    fun channel(ctx: Context, base: String): String {
        load(ctx)
        return NeedsYouSoundRules.channelId(base, _on.value, _pick.value)
    }

    /** The bundled sounds by id: referenced here, so resource shrinking keeps them. */
    private fun raw(id: String): Int = when (id) {
        "pop" -> R.raw.needs_pop
        "ding" -> R.raw.needs_ding
        "marimba" -> R.raw.needs_marimba
        "arpeggio" -> R.raw.needs_arpeggio
        "knock" -> R.raw.needs_knock
        else -> R.raw.needs_chime
    }

    private fun uri(ctx: Context, id: String): Uri =
        if (id == NeedsYouSoundRules.SYSTEM) RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION)
        else Uri.parse("${ContentResolver.SCHEME_ANDROID_RESOURCE}://${ctx.packageName}/${raw(id)}")

    /** The name of a choice in the app's language (the web's built-in names). */
    fun name(id: String): String = when (id) {
        NeedsYouSoundRules.SYSTEM -> tr("System sound")
        "chime" -> tr("Chime")
        "pop" -> tr("Pop")
        "ding" -> tr("Ding")
        "marimba" -> tr("Marimba")
        "arpeggio" -> tr("Arpeggio")
        else -> tr("Knock")
    }

    /** Makes the task channel of [base] for the current choice (name and look from [make]) and deletes its others. */
    fun makeChannel(ctx: Context, nm: NotificationManager, base: String, make: (id: String) -> NotificationChannel) {
        load(ctx)
        val id = channel(ctx, base)
        val ch = make(id)
        when {
            !_on.value -> ch.setSound(null, null)
            _pick.value != NeedsYouSoundRules.SYSTEM -> ch.setSound(
                uri(ctx, _pick.value),
                AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build(),
            )
        }
        nm.createNotificationChannel(ch)
        NeedsYouSoundRules.allChannelIds(base).filter { it != id }.forEach { runCatching { nm.deleteNotificationChannel(it) } }
    }

    /** Plays a choice once, as picking a sound does on the web. */
    fun preview(ctx: Context, id: String) {
        runCatching { RingtoneManager.getRingtone(ctx, uri(ctx, NeedsYouSoundRules.valid(id)))?.play() }
    }
}
