import Foundation

/// A fast round of cards called out loud: alone, around a table, or team against team.
/// Nothing here ever touches the review schedule.
public struct RapidFireGame: Sendable {
    public enum Mode: String, CaseIterable, Identifiable, Sendable {
        case solo, party, team
        public var id: String { rawValue }
    }

    public struct Side: Equatable, Sendable, Identifiable {
        public let id: Int
        public var name: String
        public var points = 0
        public var correct = 0
        public var passed = 0
        public var bestStreak = 0
        public var turns = 0
    }

    public let mode: Mode
    /// Seconds in a turn. nil means no clock.
    public let seconds: Int?
    /// Passed cards come back at the end of the deck instead of leaving the game.
    public let passedCardsReturn: Bool
    public let turnsPerSide: Int
    public private(set) var sides: [Side]
    public private(set) var turn = 0
    public private(set) var streak = 0
    public private(set) var passedCards: [Card] = []
    private var deck: [Card]

    public init(mode: Mode, names: [String], cards: [Card], seconds: Int?, passedCardsReturn: Bool, turnsPerSide: Int = 1,
                using rng: inout some RandomNumberGenerator) {
        self.mode = mode
        self.seconds = seconds
        self.passedCardsReturn = passedCardsReturn
        self.turnsPerSide = mode == .solo ? 1 : max(1, turnsPerSide)
        let cleaned = names.map { $0.trimmingCharacters(in: .whitespaces) }
        let list = mode == .solo ? ["You"] : cleaned
        sides = list.enumerated().map { i, name in
            Side(id: i, name: name.isEmpty ? (mode == .team ? "Team \(i + 1)" : "Player \(i + 1)") : name)
        }
        deck = cards.shuffled(using: &rng)
    }

    public var current: Card? { deck.first }
    public var cardsLeft: Int { deck.count }
    public var side: Side { sides[min(turn, sides.count * turnsPerSide - 1) % sides.count] }
    public var isFinished: Bool { deck.isEmpty || turn >= sides.count * turnsPerSide }
    public var ranking: [Side] { sides.sorted { ($0.points, $0.correct) > ($1.points, $1.correct) } }

    public mutating func correct() {
        guard !isFinished else { return }
        let i = turn % sides.count
        streak += 1
        sides[i].points += 10 + min(50, streak * 5)
        sides[i].correct += 1
        sides[i].bestStreak = max(sides[i].bestStreak, streak)
        deck.removeFirst()
    }

    public mutating func pass() {
        guard !isFinished else { return }
        streak = 0
        sides[turn % sides.count].passed += 1
        let card = deck.removeFirst()
        if !passedCards.contains(card) { passedCards.append(card) }
        if passedCardsReturn { deck.append(card) }
    }

    /// Time is up, or the players chose to stop this turn.
    public mutating func endTurn() {
        guard turn < sides.count * turnsPerSide else { return }
        sides[turn % sides.count].turns += 1
        turn += 1
        streak = 0
    }

    /// The level a rank should expect: E-1 to E-4, E-5 and E-6, then E-7 and up.
    public static func level(for tier: String?) -> CardLevel? {
        guard let tier, let n = Int(tier.drop { !$0.isNumber }) else { return nil }
        return n <= 4 ? .beginner : n <= 6 ? .intermediate : .expert
    }

    /// The topics this Soldier knows least, for "work on my weak spots".
    public static func weakestCategories(_ cards: [Card], states: [String: ReviewState], count: Int = 3) -> [String] {
        Dictionary(grouping: cards, by: \.category)
            .map { name, cards in (name, Double(cards.count { states[$0.id]?.isMastered ?? false }) / Double(cards.count)) }
            .sorted { ($0.1, $0.0) < ($1.1, $1.0) }
            .prefix(count).map(\.0)
    }
}
