import Foundation

/// The agent's step list as the server keeps it (Task.plan: server/store.ts syncPlan reads Claude Code's
/// TaskCreate/TaskUpdate and TodoWrite, web/plan.ts), already in work order: done steps in the order they were finished,
/// then the ones in progress, then the open ones. The app only shows it (Steps.swift); the same cases as the web and
/// Android check it (shared/feed/workline.cases.json, PlanTests). Pure.
struct PlanItem: Codable, Equatable {
    enum Status: String, Codable { case pending, in_progress, completed }
    var id: String
    var content: String
    var activeForm: String?
    var status: Status
    /// When the step last moved on (1, 2, 3, …): taken up, then again when done.
    var at: Int? = nil
    /// What the step does right now while in progress, else its name.
    var text: String { status == .in_progress && !(activeForm ?? "").isEmpty ? activeForm! : content }

    private enum CodingKeys: String, CodingKey { case id, content, activeForm, status, at }
    init(id: String, content: String, activeForm: String? = nil, status: Status, at: Int? = nil) {
        self.id = id; self.content = content; self.activeForm = activeForm; self.status = status; self.at = at
    }
    /// A newer server's status this app does not know reads as open, never as a failed decode of the whole task.
    init(from d: Decoder) throws {
        let c = try d.container(keyedBy: CodingKeys.self)
        id = (try? c.decode(String.self, forKey: .id)) ?? ""
        content = (try? c.decode(String.self, forKey: .content)) ?? ""
        activeForm = try? c.decodeIfPresent(String.self, forKey: .activeForm)
        status = (try? c.decode(Status.self, forKey: .status)) ?? .pending
        at = try? c.decodeIfPresent(Int.self, forKey: .at)
    }
}

enum Plan {
    /// Steps show only when they help: two or more.
    static func shows(_ plan: [PlanItem]?) -> Bool { (plan?.count ?? 0) >= 2 }

    /// The step in progress (the newest one started, else the first open one) and the counts, for one line.
    static func head(_ plan: [PlanItem]) -> (done: Int, of: Int, index: Int) {
        let done = plan.filter { $0.status == .completed }.count
        let index = plan.lastIndex { $0.status == .in_progress } ?? plan.firstIndex { $0.status != .completed } ?? -1
        return (done, plan.count, index)
    }
}
