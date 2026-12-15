import Foundation
import SwiftUI

/// How much of the agent's work the chat shows (the person's setting "Steps in the chat"): a port of web/turnfold.ts,
/// which has the rules; all three apps run shared/feed/turnfold.cases.json. A finished turn folds into one line "Worked for
/// 2m 3s" (or "Stopped after 1m"), all steps show, or (Hide steps) only the messages, final answers, texts before cards,
/// substantive texts and cards. A turn that still runs never folds.
enum ChatSteps: String, CaseIterable, Codable {
    case fold, all, hide

    /// The setting's choice as shown (English tr() keys, as on the web).
    var label: String {
        switch self {
        case .fold: return "Fold finished turns" // i18n-ignore: tr() where shown
        case .all: return "Show all steps" // i18n-ignore: tr() where shown
        case .hide: return "Hide steps" // i18n-ignore: tr() where shown
        }
    }
}

enum TurnFold {
    /// What the fold reads of a chat row (web FoldRow): its kind (`tools` for a group of tool calls), when it happened
    /// (a group: its first call, `end` its last), for messages who sent them, and for an agent text its text.
    struct Row: Equatable, Decodable {
        var id: String
        var kind: String
        var at: Double?
        var end: Double?
        var by: String?
        var act: String?
        var text: String?
        var queued: Bool?
        var cardQ: Bool?
    }

    /// One row of what the chat shows: a row of the input (its index) or a fold holding some of them.
    enum Out: Equatable {
        case row(Int)
        case fold(id: String, rows: [Int], ms: Double?, stopped: Bool)
    }

    /// Texts this long (UTF-16 units, trimmed, as the web counts) or longer are substantive (web SUBSTANTIVE_CHARS has why).
    static let substantiveChars = 200
    private static func re(_ p: String) -> NSRegularExpression { try! NSRegularExpression(pattern: p, options: [.anchorsMatchLines]) }
    private static let marks = [#"^[ \t]*#{1,6}[ \t]+\S"#, #"^[ \t]*(```|~~~)"#, #"^[ \t]*\|?[ \t]*:?-{3,}:?[ \t]*\|"#, #"^[ \t]*>[ \t]*\S"#, #"\[[^\]\n]+\]\((?:https?:|mailto:|/)[^)\s]*\)"#].map(re)
    private static let listItem = re(#"^[ \t]*(?:[-*+]|\d{1,3}[.)])[ \t]+\S"#)
    private static let paragraphBreak = re(#"\n[ \t]*\n"#)

    /// An agent text that stays visible in a finished turn although more work came after it (web turnfold.ts
    /// `substantive`): markdown structure, two or more list items, a [label](url) link, three or more paragraphs, or
    /// `substantiveChars` characters. Short narration that only announces the next step folds.
    static func substantive(_ text: String?) -> Bool {
        let t = (text ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        if t.isEmpty { return false }
        if t.utf16.count >= substantiveChars { return true }
        let all = NSRange(t.startIndex..., in: t)
        if marks.contains(where: { $0.firstMatch(in: t, range: all) != nil }) { return true }
        if listItem.numberOfMatches(in: t, range: all) >= 2 { return true }
        var parts = 0
        var from = t.startIndex
        for m in paragraphBreak.matches(in: t, range: all) {
            guard let r = Range(m.range, in: t) else { continue }
            if !t[from..<r.lowerBound].trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { parts += 1 }
            from = r.upperBound
        }
        if !t[from...].trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { parts += 1 }
        return parts >= 3
    }

    static let stepKinds: Set<String> = ["tool", "command", "tools", "orchestrator"]
    static let cardKinds: Set<String> = ["ask", "done", "stack"]
    static func isStep(_ r: Row) -> Bool { stepKinds.contains(r.kind) }
    /// A grey line Hide steps leaves out too: the context compaction.
    private static func quietOut(_ r: Row) -> Bool { isStep(r) || r.kind == "compact" }
    private static func startsTurn(_ r: Row) -> Bool { r.kind == "user" && r.by != "orchestrator" && r.queued != true && r.cardQ != true }
    /// "Sent now: the current step was stopped": a queued message went in at once; the turn goes on.
    private static func isSentNow(_ r: Row) -> Bool { r.kind == "activity" && r.act == "stop" && (r.text ?? "").hasPrefix("Sent now") }
    /// The person (or another task's agent) stopped the turn.
    private static func isStop(_ r: Row) -> Bool { r.kind == "activity" && r.act == "stop" && !isSentNow(r) }
    private static func folds(_ r: Row) -> Bool { isStep(r) || (r.kind == "status" && !statusWarns(r.text)) || isStop(r) || isSentNow(r) }
    private static let statusRetry = try! NSRegularExpression(pattern: #"\btrying again\b"#, options: [.caseInsensitive])
    private static let statusWarn = try! NSRegularExpression(pattern: #"\b(?:error|failed|fails|could not|couldn't|cannot|can't|did not|didn't|refused|denied|not connected|offline|limit|send it|switch the account|sign in|log in|stop it|move it)\b"#, options: [.caseInsensitive])
    /// A status line with a warning or an error the person may have to act on (web turnfold.ts `statusWarns`): it never
    /// folds and Hide steps shows it. A retry Taskdesk makes by itself ("Trying again in 30 s") is no warning.
    static func statusWarns(_ text: String?) -> Bool {
        let t = text ?? ""
        let all = NSRange(t.startIndex..., in: t)
        return statusRetry.firstMatch(in: t, range: all) == nil && statusWarn.firstMatch(in: t, range: all) != nil
    }
    private static func lastAt(_ r: Row) -> Double { r.end ?? r.at ?? 0 }
    /// A row of the agent's work, for the turn's time (web turnfold.ts `works`).
    private static func works(_ r: Row) -> Bool {
        r.kind != "user" && r.kind != "status" && r.kind != "command" && !(r.kind == "activity" && !isStop(r)) && !(r.kind == "tools" && r.by == "you")
    }

    /// How long the agent worked in a turn (web turnfold.ts workTime): a question on a card starts the clock again.
    private static func workTime(_ rows: [Row], _ idx: [Int], start: Double) -> Double? {
        guard start > 0 else { return nil }
        var total = 0.0
        var from = start
        var to = start
        for i in idx.dropFirst() {
            let r = rows[i]
            let at = r.at ?? 0
            if r.kind == "user", r.cardQ == true, at > to {
                total += to - from
                from = at
                to = at
            }
            guard works(r) else { continue }
            to = max(to, lastAt(r))
        }
        total += to - from
        return total >= 0 ? total : nil
    }

    /// The mode in effect: the person's choice, else by the Developer switch (off: Hide steps; on or unknown: Fold).
    static func mode(_ saved: String?, developer: Bool?) -> ChatSteps {
        if let s = saved, let m = ChatSteps(rawValue: s) { return m }
        return developer == false ? .hide : .fold
    }

    /// The chat's rows in `mode` (web foldTurns). `live`: the agent works now; `liveSince`: when its turn started
    /// (task.turnStartedAt): every turn with a row from then on still runs. Without it, the last turn runs.
    static func fold(_ rows: [Row], mode: ChatSteps, live: Bool = false, liveSince: Double? = nil) -> [Out] {
        if mode == .all { return rows.indices.map { Out.row($0) } }
        var turns: [Range<Int>] = []
        var from = 0
        for (i, r) in rows.enumerated() where startsTurn(r) {
            if i > from { turns.append(from..<i) }
            from = i
        }
        if from < rows.count { turns.append(from..<rows.count) }
        var out: [Out] = []
        var lastEnd = 0.0
        for (t, range) in turns.enumerated() {
            let idx = Array(range)
            let running = live && (t == turns.count - 1 || (liveSince.map { s in idx.contains { lastAt(rows[$0]) >= s } } ?? false))
            // Hide steps while the turn runs: the agent's texts as they come, no step lines (the Working line shows the work).
            if running { out += idx.filter { mode != .hide || !quietOut(rows[$0]) }.map { Out.row($0) }; continue }
            // The texts that stay: the final answer (the last agent text with no Stop after it), the last agent text
            // before each card and every substantive text. Hide steps keeps the last text before a Stop: it shows no fold
            // line where the text could open again.
            var kept = Set<Int>()
            var last = -1
            for i in idx {
                if rows[i].kind == "assistant" && substantive(rows[i].text) { kept.insert(i) }
                if rows[i].kind == "assistant" { last = i }
                else if cardKinds.contains(rows[i].kind) { if last >= 0 { kept.insert(last) }; last = -1 }
                else if isStop(rows[i]) && mode != .hide { last = -1 }
            }
            if last >= 0 { kept.insert(last) }
            let startAt = max(rows[range.lowerBound].at ?? 0, rows[range.lowerBound].kind == "user" ? lastEnd : 0)
            for i in idx where works(rows[i]) { lastEnd = max(lastEnd, lastAt(rows[i])) }
            let held = idx.filter { folds(rows[$0]) || (rows[$0].kind == "assistant" && !kept.contains($0)) }
            let heldSet = Set(held)
            // Hide steps, a finished turn: the person's messages, the final answer, the cards (and errors, activity rows
            // such as "You stopped the agent"); no steps, no texts on the way, no fold line.
            if mode == .hide { out += idx.filter { (!heldSet.contains($0) || isStop(rows[$0])) && rows[$0].kind != "compact" }.map { Out.row($0) }; continue }
            // Nothing of the agent's to fold (no step of its own, no Stop): as it is.
            guard held.contains(where: { (isStep(rows[$0]) && works(rows[$0])) || isStop(rows[$0]) }) else { out += idx.map { Out.row($0) }; continue }
            let ms = workTime(rows, idx, start: startAt)
            let stopped = held.contains { isStop(rows[$0]) }
            for i in idx {
                if i == held[0] { out.append(.fold(id: "fold-" + rows[i].id, rows: held, ms: ms, stopped: stopped)) }
                else if !heldSet.contains(i) { out.append(.row(i)) }
            }
        }
        return out
    }

    /// A turn's time as "45s", "2m 3s", "1h 4m" (the same words in every language).
    static func time(_ ms: Double) -> String {
        let s = max(1, Int((ms / 1000).rounded()))
        if s < 60 { return "\(s)s" }
        let m = s / 60
        if m < 60 { return s % 60 > 0 ? "\(m)m \(s % 60)s" : "\(m)m" }
        let h = m / 60
        return m % 60 > 0 ? "\(h)h \(m % 60)m" : "\(h)h"
    }

    /// The fold's line: "Worked for 2m 3s", "Stopped after 1m", or "Worked" without times (very old rows).
    static func label(ms: Double?, stopped: Bool, tr: (String, [String: String]) -> String) -> String {
        guard let ms else { return tr(stopped ? "Stopped" : "Worked", [:]) }
        return tr(stopped ? "Stopped after {time}" : "Worked for {time}", ["time": time(ms)])
    }

    /// What the fold reads of one chat row (web chatitems.ts foldRowOf).
    static func row(_ r: ChatRow) -> Row {
        switch r {
        case let .event(e):
            let activity = e.kind == "activity"
            return Row(id: e.id, kind: e.kind, at: e.at, by: e.by, act: activity ? e.act : nil, text: (activity && e.act == "stop") || e.kind == "assistant" || e.kind == "status" ? e.text : nil, queued: e.queued == true, cardQ: e.cardQ != nil)
        case let .tools(list):
            // The agent's calls give the group's time; a group of only commands the person ran is theirs.
            let calls = list.filter { $0.kind == "tool" }
            if calls.isEmpty { return Row(id: r.id, kind: "tools", at: list.first?.at, end: list.last?.at, by: "you") }
            return Row(id: r.id, kind: "tools", at: calls.first?.at, end: calls.last?.at)
        case .turn:
            return Row(id: r.id, kind: "turn")
        }
    }

    /// The chat's rows in the person's mode: finished turns folded into one row, or steps left out.
    static func rows(_ rows: [ChatRow], mode: ChatSteps, live: Bool, liveSince: Double?) -> [ChatRow] {
        if mode == .all { return rows }
        return fold(rows.map(row), mode: mode, live: live, liveSince: liveSince).map {
            switch $0 {
            case let .row(i): return rows[i]
            case let .fold(id, held, ms, stopped): return .turn(id: id, rows: held.map { rows[$0] }, ms: ms, stopped: stopped)
            }
        }
    }
}

/// A finished turn's line in the chat: "Worked for 2m 3s" at body size, muted, like a step group; a tap shows what it
/// holds (steps and texts) right below it.
struct TurnFoldLine<Content: View>: View {
    let label: String
    let open: Bool
    let toggle: () -> Void
    @ViewBuilder let content: () -> Content

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Button { withAnimation(.snappy) { toggle() } } label: {
                HStack(spacing: 6) {
                    Image(systemName: "chevron.right").font(.system(size: 9, weight: .bold)).rotationEffect(.degrees(open ? 90 : 0))
                    Text(label).font(.callout).lineLimit(1)
                }
                .foregroundStyle(Palette.inkFaint)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel(label)
            if open {
                VStack(alignment: .leading, spacing: 14) { content() }
                    .padding(.leading, 15)
            }
        }
    }
}
