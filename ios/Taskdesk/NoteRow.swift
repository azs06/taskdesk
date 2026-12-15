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
    /// The label of a notice's action button.
    static func actionLabel(_ key: ChatItem.ActionKey) -> String? {
        switch key {
        case .retry: return tr("Send again")
        case .switchAccount: return tr("Switch account")
        case .signIn: return tr("Sign in")
        case .move: return tr("Move task")
        case .unknown: return nil
        }
    }
}

/// One note at body size like a step line: muted, a warning in its color, an error in red.
struct NoteRow: View {
    let event: ChatEvent
    var canAct = false
    var onAction: ((ChatItem.Action) -> Void)? = nil
    @State private var acted = false

    private var noticeAction: ChatItem.Action? {
        if case .notice(let n) = event.item { return n.action }
        return nil
    }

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
            if canAct, !acted, let action = noticeAction, let label = Notes.actionLabel(action.key), let onAction {
                Button(label) {
                    acted = true
                    onAction(action)
                }
                .font(.caption.weight(.medium))
                .buttonStyle(.bordered)
                .controlSize(.small)
            }
        }
        .accessibilityElement(children: .combine)
    }
}

/// Helper to extract sender task title from legacy agent-note prefix.
enum OriginHelpers {
    private static let agentPrefix = try! NSRegularExpression(pattern: #"^\[A note from the agent of the task "([^"]+)"[^\]]*\]\n?"#)

    static func senderTitle(in text: String, fallback: String) -> String {
        let ns = text as NSString
        if let m = agentPrefix.firstMatch(in: text, range: NSRange(location: 0, length: ns.length)), m.range(at: 1).location != NSNotFound {
            let s = ns.substring(with: m.range(at: 1))
            if !s.isEmpty { return s }
        }
        return fallback
    }

    static func stripAgentPrefix(_ text: String) -> String {
        let ns = text as NSString
        if let m = agentPrefix.firstMatch(in: text, range: NSRange(location: 0, length: ns.length)) {
            let rest = ns.substring(from: m.range.upperBound).trimmingCharacters(in: .whitespacesAndNewlines)
            if !rest.isEmpty { return rest }
        }
        return text
    }
}

/// Automation-sent message: folded bubble with "Automation" + job name, first line as summary, tap opens full text, "Open schedule" link.
struct AutomationRow: View {
    let event: ChatEvent
    var jobName: String? = nil
    var onOpenSchedule: (() -> Void)? = nil
    @State private var open = false

    private var firstLine: String {
        let text = event.text ?? ""
        return text.components(separatedBy: "\n").first { !$0.trimmingCharacters(in: .whitespaces).isEmpty }?.trimmingCharacters(in: .whitespaces) ?? text
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 6) {
                Text(tr("Automation")).font(.caption.weight(.semibold)).foregroundStyle(Palette.ink)
                if let jobName, !jobName.isEmpty {
                    Text(jobName).font(.caption).foregroundStyle(Palette.inkMuted).lineLimit(1)
                }
                Spacer(minLength: 4)
                if let onOpenSchedule {
                    Button(tr("Open schedule"), action: onOpenSchedule)
                        .font(.caption.weight(.medium))
                        .buttonStyle(.plain)
                        .foregroundStyle(Palette.info)
                }
            }
            Button { withAnimation(.snappy) { open.toggle() } } label: {
                HStack(spacing: 6) {
                    Text(firstLine).font(.body).foregroundStyle(Palette.inkMuted).lineLimit(1)
                    Spacer(minLength: 4)
                    Image(systemName: "chevron.right")
                        .font(.system(size: 10, weight: .semibold))
                        .foregroundStyle(Palette.inkFaint)
                        .rotationEffect(.degrees(open ? 90 : 0))
                }
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            if open {
                Divider()
                Markdown(text: event.text ?? "").font(.body)
            }
        }
        .padding(.horizontal, 12).padding(.vertical, 8)
        .background(Palette.surface, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 12, style: .continuous).stroke(Palette.line, lineWidth: 1))
    }
}

/// Agent-sent message: one folded line "From <task title>" + "Open task" link; tap opens full text.
struct AgentSentRow: View {
    let event: ChatEvent
    let taskTitle: String
    var taskId: String? = nil
    var onOpenTask: ((String) -> Void)? = nil
    @State private var open = false

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 6) {
                Button { withAnimation(.snappy) { open.toggle() } } label: {
                    HStack(spacing: 6) {
                        Image(systemName: "person.crop.circle.badge.checkmark").font(.footnote).foregroundStyle(Palette.inkFaint)
                        Text(tr("From {title}", ["title": taskTitle])).font(.body).foregroundStyle(Palette.inkMuted).lineLimit(1)
                        Image(systemName: "chevron.right")
                            .font(.system(size: 10, weight: .semibold))
                            .foregroundStyle(Palette.inkFaint)
                            .rotationEffect(.degrees(open ? 90 : 0))
                    }
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                if let taskId, !taskId.isEmpty, let onOpenTask {
                    Button(tr("Open task")) { onOpenTask(taskId) }
                        .font(.caption.weight(.medium))
                        .buttonStyle(.plain)
                        .foregroundStyle(Palette.info)
                }
                Spacer(minLength: 0)
            }
            if open {
                Markdown(text: OriginHelpers.stripAgentPrefix(event.text ?? "")).font(.body)
                    .padding(.leading, 20)
            }
        }
    }
}
