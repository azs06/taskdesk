import Foundation

/// A subagent's progress on the step that started it (web/stepsub.ts; the same cases, shared/items/stepsub.cases.json).
/// Closed, a quiet meta after the label ("Running · 12 tool uses · 1m 4s"); opened, its result summary.
struct StepSub: Codable, Equatable {
    var status: String
    var toolUses: Double?
    var tokens: Double?
    var summary: String?
    var startedAt: Double?
    var endedAt: Double?

    /// The meta line's parts in the app's language, joined by " · " ("" when there is nothing to say): the state
    /// (none when it finished well), the tool uses, the time it ran (to `now` while it runs).
    /// A duration in short words that read the same in every language ("4s", "1m 4s", "1h 5m"; web/stepsub.ts stepTime).
    static func time(_ ms: Double) -> String {
        let s = max(1, Int((ms / 1000).rounded()))
        if s < 60 { return "\(s)s" }
        let m = s / 60
        if m < 60 { return s % 60 > 0 ? "\(m)m \(s % 60)s" : "\(m)m" }
        let h = m / 60
        return m % 60 > 0 ? "\(h)h \(m % 60)m" : "\(h)h"
    }

    static func meta(_ sub: StepSub?, now: Double, tr: (String, [String: String]) -> String) -> String {
        guard let sub else { return "" }
        var out: [String] = []
        switch sub.status {
        case "running": out.append(tr("Running", [:]))
        case "failed": out.append(tr("Failed", [:]))
        case "stopped": out.append(tr("Stopped", [:]))
        default: break
        }
        if let n = sub.toolUses, n.isFinite, n > 0 {
            out.append(n == 1 ? tr("1 tool use", [:]) : tr("{n} tool uses", ["n": String(Int(n.rounded()))]))
        }
        let end = sub.status == "running" ? now : sub.endedAt
        if let start = sub.startedAt, let end, start.isFinite, end.isFinite, start > 0, end >= start {
            out.append(time(end - start))
        }
        return out.joined(separator: " · ")
    }
}
