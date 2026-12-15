import XCTest
@testable import Taskdesk

/// The orchestrator's notes, the person's commands and compactions (web/stepnote.ts) against shared/items/stepnote.cases.json,
/// the same cases as shared/items/stepnote.test.ts and the Android app's StepNoteTest: the line in English and German from the
/// server's item, and where each one goes in a step group.
final class StepNoteTests: XCTestCase {
    func testCases() throws {
        let url = try XCTUnwrap(Bundle(for: StepNoteTests.self).url(forResource: "stepnote.cases", withExtension: "json"))
        let root = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: url)) as? [String: Any])
        let cases = try XCTUnwrap(root["cases"] as? [[String: Any]])
        XCTAssertGreaterThanOrEqual(cases.count, 10)
        let german = L10n.loadGerman(bundle: Bundle(for: L10n.self))
        for c in cases {
            let name = c["name"] as? String ?? ""
            var obj: [String: Any] = ["id": "n", "at": 1]
            for (k, v) in c["ev"] as? [String: Any] ?? [:] { obj[k] = v }
            for (k, v) in c["item"] as? [String: Any] ?? [:] { obj[k] = v }
            let e = try JSONDecoder().decode(ChatEvent.self, from: JSONSerialization.data(withJSONObject: obj))
            func line(_ t: (String, [String: Any]) -> String) -> String {
                let l = ToolSteps.label(e, translate: t)
                return ToolSteps.sizeText(e, translate: t).map { "\(l) · \($0)" } ?? l
            }
            XCTAssertEqual(line { translate(.en, $0, $1, german: [:]) }, c["en"] as? String, name)
            XCTAssertEqual(line { translate(.de, $0, $1, german: german) }, c["de"] as? String, name)
            if e.kind != "compact" { XCTAssertTrue(ToolSteps.isStep(e), name) }
        }
    }

    /// An older server sends no item: the orchestrator's note by its action, a command by its label.
    func testOlderServer() {
        var o = ChatEvent(id: "o", at: 1, kind: "orchestrator", text: "")
        o.action = "answer"
        XCTAssertEqual(ToolSteps.label(o) { k, _ in k }, "Orchestrator answered for you")
        XCTAssertEqual(ToolSteps.step(o), ToolSteps.Step(act: "orchestrator"))
        var c = ChatEvent(id: "c", at: 1, kind: "command", text: nil)
        c.label = "Run the tests"
        c.where = "mac"
        XCTAssertEqual(ToolSteps.label(c) { k, _ in k }, "Run the tests")
        XCTAssertEqual(ToolSteps.step(c), ToolSteps.Step(ran: "mac"))
    }
}
