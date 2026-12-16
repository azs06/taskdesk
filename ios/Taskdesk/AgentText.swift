import Combine
import SwiftUI

/// The agent's text as the push stream brings it (server/mobilestream.ts `event: delta` and `delta-end`), put together
/// piece by piece. Offsets are UTF-16 units, as the server counts them. Pure rules, tested in `AgentTextTests`.
struct DeltaMerge: Equatable {
    private(set) var text = ""
    /// The text's length in UTF-16 units: where the next piece goes.
    private(set) var units = 0
    /// The text is done (`delta-end`): it stays on screen until the chat's load shows the message.
    private(set) var ended = false

    /// A piece at `at`: 0 starts a new text (also after a reconnect, which sends the whole text again); at the end of
    /// the text so far it is added. Any other place (a piece was missed) changes nothing: false.
    @discardableResult
    mutating func apply(at: Int, piece: String) -> Bool {
        if at == 0 {
            text = piece
            units = piece.utf16.count
            ended = false
            return true
        }
        guard at == units, !ended else { return false }
        text += piece
        units += piece.utf16.count
        return true
    }

    mutating func end() {
        if !text.isEmpty { ended = true }
    }

    /// The finished paragraphs (shown as Markdown: each one is parsed once, `Markdown.blocks` caches by text) and the
    /// part still being written (plain text, no parse on every update). Never splits inside a code block.
    static func split(_ text: String) -> (done: String, tail: String) {
        var inFence = false
        var cut: String.Index?
        var lastBlank = false
        var i = text.startIndex
        while i < text.endIndex {
            let end = text[i...].firstIndex(of: "\n") ?? text.endIndex
            let line = text[i..<end]
            let blank = line.allSatisfy { $0 == " " || $0 == "\t" || $0 == "\r" }
            if line.drop(while: { $0 == " " }).hasPrefix("```") { inFence.toggle() }
            // A blank line after text, outside a code block, and more text after it: the paragraph before it is done.
            if blank, !lastBlank, !inFence, i > text.startIndex { cut = i }
            lastBlank = blank
            if end == text.endIndex { break }
            i = text.index(after: end)
        }
        guard let cut else { return ("", text) }
        let done = String(text[..<cut]).trimmingCharacters(in: .whitespacesAndNewlines)
        let tail = String(text[cut...]).trimmingCharacters(in: .whitespacesAndNewlines)
        return (done, tail)
    }

    /// The chat already shows this text as a message (its newest message of the agent starts with it).
    static func shown(_ text: String, in events: [ChatEvent]) -> Bool {
        let said = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !said.isEmpty, let last = events.last(where: { $0.kind == "assistant" })?.text else { return false }
        return last.trimmingCharacters(in: .whitespacesAndNewlines).hasPrefix(said)
    }
}

/// One task's text on its way (the open chat's StreamingBubble observes only this, so an update redraws the bubble,
/// not the chat). Updates show at most `frame` apart (~30 a second). The text goes when the chat's load shows the
/// message (`settle`), or `endedWait` after its end when no load does.
@MainActor
final class AgentText: ObservableObject {
    private static var boxes: [String: AgentText] = [:]
    static func of(_ taskId: String) -> AgentText {
        if let b = boxes[taskId] { return b }
        let b = AgentText()
        boxes[taskId] = b
        return b
    }

    /// What the bubble shows.
    @Published private(set) var shown = ""
    private var merge = DeltaMerge()
    private var endedAt: Date?
    private var flushing = false
    private var flushedAt = Date.distantPast
    private var gen = 0
    /// The open chat checks whether its events show the text already (an end that came after the load with the message).
    var onEnd: (() -> Void)?

    nonisolated static let frame: TimeInterval = 1.0 / 30
    nonisolated static let endedWait: TimeInterval = 8

    static func apply(_ taskId: String, at: Int, piece: String) {
        let b = of(taskId)
        // A new text: the wait of an earlier end no longer counts.
        if at == 0 { b.endedAt = nil; b.gen += 1 }
        if b.merge.apply(at: at, piece: piece) { b.flushSoon() }
    }

    static func end(_ taskId: String) {
        guard let b = boxes[taskId], !b.merge.text.isEmpty else { return }
        #if DEBUG
        if b.pinned { return }
        #endif
        b.merge.end()
        b.endedAt = Date()
        b.flushSoon()
        b.onEnd?()
        let g = b.gen
        Task { @MainActor [weak b] in
            try? await Task.sleep(for: .seconds(AgentText.endedWait))
            guard let b, b.gen == g, b.merge.ended else { return }
            b.clear()
        }
    }

    /// The stream (re)connected: what it brought before may be old. A text still on its way comes again from 0.
    static func staleAll() {
        for id in boxes.keys { end(id) }
    }

    /// Another pairing (another server or person): no text of the old one stays.
    static func resetAll() {
        for b in boxes.values { b.clear() }
    }

    /// After a load of the chat: the text goes once the chat shows its message (in the same update, so it takes the
    /// bubble's place without a flash), or once a load that started after the end came in.
    func settle(_ events: [ChatEvent], loadStarted: Date = .distantPast) {
        guard merge.ended, let endedAt else { return }
        if DeltaMerge.shown(merge.text, in: events) || loadStarted > endedAt { clear() }
    }

    private func clear() {
        gen += 1
        merge = DeltaMerge()
        endedAt = nil
        if !shown.isEmpty { shown = "" }
    }

    private func flushSoon() {
        guard !flushing else { return }
        flushing = true
        let wait = max(0, flushedAt.timeIntervalSinceNow + AgentText.frame)
        Task { @MainActor [weak self] in
            if wait > 0 { try? await Task.sleep(for: .seconds(wait)) }
            guard let self else { return }
            self.flushing = false
            self.flushedAt = Date()
            if self.shown != self.merge.text { self.shown = self.merge.text }
        }
    }

    #if DEBUG
    /// `-demoStreaming "<text>"`: that text on its way in the opened chat, for the screenshots (scripts/ios-shots.sh);
    /// it stays (no end, also when the stream connects).
    private var pinned = false
    static func demo(_ taskId: String, _ text: String) {
        let b = of(taskId)
        b.pinned = true
        b.merge.apply(at: 0, piece: text)
        b.shown = text
    }
    #endif
}

/// The agent's text while it writes, where its message will be: the same look as the message (EventView's
/// "assistant"), the finished paragraphs as Markdown, the one being written as plain text. Only this view observes
/// the text. `grew`: its height changed (the chat follows when the person is at its newest part).
struct StreamingBubble: View {
    @ObservedObject var live: AgentText
    var grew: () -> Void = {}

    var body: some View {
        if !live.shown.isEmpty {
            let parts = DeltaMerge.split(live.shown)
            VStack(alignment: .leading, spacing: 10) {
                if !parts.done.isEmpty { Markdown(text: parts.done) }
                if !parts.tail.isEmpty { Text(parts.tail).lineSpacing(3) }
            }
            .font(.body)
            .frame(maxWidth: .infinity, alignment: .leading)
            .onGeometryChange(for: CGFloat.self, of: { $0.size.height }) { _ in grew() }
        }
    }
}
