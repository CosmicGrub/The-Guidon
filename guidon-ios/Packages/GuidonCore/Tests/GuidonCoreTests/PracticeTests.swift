import Foundation
import Testing
@testable import GuidonCore

private func card(_ id: String, _ category: String, _ answer: String) -> Card {
    Card(id: id, category: category, question: "Question \(id)?", answer: answer, difficulty: "beginner", sources: [])
}

private let bank = (0..<24).map { card("c\($0)", $0 < 12 ? "Leadership" : "Supply", "Answer number \($0)") }

@Suite struct QuizTests {
    @Test func everyQuestionHasOneRightAnswerAndNoRepeats() {
        var rng = SystemRandomNumberGenerator()
        let quiz = QuizSession(cards: bank, bank: bank, limit: 10, using: &rng)
        #expect(quiz.questions.count == 10)
        for q in quiz.questions {
            #expect(q.options.count == 4)
            #expect(Set(q.options.map(QuizQuestion.key)).count == 4)
            #expect(q.options[q.correct] == q.card.shortAnswer)
        }
    }

    @Test func answersDifferingOnlyInCaseOrPunctuationAreNotBothOffered() {
        var rng = SystemRandomNumberGenerator()
        let cards = [card("a", "X", "ADP 6-22"), card("b", "X", "adp  6-22."), card("c", "X", "AR 670-1")]
        let q = QuizQuestion(card: cards[0], from: cards, using: &rng)
        #expect(q?.options.count == 2)
    }

    @Test func timeoutCountsAsMissed() {
        var rng = SystemRandomNumberGenerator()
        var quiz = QuizSession(cards: bank, bank: bank, limit: 2, using: &rng)
        let timedOut = quiz.answer(nil)
        let right = quiz.answer(quiz.current!.correct)
        #expect(!timedOut && right)
        #expect(quiz.isFinished && quiz.percent == 50 && quiz.missed.count == 1)
    }
}

@Suite struct RapidFireTests {
    private func game(_ mode: RapidFireGame.Mode, _ names: [String] = [], returns: Bool = false, turns: Int = 1) -> RapidFireGame {
        var rng = SystemRandomNumberGenerator()
        return RapidFireGame(mode: mode, names: names, cards: bank, seconds: 60, passedCardsReturn: returns, turnsPerSide: turns, using: &rng)
    }

    @Test func streaksAddPointsUpToALimitAndAPassResetsThem() {
        var g = game(.solo)
        for _ in 0..<11 { g.correct() }
        #expect(g.side.points == (1...11).reduce(0) { $0 + 10 + min(50, $1 * 5) })
        g.pass()
        #expect(g.streak == 0 && g.side.bestStreak == 11)
    }

    @Test func passedCardsReturnOnlyWhenAsked() {
        var leaves = game(.solo), returns = game(.solo, returns: true)
        leaves.pass(); returns.pass()
        #expect(leaves.cardsLeft == bank.count - 1)
        #expect(returns.cardsLeft == bank.count)
    }

    @Test func teamsTakeTurnsAndTheGameEnds() {
        var g = game(.team, ["Alpha", " "], turns: 2)
        #expect(g.sides.map(\.name) == ["Alpha", "Team 2"])
        g.correct(); g.endTurn()
        #expect(g.side.name == "Team 2" && g.streak == 0)
        g.endTurn(); g.endTurn(); g.endTurn()
        #expect(g.isFinished && g.ranking.first?.name == "Alpha")
    }

    @Test func rankPicksTheLevel() {
        #expect(RapidFireGame.level(for: "E4") == .beginner)
        #expect(RapidFireGame.level(for: "E6") == .intermediate)
        #expect(RapidFireGame.level(for: "E7") == .expert)
        #expect(RapidFireGame.level(for: nil) == nil)
    }
}

@Suite struct MockBoardTests {
    private let rubric = [("knowledge", 40.0), ("bearing", 25), ("communication", 20), ("appearance", 15)]
        .map { MockBoardGuide.Measure(id: $0.0, name: $0.0, weight: $0.1, detail: "") }

    @Test func scoresTurnIntoGradesAndPercentages() {
        var rng = SystemRandomNumberGenerator()
        var board = MockBoardSession(cards: bank, count: 3, using: &rng)
        let grades = [2, 1, 0].map { board.score($0) }
        #expect(grades == [.knowIt, .somewhat, .needsHelp])
        #expect(board.isFinished && board.knowledgePercent == 50)
        #expect(board.topics.reduce(0) { $0 + $1.possible } == 6)
        // 40% of 50, and 60% of the middle rating, 3 of 5.
        #expect(board.overall(rubric, ratings: [:]) == 56)
        #expect(MockBoardSession.verdict(56) == "Developing")
    }
}
