import Foundation

public struct FormShelf: Decodable, Sendable {
    public struct Category: Decodable, Identifiable, Sendable { public var id: String; public var title: String }
    public struct Phrases: Decodable, Identifiable, Sendable {
        public struct Phrase: Decodable, Sendable { public var title: String; public var text: String }
        public var id: String
        public var title: String
        public var note: String?
        public var items: [Phrase]
    }
    public struct Table: Decodable, Identifiable, Sendable {
        public struct Row: Decodable, Sendable { public var key: String; public var value: String }
        public var id: String
        public var title: String
        public var rows: [Row]
    }
    public var disclaimer: String
    public var categories: [Category]
    public var forms: [ArmyForm]
    public var phrases: [Phrases]
    public var tables: [Table]
}

public struct ArmyForm: Decodable, Identifiable, Sendable {
    public struct Field: Decodable, Identifiable, Sendable {
        public enum Kind: String, Decodable, Sendable { case text, long, bullets, date, select, `static` }
        public var id: String
        public var label: String
        public var kind: Kind
        public var example: String?
        public var guide: String?
        public var options: [String]?
        public var maxLines: Int?
        public var maxCharacters: Int?
    }
    public struct Section: Decodable, Sendable { public var title: String; public var fields: [Field] }
    public struct Check: Decodable, Sendable { public var question: String; public var answer: String }
    public struct Use: Decodable, Sendable {
        public var title: String
        public var situation: String
        public var action: String
        public var rarity: String
        public var sources: [Source]
    }
    public var id: String
    public var number: String
    public var title: String
    public var category: String
    public var edition: String?
    public var purpose: String?
    public var who: String?
    public var when: String?
    public var reference: String?
    public var sources: [Source]
    public var checks: [Check]?
    public var uses: [Use]?
    public var libraries: [String]?
    public var tables: [String]?
    public var sections: [Section]
}

/// A form the Soldier is filling in. Kept on the phone until it is deleted.
public struct FormDraft: Codable, Equatable, Identifiable, Sendable {
    public var id: String
    public var formID: String
    public var title: String
    public var edited: Date
    public var values: [String: String]

    public init(id: String = UUID().uuidString, formID: String, title: String, edited: Date, values: [String: String] = [:]) {
        self.id = id; self.formID = formID; self.title = title; self.edited = edited; self.values = values
    }

    /// The draft as plain text, in the form's own order. Empty fields are left out.
    public func text(for form: ArmyForm) -> String {
        var out = ["\(form.number): \(form.title)", "Working copy, not the official form"]
        for section in form.sections {
            let filled = section.fields.compactMap { f in
                values[f.id].flatMap { v in v.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? nil : "\(f.label)\n\(v)" }
            }
            if !filled.isEmpty { out.append(section.title.uppercased() + "\n\n" + filled.joined(separator: "\n\n")) }
        }
        return out.joined(separator: "\n\n")
    }
}

public struct CounselingShelf: Decodable, Sendable {
    public struct Example: Decodable, Identifiable, Sendable {
        public var id: String
        public var title: String
        public var category: String
        public var purpose: String?
        public var keyPoints: String?
        public var plan: String?
        public var leader: String?
        public var remarks: String?
        public var sources: [Source]
    }
    public struct Line: Decodable, Hashable, Sendable {
        public var text: String
        public var tier: String
        public var sources: [Source]
    }
    public struct Topic: Decodable, Identifiable, Sendable {
        public var name: String
        public var purpose: [Line]
        public var keyPoints: [Line]
        public var plan: [Line]
        public var leader: [Line]
        public var id: String { name }
    }
    public var disclaimer: String
    public var tiers: [String]
    public var examples: [Example]
    public var topics: [Topic]
}

/// Fills the {RANK} {NAME} placeholders in the counseling lines.
public struct CounselingNames: Equatable, Sendable {
    public enum Pronoun: String, CaseIterable, Identifiable, Sendable {
        case they, he, she
        public var id: String { rawValue }
    }
    public var rank = ""
    public var name = ""
    public var unit = ""
    public var date = ""
    public var pronoun = Pronoun.they
    public init() {}

    public func fill(_ text: String) -> String {
        let words: (String, String, String) = switch pronoun {
        case .they: ("they", "their", "them")
        case .he: ("he", "his", "him")
        case .she: ("she", "her", "her")
        }
        let pairs = [("{RANK}", rank.isEmpty ? "[rank]" : rank), ("{NAME}", name.isEmpty ? "[name]" : name), ("{UNIT}", unit.isEmpty ? "[unit]" : unit),
                     ("{DATE}", date.isEmpty ? "[date]" : date), ("{THEY}", words.0), ("{THEIR}", words.1), ("{THEM}", words.2)]
        return pairs.reduce(text) { $0.replacingOccurrences(of: $1.0, with: $1.1) }
    }
}
