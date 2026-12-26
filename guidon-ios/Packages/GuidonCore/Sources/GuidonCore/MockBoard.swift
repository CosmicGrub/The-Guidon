import Foundation

/// The board procedure and scoring rules, from the same data file the web app uses.
public struct MockBoardGuide: Decodable, Sendable {
    public struct Step: Decodable, Sendable { public var title: String; public var detail: String }
    public struct Measure: Decodable, Identifiable, Sendable {
        public var id: String
        public var name: String
        /// Share of the overall score, out of 1.
        public var weight: Double
        public var detail: String
    }
    public struct AnswerScore: Decodable, Identifiable, Hashable, Sendable {
        public var id: String
        public var label: String
        public var points: Int
        public var detail: String
    }
    public var reportingIntro: String
    public var steps: [Step]
    public var tips: [String]
    public var rubric: [Measure]
    public var answerScale: [AnswerScore]
    public var compositionIntro: String
    public var composition: [String]
    public var disclaimer: String
}

public struct MockBoardSession: Sendable {
    public struct Topic: Identifiable, Sendable, Equatable {
        public var name: String
        public var earned: Int
        public var possible: Int
        public var id: String { name }
        public var percent: Int { possible == 0 ? 0 : Int((Double(earned) / Double(possible) * 100).rounded()) }
    }

    public let cards: [Card]
    public let maxPoints: Int
    public private(set) var points: [Int] = []

    public init(cards: [Card], count: Int, maxPoints: Int = 2, using rng: inout some RandomNumberGenerator) {
        self.cards = Array(cards.shuffled(using: &rng).prefix(count))
        self.maxPoints = maxPoints
    }

    public var current: Card? { points.count < cards.count ? cards[points.count] : nil }
    public var isFinished: Bool { current == nil }

    /// Returns the review grade this answer earns, for the study schedule.
    @discardableResult
    public mutating func score(_ value: Int) -> Grade? {
        guard current != nil else { return nil }
        points.append(value)
        return value >= 2 ? .knowIt : value >= 1 ? .somewhat : .needsHelp
    }

    public var knowledgePercent: Int {
        points.isEmpty ? 0 : Int((Double(points.reduce(0, +)) / Double(points.count * maxPoints) * 100).rounded())
    }

    public var topics: [Topic] {
        var out: [String: Topic] = [:]
        for (card, earned) in zip(cards, points) {
            out[card.category, default: Topic(name: card.category, earned: 0, possible: 0)].earned += earned
            out[card.category]!.possible += maxPoints
        }
        return out.values.sorted { ($0.percent, $0.name) < ($1.percent, $1.name) }
    }

    /// `ratings` are 1 to 5 by rubric id. The knowledge measure comes from the answers.
    public func overall(_ rubric: [MockBoardGuide.Measure], ratings: [String: Int]) -> Int {
        let total = rubric.reduce(0) { $0 + $1.weight }
        guard total > 0 else { return knowledgePercent }
        let sum = rubric.reduce(0.0) { sum, m in
            sum + m.weight * (m.id == "knowledge" ? Double(knowledgePercent) : Double(ratings[m.id] ?? 3) / 5 * 100)
        }
        return Int((sum / total).rounded())
    }

    public static func verdict(_ percent: Int) -> String {
        percent >= 85 ? "Very strong" : percent >= 70 ? "Strong" : percent >= 50 ? "Developing" : "Needs work"
    }
}
