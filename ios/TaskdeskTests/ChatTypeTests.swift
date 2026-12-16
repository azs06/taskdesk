import XCTest
@testable import Taskdesk

/// The chat's type scale: Markdown headings keep their level (h1 and h2 a little larger than the body, h3 to h6 body
/// size), and an orchestrator note is one short label like the web's (web/stepnote.ts ORCH_KEYS, for an older server's event).
final class ChatTypeTests: XCTestCase {
    private func headings(_ text: String) -> [(String, Int)] {
        Markdown.parse(text).compactMap { b in if case let .heading(t, l) = b { return (t, l) } else { return nil } }
    }

    func testHeadingLevels() {
        let h = headings("# One\n\n## Two\n\n### Three\n\n###### Six ##\n\n####### not a heading")
        XCTAssertEqual(h.map(\.0), ["One", "Two", "Three", "Six"])
        XCTAssertEqual(h.map(\.1), [1, 2, 3, 6])
    }

    func testHashWithoutSpaceIsNoHeading() {
        XCTAssertTrue(headings("#tag and text").isEmpty)
    }

    func testOrchestratorLabelsAreShort() {
        XCTAssertEqual(ToolSteps.orchestratorKey("continue"), "Orchestrator: went on")
        XCTAssertEqual(ToolSteps.orchestratorKey("answer"), "Orchestrator answered for you")
        XCTAssertEqual(ToolSteps.orchestratorKey("escalate"), "Orchestrator: needs you")
        XCTAssertEqual(ToolSteps.orchestratorKey(nil), "Orchestrator: needs you")
    }
}
