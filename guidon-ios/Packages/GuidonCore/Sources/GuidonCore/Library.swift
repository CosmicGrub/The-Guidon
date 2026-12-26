import Foundation

public struct Publication: Decodable, Identifiable, Hashable, Sendable {
    public var id: String
    public var citation: String
    public var title: String
    public var note: String?
    public var pageCount: Int
}

/// The full text of one publication, page by page.
public struct PublicationText: Decodable, Sendable {
    public struct Hit: Identifiable, Equatable, Sendable {
        public var page: Int
        /// The words around the match, on one line.
        public var before: String
        public var match: String
        public var after: String
        public var id: Int { page }
    }

    public var pages: [String]
    /// Pages that are only a table of contents, left out of search.
    public var contentsPages: [Int]
    public var sections: [String]

    public static func load(from url: URL) throws -> PublicationText {
        try JSONDecoder().decode(PublicationText.self, from: Data(contentsOf: url))
    }

    /// The first match on each page, in page order.
    public func search(_ query: String, limit: Int = .max) -> [Hit] {
        let words = query.split(whereSeparator: \.isWhitespace)
        guard words.joined().count >= 2 else { return [] }
        let skip = Set(contentsPages)
        var hits: [Hit] = []
        for (i, page) in pages.enumerated() where !skip.contains(i) {
            guard hits.count < limit else { break }
            guard let r = page.range(of: words.joined(separator: " "), options: [.caseInsensitive, .diacriticInsensitive]) else { continue }
            let from = page.index(r.lowerBound, offsetBy: -60, limitedBy: page.startIndex) ?? page.startIndex
            let to = page.index(r.upperBound, offsetBy: 90, limitedBy: page.endIndex) ?? page.endIndex
            hits.append(Hit(page: i, before: Self.flat(Self.startingAtWord(page[from..<r.lowerBound], cut: from > page.startIndex)), match: String(page[r]), after: Self.flat(Self.endingAtWord(page[r.upperBound..<to], cut: to < page.endIndex))))
        }
        return hits
    }

    /// Where a contents entry starts in the text itself.
    public func page(ofSection title: String) -> Int? { search(title, limit: 1).first?.page }

    private static func startingAtWord(_ s: Substring, cut: Bool) -> Substring {
        guard cut, let space = s.firstIndex(where: \.isWhitespace) else { return s }
        return s[s.index(after: space)...]
    }

    private static func endingAtWord(_ s: Substring, cut: Bool) -> Substring {
        guard cut, let space = s.lastIndex(where: \.isWhitespace) else { return s }
        return s[..<space]
    }

    private static func flat(_ s: Substring) -> String { s.map { $0.isWhitespace ? " " : String($0) }.joined() }
}
