import SwiftUI

/// Taskdesk's own lines in the chat (web/noteitem.ts, the web's NoteRow): a status line, an error, and the message
/// Taskdesk sent the agent in the person's place ("↻ Continue where you stopped", first line only). The server sets
/// `labelKey` + `labelVars` (+ `labelSubs`), `icon` and `tone`; the app only translates and draws. A text without a key
/// (an engine's own words) shows as it came. All three apps run shared/items/noteitem.cases.json.
enum Notes {
    /// The line in the app's language (web noteText): the key with its vars, each sub translated first.
    static func text(_ e: ChatEvent, translate t: (String, [String: Any]) -> String = { tr($0, $1) }) -> String {
        guard let key = e.labelKey else { return e.text ?? "" }
        return part(ChatEvent.NotePart(key: key, vars: e.labelVars, subs: e.labelSubs), t)
    }

    static func part(_ p: ChatEvent.NotePart, _ t: (String, [String: Any]) -> String) -> String {
        var vars: [String: Any] = p.vars ?? [:]
        for (k, sub) in p.subs ?? [:] { vars[k] = part(sub, t) }
        return t(p.key, vars)
    }

    /// The tone of a row: the server's, else by its kind (an older server).
    static func tone(_ e: ChatEvent) -> String {
        if let t = e.tone { return t }
        return e.kind == "error" ? "danger" : "info"
    }

    /// The SF Symbol of each icon name the server gives a note.
    static func symbol(_ icon: String?, kind: String) -> String {
        switch icon ?? (kind == "error" ? "danger" : kind == "user" ? "retry" : "info") {
        case "retry": return "arrow.clockwise"
        case "warn", "danger": return "exclamationmark.triangle"
        case "computer": return "laptopcomputer"
        case "folder": return "folder"
        case "rewind": return "arrow.uturn.backward"
        case "lock": return "lock"
        case "clock": return "clock"
        case "fork": return "arrow.triangle.branch"
        case "plug": return "powerplug"
        default: return "info.circle"
        }
    }
}

/// One note at body size like a step line: muted, a warning in its color, an error in red.
struct NoteRow: View {
    let event: ChatEvent

    var body: some View {
        let tone = Notes.tone(event)
        let text = Notes.text(event)
        HStack(alignment: .firstTextBaseline, spacing: 6) {
            Image(systemName: Notes.symbol(event.icon, kind: event.kind)).font(.footnote)
                .foregroundStyle(tone == "danger" ? Palette.danger : tone == "warn" ? Palette.warn : Palette.inkFaint)
            Text(event.kind == "user" ? (text.components(separatedBy: "\n").first ?? text) : text)
                .font(.body)
                .foregroundStyle(tone == "danger" ? Palette.danger : tone == "warn" ? Palette.inkMuted : Palette.inkFaint)
                .textSelection(.enabled)
                .frame(maxWidth: .infinity, alignment: .leading)
        }
        .accessibilityElement(children: .combine)
    }
}
