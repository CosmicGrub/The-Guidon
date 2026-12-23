import Foundation
import Testing
@testable import GuidonCore

private let t0 = Date(epochMilliseconds: 1_780_000_000_000)
private func hours(_ n: Double) -> Date { t0.addingTimeInterval(n * 3600) }

private func card(_ id: String, _ category: String = "A") -> Card {
    Card(id: id, category: category, question: "q", answer: "a", difficulty: "beginner", sources: [])
}

@Suite struct SchedulerTests {
    struct Vectors: Decodable {
        struct Step: Decodable { var now: Double, grade: Int, reps: Int, ease: Double, interval: Double, due: Double, misses: Double }
        var histories: [[Step]]
    }

    @Test func matchesTheWebAppStepForStep() throws {
        let url = try #require(Bundle.module.url(forResource: "schedule-vectors", withExtension: "json", subdirectory: "Fixtures"))
        let vectors = try JSONDecoder().decode(Vectors.self, from: Data(contentsOf: url))
        #expect(vectors.histories.count >= 100)
        for history in vectors.histories {
            var s = ReviewState()
            for step in history {
                s = Scheduler.review(s, grade: Grade(rawValue: step.grade)!, now: Date(epochMilliseconds: step.now))
                #expect(s == ReviewState(reps: step.reps, ease: step.ease, interval: step.interval, due: step.due, misses: step.misses, lastGrade: step.grade))
            }
        }
    }

    @Test func aNewCardIsNotDue() {
        #expect(!ReviewState().isDue(at: t0))
        #expect(Scheduler.review(ReviewState(), grade: .needsHelp, now: t0).isDue(at: t0))
    }
}

@Suite struct DrillTests {
    @Test func missedCardComesBackButNotStraightAway() {
        var s = DrillSession(cards: (0..<10).map { card("c\($0)") })
        s.grade(.needsHelp)
        #expect(s.current?.id == "c1")
        #expect(s.queue.count == 11)
        s.grade(.knowIt)
        #expect(s.current?.id == "c0")
    }

    @Test func finishesOnceEverythingIsRecalled() {
        var s = DrillSession(cards: [card("a"), card("b")])
        s.grade(.somewhat); s.grade(.knowIt); s.grade(.knowIt)
        #expect(s.isFinished)
        #expect(s.clearedCount == 2)
        #expect(s.graded.count == 3)
        s.grade(.knowIt)
        #expect(s.graded.count == 3)
    }

    @Test func dueCardsLeadAndThreeInARowIsBrokenUp() {
        let cards = (0..<6).map { card("a\($0)", "A") } + (0..<6).map { card("b\($0)", "B") }
        let due = ReviewState(reps: 1, interval: 1, due: 1, lastGrade: 2)
        var rng = SystemRandomNumberGenerator()
        for _ in 0..<50 {
            let s = DrillSession(cards: cards, states: ["b3": due], request: .init(), now: t0, using: &rng)
            #expect(s.queue.first?.id == "b3")
            #expect(Set(s.queue).count == 12)
        }
        let onlyDue = DrillSession(cards: cards, states: ["b3": due], request: .init(pool: .due), now: t0, using: &rng)
        #expect(onlyDue.queue.map(\.id) == ["b3"])
    }
}

@Suite struct ProgressTests {
    let utc: Calendar = { var c = Calendar(identifier: .gregorian); c.timeZone = TimeZone(identifier: "UTC")!; return c }()

    @Test func streakGrowsByDayAndResetsAfterAGap() {
        var p = StudyProgress()
        for h in [0.0, 1, 24, 48] { p.grade(card("a"), .knowIt, now: hours(h), calendar: utc) }
        #expect(p.streak.count == 3)
        #expect(p.streak.current(at: hours(72), calendar: utc) == 3)
        #expect(p.streak.current(at: hours(96), calendar: utc) == 0)
        p.grade(card("a"), .knowIt, now: hours(120), calendar: utc)
        #expect(p.streak.count == 1)
        #expect(p.streak.longestCount == 3)
        #expect(p.gradedByDay[LocalDay.string(t0, utc)] == 2)
    }

    @Test func boardCountdownCountsCalendarDays() {
        var p = StudyProgress()
        #expect(p.daysUntilBoard(from: t0, calendar: utc) == nil)
        p.boardDay = LocalDay.string(hours(24 * 10), utc)
        #expect(p.daysUntilBoard(from: t0, calendar: utc) == 10)
        #expect(LocalDay.date("2026-13-01") == nil)
    }

    @Test func survivesSavingAndLoading() throws {
        var p = StudyProgress()
        p.grade(card("a"), .downCold, now: t0); p.toggleStar("a"); p.mosOptIn = ["92A"]
        #expect(try JSONDecoder().decode(StudyProgress.self, from: JSONEncoder().encode(p)) == p)
    }

    @Test func aSavedCopyRestoresOntoAFreshPhone() throws {
        var p = StudyProgress()
        p.grade(card("a"), .knowIt, now: t0); p.toggleStar("b"); p.boardDay = "2027-01-01"; p.tier = "E5"
        p.record(.init(scenarioID: "s", title: "S", date: t0, total: 3, percent: nil))
        let data = try JSONEncoder().encode(SavedCopy(progress: p, savedAt: t0))
        var fresh = StudyProgress()
        let added = fresh.merge(try #require(SavedCopy.read(data)).progress)
        #expect(added.cards == 2 && added.attempts == 1)
        #expect(fresh == p)
        #expect(SavedCopy.read(Data("{}".utf8)) == nil)
    }

    @Test func searchPutsTitleMatchesFirst() {
        let index = SearchIndex(entries: [
            .init(kind: .doctrine, id: "1", title: "Something else", detail: "mentions counseling here"),
            .init(kind: .card, id: "2", title: "The counseling form", detail: ""),
            .init(kind: .term, id: "3", title: "Counseling", detail: ""),
        ])
        #expect(index.search("COUNSEL").map(\.id) == ["3", "2", "1"])
        #expect(index.search("counseling form").map(\.id) == ["2"])
        #expect(index.search(" ").isEmpty)
    }

    @Test func mosContentIsHiddenUntilSwitchedOn() {
        #expect(!ContentFilter().allows(tiers: nil, mos: ["92A"]))
        #expect(ContentFilter(activeMOS: ["92A"]).allows(tiers: nil, mos: ["92-a"]))
        #expect(ContentFilter(tier: "E5").allows(tiers: nil, mos: nil))
        #expect(!ContentFilter(tier: "E5").allows(tiers: ["E1"], mos: nil))
    }
}

@Suite struct BackupTests {
    func backup(_ body: String, schema: String = "guidon.backup/v1") throws -> WebBackup {
        try WebBackup(Data("{\"schema\":\"\(schema)\",\"exportedAt\":\"2026-12-20T10:00:00.123Z\",\"stores\":\(body)}".utf8))
    }

    let sample = """
    {"kv":[
      {"k":"srs:bq1","v":{"reps":2,"ease":2.5,"interval":3,"due":1780259200000,"misses":0.5,"lastGrade":2,"starred":true}},
      {"k":"srs:bq2","v":"damaged"},
      {"k":"srs:gone","v":{"reps":1,"ease":2.4,"interval":1,"due":5,"misses":0,"lastGrade":2}},
      {"k":"srs:unit:x:1","v":{"reps":1}},
      {"k":"streak:v1","v":{"lastActive":"2026-12-19","count":4,"longestCount":9}},
      {"k":"guidon:profile:v1","v":{"mos":"92A20","boardDate":"2027-02-01"}},
      {"k":"settings","v":{"boardDate":"2030-01-01","mosOptIn":["68W"]}},
      {"k":"reminders:v1","v":[1]}],
     "attempts":[
      {"id":"x1","scenarioId":"sc-late-soldier","title":"Late","mode":"text","total":7,"choices":3,"ts":1780000000000},
      {"id":"x2","scenarioId":"t1","title":"Mod","mode":"training","total":4,"choices":5,"ts":1780000000000},
      {"id":"x3"}]}
    """

    @Test func readsProgressAndCountsDamage() throws {
        let b = try backup(sample)
        #expect(b.exportedAt != nil)
        #expect(b.skipped == 2)
        var p = StudyProgress()
        let s = b.merge(into: &p, knownCards: ["bq1", "bq2"], knownMOS: ["92A", "68W"])
        #expect(s == .init(cards: 1, attempts: 2, skipped: 2))
        #expect(p.reviews["bq1"]?.starred == true)
        #expect(p.reviews["gone"] == nil)
        #expect(p.boardDay == "2027-02-01")
        #expect(p.mosOptIn == ["92A", "68W"])
        #expect(p.attempts.first { $0.scenarioID == "t1" }?.percent == 80)
        #expect(p.streak.longestCount == 9)
        let again = b.merge(into: &p, knownCards: ["bq1"], knownMOS: [])
        #expect(again.cards == 0 && again.attempts == 0)
    }

    @Test func newerStudyOnThisPhoneWins() throws {
        let b = try backup(sample)
        var p = StudyProgress()
        let local = ReviewState(reps: 5, interval: 10, due: b.reviews["bq1"]!.lastReviewed + 11 * Scheduler.day, lastGrade: 3)
        p.reviews["bq1"] = local
        _ = b.merge(into: &p, knownCards: ["bq1"], knownMOS: [])
        #expect(p.reviews["bq1"]?.reps == 5)
        #expect(p.reviews["bq1"]?.starred == true)
    }

    @Test func refusesOtherFiles() {
        #expect(throws: WebBackup.Problem.notABackup) { try WebBackup(Data("[]".utf8)) }
        #expect(throws: WebBackup.Problem.notABackup) { try WebBackup(Data("junk".utf8)) }
        #expect(throws: WebBackup.Problem.newerFormat) { try backup("{}", schema: "guidon.backup/v2") }
    }
}

/// Runs against the real exported content: `node tools/export-content.mjs` first.
@Suite struct ContentTests {
    static let url = URL(fileURLWithPath: #filePath)
        .deletingLastPathComponent().appendingPathComponent("../../../../GuidonNative/Resources/Generated/content.json").standardizedFileURL

    @Test func realContentDecodes() throws {
        let c = try StudyContent.load(from: Self.url)
        #expect(c.cards.count > 1000 && c.scenarios.count > 150 && c.doctrine.count > 300 && c.terms.count > 3000)
        for lesson in c.courses.flatMap(\.lessons) {
            if let quiz = lesson.quiz { #expect(quiz.options.indices.contains(quiz.correct), "\(lesson.id)") }
        }
        let decks = Set(c.mosDecks.map(\.code))
        #expect(c.cards.flatMap { $0.mos ?? [] }.allSatisfy { decks.contains(ContentFilter.normalize($0)) })
    }

    /// Plays every scenario many times with random choices. Each must reach an
    /// authored ending: no dead ends, no missing scenes, no endless loops.
    @Test func everyScenarioCanBeFinished() throws {
        let c = try StudyContent.load(from: Self.url)
        for scenario in c.scenarios {
            for _ in 0..<40 {
                var run = ScenarioRun(scenario)
                var guardrail = 0
                while run.outcome == nil, guardrail < 200 {
                    guardrail += 1
                    if run.picked != nil { run.advance() } else { run.choose(Int.random(in: 0..<run.choices.count)) }
                }
                #expect(run.outcome != nil, "\(scenario.id) never ends")
                #expect(run.node != nil, "\(scenario.id) reached a missing scene")
            }
        }
    }
}
