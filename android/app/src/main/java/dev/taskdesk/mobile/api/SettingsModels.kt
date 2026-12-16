package dev.taskdesk.mobile.api

import kotlinx.serialization.Serializable

// The answers of the Settings pages Memory, Messenger apps (and the module switches on top of their pages), Keys, Webhooks, Agent browser and Team, the same
// calls as the web (web/api.ts). Secrets never come back to the phone: Keys lists names, levels and checks only.

/** GET/POST /api/settings/personal: the part the module switches and Memory read (`features`: the person's own switches;
 *  `gitSeen`: Developer on by itself; `inboxUsed`: the Inbox on by itself; `memory`: how agents remember). */
@Serializable data class FeatureSettingsView(
    val features: Map<String, Boolean> = emptyMap(), val gitSeen: Boolean? = null, val inboxUsed: Boolean? = null, val memory: String? = null,
)

/** Settings › Memory (GET /api/memory, server/memory.ts). */
@Serializable data class MemoryNoteMeta(
    val name: String = "", val description: String = "", val type: String? = null, val updated: String? = null,
    val source: String? = null, val project: String? = null, val mtimeMs: Double = 0.0, val bytes: Long = 0,
)
@Serializable data class MemoryNote(
    val name: String = "", val description: String = "", val type: String? = null, val body: String = "",
    val source: String? = null, val project: String? = null, val mtimeMs: Double = 0.0,
)
@Serializable data class MemoryPair(val a: String = "", val b: String = "")
@Serializable data class MemoryGonePath(val name: String = "", val path: String = "")
@Serializable data class MemoryLint(
    val notes: Int = 0, val bytes: Long = 0, val indexBytes: Long = 0, val indexOver: Boolean = false,
    val duplicates: List<MemoryPair> = emptyList(), val tooLong: List<String> = emptyList(),
    val gonePaths: List<MemoryGonePath> = emptyList(), val secrets: List<String>? = null,
)
@Serializable data class MemoryTrash(val name: String = "", val at: Double = 0.0)
@Serializable data class MemoryState(
    val mode: String = "taskdesk", val setting: String = "taskdesk", val dir: String = "",
    val notes: List<MemoryNoteMeta> = emptyList(), val lint: MemoryLint = MemoryLint(), val trash: List<MemoryTrash> = emptyList(),
)
@Serializable data class MemoryImport(val imported: List<String> = emptyList(), val updated: List<String> = emptyList())
@Serializable data class NameAnswer(val name: String = "")

/** Settings › Messenger apps: the assistant chat's messengers (GET /api/chat) and WhatsApp's short state (GET /api/whatsapp). */
@Serializable data class ChatChannel(val id: String = "", val label: String = "", val linked: Boolean = false, val live: Boolean = false)
@Serializable data class ChatSummary(val taskId: String? = null, val channels: List<ChatChannel> = emptyList())
@Serializable data class WhatsAppSummary(val available: Boolean = false, val linked: Boolean = false, val state: String = "off", val number: String? = null)

/** One messenger's page (GET /api/channels/<id>, server/channels.ts). `code`/`link`/`until` only in the answer to Link. */
@Serializable data class ChannelStatus(
    val available: Boolean = false, val state: String = "off", val bot: String? = null, val team: String? = null,
    val manifest: String? = null, val invite: String? = null, val allow: List<String> = emptyList(),
    val names: Map<String, String>? = null, val linked: Boolean = false, val error: String? = null,
    val code: String? = null, val link: String? = null, val until: Double? = null,
)

/** WhatsApp's page (GET /api/whatsapp/status). `qr`: a data: URL of the QR code while it waits for the scan. */
@Serializable data class WhatsAppStatus(
    val available: Boolean = false, val state: String = "off", val number: String? = null, val allow: List<String> = emptyList(),
    val notes: String = "", val line: String? = null, val qr: String? = null, val code: String? = null, val error: String? = null,
)
@Serializable data class WhatsAppInvite(val code: String = "", val until: Double = 0.0)
@Serializable data class PersonRef(val id: String = "", val name: String = "")

/** Settings › Passwords and keys › Keys (GET /api/secrets, server/routes/secrets.ts): names, levels and checks, never a value. */
@Serializable data class SecretUse(val kind: String = "", val label: String = "", val to: String = "", val id: String? = null)
@Serializable data class SecretCheck(val ok: Boolean? = null, val at: Double = 0.0, val detail: String? = null)
@Serializable data class SecretLastUse(val at: Double = 0.0, val by: String = "", val taskTitle: String? = null)
@Serializable data class SecretConflict(val at: Double = 0.0, val from: String = "")
@Serializable data class SecretRow(
    val id: String = "", val name: String = "", val service: String = "taskdesk", val title: String = "",
    val level: String? = null, val vaultName: String? = null, val missing: Boolean? = null,
    val check: SecretCheck? = null, val lastUse: SecretLastUse? = null, val usedBy: List<SecretUse> = emptyList(),
    val checkable: Boolean = false, val conflict: SecretConflict? = null, val serverCannot: Boolean? = null,
)
@Serializable data class SecretMoveFail(val name: String = "", val error: String = "")
@Serializable data class SecretMove(val failed: List<SecretMoveFail> = emptyList(), val error: String? = null)
@Serializable data class SecretsPage(val secrets: List<SecretRow> = emptyList(), val devices: Boolean = false, val move: SecretMove? = null)
@Serializable data class SecretSaved(val vault: String = "")
@Serializable data class SecretChecked(val ok: Boolean? = null, val detail: String? = null)
/** Keys › Show (POST /api/secrets/reveal): the value of a key that fills at once. */
@Serializable data class SecretValue(val value: String = "")

/** Settings › Webhooks (GET /api/webhooks, server/routes/webhooks.ts). The token is in `url` once, at creation. */
@Serializable data class WebhookItem(
    val id: String = "", val name: String = "", val prefix: String = "", val cwd: String? = null,
    val allowReply: Boolean = false, val useCount: Int = 0,
)
@Serializable data class WebhooksPage(val webhooks: List<WebhookItem> = emptyList(), val basePublic: Boolean? = null)
@Serializable data class WebhookCreated(val webhook: WebhookItem = WebhookItem(), val url: String = "", val public: Boolean? = null)
@Serializable data class WebhookUpdated(val webhook: WebhookItem = WebhookItem())

/** Settings › Agent browser (GET /api/browser/routes, GET /api/browser/sensitive, GET /api/browser/home-ip). */
@Serializable data class BrowserRoutes(val defaultExit: String = "", val exits: List<String> = emptyList(), val sites: Map<String, String> = emptyMap())
@Serializable data class SensitiveSites(val sites: List<String> = emptyList(), val canEditSites: Boolean = false)
@Serializable data class HomeIpProvider(val name: String = "", val product: String = "", val url: String = "")
@Serializable data class HomeIpSite(val site: String = "", val who: String = "", val why: String = "", val on: Boolean = false)
@Serializable data class HomeIpStatus(
    val set: Boolean = false,
    val source: String? = null,
    val host: String? = null,
    val always: Boolean = false,
    val canEdit: Boolean = false,
    val provider: HomeIpProvider = HomeIpProvider(),
    val sites: List<HomeIpSite> = emptyList(),
    val ip: String? = null,
)

/** Settings › Team (GET /api/people-admin): who is on this server and how far adding the last person got. */
/** `invited`: added here and not joined yet (no sign-in, no device); `setup`: root is still at it ("account", "gateway",
 *  "invite"); `invite`: their invite link while it is valid (Taskdesk network servers). */
@Serializable data class AdminPerson(
    val id: String = "", val name: String = "", val admin: Boolean = false, val login: String = "",
    val invited: Boolean = false, val setup: String? = null, val invite: AdminInvite? = null,
)
/** An invite link and when it ends (ms). */
@Serializable data class AdminInvite(val code: String = "", val expires: Double = 0.0)
/** `kind`: what the last root run did, "add" (also when missing) or "remove". */
@Serializable data class AddStatus(
    val installed: Boolean = true, val kind: String? = null, val rid: String? = null, val state: String? = null, val id: String? = null,
    val name: String? = null, val code: String? = null, val message: String? = null,
)
/** `me`: the admin who looks (no role change or Remove on their own row). */
@Serializable data class PeopleAdmin(val people: List<AdminPerson> = emptyList(), val mesh: Boolean = false, val status: AddStatus = AddStatus(), val me: String? = null)
/** POST /api/people-admin/:id {admin} and DELETE /api/people-admin/:id (the fields the page uses). */
@Serializable data class PersonRole(val id: String = "", val admin: Boolean = false)
@Serializable data class PersonRemoved(val id: String = "", val name: String = "", val rid: String? = null, val note: String? = null)
@Serializable data class PersonAdded(val rid: String = "", val id: String = "")
