import CoreImage.CIFilterBuiltins
import SwiftUI

/// Settings › Environments, with the same devices in the map and the list, plus Load.
struct DevicesView: View {
    @EnvironmentObject var store: Store
    @State private var mesh: MeshPage?
    @State private var places: [PlaceItem]?
    @State private var removing: MeshDevice?
    @State private var error: String?
    @State private var busy = false
    @State private var addingPlace = false
    @State private var placeName = ""
    @State private var placeSSH = ""
    @State private var removingPlace: PlaceItem?
    @State private var selected: String?
    @State private var fullMap = false
    @State private var addingServer = false
    @State private var joinKind: String?
    @State private var removingServer: String?
    /// Where new tasks run: the paired computer (GET /api/mac) and the person's placement switches (useMac, macTasks).
    @State private var mac: MacPage?
    @State private var personal: PersonalSettings?
    /// Pull to refresh: the network blocks load again too.
    @State private var reloadNetwork = 0
    private typealias P = SettingsTree.Places
    private var admin: Bool { !store.multiplayer || store.me?.admin == true }

    var body: some View {
        // An error shows at the top, while the rows that cause one sit further down: scroll up to it, or the tap looks
        // like it did nothing.
        ScrollViewReader { proxy in
            List {
                // Transition banner while the pairing is over Tailscale; remove with the Tailscale code (TAS-298).
                if store.pairing?.isDemo != true, let text = ServerInfo.tailscaleNotice(tailscale: store.pairing?.overTailscale == true) {
                    Section { TailscaleNote(text: text) }
                        .listRowInsets(EdgeInsets())
                        .listRowBackground(Color.clear)
                }
                if let error { Section { Text(error).foregroundStyle(.red).font(.subheadline) }.id("top-error") }
                addMenu
                if places != nil, mesh != nil {
                    Section {
                        EnvMapView(devices: devices, selected: $selected, onExpand: { fullMap = true })
                            .listRowInsets(EdgeInsets())
                        if let device = selectedDevice { deviceDetail(device) }
                    }
                    ForEach(EnvMap.groups, id: \.self) { kind in
                        let group = devices.filter { $0.kind == kind }
                        if !group.isEmpty {
                            Section(tr(groupName(kind))) {
                                ForEach(group) { device in deviceRow(device) }
                            }
                        }
                    }
                } else if error == nil {
                    Section { SkeletonRows(count: 3, leading: .dot, trailing: .badge) }
                }
                if let m = mac, m.paired != nil { placementSection(m) }
                // Load: is this server big enough for its agents (the web's row under Where new tasks run, web/Load.tsx).
                if store.pairing?.isDemo != true {
                    Section {
                        NavigationLink { LoadView().environmentObject(store) } label: {
                            VStack(alignment: .leading, spacing: 2) {
                                Text(tr("Load"))
                                Text(Host.isServer ? tr("Is this server big enough for its agents?") : tr("Is this computer big enough for its agents?"))
                                    .font(.caption).foregroundStyle(.secondary)
                            }
                        }
                    }
                }
                NetworkSections(reload: reloadNetwork, onMesh: { mesh = $0 }, requestedJoin: $joinKind)
            }
            .onChange(of: error) { _, e in if e != nil { withAnimation { proxy.scrollTo("top-error", anchor: .top) } } }
        }
        .navigationTitle(tr("Environments"))
        .navigationBarTitleDisplayMode(.inline)
        .task(id: store.pairing?.id) { selected = nil; await load() }
        .refreshable { reloadNetwork += 1; await load() }
        .confirmationDialog(removing.map { tr("Remove {name}?", ["name": $0.name]) } ?? "", isPresented: Binding(get: { removing != nil }, set: { if !$0 { removing = nil } }), titleVisibility: .visible, presenting: removing) { d in
            Button(tr("Remove"), role: .destructive) { Task { await remove(d) } }
        } message: { _ in
            Text(tr("It can no longer reach this server until you add it again."))
        }
        .confirmationDialog(removingPlace.map { tr("Remove {name}?", ["name": $0.name]) } ?? "", isPresented: Binding(get: { removingPlace != nil }, set: { if !$0 { removingPlace = nil } }), titleVisibility: .visible, presenting: removingPlace) { p in
            Button(tr("Remove"), role: .destructive) { Task { await removePlace(p) } }
        } message: { _ in
            Text(tr("New chats no longer run there. Add it again any time."))
        }
        .sheet(isPresented: $addingPlace) { addPlaceSheet }
        .sheet(isPresented: $addingServer) {
            NavigationStack { PairView(onClose: { addingServer = false }) }.environmentObject(store)
        }
        .fullScreenCover(isPresented: $fullMap) {
            NavigationStack {
                VStack(spacing: 0) {
                    EnvMapView(devices: devices, selected: $selected, full: true)
                    if let device = selectedDevice { deviceDetail(device).padding() }
                }
                .navigationTitle(tr("Environments"))
                .navigationBarTitleDisplayMode(.inline)
                .toolbar { ToolbarItem(placement: .cancellationAction) { Button(tr("Close")) { fullMap = false } } }
            }
        }
        .confirmationDialog(tr("Remove this server?"), isPresented: Binding(get: { removingServer != nil }, set: { if !$0 { removingServer = nil } }), titleVisibility: .visible, presenting: removingServer) { id in
            Button(tr("Remove"), role: .destructive) { store.removeServer(id); removingServer = nil }
        }
    }

    private var devices: [EnvDevice] {
        let saved = store.servers
        let servers = zip(saved, Servers.labels(saved)).map { server, label in
            EnvServer(id: server.id, name: label, host: server.host, current: server.id == store.pairing?.id)
        }
        return EnvMap.envDevices(EnvInput(places: places ?? [], devices: mesh?.devices ?? [], servers: servers,
                                          hub: store.pairing?.isDemo == true || Host.isServer ? "server" : "computer", hubName: tr("This server"),
                                          client: .init(kind: "phone", name: tr("This phone"))))
    }

    private var selectedDevice: EnvDevice? { devices.first { $0.id == selected } }

    private var addMenu: some View {
        Menu {
            if mesh?.on == true {
                Button(tr("Add phone"), systemImage: "iphone") { joinKind = "phone" }
                Button(tr("Add computer"), systemImage: "laptopcomputer") { joinKind = "desktop" }
            }
            Button(tr("Add server"), systemImage: "server.rack") { addingServer = true }
            if admin {
                Button(tr("Add SSH environment"), systemImage: "terminal") {
                    placeName = ""; placeSSH = ""; addingPlace = true
                }
            }
        } label: {
            Label(tr("Add"), systemImage: "plus").font(.subheadline.weight(.semibold))
                .padding(.horizontal, 12).padding(.vertical, 7)
                .foregroundStyle(Palette.onInk).background(Palette.ink, in: RoundedRectangle(cornerRadius: 8))
        }
    }

    private func groupName(_ kind: EnvDevice.Kind) -> String {
        switch kind {
        case .server: "Servers"
        case .computer: "Computers"
        case .phone: "Phones"
        case .ssh: "SSH environments"
        }
    }

    private func deviceRow(_ device: EnvDevice) -> some View {
        HStack {
            Button { selected = selected == device.id ? nil : device.id } label: {
                EnvDeviceLabel(device: device).frame(maxWidth: .infinity, alignment: .leading)
            }.buttonStyle(.borderless)
            let actions = deviceActions(device)
            if !actions.isEmpty {
                Menu { actionButtons(device, actions) } label: {
                    Image(systemName: "ellipsis").frame(width: 32, height: 32)
                }.accessibilityLabel(tr("Actions"))
            }
        }
    }

    private func deviceDetail(_ device: EnvDevice) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            EnvDeviceLabel(device: device)
            HStack { actionButtons(device, deviceActions(device)) }.buttonStyle(.borderless)
        }.frame(maxWidth: .infinity, alignment: .leading)
    }

    private func canForget(_ id: String) -> Bool { id != store.pairing?.id }
    private func deviceActions(_ device: EnvDevice) -> [EnvMap.Action] {
        EnvMap.actionsFor(device, admin: admin, canForget: canForget)
    }

    @ViewBuilder private func actionButtons(_ device: EnvDevice, _ actions: [EnvMap.Action]) -> some View {
        ForEach(actions, id: \.self) { action in
            switch action {
            case .use:
                Button(tr("Use for new chats")) {
                    if let place = places?.first(where: { $0.id == device.place }) { Task { await makeDefault(place) } }
                }.disabled(device.isDefault)
            case .switchTo:
                Button(tr("Switch to")) {
                    if let id = device.server { fullMap = false; store.switchServer(id) }
                }
            case .remove:
                Button(tr("Remove"), role: .destructive) {
                    switch EnvMap.removeTarget(device, admin: admin, canForget: canForget) {
                    case .device: removing = mesh?.devices.first { $0.id == device.device }
                    case .place: removingPlace = places?.first { $0.id == device.place }
                    case .server: removingServer = device.server
                    case nil: break
                    }
                    fullMap = false
                }
            }
        }
    }

    /// USE_MAC of web/Mac.tsx: the choice, its label and what it does.
    private static let useMacChoices: [(id: String, label: String, hint: String)] = [
        ("off", "Off", "New chats always start on this server"), // i18n-ignore: translated where shown
        ("busy", "When the server is busy", "A new chat or a message to an idle chat goes to your computer while the server is busy (CPU over 80 % for 5 min, under 20 % of its memory free) and your computer has room (its CPU and memory under 80 %, fewer chats there than your limit)"), // i18n-ignore: translated where shown
        ("prefer", "Prefer my computer", "New chats and messages to idle chats go to your computer whenever it has room"), // i18n-ignore: translated where shown
    ]

    /// Where new tasks run (web/Mac.tsx `ComputerPlacement`): not for a Windows PC (as the web), and only from a server
    /// that sends the switch.
    @ViewBuilder private func placementSection(_ m: MacPage) -> some View {
        let canUse = (m.macs ?? []).isEmpty || (m.macs ?? []).contains { ($0.platform ?? "mac") != "windows" }
        let mode = personal?.useMac ?? "off"
        if canUse, personal?.useMac != nil {
            Section {
                Picker(tr(P.useComputer), selection: Binding(get: { mode }, set: { v in Task { await setPersonal("useMac", v) } })) {
                    ForEach(Self.useMacChoices, id: \.id) { c in Text(tr(c.label)).tag(c.id) }
                }
                if mode != "off" {
                    let limit = personal?.macTasks
                    Toggle(tr("No limit"), isOn: Binding(get: { limit == nil }, set: { on in Task { await setPersonal("macTasks", on ? NSNull() as Any : 3 as Any) } }))
                        .tint(Palette.live)
                    if let n = limit {
                        Stepper(value: Binding(get: { n }, set: { v in Task { await setPersonal("macTasks", v) } }), in: 1 ... 999) {
                            LabeledContent(tr(P.tasksAtOnce), value: "\(n)") // i18n-ignore
                        }
                    } else {
                        LabeledContent(tr(P.tasksAtOnce), value: tr("No limit"))
                    }
                }
            } header: { Text(tr(P.whereNewTasks)) } footer: {
                if let c = Self.useMacChoices.first(where: { $0.id == mode }) {
                    Text(tr(c.hint) + ". " + tr("Bots, scheduled chats, browser work and folders with work that is not pushed stay on this server.")) // i18n-ignore
                }
            }
        }
    }

    private func setPersonal(_ key: String, _ value: Any) async {
        guard let api = store.api else { return }
        do {
            personal = try await api.setPersonal(key, value)
            error = nil
        } catch { self.error = error.localizedDescription }
    }

    private var addPlaceSheet: some View {
        NavigationStack {
            Form {
                Section {
                    TextField(tr("Name"), text: $placeName, prompt: Text(tr("Build server"))).textInputAutocapitalization(.never).autocorrectionDisabled()
                    TextField(tr("SSH host"), text: $placeSSH, prompt: Text(tr("my-server or user@host"))).textInputAutocapitalization(.never).autocorrectionDisabled().keyboardType(.URL)
                } footer: {
                    Text(tr("A machine the server reaches with SSH (key login, an alias from its ~/.ssh/config or user@host), with an AI CLI installed and signed in. Taskdesk checks it right away."))
                }
                if let error { Section { Text(error).foregroundStyle(.red).font(.subheadline) } }
            }
            .navigationTitle(tr("Add a place"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button(tr("Cancel")) { addingPlace = false } }
                ToolbarItem(placement: .confirmationAction) {
                    Button(tr("Add and check")) { Task { await addPlace() } }
                        .disabled(placeName.trimmingCharacters(in: .whitespaces).isEmpty || placeSSH.trimmingCharacters(in: .whitespaces).isEmpty)
                        .busy(busy)
                }
            }
        }
        .presentationDetents([.medium])
    }

    private func load() async {
        async let a: Void = loadMesh()
        async let b: Void = loadPlaces()
        async let c: Void = loadPlacement()
        _ = await (a, b, c)
    }

    /// Where new tasks run: only from a server with a paired computer (a single computer runs its own tasks).
    private func loadPlacement() async {
        guard Host.isServer, let api = store.api else { return }
        mac = try? await api.mac()
        if mac?.paired != nil { personal = try? await api.personalSettings() }
    }

    private func loadMesh() async {
        guard let api = store.api else { return }
        do { mesh = try await api.mesh(); error = nil } catch { self.error = error.localizedDescription }
    }

    private func loadPlaces() async {
        guard let api = store.api else { return }
        if let p = try? await api.places() { places = p }
    }


    private func addPlace() async {
        guard let api = store.api else { return }
        busy = true
        defer { busy = false }
        do {
            let p = try await api.addPlace(name: placeName.trimmingCharacters(in: .whitespaces), ssh: placeSSH.trimmingCharacters(in: .whitespaces))
            addingPlace = false
            await loadPlaces()
            error = p.status?.ok == false ? "\(p.name): \(p.status?.error ?? tr("not reachable"))" : nil
        } catch { self.error = error.localizedDescription }
    }

    private func removePlace(_ p: PlaceItem) async {
        guard let api = store.api else { return }
        do {
            try await api.removePlace(p.id)
            places?.removeAll { $0.id == p.id }
            error = nil
        } catch { self.error = error.localizedDescription }
        removingPlace = nil
        await loadPlaces()
    }

    private func makeDefault(_ p: PlaceItem) async {
        guard let api = store.api else { return }
        do {
            try await api.defaultPlace(p.id)
            error = nil
        } catch { self.error = error.localizedDescription }
        await loadPlaces()
    }

    private func remove(_ d: MeshDevice) async {
        guard let api = store.api else { return }
        do {
            try await api.meshRemove(d.id)
            mesh?.devices.removeAll { $0.id == d.id }
            await loadMesh()
        } catch { self.error = error.localizedDescription }
        removing = nil
    }
}

/// A QR code of a text (a join code), sharp at any size (draw it with `.interpolation(.none)`). Also the setup
/// checklist's computer code (OnboardingChecklist.swift).
enum QRImage {
    static func make(_ text: String) -> UIImage? {
        let f = CIFilter.qrCodeGenerator()
        f.message = Data(text.utf8)
        f.correctionLevel = "M"
        guard let out = f.outputImage?.transformed(by: CGAffineTransform(scaleX: 8, y: 8)), let cg = CIContext().createCGImage(out, from: out.extent) else { return nil }
        return UIImage(cgImage: cg)
    }
}
