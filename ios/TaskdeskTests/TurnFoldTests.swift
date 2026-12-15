import XCTest
@testable import Taskdesk

/// The turn fold ("Steps in the chat", TurnFold.swift) against shared/feed/turnfold.cases.json, the same cases as
/// shared/feed/turnfold.test.ts and the Android app's TurnFoldTest.
final class TurnFoldTests: XCTestCase {
    private struct Case: Decodable {
        var name: String
        var mode: ChatSteps
        var live: Bool?
        var liveSince: Double?
        var rows: [TurnFold.Row]
        var want: [String]
    }
    private struct Text: Decodable { var name: String; var text: String; var want: Bool }
    private struct Tone: Decodable { var name: String; var tone: String; var want: Bool }
    private struct Cases: Decodable { var cases: [Case]; var substantive: [Text]; var toneWarns: [Tone] }
    private let en: (String, [String: String]) -> String = { k, v in v.reduce(k) { $0.replacingOccurrences(of: "{\($1.key)}", with: $1.value) } }

    func testCases() throws {
        let url = try XCTUnwrap(Bundle(for: TurnFoldTests.self).url(forResource: "turnfold.cases", withExtension: "json"))
        let cases = try JSONDecoder().decode(Cases.self, from: Data(contentsOf: url)).cases
        XCTAssertGreaterThanOrEqual(cases.count, 25)
        for c in cases {
            let got = TurnFold.fold(c.rows, mode: c.mode, live: c.live ?? false, liveSince: c.liveSince).map { o -> String in
                switch o {
                case let .row(i): return c.rows[i].id
                case let .fold(_, rows, ms, stopped): return "[\(TurnFold.label(ms: ms, stopped: stopped, tr: en)): \(rows.map { c.rows[$0].id }.joined(separator: " "))]"
                }
            }
            XCTAssertEqual(got, c.want, c.name)
        }
    }

    /// Which agent texts stay visible on the way (TurnFold.substantive), the same list as the web and Android.
    func testSubstantive() throws {
        let url = try XCTUnwrap(Bundle(for: TurnFoldTests.self).url(forResource: "turnfold.cases", withExtension: "json"))
        let list = try JSONDecoder().decode(Cases.self, from: Data(contentsOf: url)).substantive
        XCTAssertGreaterThanOrEqual(list.count, 20)
        for c in list { XCTAssertEqual(TurnFold.substantive(c.text), c.want, c.name) }
        XCTAssertFalse(TurnFold.substantive(nil))
    }

    /// Which notice tones warn (TurnFold.toneWarns), the same list as the web and Android.
    func testToneWarns() throws {
        let url = try XCTUnwrap(Bundle(for: TurnFoldTests.self).url(forResource: "turnfold.cases", withExtension: "json"))
        let list = try JSONDecoder().decode(Cases.self, from: Data(contentsOf: url)).toneWarns
        XCTAssertGreaterThanOrEqual(list.count, 4)
        for c in list { XCTAssertEqual(TurnFold.toneWarns(c.tone), c.want, c.name) }
        XCTAssertFalse(TurnFold.toneWarns(nil))
    }

    func testModeAndTime() {
        XCTAssertEqual(TurnFold.mode(nil, developer: nil), .fold)
        XCTAssertEqual(TurnFold.mode(nil, developer: false), .hide)
        XCTAssertEqual(TurnFold.mode("all", developer: false), .all)
        XCTAssertEqual(TurnFold.mode("nonsense", developer: true), .fold)
        XCTAssertEqual([0, 400, 45_000, 60_000, 123_000, 3_600_000, 3_720_000].map(TurnFold.time), ["1s", "1s", "45s", "1m", "2m 3s", "1h", "1h 2m"])
        let german = L10n.loadGerman(bundle: Bundle(for: L10n.self))
        XCTAssertEqual(TurnFold.label(ms: 123_000, stopped: false) { translate(.de, $0, $1, german: german) }, "2m 3s gearbeitet")
        XCTAssertEqual(TurnFold.label(ms: nil, stopped: true) { translate(.de, $0, $1, german: german) }, "Gestoppt")
    }

    /// The chat's rows: a folded turn holds the rows it folds, in order; nothing is lost.
    func testChatRows() {
        func ev(_ id: String, _ kind: String, _ at: Double) -> ChatEvent { ChatEvent(id: id, at: at, kind: kind, text: "x", by: kind == "user" ? "person" : nil) }
        let rows: [ChatRow] = [.event(ev("u1", "user", 1000)), .event(ev("a1", "assistant", 2000)), .tools([ev("t1", "tool", 3000), ev("t2", "tool", 9000)]), .event(ev("a2", "assistant", 10_000))]
        let folded = TurnFold.rows(rows, mode: .fold, live: false, liveSince: nil)
        XCTAssertEqual(folded.map(\.id), ["u1", "fold-a1", "a2"])
        guard case let .turn(_, inner, ms, stopped, _) = folded[1] else { return XCTFail("no fold") }
        XCTAssertEqual(inner.map(\.id), ["a1", "tools-t1"])
        XCTAssertEqual(ms, 9000, "from the message to the answer")
        XCTAssertFalse(stopped)
        XCTAssertEqual(TurnFold.rows(rows, mode: .fold, live: true, liveSince: nil), rows, "a running turn never folds")
        XCTAssertEqual(TurnFold.rows(rows, mode: .hide, live: false, liveSince: nil).map(\.id), ["u1", "a2"], "Hide steps: the message and the final answer")
        XCTAssertEqual(TurnFold.rows(rows, mode: .hide, live: true, liveSince: nil).map(\.id), ["u1", "a1", "a2"], "running: the texts as they come")
        XCTAssertEqual(TurnFold.rows(rows, mode: .all, live: false, liveSince: nil), rows)
    }
}
