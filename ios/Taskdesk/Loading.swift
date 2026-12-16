import SwiftUI

// The one loading look of the iPhone app (docs/ui.md, "Loading and motion"; the web's Skeleton, Shimmer and
// <Button busy> in web/css/motion.css, Android's Loading.kt). Whenever something still loads, a light moves over grey
// shapes or over the waiting text: never a blank area, never a turning ProgressView, never a plain "Loading…".
//
//   Skeleton            a grey block with the shimmer, the shape of what comes (a line, a chip, a picture)
//   SkeletonRows        rows matching the real list/settings layout (leading icon/dot/check + title > meta + trailing control)
//   ShimmerMark         a small shimmering square: a row's or a button's own wait (instead of a small spinner)
//   ShimmerText         a text that waits ("Connecting…", "Checking the code…"): its letters shimmer
//   .shimmer(on)        the light itself, over any view (a row in the shape of what comes, a step that runs)
//   .skeletonPlaceholder(on)  turns any real SwiftUI view into a redacted shimmering placeholder (stays in sync on layout edits)
//   .busy(on)           a button that waits for the answer of its own click: its label shimmers, no second tap
//
// Determinate progress (a download at 40 %) stays a PartProgress bar. design-lint's `spinner` rule fails on a new
// indeterminate ProgressView. Self-contained (system colours only), so the extensions can use it too.

/// The grey of a placeholder: the token surface-strong in light and dark, written as the ink at 10 %.
private let skeletonFill = Color.primary.opacity(0.1)

private struct Shimmer: ViewModifier {
    var on: Bool
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var x: CGFloat = -1

    func body(content: Content) -> some View {
        if on && !reduceMotion {
            content
                .overlay {
                    GeometryReader { g in
                        LinearGradient(colors: [.clear, Color(uiColor: .systemBackground).opacity(0.75), .clear], startPoint: .leading, endPoint: .trailing)
                            .frame(width: max(g.size.width * 0.5, 40))
                            .offset(x: x * g.size.width)
                    }
                    .mask(content)
                    .allowsHitTesting(false)
                }
                .onAppear {
                    x = -1
                    withAnimation(.linear(duration: 1.3).repeatForever(autoreverses: false)) { x = 1.5 }
                }
        } else if on {
            // Reduced motion: no light that moves, a softer tone says it waits.
            content.opacity(0.6)
        } else {
            content
        }
    }
}

extension View {
    /// The loading light over this view (the shapes or the text of what still loads).
    func shimmer(_ on: Bool = true) -> some View { modifier(Shimmer(on: on)) }

    /// Render a real SwiftUI view as a non-interactive redacted shimmering placeholder so layout edits carry over.
    @ViewBuilder func skeletonPlaceholder(_ active: Bool = true) -> some View {
        if active {
            self.redacted(reason: .placeholder).shimmer().allowsHitTesting(false).accessibilityHidden(true)
        } else {
            self
        }
    }

    /// A button (or any control) that waits for the answer of its own tap: the label shimmers, a second tap does nothing.
    func busy(_ on: Bool) -> some View {
        shimmer(on)
            .disabled(on)
            .accessibilityValue(on ? Text(Loading.waitLabel) : Text(""))
    }
}

enum Loading {
    static var waitLabel: String { tr("Loading…") }
}

/// Leading visual slot in `SkeletonRows`, matching the row's real left accessory.
enum SkeletonLeading {
    case none, dot, circle, icon, check
}

/// Trailing visual slot in `SkeletonRows`, matching the row's real right control.
enum SkeletonTrailing {
    case none, value, toggle, badge, chevron, time
}

/// A grey block with the shimmer: the shape of what comes. `width: nil` fills the row.
struct Skeleton: View {
    var width: CGFloat? = nil
    var height: CGFloat = 13
    var radius: CGFloat = 5

    var body: some View {
        RoundedRectangle(cornerRadius: radius, style: .continuous)
            .fill(skeletonFill)
            .frame(width: width, height: height)
            .frame(maxWidth: width == nil ? .infinity : nil, alignment: .leading)
            .shimmer()
            .accessibilityHidden(true)
    }
}

/// Rows of lines for a list or a section that still loads: title always wider than its meta line, with optional
/// leading and trailing slots matching the real rows that load next. Inside a List each row is its own cell.
struct SkeletonRows: View {
    var count = 3
    var label: String? = nil
    var meta = true
    var leading: SkeletonLeading = .none
    var trailing: SkeletonTrailing = .none
    private static let titles: [CGFloat] = [0.68, 0.52, 0.78, 0.58, 0.72, 0.48]
    private static let metas: [CGFloat] = [0.42, 0.34, 0.50, 0.36, 0.44, 0.32]

    var body: some View {
        ForEach(0..<count, id: \.self) { i in
            HStack(spacing: 12) {
                leadingView
                VStack(alignment: .leading, spacing: 7) {
                    GeometryReader { g in
                        Skeleton(width: g.size.width * Self.titles[i % Self.titles.count], height: 14)
                    }
                    .frame(height: 14)
                    if meta {
                        GeometryReader { g in
                            Skeleton(width: g.size.width * Self.metas[i % Self.metas.count], height: 11)
                        }
                        .frame(height: 11)
                    }
                }
                trailingView
            }
            .padding(.vertical, 4)
            .accessibilityElement()
            .accessibilityLabel(Text(label ?? Loading.waitLabel))
            .accessibilityHidden(i > 0)
        }
    }

    @ViewBuilder private var leadingView: some View {
        switch leading {
        case .none: EmptyView()
        case .dot: Skeleton(width: 8, height: 8, radius: 4)
        case .check: Skeleton(width: 20, height: 20, radius: 10)
        case .icon: Skeleton(width: 24, height: 24, radius: 6)
        case .circle: Skeleton(width: 28, height: 28, radius: 14)
        }
    }

    @ViewBuilder private var trailingView: some View {
        switch trailing {
        case .none: EmptyView()
        case .value: Skeleton(width: 58, height: 12, radius: 4)
        case .toggle: Skeleton(width: 48, height: 28, radius: 14)
        case .badge: Skeleton(width: 56, height: 20, radius: 10)
        case .chevron: Skeleton(width: 10, height: 14, radius: 3)
        case .time: Skeleton(width: 34, height: 11, radius: 4)
        }
    }
}

/// Vertical bar chart skeleton matching the Per-day chart in UsageReport.
struct SkeletonBarChart: View {
    var height: CGFloat = 116
    private static let bars: [CGFloat] = [0.30, 0.56, 0.42, 0.80, 0.64, 0.28, 0.90, 0.48, 0.72, 0.36, 0.58, 0.44]

    var body: some View {
        HStack(alignment: .bottom, spacing: 6) {
            ForEach(Array(Self.bars.enumerated()), id: \.offset) { _, ratio in
                VStack(spacing: 6) {
                    RoundedRectangle(cornerRadius: 4, style: .continuous)
                        .fill(skeletonFill)
                        .frame(height: max(10, (height - 20) * ratio))
                    RoundedRectangle(cornerRadius: 3, style: .continuous)
                        .fill(skeletonFill)
                        .frame(width: 12, height: 8)
                }
                .frame(maxWidth: .infinity)
            }
        }
        .frame(height: height, alignment: .bottom)
        .shimmer()
        .accessibilityHidden(true)
    }
}

/// A small shimmering square: a row's or a button's own wait (where a small spinner stood before).
struct ShimmerMark: View {
    var size: CGFloat = 14

    var body: some View {
        RoundedRectangle(cornerRadius: size / 4, style: .continuous)
            .fill(Color.primary.opacity(0.18))
            .frame(width: size, height: size)
            .shimmer()
            .accessibilityLabel(Text(Loading.waitLabel))
    }
}

/// A text that waits ("Connecting…", "Checking the code…"): its letters shimmer.
struct ShimmerText: View {
    let text: String
    var font: Font = .subheadline

    init(_ text: String, font: Font = .subheadline) {
        self.text = text
        self.font = font
    }

    var body: some View {
        Text(text).font(font).foregroundStyle(.secondary).shimmer()
    }
}
