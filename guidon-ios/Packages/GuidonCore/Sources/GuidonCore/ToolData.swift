import Foundation

/// What the Soldier has entered into the tools: scores, checklists and form
/// drafts. Every field is optional on disk, so a file saved by an older version
/// always opens.
public struct ToolData: Codable, Equatable, Sendable {
    public struct BoardRun: Codable, Equatable, Identifiable, Sendable {
        public var id: String
        public var date: Date
        public var overall: Int
        public var knowledge: Int

        public init(id: String = UUID().uuidString, date: Date, overall: Int, knowledge: Int) {
            self.id = id; self.date = date; self.overall = overall; self.knowledge = knowledge
        }
    }

    /// Best quiz percentage by topic and level.
    public var quizBest: [String: Int] = [:]
    /// Mock boards, oldest first. Only the latest twenty are kept.
    public var boards: [BoardRun] = []
    public var fitness: FitnessEntry?
    public var promotion: PromotionEntry?
    /// Records checks already confirmed.
    public var recordsDone: Set<String> = []
    public var drafts: [FormDraft] = []

    public init() {}

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        quizBest = try c.decodeIfPresent([String: Int].self, forKey: .quizBest) ?? [:]
        boards = try c.decodeIfPresent([BoardRun].self, forKey: .boards) ?? []
        fitness = try c.decodeIfPresent(FitnessEntry.self, forKey: .fitness)
        promotion = try c.decodeIfPresent(PromotionEntry.self, forKey: .promotion)
        recordsDone = try c.decodeIfPresent(Set<String>.self, forKey: .recordsDone) ?? []
        drafts = try c.decodeIfPresent([FormDraft].self, forKey: .drafts) ?? []
    }

    public mutating func add(_ run: BoardRun) {
        boards = Array((boards + [run]).sorted { $0.date < $1.date }.suffix(20))
    }

    /// Saves a draft in place, or as a new one.
    public mutating func save(_ draft: FormDraft) {
        if let i = drafts.firstIndex(where: { $0.id == draft.id }) { drafts[i] = draft } else { drafts.append(draft) }
    }

    mutating func merge(_ other: ToolData) {
        quizBest.merge(other.quizBest) { max($0, $1) }
        let have = Set(boards.map(\.id))
        for run in other.boards where !have.contains(run.id) { add(run) }
        fitness = fitness ?? other.fitness
        promotion = promotion ?? other.promotion
        recordsDone.formUnion(other.recordsDone)
        for draft in other.drafts {
            if let mine = drafts.first(where: { $0.id == draft.id }), mine.edited >= draft.edited { continue }
            save(draft)
        }
    }
}
