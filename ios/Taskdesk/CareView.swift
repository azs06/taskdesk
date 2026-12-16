import SwiftUI

/// Settings › Maintenance (docs/care.md), the web's Care section on the phone: how Taskdesk keeps itself up to date and
/// healthy. Its groups are the spec's (SettingsTree.Care, web/settings.cases.json): the updates and Update settings
/// (ServerUpdatesSections, ServerView.swift), Automatic repairs (the nightly care run), Bug reports, the failures of the
/// last 7 days (on their own page, `CareFailuresList`; a tap opens the task), then Advanced (repairs at once, reports of
/// problems in Taskdesk itself, the offer after an error). Android's CarePage (ui/CarePage.kt) is the same page;
/// the words come from CareRules (web/care.ts). In the demo: only the bug reports.
struct CareView: View {
    @EnvironmentObject var store: Store
    @Environment(\.dismiss) private var dismiss
    @State private var care: CareStatus?
    @State private var failed: String?
    @State private var busy = false
    @State private var note: (ok: Bool, text: String)?
    @State private var offerError: String?
    private typealias C = SettingsTree.Care

    var body: some View {
        Form {
            if let note {
                Section { ResultLabel(text: note.text, ok: note.ok) }
            }
            if store.pairing?.isDemo == true {
                BugReportsSection()
            } else {
                ServerUpdatesSections(care: care)
                if let care { healthy(care) } else {
                    Section { if let failed { Text(failed).foregroundStyle(.secondary) } else { SkeletonRows(count: 3, trailing: .toggle) } }
                }
                BugReportsSection()
                if let care {
                    failures(care)
                    advanced(care)
                }
            }
        }
        .navigationTitle(tr(SettingsTree.entry("care").key))
        .navigationBarTitleDisplayMode(.inline)
        .task { await load() }
        .refreshable { await load() }
    }

    @ViewBuilder private func healthy(_ c: CareStatus) -> some View {
        Section {
            Toggle(tr(C.nightly), isOn: Binding(get: { c.nightly.on }, set: { on in
                change(["nightly": on], on ? tr("Nightly care is on.") : tr("Nightly care is off."))
            }))
            .tint(Palette.live)
            .disabled(busy || store.offline || !c.nightly.available)
            nightly(c.nightly)
        } header: { Text(tr(C.healthy)) } footer: {
            Text(tr("Nightly check-up runs at 03:30: updates, the day's failures, upstream reports and the retro."))
        }
    }

    @ViewBuilder private func advanced(_ c: CareStatus) -> some View {
        Section {
            Toggle(tr(C.repair), isOn: Binding(get: { c.settings.repair }, set: { on in
                change(["repair": on], on ? tr("Failures get repaired at once.") : tr("No repairs at once; the nightly care run still looks at them."))
            }))
            .tint(Palette.live)
            .disabled(busy || store.offline)
            Picker(tr(C.reportProblems), selection: Binding(get: { c.settings.reports }, set: { r in
                change(["reports": r], r == "off" ? tr("No reports leave by themselves.") : r == "issue" ? tr("Problems in Taskdesk go upstream as issues.") : tr("Problems in Taskdesk go upstream as issues with a fix."))
            })) {
                ForEach(CareRules.reports, id: \.id) { r in Text(r.label).tag(r.id) }
            }
            .disabled(busy || store.offline)
            BugOfferRows(error: $offerError)
        } header: { Text(tr(C.advanced)) } footer: {
            Text(offerError ?? footer(c))
        }
    }

    /// The Advanced footer: repairs, where problems go, and the picked report setting's tip.
    private func footer(_ c: CareStatus) -> String {
        let intro: String = tr("A scheduled run that fails gets repaired in its chat right away (once a day per schedule); it asks you only when only you can fix it.")
        let tip: String = CareRules.reports.first { $0.id == c.settings.reports }?.tip ?? ""
        return [intro, upstream(c), tip].joined(separator: " ")
    }

    /// Where problems in Taskdesk itself go, one sentence.
    private func upstream(_ c: CareStatus) -> String {
        let v: [String: Any] = ["repo": c.repo, "github": c.github ?? ""]
        switch (c.github != nil, c.sending) {
        case (true, true): return tr("Problems whose cause is in Taskdesk itself go to {repo} on GitHub as {github}, else privately to the Taskdesk team, masked.", v)
        case (true, false): return tr("Problems whose cause is in Taskdesk itself go to {repo} on GitHub as {github}, masked.", v)
        case (false, true): return tr("Problems whose cause is in Taskdesk itself go to {repo} on GitHub, else privately to the Taskdesk team, masked.", v)
        case (false, false): return tr("Problems whose cause is in Taskdesk itself go to {repo} on GitHub, masked.", v)
        }
    }

    @ViewBuilder private func nightly(_ n: CareStatus.Nightly) -> some View {
        let line = CareRules.nightlyLine(n)
        let row = VStack(alignment: .leading, spacing: 2) {
            Text(tr(C.lastNightly))
            Text(line).font(.footnote).foregroundStyle(.secondary)
        }
        if let id = n.taskId {
            Button { open(id) } label: {
                HStack {
                    row
                    Spacer()
                    Image(systemName: "chevron.right").font(.caption.weight(.semibold)).foregroundStyle(.tertiary)
                }
            }
            .foregroundStyle(Palette.ink)
        } else {
            row
        }
    }

    /// The failures of the last 7 days sit on their own page behind one row, like the reported bugs.
    @ViewBuilder private func failures(_ c: CareStatus) -> some View {
        Section {
            NavigationLink {
                CareFailuresList(care: c, open: open)
            } label: {
                LabeledContent(tr(C.showFailures)) {
                    Text(c.summary.total > 0 ? tr("{open} open, {fixed} fixed", ["open": c.summary.open, "fixed": c.summary.fixed]) : tr("None"))
                }
            }
        } header: { Text(tr(C.failures)) }
    }

    private func open(_ id: String) {
        dismiss()
        Push.shared.openTask = id
    }

    private func load() async {
        guard let api = store.api, store.pairing?.isDemo != true else { return }
        do {
            care = try await api.care()
            failed = nil
        } catch {
            if care == nil { failed = error.localizedDescription }
        }
    }

    private func change(_ body: [String: Any], _ done: String) {
        guard let api = store.api else { return }
        Task {
            busy = true
            defer { busy = false }
            do {
                care = try await api.setCare(body)
                note = (true, done)
            } catch {
                note = (false, error.localizedDescription)
            }
        }
    }
}

/// Settings › Maintenance › Show all failures: the failures of the last 7 days (a tap opens the task).
struct CareFailuresList: View {
    let care: CareStatus
    let open: (String) -> Void

    var body: some View {
        Form {
            Section {
                if care.failures.isEmpty { Text(tr("None")).foregroundStyle(.secondary) }
                ForEach(care.failures) { f in
                    let st = CareRules.failureState(f)
                    Button { open(f.task) } label: {
                        HStack(alignment: .top) {
                            VStack(alignment: .leading, spacing: 2) {
                                Text("\(CareRules.kindLabel(f.kind)) · \(f.title)\(f.count > 1 ? " · \(f.count)×" : "")").lineLimit(2)
                                Text(f.note.map { tr("Found: {note}", ["note": $0]) } ?? f.text).font(.footnote).foregroundStyle(.secondary).lineLimit(3)
                                Text(Date(timeIntervalSince1970: f.last / 1000), format: .dateTime.day().month().hour().minute()).font(.caption).foregroundStyle(.tertiary)
                            }
                            Spacer()
                            Text(st.text).font(.caption.weight(.semibold)).foregroundStyle(tone(st.tone))
                        }
                    }
                    .foregroundStyle(Palette.ink)
                    .contextMenu {
                        Button { open(f.task) } label: { Label(tr("Open the chat"), systemImage: "arrow.up.right") }
                        if let s = f.report?.url, let u = URL(string: s) {
                            Link(destination: u) { Label(tr("Open the report"), systemImage: "ladybug") }
                        }
                    }
                }
            } header: {
                if care.summary.total > 0 { Text(tr("{open} open, {fixed} fixed", ["open": care.summary.open, "fixed": care.summary.fixed])) }
            } footer: {
                Text(tr("Failed scheduled runs, gates that failed or were too slow, schedules Taskdesk paused, stuck Bots and errors. Tap one to open its chat."))
            }
        }
        .navigationTitle(tr(SettingsTree.Care.failures))
        .navigationBarTitleDisplayMode(.inline)
    }

    private func tone(_ t: String) -> Color {
        switch t {
        case "ok": return .green
        case "now": return Palette.live
        case "warn": return .orange
        default: return .secondary
        }
    }
}
