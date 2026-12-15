import XCTest
@testable import Taskdesk

/// The generated chat items (Gen/ChatItem.swift) against shared/contracts/chatitem.cases.json, the same cases as
/// shared/contracts/contracts.test.ts and the Android app's ChatItemTest: each reads as the type it says; an unknown
/// type, a broken item or an unknown enum value never fails the read.
final class ChatItemTests: XCTestCase {
    private struct Case: Decodable {
        var name: String
        var item: ChatItem
        var reads: String
    }
    private struct Cases: Decodable { var cases: [Case] }

    private func cases() throws -> [Case] {
        let url = try XCTUnwrap(Bundle(for: ChatItemTests.self).url(forResource: "chatitem.cases", withExtension: "json"))
        return try JSONDecoder().decode(Cases.self, from: Data(contentsOf: url)).cases
    }

    func testEveryCaseReadsAsItsType() throws {
        let all = try cases()
        XCTAssertGreaterThanOrEqual(all.count, 10)
        for c in all {
            if c.reads == "unknown" {
                if case .unknown = c.item {} else { XCTFail(c.name) }
            } else {
                XCTAssertEqual(c.item.type, c.reads, c.name)
                if case .unknown = c.item { XCTFail("\(c.name): read as unknown") }
            }
        }
    }

    func testFieldsAndUnknownValues() throws {
        let all = Dictionary(uniqueKeysWithValues: try cases().map { ($0.name, $0.item) })
        guard case .command(let cmd)? = all["a failed command with its exit code"] else { return XCTFail("command") }
        XCTAssertEqual(cmd.exitCode, 1)
        XCTAssertEqual(cmd.status, .failed)
        XCTAssertEqual(cmd.vars?["command"], "pnpm test")
        guard case .command(let running)? = all["a command still running (exit code null)"] else { return XCTFail("running") }
        XCTAssertNil(running.exitCode)
        guard case .assistantMessage(let odd)? = all["a value of an enum this app does not know yet"] else { return XCTFail("odd") }
        XCTAssertEqual(odd.status, .unknown)
        XCTAssertNil(odd.phase, "an optional field of an unknown value reads as missing")
        guard case .assistantMessage(let final)? = all["the final answer"] else { return XCTFail("final") }
        XCTAssertEqual(final.phase, .finalAnswer)
        guard case .notice(let note)? = all["a label with a nested part"] else { return XCTFail("notice") }
        XCTAssertEqual(note.subs?["reason"]?.key, "usage limit")
        guard case .activity(let act)? = all["an activity with a field named like a keyword"] else { return XCTFail("activity") }
        XCTAssertEqual(act.where, "browser")
    }

    func testABrokenItemIsUnknown() throws {
        let item = try JSONDecoder().decode(ChatItem.self, from: Data(#"{"type":"command","at":"not a number"}"#.utf8))
        // A field of the wrong shape reads as missing: the item still reads, with its defaults.
        guard case .command(let c) = item else { return XCTFail("command") }
        XCTAssertEqual(c.at, 0)
        let notObject = try JSONDecoder().decode([ChatItem].self, from: Data(#"[42, "x"]"#.utf8))
        XCTAssertEqual(notObject.map(\.type), ["", ""])
    }

    func testAnEventWithAnItemStillReads() throws {
        let ev = try JSONDecoder().decode(ChatEvent.self, from: Data(#"{"id":"t1","at":5,"kind":"tool","name":"Bash","summary":"ls","item":{"id":"t1","type":"command","at":5,"status":"completed","command":"ls","ranBy":"agent","exitCode":0}}"#.utf8))
        XCTAssertEqual(ev.name, "Bash")
        guard case .command(let c)? = ev.item else { return XCTFail("command") }
        XCTAssertEqual(c.exitCode, 0)
        let odd = try JSONDecoder().decode(ChatEvent.self, from: Data(#"{"id":"a","at":1,"kind":"assistant","text":"hi","item":{"type":"hologram","id":"a"}}"#.utf8))
        XCTAssertEqual(odd.text, "hi")
        XCTAssertEqual(odd.item?.type, "hologram")
        let none = try JSONDecoder().decode(ChatEvent.self, from: Data(#"{"id":"c","at":1,"kind":"assistant","text":"y"}"#.utf8))
        XCTAssertNil(none.item)
    }
}

