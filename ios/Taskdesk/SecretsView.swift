import LocalAuthentication
import SwiftUI

/// Settings › Passwords and keys › Keys, as the web's (web/Secrets.tsx, web/secretlist.ts): the keys and tokens agents, connectors and models
/// use, in three parts (needs you, in use, agents and scripts), each with its level, what uses it, its check, its last
/// use, Show and Copy, Replace and Delete. The same calls as the web (server/routes/secrets.ts). Show asks for Face ID,
/// Touch ID or the passcode right before it reads a value (only keys that fill at once; the route refuses the rest),
/// shows it until Hide or the page goes, and Copy puts it on this phone's clipboard only, for 60 s.

struct SecretRowItem: Decodable, Equatable, Identifiable {
    struct Use: Decodable, Equatable { var kind: String; var label: String; var id: String? }
    struct Check: Decodable, Equatable { var ok: Bool?; var at: Double; var detail: String? }
    struct LastUse: Decodable, Equatable { var at: Double; var by: String; var taskTitle: String? }
    struct Conflict: Decodable, Equatable { var at: Double; var from: String }
    var id: String
    var name: String
    var service: String
    var title: String
    var level: String?
    var vault: String?
    var vaultName: String?
    var missing: Bool?
    var check: Check?
    var lastUse: LastUse?
    var usedBy: [Use]
    var checkable: Bool
    var conflict: Conflict?
    var serverCannot: Bool?

    /// Which part of the list it is in (web/secretlist.ts partOf).
    var part: String {
        if missing == true || check?.ok == false || serverCannot == true || conflict != nil { return "needs" }
        return usedBy.isEmpty ? "agents" : "used"
    }
    /// The service for the calls: none for Taskdesk's own keys.
    var svc: String? { service == "taskdesk" ? nil : service }
}
struct SecretsPage: Decodable, Equatable {
    struct Move: Decodable, Equatable {
        struct Failed: Decodable, Equatable { var name: String }
        var failed: [Failed]
        var error: String?
    }
    var secrets: [SecretRowItem]
    var devices: Bool
    var move: Move?
}
private struct SecretVault: Decodable { var vault: String }
private struct SecretCheckResult: Decodable { var ok: Bool?; var detail: String? }
private struct SecretValue: Decodable { var value: String }
private struct SecretsNeeds: Decodable { var secrets: Int }

extension API {
    /// How many keys need the person (the Keys row's state, like the web's).
    func secretsNeeds() async throws -> Int { try JSONDecoder().decode(SecretsNeeds.self, from: await send("/api/secrets/needs", timeout: 15)).secrets }
    func secrets() async throws -> SecretsPage { try JSONDecoder().decode(SecretsPage.self, from: await send("/api/secrets", timeout: 20)) }
    /// The vault it went into.
    /// `title`: the key's title in the vault (Settings › To-dos › Import's Linear key, as the web's).
    func secretSet(_ name: String, _ value: String, service: String? = nil, level: String? = nil, title: String? = nil) async throws -> String {
        var b: [String: Any] = ["name": name, "value": value]
        if let service { b["service"] = service }
        if let title { b["title"] = title }
        if let level { b["level"] = level }
        return try JSONDecoder().decode(SecretVault.self, from: await send("/api/secrets/set", method: "POST", body: b, timeout: 30)).vault
    }
    func secretDelete(_ name: String, service: String?) async throws {
        var b: [String: Any] = ["name": name]
        if let service { b["service"] = service }
        _ = try await send("/api/secrets/delete", method: "POST", body: b, timeout: 20)
    }
    func secretLevel(_ name: String, _ level: String, service: String?) async throws -> String {
        var b: [String: Any] = ["name": name, "level": level]
        if let service { b["service"] = service }
        return try JSONDecoder().decode(SecretVault.self, from: await send("/api/secrets/level", method: "POST", body: b, timeout: 30)).vault
    }
    /// A key's value (only one that fills at once; the route refuses the rest). The caller asks for Face ID first.
    func secretReveal(_ name: String, service: String?) async throws -> String {
        var b: [String: Any] = ["name": name]
        if let service { b["service"] = service }
        return try JSONDecoder().decode(SecretValue.self, from: await send("/api/secrets/reveal", method: "POST", body: b, timeout: 20)).value
    }
    func secretCheck(_ name: String, service: String?) async throws -> (ok: Bool?, detail: String?) {
        var b: [String: Any] = ["name": name]
        if let service { b["service"] = service }
        let r = try JSONDecoder().decode(SecretCheckResult.self, from: await send("/api/secrets/check", method: "POST", body: b, timeout: 30))
        return (r.ok, r.detail)
    }
}

enum SecretWords {
    static let levels: [(id: String, label: String, tip: String)] = [
        ("free", "Fills at once", "Taskdesk and your agents use it without asking you"), // i18n-ignore: tr() where shown
        ("approval", "Asks you", "A chat asks you first, on your phone or computer (face or fingerprint)"), // i18n-ignore: tr() where shown
        ("never", "Never for agents", "Only you, on your own devices"), // i18n-ignore: tr() where shown
    ]
    static func level(_ id: String?) -> String { tr(levels.first { $0.id == id }?.label ?? "") }
    /// The list in its order: needs you, in use, agents and scripts; Taskdesk's own first, then by name.
    static func sorted(_ rows: [SecretRowItem]) -> [SecretRowItem] {
        let rank = ["needs": 0, "used": 1, "agents": 2]
        return rows.sorted { a, b in
            let ra = rank[a.part] ?? 2, rb = rank[b.part] ?? 2
            if ra != rb { return ra < rb }
            let ta = a.service == "taskdesk" ? 0 : 1, tb = b.service == "taskdesk" ? 0 : 1
            if ta != tb { return ta < tb }
            return a.name.localizedCompare(b.name) == .orderedAscending
        }
    }
    static func matches(_ r: SecretRowItem, _ q: String) -> Bool {
        let s = q.trimmingCharacters(in: .whitespaces).lowercased()
        if s.isEmpty { return true }
        return ([r.name, r.title, r.service] + r.usedBy.map(\.label)).contains { $0.lowercased().contains(s) }
    }
    /// What a "Used by" entry says (web/secretlist.ts usedLabel; the connector's own name as the server sends it).
    static func used(_ u: SecretRowItem.Use) -> String {
        for (suffix, key) in [(" connector", "{name} connector"), (" model provider", "{name} model provider"), (" agent", "{name} agent")] where u.label.hasSuffix(suffix) { // i18n-ignore: suffixes of the server's labels
            return tr(key, ["name": String(u.label.dropLast(suffix.count))])
        }
        for word in ["Voice", "Messengers"] where u.label.hasPrefix(word + " › ") { // i18n-ignore: the server's labels
            return tr(word) + " › " + String(u.label.dropFirst(word.count + 3))
        }
        return u.label
    }
    static func usedText(_ r: SecretRowItem) -> String { r.usedBy.isEmpty ? tr("Agents and scripts") : r.usedBy.map(used).joined(separator: ", ") }
    /// The check's words and whether they are bad (web checkText).
    static func check(_ r: SecretRowItem) -> (text: String, bad: Bool, ok: Bool) {
        if r.missing == true { return (tr("No value yet"), true, false) }
        if r.serverCannot == true { return (tr("Taskdesk cannot open it at this level"), true, false) }
        if r.conflict != nil { return (tr("Two values: pick one"), true, false) }
        guard let c = r.check else { return (r.checkable ? tr("Not checked yet") : tr("No automatic check"), false, false) }
        if c.ok == false { return (c.detail ?? tr("Failed"), true, false) }
        if c.ok == nil { return (c.detail ?? tr("No automatic check"), false, false) }
        return (tr("Works · {when}", ["when": ago(c.at)]), false, true)
    }
    static func ago(_ ms: Double) -> String {
        let f = RelativeDateTimeFormatter()
        f.locale = L10n.shared.locale
        return f.localizedString(for: Date(timeIntervalSince1970: ms / 1000), relativeTo: Date())
    }
}

struct SecretsView: View {
    @EnvironmentObject var store: Store
    @State private var page: SecretsPage?
    @State private var error: String?
    @State private var q = ""
    @State private var creating = false
    private typealias S = SettingsTree.Secrets

    var body: some View {
        Form {
            if let page {
                Section {
                    if creating {
                        NewSecretForm(devices: page.devices, onCancel: { creating = false }) {
                            creating = false
                            Task { await load() }
                        }
                    } else {
                        Button(tr(S.newKey)) { creating = true }
                    }
                } footer: {
                    Text(tr("Keys and tokens your agents, connectors and models use."))
                }
                if let move = page.move, move.error != nil || !move.failed.isEmpty {
                    Section {
                        Text(move.error.map { tr("Moving your keys into the vaults did not run yet: {why}. Taskdesk tries again at its next start.", ["why": $0]) } ?? tr("{n} keys could not move into the vaults yet ({names}). Taskdesk tries again at its next start; until then they work from where they were.", ["n": move.failed.count, "names": move.failed.map(\.name).joined(separator: ", ")]))
                            .foregroundStyle(.orange)
                    }
                }
                if page.secrets.isEmpty {
                    Section { Text(tr("No keys yet. Agents store keys here with “taskdesk secret set”, and connectors ask for theirs.")).foregroundStyle(.secondary) }
                } else {
                    Section {
                        TextField(tr("Filter {n} keys", ["n": page.secrets.count]), text: $q).textInputAutocapitalization(.never).autocorrectionDisabled()
                            .accessibilityLabel(tr("Filter keys"))
                    }
                    let rows = SecretWords.sorted(page.secrets).filter { SecretWords.matches($0, q) }
                    if rows.isEmpty { Section { Text(tr("Nothing matches “{q}”.", ["q": q.trimmingCharacters(in: .whitespaces)])).foregroundStyle(.secondary) } }
                    ForEach(["needs", "used", "agents"], id: \.self) { part in // i18n-ignore: ids
                        let these = rows.filter { $0.part == part }
                        let title = part == "needs" ? S.needsYou : part == "used" ? S.inUse : S.agents // i18n-ignore: ids
                        if !these.isEmpty {
                            Section(tr(title)) {
                                ForEach(these) { r in
                                    NavigationLink {
                                        SecretDetailView(row: r, devices: page.devices) { Task { await load() } }
                                    } label: {
                                        let c = SecretWords.check(r)
                                        VStack(alignment: .leading, spacing: 2) {
                                            HStack {
                                                Text(r.title != r.name ? r.title : r.name).lineLimit(1)
                                                Spacer()
                                                Text(SecretWords.level(r.level)).font(.caption).foregroundStyle(.secondary)
                                            }
                                            Text(r.name).font(.caption.monospaced()).foregroundStyle(.secondary).lineLimit(1)
                                            Text(SecretWords.usedText(r) + " · " + c.text).font(.caption).foregroundStyle(c.bad ? Color.red : .secondary).lineLimit(2)
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            } else if error == nil {
                Section { SkeletonRows(count: 3, leading: .icon, trailing: .value) }
            }
            if let error { Section { Text(error).foregroundStyle(.red) } }
        }
        .navigationTitle(tr(SettingsTree.entry("secrets").key))
        .navigationBarTitleDisplayMode(.inline)
        .task { await load() }
        .refreshable { await load() }
    }

    private func load() async {
        guard let api = store.api else { return }
        do {
            page = try await api.secrets()
            error = nil
        } catch {
            self.error = error.localizedDescription
        }
    }
}

/// A new key: its environment variable name, the value and the level (web NewSecret).
private struct NewSecretForm: View {
    let devices: Bool
    let onCancel: () -> Void
    let onDone: () -> Void
    @EnvironmentObject var store: Store
    @State private var name = ""
    @State private var value = ""
    @State private var level = "free" // i18n-ignore: id
    @State private var err: String?
    @State private var busy = false

    var body: some View {
        TextField(tr("Environment variable name"), text: Binding(get: { name }, set: { name = String($0.uppercased().map { $0.isASCII && ($0.isLetter || $0.isNumber) ? $0 : "_" }) }))
            .font(.body.monospaced()).textInputAutocapitalization(.characters).autocorrectionDisabled()
        SecureField(tr("Value"), text: $value)
        Picker(tr("Level"), selection: $level) {
            ForEach(SecretWords.levels, id: \.id) { l in Text(tr(l.label)).tag(l.id) }
        }
        Text(tr(SecretWords.levels.first { $0.id == level }?.tip ?? "")).font(.caption).foregroundStyle(.secondary)
        if !devices { Text(tr("“Asks you” and “Never for agents” open on your phone or computer: set one up on Passwords first.")).font(.caption).foregroundStyle(.secondary) }
        if let err { Text(err).foregroundStyle(.red).font(.caption) }
        HStack {
            Button(tr("Cancel"), action: onCancel).buttonStyle(.borderless)
            Spacer()
            Button(tr("Save")) { Task { await save() } }.buttonStyle(.borderless).disabled(busy)
        }
    }

    private func save() async {
        guard let api = store.api else { return }
        let n = name.trimmingCharacters(in: .whitespaces)
        guard n.range(of: "^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$", options: .regularExpression) != nil else { err = tr("A name of letters, digits and _ (like LINEAR_API_KEY)."); return }
        guard !value.isEmpty else { err = tr("The value is missing."); return }
        if level != "free" && !devices { err = tr("“Asks you” and “Never for agents” open on your phone or computer: set one up on Passwords first."); return }
        busy = true
        defer { busy = false }
        do {
            let vault = try await api.secretSet(n, value, level: level)
            store.show(tr("{name} stored in {vault}.", ["name": n, "vault": vault]), undo: nil, reopen: nil)
            onDone()
        } catch {
            err = error.localizedDescription
        }
    }
}

/// One key: its value (Show, Hide, Copy), level, what uses it, check, last use, the name for scripts, Replace and Delete
/// (web SecretDetail).
private struct SecretDetailView: View {
    let row: SecretRowItem
    let devices: Bool
    let reload: () -> Void
    @EnvironmentObject var store: Store
    @Environment(\.dismiss) private var dismiss
    @State private var r: SecretRowItem?
    @State private var value = ""
    @State private var busy: String?
    @State private var err: String?
    @State private var confirmDelete = false
    /// The value while it is shown (Show, after Face ID); gone with Hide, when the page goes or the app goes to the background.
    @State private var shown: String?
    @Environment(\.scenePhase) private var phase

    var body: some View {
        let r = self.r ?? row
        Form {
            if r.missing != true {
                Section {
                    if r.level == "free" { // i18n-ignore: id
                        LabeledContent(tr("Value")) {
                            Text(shown ?? String(repeating: "•", count: 12)).font(.callout.monospaced()).lineLimit(3).multilineTextAlignment(.trailing).privacySensitive()
                        }
                        Button(shown != nil ? tr("Hide") : tr("Show")) { Task { await reveal() } }.disabled(busy != nil)
                        if let shown {
                            Button(tr("Copy")) { copy(shown, r.name) }
                        }
                    } else {
                        LabeledContent(tr("Value")) { Text(tr("Opens only on your phone or computer")).foregroundStyle(.secondary).multilineTextAlignment(.trailing) }
                    }
                }
            }
            Section {
                LabeledContent(tr("Environment variable name")) { Text(r.name).font(.callout.monospaced()).textSelection(.enabled) }
                Button(tr("Copy command")) {
                    UIPasteboard.general.string = "\"$(taskdesk secret get \(r.name)\(r.svc.map { " --service \($0)" } ?? ""))\""
                    store.show(tr("{what} copied.", ["what": tr("The command")]), undo: nil, reopen: nil)
                }
            } header: {
                Text(r.vaultName.map { tr("Key · vault {vault}", ["vault": $0]) } ?? tr("A connector waits for this key"))
            } footer: {
                Text(tr("Copies the command that reads it in a script"))
            }
            if r.missing != true {
                Section {
                    Picker(tr("Level"), selection: Binding(get: { r.level ?? "free" }, set: { l in Task { await setLevel(l) } })) { // i18n-ignore: id
                        ForEach(SecretWords.levels, id: \.id) { l in
                            Text(tr(l.label)).tag(l.id).disabled(!canMove(r.level, l.id))
                        }
                    }
                    .disabled(busy == "level")
                } footer: {
                    if let l = r.level, l != "free" {
                        Text(tr("Back to “Fills at once”, or to another level, on your phone or computer (Passwords there). Replacing the value here keeps its level."))
                    } else if !devices {
                        Text(tr("“Asks you” and “Never for agents” open on your phone or computer: set one up on Passwords first."))
                    } else {
                        Text(tr(SecretWords.levels.first { $0.id == (r.level ?? "free") }?.tip ?? ""))
                    }
                }
            }
            if r.conflict != nil {
                Section { Text(tr("When Taskdesk moved your keys into the vaults, an older copy of this key had another value than the one kept here. Taskdesk uses the one here. Replace the value to keep the right one.")).foregroundStyle(.orange) }
            }
            if r.serverCannot == true {
                Section { Text(tr("Taskdesk itself uses this key (a model, voice or a messenger) and opens only keys that fill at once.")).foregroundStyle(.orange) }
            }
            Section {
                LabeledContent(tr("Used by")) { Text(SecretWords.usedText(r)).multilineTextAlignment(.trailing) }
                let c = SecretWords.check(r)
                LabeledContent(tr("Check")) { Text(c.text).foregroundStyle(c.bad ? Color.red : c.ok ? Palette.live : .secondary).multilineTextAlignment(.trailing) }
                if r.checkable && r.missing != true {
                    Button(busy == "check" ? tr("Checking…") : tr("Check")) { Task { await check() } }.disabled(busy != nil).shimmer(busy == "check")
                }
                if r.missing != true {
                    LabeledContent(tr("Last use")) {
                        if let u = r.lastUse {
                            Text(SecretWords.ago(u.at) + (u.taskTitle.map { " · “\($0)”" } ?? "") + " · " + u.by).multilineTextAlignment(.trailing)
                        } else {
                            Text(tr("Not used yet")).foregroundStyle(.secondary)
                        }
                    }
                }
            }
            Section {
                SecureField(r.missing == true ? tr("Value") : tr("New value"), text: $value)
                Button(r.missing == true ? tr("Add value") : tr("Replace")) { Task { await save() } }.disabled(value.isEmpty || busy != nil)
            } footer: {
                if r.missing == true { Text(tr("Connectors that need it connect once it is stored")) } else { Text(tr("A new value from the service")) }
            }
            if r.missing != true {
                Section {
                    Button(tr("Delete"), role: .destructive) { confirmDelete = true }.disabled(busy != nil)
                }
            }
            if let err { Section { Text(err).foregroundStyle(.red) } }
        }
        .navigationTitle(r.title != r.name ? r.title : r.name)
        .navigationBarTitleDisplayMode(.inline)
        .confirmationDialog(tr("Delete"), isPresented: $confirmDelete) {
            Button(tr("Delete"), role: .destructive) { Task { await remove() } }
        }
        .onDisappear { shown = nil }
        .onChange(of: phase) { _, p in if p == .background { shown = nil } }
    }

    /// Show (after Face ID, Touch ID or the passcode, right before the call) or Hide.
    private func reveal() async {
        if shown != nil { shown = nil; return }
        let cur = r ?? row
        let ctx = LAContext()
        do {
            try await ctx.evaluatePolicy(.deviceOwnerAuthentication, localizedReason: tr("Show the value of {name}", ["name": cur.name]))
        } catch {
            // The person's own No stays silent; anything else (no passcode, biometry locked) says why.
            let code = (error as? LAError)?.code
            if code != .userCancel && code != .systemCancel && code != .appCancel { err = error.localizedDescription }
            return
        }
        await run("reveal") { api in shown = try await api.secretReveal(cur.name, service: cur.svc) }
    }

    /// This phone only, gone after 60 s (like a password's Copy), with a tap the person feels.
    private func copy(_ text: String, _ name: String) {
        UIPasteboard.general.setItems([[UIPasteboard.typeAutomatic: text]], options: [.expirationDate: Date().addingTimeInterval(60), .localOnly: true])
        Haptics.success()
        store.show(tr("{what} copied.", ["what": name]), undo: nil, reopen: nil)
    }

    /// A key at "Fills at once" may go up when a phone or computer is set up; back down only there (web `from`).
    private func canMove(_ cur: String?, _ to: String) -> Bool {
        if cur == to { return true }
        return (cur ?? "free") == "free" && (to == "free" || devices) // i18n-ignore: ids
    }

    private func refresh() async {
        reload()
        guard let api = store.api, let page = try? await api.secrets() else { return }
        r = page.secrets.first { $0.id == row.id }
    }

    private func run(_ what: String, _ fn: (API) async throws -> Void) async {
        guard let api = store.api else { return }
        busy = what
        err = nil
        defer { busy = nil }
        do { try await fn(api) } catch { err = error.localizedDescription }
    }

    private func setLevel(_ l: String) async {
        let cur = r ?? row
        guard l != (cur.level ?? "free"), canMove(cur.level, l) else { return }
        await run("level") { api in
            let vault = try await api.secretLevel(cur.name, l, service: cur.svc)
            store.show(tr("{name} is in {vault} now.", ["name": cur.name, "vault": vault]), undo: nil, reopen: nil)
            await refresh()
        }
    }

    private func check() async {
        let cur = r ?? row
        await run("check") { api in
            let c = try await api.secretCheck(cur.name, service: cur.svc)
            store.show(c.ok == true ? tr("{name} works.", ["name": cur.name]) : c.ok == false ? tr("{name} failed: {why}", ["name": cur.name, "why": c.detail ?? ""]) : tr("No check is known for {name}.", ["name": cur.name]), undo: nil, reopen: nil)
            await refresh()
        }
    }

    private func save() async {
        let cur = r ?? row
        let v = value
        await run("save") { api in
            _ = try await api.secretSet(cur.name, v, service: cur.svc)
            value = ""
            store.show(cur.missing == true ? tr("{name} stored.", ["name": cur.name]) : tr("{name} replaced.", ["name": cur.name]), undo: nil, reopen: nil)
            await refresh()
        }
    }

    private func remove() async {
        let cur = r ?? row
        await run("delete") { api in
            try await api.secretDelete(cur.name, service: cur.svc)
            store.show(tr("{name} deleted (in the archive of its vault).", ["name": cur.name]), undo: nil, reopen: nil)
            reload()
            dismiss()
        }
    }
}
