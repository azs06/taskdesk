package dev.taskdesk.mobile.ui

import androidx.compose.material3.Icon
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.produceState
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import dev.taskdesk.mobile.FileNames
import dev.taskdesk.mobile.Store
import dev.taskdesk.mobile.tr
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/**
 * "Share to…": what another app shared goes into a new task or into any session I may write into, like WhatsApp's chat
 * picker (the iPhone's SharePicker.swift). The picker is the task list itself (TaskListScreen with this `pick`): New
 * task right on top, then the list's views (Active with the Bots, Later, Archive, Flows) and Mine or Everyone on a
 * shared server, with a search (ShareTargets.kt). Picking a session opens its chat with the files attached and the text
 * in the reply box, so I write my message there; a message into an archived or reminded task brings it back (the
 * server's reply route), as when I write into it in the app.
 */
fun sharePick(share: Store.Shared, onCancel: () -> Unit): ListPick = ListPick(header = { SharePreview(share) }, onCancel = onCancel)

/** What was shared, in one row like the iPhone's SharePicker: an image's thumbnail, the file's name or how many, and the start of the text. */
@Composable
private fun SharePreview(share: Store.Shared) {
    val p = LocalPalette.current
    val ctx = LocalContext.current
    // The first image's thumbnail, read off the main thread (null for other files and while it loads).
    val thumb by produceState<ImageBitmap?>(null, share.uris) {
        value = withContext(Dispatchers.IO) { share.uris.firstNotNullOfOrNull { FileNames.thumbnail(ctx, it, 176) }?.asImageBitmap() }
    }
    Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 12.dp), verticalAlignment = Alignment.CenterVertically) {
        thumb?.let {
            Image(it, null, contentScale = ContentScale.Crop, modifier = Modifier.size(44.dp).clip(RoundedCornerShape(8.dp)))
            Spacer(Modifier.width(12.dp))
        }
        Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
            if (share.uris.isNotEmpty()) {
                val one = share.uris.singleOrNull()
                IconLabel(icon = { Icon(Glyphs.Attach, null, Modifier.size(IconSize.inline)) }) {
                    Text(
                        if (one != null) FileNames.of(ctx, one) else tr("{count} files", "count" to share.uris.size.toString()),
                        fontWeight = FontWeight.SemiBold, color = p.ink, maxLines = 1, overflow = TextOverflow.Ellipsis,
                    )
                }
            }
            if (share.text.isNotBlank()) Text(share.text, style = MaterialTheme.typography.bodySmall, color = p.inkMuted, maxLines = 2, overflow = TextOverflow.Ellipsis)
        }
    }
}
