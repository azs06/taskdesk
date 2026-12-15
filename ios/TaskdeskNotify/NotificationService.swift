import UserNotifications

/// Opens a sealed notification from the Taskdesk push relay (PushSeal.swift): Apple delivers "Taskdesk / A task needs
/// you", this puts in the real question, its buttons and the task to open. Not sealed, or it cannot be opened: shown as
/// it came. Every server the phone is on sends its own notifications (`sid`, docs/multi-server-push.md): the badge
/// shown is the sum of each server's last count (PushBadges), a task's thread is `<sid8>:<taskId>`.
final class NotificationService: UNNotificationServiceExtension {
    private var handler: ((UNNotificationContent) -> Void)?
    private var content: UNMutableNotificationContent?

    override func didReceive(_ request: UNNotificationRequest, withContentHandler contentHandler: @escaping (UNNotificationContent) -> Void) {
        guard let content = request.content.mutableCopy() as? UNMutableNotificationContent else { return contentHandler(request.content) }
        handler = contentHandler
        self.content = content
        if let e = content.userInfo["e"] as? String, let payload = PushSeal.openSaved(e) {
            PushSeal.apply(payload, to: content)
        }
        // `sid`, the thread and (with several servers) the server's count `badge`: top-level on a direct push, inside the
        // sealed blob on one through the relay; `apply` put the blob's fields into userInfo.
        // A server that is no longer saved (removed while it could not be told): the notification is dropped (iOS shows
        // no content without a title and a body).
        if !PushBadges.known(content.userInfo["sid"] as? String) {
            contentHandler(UNNotificationContent())
            handler = nil
            return
        }
        if let sid = content.userInfo["sid"] as? String, !sid.isEmpty {
            if let b = (content.userInfo["badge"] as? Int) ?? content.badge?.intValue { content.badge = NSNumber(value: PushBadges.set(sid, b)) }
            if let task = content.userInfo["taskId"] as? String { content.threadIdentifier = PushBadges.thread(sid: sid, taskId: task) }
        }
        // The phone's own "Sound when a task needs you" (PushSound.swift): Taskdesk's sound, the system's or none.
        PushSound.apply(to: content)
        contentHandler(content)
        handler = nil
    }

    override func serviceExtensionTimeWillExpire() {
        if let handler, let content { handler(content) }
    }
}
