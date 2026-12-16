import SwiftUI

/// The agent's step list above the reply box, like the web's (web/Steps.tsx): one line "Step 2 of 4 · Writing the
/// README · 1 done" while a step is open; a tap shows every step (kept on this device). Only from two steps on.
/// `compact` (the keyboard is up): only that one line, so the reply box stays above the keyboard; a tap then puts the
/// keyboard away (`expand`) and shows the steps.
struct StepStrip: View {
    let plan: [PlanItem]
    var compact = false
    var expand: (() -> Void)? = nil
    @AppStorage("stepsOpen") private var stored = false

    var body: some View {
        let h = Plan.head(plan)
        let open = stored && !compact
        if h.index >= 0 {
            let current = plan[h.index]
            VStack(alignment: .leading, spacing: 0) {
                Button {
                    withAnimation(.snappy) {
                        if compact { expand?(); stored = true } else { stored.toggle() }
                    }
                } label: {
                    HStack(spacing: 8) {
                        StepMark(status: current.status)
                        Text(tr("Step {n} of {of}", ["n": h.index + 1, "of": h.of])).font(.caption.weight(.semibold)).foregroundStyle(Palette.inkMuted).fixedSize()
                        Text(current.text).font(.footnote).foregroundStyle(Palette.ink).lineLimit(1)
                            .frame(maxWidth: .infinity, alignment: .leading)
                        Text(tr("{n} done", ["n": h.done])).font(.caption).foregroundStyle(Palette.inkFaint).fixedSize()
                        Image(systemName: "chevron.up").font(.caption2.weight(.semibold)).foregroundStyle(Palette.inkFaint)
                            .rotationEffect(.degrees(open ? 180 : 0))
                    }
                    .padding(.horizontal, 12).frame(minHeight: 36)
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel(tr("Step {n} of {of}", ["n": h.index + 1, "of": h.of]) + ": \(current.text). " + tr("{n} done", ["n": h.done]))
                .accessibilityHint(open ? tr("Hide the steps") : tr("Show all steps"))
                if open {
                    Rectangle().fill(Palette.line).frame(height: 0.5)
                    StepRows(plan: plan).padding(.horizontal, 12).padding(.vertical, 8)
                        .transition(.opacity)
                }
            }
            .background(Palette.surface, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 12, style: .continuous).strokeBorder(Palette.line, lineWidth: 1))
        }
    }
}

/// Every step with its mark: done (tick), in progress (wave), open (dashed ring).
struct StepRows: View {
    let plan: [PlanItem]
    /// The rows' own height: the box is exactly that tall, up to 220 pt; a longer list scrolls (a ScrollView alone
    /// would always take the whole 220 pt and leave empty space around a short list).
    @State private var height: CGFloat = 0

    var body: some View {
        ScrollView {
            rows.onGeometryChange(for: CGFloat.self, of: { $0.size.height }) { height = $0 }
        }
        .scrollBounceBehavior(.basedOnSize)
        .frame(height: min(max(height, 1), 220))
    }

    private var rows: some View {
        VStack(alignment: .leading, spacing: 7) {
            ForEach(Array(plan.enumerated()), id: \.offset) { _, p in
                HStack(alignment: .firstTextBaseline, spacing: 8) {
                    StepMark(status: p.status).alignmentGuide(.firstTextBaseline) { $0[VerticalAlignment.center] + 4 }
                    Text(p.text).font(.footnote)
                        .foregroundStyle(p.status == .completed ? Palette.inkFaint : Palette.ink)
                        .strikethrough(p.status == .completed, color: Palette.inkFaint)
                        .fixedSize(horizontal: false, vertical: true)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .accessibilityElement(children: .combine)
                .accessibilityValue(p.status == .completed ? tr("Done") : p.status == .in_progress ? tr("In progress") : tr("Open##step"))
            }
        }
    }
}

struct StepMark: View {
    let status: PlanItem.Status
    var body: some View {
        Group {
            switch status {
            case .completed:
                Image(systemName: "checkmark.circle.fill")
                    .font(.system(.footnote).weight(.regular))
                    .foregroundStyle(Palette.inkMuted)
            case .in_progress:
                StatusMark(.working, size: .inline)
            case .pending:
                StatusMark(.backlog, size: .small)
            }
        }
        .frame(width: 21)
        .frame(minHeight: 14)
    }
}
