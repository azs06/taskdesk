package dev.taskdesk.mobile

import dev.taskdesk.mobile.api.AccountUsage
import dev.taskdesk.mobile.api.PersonRef
import java.text.NumberFormat
import java.util.Currency
import java.util.Locale

/**
 * The ⋯ menu of a Claude account on Settings › AI providers and the Sharing editor, the web's rules (ModelsPage.tsx
 * `accountRow`, `capText`, `extraText`, `CapForm`; Team.tsx `Sharing`; team.ts `moveInOrder`). Pure, tested in
 * AccountMenuTest. The iPhone has the same.
 */
object AccountMenu {
    /** claude.ai's usage page: extra usage and, when the plan has them, free limit resets (no API has either). */
    const val CLAUDE_USAGE_URL = "https://claude.ai/settings/usage"

    enum class Item { MOVE_UP, MOVE_DOWN, USE_FOR_NEW, CHECK_AGAIN, SIGN_IN_AGAIN, BRING_CONNECTORS, USAGE_CAP, SHARING, MORE_USAGE, REMOVE }

    /** Who looks: a shared server (`multiplayer`), my person id and whether I am an admin. */
    data class Viewer(val multiplayer: Boolean, val me: String?, val admin: Boolean)

    /** The account's id for the API; on a single computer it is the email. */
    fun idOf(a: AccountUsage): String = a.id ?: a.email

    /** An admin, the account's owner, or anyone on a single computer may change it. */
    fun canManage(a: AccountUsage, v: Viewer): Boolean = !v.multiplayer || v.admin || (v.me != null && a.owner == v.me)

    /** The menu's items in the web's order. `usable`: the accounts shown (SettingsRules.shownAccounts); `all`: every account. */
    fun items(a: AccountUsage, v: Viewer, usable: List<AccountUsage>, all: List<AccountUsage> = usable, inUse: Boolean? = null): List<Item> {
        val manage = canManage(a, v)
        val pos = usable.indexOfFirst { idOf(it) == idOf(a) }
        val out = mutableListOf<Item>()
        if (v.multiplayer && pos >= 0 && usable.size > 1) { out += Item.MOVE_UP; out += Item.MOVE_DOWN }
        // "Use for new chats" on every usable account but the one in use, like the web (null: not known, no entry).
        if (pos >= 0 && inUse == false && a.capped == null && a.hasToken != false && a.mayUse != false && a.expired != true && a.limitedUntil == null && a.problem == null) out += Item.USE_FOR_NEW
        if (v.multiplayer && manage && a.problem != null) out += Item.CHECK_AGAIN
        // A full login (claude.ai connectors) is signed in again only by its owner.
        if (v.multiplayer && manage && (a.expired == true || a.hasToken == false) && (a.connectors != true || a.owner == v.me)) out += Item.SIGN_IN_AGAIN
        // An account here without the connectors: a full sign-in brings the person's claude.ai connectors.
        if (v.multiplayer && a.connectors != true && a.mayUse != false && a.email.isNotEmpty() && !mineWithConnectors(all, v.me).contains(a.email.lowercase())) out += Item.BRING_CONNECTORS
        if (v.multiplayer && manage) out += Item.USAGE_CAP
        // A full login brings its owner's claude.ai connectors: it is never shared.
        if (v.multiplayer && v.admin && a.connectors != true) out += Item.SHARING
        if (manage && a.hasToken != false) out += Item.MORE_USAGE
        if (manage) out += Item.REMOVE
        return out
    }

    /** The emails (lower case) of my own accounts that bring my claude.ai connectors. */
    fun mineWithConnectors(all: List<AccountUsage>, me: String?): Set<String> =
        all.filter { it.connectors == true && me != null && it.owner == me && it.email.isNotEmpty() }.map { it.email.lowercase() }.toSet()

    /** Whether Move up / Move down is off for the account at `pos` of `size`. */
    fun moveDisabled(item: Item, pos: Int, size: Int): Boolean = when (item) {
        Item.MOVE_UP -> pos <= 0
        Item.MOVE_DOWN -> pos >= size - 1
        else -> false
    }

    /** The order with `id` swapped with its neighbour (`delta` -1 up, 1 down); unchanged at an end or when not there. */
    fun moveInOrder(ids: List<String>, id: String, delta: Int): List<String> {
        val i = ids.indexOf(id)
        val j = i + delta
        if (i == -1 || j < 0 || j >= ids.size) return ids
        val next = ids.toMutableList()
        next[i] = ids[j]; next[j] = ids[i]
        return next
    }

    /** The text of an account's usage cap, e.g. "5 h 80 % · week 90 %"; empty when it has none. */
    fun capText(cap: AccountUsage.Cap?): String =
        listOfNotNull(
            cap?.fiveHour?.takeIf { it > 0 }?.let { "5 h $it %" }, // i18n-ignore: the same in every language, as on the web
            cap?.sevenDay?.takeIf { it > 0 }?.let { tr("week {pct} %", "pct" to it) },
        ).joinToString(" · ")

    /** A cap field is fine empty, or a whole number from 1 to 99 (the web's CapForm). */
    fun capValid(text: String): Boolean {
        val t = text.trim()
        return t.isEmpty() || (Regex("""^\d{1,2}$""").matches(t) && t.toInt() >= 1)
    }

    /** A cap field's value for the API: null when empty. */
    fun capValue(text: String): Int? = text.trim().takeIf { it.isNotEmpty() }?.toIntOrNull()

    /** Extra usage in words: "Extra usage: off", "Extra usage: $12.50 of $50.00 used", "Extra usage: on"; empty when not known. */
    fun extraText(x: AccountUsage.Extra?, locale: Locale = I18n.locale): String {
        if (x == null) return ""
        if (!x.enabled) return tr("Extra usage: off")
        val used = x.usedMinor ?: return tr("Extra usage: on")
        val limit = x.limitMinor
        return if (limit != null) tr("Extra usage: {used} of {limit} used", "used" to money(used, x.currency, locale), "limit" to money(limit, x.currency, locale))
        else tr("Extra usage: {used} used", "used" to money(used, x.currency, locale))
    }

    /** An amount in a currency's minor unit as money in the app's locale; USD when no currency is given. */
    fun money(minor: Long, currency: String?, locale: Locale): String = try {
        NumberFormat.getCurrencyInstance(locale).apply { this.currency = Currency.getInstance(currency ?: "USD") }.format(minor / 100.0)
    } catch (_: Exception) {
        "$" + String.format(Locale.US, "%.2f", minor / 100.0) // i18n-ignore: a fallback amount
    }

    /** The card's second line (the web's `sub`): email (when not the name), org, plan, connectors, cap. */
    fun sub(a: AccountUsage): String = listOfNotNull(
        a.email.takeIf { it.isNotEmpty() && it != a.title },
        a.org?.takeIf { it.isNotBlank() },
        a.plan?.takeIf { it.isNotBlank() },
        if (a.connectors == true) tr("claude.ai connectors") else null,
        if (a.cap != null && capText(a.cap).isNotEmpty()) tr("Usage cap ({cap})", "cap" to capText(a.cap)) else null,
    ).joinToString(" · ")

    /** The menu label of Usage cap, with the cap when it has one. */
    fun capLabel(a: AccountUsage): String = capText(a.cap).let { if (it.isEmpty()) tr("Usage cap") else tr("Usage cap ({cap})", "cap" to it) }

    /** The menu label of Get more usage…, with the extra usage when known. */
    fun moreUsageLabel(a: AccountUsage): String = extraText(a.usage?.extra).let { if (it.isEmpty()) tr("Get more usage…") else tr("Get more usage… ({extra})", "extra" to it) }

    /** The note after saving a cap. */
    fun capSaved(name: String, cap: AccountUsage.Cap?): String = capText(cap).let {
        if (it.isEmpty()) tr("{name}: no usage cap", "name" to name) else tr("{name}: chats stop using it at {cap}", "name" to name, "cap" to it)
    }

    /** The body that brings my claude.ai connectors to an account: my own account alone becomes the full login; a shared
     *  one stays as it is and I get an account of my own next to it (Team.tsx `AddAccount` `upgrade`). */
    fun upgradeBody(a: AccountUsage, me: String?): Map<String, Any?> =
        if (me != null && a.owner == me && a.sharedWith.isNullOrEmpty()) mapOf("account" to idOf(a), "connectors" to true)
        else mapOf("email" to a.email, "connectors" to true)

    // ---- Folded sections (the web's `models-folded`, the same ids: claude, google, openai, open, …) ----

    const val FOLDED_KEY = "models-folded"

    /** The folded section ids from what is saved (a JSON list, as on the web); nothing on a bad or missing value. */
    fun foldedOf(saved: String?): List<String> = try {
        saved?.let { (kotlinx.serialization.json.Json.parseToJsonElement(it) as? kotlinx.serialization.json.JsonArray)?.mapNotNull { e -> (e as? kotlinx.serialization.json.JsonPrimitive)?.takeIf { p -> p.isString }?.content } }.orEmpty()
    } catch (_: Exception) {
        emptyList()
    }

    /** One section folded or shown again, and the list to save. */
    fun toggleFold(folded: List<String>, id: String): List<String> = if (id in folded) folded - id else folded + id

    fun foldedJson(folded: List<String>): String = kotlinx.serialization.json.JsonArray(folded.map { kotlinx.serialization.json.JsonPrimitive(it) }).toString()

    // ---- Sharing (Team.tsx `Sharing`) ----

    /** Who owns an account and who it is shared with. */
    data class Share(val owner: String, val sharedWith: List<String>) {
        val everyone: Boolean get() = "*" in sharedWith
    }

    /** One change to save: only the fields that change. */
    data class Change(val owner: String? = null, val sharedWith: List<String>? = null) {
        fun body(): Map<String, Any?> = buildMap { owner?.let { put("owner", it) }; sharedWith?.let { put("sharedWith", it) } }
    }

    fun apply(s: Share, c: Change): Share = Share(c.owner ?: s.owner, c.sharedWith ?: s.sharedWith)

    /** The other people (not the owner) and the ones it is shared with by name. */
    fun others(s: Share, people: List<PersonRef>): List<PersonRef> = people.filter { it.id != s.owner }
    fun named(s: Share, people: List<PersonRef>): List<PersonRef> = others(s, people).filter { it.id in s.sharedWith }
    /** "Private": no one else (not everyone, no one by name). */
    fun none(s: Share, people: List<PersonRef>): Boolean = !s.everyone && named(s, people).isEmpty()

    /** A person's chip: while Everyone is on, a click shares with just that person. */
    fun toggle(s: Share, id: String): Change =
        if (s.everyone) Change(sharedWith = listOf(id))
        else Change(sharedWith = if (id in s.sharedWith) s.sharedWith.filter { it != id } else s.sharedWith + id)

    /** The Everyone chip: on, or off again (private). */
    fun everyoneChip(s: Share): Change = Change(sharedWith = if (s.everyone) emptyList() else listOf("*"))

    /** The Private chip: no change when it is already private. */
    fun privateChip(s: Share, people: List<PersonRef>): Change? = if (none(s, people)) null else Change(sharedWith = emptyList())

    /** A new owner: the company gets everyone when it was private; the new owner leaves the named list. */
    fun pickOwner(s: Share, o: String): Change? {
        if (s.owner == o) return null
        if (o == "company" && s.sharedWith.isEmpty()) return Change(owner = o, sharedWith = listOf("*"))
        val next = s.sharedWith.filter { it != o }
        return if (next.size != s.sharedWith.size) Change(owner = o, sharedWith = next) else Change(owner = o)
    }

    /** The line next to "Sharing": Everyone, the people, or Private. */
    fun summary(s: Share, people: List<PersonRef>, name: (String) -> String = { id -> nameOf(id, people) }): String {
        val n = named(s, people)
        return when {
            s.everyone -> tr("Everyone")
            s.owner == "company" -> if (n.isNotEmpty()) n.joinToString(", ") { name(it.id) } else tr("Private")
            else -> if (n.isNotEmpty()) (listOf(name(s.owner)) + n.map { name(it.id) }).joinToString(", ") else name(s.owner)
        }
    }

    /** A person's name by id; "Company" for the company; the id when the server does not list them. */
    fun nameOf(id: String, people: List<PersonRef>): String =
        if (id == "company") tr("Company") else people.firstOrNull { it.id == id }?.name?.takeIf { it.isNotBlank() } ?: id

    /** The head of one provider account's editor when there are several: "<email or person> · <owner>". */
    fun grantHead(email: String?, source: String, owner: String, people: List<PersonRef>): String =
        "${email?.takeIf { it.isNotBlank() } ?: nameOf(source, people)} · ${nameOf(owner, people)}"
}
