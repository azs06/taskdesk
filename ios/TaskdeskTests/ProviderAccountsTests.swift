import XCTest
@testable import Taskdesk

/// One provider per agent (server/providers.ts baseIdOf, foldAccounts): a task on one of an agent's accounts shows as
/// the agent, the accounts decode under it, and Use first builds the order the server takes.
final class ProviderAccountsTests: XCTestCase {
    private func provider(_ id: String, kind: String, ready: Bool = true, email: String? = nil) -> ProviderUsage {
        ProviderUsage(id: id, kind: kind, name: id, email: email, ready: ready, status: "ok")
    }

    private var codex: ProviderUsage {
        var p = provider("codex", kind: "codex")
        p.accounts = [provider("codex", kind: "codex", email: "a@example.com"), provider("codex-3", kind: "codex", email: "b@example.com")]
        p.accountIds = ["codex", "codex-3"]
        return p
    }

    func testAgentOfAnAccount() {
        let list = [provider("claude", kind: "claude"), codex, provider("openrouter", kind: "openrouter")]
        XCTAssertEqual(ProviderUsage.agent(of: "codex-3", in: list)?.id, "codex")
        XCTAssertEqual(ProviderUsage.agentId(of: "codex-3", in: list), "codex")
        XCTAssertEqual(ProviderUsage.agentId(of: "codex", in: list), "codex")
        XCTAssertEqual(ProviderUsage.agentId(of: "openrouter", in: list), "openrouter")
        // Not here (yet): the id itself, no agent.
        XCTAssertNil(ProviderUsage.agent(of: "antigravity-2", in: list))
        XCTAssertEqual(ProviderUsage.agentId(of: "antigravity-2", in: list), "antigravity-2")
    }

    func testDecodesAccountsUnderTheAgent() throws {
        let json = """
        {"id":"codex","kind":"codex","name":"OpenAI Codex","ready":true,"status":"Ready","accountIds":["codex","codex-2"],
         "accountOrder":["codex-2"],
         "accounts":[{"id":"codex-2","kind":"codex","name":"OpenAI Codex 2","ready":true,"status":"Ready","email":"b@example.com",
                      "usage":[{"group":"Codex","window":"5h","pct":12}]},
                     {"id":"codex","kind":"codex","name":"OpenAI Codex","ready":false,"status":"Signed out","limitedUntil":5}]}
        """
        let p = try JSONDecoder().decode(ProviderUsage.self, from: Data(json.utf8))
        XCTAssertEqual(p.accountIds, ["codex", "codex-2"])
        XCTAssertEqual(p.accountList.map(\.id), ["codex-2", "codex"])
        XCTAssertEqual(p.accountList[0].usage?.first?.pct, 12)
        XCTAssertEqual(p.accountList[1].limitedUntil, 5)
        // One account: no list under it.
        let one = try JSONDecoder().decode(ProviderUsage.self, from: Data(#"{"id":"x","kind":"codex","name":"X","ready":true,"status":""}"#.utf8))
        XCTAssertTrue(one.accountList.isEmpty)
    }

    func testUseFirstOrderAndMenus() {
        var agent = codex
        agent.accountOrder = ["codex", "gone"]
        XCTAssertEqual(ProviderMenu.useFirstOrder(agent, first: "codex-3", me: nil), ["codex-3", "codex"])
        let v = AccountMenu.Viewer(multiplayer: false, me: nil, admin: false)
        // No card of the agent: each account row carries Move up / down, Use first and the agent's items.
        let second = ProviderMenu.accountItems(agent.accountList[1], pos: 1, agent: agent, viewer: v, personName: { $0 }, adds: true)
        XCTAssertEqual(Array(second.prefix(3)), [.moveUp(disabled: false), .moveDown(disabled: true), .useFirst])
        XCTAssertTrue(second.contains(.remove))
        XCTAssertTrue(second.contains(.edit))
        XCTAssertTrue(second.contains(.addAccount))
        let first = ProviderMenu.accountItems(agent.accountList[0], pos: 0, agent: agent, viewer: v, personName: { $0 })
        XCTAssertFalse(first.contains(.useFirst))
        XCTAssertEqual(first.first, .moveUp(disabled: true))
        XCTAssertFalse(first.contains(.addAccount))
        // One account: no moves, no Use first.
        let one = provider("codex", kind: "codex", email: "a@example.com")
        XCTAssertFalse(ProviderMenu.accountItems(one, pos: 0, agent: one, viewer: v, personName: { $0 }).contains(where: { $0 == .useFirst || $0 == .moveUp(disabled: true) }))
    }

    /// The web's `showsAccounts` (web/ProviderAccounts.tsx): Codex and Antigravity signed in with a subscription show
    /// account rows, one account or several; an API key keeps the provider card; other kinds never.
    func testShowsAccounts() {
        XCTAssertTrue(codex.showsAccounts)
        XCTAssertTrue(provider("codex", kind: "codex").showsAccounts)
        XCTAssertTrue(provider("antigravity", kind: "antigravity").showsAccounts)
        var key = provider("codex", kind: "codex")
        key.status = "Ready (API key)"
        XCTAssertFalse(key.showsAccounts)
        key.status = "uses an api key"
        XCTAssertFalse(key.showsAccounts)
        // Several accounts: rows, even when the agent's own status names a key.
        var many = codex
        many.status = "API key"
        XCTAssertTrue(many.showsAccounts)
        XCTAssertFalse(provider("openrouter", kind: "openrouter").showsAccounts)
        XCTAssertFalse(provider("claude", kind: "claude").showsAccounts)
        // One sign-in: one row, the provider itself.
        XCTAssertEqual(provider("codex", kind: "codex").accountRows.map(\.id), ["codex"])
        XCTAssertEqual(codex.accountRows.map(\.id), ["codex", "codex-3"])
    }

    /// In use: the first account in order that is ready and not at a limit; the badge of each row.
    func testInUseAndBadges() {
        var agent = codex
        var limited = provider("codex", kind: "codex", email: "a@example.com")
        limited.limitedUntil = 2_000
        agent.accounts = [limited, provider("codex-3", kind: "codex", email: "b@example.com"), provider("codex-4", kind: "codex", ready: false)]
        XCTAssertEqual(agent.inUseId(now: 1_000), "codex-3")
        let at = { (_: Double) in "03:00" }
        XCTAssertEqual(ProviderUsage.accountBadge(limited, inUse: false, now: 1_000, reset: at).text, "Limited · 03:00")
        XCTAssertTrue(ProviderUsage.accountBadge(limited, inUse: false, now: 1_000, reset: at).bad)
        let use = ProviderUsage.accountBadge(agent.accounts![1], inUse: true, now: 1_000, reset: at)
        XCTAssertEqual(use.text, "In use")
        XCTAssertTrue(use.strong)
        XCTAssertEqual(ProviderUsage.accountBadge(agent.accounts![1], inUse: false, now: 1_000, reset: at).text, "Ready")
        XCTAssertEqual(ProviderUsage.accountBadge(agent.accounts![2], inUse: false, now: 1_000, reset: at).text, "Not ready")
        var signedOut = provider("codex-5", kind: "codex", ready: false)
        signedOut.status = "Not signed in: run codex login"
        XCTAssertEqual(ProviderUsage.accountBadge(signedOut, inUse: false, now: 1_000, reset: at).text, "Not signed in")
        // After the limit: the first one is in use again.
        XCTAssertEqual(agent.inUseId(now: 3_000), "codex")
    }

    func testDecodesThePlan() throws {
        let p = try JSONDecoder().decode(ProviderUsage.self, from: Data(#"{"id":"codex","kind":"codex","name":"OpenAI Codex","ready":true,"status":"","plan":"ChatGPT Plus"}"#.utf8))
        XCTAssertEqual(p.plan, "ChatGPT Plus")
    }

    /// web/provideraccount.test.ts 'capHit': the same cases.
    func testCapHit() {
        let now = 1_000.0
        var a = provider("codex", kind: "codex")
        a.usage = [.init(group: "Codex", window: "5h", pct: 82, resetsAt: now + 500), .init(group: "Codex", window: "week", pct: 40, resetsAt: now + 9_000)]
        XCTAssertNil(a.capHit(now: now))
        a.cap = AccountUsage.Cap(fiveHour: 90)
        XCTAssertNil(a.capHit(now: now))
        a.cap = AccountUsage.Cap(fiveHour: 80)
        XCTAssertEqual(a.capHit(now: now), ProviderUsage.CapHit(until: now + 500))
        a.cap = AccountUsage.Cap(fiveHour: 80, sevenDay: 40)
        XCTAssertEqual(a.capHit(now: now), ProviderUsage.CapHit(until: now + 9_000))
        var past = provider("codex", kind: "codex")
        past.usage = [.init(group: "Codex", window: "5h", pct: 99, resetsAt: now - 1)]
        past.cap = AccountUsage.Cap(fiveHour: 50)
        XCTAssertNil(past.capHit(now: now))
        // At its cap: not in use, the next account is; its badge says until when.
        var agent = codex
        var capped = provider("codex", kind: "codex")
        capped.usage = a.usage
        capped.cap = AccountUsage.Cap(fiveHour: 80)
        agent.accounts = [capped, provider("codex-3", kind: "codex")]
        XCTAssertEqual(agent.inUseId(now: now), "codex-3")
        XCTAssertEqual(ProviderUsage.accountBadge(capped, inUse: false, now: now, reset: { _ in "03:00" }).text, "At its cap · 03:00")
        XCTAssertEqual(AccountRowState.of(capped, inUse: false, now: now).usableAgain, now + 500)
    }

    /// One badge set for the Claude rows too (web ModelsPage.tsx accountState).
    func testClaudeRowState() {
        var a = AccountUsage(email: "a@example.com")
        a.state = "ok"
        a.mayUse = true
        XCTAssertEqual(AccountRowState.of(a), .ready)
        a.active = true
        XCTAssertEqual(AccountRowState.of(a), .inUse)
        XCTAssertEqual(AccountRowState.of(a).badge(reset: { _ in "" })?.strong, true)
        a.state = "limited"; a.limitedUntil = 5
        XCTAssertEqual(AccountRowState.of(a), .limited(5))
        XCTAssertEqual(AccountRowState.of(a).badge(reset: { _ in "Fri 03:00" })?.text, "Limited · Fri 03:00")
        a.state = "capped"; a.capped = AccountUsage.Capped(window: "fiveHour", until: nil)
        XCTAssertEqual(AccountRowState.of(a).badge(reset: { _ in "" })?.text, "At its cap")
        a.state = "problem"
        XCTAssertEqual(AccountRowState.of(a).badge(reset: { _ in "" })?.text, "Skipped")
        a.state = "rejected"
        XCTAssertEqual(AccountRowState.of(a).badge(reset: { _ in "" })?.text, "Token rejected")
        a.expired = true
        XCTAssertEqual(AccountRowState.of(a).badge(reset: { _ in "" })?.text, "Sign-in expired")
        var other = AccountUsage(email: "b@example.com")
        other.state = "ok"; other.mayUse = false
        XCTAssertNil(AccountRowState.of(other).badge(reset: { _ in "" }))
    }

    /// Grok Build on its plan (`subscription`) shows as an account row; with an API key (no `subscription`) it does not.
    func testPlanSignInShowsAccounts() throws {
        let p = try JSONDecoder().decode(ProviderUsage.self, from: Data(#"{"id":"grok","kind":"acp","agent":"grok-build","name":"Grok Build","ready":true,"status":"","subscription":true,"plan":"SuperGrok","cap":{"sevenDay":90}}"#.utf8))
        XCTAssertTrue(p.showsAccounts)
        XCTAssertEqual(p.cap?.sevenDay, 90)
        XCTAssertEqual(ProviderMenu.accountSub(p), "SuperGrok · Usage cap (week 90 %)")
        var key = p
        key.subscription = nil
        XCTAssertFalse(key.showsAccounts)
        // One account only: no Add account.
        let v = AccountMenu.Viewer(multiplayer: false, me: nil, admin: false)
        XCTAssertFalse(ProviderMenu.accountItems(p, pos: 0, agent: p, viewer: v, personName: { $0 }, adds: true).contains(.addAccount))
    }

    /// Usage cap for everyone who manages the account; Check again only while it is limited or at its cap.
    func testCapAndCheckInTheMenu() {
        let v = AccountMenu.Viewer(multiplayer: false, me: nil, admin: false)
        var a = provider("codex", kind: "codex")
        var items = ProviderMenu.accountItems(a, pos: 0, agent: a, viewer: v, personName: { $0 })
        XCTAssertTrue(items.contains(.cap("")))
        XCTAssertFalse(items.contains(.checkAgain))
        XCTAssertEqual(ProviderMenu.label(.cap("")), "Usage cap")
        a.limitedUntil = Date().timeIntervalSince1970 * 1000 + 60_000
        a.cap = AccountUsage.Cap(fiveHour: 80, sevenDay: 90)
        items = ProviderMenu.accountItems(a, pos: 0, agent: a, viewer: v, personName: { $0 })
        XCTAssertTrue(items.contains(.checkAgain))
        XCTAssertEqual(ProviderMenu.label(.cap(AccountMenu.capText(a.cap))), "Usage cap (5 h 80 % · week 90 %)")
        // A shared server: not for someone else's account.
        let other = AccountMenu.Viewer(multiplayer: true, me: "bob", admin: false)
        a.accountGrants = [.init(id: "g1", source: "alice", owner: "alice", sharedWith: ["*"])]
        XCTAssertFalse(ProviderMenu.accountItems(a, pos: 0, agent: a, viewer: other, personName: { $0 }).contains(.checkAgain))
        XCTAssertFalse(ProviderMenu.accountItems(a, pos: 0, agent: a, viewer: other, personName: { $0 }).contains { if case .cap = $0 { return true }; return false })
        let owner = AccountMenu.Viewer(multiplayer: true, me: "alice", admin: false)
        XCTAssertTrue(ProviderMenu.accountItems(a, pos: 0, agent: a, viewer: owner, personName: { $0 }).contains(.checkAgain))
    }

    /// A task's limit row offers the other agents' usable accounts, not the one the task is on.
    func testSwitchOptions() {
        var agent = codex
        var limited = provider("codex-4", kind: "codex")
        limited.limitedUntil = 2_000
        agent.accounts = [provider("codex", kind: "codex"), provider("codex-3", kind: "codex"), limited, provider("codex-5", kind: "codex", ready: false)]
        let list = [provider("claude", kind: "claude"), agent, provider("openrouter", kind: "openrouter")]
        XCTAssertEqual(ProviderUsage.switchOptions(list, current: "codex", now: 1_000).map(\.id), ["codex-3"])
        XCTAssertEqual(ProviderUsage.switchOptions(list, current: nil, now: 1_000).map(\.id), ["codex", "codex-3"])
        XCTAssertEqual(ProviderUsage.switchOptions(list, current: nil, now: 1_000).first?.agent.id, "codex")
    }

    /// "In use" comes from the server (web/inuse.ts): one account across every agent; an older server without the
    /// field keeps each row's own rule. "Use for new chats" on every ready row but that one.
    func testInUseFromTheServer() throws {
        let page = try JSONDecoder().decode(ProvidersPage.self, from: Data(#"{"providers":[],"inUse":{"agent":"codex","account":"codex-3"}}"#.utf8))
        XCTAssertTrue(page.hasInUse)
        XCTAssertEqual(ProvidersPage.rowInUse(page.inUse, has: page.hasInUse, id: "codex-3"), true)
        XCTAssertEqual(ProvidersPage.rowInUse(page.inUse, has: page.hasInUse, id: "codex"), false)
        XCTAssertEqual(ProvidersPage.claudeInUse(page.inUse, has: page.hasInUse, active: true), false)
        let none = try JSONDecoder().decode(ProvidersPage.self, from: Data(#"{"providers":[],"inUse":null}"#.utf8))
        XCTAssertTrue(none.hasInUse)
        XCTAssertEqual(ProvidersPage.claudeInUse(none.inUse, has: none.hasInUse, active: true), false)
        let old = try JSONDecoder().decode(ProvidersPage.self, from: Data(#"{"providers":[]}"#.utf8))
        XCTAssertFalse(old.hasInUse)
        XCTAssertNil(ProvidersPage.rowInUse(old.inUse, has: old.hasInUse, id: "codex"))
        let v = AccountMenu.Viewer(multiplayer: true, me: "alice", admin: true)
        let agent = codex
        XCTAssertTrue(ProviderMenu.accountItems(agent.accountList[0], pos: 0, agent: agent, viewer: v, personName: { $0 }, inUse: false).contains(.useFirst))
        XCTAssertFalse(ProviderMenu.accountItems(agent.accountList[1], pos: 1, agent: agent, viewer: v, personName: { $0 }, inUse: true).contains(.useFirst))
        XCTAssertEqual(ProviderMenu.label(.useFirst), "Use for new chats")
    }
}
