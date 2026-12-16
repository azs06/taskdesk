import XCTest
@testable import Taskdesk

/// The chat's steps (ToolSteps.swift): every case of shared/feed/toolgroup.cases.json (the same cases shared/feed/toolgroup.test.ts and
/// Android's ToolGroupsTest run), the labels in the app's language, and tool events as the phone listener sends them.
final class ToolStepsTests: XCTestCase {
    struct Cases: Decodable { var cases: [Case] }
    struct Case: Decodable {
        var name: String
        var steps: [S]
        var en: String
        struct S: Decodable { var act: String?; var labelKey: String?; var source: Src?; var ran: String? }
        struct Src: Decodable { var name: String }
    }

    private let english: (String, [String: Any]) -> String = { translate(.en, $0, $1, german: [:]) }

    func testGroupCases() throws {
        let url = try XCTUnwrap(Bundle(for: ToolStepsTests.self).url(forResource: "toolgroup.cases", withExtension: "json"))
        let cases = try JSONDecoder().decode(Cases.self, from: Data(contentsOf: url)).cases
        XCTAssertGreaterThanOrEqual(cases.count, 10)
        for c in cases {
            let steps = c.steps.map { ToolSteps.Step(act: $0.act, labelKey: $0.labelKey, source: $0.source?.name, ran: $0.ran) }
            XCTAssertEqual(ToolSteps.text(steps, lang: .en, translate: english), c.en, c.name)
        }
    }

    struct ArgCases: Decodable { var cases: [ArgCase] }
    struct ArgCase: Decodable { var name: String; var rows: [ChatEvent.ArgRow]; var en: [String] }

    /// shared/items/toolargs.cases.json: the lines of an opened step from the rows the server sends.
    func testArgLines() throws {
        let url = try XCTUnwrap(Bundle(for: ToolStepsTests.self).url(forResource: "toolargs.cases", withExtension: "json"))
        let cases = try JSONDecoder().decode(ArgCases.self, from: Data(contentsOf: url)).cases
        XCTAssertGreaterThanOrEqual(cases.count, 6)
        for c in cases { XCTAssertEqual(c.rows.map { ToolSteps.rowLine($0, translate: english) }, c.en, c.name) }
        let german = L10n.loadGerman(bundle: Bundle(for: L10n.self))
        let typed = ChatEvent.ArgRow(k: "2", v: "Typed “München”", d: 1, label: .init(key: "Typed “{text}”", vars: ["text": "München"]))
        XCTAssertEqual(ToolSteps.rowText(typed) { translate(.de, $0, $1, german: german) }, "„München“ getippt")
    }

    /// A thought that still runs is the working line, not a second row. A finished one, and any other step, stays.
    func testARunningThoughtIsNotAChatRow() throws {
        let running = ChatEvent(id: "t", at: 1, kind: "tool", name: "Thinking", act: "think", running: true)
        XCTAssertTrue(ToolSteps.isLiveThought(running))
        let done = ChatEvent(id: "d", at: 2, kind: "tool", name: "Thinking", act: "think", result: "Looked it up.")
        XCTAssertFalse(ToolSteps.isLiveThought(done))
        let json = #"{"id":"s","at":3,"kind":"tool","name":"Thinking","act":"think","result":"partial","item":{"type":"reasoning","status":"running"}}"#
        let streaming = try JSONDecoder().decode(ChatEvent.self, from: Data(json.utf8))
        XCTAssertTrue(ToolSteps.isLiveThought(streaming))
        let read = ChatEvent(id: "r", at: 4, kind: "tool", name: "Read", act: "read", running: true)
        XCTAssertFalse(ToolSteps.isLiveThought(read))
    }

    func testGermanKeepsNouns() {
        let german = L10n.loadGerman(bundle: Bundle(for: L10n.self))
        let de: (String, [String: Any]) -> String = { translate(.de, $0, $1, german: german) }
        let steps = [ToolSteps.Step(act: "read", labelKey: "Read {file}"), ToolSteps.Step(act: "read", labelKey: "Read {file}"), ToolSteps.Step(act: "command", labelKey: "Ran {command}"), ToolSteps.Step(act: "agent")]
        XCTAssertEqual(ToolSteps.text(steps, lang: .de, translate: de), "2 Dateien gelesen, Befehl ausgeführt und 1 mehr")
    }

    /// Tool events as server/mobile.ts slimEvents sends them: the item model, short args, the command and the output.
    func testDecodeAndLabel() throws {
        let json = #"[{"id":"a","at":1,"kind":"tool","name":"mcp__cua_mac__run_steps","summary":"","act":"computer","label":"Clicked “Save” and 2 more steps","labelKey":"{sub} and {n} more steps","labelVars":{"n":"2"},"labelSub":{"key":"Clicked “{target}”","vars":{"target":"Save"}},"icon":"monitor","source":{"name":"Computer"},"kv":[{"k":"steps","v":""},{"k":"1","v":"Clicked “Save”","d":1,"label":{"key":"Clicked “{target}”","vars":{"target":"Save"}}}],"running":true},{"id":"b","at":2,"kind":"tool","name":"Bash","summary":"ls","act":"command","label":"Ran ls","labelKey":"Ran {command}","labelVars":{"command":"ls"},"icon":"terminal","kv":[{"k":"description","v":"List"}],"cmd":"ls","result":"a\nb","isError":true,"added":2,"removed":1},{"id":"c","at":3,"kind":"tool","name":"Read","summary":"/a/b.ts"}]"#
        let events = try JSONDecoder().decode([ChatEvent].self, from: Data(json.utf8))
        XCTAssertEqual(ToolSteps.label(events[0], translate: english), "Clicked “Save” and 2 more steps")
        XCTAssertEqual(events[0].source?.name, "Computer")
        XCTAssertTrue(ToolSteps.running(events[0]))
        XCTAssertEqual(ToolSteps.symbol(events[0].icon), "desktopcomputer")
        XCTAssertEqual(events[1].kv?.first, ChatEvent.ArgRow(k: "description", v: "List"))
        XCTAssertEqual(events[0].kv.map { $0.map { ToolSteps.rowLine($0, translate: english) } }, ["steps", "  1  Clicked “Save”"])
        XCTAssertEqual(events[1].cmd, "ls")
        XCTAssertTrue(ToolSteps.failed(events[1]))
        XCTAssertFalse(ToolSteps.running(events[1]))
        XCTAssertEqual(events[1].added, 2)
        XCTAssertEqual(ToolSteps.label(events[2], translate: english), "/a/b.ts", "an old server: the summary")
        XCTAssertEqual(ToolSteps.kind(ToolSteps.step(events[0])), "computer")
        XCTAssertEqual(ToolSteps.kind(ToolSteps.step(events[1])), "command")
        let german = L10n.loadGerman(bundle: Bundle(for: L10n.self))
        XCTAssertEqual(ToolSteps.label(events[0]) { translate(.de, $0, $1, german: german) }, "„Save“ geklickt und 2 weitere Schritte")
        XCTAssertEqual(ToolSteps.symbol("nope"), "wrench.and.screwdriver")
    }
}
