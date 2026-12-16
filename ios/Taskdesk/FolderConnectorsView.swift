import SwiftUI

/// Connectors per folder (GET/POST /api/connectors; server/mcp.ts `ruleFor`): the rules, the longest matching folder
/// wins, and the connectors of every other folder (nil: all). `local`: one process per session.
struct FolderRule: Codable, Equatable {
    var folder: String
    var servers: [String]
}
struct FolderServer: Codable, Equatable {
    var name: String
    var local: Bool?
}
struct FolderConnectors: Codable, Equatable {
    var rules: [FolderRule]
    var `default`: [String]?
    var servers: [FolderServer]
}

extension API {
    func folderConnectors() async throws -> FolderConnectors {
        try JSONDecoder().decode(FolderConnectors.self, from: await send("/api/connectors", timeout: 60))
    }
    /// Saves the rules and every other folder's connectors (the person only; the route refuses agents).
    func saveFolderConnectors(_ rules: [FolderRule], default def: [String]?) async throws -> FolderConnectors {
        let body: [String: Any] = ["rules": rules.map { ["folder": $0.folder, "servers": $0.servers] }, "default": def.map { $0 as Any } ?? NSNull()]
        return try JSONDecoder().decode(FolderConnectors.self, from: await send("/api/connectors", method: "POST", body: body, timeout: 60))
    }
}

/// The rules of the page (Android's FolderRules.kt, the web's Connectors.tsx).
enum FolderRules {
    static func toggle(_ list: [String], _ name: String) -> [String] { list.contains(name) ? list.filter { $0 != name } : list + [name] }
    static func localCount(_ names: [String]?, _ servers: [FolderServer]) -> Int {
        servers.filter { $0.local == true && (names == nil || names!.contains($0.name)) }.count
    }
    static func summary(_ names: [String]?, _ servers: [FolderServer]) -> String {
        guard let names else { return tr("all {n} · {local} local", ["n": servers.count, "local": localCount(nil, servers)]) }
        return tr("{n} on · {local} local", ["n": names.count, "local": localCount(names, servers)])
    }
    static func gone(_ names: [String], _ servers: [FolderServer]) -> [String] { names.filter { n in !servers.contains { $0.name == n } } }
    static func cleaned(_ rules: [FolderRule]) -> [FolderRule] {
        rules.map { FolderRule(folder: $0.folder.trimmingCharacters(in: .whitespaces), servers: $0.servers) }.filter { !$0.folder.isEmpty }
    }
}

/// Connectors › Per folder: which connectors the sessions in a folder get. A folder covers every folder in it; Every
/// other folder gets the rest (All: every connector). Each session starts its own copy of a local connector, so a
/// folder with only what it needs saves memory.
struct FolderConnectorsView: View {
    @EnvironmentObject var store: Store
    @State private var data: FolderConnectors?
    @State private var rules: [FolderRule] = []
    @State private var def: [String]?
    @State private var error: String?
    @State private var note: (ok: Bool, text: String)?
    @State private var saving = false

    private var servers: [FolderServer] { data?.servers ?? [] }
    private var changed: Bool { data != nil && (FolderRules.cleaned(rules) != data?.rules || def != data?.default) }

    var body: some View {
        Form {
            if let note {
                Section { ResultLabel(text: note.text, ok: note.ok) }
            }
            if let error { Section { Text(error).foregroundStyle(.red).font(.subheadline) } }
            if data == nil && error == nil { Section { SkeletonRows(count: 3, leading: .icon, trailing: .chevron) } }
            if data != nil {
                ForEach(rules.indices, id: \.self) { i in
                    Section {
                        HStack {
                            TextField(tr("~/Code/project (and every folder in it)"), text: Binding(get: { rules.indices.contains(i) ? rules[i].folder : "" }, set: { if rules.indices.contains(i) { rules[i].folder = $0 } }))
                                .textInputAutocapitalization(.never).autocorrectionDisabled()
                            Button(role: .destructive) { rules.remove(at: i) } label: { Image(systemName: "xmark.circle.fill") }
                                .buttonStyle(.borderless).accessibilityLabel(tr("Remove this folder"))
                        }
                        toggles(rules.indices.contains(i) ? rules[i].servers : []) { n in rules[i].servers = FolderRules.toggle(rules[i].servers, n) }
                    } footer: { Text(FolderRules.summary(rules.indices.contains(i) ? rules[i].servers : [], servers)) }
                }
                Section {
                    Button { rules.append(FolderRule(folder: "", servers: [])) } label: { Label(tr("Add folder"), systemImage: "plus") }
                }
                Section {
                    Toggle(tr("All"), isOn: Binding(get: { def == nil }, set: { def = $0 ? nil : servers.map(\.name) }))
                    if let d = def { toggles(d) { n in def = FolderRules.toggle(d, n) } }
                } header: { Text(tr("Every other folder")) } footer: {
                    Text(FolderRules.summary(def, servers) + "\n" + tr("Give a folder only the connectors it needs; the longest matching folder wins"))
                }
            }
        }
        .navigationTitle(tr("Per folder"))
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .confirmationAction) {
                Button(tr("Save")) { Task { await save() } }.disabled(!changed).busy(saving)
            }
        }
        .task { await load() }
    }

    /// One switch per connector ("local": a process per session), and one turned on that is gone.
    @ViewBuilder private func toggles(_ on: [String], _ flip: @escaping (String) -> Void) -> some View {
        ForEach(servers, id: \.name) { s in
            Toggle(isOn: Binding(get: { on.contains(s.name) }, set: { _ in flip(s.name) })) {
                Text(s.local == true ? "\(s.name) · \(tr("local"))" : s.name)
            }
        }
        ForEach(FolderRules.gone(on, servers), id: \.self) { n in
            Toggle(isOn: Binding(get: { true }, set: { _ in flip(n) })) { Text("\(n) · \(tr("gone"))").foregroundStyle(.secondary) }
        }
    }

    private func load() async {
        guard let api = store.api else { return }
        do {
            let d = try await api.folderConnectors()
            data = d
            rules = d.rules
            def = d.default
            error = nil
        } catch { self.error = error.localizedDescription }
    }

    private func save() async {
        guard let api = store.api else { return }
        saving = true
        defer { saving = false }
        do {
            let d = try await api.saveFolderConnectors(FolderRules.cleaned(rules), default: def)
            data = d
            rules = d.rules
            def = d.default
            note = (true, tr("Connectors saved. Chats use them from their next turn."))
        } catch {
            note = (false, tr("Could not save the connectors: {error}", ["error": error.localizedDescription]))
        }
    }
}
