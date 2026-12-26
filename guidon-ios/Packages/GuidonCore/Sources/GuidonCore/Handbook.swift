import Foundation

/// Everything outside the study bank, written by `tools/export-reference.mjs`.
public struct Handbook: Decodable, Sendable {
    public var pages: [Page]
    public var promotion: PromotionRules
    public var aft: FitnessTables
    public var forms: FormShelf
    public var counseling: CounselingShelf
    public var drills: [PRTDrill]
    public var mockBoard: MockBoardGuide
    public var records: [RecordsGroup]
    public var career: CareerShelf

    public static func load(from url: URL) throws -> Handbook {
        try JSONDecoder().decode(Handbook.self, from: Data(contentsOf: url))
    }

    public struct Page: Decodable, Identifiable, Sendable {
        public enum Shelf: String, Decodable, Sendable { case money, health, transition, career, leading, fitness }
        public var id: String
        public var shelf: Shelf
        public var title: String
        public var summary: String
        public var warning: String?
        public var sections: [Section]
    }
    public struct Section: Decodable, Sendable {
        public var title: String?
        public var blocks: [Block]
    }
    public struct Block: Decodable, Sendable {
        public enum Kind: String, Decodable, Sendable { case text, note, warning, bullets, item, copy, sources }
        public var kind: Kind
        public var title: String?
        public var text: String?
        public var detail: String?
        public var items: [String]?
        public var url: URL?
        public var sources: [Source]?
    }
    public struct RecordsGroup: Decodable, Sendable {
        public struct Check: Decodable, Identifiable, Sendable { public var id: String; public var text: String }
        public var title: String
        public var why: String
        public var items: [Check]
    }
}

public struct PRTDrill: Decodable, Identifiable, Sendable {
    public struct Exercise: Decodable, Identifiable, Sendable {
        public var id: String
        public var title: String
        public var counts: Int?
        public var start: String
        public var movement: String
        public var isUnverified: Bool
        public var sources: [Source]
    }
    public var id: String
    public var title: String
    public var short: String
    public var purpose: String
    public var cadence: String?
    public var repetitions: String?
    public var exercises: [Exercise]
}

public struct CareerShelf: Decodable, Sendable {
    public struct Field: Decodable, Identifiable, Sendable {
        public var id: String
        public var title: String
        public var certifications: [String]?
    }
    public struct Job: Decodable, Identifiable, Sendable {
        public var code: String
        public var title: String
        public var field: String
        public var lineScore: String?
        public var fitness: String?
        public var notes: String?
        public var status: String
        public var id: String { code }

        /// A few words for the list, nil when there is nothing unusual.
        public var statusText: String? {
            switch status {
            case "shortage": "Short"
            case "overstrength": "Over strength"
            case "application": "By application"
            case "retired": "No longer used"
            default: nil
            }
        }
    }
    public var disclaimer: String
    public var asOf: String
    public var fields: [Field]
    public var jobs: [Job]
}
