import Foundation

/// One multiple-choice question built from a board card. The right answer is
/// the card's own; the wrong ones are other cards' answers of a similar length.
public struct QuizQuestion: Identifiable, Sendable {
    public let card: Card
    public let options: [String]
    public let correct: Int
    public var id: String { card.id }

    /// nil when there are not enough different answers to choose from.
    init?(card: Card, from bank: [Card], using rng: inout some RandomNumberGenerator) {
        let right = card.shortAnswer
        var seen: Set<String> = [Self.key(right)]
        var wrong: [String] = []
        let bucket = Self.bucket(right)
        let sameLength = bank.filter { $0.id != card.id && Self.bucket($0.shortAnswer) == bucket }
        // Closest match first: same topic and length, then same length, then anything.
        for pool in [sameLength.filter { $0.category == card.category }, sameLength, bank] {
            for other in pool.shuffled(using: &rng) where wrong.count < 3 && other.id != card.id {
                if seen.insert(Self.key(other.shortAnswer)).inserted { wrong.append(other.shortAnswer) }
            }
            if wrong.count == 3 { break }
        }
        guard !wrong.isEmpty else { return nil }
        let options = (wrong + [right]).shuffled(using: &rng)
        self.card = card
        self.options = options
        correct = options.firstIndex(of: right)!
    }

    /// Two answers that differ only in case, spacing or closing punctuation are the same answer.
    static func key(_ text: String) -> String {
        var t = text.lowercased().split(whereSeparator: \.isWhitespace).joined(separator: " ")
        while let last = t.last, ".,;:!?".contains(last) { t.removeLast() }
        return t
    }

    private static func bucket(_ text: String) -> Int { text.count < 30 ? 0 : text.count <= 150 ? 1 : 2 }
}

extension Card {
    /// The wording to compare or read aloud quickly.
    public var shortAnswer: String { acceptableAnswer ?? answer }
}

public struct QuizSession: Sendable {
    public private(set) var questions: [QuizQuestion]
    /// The option picked for each question answered so far. nil means time ran out.
    public private(set) var picks: [Int?] = []

    public init(cards: [Card], bank: [Card], limit: Int?, using rng: inout some RandomNumberGenerator) {
        let picked = cards.shuffled(using: &rng).prefix(limit ?? cards.count)
        questions = []
        for card in picked { if let q = QuizQuestion(card: card, from: bank, using: &rng) { questions.append(q) } }
    }

    public var index: Int { picks.count }
    public var current: QuizQuestion? { index < questions.count ? questions[index] : nil }
    public var isFinished: Bool { current == nil }
    public var correctCount: Int { zip(questions, picks).count { $0.correct == $1 } }
    public var missed: [QuizQuestion] { zip(questions, picks).filter { $0.correct != $1 }.map(\.0) }
    public var percent: Int { questions.isEmpty ? 0 : Int((Double(correctCount) / Double(questions.count) * 100).rounded()) }

    /// Records the answer to the current question. Returns whether it was right.
    @discardableResult
    public mutating func answer(_ option: Int?) -> Bool {
        guard let q = current else { return false }
        picks.append(option)
        return option == q.correct
    }
}
