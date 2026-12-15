import AudioToolbox
import Foundation
import Security
import UserNotifications

/// "Sound when a task needs you" on this phone (Settings › Notifications, like the web's switch and Sound picker,
/// web/sound.ts): a task's push plays one of Taskdesk's own sounds (the web's built-ins as WAV files in the app,
/// ios/Taskdesk/Sounds, made by scripts/phone-sounds.ts), the system's sound, or none. The server always sends
/// `sound: default`; the notification service extension (TaskdeskNotify) sets the sound from this choice on every
/// task's push, sealed through the relay or direct (server push.ts `taskAps` sets `mutable-content`), so neither the
/// server nor the relay knows it. In the foreground the same notification shows with its sound (Push.swift
/// `willPresent`). This device only. Saved in the Keychain group the app shares with the extension (it has no App Group).
enum PushSound {
    /// The web's built-ins, in its order (web/soundtones.ts; web/soundwav.test.ts checks this list).
    static let builtins = ["chime", "pop", "ding", "marimba", "arpeggio", "knock"]
    /// The phone's own notification sound: a choice the web does not have.
    static let system = "system"
    /// The default, as on the web: on, the chime.
    static let fallback = "chime"

    /// What a task's push plays.
    enum Play: Equatable {
        case silent
        case system
        case file(String)
    }

    /// The name of a choice in the app's language (the web's built-in names, web/soundtones.ts).
    static func name(_ id: String) -> String {
        switch id {
        case system: return tr("System sound")
        case "chime": return tr("Chime")
        case "pop": return tr("Pop")
        case "ding": return tr("Ding")
        case "marimba": return tr("Marimba")
        case "arpeggio": return tr("Arpeggio")
        default: return tr("Knock")
        }
    }

    /// The bundled file of a built-in (Android's res/raw has the same names).
    static func file(_ id: String) -> String { "needs_\(id).wav" }

    /// A saved pick that is no longer a choice (an older build's, or none yet): the chime.
    static func valid(_ id: String?) -> String {
        guard let id, id == system || builtins.contains(id) else { return fallback }
        return id
    }

    /// What plays for the switch and the pick.
    static func play(on: Bool, pick: String?) -> Play {
        guard on else { return .silent }
        let id = valid(pick)
        return id == system ? .system : .file(file(id))
    }

    /// A push about a task (it names one and opens no other page): the pushes the web would chime for. Logins,
    /// approvals, to-dos and the clipboard keep the system's sound.
    static func isTaskPush(_ info: [AnyHashable: Any]) -> Bool {
        info["taskId"] is String && info["open"] == nil
    }

    /// The notification service extension: the phone's choice on a task's push that has a sound.
    static func apply(to content: UNMutableNotificationContent) {
        guard content.sound != nil, isTaskPush(content.userInfo) else { return }
        let saved = load()
        switch play(on: saved.on, pick: saved.pick) {
        case .silent: content.sound = nil
        case .system: content.sound = .default
        case .file(let f): content.sound = UNNotificationSound(named: UNNotificationSoundName(f))
        }
    }

    // MARK: saved choice

    private static let service = "dev.taskdesk.push"
    private static let account = "needs-you-sound"
    private struct Saved: Codable { var on: Bool; var pick: String }

    private static func query() -> [String: Any] {
        var q: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service, kSecAttrAccount as String: account]
        if let g = PushSeal.group { q[kSecAttrAccessGroup as String] = g }
        return q
    }

    /// This phone's switch and pick; nothing saved yet: on, the chime.
    static func load() -> (on: Bool, pick: String) {
        var q = query()
        q[kSecReturnData as String] = true
        var out: CFTypeRef?
        guard SecItemCopyMatching(q as CFDictionary, &out) == errSecSuccess, let data = out as? Data,
              let s = try? JSONDecoder().decode(Saved.self, from: data) else { return (true, fallback) }
        return (s.on, valid(s.pick))
    }

    /// Readable after the first unlock: a push can come while the phone is locked.
    static func save(on: Bool, pick: String) {
        guard let data = try? JSONEncoder().encode(Saved(on: on, pick: valid(pick))) else { return }
        let attrs: [String: Any] = [kSecValueData as String: data, kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly]
        if SecItemUpdate(query() as CFDictionary, attrs as CFDictionary) == errSecItemNotFound {
            SecItemAdd(query().merging(attrs) { $1 } as CFDictionary, nil)
        }
    }

    // MARK: preview (the app, not the extension)

    @MainActor private static var ids: [String: SystemSoundID] = [:]

    /// Plays a choice once, as picking a sound does on the web. A system sound: no audio session of the app's own (it
    /// would cut into dictation or other audio), and the ring/silent switch applies like to a notification.
    @MainActor static func preview(_ id: String) {
        let id = valid(id)
        if id == system { return AudioServicesPlaySystemSound(1007) } // the system's notification tone
        if let sid = ids[id] { return AudioServicesPlaySystemSound(sid) }
        guard let url = Bundle.main.url(forResource: "needs_\(id)", withExtension: "wav") else { return }
        var sid: SystemSoundID = 0
        guard AudioServicesCreateSystemSoundID(url as CFURL, &sid) == kAudioServicesNoError else { return }
        ids[id] = sid
        AudioServicesPlaySystemSound(sid)
    }
}
