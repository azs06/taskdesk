package dev.taskdesk.mobile.ui

import dev.taskdesk.mobile.tr
import android.content.Context
import android.content.Intent
import android.provider.Settings
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.LifecycleResumeEffect
import dev.taskdesk.mobile.SettingsTree
import dev.taskdesk.mobile.TaskdeskApp
import dev.taskdesk.mobile.push.NeedsYouSound
import dev.taskdesk.mobile.push.NeedsYouSoundRules
import dev.taskdesk.mobile.push.NotifyKinds
import dev.taskdesk.mobile.push.Push
import kotlinx.coroutines.launch

/** Settings › Notifications, like the iPhone's NotificationsView: this phone's main switch, its status, a test, then What
 *  reaches this device, one switch per kind (server/push.ts NOTIFY_KINDS, sent as `off`). A Column of rows for one item
 *  of the page's list. */
@Composable
fun NotificationsSection(demo: Boolean) {
    val p = LocalPalette.current
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    remember { Push.load(ctx) }
    val enabled by Push.enabled.collectAsState()
    val off by Push.off.collectAsState()
    val configured by Push.configured.collectAsState()
    remember { NeedsYouSound.load(ctx) }
    val soundOn by NeedsYouSound.on.collectAsState()
    val soundPick by NeedsYouSound.pick.collectAsState()
    var osAllowed by remember { mutableStateOf(Push.osAllowed(ctx)) }
    var testResult by remember { mutableStateOf<String?>(null) }
    var testing by remember { mutableStateOf(false) }
    // Back from Android's settings: read the permission again, and tell Taskdesk when it changed.
    LifecycleResumeEffect(Unit) {
        val now = Push.osAllowed(ctx)
        if (now != osAllowed) { osAllowed = now; Push.register(ctx) }
        onPauseOrDispose {}
    }
    val built = TaskdeskApp.pushBuilt
    val on = enabled && osAllowed
    Column {
        Spacer8()
        Toggle(tr(SettingsTree.Notifications.NOTIFICATIONS), null, on, built) { v ->
            if (v && !osAllowed) openAppNotificationSettings(ctx)
            else { testResult = null; Push.setEnabled(ctx, v) }
        }
        val status = when {
            !built -> tr("Not in this build")
            !osAllowed -> tr("Off in Android settings")
            enabled && configured == false -> tr("Taskdesk cannot reach this phone")
            else -> null
        }
        status?.let { s -> Text(tr("Status: {status}", "status" to s), style = MaterialTheme.typography.bodySmall, color = p.inkMuted, modifier = Modifier.padding(horizontal = 16.dp, vertical = 4.dp)) }
        if (built && !osAllowed) {
            TextButton(onClick = { openAppNotificationSettings(ctx) }, modifier = Modifier.padding(horizontal = 4.dp)) { Text(tr("Open Android settings")) }
        } else if (built && enabled && !demo) {
            TextButton(
                onClick = { testing = true; scope.launch { testResult = Push.test(ctx); testing = false } },
                enabled = !testing,
                modifier = Modifier.padding(horizontal = 4.dp),
            ) { Text(if (testing) tr("Sending…") else tr("Send a test notification")) }
        }
        HelpText(
            testResult?.let { tr(it) } ?: when {
                !built -> tr("This build of the app has no push notifications (it was built without a Firebase project). Everything else works: open the app to see what needs you.")
                enabled && configured == false -> tr("Taskdesk has no Firebase key for this app and its push relay is off or not reachable. Its admin adds the key or leaves TASKDESK_PUSH_RELAY on (docs/android.md). Open the app to see what needs you.")
                on -> tr("A tap opens the task or the request. This device only.")
                else -> tr("Off: Taskdesk sends this phone no notifications. Requests for your computer and protected accounts still wait in the app.")
            },
            Modifier.padding(horizontal = 16.dp, vertical = 4.dp),
        )
        if (built && on) {
            // Sound when a task needs you, like the web's switch and Sound picker (NeedsYouSound): picking plays it.
            Toggle(tr(SettingsTree.Notifications.SOUND), null, soundOn, true) { v -> NeedsYouSound.set(ctx, v, soundPick) }
            if (soundOn) SoundRow(soundPick) { id -> NeedsYouSound.set(ctx, true, id); NeedsYouSound.preview(ctx, id) }
            HelpText(tr("Plays on a task's notification, also while the app is open. System sound: this device's own. This device only."), Modifier.padding(horizontal = 16.dp, vertical = 4.dp))
            Head(tr(SettingsTree.Notifications.REACHES))
            NotifyKinds.all.forEach { k ->
                Toggle(tr(k.title), tr(k.detail), k.id !in off, true) { v -> Push.setKind(ctx, k.id, v) }
            }
            HelpText(tr("What you turn off still waits in the app. This device only."), Modifier.padding(horizontal = 16.dp, vertical = 4.dp))
        }
    }
}

/** The Sound picker: the web's built-ins, then the system's sound. */
@Composable
private fun SoundRow(current: String, onPick: (String) -> Unit) {
    var open by remember { mutableStateOf(false) }
    Box {
        SettingsRow(tr("Sound"), value = NeedsYouSound.name(current), onClick = { open = true }, chevron = false)
        DropdownMenu(open, onDismissRequest = { open = false }, modifier = Modifier.align(Alignment.TopEnd)) {
            (NeedsYouSoundRules.builtins + NeedsYouSoundRules.SYSTEM).forEach { id ->
                DropdownMenuItem(
                    text = { Text(NeedsYouSound.name(id), fontWeight = if (id == current) FontWeight.SemiBold else null) },
                    onClick = { open = false; onPick(id) },
                )
            }
        }
    }
}

@Composable
private fun Toggle(title: String, sub: String?, on: Boolean, enabled: Boolean, onChange: (Boolean) -> Unit) {
    val p = LocalPalette.current
    Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f).padding(end = 12.dp)) {
            Text(title, color = p.ink)
            if (sub != null) HelpText(sub)
        }
        Switch(checked = on, onCheckedChange = onChange, enabled = enabled, colors = tdSwitchColors())
    }
}

/** Android's own notification page for this app (the person turns the permission back on there). */
private fun openAppNotificationSettings(ctx: Context) {
    val i = Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, ctx.packageName).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    runCatching { ctx.startActivity(i) }
}
