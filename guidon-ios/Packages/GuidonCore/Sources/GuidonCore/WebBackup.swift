import Foundation

/// Reads the backup file the GUIDON web and Android apps export
/// ("guidon.backup/v1"). Reading only: the native app never writes that format.
public struct WebBackup: Sendable {
    public enum Problem: LocalizedError, Equatable {
        case notABackup, newerFormat

        public var errorDescription: String? {
            switch self {
            case .notABackup: "That file isn't a GUIDON backup."
            case .newerFormat: "That backup was made by a newer GUIDON than this app can read."
            }
        }
    }

    public struct Summary: Equatable, Sendable {
        public var cards = 0
        public var attempts = 0
        /// Rows that were damaged or in a shape this app does not know.
        public var skipped = 0

        public init(cards: Int = 0, attempts: Int = 0, skipped: Int = 0) {
            self.cards = cards; self.attempts = attempts; self.skipped = skipped
        }
    }

    public private(set) var exportedAt: Date?
    public private(set) var reviews: [String: ReviewState] = [:]
    public private(set) var attempts: [StudyProgress.Attempt] = []
    public private(set) var streak: Streak?
    public private(set) var boardDay: String?
    public private(set) var mosOptIn: Set<String> = []
    public private(set) var skipped = 0

    public init(_ data: Data) throws {
        guard let root = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let schema = root["schema"] as? String, schema.hasPrefix("guidon.backup/v"),
              let version = Int(schema.dropFirst("guidon.backup/v".count))
        else { throw Problem.notABackup }
        guard version == 1 else { throw Problem.newerFormat }
        guard let stores = root["stores"] as? [String: Any] else { throw Problem.notABackup }

        if let stamp = root["exportedAt"] as? String {
            let f = ISO8601DateFormatter()
            f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
            exportedAt = f.date(from: stamp) ?? ISO8601DateFormatter().date(from: stamp)
        }

        for row in stores["kv"] as? [Any] ?? [] {
            guard let row = row as? [String: Any], let key = row["k"] as? String else { skipped += 1; continue }
            let value = row["v"] as? [String: Any]
            if key.hasPrefix("srs:") {
                let id = String(key.dropFirst(4))
                // Unit-deck cards live only in the web app for now.
                if id.hasPrefix("unit:") { continue }
                guard let value, let state = Self.review(value) else { skipped += 1; continue }
                reviews[id] = state
            } else if key == "streak:v1", let value {
                streak = Streak(lastActive: value["lastActive"] as? String ?? "",
                                count: Self.int(value["count"]) ?? 0, longestCount: Self.int(value["longestCount"]) ?? 0)
            } else if key == "guidon:profile:v1", let value {
                if let day = Self.day(value["boardDate"]) { boardDay = day }
                if let mos = value["mos"] as? String { mosOptIn.insert(ContentFilter.normalize(mos)) }
            } else if key == "settings", let value {
                if boardDay == nil { boardDay = Self.day(value["boardDate"]) }
                for code in value["mosOptIn"] as? [String] ?? [] { mosOptIn.insert(ContentFilter.normalize(code)) }
            }
        }

        for row in stores["attempts"] as? [Any] ?? [] {
            guard let row = row as? [String: Any], let id = row["id"].map({ "\($0)" }),
                  let scenario = row["scenarioId"] as? String, let ts = Self.number(row["ts"]), ts > 0
            else { skipped += 1; continue }
            let total = Self.int(row["total"]) ?? 0
            let isTraining = row["mode"] as? String == "training"
            let asked = Self.int(row["choices"]) ?? 0
            attempts.append(.init(id: "web-" + id, scenarioID: scenario, title: row["title"] as? String ?? scenario,
                                  date: Date(epochMilliseconds: ts), total: isTraining ? 0 : total,
                                  percent: isTraining && asked > 0 ? Int((Double(total) / Double(asked) * 100).rounded()) : nil))
        }
    }

    /// Adds the backup to what is already on this phone; see `StudyProgress.merge`.
    public func merge(into progress: inout StudyProgress, knownCards: Set<String>, knownMOS: [String]) -> Summary {
        var theirs = StudyProgress()
        theirs.reviews = reviews.filter { knownCards.contains($0.key) }
        theirs.attempts = attempts
        theirs.streak = streak ?? Streak()
        theirs.boardDay = boardDay
        // A profile MOS like "92A20" switches on the "92A" deck.
        theirs.mosOptIn = Set(knownMOS.filter { code in mosOptIn.contains { $0.hasPrefix(code) } })
        let added = progress.merge(theirs)
        return Summary(cards: added.cards, attempts: added.attempts, skipped: skipped)
    }

    private static func review(_ v: [String: Any]) -> ReviewState? {
        let reps = number(v["reps"]) ?? 0, ease = number(v["ease"]) ?? 2.3
        let interval = number(v["interval"]) ?? 0, due = number(v["due"]) ?? 0, misses = number(v["misses"]) ?? 0
        guard (0...100_000).contains(reps), ease > 0, ease < 10, interval >= 0, interval < 100_000,
              due >= 0, due < 1e15, misses >= 0, misses < 1e6 else { return nil }
        let grade = int(v["lastGrade"])
        guard grade == nil || Grade(rawValue: grade!) != nil else { return nil }
        return ReviewState(reps: Int(reps), ease: ease, interval: interval, due: due, misses: misses,
                           lastGrade: grade, starred: (v["starred"] as? Bool) == true ? true : nil)
    }

    private static func day(_ v: Any?) -> String? {
        guard let s = v as? String, LocalDay.date(s) != nil else { return nil }
        return s
    }

    private static func number(_ v: Any?) -> Double? {
        guard let n = (v as? NSNumber)?.doubleValue ?? (v as? Double), n.isFinite else { return nil }
        return n
    }

    private static func int(_ v: Any?) -> Int? {
        guard let n = number(v), abs(n) < 1e9 else { return nil }
        return Int(n)
    }
}
