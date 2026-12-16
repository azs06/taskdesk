package dev.taskdesk.mobile.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import dev.taskdesk.mobile.LinkCard
import dev.taskdesk.mobile.api.ChatEvent
import dev.taskdesk.mobile.tr
import java.text.DateFormat
import java.util.Calendar
import java.util.Date

/** When an activity happened: the time today, else the day and the time. */
private fun cardTime(ms: Double): String {
    val at = Calendar.getInstance().apply { timeInMillis = ms.toLong() }
    val now = Calendar.getInstance()
    val today = at.get(Calendar.YEAR) == now.get(Calendar.YEAR) && at.get(Calendar.DAY_OF_YEAR) == now.get(Calendar.DAY_OF_YEAR)
    val f = if (today) DateFormat.getTimeInstance(DateFormat.SHORT) else DateFormat.getDateTimeInstance(DateFormat.MEDIUM, DateFormat.SHORT)
    return f.format(Date(ms.toLong()))
}

/**
 * A page or visual card in the chat (the web's PageCard and widget card, iOS LinkCardRow): icon, title, where it opened
 * and when, and Open. A page opens like any link in the chat (the in-app browser, or the task's preview); a visual opens
 * its page in the preview (ChatScreen `openLink`, the chat's LocalUriHandler).
 */
@Composable
fun LinkCardRow(e: ChatEvent, card: LinkCard) {
    val p = LocalPalette.current
    val links = LocalUriHandler.current
    val open: (() -> Unit)? = card.url?.let { u -> { runCatching { links.openUri(u) }; Unit } }
    val shape = RoundedCornerShape(12.dp)
    Row(
        Modifier.fillMaxWidth().border(1.dp, p.line, shape).background(p.surface, shape)
            .let { if (open != null) it.clickable(onClick = open) else it }.padding(10.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Box(Modifier.size(32.dp).background(p.bubble, RoundedCornerShape(8.dp)), contentAlignment = Alignment.Center) {
            Icon(if (card.kind == LinkCard.Kind.PAGE) Glyphs.Globe else Glyphs.Preview, null, tint = p.inkMuted, modifier = Modifier.size(18.dp))
        }
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(card.title.shown(), style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Medium, color = p.ink, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(card.sub.shown() + " · " + cardTime(e.at), style = MaterialTheme.typography.labelSmall, color = p.inkFaint, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        if (open != null) OutlinedButton(onClick = open, contentPadding = PaddingValues(horizontal = 12.dp), modifier = Modifier.height(32.dp)) {
            Text(tr("Open"), style = MaterialTheme.typography.labelMedium)
        }
    }
}
