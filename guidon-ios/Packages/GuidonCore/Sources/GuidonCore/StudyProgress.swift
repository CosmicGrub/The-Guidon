import Foundation

/// Everything the Soldier has built up on this phone. Stored as one JSON file.
public struct StudyProgress: Codable, Equatable, Sendable {
    public struct Attempt: Codable, Equatable, Sendable, Identifiable {
        public var id: String
        public var scenarioID: String
        public var title: String
        public var date: Date
        /// Leadership total for branching scenarios.
        public var total: Int
        /// Percent right for training modules, nil otherwise.
        public var percent: Int?

        public init(id: String = UUID().uuidString, scenarioID: String, title: String, date: Date, total: Int, percent: Int?) {
            self.id = id; self.scenarioID = scenarioID; self.title = title
            self.date = date; self.total = total; self.percent = percent
        }
    }

    public var schema = 1
    public var reviews: [String: ReviewState] = [:]
    public var attempts: [Attempt] = []
    public var streak = Streak()
    /// Cards graded per local day ("2026-12-23"), for today's count and the week strip.
    public var gradedByDay: [String: Int] = [:]
    /// "2027-03-01", or nil when no board is set.
    public var boardDay: String?
    public var tier: String?
    public var mosOptIn: Set<String> = []
    /// Everything outside the study bank. nil in files saved by 0.1.0.
    public var tools: ToolData?

    public init() {}

    public var filter: ContentFilter { ContentFilter(tier: tier, activeMOS: mosOptIn) }

    @discardableResult
    public mutating func grade(_ card: Card, _ grade: Grade, now: Date, calendar: Calendar = .current) -> (state: ReviewState, wasEarly: Bool) {
        let old = reviews[card.id] ?? ReviewState()
        let early = Scheduler.isEarly(old, grade: grade, now: now)
        let new = Scheduler.review(old, grade: grade, now: now)
        reviews[card.id] = new
        let day = LocalDay.string(now, calendar)
        gradedByDay[day, default: 0] += 1
        streak.record(day: day, yesterday: LocalDay.string(LocalDay.adding(-1, to: now, calendar), calendar))
        return (new, early)
    }

    public mutating func toggleStar(_ cardID: String) {
        var s = reviews[cardID] ?? ReviewState()
        s.starred = !(s.starred ?? false)
        reviews[cardID] = s
    }

    public mutating func record(_ attempt: Attempt, calendar: Calendar = .current) {
        attempts.append(attempt)
        streak.record(day: LocalDay.string(attempt.date, calendar), yesterday: LocalDay.string(LocalDay.adding(-1, to: attempt.date, calendar), calendar))
    }

    /// Adds another copy of someone's progress to this one. For each card the
    /// more recent review wins, so restoring twice, or after studying here,
    /// never moves progress backwards.
    public mutating func merge(_ other: StudyProgress) -> (cards: Int, attempts: Int) {
        var cards = 0
        for (id, theirs) in other.reviews {
            guard var ours = reviews[id] else {
                reviews[id] = theirs
                cards += 1
                continue
            }
            let starred = (ours.starred ?? false) || (theirs.starred ?? false)
            if theirs.lastGrade != nil, ours.lastGrade == nil || theirs.lastReviewed > ours.lastReviewed {
                ours = theirs
                cards += 1
            }
            ours.starred = starred ? true : nil
            reviews[id] = ours
        }
        let have = Set(attempts.map(\.id))
        let new = other.attempts.filter { !have.contains($0.id) }
        attempts = (attempts + new).sorted { $0.date < $1.date }

        let longest = max(streak.longestCount, other.streak.longestCount)
        // yyyy-MM-dd sorts as text.
        if (other.streak.lastActive, other.streak.count) > (streak.lastActive, streak.count) { streak = other.streak }
        streak.longestCount = longest
        gradedByDay.merge(other.gradedByDay) { max($0, $1) }
        boardDay = boardDay ?? other.boardDay
        tier = tier ?? other.tier
        mosOptIn.formUnion(other.mosOptIn)
        if let theirs = other.tools {
            var ours = tools ?? ToolData()
            ours.merge(theirs)
            tools = ours
        }
        return (cards, new.count)
    }

    public func daysUntilBoard(from now: Date, calendar: Calendar = .current) -> Int? {
        guard let boardDay, let date = LocalDay.date(boardDay, calendar) else { return nil }
        return calendar.dateComponents([.day], from: calendar.startOfDay(for: now), to: date).day
    }
}

/// Field names match the web app's `streak:v1` row.
public struct Streak: Codable, Equatable, Sendable {
    public var lastActive = ""
    public var count = 0
    public var longestCount = 0

    public init(lastActive: String = "", count: Int = 0, longestCount: Int = 0) {
        self.lastActive = lastActive; self.count = count; self.longestCount = longestCount
    }

    mutating func record(day: String, yesterday: String) {
        guard lastActive != day else { return }
        count = lastActive == yesterday ? count + 1 : 1
        longestCount = max(longestCount, count)
        lastActive = day
    }

    /// The streak as of today: still alive if the last study day was today or yesterday.
    public func current(at now: Date, calendar: Calendar = .current) -> Int {
        let alive = [LocalDay.string(now, calendar), LocalDay.string(LocalDay.adding(-1, to: now, calendar), calendar)]
        return alive.contains(lastActive) ? count : 0
    }
}

/// Local calendar days as "yyyy-MM-dd", the web app's day format.
public enum LocalDay {
    public static func string(_ date: Date, _ calendar: Calendar = .current) -> String {
        let c = gregorian(calendar).dateComponents([.year, .month, .day], from: date)
        return pad(c.year!, 4) + "-" + pad(c.month!, 2) + "-" + pad(c.day!, 2)
    }

    public static func date(_ day: String, _ calendar: Calendar = .current) -> Date? {
        let parts = day.split(separator: "-").compactMap { Int($0) }
        guard parts.count == 3, (1...12).contains(parts[1]), (1...31).contains(parts[2]) else { return nil }
        return gregorian(calendar).date(from: DateComponents(year: parts[0], month: parts[1], day: parts[2]))
    }

    public static func adding(_ days: Int, to date: Date, _ calendar: Calendar = .current) -> Date {
        gregorian(calendar).date(byAdding: .day, value: days, to: date)!
    }

    /// Stored days are always Gregorian, whatever calendar the phone displays.
    private static func gregorian(_ calendar: Calendar) -> Calendar {
        var g = Calendar(identifier: .gregorian)
        g.timeZone = calendar.timeZone
        return g
    }

    private static func pad(_ n: Int, _ width: Int) -> String {
        let s = String(n)
        return String(repeating: "0", count: max(0, width - s.count)) + s
    }
}

/// The copy of progress this app saves to Files.
public struct SavedCopy: Codable, Sendable {
    public static let formatName = "guidon.native/v1"
    public var format: String
    public var savedAt: Date
    public var progress: StudyProgress

    public init(progress: StudyProgress, savedAt: Date) {
        format = Self.formatName
        self.savedAt = savedAt
        self.progress = progress
    }

    /// nil when the file is something else, such as a web backup.
    public static func read(_ data: Data) -> SavedCopy? {
        guard let copy = try? JSONDecoder().decode(SavedCopy.self, from: data), copy.format == formatName else { return nil }
        return copy
    }
}
