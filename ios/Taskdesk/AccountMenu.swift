import Foundation

/// The rules of a Claude account's ⋯ menu on Settings › AI providers, as the web's ModelsPage.tsx `accountRow`, and of
/// the Sharing editor of an account or a provider's account grant (web/Team.tsx `Sharing`). Pure, tested in
/// AccountMenuTests.swift; the views are in UsageView.swift.
enum AccountMenu {
    /// Who looks: a shared server (`multiplayer`), the person's id and whether they are an admin.
    struct Viewer: Equatable {
        var multiplayer: Bool
        var me: String?
        var admin: Bool
    }

    /// One entry of the menu, in the web's order.
    enum Item: Hashable {
        case moveUp(disabled: Bool)
        case moveDown(disabled: Bool)
        /// "Use for new chats": the account new tasks take (web/inuse.ts).
        case useForNew
        case check
        case signInAgain
        case bringConnectors
        case cap
        case sharing
        case moreUsage
        case remove

        var disabled: Bool {
            switch self {
            case .moveUp(let d), .moveDown(let d): return d
            default: return false
            }
        }
    }

    /// The person may change the account: on a single computer always, on a shared server an admin or its owner.
    static func canManage(_ a: AccountUsage, _ v: Viewer) -> Bool {
        !v.multiplayer || v.admin || (a.owner != nil && a.owner == v.me)
    }

    /// The menu of one account. `pos`: its place among the usable accounts (`usable` of them), nil when not among them;
    /// `all`: every account of the page (an account of mine with the connectors hides "Bring my claude.ai connectors").
    static func items(_ a: AccountUsage, pos: Int?, usable: Int, all: [AccountUsage], viewer v: Viewer, inUse: Bool? = nil) -> [Item] {
        let manage = canManage(a, v)
        let connectors = a.connectors == true
        var out: [Item] = []
        if v.multiplayer, let pos, usable > 1 {
            out.append(.moveUp(disabled: pos == 0))
            out.append(.moveDown(disabled: pos == usable - 1))
        }
        // Every usable account but the one in use, like the web (nil: not known, no entry).
        if pos != nil, inUse == false, a.capped == nil, a.hasToken != false, a.mayUse != false, a.expired != true, a.limitedUntil == nil, a.problem == nil { out.append(.useForNew) }
        if v.multiplayer, manage, a.problem != nil { out.append(.check) }
        // A full login (claude.ai connectors) is signed in again only by its owner.
        if v.multiplayer, manage, a.expired == true || a.hasToken == false, !connectors || a.owner == v.me { out.append(.signInAgain) }
        // An account without the connectors: a full sign-in brings the person's claude.ai connectors (claudelogin.ts).
        let mine = Set(all.filter { $0.connectors == true && $0.owner != nil && $0.owner == v.me && !$0.email.isEmpty }.map { $0.email.lowercased() })
        if v.multiplayer, !connectors, a.mayUse != false, !a.email.isEmpty, !mine.contains(a.email.lowercased()) { out.append(.bringConnectors) }
        if v.multiplayer, manage { out.append(.cap) }
        // A full login brings its owner's claude.ai connectors: it is never shared (server/claudelogin.ts).
        if v.multiplayer, v.admin, !connectors { out.append(.sharing) }
        if manage, a.hasToken != false { out.append(.moreUsage) }
        if manage { out.append(.remove) }
        return out
    }

    /// The label of a menu entry, the web's words.
    static func label(_ item: Item, _ a: AccountUsage) -> String {
        switch item {
        case .moveUp: return tr("Move up")
        case .moveDown: return tr("Move down")
        case .useForNew: return tr("Use for new chats")
        case .check: return tr("Check again")
        case .signInAgain: return tr("Sign in again")
        case .bringConnectors: return tr("Bring my claude.ai connectors")
        case .cap:
            let c = capText(a.cap)
            return c.isEmpty ? tr("Usage cap") : tr("Usage cap ({cap})", ["cap": c])
        case .sharing: return tr("Sharing")
        case .moreUsage:
            let x = extraText(a.usage?.extra)
            return x.isEmpty ? tr("Get more usage…") : tr("Get more usage… ({extra})", ["extra": x])
        case .remove: return tr("Remove")
        }
    }

    /// claude.ai's usage page: extra usage and free limit resets (no API has either).
    static let claudeUsageURL = URL(string: "https://claude.ai/settings/usage")! // i18n-ignore: an address

    /// The text of a usage cap, e.g. "5 h 80 % · week 90 %"; empty when it has none.
    static func capText(_ cap: AccountUsage.Cap?) -> String {
        var parts: [String] = []
        if let n = cap?.fiveHour, n > 0 { parts.append("5 h \(n) %") } // i18n-ignore: as the web's capText
        if let n = cap?.sevenDay, n > 0 { parts.append(tr("week {pct} %", ["pct": n])) }
        return parts.joined(separator: " · ")
    }

    /// Extra usage in words (the web's `extraText`): "Extra usage: off", "…: $12.50 of $50.00 used", "…: on"; empty
    /// when not known.
    static func extraText(_ x: AccountUsage.Extra?, locale: Locale = L10n.shared.locale) -> String {
        guard let x else { return "" }
        if !x.enabled { return tr("Extra usage: off") }
        guard let used = x.usedMinor else { return tr("Extra usage: on") }
        let f = NumberFormatter()
        f.numberStyle = .currency
        f.locale = locale
        f.currencyCode = x.currency ?? "USD" // i18n-ignore: a currency code
        let money = { (n: Double) in f.string(from: NSNumber(value: n / 100)) ?? String(format: "$%.2f", n / 100) }
        if let limit = x.limitMinor { return tr("Extra usage: {used} of {limit} used", ["used": money(used), "limit": money(limit)]) }
        return tr("Extra usage: {used} used", ["used": money(used)])
    }

    /// The card's second line (the web's `sub`): the email when it is not the name, the org, the plan, the connectors
    /// and the cap.
    static func sub(_ a: AccountUsage) -> String {
        var parts: [String] = []
        if !a.email.isEmpty, a.email != a.displayName { parts.append(a.email) }
        if let o = a.org, !o.isEmpty { parts.append(o) }
        if let p = a.plan, !p.isEmpty { parts.append(p) }
        if a.connectors == true { parts.append(tr("claude.ai connectors")) }
        let c = capText(a.cap)
        if !c.isEmpty { parts.append(tr("Usage cap ({cap})", ["cap": c])) }
        return parts.joined(separator: " · ")
    }

    /// A field of the cap form is fine: empty (no cap) or a whole number 1–99 (the web's CapForm).
    static func capValid(_ s: String) -> Bool {
        let t = s.trimmingCharacters(in: .whitespaces)
        if t.isEmpty { return true }
        guard t.count <= 2, t.allSatisfy({ $0.isASCII && $0.isNumber }), let n = Int(t) else { return false }
        return n >= 1
    }

    /// The value a field saves: nil when empty.
    static func capValue(_ s: String) -> Int? {
        let t = s.trimmingCharacters(in: .whitespaces)
        return t.isEmpty ? nil : Int(t)
    }

    /// Moves `id` one place up (-1) or down (+1), swapping it with its neighbour (web/team.ts `moveInOrder`); the list
    /// as it was when it cannot move.
    static func moveInOrder(_ ids: [String], _ id: String, _ delta: Int) -> [String] {
        guard let i = ids.firstIndex(of: id) else { return ids }
        let j = i + delta
        guard j >= 0, j < ids.count else { return ids }
        var next = ids
        next.swapAt(i, j)
        return next
    }

    // MARK: - Sharing (web/Team.tsx `Sharing`)

    /// A change of who owns an account and who shares it; nil fields stay as they are.
    struct SharingChange: Equatable {
        var owner: String?
        var sharedWith: [String]?

        var body: [String: Any] {
            var b: [String: Any] = [:]
            if let owner { b["owner"] = owner }
            if let sharedWith { b["sharedWith"] = sharedWith }
            return b
        }
    }

    /// Who owns it and who shares it: "company" or a person, and the people ("*" = everyone).
    struct Shares: Equatable {
        var owner: String
        var sharedWith: [String]

        var everyone: Bool { sharedWith.contains("*") }
        /// The people it is shared with by name (not its owner).
        func named(_ people: [String]) -> [String] { people.filter { $0 != owner && sharedWith.contains($0) } }
        /// Shared with nobody: the Private chip is on.
        func none(_ people: [String]) -> Bool { !everyone && named(people).isEmpty }

        func applying(_ c: SharingChange) -> Shares {
            Shares(owner: c.owner ?? owner, sharedWith: c.sharedWith ?? sharedWith)
        }

        /// The Everyone chip: on → off (shared with nobody), off → everyone.
        func tapEveryone() -> SharingChange { SharingChange(sharedWith: everyone ? [] : ["*"]) }

        /// The Private chip: only when it is not on already.
        func tapPrivate(_ people: [String]) -> SharingChange? { none(people) ? nil : SharingChange(sharedWith: []) }

        /// A person's chip: while Everyone is on, sharing goes to just that person; else it turns them on or off.
        func toggle(_ id: String) -> SharingChange {
            if everyone { return SharingChange(sharedWith: [id]) }
            return SharingChange(sharedWith: sharedWith.contains(id) ? sharedWith.filter { $0 != id } : sharedWith + [id])
        }

        /// A new owner: the company with nobody named shares with everyone; a person who was shared with drops out.
        func pickOwner(_ o: String) -> SharingChange? {
            if owner == o { return nil }
            if o == "company" && sharedWith.isEmpty { return SharingChange(owner: o, sharedWith: ["*"]) }
            let next = sharedWith.filter { $0 != o }
            return next.count != sharedWith.count ? SharingChange(owner: o, sharedWith: next) : SharingChange(owner: o)
        }

        /// The header's words: Everyone; for the company the people or Private; else the owner and the people.
        func summary(_ people: [String], name: (String) -> String) -> String {
            if everyone { return tr("Everyone") }
            let n = named(people)
            if owner == "company" { return n.isEmpty ? tr("Private") : n.map(name).joined(separator: ", ") }
            return n.isEmpty ? name(owner) : ([owner] + n).map(name).joined(separator: ", ")
        }
    }
}

/// The state of one account row on Settings › AI providers and in the account switch, a Claude account's and an
/// agent's (Codex, Antigravity, an ACP agent on its plan) alike: one badge set (the web's ModelsPage.tsx `accountState`
/// and ProviderAccounts.tsx). Pure, tested in ProviderAccountsTests.swift.
enum AccountRowState: Equatable {
    /// Cannot run: Sign-in expired, Token rejected, No token, Not signed in or Not ready (the text).
    case signedOut(String)
    /// Skipped because of the account itself (a Claude problem).
    case skipped
    /// At its usage limit, until (ms; nil: not known).
    case limited(Double?)
    /// At its usage cap, until (ms; nil: not known).
    case capped(Double?)
    /// The account new tasks take.
    case inUse
    case ready
    /// No badge (a Claude account this person may not use).
    case none

    struct Badge: Equatable {
        var text: String
        var bad: Bool
        /// In use: the accent tone.
        var strong: Bool
    }

    /// The badge; nil for `none`. `reset`: a reset time in words ("03:00").
    func badge(reset: (Double) -> String) -> Badge? {
        switch self {
        case .signedOut(let text): return Badge(text: text, bad: true, strong: false)
        case .skipped: return Badge(text: tr("Skipped"), bad: true, strong: false)
        case .limited(let until):
            return Badge(text: until.map { tr("Limited · {reset}", ["reset": reset($0)]) } ?? tr("Limited"), bad: true, strong: false)
        case .capped(let until):
            return Badge(text: until.map { tr("At its cap · {reset}", ["reset": reset($0)]) } ?? tr("At its cap"), bad: true, strong: false)
        case .inUse: return Badge(text: tr("In use"), bad: false, strong: true)
        case .ready: return Badge(text: tr("Ready"), bad: false, strong: false)
        case .none: return nil
        }
    }

    /// When a limited or capped account is usable again (the footer's "Usable again …"); nil otherwise or unknown.
    var usableAgain: Double? {
        switch self {
        case .limited(let until), .capped(let until): return until
        default: return nil
        }
    }

    /// A Claude account (GET /api/accounts).
    /// `inUse`: "In use" from the server (ProvidersPage.claudeInUse); nil (an older server): the account's own `active`.
    static func of(_ a: AccountUsage, inUse: Bool? = nil) -> AccountRowState {
        if a.expired == true { return .signedOut(tr("Sign-in expired")) }
        switch a.effectiveState {
        case "rejected": return .signedOut(tr("Token rejected"))
        case "no-token": return .signedOut(tr("No token"))
        case "problem": return .skipped
        case "limited": return .limited(a.limitedUntil)
        case "capped": return .capped(a.capped?.until)
        default: break
        }
        if a.hasToken == false { return .signedOut(tr("No token")) }
        if inUse ?? (a.active == true) { return .inUse }
        return a.mayUse == false ? .none : .ready
    }

    /// An agent's account row (`inUse`: the account new tasks take, ProvidersPage.inUse from the server).
    static func of(_ p: ProviderUsage, inUse: Bool, now: Double = Date().timeIntervalSince1970 * 1000) -> AccountRowState {
        if !p.ready {
            return .signedOut(p.status.range(of: "^not signed in", options: [.regularExpression, .caseInsensitive]) != nil ? tr("Not signed in") : tr("Not ready")) // i18n-ignore: a pattern
        }
        if let l = p.limit(now: now) { return .limited(l.resetsAt) }
        if let c = p.capHit(now: now) { return .capped(c.until) }
        return inUse ? .inUse : .ready
    }
}
