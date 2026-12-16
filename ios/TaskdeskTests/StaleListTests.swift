import XCTest
@testable import Taskdesk

/// The old-list note (Store.staleSince): an old copy of the list says from when it is while no new one is in.
final class StaleListTests: XCTestCase {
    private let now = Date(timeIntervalSince1970: 1_800_000_000)

    func testOldListWhileWaitingSaysItsTime() {
        let at = now.addingTimeInterval(-8 * 3600)
        XCTAssertEqual(Store.staleSince(listAt: at, waiting: true, now: now), at)
    }

    func testFreshListShowsNoNote() {
        XCTAssertNil(Store.staleSince(listAt: now.addingTimeInterval(-10), waiting: true, now: now))
    }

    func testNotWaitingShowsNoNote() {
        XCTAssertNil(Store.staleSince(listAt: now.addingTimeInterval(-8 * 3600), waiting: false, now: now))
    }

    func testNoListYetShowsNoNote() {
        XCTAssertNil(Store.staleSince(listAt: nil, waiting: true, now: now))
    }

    func testSavedListStaysVisibleDuringRefresh() {
        let saved = now.addingTimeInterval(-8 * 3600)
        XCTAssertEqual(Store.staleSince(listAt: saved, waiting: true, now: now), saved)
        XCTAssertFalse(Store.shadowing(updating: true, fetched: true, offline: false))
        XCTAssertTrue(Store.shadowing(updating: true, fetched: false, offline: false), "wait for the list and Mine filter")
        XCTAssertFalse(Store.shadowing(updating: true, fetched: true, offline: true))
        XCTAssertFalse(Store.shadowing(updating: false, fetched: false, offline: false))
    }
}
