import XCTest
@testable import Taskdesk

/// A subagent's progress on its step (StepSub.swift) against shared/items/stepsub.cases.json, the same cases as
/// shared/items/stepsub.test.ts and the Android app's StepSubTest.
final class StepSubTests: XCTestCase {
    private struct Case: Decodable {
        var name: String
        var sub: StepSub?
        var now: Double
        var en: String
    }
    private struct Cases: Decodable { var cases: [Case] }
    private let en: (String, [String: String]) -> String = { k, v in v.reduce(k) { $0.replacingOccurrences(of: "{\($1.key)}", with: $1.value) } }

    func testCases() throws {
        let url = try XCTUnwrap(Bundle(for: StepSubTests.self).url(forResource: "stepsub.cases", withExtension: "json"))
        let cases = try JSONDecoder().decode(Cases.self, from: Data(contentsOf: url)).cases
        XCTAssertGreaterThanOrEqual(cases.count, 10)
        for c in cases { XCTAssertEqual(StepSub.meta(c.sub, now: c.now, tr: en), c.en, c.name) }
    }

    func testGerman() {
        let german = L10n.loadGerman(bundle: Bundle(for: L10n.self))
        let sub = StepSub(status: "running", toolUses: 3, startedAt: 1, endedAt: nil)
        XCTAssertEqual(StepSub.meta(sub, now: 2001) { translate(.de, $0, $1, german: german) }, "Läuft · 3 Werkzeugaufrufe · 2s")
    }

    func testFuzzNeverShowsBrokenNumbers() {
        var seed: UInt64 = 7
        func rnd() -> Double { seed = seed &* 6364136223846793005 &+ 1442695040888963407; return Double(seed >> 11) / Double(1 << 53) }
        let nums: [Double?] = [nil, 0, -1, 1, 2.5, .nan, .infinity, -.infinity, 1e15, 1000, 60000]
        let states = ["running", "completed", "failed", "stopped", "x", ""]
        for _ in 0..<3000 {
            let sub = StepSub(status: states[Int(rnd() * Double(states.count))], toolUses: nums[Int(rnd() * Double(nums.count))], startedAt: nums[Int(rnd() * Double(nums.count))], endedAt: nums[Int(rnd() * Double(nums.count))])
            let text = StepSub.meta(sub, now: [0, 1000, 1e13, .nan][Int(rnd() * 4)], tr: en)
            XCTAssertNil(text.range(of: "nan|inf|-\\d|· ·", options: [.regularExpression, .caseInsensitive]), text)
        }
    }
}
