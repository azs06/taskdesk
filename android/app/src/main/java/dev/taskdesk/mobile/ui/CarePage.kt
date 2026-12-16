package dev.taskdesk.mobile.ui

import dev.taskdesk.mobile.tr
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import dev.taskdesk.mobile.BugReports
import dev.taskdesk.mobile.CareRules
import dev.taskdesk.mobile.DeviceRow
import dev.taskdesk.mobile.ServerInfo
import dev.taskdesk.mobile.SeenDevice
import dev.taskdesk.mobile.vault.MacPage
import androidx.activity.compose.BackHandler
import dev.taskdesk.mobile.SettingsTree
import dev.taskdesk.mobile.api.BugReportsPage
import dev.taskdesk.mobile.api.CareFailure
import dev.taskdesk.mobile.api.CareStatus
import dev.taskdesk.mobile.vault.Note
import kotlinx.coroutines.launch
import java.text.DateFormat
import java.util.Date

/**
 * Settings › Maintenance (docs/care.md), the web's Care section on the phone and the iPhone's CareView, in the groups of
 * web/settings.cases.json (SettingsTree.Care): Updates (the state, Update now) and Update settings (ServerPage.kt's
 * blocks), Automatic repairs (the nightly care run), Bug reports, the failures of the last 7 days (on their own page
 * behind Show all failures; a tap opens the task), and Advanced (repairs at once, reports of problems in Taskdesk itself,
 * the offer of a report on an error). Words from CareRules. `load` null: the demo, only Bug reports.
 */
@Composable
fun CarePage(
    load: (suspend () -> CareStatus)?,
    set: (suspend (Map<String, Any?>) -> CareStatus)?,
    offline: Boolean,
    bugReports: BugReportsPage?,
    reportBug: () -> Unit,
    showBugs: () -> Unit,
    openTask: (String) -> Unit,
    loadServer: (suspend () -> ServerState?)?,
    askUpdate: (suspend (Map<String, Any?>) -> dev.taskdesk.mobile.api.ServerUpdate)?,
    openUrl: (String) -> Unit,
    bugOffers: (Boolean) -> Unit,
    onBack: () -> Unit,
    /** The service's calls (null: the demo): Versions (`/api/devices`) and Your computers (`/api/mac`). */
    call: SettingsCall? = null,
    isServer: Boolean = false,
) {
    val p = LocalPalette.current
    val scope = rememberCoroutineScope()
    var care by remember { mutableStateOf<CareStatus?>(null) }
    var failed by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    var note by remember { mutableStateOf<Note?>(null) }
    var reportsOpen by remember { mutableStateOf(false) }
    var advanced by remember { mutableStateOf(false) }
    var failuresOpen by remember { mutableStateOf(false) }
    val t = SettingsTree.Care
    val updates = rememberServerUpdates(
        if (load != null) loadServer else null, askUpdate,
        call?.let { c -> { c.read<dev.taskdesk.mobile.api.ServerUpdate>("/api/server-update") } },
    )
    var devices by remember { mutableStateOf<List<SeenDevice>?>(null) }
    var computers by remember { mutableStateOf<List<MacPage.Paired>>(emptyList()) }
    var computerNote by remember { mutableStateOf<Note?>(null) }
    var computerBusy by remember { mutableStateOf(false) }
    suspend fun loadDevices() {
        val c = call ?: return
        runCatching { c.read<DeviceList>("/api/devices") }.onSuccess { devices = it.devices }
        if (isServer) runCatching { c.read<MacPage>("/api/mac") }.onSuccess { computers = it.macs }
    }
    LaunchedEffect(call != null, isServer) { loadDevices() }
    fun pickChannel(m: MacPage.Paired, channel: String) = scope.launch {
        val c = call ?: return@launch
        computerBusy = true
        runCatching { c.send<ChannelAnswer>("/api/mac/update-channel", mapOf("channel" to channel, "mac" to m.id)) }
            .onSuccess { a ->
                computerNote = Note(true, tr("{computer} follows {channel} from its next update (never back to an older version)", "computer" to m.label, "channel" to ServerInfo.channelName(a.channel)))
                loadDevices()
            }
            .onFailure { computerNote = Note(false, it.message ?: tr("Did not work")) }
        computerBusy = false
    }

    // Update now on a paired computer (POST /api/mac/update): its own install updates; the steps come with /api/mac.
    var updatingMac by remember { mutableStateOf<String?>(null) }
    fun updateComputer(m: MacPage.Paired) = scope.launch {
        val c = call ?: return@launch
        updatingMac = m.id
        runCatching { c.send<UpdateAnswer>("/api/mac/update", mapOf("mac" to m.id)) }
            .onSuccess { a ->
                computerNote = Note(true, when (a.state) {
                    "latest" -> tr("Taskdesk on {computer} is up to date", "computer" to m.label)
                    "package" -> tr("Taskdesk on {computer} is updated by its system's package manager (sudo apt upgrade or sudo dnf upgrade)", "computer" to m.label)
                    else -> tr("Updating Taskdesk on {computer}…", "computer" to m.label)
                })
                loadDevices()
            }
            .onFailure { computerNote = Note(false, it.message ?: tr("Did not work")) }
        updatingMac = null
    }
    // While an update runs on one of them: read the computers again every 2 s for its steps.
    val anyRunning = computers.any { m -> m.info?.update?.let { !CareRules.ended(it) } == true }
    LaunchedEffect(anyRunning) {
        while (anyRunning) {
            kotlinx.coroutines.delay(2_000)
            val c = call ?: break
            runCatching { c.read<MacPage>("/api/mac") }.onSuccess { computers = it.macs }
        }
    }

    LaunchedEffect(Unit) {
        if (load != null) runCatching { load() }.onSuccess { care = it; failed = null }.onFailure { if (care == null) failed = it.message ?: tr("Could not load") }
    }

    fun change(body: Map<String, Any?>, done: String) = scope.launch {
        val s = set ?: return@launch
        busy = true
        runCatching { s(body) }.onSuccess { care = it; note = Note(true, done) }.onFailure { note = Note(false, it.message ?: tr("Did not work")) }
        busy = false
    }

    // Show all failures: the failures of the last 7 days on their own page, like the reported bugs.
    val shown = care
    if (failuresOpen && shown != null) {
        BackHandler { failuresOpen = false }
        Page(tr(t.FAILURES), { failuresOpen = false }) {
            if (shown.summary.total > 0) item { Head(tr("{open} open, {fixed} fixed", "open" to shown.summary.open, "fixed" to shown.summary.fixed)) }
            if (shown.failures.isEmpty()) item { Plain(tr("None")) }
            shown.failures.forEach { f -> item(key = "f-" + f.id) { FailureRow(f, openTask, openUrl) } }
            item { SetFoot(tr("Failed scheduled runs, gates that failed or were too slow, schedules Taskdesk paused, stuck Bots and errors. Tap one to open its chat.")) }
        }
        return
    }

    Page(tr(SettingsTree.section("care").key), onBack) {
        note?.let { n -> item { NoteRow(n) } }
        updates?.note?.let { n -> item { NoteRow(n) } }
        val c = care
        // Updates and Update settings first (the server's own state; a single computer's from the care status).
        if (updates != null) {
            trackBlock(updates, offline)
            progressBlock(updates, offline)
            updatesBlock(updates, offline, c?.let { CareRules.updateLine(it.update).text })
            updateSettingsBlock(updates, offline)
        }
        computerNote?.let { n -> item { NoteRow(n) } }
        if (isServer && computers.isNotEmpty()) {
            item { Head(tr("Your computers")) }
            computers.forEach { m ->
                item(key = "pc-" + m.id) { ComputerChannelRow(m, !computerBusy && !offline) { ch -> pickChannel(m, ch) } }
                if (m.canSwitchChannel && m.canUpdate) item(key = "pcu-" + m.id) { ComputerUpdateRow(m, !offline && updatingMac == null, updatingMac == m.id) { updateComputer(m) } }
            }
            item { SetFoot(tr("The update channel of Taskdesk on each of your computers; the computer switches it itself")) }
        }
        devices?.takeIf { it.isNotEmpty() }?.let { list ->
            val rows = CareRules.deviceRows(list)
            item { Head(tr("Versions")) }
            rows.forEachIndexed { i, r -> item(key = "dev-$i") { DeviceVersionRow(r) } }
            val tip = tr("The Taskdesk version and update channel of each of your devices that talked to this server in the last 30 days")
            item { SetFoot(if (rows.any { it.mismatch }) tip + " " + tr("Not on the server's channel: keep server, desktop app and phone on one channel (Settings › Maintenance)") else tip) }
        }
        if (load != null) {
            item { Head(tr(t.HEALTHY)) }
            if (c == null) item {
                if (failed != null) Plain(failed!!)
                else SkeletonRows(3, trailing = SkeletonTrailing.SWITCH)
            } else {
                item {
                    SwitchRow(tr(t.NIGHTLY), null, c.nightly.on, !busy && !offline && c.nightly.available) { on ->
                        change(mapOf("nightly" to on), if (on) tr("Nightly care is on.") else tr("Nightly care is off."))
                    }
                }
                item {
                    val line = CareRules.nightlyLine(c.nightly)
                    val id = c.nightly.taskId
                    Column(
                        Modifier.fillMaxWidth().clickable(enabled = id != null) { id?.let(openTask) }.padding(horizontal = 16.dp, vertical = 12.dp),
                    ) {
                        Text(tr(t.LAST_NIGHTLY), color = p.ink)
                        Text(line, style = MaterialTheme.typography.bodySmall, color = p.inkFaint)
                    }
                }
                item { SetFoot(tr("Nightly check-up runs at 03:30: updates, the day's failures, upstream reports and the retro.")) }
            }
        }

        item { Head(tr(t.BUG_REPORTS)) }
        item { SettingsRow(tr(t.REPORT), onClick = reportBug) }
        val reports = bugReports?.reports.orEmpty()
        if (reports.isNotEmpty()) item { SettingsRow(tr(t.SHOW_REPORTS), value = "${reports.size}", onClick = showBugs) }
        if (bugReports?.sending == false) item { InfoRow(tr("Sending reports"), tr("Off on your Taskdesk: reports stay there")) }
        item { SetFoot(tr("Best taken to GitHub, where an agent opens the issue and, when it can, the fix. You see what leaves before it does.")) }

        if (c != null) {
            item { Head(tr(t.FAILURES)) }
            item {
                SettingsRow(
                    tr(t.SHOW_FAILURES),
                    value = if (c.summary.total > 0) tr("{open} open, {fixed} fixed", "open" to c.summary.open, "fixed" to c.summary.fixed) else tr("None"),
                ) { failuresOpen = true }
            }
        }

        // Advanced: folded, like the web's.
        item {
            Row(Modifier.fillMaxWidth().clickable { advanced = !advanced }.padding(start = 16.dp, top = 24.dp, bottom = 6.dp), verticalAlignment = Alignment.CenterVertically) {
                Text(tr(t.ADVANCED), style = MaterialTheme.typography.labelLarge, color = LocalPalette.current.inkFaint)
                Disclosure(advanced, Modifier.padding(start = 6.dp))
            }
        }
        if (advanced) {
            if (c != null) {
                item {
                    SwitchRow(tr(t.REPAIR), null, c.settings.repair, !busy && !offline) { on ->
                        change(mapOf("repair" to on), if (on) tr("Failures get repaired at once.") else tr("No repairs at once; the nightly care run still looks at them."))
                    }
                }
                item {
                    Box {
                        SettingsRow(tr(t.REPORT_PROBLEMS), value = CareRules.reports.firstOrNull { it.first == c.settings.reports }?.second, enabled = !busy && !offline) { reportsOpen = true }
                        DropdownMenu(reportsOpen, onDismissRequest = { reportsOpen = false }, modifier = Modifier.align(Alignment.TopEnd)) {
                            CareRules.reports.forEach { (id, label, tip) ->
                                DropdownMenuItem(
                                    text = {
                                        Column {
                                            Text(label, fontWeight = if (id == c.settings.reports) FontWeight.SemiBold else null)
                                            Text(tip, style = MaterialTheme.typography.bodySmall, color = p.inkFaint)
                                        }
                                    },
                                    onClick = {
                                        reportsOpen = false
                                        change(
                                            mapOf("reports" to id),
                                            if (id == "off") tr("No reports leave by themselves.") else if (id == "issue") tr("Problems in Taskdesk go upstream as issues.") else tr("Problems in Taskdesk go upstream as issues with a fix."),
                                        )
                                    },
                                )
                            }
                        }
                    }
                }
            }
            item { SwitchRow(tr(t.OFFER_REPORT), null, bugReports?.offers != false, bugReports != null && !offline, bugOffers) }
            item {
                SetFoot(listOfNotNull(
                    // GitHub: who reports go as (the web shows it on Connectors › GitHub).
                    bugReports?.let { "GitHub: " + githubLineText(it.github) }, // i18n-ignore: a product name and a translated line
                    c?.let { careUpstreamText(it.repo, it.github, it.sending) },
                    c?.let { x -> CareRules.reports.firstOrNull { it.first == x.settings.reports }?.third },
                    tr("Repairs at once: a failed scheduled run gets repaired in its chat right away, once a day per schedule."),
                ).joinToString(" "))
            }
        }
    }
}

@Composable
private fun FailureRow(f: CareFailure, openTask: (String) -> Unit, openUrl: (String) -> Unit) {
    val p = LocalPalette.current
    val st = CareRules.failureState(f)
    Row(Modifier.fillMaxWidth().clickable { openTask(f.task) }.padding(horizontal = 16.dp, vertical = 10.dp), verticalAlignment = Alignment.Top) {
        Column(Modifier.weight(1f).padding(end = 12.dp)) {
            // i18n-ignore: the kind is translated by CareRules, the rest is data
            Text("${CareRules.kindLabel(f.kind)} · ${f.title}${if (f.count > 1) " · ${f.count}×" else ""}", color = p.ink, maxLines = 2, overflow = TextOverflow.Ellipsis)
            Text(f.note?.let { tr("Found: {note}", "note" to it) } ?: f.text, style = MaterialTheme.typography.bodySmall, color = p.inkFaint, maxLines = 3, overflow = TextOverflow.Ellipsis)
            Text(DateFormat.getDateTimeInstance(DateFormat.SHORT, DateFormat.SHORT).format(Date(f.last.toLong())), style = MaterialTheme.typography.labelSmall, color = p.inkFaint)
        }
        val color = when (st.tone) { "ok" -> p.live; "now" -> p.info; "warn" -> p.danger; else -> p.inkFaint }
        val url = f.report?.url
        Text(
            st.text, style = MaterialTheme.typography.labelMedium, fontWeight = FontWeight.SemiBold, color = color,
            modifier = if (url != null) Modifier.clickable { openUrl(url) } else Modifier,
        )
    }
}

/** Where Taskdesk's own problems go: one sentence per case, so each reads whole in every language. */
private fun careUpstreamText(repo: String, github: String?, sending: Boolean): String = when {
    github != null && sending -> tr("Problems whose cause is in Taskdesk itself go to {repo} on GitHub as {login}, else privately to the Taskdesk team, masked.", "repo" to repo, "login" to github)
    github != null -> tr("Problems whose cause is in Taskdesk itself go to {repo} on GitHub as {login}, masked.", "repo" to repo, "login" to github)
    sending -> tr("Problems whose cause is in Taskdesk itself go to {repo} on GitHub, else privately to the Taskdesk team, masked.", "repo" to repo)
    else -> tr("Problems whose cause is in Taskdesk itself go to {repo} on GitHub, masked.", "repo" to repo)
}

@kotlinx.serialization.Serializable private data class DeviceList(val devices: List<SeenDevice> = emptyList())
@kotlinx.serialization.Serializable private data class ChannelAnswer(val channel: String = "")
@kotlinx.serialization.Serializable private data class UpdateAnswer(val state: String = "started")

/** Your computers › Update now: that computer updates its own install to the newest version of its channel; its steps
 *  show here as it reports them. Off while it runs, when it is up to date, and offline. */
@Composable
private fun ComputerUpdateRow(m: MacPage.Paired, enabled: Boolean, asking: Boolean, update: () -> Unit) {
    val p = LocalPalette.current
    val feed = m.info?.update
    val running = feed != null && !CareRules.ended(feed)
    val upToDate = m.info?.available == false
    val v = feed?.let { CareRules.updateView(it) }
    Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f).padding(end = 12.dp)) {
                when {
                    v != null -> {
                        Text(v.line, color = p.ink)
                        v.detail?.takeIf { it.isNotEmpty() }?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = p.inkFaint) }
                    }
                    upToDate -> Text(tr("Taskdesk there is up to date"), color = p.inkFaint)
                }
            }
            androidx.compose.material3.OutlinedButton(onClick = update, enabled = enabled && !asking && !running && !upToDate) {
                Text(if (running) tr("Updating…") else if (upToDate) tr("Up to date") else tr("Update now"), modifier = Modifier.busy(asking))
            }
        }
        if (v != null && running) {
            Progress(
                value = v.percent,
                tone = if (v.tone == "failed") ProgressTone.bad else ProgressTone.ok,
                label = tr("Update progress"),
                modifier = Modifier.padding(top = 8.dp),
            )
        }
    }
}

/** Update settings › Your computers: one paired computer and its own update channel, picked here, switched there. */
@Composable
private fun ComputerChannelRow(m: MacPage.Paired, enabled: Boolean, pick: (String) -> Unit) {
    val p = LocalPalette.current
    if (!m.canSwitchChannel) {
        InfoRow(m.label, if (m.online == true) tr("Taskdesk there is too old to switch its channel from here: update it there first") else tr("Offline: open Taskdesk there to switch its channel"))
        return
    }
    var open by remember { mutableStateOf(false) }
    val current = ServerInfo.channelId(m.info?.channel)
    Box {
        SettingsRow(m.label, value = ServerInfo.channelName(m.info?.channel), enabled = enabled) { open = true }
        DropdownMenu(open, onDismissRequest = { open = false }, modifier = Modifier.align(Alignment.TopEnd)) {
            ServerInfo.channels.forEach { (id, label, tip) ->
                DropdownMenuItem(
                    text = {
                        Column {
                            Text(label, fontWeight = if (id == current) FontWeight.SemiBold else null)
                            Text(tip, style = MaterialTheme.typography.bodySmall, color = p.inkFaint)
                        }
                    },
                    onClick = { open = false; if (id != current) pick(id) },
                )
            }
        }
    }
}

/** Update settings › Versions: one device, its version and channel (the web's Versions list, CareRules.deviceRows). */
@Composable
private fun DeviceVersionRow(r: DeviceRow) {
    val p = LocalPalette.current
    Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 10.dp), verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f)) {
            Text(r.title, color = p.ink, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(r.what, style = MaterialTheme.typography.bodySmall, color = p.inkFaint)
        }
        Column(horizontalAlignment = Alignment.End) {
            Text(r.version, style = MaterialTheme.typography.bodySmall, fontFamily = androidx.compose.ui.text.font.FontFamily.Monospace, color = p.ink)
            r.channel?.let { c ->
                Text(c, style = MaterialTheme.typography.labelSmall, fontWeight = FontWeight.SemiBold, color = when {
                    r.mismatch -> p.warn
                    r.tone == "ok" -> p.live
                    r.tone == "now" -> p.info
                    else -> p.inkFaint
                })
            }
        }
    }
}
