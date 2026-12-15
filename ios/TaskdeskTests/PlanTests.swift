import XCTest
@testable import Taskdesk

/// The working line and the step list: every case of shared/feed/workline.cases.json, the same cases shared/feed/workline.test.ts and
/// Android's PlanRulesTest run.
final class PlanTests: XCTestCase {
    struct Cases: Decodable { var now: [NowCase]; var plan: [PlanCase] }
    struct NowCase: Decodable { var name: String; var now: TaskItem.NowLine; var en: String; var de: String }
    struct PlanCase: Decodable {
        var name: String
        var plan: [PlanItem]?
        var show: Bool
        var head: Head?
        var text: [String]
        struct Head: Decodable { var done: Int; var of: Int; var index: Int }
    }

    private func cases() throws -> Cases {
        let url = try XCTUnwrap(Bundle(for: PlanTests.self).url(forResource: "workline.cases", withExtension: "json"))
        return try JSONDecoder().decode(Cases.self, from: Data(contentsOf: url))
    }

    private func fill(_ key: String, _ vars: [String: Any]) -> String {
        vars.reduce(key) { $0.replacingOccurrences(of: "{\($1.key)}", with: "\($1.value)") }
    }

    func testWorkingLine() throws {
        let c = try cases()
        XCTAssertGreaterThanOrEqual(c.now.count, 10)
        let german = L10n.loadGerman(bundle: Bundle(for: L10n.self))
        for x in c.now {
            XCTAssertEqual(x.now.shown { self.fill($0, $1) }, x.en, x.name)
            XCTAssertEqual(x.now.shown { translate(.de, $0, $1, german: german) }, x.de, x.name)
        }
    }

    func testStepList() throws {
        let c = try cases()
        XCTAssertGreaterThanOrEqual(c.plan.count, 5)
        for x in c.plan {
            XCTAssertEqual(Plan.shows(x.plan), x.show, x.name)
            let h = x.plan.flatMap { $0.isEmpty ? nil : Plan.head($0) }
            XCTAssertEqual(h.map { "\($0.done)/\($0.of)/\($0.index)" }, x.head.map { "\($0.done)/\($0.of)/\($0.index)" }, x.name)
            XCTAssertEqual(x.plan?.map(\.text) ?? [], x.text, x.name)
        }
    }

    /// A task as the phone decodes it: the step list and the working line's key come through; an unknown status reads
    /// as open and does not break the task.
    func testTaskDecodes() throws {
        let json = #"{"plan":[{"id":"1","content":"A","status":"completed"},{"id":"2","content":"B","activeForm":"Doing B","status":"in_progress"},{"id":"3","content":"C","status":"blocked"}],"now":{"text":"Running pnpm test","key":"Running {command}","vars":{"command":"pnpm test"}}}"#
        struct Wrap: Decodable { var plan: [PlanItem]?; var now: TaskItem.NowLine? }
        let w = try JSONDecoder().decode(Wrap.self, from: Data(json.utf8))
        XCTAssertEqual(w.plan?.map(\.text), ["A", "Doing B", "C"])
        XCTAssertEqual(w.plan?.last?.status, .pending)
        XCTAssertEqual(w.now?.key, "Running {command}")
    }
}
