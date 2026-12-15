package dev.taskdesk.mobile.push

/**
 * "Sound when a task needs you" on this phone, the pure part (tested in NeedsYouSoundRulesTest): like the web's switch and
 * Sound picker (web/sound.ts), with the system's sound as one more choice. An Android notification channel fixes its
 * sound when it is made, so each choice has a channel of its own: the system's sound keeps the old ids ("tasks",
 * "priority"), off is "<base>-silent", a Taskdesk sound "<base>-<id>". A change makes the new channel and deletes the
 * others (NeedsYouSound.apply).
 */
object NeedsYouSoundRules {
    /** The web's built-ins, in its order (web/soundtones.ts; web/soundwav.test.ts checks this list). */
    val builtins = listOf("chime", "pop", "ding", "marimba", "arpeggio", "knock")
    const val SYSTEM = "system"
    /** The default, as on the web: on, the chime. */
    const val FALLBACK = "chime"

    /** A saved pick that is no longer a choice (none yet, an older build's): the chime. */
    fun valid(id: String?): String = if (id == SYSTEM || id in builtins) id!! else FALLBACK

    /** The channel a task's notification goes to for this base ("tasks" or "priority"), switch and pick. */
    fun channelId(base: String, on: Boolean, pick: String?): String {
        if (!on) return "$base-silent"
        val id = valid(pick)
        return if (id == SYSTEM) base else "$base-$id"
    }

    /** Every channel id of a base: the ones not in use go. */
    fun allChannelIds(base: String): List<String> = listOf(base, "$base-silent") + builtins.map { "$base-$it" }

    /** The res/raw name of a built-in (the iPhone bundles the same files). */
    fun rawName(id: String) = "needs_$id"
}
