import SwiftUI

/// How much of the agent's work the chat shows (the person's setting "Steps in the chat"): a port of web/turnfold.ts,
/// which has the rules; all three apps run web/turnfold.cases.json. A finished turn folds into one line "Worked for
/// 2m 3s" (or "Stopped after 1m"), all steps show, or (Hide steps) only the messages, final answers and cards. A turn
/// that still runs never folds.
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
    /// (a group: its first call, `end` its last), and for messages who sent them.
    struct Row: Equatable, Decodable {
        var id: String
        var kind: String
        var at: Double?
        var end: Double?
        var by: String?
        var act: String?
        var queued: Bool?
        var cardQ: Bool?
    }

    /// One row of what the chat shows: a row of the input (its index) or a fold holding some of them.
    enum Out: Equatable {
        case row(Int)
        case fold(id: String, rows: [Int], ms: Double?, stopped: Bool)
    }

    static let stepKinds: Set<String> = ["tool", "command", "tools", "orchestrator"]
    static let cardKinds: Set<String> = ["ask", "done", "stack"]
    static func isStep(_ r: Row) -> Bool { stepKinds.contains(r.kind) }
    private static func startsTurn(_ r: Row) -> Bool { r.kind == "user" && r.by != "orchestrator" && r.queued != true && r.cardQ != true }
    private static func isStop(_ r: Row) -> Bool { r.kind == "activity" && r.act == "stop" }
    private static func folds(_ r: Row) -> Bool { isStep(r) || r.kind == "status" || isStop(r) }
    private static func lastAt(_ r: Row) -> Double { r.end ?? r.at ?? 0 }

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
        for (t, range) in turns.enumerated() {
            let idx = Array(range)
            let running = live && (t == turns.count - 1 || (liveSince.map { s in idx.contains { lastAt(rows[$0]) >= s } } ?? false))
            // Hide steps while the turn runs: the agent's texts as they come, no step lines (the Working line shows the work).
            if running { out += idx.filter { mode != .hide || !isStep(rows[$0]) }.map { Out.row($0) }; continue }
            // The final answer: the last agent text with no card (it is the answer then) and no Stop after it.
            var final = -1
            for i in idx {
                if rows[i].kind == "assistant" { final = i } else if cardKinds.contains(rows[i].kind) || isStop(rows[i]) { final = -1 }
            }
            let held = idx.filter { folds(rows[$0]) || (rows[$0].kind == "assistant" && $0 != final) }
            let heldSet = Set(held)
            // Hide steps, a finished turn: the person's messages, the final answer, the cards (and errors, activity rows
            // such as "You stopped the agent"); no steps, no texts on the way, no fold line.
            if mode == .hide { out += idx.filter { !heldSet.contains($0) || isStop(rows[$0]) }.map { Out.row($0) }; continue }
            guard held.contains(where: { isStep(rows[$0]) || isStop(rows[$0]) }) else { out += idx.map { Out.row($0) }; continue }
            let start = rows[range.lowerBound].at ?? 0
            let end = idx.map { lastAt(rows[$0]) }.max() ?? 0
            let ms: Double? = start > 0 && end >= start ? end - start : nil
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
            return Row(id: e.id, kind: e.kind, at: e.at, by: e.by, act: e.kind == "activity" ? e.act : nil, queued: e.queued == true, cardQ: e.cardQ != nil)
        case let .tools(list):
            return Row(id: r.id, kind: "tools", at: list.first?.at, end: list.last?.at)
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
