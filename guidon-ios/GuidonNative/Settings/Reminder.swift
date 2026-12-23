import Foundation
import UserNotifications

/// One daily study reminder, scheduled on the phone itself. No server is involved.
enum Reminder {
    private static let id = "daily-study"

    /// False when notifications are turned off for GUIDON in iPhone Settings.
    static func schedule(hour: Int, minute: Int) async throws -> Bool {
        let center = UNUserNotificationCenter.current()
        guard try await center.requestAuthorization(options: [.alert, .sound]) else { return false }
        let content = UNMutableNotificationContent()
        content.title = "Time to study"
        content.body = "A few cards now keeps them fresh for your board."
        content.sound = .default
        let trigger = UNCalendarNotificationTrigger(dateMatching: DateComponents(hour: hour, minute: minute), repeats: true)
        try await center.add(UNNotificationRequest(identifier: id, content: content, trigger: trigger))
        return true
    }

    static func cancel() { UNUserNotificationCenter.current().removePendingNotificationRequests(withIdentifiers: [id]) }
}
