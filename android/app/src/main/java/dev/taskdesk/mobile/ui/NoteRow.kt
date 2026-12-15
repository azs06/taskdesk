package dev.taskdesk.mobile.ui

import androidx.compose.animation.animateContentSize
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Info
import androidx.compose.material.icons.filled.KeyboardArrowRight
import androidx.compose.material.icons.filled.Person
import androidx.compose.material.icons.filled.Share
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import dev.taskdesk.mobile.Notes
import dev.taskdesk.mobile.api.ChatEvent
import dev.taskdesk.mobile.gen.Action
import dev.taskdesk.mobile.gen.ActionKey
import dev.taskdesk.mobile.gen.NoticeItem
import dev.taskdesk.mobile.tr

/** The icon of each name the server gives a note (web/noteitem.ts NoteIcon); core icons and Glyphs only. */
fun noteIcon(icon: String?, kind: String): ImageVector = when (icon ?: if (kind == "error") "danger" else if (kind == "user") "retry" else "info") {
    "retry" -> Glyphs.Repeat
    "warn", "danger" -> Glyphs.ErrorCircle
    "computer" -> Glyphs.Laptop
    "folder" -> Glyphs.Folder
    "rewind" -> Glyphs.Reply
    "lock" -> Glyphs.Shield
    "clock" -> Glyphs.Schedule
    "fork", "plug" -> Icons.Filled.Share
    else -> Icons.Filled.Info
}

fun noticeActionLabel(key: ActionKey): String? = when (key) {
    ActionKey.RETRY -> tr("Send again")
    ActionKey.SWITCH_ACCOUNT -> tr("Switch account")
    ActionKey.SIGN_IN -> tr("Sign in")
    ActionKey.MOVE -> tr("Move task")
    ActionKey.UNKNOWN -> null
}

/** Taskdesk's own line in the chat (a status line, an error, a message Taskdesk sent in the person's place: its first
 *  line only): one line at body size like a step line, muted; a warning in its color, an error in red. */
@Composable
fun NoteRow(e: ChatEvent, canAct: Boolean = false, onAction: ((Action) -> Unit)? = null) {
    val p = LocalPalette.current
    var acted by rememberSaveable(e.id) { mutableStateOf(false) }
    val tone = Notes.tone(e)
    val text = Notes.text(e).let { if (e.kind == "user") it.substringBefore('\n') else it }
    val ink = when (tone) { "danger" -> p.danger; "warn" -> p.inkMuted; else -> p.inkFaint }
    val action = (e.item as? NoticeItem)?.action
    val actionLabel = if (canAct && !acted && onAction != null && action != null) noticeActionLabel(action.key) else null
    Row(Modifier.fillMaxWidth().padding(vertical = 2.dp), horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
        Icon(noteIcon(e.icon, e.kind), contentDescription = null, tint = when (tone) { "danger" -> p.danger; "warn" -> p.warn; else -> p.inkFaint }, modifier = Modifier.size(16.dp))
        SelectionContainer(Modifier.weight(1f)) { Text(text, style = MaterialTheme.typography.bodyLarge, color = ink) }
        if (actionLabel != null && action != null && onAction != null) {
            OutlinedButton(
                onClick = { acted = true; onAction(action) },
                contentPadding = PaddingValues(horizontal = 10.dp, vertical = 2.dp),
            ) {
                Text(actionLabel, style = MaterialTheme.typography.labelSmall)
            }
        }
    }
}

private val AGENT_NOTE_REGEX = Regex("""^\[A note from the agent of the task "([^"]+)"[^\]]*]\n?""")

fun agentSenderTitle(text: String, fallback: String): String =
    AGENT_NOTE_REGEX.find(text)?.groupValues?.getOrNull(1)?.takeIf { it.isNotEmpty() } ?: fallback

private fun stripAgentPrefix(text: String): String =
    AGENT_NOTE_REGEX.replaceFirst(text, "").trim().ifEmpty { text }

/** Automation-sent message: folded bubble with "Automation" + job name, first line summary, tap opens full text, "Open schedule" action. */
@Composable
fun AutomationRow(e: ChatEvent, jobName: String? = null, onOpenSchedule: (() -> Unit)? = null) {
    val p = LocalPalette.current
    var open by rememberSaveable(e.id) { mutableStateOf(false) }
    val raw = e.text.orEmpty()
    val firstLine = raw.lineSequence().firstOrNull { it.isNotBlank() }?.trim() ?: raw
    Column(
        Modifier
            .fillMaxWidth()
            .background(p.surface, RoundedCornerShape(12.dp))
            .border(1.dp, p.line, RoundedCornerShape(12.dp))
            .padding(horizontal = 12.dp, vertical = 8.dp)
            .animateContentSize(),
        verticalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            Text(tr("Automation"), style = MaterialTheme.typography.labelMedium, fontWeight = FontWeight.SemiBold, color = p.ink)
            if (!jobName.isNullOrBlank()) {
                Text(jobName, style = MaterialTheme.typography.labelMedium, color = p.inkMuted, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
            }
            Spacer(Modifier.weight(1f))
            if (onOpenSchedule != null) {
                TextButton(onClick = onOpenSchedule, contentPadding = PaddingValues(horizontal = 6.dp, vertical = 0.dp)) {
                    Text(tr("Open schedule"), style = MaterialTheme.typography.labelSmall)
                }
            }
        }
        Row(Modifier.fillMaxWidth().clickable { open = !open }, verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            Text(firstLine, style = MaterialTheme.typography.bodyLarge, color = p.inkMuted, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
            Icon(Icons.Filled.KeyboardArrowRight, contentDescription = null, tint = p.inkFaint, modifier = Modifier.size(16.dp).rotate(if (open) 90f else 0f))
        }
        if (open) {
            HorizontalDivider(color = p.line)
            Markdown(raw)
        }
    }
}

/** Agent-sent message: one folded line "From <task title>" + "Open task" action; tap opens full text. */
@Composable
fun AgentSentRow(e: ChatEvent, taskTitle: String, taskId: String? = null, onOpenTask: ((String) -> Unit)? = null) {
    val p = LocalPalette.current
    var open by rememberSaveable(e.id) { mutableStateOf(false) }
    Column(Modifier.fillMaxWidth().animateContentSize(), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            Row(Modifier.weight(1f, fill = false).clickable { open = !open }, verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                Icon(Icons.Filled.Person, contentDescription = null, tint = p.inkFaint, modifier = Modifier.size(14.dp))
                Text(tr("From {title}", "title" to taskTitle), style = MaterialTheme.typography.bodyLarge, color = p.inkMuted, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Icon(Icons.Filled.KeyboardArrowRight, contentDescription = null, tint = p.inkFaint, modifier = Modifier.size(16.dp).rotate(if (open) 90f else 0f))
            }
            if (!taskId.isNullOrEmpty() && onOpenTask != null) {
                TextButton(onClick = { onOpenTask(taskId) }, contentPadding = PaddingValues(horizontal = 6.dp, vertical = 0.dp)) {
                    Text(tr("Open task"), style = MaterialTheme.typography.labelSmall)
                }
            }
        }
        if (open) {
            Column(Modifier.padding(start = 20.dp)) {
                Markdown(stripAgentPrefix(e.text.orEmpty()))
            }
        }
    }
}
