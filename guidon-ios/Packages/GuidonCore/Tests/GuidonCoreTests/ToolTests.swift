import Foundation
import Testing
@testable import GuidonCore

/// The generated files, which `tools/export-reference.mjs` must have written first.
private let generated = URL(filePath: #filePath).deletingLastPathComponent().appending(path: "../../../../GuidonNative/Resources/Generated").standardized
private func handbook() throws -> Handbook { try Handbook.load(from: generated.appending(path: "reference.json")) }

private struct Vectors: Decodable {
    struct Fitness: Decodable { var band: Int, female: Bool, combat: Bool, raw: [String: Int], points: [String: Int] }
    struct Promotion: Decodable {
        var rank: String, wpnType: String, wpnHits: Int, aftScore: Int, awards: Int, czMonths: Int, resWeeks: Int, cbtHours: Int, pmeHonor: Int, rsr: Bool
        var civDirect: Int, degree: Bool, credMos: Int, credProf: Int, credPers: Int, clepHours: Int, dlpt: Bool, pmeGrad: Bool
        var training: Int, awardsTotal: Int, milEd: Int, civEd: Int, base: Int, grand: Int
    }
    var fitness: [Fitness]
    var promotion: [Promotion]

    static func load() throws -> Vectors {
        let url = try #require(Bundle.module.url(forResource: "tool-vectors", withExtension: "json", subdirectory: "Fixtures"))
        return try JSONDecoder().decode(Vectors.self, from: Data(contentsOf: url))
    }
}

@Suite struct CalculatorTests {
    @Test func fitnessMatchesTheWebApp() throws {
        let tables = try handbook().aft
        for v in try Vectors.load().fitness {
            var entry = FitnessEntry()
            entry.ageBand = v.band; entry.isFemale = v.female; entry.isCombat = v.combat; entry.results = v.raw
            let result = FitnessResult(entry, tables: tables)
            for (event, points) in v.points { #expect((result.points[event] ?? 0) == points, "\(event) \(v)") }
            #expect(result.total == v.points.values.reduce(0, +))
        }
    }

    @Test func anUnfinishedOrFailedTestDoesNotCount() throws {
        let tables = try handbook().aft
        var entry = FitnessEntry()
        entry.results = ["mdl": 350, "hrp": 61, "sdc": 90, "plk": 215]
        #expect(FitnessResult(entry, tables: tables).missing == ["tmr"])
        #expect(!FitnessResult(entry, tables: tables).countsForPromotion)
        entry.results["tmr"] = 805
        #expect(FitnessResult(entry, tables: tables).total == 500)
        #expect(FitnessResult(entry, tables: tables).passes)
        entry.results["hrp"] = 5
        #expect(FitnessResult(entry, tables: tables).failed == ["hrp"])
        #expect(!FitnessResult(entry, tables: tables).passes)
    }

    @Test func promotionMatchesTheWebApp() throws {
        let rules = try handbook().promotion
        for v in try Vectors.load().promotion {
            var e = PromotionEntry()
            e.rank = v.rank; e.weapon = v.wpnType; e.hits = v.wpnHits; e.aft = v.aftScore; e.awardPoints = v.awards; e.combatZoneMonths = v.czMonths
            e.residentWeeks = v.resWeeks; e.correspondenceHours = v.cbtHours; e.schoolHonors = v.pmeHonor; e.hasRangerSFSapper = v.rsr
            e.semesterHourPoints = v.civDirect; e.hasDegree = v.degree; e.mosCredentials = v.credMos; e.professionalCredentials = v.credProf
            e.personalCredentials = v.credPers; e.examHours = v.clepHours; e.hasDLPT = v.dlpt; e.isSchoolGraduate = v.pmeGrad
            let r = try #require(PromotionEstimate(e, rules: rules))
            let ours: [Int] = [r.training, r.awards, r.militaryEducation, r.civilianEducation, r.subtotal, r.total]
            let web: [Int] = [v.training, v.awardsTotal, v.milEd, v.civEd, v.base, v.grand]
            #expect(ours == web)
        }
    }

    @Test func suggestedTrainingMovesNeverAddUpPastTheLimit() throws {
        let rules = try handbook().promotion
        var e = PromotionEntry()
        e.rank = "SSG"; e.hits = 36; e.aft = 495
        let r = try #require(PromotionEstimate(e, rules: rules))
        let gained = r.moves.filter { $0.action.hasPrefix("Shoot") || $0.action.hasPrefix("Raise") }.reduce(0) { $0 + $1.points }
        #expect(r.training + gained <= 230)
    }
}

@Suite struct HandbookTests {
    @Test func everythingInTheExportDecodes() throws {
        let h = try handbook()
        #expect(h.pages.count > 30 && h.forms.forms.count > 30 && h.career.jobs.count > 150 && h.drills.count == 6)
        #expect(Set(h.pages.map(\.id)).count == h.pages.count)
        for form in h.forms.forms {
            let ids = form.sections.flatMap(\.fields).map(\.id)
            #expect(Set(ids).count == ids.count, "\(form.id) repeats a field id")
        }
        let da4856 = try #require(h.forms.forms.first { $0.id == "da4856" })
        #expect(Set(["purpose", "keypoints", "plan", "leaderresp", "name", "rank", "date"]).isSubset(of: da4856.sections.flatMap(\.fields).map(\.id)))
    }

    @Test func everyPublicationOpensAndCanBeSearched() throws {
        let index = try JSONDecoder().decode([Publication].self, from: Data(contentsOf: generated.appending(path: "library-index.json")))
        #expect(index.count == 19)
        for p in index {
            let text = try PublicationText.load(from: generated.appending(path: "library-\(p.id).json"))
            #expect(text.pages.count == p.pageCount)
        }
        let leadership = try PublicationText.load(from: generated.appending(path: "library-adp-6-22.json"))
        let hits = leadership.search("LEADERSHIP")
        #expect(!hits.isEmpty && hits.allSatisfy { !leadership.contentsPages.contains($0.page) })
        #expect(leadership.search("a").isEmpty)
    }

    @Test func searchResultsShowWholeWords() {
        let page = "alphabet " + String(repeating: "wording ", count: 20) + "the leader " + String(repeating: "following ", count: 20)
        let hit = PublicationText(pages: [page, "leader"], contentsPages: [], sections: []).search("leader")
        #expect(hit.count == 2)
        #expect(hit[0].before.hasPrefix("wording ") && hit[0].before.hasSuffix("the "))
        #expect(hit[0].after.hasSuffix(" following"))
        #expect(hit[1].before.isEmpty && hit[1].after.isEmpty)
    }

    @Test func counselingPlaceholdersAreAllFilled() throws {
        var names = CounselingNames()
        names.rank = "SPC"; names.name = "Rivera"
        let topics = try handbook().counseling.topics
        for line in topics.flatMap({ $0.purpose + $0.keyPoints + $0.plan + $0.leader }) {
            // Lower-case braces, like "{failed to / did}", are choices the leader makes while editing.
            #expect(names.fill(line.text).firstMatch(of: /\{[A-Z]+\}/) == nil, "\(line.text)")
        }
    }
}

@Suite struct ToolDataTests {
    @Test func aFileSavedByTheFirstVersionStillOpens() throws {
        let old = #"{"schema":1,"reviews":{},"attempts":[],"streak":{"lastActive":"","count":0,"longestCount":0},"gradedByDay":{},"mosOptIn":[]}"#
        #expect(try JSONDecoder().decode(StudyProgress.self, from: Data(old.utf8)).tools == nil)
        #expect(try JSONDecoder().decode(ToolData.self, from: Data("{}".utf8)) == ToolData())
    }

    @Test func theNewerDraftWinsWhenCopiesMeet() {
        var mine = StudyProgress(), theirs = StudyProgress()
        let old = FormDraft(id: "d", formID: "da31", title: "Leave", edited: Date(timeIntervalSince1970: 1), values: ["a": "old"])
        var new = old
        new.edited = Date(timeIntervalSince1970: 2); new.values = ["a": "new"]
        mine.tools = ToolData(); mine.tools!.save(new); mine.tools!.quizBest = ["x": 80]
        theirs.tools = ToolData(); theirs.tools!.save(old); theirs.tools!.quizBest = ["x": 60, "y": 40]
        _ = mine.merge(theirs)
        #expect(mine.tools?.drafts == [new])
        #expect(mine.tools?.quizBest == ["x": 80, "y": 40])
    }

    @Test func aDraftPrintsOnlyWhatWasFilledIn() throws {
        let form = try #require(try handbook().forms.forms.first { $0.id == "da4856" })
        let text = FormDraft(formID: form.id, title: "", edited: .now, values: ["purpose": "Late to formation", "plan": "  "]).text(for: form)
        #expect(text.contains("Late to formation") && !text.contains("Plan of Action"))
    }
}
