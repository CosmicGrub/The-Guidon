import Foundation

/// What a drill draws its cards from.
public struct DrillRequest: Equatable, Hashable, Sendable {
    public enum Pool: String, CaseIterable, Hashable, Sendable { case all, due, starred, struggling }
    public var pool: Pool
    public var category: String?
    public var level: CardLevel?
    public var limit: Int?

    public init(pool: Pool = .all, category: String? = nil, level: CardLevel? = nil, limit: Int? = nil) {
        self.pool = pool; self.category = category; self.level = level; self.limit = limit
    }

    public func matches(_ card: Card, state: ReviewState?, now: Date) -> Bool {
        if let category, card.category != category { return false }
        if let level, card.level != level { return false }
        switch pool {
        case .all: return true
        case .due: return state?.isDue(at: now) ?? false
        case .starred: return state?.starred ?? false
        case .struggling: return state?.isLeech ?? false
        }
    }
}

/// One sitting: an ordered queue that brings missed cards back a few cards later.
public struct DrillSession: Sendable {
    public private(set) var queue: [Card]
    public private(set) var index = 0
    public private(set) var graded: [Grade] = []
    /// Distinct cards this sitting started with.
    public let cardCount: Int
    private var cleared: Set<String> = []

    public init(cards: [Card]) {
        queue = cards
        cardCount = cards.count
    }

    public init(cards: [Card], states: [String: ReviewState], request: DrillRequest, now: Date, using rng: inout some RandomNumberGenerator) {
        let pool = cards.filter { request.matches($0, state: states[$0.id], now: now) }
        var ordered = Self.order(pool, states: states, now: now, using: &rng)
        if let limit = request.limit { ordered = Array(ordered.prefix(limit)) }
        self.init(cards: ordered)
    }

    public var current: Card? { index < queue.count ? queue[index] : nil }
    /// The card underneath, so the screen can show the deck has depth.
    public var next: Card? { index + 1 < queue.count ? queue[index + 1] : nil }
    public var isFinished: Bool { current == nil }
    public var clearedCount: Int { cleared.count }
    public var recalledCount: Int { graded.filter(\.isRecall).count }

    public mutating func grade(_ grade: Grade) {
        guard let card = current else { return }
        graded.append(grade)
        index += 1
        if grade.isRecall {
            cleared.insert(card.id)
        } else {
            let gap = max(2, Int((Double(queue.count) * 0.15).rounded(.up)))
            queue.insert(card, at: min(queue.count, index + min(gap, 12) - 1))
        }
    }

    /// Due cards first, hardest ones more likely to lead; then reviewed cards
    /// alternating with new ones; never three in a row from one category if it
    /// can be helped.
    static func order(_ pool: [Card], states: [String: ReviewState], now: Date, using rng: inout some RandomNumberGenerator) -> [Card] {
        var due: [(Card, Double)] = [], reviewed: [(Card, Double)] = [], fresh: [Card] = []
        for card in pool {
            let s = states[card.id] ?? ReviewState()
            if s.isDue(at: now) {
                due.append((card, Double.random(in: 0..<1, using: &rng) * (1 + min(s.misses * 0.35, 3))))
            } else if s.reps > 0 {
                reviewed.append((card, s.due + Double.random(in: -0.05..<0.05, using: &rng) * Scheduler.day))
            } else {
                fresh.append(card)
            }
        }
        due.sort { $0.1 > $1.1 }
        reviewed.sort { $0.1 < $1.1 }
        fresh.shuffle(using: &rng)

        var rest: [Card] = []
        for i in 0..<max(reviewed.count, fresh.count) {
            if i < reviewed.count { rest.append(reviewed[i].0) }
            if i < fresh.count { rest.append(fresh[i]) }
        }
        var first = due.map(\.0)
        spreadCategories(&first)
        spreadCategories(&rest)
        return first + rest
    }

    private static func spreadCategories(_ cards: inout [Card]) {
        guard cards.count > 2 else { return }
        for i in 2..<cards.count where cards[i].category == cards[i - 1].category && cards[i].category == cards[i - 2].category {
            if let j = cards[(i + 1)...].firstIndex(where: { $0.category != cards[i].category }) { cards.swapAt(i, j) }
        }
    }
}
