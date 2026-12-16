package dev.taskdesk.mobile.ui

import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Close
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import dev.taskdesk.mobile.ChatHistory
import dev.taskdesk.mobile.ViewRule
import dev.taskdesk.mobile.api.Api
import dev.taskdesk.mobile.api.ChatEvent
import dev.taskdesk.mobile.api.TaskItem
import dev.taskdesk.mobile.api.json
import dev.taskdesk.mobile.tr
import kotlinx.coroutines.launch

@Composable
internal fun DeleteChatDialog(task: TaskItem, dismiss: () -> Unit, delete: () -> Unit) {
    AlertDialog(
        onDismissRequest = dismiss,
        title = { Text(if (task.isBot) tr("Delete this Bot for good?") else tr("Delete this chat for good?")) },
        text = { Text(task.title) },
        confirmButton = { TextButton(onClick = { dismiss(); delete() }) { Text(tr("Delete"), color = LocalPalette.current.danger) } },
        dismissButton = { TextButton(onClick = dismiss) { Text(tr("Cancel")) } },
    )
}

@Composable
internal fun SideTabs(tabs: List<TaskItem>, current: String, open: (String) -> Unit, archive: ((TaskItem) -> Unit)?, add: (() -> Unit)?) {
    if (tabs.size < 2) return
    Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(horizontal = 8.dp), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        tabs.forEachIndexed { index, t ->
            FilterChip(selected = t.id == current, onClick = { open(t.id) }, label = {
                val mark = when { ViewRule.needsYou(t) -> "● "; t.busy || t.status == "working" -> "… "; else -> "" }
                Text(mark + t.title, Modifier.widthIn(max = 164.dp), maxLines = 1, overflow = TextOverflow.Ellipsis)
            }, trailingIcon = if (index > 0 && archive != null && t.status != "archived") ({
                IconButton(onClick = { archive(t) }, modifier = Modifier.size(32.dp)) { Icon(Icons.Filled.Close, tr("Archive this side chat")) }
            }) else null)
        }
        if (add != null) IconButton(onClick = add) { Icon(Icons.Filled.Add, tr("New side chat")) }
    }
}

@Composable
internal fun ChatCommandMenu(items: List<ChatHistory.Command>, pick: (ChatHistory.Command) -> Unit) {
    if (items.isEmpty()) return
    Column(Modifier.fillMaxWidth().heightIn(max = 172.dp).verticalScroll(rememberScrollState())) {
        items.forEach { cmd ->
            TextButton(onClick = { pick(cmd) }, modifier = Modifier.fillMaxWidth()) {
                Column(Modifier.fillMaxWidth().padding(horizontal = 10.dp)) {
                    Text("/" + cmd.name + (cmd.argumentHint?.let { " $it" } ?: ""))
                    Text(if (cmd.run.kind == "agent") cmd.description else tr(cmd.description), style = MaterialTheme.typography.bodySmall, maxLines = 2, overflow = TextOverflow.Ellipsis)
                }
            }
        }
    }
}

/** A file restore is only offered after this exact message's preview succeeded. */
@Composable
internal fun RewindDialog(api: Api, id: String, e: ChatEvent, close: () -> Unit, restored: (String?) -> Unit) {
    var preview by remember(id, e.id) { mutableStateOf<ChatHistory.Preview?>(null) }
    var failure by remember(id, e.id) { mutableStateOf<String?>(null) }
    var busy by remember(id, e.id) { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    LaunchedEffect(id, e.id) {
        try {
            preview = json.decodeFromString<ChatHistory.Preview>(api.action(id, "rewind-preview", mapOf("eventId" to e.id)))
        } catch (ex: Exception) { failure = ex.message }
    }
    fun restore(code: Boolean, conversation: Boolean) {
        if (busy) return
        busy = true
        scope.launch {
            try {
                val result = api.action(id, "rewind", mapOf("eventId" to e.id, "code" to code, "conversation" to conversation))
                restored(json.decodeFromString<ChatHistory.Restored>(result).text.takeIf { conversation })
            } catch (ex: Exception) { failure = ex.message; busy = false }
        }
    }
    AlertDialog(onDismissRequest = { if (!busy) close() }, title = { Text(tr("Rewind")) },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState())) {
                Text(e.text.orEmpty(), maxLines = 3, overflow = TextOverflow.Ellipsis)
                if (busy || (preview == null && failure == null)) SkeletonRows(2)
                failure?.let { Text(it, color = LocalPalette.current.danger) }
                preview?.let { result ->
                    Text(tr("Chat entries to remove: {n}", "n" to result.conversation.later))
                    result.conversation.error?.let { Text(it) }
                    result.files.error?.let { Text(it) }
                    if (result.files.canRewind && result.files.filesChanged.isEmpty()) Text(tr("No file changes since then"))
                    result.files.filesChanged.forEach { Text(it, style = MaterialTheme.typography.bodySmall) }
                    Text(tr("A running turn stops. Restoring code overwrites file changes."))
                    val chat = !busy && result.conversation.ok
                    val code = !busy && result.files.canRewind
                    TextButton(onClick = { restore(true, true) }, enabled = chat && code) { Text(tr("Restore code and conversation")) }
                    TextButton(onClick = { restore(false, true) }, enabled = chat) { Text(tr("Restore conversation only")) }
                    TextButton(onClick = { restore(true, false) }, enabled = code) { Text(tr("Restore code only")) }
                }
            }
        },
        confirmButton = { TextButton(onClick = close, enabled = !busy) { Text(tr("Cancel")) } })
}

@Composable
internal fun ClearChatDialog(close: () -> Unit, clear: () -> Unit) {
    AlertDialog(onDismissRequest = close, title = { Text(tr("Clear conversation")) },
        text = { Text(tr("Start a new conversation in this chat (its messages stay)")) },
        confirmButton = { TextButton(onClick = { close(); clear() }) { Text(tr("Clear conversation")) } },
        dismissButton = { TextButton(onClick = close) { Text(tr("Cancel")) } })
}

@Composable
internal fun HandoverDialog(task: TaskItem, people: List<dev.taskdesk.mobile.api.PersonItem>, close: () -> Unit, pick: (String) -> Unit) {
    var to by remember(task.id) { mutableStateOf<String?>(null) }
    AlertDialog(onDismissRequest = close, title = { Text(tr("Hand over to…")) },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState())) {
                Text(task.title)
                people.filter { it.id != task.owner || task.ownerOffer != null }.forEach { person ->
                    FilterChip(selected = person.id == to, onClick = { to = person.id }, label = {
                        Text(if (person.id == task.owner) tr("Take back offer") else person.name)
                    })
                }
            }
        },
        confirmButton = { TextButton(enabled = to != null, onClick = { to?.let { close(); pick(it) } }) {
            Text(if (to == task.owner) tr("Take back offer") else tr("Hand over"))
        } },
        dismissButton = { TextButton(onClick = close) { Text(tr("Cancel")) } })
}

@Composable
internal fun CheckpointDialog(messages: List<ChatEvent>, close: () -> Unit, pick: (ChatEvent) -> Unit) {
    AlertDialog(onDismissRequest = close, title = { Text(tr("Rewind")) },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState())) {
                if (messages.isEmpty()) Text(tr("No message to rewind to yet."))
                messages.forEach { message ->
                    TextButton(onClick = { close(); pick(message) }) {
                        Text(message.text.orEmpty(), maxLines = 2, overflow = TextOverflow.Ellipsis)
                    }
                }
            }
        },
        confirmButton = { TextButton(onClick = close) { Text(tr("Cancel")) } })
}

@Composable
internal fun HelpCommandsDialog(commands: List<ChatHistory.Command>, close: () -> Unit) {
    AlertDialog(onDismissRequest = close, title = { Text(tr("Help")) },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                commands.forEach { command ->
                    Column {
                        Text("/" + command.name + (command.argumentHint?.let { " $it" } ?: ""), style = MaterialTheme.typography.titleSmall)
                        Text(if (command.run.kind == "agent") command.description else tr(command.description), style = MaterialTheme.typography.bodySmall, color = LocalPalette.current.inkMuted)
                    }
                }
            }
        },
        confirmButton = { TextButton(onClick = close) { Text(tr("Close")) } })
}
