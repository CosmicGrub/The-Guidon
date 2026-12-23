import Foundation

/// The bundled study content, written by `tools/export-content.mjs`.
public struct StudyContent: Decodable, Sendable {
    public var webVersion: String
    public var fingerprint: String
    public var cards: [Card]
    public var scenarios: [Scenario]
    public var doctrine: [DoctrineEntry]
    public var courses: [Course]
    public var terms: [Term]
    public var creeds: [Creed]
    public var mosDecks: [MOSDeck]

    public static func load(from url: URL) throws -> StudyContent {
        try JSONDecoder().decode(StudyContent.self, from: Data(contentsOf: url))
    }
}

public struct Source: Decodable, Hashable, Sendable {
    public var pub: String
    public var edition: String?
    public var para: String?
    public var quoteKind: String?

    public var citation: String {
        guard let para else { return pub }
        // Some records already spell out "Ch 2" or "Fig 1-3"; only bare numbers take "para".
        return para.first?.isNumber == true ? "\(pub), para \(para)" : "\(pub), \(para)"
    }
}

public struct Card: Decodable, Identifiable, Hashable, Sendable {
    public var id: String
    public var category: String
    public var question: String
    public var answer: String
    public var boardAnswer: String?
    public var acceptableAnswer: String?
    public var concept: String?
    public var keyPoints: [String]?
    public var difficulty: String
    public var pillar: String?
    public var tiers: [String]?
    public var mos: [String]?
    public var sources: [Source]

    public static func == (a: Card, b: Card) -> Bool { a.id == b.id }
    public func hash(into hasher: inout Hasher) { hasher.combine(id) }

    public var level: CardLevel { CardLevel(raw: difficulty) }
}

public enum CardLevel: String, CaseIterable, Sendable, Identifiable {
    case beginner, intermediate, expert
    public var id: String { rawValue }

    /// Later content batches tagged cards basic/advanced; the web app treats them as the same levels.
    init(raw: String) {
        switch raw.lowercased() {
        case "beginner", "basic": self = .beginner
        case "expert", "advanced": self = .expert
        default: self = .intermediate
        }
    }

    public var title: String {
        switch self {
        case .beginner: "Beginner"
        case .intermediate: "Intermediate"
        case .expert: "Expert"
        }
    }
}

public struct DoctrineEntry: Decodable, Identifiable, Sendable {
    public var id: String
    public var topic: String
    public var title: String
    public var body: String
    public var keyPoints: [String]?
    public var confidence: String
    public var tiers: [String]?
    public var sources: [Source]
}

public struct Course: Decodable, Identifiable, Sendable {
    public var id: String
    public var title: String
    public var summary: String
    public var lessons: [Lesson]
}

public struct Lesson: Decodable, Identifiable, Sendable {
    public struct Depths: Decodable, Sendable {
        public var plain: String?
        public var basic: String?
        public var working: String?
        public var byTheBook: String?
    }
    public struct Check: Decodable, Sendable {
        public var question: String
        public var answer: String
    }
    public struct Quiz: Decodable, Sendable {
        public var question: String
        public var options: [String]
        public var correct: Int
        public var explanation: String?
    }
    public var id: String
    public var title: String
    public var estMinutes: Int?
    public var body: String?
    public var keyPoints: [String]?
    public var depths: Depths
    public var check: Check?
    public var quiz: Quiz?
    public var sources: [Source]
}

public struct Term: Decodable, Hashable, Sendable {
    public var term: String
    public var definition: String
}

public struct Creed: Decodable, Identifiable, Sendable {
    public var id: String
    public var title: String
    public var kind: String
    public var group: String
    public var motto: String?
    public var fullText: String
    public var history: String?
    public var coreTenets: [String]?
    public var sources: [Source]
}

public struct MOSDeck: Decodable, Identifiable, Hashable, Sendable {
    public var code: String
    public var label: String
    public var id: String { code }
}

/// Which content a Soldier sees. Same two rules as the web app: rank narrows,
/// and MOS-tagged content stays hidden until that MOS is switched on.
public struct ContentFilter: Equatable, Sendable {
    public var tier: String?
    public var activeMOS: Set<String>

    public init(tier: String? = nil, activeMOS: Set<String> = []) {
        self.tier = tier
        self.activeMOS = activeMOS
    }

    public func allows(tiers: [String]?, mos: [String]?) -> Bool {
        if let tier, let tiers, !tiers.contains(tier) { return false }
        if let mos, !mos.isEmpty { return mos.contains { activeMOS.contains(Self.normalize($0)) } }
        return true
    }

    /// "92a", "92-A" and " 92A " are all "92A".
    public static func normalize(_ code: String) -> String {
        String(code.uppercased().filter { $0.isASCII && ($0.isLetter || $0.isNumber) })
    }
}
