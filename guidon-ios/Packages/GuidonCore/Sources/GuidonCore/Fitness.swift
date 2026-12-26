import Foundation

/// The published Army Fitness Test tables, exported from the web app's own copy.
public struct FitnessTables: Decodable, Sendable {
    public struct Event: Decodable, Identifiable, Sendable {
        public var id: String
        public var title: String
        public var short: String
        /// "lbs", "reps" or "time".
        public var unit: String
        public var higherIsBetter: Bool
        public var step: Int
        public var max: Int
        /// By age band: [points, what it takes], best first. The male column is also the combat standard.
        var male: [[[Int]]]
        var female: [[[Int]]]

        public var isTime: Bool { unit == "time" }
    }
    public var ageBands: [String]
    public var source: Source
    public var combatMOS: [String]
    public var fieldTestOnlyMOS: [String]
    public var events: [Event]
}

/// What the Soldier typed in. Times are whole seconds. A missing event was not entered.
public struct FitnessEntry: Codable, Equatable, Sendable {
    public var ageBand = 1
    public var isFemale = false
    public var isCombat = false
    public var results: [String: Int] = [:]
    public init() {}
}

public struct FitnessResult: Equatable, Sendable {
    public var points: [String: Int]
    /// Events that were entered but scored under 60.
    public var failed: [String]
    public var missing: [String]
    public var total: Int
    public var minimum: Int

    /// Only a finished test with 60 or more on every event counts for promotion.
    public var countsForPromotion: Bool { failed.isEmpty && missing.isEmpty }
    public var passes: Bool { countsForPromotion && total >= minimum }

    public init(_ entry: FitnessEntry, tables: FitnessTables) {
        points = [:]; failed = []; missing = []
        minimum = entry.isCombat ? 350 : 300
        for event in tables.events {
            // No time runs in zero seconds, so a zero time was never filled in.
            guard let raw = entry.results[event.id], raw > 0 || event.higherIsBetter else { missing.append(event.id); continue }
            let column = entry.isFemale && !entry.isCombat ? event.female : event.male
            let rows = column.indices.contains(entry.ageBand) ? column[entry.ageBand] : []
            let earned = rows.first { event.higherIsBetter ? raw >= $0[1] : raw <= $0[1] }?[0] ?? 0
            points[event.id] = earned
            if earned < 60 { failed.append(event.id) }
        }
        total = points.values.reduce(0, +)
    }
}
