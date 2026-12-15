package dev.taskdesk.mobile.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Info
import androidx.compose.material.icons.filled.Share
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.unit.dp
import dev.taskdesk.mobile.Notes
import dev.taskdesk.mobile.api.ChatEvent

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

/** Taskdesk's own line in the chat (a status line, an error, a message Taskdesk sent in the person's place: its first
 *  line only): one line at body size like a step line, muted; a warning in its color, an error in red. */
@Composable
fun NoteRow(e: ChatEvent) {
    val p = LocalPalette.current
    val tone = Notes.tone(e)
    val text = Notes.text(e).let { if (e.kind == "user") it.substringBefore('\n') else it }
    val ink = when (tone) { "danger" -> p.danger; "warn" -> p.inkMuted; else -> p.inkFaint }
    Row(Modifier.fillMaxWidth().padding(vertical = 2.dp), horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.Top) {
        Icon(noteIcon(e.icon, e.kind), contentDescription = null, tint = when (tone) { "danger" -> p.danger; "warn" -> p.warn; else -> p.inkFaint }, modifier = Modifier.padding(top = 3.dp).size(16.dp))
        SelectionContainer { Text(text, style = MaterialTheme.typography.bodyLarge, color = ink) }
    }
}
