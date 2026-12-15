import XCTest
@testable import Taskdesk

/// Activity rows (web/activityitem.ts) against shared/items/activityitem.cases.json, the same cases as shared/items/activityitem.test.ts
/// and the Android app's ActivityItemTest: the line and who in English and German from the server's item, and the icon.
final class ActivityItemTests: XCTestCase {
    func testCases() throws {
        let url = try XCTUnwrap(Bundle(for: ActivityItemTests.self).url(forResource: "activityitem.cases", withExtension: "json"))
        let root = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: url)) as? [String: Any])
        let cases = try XCTUnwrap(root["cases"] as? [[String: Any]])
        XCTAssertGreaterThanOrEqual(cases.count, 12)
        let german = L10n.loadGerman(bundle: Bundle(for: L10n.self))
        let en: (String, [String: Any]) -> String = { translate(.en, $0, $1, german: [:]) }
        let de: (String, [String: Any]) -> String = { translate(.de, $0, $1, german: german) }
        for c in cases {
            let name = c["name"] as? String ?? ""
            var obj: [String: Any] = ["id": "a", "at": 1, "kind": "activity"]
            for (k, v) in c["ev"] as? [String: Any] ?? [:] { obj[k] = v }
            for (k, v) in c["item"] as? [String: Any] ?? [:] { obj[k] = v }
            let e = try JSONDecoder().decode(ChatEvent.self, from: JSONSerialization.data(withJSONObject: obj))
            XCTAssertEqual(Activities.text(e, translate: en), c["en"] as? String, name)
            XCTAssertEqual(Activities.text(e, translate: de), c["de"] as? String, name)
            if let whoEn = c["whoEn"] as? String {
                XCTAssertEqual(Activities.who(e, translate: en), whoEn, name)
                XCTAssertEqual(Activities.who(e, translate: de), c["whoDe"] as? String, name)
            }
            // An older server sends no icon: the act gives the same one.
            var old = e
            old.icon = nil
            XCTAssertEqual(Activities.icon(old), e.icon, name)
        }
    }

    /// An older server sends no item: the text and who as they came.
    func testOlderServer() {
        var e = ChatEvent(id: "a", at: 1, kind: "activity", text: "Archived")
        e.who = "by Alice"
        e.act = "archive"
        XCTAssertEqual(Activities.text(e) { k, _ in "!" + k }, "Archived")
        XCTAssertEqual(Activities.who(e) { k, _ in "!" + k }, "by Alice")
        XCTAssertEqual(Activities.icon(e), "archive")
        XCTAssertEqual(Activities.symbol("nothing"), "clock")
    }
}
