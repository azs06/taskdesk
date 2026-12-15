import XCTest
@testable import Taskdesk

/// The card of a page or a visual: every case of web/linkcard.cases.json, the same cases web/linkcard.test.ts and
/// Android's LinkCardTest run.
final class LinkCardTests: XCTestCase {
    struct Cases: Decodable { var cases: [Case] }
    struct Case: Decodable {
        var name: String
        var event: Event?
        var card: Card?
        struct Event: Decodable {
            var kind: String?; var act: String?; var url: String?; var label: String?; var title: String?; var `where`: String?
            private enum CodingKeys: String, CodingKey { case kind, act, url, label, title, `where` }
            init(from d: Decoder) throws {
                let c = try d.container(keyedBy: CodingKeys.self)
                func s(_ k: CodingKeys) -> String? { try? c.decodeIfPresent(String.self, forKey: k) }
                kind = s(.kind); act = s(.act); url = s(.url); label = s(.label); title = s(.title); `where` = s(.where)
            }
        }
        struct Both: Decodable { var en: String; var de: String }
        struct Card: Decodable { var kind: String; var title: Both; var sub: Both; var url: String? }
    }

    private func fill(_ key: String, _ vars: [String: Any]) -> String {
        vars.reduce(key) { $0.replacingOccurrences(of: "{\($1.key)}", with: "\($1.value)") }
    }

    func testCases() throws {
        let url = try XCTUnwrap(Bundle(for: LinkCardTests.self).url(forResource: "linkcard.cases", withExtension: "json"))
        let cases = try JSONDecoder().decode(Cases.self, from: Data(contentsOf: url)).cases
        XCTAssertGreaterThanOrEqual(cases.count, 10)
        let german = L10n.loadGerman(bundle: Bundle(for: L10n.self))
        let de: (String, [String: Any]) -> String = { translate(.de, $0, $1, german: german) }
        for c in cases {
            let card = c.event.flatMap { e in LinkCard.of(kind: e.kind ?? "", act: e.act, url: e.url, label: e.label, title: e.title, where: e.where) }
            XCTAssertEqual(card == nil, c.card == nil, c.name)
            guard let card, let want = c.card else { continue }
            XCTAssertEqual(card.kind.rawValue, want.kind, c.name)
            XCTAssertEqual(card.title.shown { self.fill($0, $1) }, want.title.en, c.name)
            XCTAssertEqual(card.title.shown(de), want.title.de, c.name)
            XCTAssertEqual(card.sub.shown { self.fill($0, $1) }, want.sub.en, c.name)
            XCTAssertEqual(card.sub.shown(de), want.sub.de, c.name)
            XCTAssertEqual(card.url, want.url, c.name)
        }
    }

    /// A chat event as the phone decodes it: a page's address and a visual's title come through.
    func testEventDecodes() throws {
        let json = #"[{"id":"a","at":1,"kind":"activity","act":"page","text":"Opened a page","url":"https://example.com/x","label":"Docs"},{"id":"b","at":2,"kind":"activity","act":"widget","text":"Made a visual: Plan","title":"Plan","url":"/preview/t/w"}]"#
        let events = try JSONDecoder().decode([ChatEvent].self, from: Data(json.utf8))
        XCTAssertEqual(LinkCard.of(events[0])?.url, "https://example.com/x")
        XCTAssertEqual(LinkCard.of(events[1])?.title, .text("Plan"))
    }
}
