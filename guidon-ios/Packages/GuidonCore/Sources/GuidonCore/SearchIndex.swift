import Foundation

/// Search over everything in Reference, held in memory.
public struct SearchIndex: Sendable {
    public enum Kind: String, CaseIterable, Sendable { case doctrine, lesson, card, creed, term }

    public struct Entry: Hashable, Sendable {
        public var kind: Kind
        public var id: String
        public var title: String
        public var detail: String

        public init(kind: Kind, id: String, title: String, detail: String) {
            self.kind = kind; self.id = id; self.title = title; self.detail = detail
        }
    }

    private struct Row: Sendable { var entry: Entry; var title: String; var detail: String }
    private let rows: [Row]

    public init(entries: [Entry]) {
        rows = entries.map { Row(entry: $0, title: Self.fold($0.title), detail: Self.fold($0.detail)) }
    }

    public init(content: StudyContent, filter: ContentFilter) {
        var entries: [Entry] = content.doctrine.map { .init(kind: .doctrine, id: $0.id, title: $0.title, detail: $0.body) }
        entries += content.courses.flatMap(\.lessons).map { .init(kind: .lesson, id: $0.id, title: $0.title, detail: $0.depths.basic ?? $0.body ?? "") }
        entries += content.cards.filter { filter.allows(tiers: $0.tiers, mos: $0.mos) }.map { .init(kind: .card, id: $0.id, title: $0.question, detail: $0.answer) }
        entries += content.creeds.map { .init(kind: .creed, id: $0.id, title: $0.title, detail: $0.fullText) }
        entries += content.terms.enumerated().map { .init(kind: .term, id: String($0.offset), title: $0.element.term, detail: $0.element.definition) }
        self.init(entries: entries)
    }

    /// Every word must appear. Exact title, then title start, then title, then body.
    public func search(_ query: String, limit: Int = 80) -> [Entry] {
        let query = Self.fold(query).trimmingCharacters(in: .whitespacesAndNewlines)
        let words = query.split(separator: " ").map(String.init)
        guard !words.isEmpty else { return [] }
        var ranked: [(rank: Int, order: Int)] = []
        for (i, row) in rows.enumerated() where words.allSatisfy({ row.title.contains($0) || row.detail.contains($0) }) {
            let rank = row.title == query ? 0 : row.title.hasPrefix(query) ? 1 : words.allSatisfy(row.title.contains) ? 2 : 3
            ranked.append((rank, i))
        }
        ranked.sort { ($0.rank, $0.order) < ($1.rank, $1.order) }
        return ranked.prefix(limit).map { rows[$0.order].entry }
    }

    private static func fold(_ s: String) -> String {
        s.folding(options: [.caseInsensitive, .diacriticInsensitive], locale: nil).replacingOccurrences(of: "\u{2019}", with: "'")
    }
}
