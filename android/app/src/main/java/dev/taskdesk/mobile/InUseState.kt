package dev.taskdesk.mobile

import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonPrimitive

/**
 * "In use": across every agent exactly one account carries it, the one the next new task takes (web/inuse.ts). The
 * server works it out (GET /api/providers `inUse`); the phone only shows it, like the web and the iPhone
 * (ProvidersPage.claudeInUse / rowInUse). [known] false: a server from before it, each row keeps its own old rule.
 */
data class InUseState(val known: Boolean, val agent: String? = null, val account: String? = null) {
    /** A Claude account row ([active]: the active Claude account); null when not known. */
    fun claude(active: Boolean): Boolean? = if (!known) null else agent == "claude" && active
    /** An agent's account row or a provider card; null when not known. */
    fun row(id: String): Boolean? = if (!known) null else account == id

    companion object {
        val UNKNOWN = InUseState(false)

        /** From the whole answer of GET /api/providers: `inUse` an object, null (none) or missing (an older server). */
        fun of(page: JsonElement?): InUseState {
            val o = page as? JsonObject ?: return UNKNOWN
            if (!o.containsKey("inUse")) return UNKNOWN
            val v = o["inUse"]
            if (v == null || v is JsonNull) return InUseState(true)
            val x = v as? JsonObject ?: return UNKNOWN
            return InUseState(true, x["agent"]?.jsonPrimitive?.contentOrNull, x["account"]?.jsonPrimitive?.contentOrNull)
        }
    }
}
