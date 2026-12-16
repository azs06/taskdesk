import SwiftUI

/// The network blocks at the end of Settings › Environments (DevicesView), in the spec's blocks (SettingsTree.Places,
/// web/settings.cases.json): Taskdesk network (a one-time code to add a phone, a QR code its app scans, or a computer,
/// text to paste into the desktop app; server/mesh.ts, docs/mesh.md; only the person makes a code, agents get 403; the
/// code shows right below), Connection (the Taskdesk this phone is paired with: its address, how the app reaches it, and
/// Your servers: switch, add, remove; Servers.swift; Disconnect) and Shared links (local ports of the server shared only
/// on its network). In the demo only Leave the demo. Sections only: DevicesView's List holds them. Android's
/// `networkBlocks` (ui/ServerPage.kt) is the same.
struct NetworkSections: View {
    @EnvironmentObject var store: Store
    @Environment(\.dismiss) private var dismiss
    @Environment(\.openURL) private var openURL
    /// Goes up when the page is pulled to refresh: the blocks load again.
    var reload = 0
    /// The Taskdesk network as loaded here (a new device after a code): My devices above shows it too.
    var onMesh: (MeshPage) -> Void = { _ in }
    @Binding var requestedJoin: String?
    @State private var advanced = false
    /// The Taskdesk network (GET /api/mesh): on or off, and the devices (a new one ends the code below).
    @State private var mesh: MeshPage?
    @State private var join: (kind: String, code: String, expires: Date?)?
    /// How many devices the network had when the code was made: one more, and the code did its job.
    @State private var devicesAtJoin = 0
    @State private var error: String?
    @State private var busy = false
    @State private var copied = false
    /// Shared links (GET /api/mesh/shares): local ports of the server shared on its network; nil: not loaded.
    @State private var shares: [MeshShareItem]?
    private let timer = Timer.publish(every: 4, on: .main, in: .common).autoconnect()
    private typealias N = SettingsTree.Places

    // The page's modifiers sit on one section (the Taskdesk network's, there whenever the blocks are): on a Group they
    // would run once per section.
    var body: some View {
        if store.pairing?.isDemo == true {
            Section {
                Text(tr("The demo: sample chats, nothing runs."))
                Button(tr("Leave the demo"), role: .destructive) { store.unpair(); dismiss() }
            } header: { Text(tr("Demo")) } footer: {
                Text(tr("To use your own Taskdesk, leave the demo and connect to it: open Settings › Environments › Taskdesk network › Add a phone in Taskdesk on your computer and scan the code."))
            }
        } else {
            Section {
                if let error { Text(error).foregroundStyle(.red).font(.subheadline) }
                if let join { joinSection(join) }
                DisclosureGroup(tr("Advanced"), isExpanded: $advanced) {
                    sharesRows
                }
            }
            .task(id: store.pairing?.id) {
                mesh = nil; shares = nil; join = nil; error = nil
                await load()
            }
            .onChange(of: reload) { _, _ in Task { await load() } }
            .onChange(of: requestedJoin) { _, kind in
                guard let kind else { return }
                requestedJoin = nil
                Task { await add(kind) }
            }
            .onReceive(timer) { _ in if join != nil { Task { await loadMesh() } } }
            .onChange(of: mesh?.devices.count ?? 0) { _, n in if join != nil, n > devicesAtJoin { join = nil; copied = false } }
        }
    }

    @ViewBuilder private var sharesRows: some View {
        Text(tr(N.sharedLinks)).font(.subheadline.weight(.semibold))
        if let shares {
            if shares.isEmpty { Text(tr("No shared links open.")).foregroundStyle(.secondary) }
            ForEach(shares) { s in
                VStack(alignment: .leading, spacing: 6) {
                    Text(s.label)
                    Text(s.people.isEmpty ? tr("Port {port} · Only you", ["port": s.port]) : tr("Port {port} · {people}", ["port": s.port, "people": s.people.joined(separator: ", ")]))
                        .font(.caption).foregroundStyle(.secondary)
                    // Each its own capsule (CapsuleButton): three plain words side by side read as one line of text.
                    HStack(spacing: 8) {
                        CapsuleButton(tr("Open")) { if let url = URL(string: s.link) { openURL(url) } }
                        CapsuleButton(tr("Copy link")) { UIPasteboard.general.string = s.link }
                        CapsuleButton(tr("Stop"), danger: true) { Task { await stopShare(s) } }
                    }
                    .buttonStyle(.borderless)
                }
            }
        } else if error == nil {
            SkeletonRows(count: 2)
        }
    }

    private func joinSection(_ j: (kind: String, code: String, expires: Date?)) -> some View {
        Section {
            if j.kind == "phone" {
                if let img = qr(j.code) {
                    Image(uiImage: img).interpolation(.none).resizable().scaledToFit().frame(maxWidth: 240).frame(maxWidth: .infinity)
                }
            } else {
                Text(j.code).font(.caption.monospaced()).textSelection(.enabled).lineLimit(4)
                Button(copied ? tr("Copied") : tr("Copy the code"), systemImage: copied ? "checkmark" : "doc.on.doc") {
                    UIPasteboard.general.setItems([[UIPasteboard.typeAutomatic: j.code]], options: [.expirationDate: j.expires ?? Date().addingTimeInterval(1800), .localOnly: false])
                    copied = true
                }
                ShareLink(item: j.code) { Label(tr("Send it to the computer"), systemImage: "square.and.arrow.up") }
            }
            Button(tr("Done"), role: .cancel) { join = nil; copied = false }
        } header: {
            Text(j.kind == "phone" ? tr("Scan it with the other phone's Taskdesk app") : tr("Paste it into the desktop app on the computer"))
        } footer: {
            Text(joinFooter(j))
        }
    }

    /// Under the invite link: how long it holds, keep it private, and where it goes on a computer.
    private func joinFooter(_ j: (kind: String, code: String, expires: Date?)) -> String {
        var parts: [String] = []
        if let e = j.expires {
            let time: String = e.formatted(Date.FormatStyle(date: .omitted, time: .shortened).locale(L10n.shared.locale))
            parts.append(tr("Valid once, until {time}.", ["time": time]))
        } else {
            parts.append(tr("Valid once."))
        }
        parts.append(tr("Keep it private: whoever uses it acts as you."))
        if j.kind != "phone" { parts.append(tr("On the computer: the desktop app's start page, or its menu File › Server › Add Server…")) }
        return parts.joined(separator: " ")
    }

    private func qr(_ text: String) -> UIImage? { QRImage.make(text) }

    private func load() async {
        guard store.pairing?.isDemo != true else { return }
        async let a: Void = loadMesh()
        async let b: Void = loadShares()
        _ = await (a, b)
    }

    private func loadMesh() async {
        guard let api = store.api else { return }
        do {
            let m = try await api.mesh()
            mesh = m; error = nil
            onMesh(m)
        } catch { self.error = error.localizedDescription }
    }

    private func loadShares() async {
        guard let api = store.api else { return }
        if let r = try? await api.meshShares() { shares = r } else if shares == nil { shares = [] }
    }

    private func stopShare(_ s: MeshShareItem) async {
        guard let api = store.api else { return }
        do {
            try await api.stopMeshShare(s.id)
            shares?.removeAll { $0.id == s.id }
            error = nil
        } catch { self.error = error.localizedDescription }
        await loadShares()
    }

    private func add(_ kind: String) async {
        guard let api = store.api else { return }
        busy = true
        defer { busy = false }
        do {
            let r = try await api.meshJoin(kind)
            let f = ISO8601DateFormatter(); f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
            join = (kind, r.code, f.date(from: r.expires) ?? ISO8601DateFormatter().date(from: r.expires))
            copied = false
            devicesAtJoin = mesh?.devices.count ?? 0
            error = nil
        } catch { self.error = error.localizedDescription }
    }

}
