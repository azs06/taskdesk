import SwiftUI

/// Settings › Team, admins of a shared server only, as the web's (web/People.tsx): who is on this server, adding a
/// person, their invite link, their role and removing them. Add person (top right) opens one row at the top of the
/// list: name, on a Tailscale server their login, Member or Admin, Add. The service cannot create Linux users, so Add
/// leaves a request a root unit carries out in seconds, without a restart (server/addperson.ts); the new person shows at
/// once with the step root is at, then (Taskdesk network) Copy invite link with the time it is still valid, and New link
/// once it ran out. "Invited" stands for the role until they joined. GET/POST /api/people-admin, admins only, never
/// agents. Each other person's row has a ⋯ menu: New invite link (while invited, POST /api/people-admin/:id/invite),
/// Make admin / Make member (POST /api/people-admin/:id) and Remove from server… (DELETE, confirmed inside the list).

struct PeopleAdmin: Decodable, Equatable {
    struct Invite: Decodable, Equatable { var code: String; var expires: Double }
    struct Person: Decodable, Equatable, Identifiable {
        var id: String
        var name: String
        var admin: Bool
        var login: String
        /// Added here and not joined yet (no sign-in, no device).
        var invited: Bool?
        /// Root is still at it: "account", "gateway" or "invite".
        var setup: String?
        /// Their invite link while it is valid (Taskdesk network servers).
        var invite: Invite?
    }
    struct Status: Decodable, Equatable {
        var installed: Bool
        var rid: String?
        var state: String?
        var id: String?
        var name: String?
        var code: String?
        var message: String?
        /// What the last root run did: "add" (also when missing) or "remove".
        var kind: String?
    }
    var people: [Person]
    var mesh: Bool
    var status: Status
    /// The admin who looks: no role change or Remove on their own row.
    var me: String?
}
private struct PersonAdded: Decodable { var rid: String }
private struct PersonRemoved: Decodable { var note: String? }

extension API {
    func peopleAdmin() async throws -> PeopleAdmin { try JSONDecoder().decode(PeopleAdmin.self, from: await send("/api/people-admin", timeout: 20)) }
    /// The request id root carries out.
    func addPerson(name: String, login: String?, admin: Bool) async throws -> String {
        var b: [String: Any] = ["name": name, "admin": admin]
        if let login { b["login"] = login }
        return try JSONDecoder().decode(PersonAdded.self, from: await send("/api/people-admin", method: "POST", body: b, timeout: 30)).rid
    }
    /// A person's role (POST /api/people-admin/:id); never your own, never the last admin (the server refuses both).
    func setPersonAdmin(_ id: String, admin: Bool) async throws {
        _ = try await send("/api/people-admin/\(id)", method: "POST", body: ["admin": admin], timeout: 20)
    }
    /// Remove from server (DELETE /api/people-admin/:id): a note when part of it is left to an admin on the server.
    func removePerson(_ id: String) async throws -> String? {
        try JSONDecoder().decode(PersonRemoved.self, from: await send("/api/people-admin/\(id)", method: "DELETE", timeout: 30)).note
    }
    /// A new invite link for a person who has not joined yet (POST /api/people-admin/:id/invite).
    func newInvite(_ id: String) async throws {
        _ = try await send("/api/people-admin/\(id)/invite", method: "POST", body: [String: Any](), timeout: 30)
    }
}

struct PeopleView: View {
    @EnvironmentObject var store: Store
    @State private var data: PeopleAdmin?
    @State private var error: String?
    @State private var adding = false
    @State private var name = ""
    @State private var login = ""
    @State private var admin = false
    @State private var sending = false
    @State private var confirming: String?
    @State private var acting = false
    @State private var settingUp: Set<String> = []
    @State private var now = Date()
    @FocusState private var nameFocused: Bool
    private let timer = Timer.publish(every: 1, on: .main, in: .common).autoconnect()
    private typealias P = SettingsTree.People
    private static let steps = ["account": "Creating account…", "gateway": "Setting up connectors…", "invite": "Making invite link…"] // i18n-ignore (English keys; tr translates)

    var body: some View {
        Form {
            Section {
                EmptyView()
            } footer: {
                Text(tr("Everyone who can sign in to this server. Each person has their own chats, keys and connectors."))
            }
            if let error { Section { Text(error).foregroundStyle(.red) } }
            if let data, !data.status.installed {
                Section { Text(tr("This server cannot add people from the app yet. An admin runs scripts/install-server.sh once, with TASKDESK_MULTIPLAYER=1.")).foregroundStyle(.orange) }
            }
            if let data, data.status.state == "failed", data.status.kind != "remove" {
                Section {
                    Text(tr("{name} could not be added.", ["name": data.status.name ?? ""])).font(.subheadline.weight(.semibold)).foregroundStyle(.red)
                    if let m = data.status.message { Text(m).font(.caption.monospaced()).foregroundStyle(.secondary) }
                }
            }
            if let data, data.status.state == "failed", data.status.kind == "remove" {
                Section {
                    Text(tr("Removing {name} did not finish.", ["name": data.status.name ?? ""])).font(.subheadline.weight(.semibold)).foregroundStyle(.red)
                    if let m = data.status.message { Text(m).font(.caption.monospaced()).foregroundStyle(.secondary) }
                }
            }
            Section(tr(P.onServer)) {
                if adding, let data { addRow(mesh: data.mesh) }
                if let data {
                    let admins = data.people.filter { $0.admin && $0.setup == nil }.count
                    ForEach(data.people) { p in
                        personRow(p, mesh: data.mesh, isSelf: p.id == data.me, lastAdmin: p.admin && admins <= 1)
                        if confirming == p.id {
                            // Remove asks once more inside the list, no dialog: one sentence, Cancel, a red Remove.
                            VStack(alignment: .leading, spacing: 8) {
                                Text(tr("{name} can no longer sign in; their chats and files stay on the server.", ["name": p.name])).font(.subheadline)
                                HStack {
                                    Spacer()
                                    CapsuleButton(tr("Cancel")) { confirming = nil }.disabled(acting)
                                    CapsuleButton(tr("Remove"), danger: true) { Task { await remove(p) } }.disabled(acting)
                                }
                            }
                            .listRowBackground(Color.red.opacity(0.12))
                        }
                    }
                } else if error == nil {
                    SkeletonRows(count: 3, leading: .circle, trailing: .badge)
                }
            }
        }
        .navigationTitle(tr(SettingsTree.entry("people").key))
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .primaryAction) {
                Button(tr("Add person")) {
                    adding.toggle()
                    nameFocused = adding
                }
                .disabled(data?.status.installed != true)
            }
        }
        .task { await load() }
        .refreshable { await load() }
        .onReceive(timer) { t in
            now = t
            if data?.people.contains(where: { $0.setup != nil }) == true { Task { await load() } }
        }
    }

    /// The add row: name, the login on a Tailscale server, Member or Admin, Add.
    @ViewBuilder private func addRow(mesh: Bool) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            TextField(tr("Name"), text: Binding(get: { name }, set: { name = String($0.prefix(40)) }))
                .autocorrectionDisabled().disabled(sending).focused($nameFocused)
            if !mesh {
                TextField(tr("Tailscale login"), text: $login).keyboardType(.emailAddress).textInputAutocapitalization(.never).autocorrectionDisabled().disabled(sending)
            }
            HStack {
                Picker(tr("Role"), selection: $admin) {
                    Text(tr("Member")).tag(false)
                    Text(tr("Admin")).tag(true)
                }
                .pickerStyle(.menu).labelsHidden().disabled(sending)
                Spacer()
                CapsuleButton(tr("Cancel"), small: false) { closeAdd() }
                Button(tr("Add")) { Task { await add() } }.buttonStyle(InkButtonStyle()).disabled(!canAdd)
            }
        }
    }

    /// One person: name, then the step root is at, the invite (Invited, time left, Copy invite link or New link) or the
    /// role, and for the others a ⋯ menu. Never your own row, never the last admin (the server refuses both too).
    @ViewBuilder private func personRow(_ p: PeopleAdmin.Person, mesh: Bool, isSelf: Bool, lastAdmin: Bool) -> some View {
        let live = p.invite.flatMap { $0.expires / 1000 > now.timeIntervalSince1970 ? $0 : nil }
        HStack(spacing: 8) {
            Text(mesh || p.login.isEmpty ? p.name : "\(p.name) · \(p.login)").lineLimit(1)
            Spacer()
            if let step = p.setup {
                Text(tr(Self.steps[step] ?? "Creating account…")).font(.subheadline).foregroundStyle(.secondary).shimmer() // i18n-ignore
            } else {
                if p.invited == true, mesh, let live {
                    Text(tr("{n} min", ["n": String(max(1, Int(ceil((live.expires / 1000 - now.timeIntervalSince1970) / 60))))])).font(.caption).foregroundStyle(.secondary)
                    Button(tr("Copy invite link")) {
                        UIPasteboard.general.string = live.code
                        store.show(tr("Invite link copied"), undo: nil, reopen: nil)
                    }
                    .buttonStyle(.bordered).controlSize(.small)
                } else if p.invited == true, mesh {
                    Button(tr("New link")) { Task { await newInvite(p) } }.buttonStyle(.bordered).controlSize(.small).disabled(acting)
                }
                Text(p.invited == true ? tr("Invited") : p.admin ? tr("Admin") : tr("Member")).foregroundStyle(p.invited == true ? .orange : .secondary)
                if !isSelf {
                    Menu {
                        if p.invited == true, mesh { Button(tr("New invite link")) { Task { await newInvite(p) } } }
                        Button(p.admin ? tr("Make member") : tr("Make admin")) { Task { await setRole(p, admin: !p.admin) } }.disabled(lastAdmin)
                        Button(tr("Remove from server…"), role: .destructive) { confirming = p.id }.disabled(lastAdmin)
                    } label: {
                        Image(systemName: "ellipsis.circle").accessibilityLabel(tr("More for {label}", ["label": p.name]))
                    }
                    .disabled(acting)
                }
            }
        }
    }

    private func closeAdd() {
        adding = false
        name = ""
        login = ""
        admin = false
    }

    private func setRole(_ p: PeopleAdmin.Person, admin: Bool) async {
        guard let api = store.api else { return }
        error = nil
        acting = true
        defer { acting = false }
        do {
            try await api.setPersonAdmin(p.id, admin: admin)
            store.show(admin ? tr("{name} is an admin now", ["name": p.name]) : tr("{name} is a member now", ["name": p.name]), undo: nil, reopen: nil)
            await load()
        } catch {
            self.error = error.localizedDescription
        }
    }

    private func remove(_ p: PeopleAdmin.Person) async {
        guard let api = store.api else { return }
        error = nil
        acting = true
        defer { acting = false }
        do {
            let note = try await api.removePerson(p.id)
            confirming = nil
            if let note { self.error = note }
            store.show(tr("{name} removed", ["name": p.name]), undo: nil, reopen: nil)
            await load()
        } catch {
            self.error = error.localizedDescription
        }
    }

    private func newInvite(_ p: PeopleAdmin.Person) async {
        guard let api = store.api else { return }
        error = nil
        acting = true
        defer { acting = false }
        do {
            try await api.newInvite(p.id)
            store.show(tr("Invite link for {name} ready", ["name": p.name]), undo: nil, reopen: nil)
            await load()
        } catch {
            self.error = error.localizedDescription
        }
    }

    private var canAdd: Bool {
        guard let data else { return false }
        return data.status.installed && !name.trimmingCharacters(in: .whitespaces).isEmpty && (data.mesh || !login.trimmingCharacters(in: .whitespaces).isEmpty) && !sending
    }

    private func load() async {
        guard let api = store.api else { return }
        do {
            let r = try await api.peopleAdmin()
            // Someone root just finished: say so once.
            for id in settingUp {
                if let p = r.people.first(where: { $0.id == id }), p.setup == nil {
                    store.show(p.invite != nil ? tr("Invite link for {name} ready", ["name": p.name]) : tr("{name} added", ["name": p.name]), undo: nil, reopen: nil)
                }
            }
            settingUp = Set(r.people.filter { $0.setup != nil }.map(\.id))
            data = r
            error = nil
            now = Date()
        } catch {
            self.error = error.localizedDescription
        }
    }

    private func add() async {
        guard let api = store.api, let data else { return }
        error = nil
        sending = true
        defer { sending = false }
        do {
            _ = try await api.addPerson(name: name.trimmingCharacters(in: .whitespaces), login: data.mesh ? nil : login.trimmingCharacters(in: .whitespaces), admin: admin)
            closeAdd()
            await load()
        } catch {
            self.error = error.localizedDescription
        }
    }
}
