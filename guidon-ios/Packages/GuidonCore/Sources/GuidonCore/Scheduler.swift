import Foundation

public enum Grade: Int, CaseIterable, Codable, Sendable {
    case needsHelp = 0, somewhat, knowIt, downCold

    public var title: String {
        switch self {
        case .needsHelp: "Needs Help"
        case .somewhat: "Somewhat"
        case .knowIt: "Know It"
        case .downCold: "Down Cold"
        }
    }
    public var isRecall: Bool { self == .knowIt || self == .downCold }
}

/// One card's review state. Field names and units (days, epoch milliseconds)
/// match the web app's `srs:<id>` rows so a backup carries over as it is.
public struct ReviewState: Codable, Equatable, Sendable {
    public var reps: Int
    public var ease: Double
    public var interval: Double
    public var due: Double
    public var misses: Double
    public var lastGrade: Int?
    public var starred: Bool?

    public init(reps: Int = 0, ease: Double = 2.3, interval: Double = 0, due: Double = 0, misses: Double = 0, lastGrade: Int? = nil, starred: Bool? = nil) {
        self.reps = reps; self.ease = ease; self.interval = interval
        self.due = due; self.misses = misses; self.lastGrade = lastGrade; self.starred = starred
    }

    public func isDue(at now: Date) -> Bool { lastGrade != nil && due <= now.epochMilliseconds }
    public var isMastered: Bool { (lastGrade ?? 0) >= Grade.knowIt.rawValue }
    /// Missed again and again; worth a different way of studying it.
    public var isLeech: Bool { misses >= 4 }
    public var dueDate: Date { Date(timeIntervalSince1970: due / 1000) }
    /// Not stored: the scheduler is the only writer of `due`, so it is exact.
    public var lastReviewed: Double { due - interval * Scheduler.day }
}

/// A port of `schedule()` in guidon-app/src/index.html. The tests replay
/// histories recorded from the web app's own function.
public enum Scheduler {
    public static let day: Double = 86_400_000

    /// A recall that lands before 80% of the interval has passed is extra
    /// practice: it must not push the card further out.
    public static func isEarly(_ state: ReviewState, grade: Grade, now: Date) -> Bool {
        guard grade.isRecall, state.lastGrade != nil, state.interval > 0, state.due > 0 else { return false }
        return (now.epochMilliseconds - state.lastReviewed) * 5 < state.interval * day * 4
    }

    public static func review(_ state: ReviewState, grade: Grade, now: Date) -> ReviewState {
        var s = state
        s.lastGrade = grade.rawValue
        if isEarly(state, grade: grade, now: now) { return s }
        if s.ease == 0 { s.ease = 2.3 }

        switch grade {
        case .needsHelp:
            s.reps = 0
            s.ease = max(1.3, s.ease - 0.3)
            s.interval = 0
            s.misses += 1
        case .somewhat:
            s.reps = max(1, s.reps)
            s.ease = max(1.3, s.ease - 0.1)
            s.interval = 1
            s.misses += 0.5
        case .knowIt:
            s.reps += 1
            s.ease = max(min(2.8, s.ease + 0.1), s.ease - 0.3)
            s.interval = s.reps == 1 ? 1 : s.reps == 2 ? 3 : jsRound((s.interval == 0 ? 3 : s.interval) * s.ease)
            s.misses = max(0, s.misses - 0.5)
        case .downCold:
            s.reps += 1
            s.ease = min(3.2, s.ease + 0.2)
            s.interval = s.reps == 1 ? 3 : jsRound((s.interval == 0 ? 3 : s.interval) * s.ease * 1.3)
            s.misses = max(0, s.misses - 0.5)
        }
        s.due = now.epochMilliseconds + s.interval * day
        return s
    }

    /// JavaScript's Math.round: halves go up.
    private static func jsRound(_ x: Double) -> Double { (x + 0.5).rounded(.down) }
}

extension Date {
    public var epochMilliseconds: Double { (timeIntervalSince1970 * 1000).rounded() }
    public init(epochMilliseconds: Double) { self.init(timeIntervalSince1970: epochMilliseconds / 1000) }
}
