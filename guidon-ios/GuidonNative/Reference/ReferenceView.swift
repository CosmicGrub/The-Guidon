import GuidonCore
import SwiftUI

struct ReferenceView: View {
    @Environment(AppModel.self) private var model
    @State private var query = ""
    @State private var results: [SearchIndex.Entry] = []

    var body: some View {
        NavigationStack {
            List {
                if let content = model.content {
                    if query.trimmingCharacters(in: .whitespaces).isEmpty { shelves(content) } else { found(content) }
                }
            }
            .paperBackground()
            .navigationTitle("Reference")
            .searchable(text: $query, prompt: "Search doctrine, terms, cards")
            .overlay { if model.content == nil { ProgressView() } }
            .task(id: query) {
                guard let index = model.search else { return }
                let query = query
                // Off the main thread, so typing never waits for the search.
                let hits = await Task.detached(priority: .userInitiated) { index.search(query) }.value
                if !Task.isCancelled { results = hits }
            }
        }
    }

    private func shelves(_ content: StudyContent) -> some View {
        Section {
            NavigationLink { CourseList(courses: content.courses) } label: { shelf("Lessons", "graduationcap", content.courses.reduce(0) { $0 + $1.lessons.count }) }
            NavigationLink { LibraryView() } label: { shelf("Army publications", "building.columns", 19) }
            NavigationLink { DoctrineList(entries: content.doctrine) } label: { shelf("Doctrine", "text.book.closed", content.doctrine.count) }
            NavigationLink { CreedList(creeds: content.creeds) } label: { shelf("Creeds and mottos", "quote.opening", content.creeds.count) }
            NavigationLink { TermList(terms: content.terms) } label: { shelf("Acronyms and terms", "character.book.closed", content.terms.count) }
        }
        .listRowBackground(Theme.panel)
    }

    private func shelf(_ title: String, _ symbol: String, _ count: Int) -> some View {
        LabeledContent { Text(count, format: .number) } label: { Label(title, systemImage: symbol) }.padding(.vertical, 6)
    }

    @ViewBuilder private func found(_ content: StudyContent) -> some View {
        if results.isEmpty { Text("Nothing matches \u{201C}\(query)\u{201D}.").foregroundStyle(Theme.secondary).listRowBackground(Theme.panel) }
        ForEach(results, id: \.self) { entry in
            Group {
                switch entry.kind {
                case .doctrine: if let d = content.doctrine.first(where: { $0.id == entry.id }) { NavigationLink { DoctrineDetail(entry: d) } label: { hit(entry, "Doctrine") } }
                case .lesson: if let l = content.courses.lazy.flatMap(\.lessons).first(where: { $0.id == entry.id }) { NavigationLink { LessonView(lesson: l) } label: { hit(entry, "Lesson") } }
                case .creed: if let c = content.creeds.first(where: { $0.id == entry.id }) { NavigationLink { CreedDetail(creed: c) } label: { hit(entry, "Creed") } }
                case .card: if let c = content.cards.first(where: { $0.id == entry.id }) { NavigationLink { CardDetail(card: c) } label: { hit(entry, "Board card") } }
                case .term: hit(entry, "Term")
                }
            }
            .listRowBackground(Theme.panel)
        }
    }

    private func hit(_ entry: SearchIndex.Entry, _ kind: String) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(entry.title).font(.headline)
            Text(entry.detail).font(.subheadline).foregroundStyle(Theme.secondary).lineLimit(entry.kind == .term ? nil : 2)
            Text(kind).font(.caption).foregroundStyle(.tint)
        }
        .padding(.vertical, 4)
    }
}

// MARK: Doctrine

private struct DoctrineList: View {
    let entries: [DoctrineEntry]
    private var topics: [(String, [DoctrineEntry])] {
        Dictionary(grouping: entries, by: \.topic).sorted { $0.key.localizedStandardCompare($1.key) == .orderedAscending }.map { ($0.key, $0.value) }
    }

    var body: some View {
        List {
            ForEach(topics, id: \.0) { topic, entries in
                Section(topic) {
                    ForEach(entries) { entry in NavigationLink(entry.title) { DoctrineDetail(entry: entry) } }
                }
                .listRowBackground(Theme.panel)
            }
        }
        .paperBackground().navigationTitle("Doctrine")
    }
}

struct ReadingPage<Content: View>: View {
    let title: String
    @ViewBuilder var content: Content

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                Text(title).font(.system(.title, design: .serif, weight: .bold))
                content
            }
            .frame(maxWidth: 680, alignment: .leading)
            .frame(maxWidth: .infinity)
            .padding()
        }
        .paperBackground()
        .navigationBarTitleDisplayMode(.inline)
        .textSelection(.enabled)
    }
}

struct DoctrineDetail: View {
    let entry: DoctrineEntry

    var body: some View {
        ReadingPage(title: entry.title) {
            if entry.confidence == "in_transition" {
                Label("This policy is changing. Check the current publication before you rely on it.", systemImage: "exclamationmark.triangle").font(.subheadline).foregroundStyle(Theme.caution)
            } else if entry.confidence == "community" {
                Label("Board-prep guidance, not official doctrine.", systemImage: "person.2").font(.subheadline).foregroundStyle(Theme.secondary)
            }
            Text(entry.body)
            if let points = entry.keyPoints { BulletList(items: points) }
            SourceList(sources: entry.sources)
        }
    }
}

private struct CardDetail: View {
    let card: Card

    var body: some View {
        ReadingPage(title: card.question) {
            Text(card.boardAnswer ?? card.answer)
            if let points = card.keyPoints { BulletList(items: points) }
            SourceList(sources: card.sources)
        }
    }
}

// MARK: Creeds and terms

private struct CreedList: View {
    let creeds: [Creed]

    var body: some View {
        List(creeds) { creed in
            NavigationLink(creed.title) { CreedDetail(creed: creed) }.listRowBackground(Theme.panel)
        }
        .paperBackground().navigationTitle("Creeds and mottos")
    }
}

private struct CreedDetail: View {
    let creed: Creed

    var body: some View {
        ReadingPage(title: creed.title) {
            Text(creed.fullText).font(.system(.title3, design: .serif)).lineSpacing(6)
            if let history = creed.history { Text(history).foregroundStyle(Theme.secondary) }
            SourceList(sources: creed.sources)
        }
    }
}

private struct TermList: View {
    let terms: [Term]
    @State private var query = ""

    var body: some View {
        let shown = query.isEmpty ? terms : terms.filter { $0.term.localizedStandardContains(query) || $0.definition.localizedStandardContains(query) }
        List {
            ForEach(Array(shown.enumerated()), id: \.offset) { _, term in
                VStack(alignment: .leading, spacing: 2) {
                    Text(term.term).font(.headline)
                    Text(term.definition).foregroundStyle(Theme.secondary)
                }
                .accessibilityElement(children: .combine)
                .listRowBackground(Theme.panel)
            }
        }
        .paperBackground()
        .navigationTitle("Acronyms and terms")
        .searchable(text: $query, prompt: "Find a term")
    }
}

// MARK: Lessons

private struct CourseList: View {
    let courses: [Course]

    var body: some View {
        List {
            ForEach(courses) { course in
                NavigationLink {
                    List(course.lessons) { lesson in
                        NavigationLink(lesson.title) { LessonView(lesson: lesson) }.listRowBackground(Theme.panel)
                    }
                    .paperBackground().navigationTitle(course.title)
                } label: {
                    VStack(alignment: .leading, spacing: 4) {
                        Text(course.title).font(.headline)
                        Text(course.summary).font(.subheadline).foregroundStyle(Theme.secondary)
                    }
                    .padding(.vertical, 4)
                }
                .listRowBackground(Theme.panel)
            }
        }
        .paperBackground().navigationTitle("Lessons")
    }
}

struct LessonView: View {
    let lesson: Lesson
    @State private var depth = 0
    @State private var showsCheck = false
    @State private var picked: Int?

    private var depths: [(name: String, text: String)] {
        [("Plain", lesson.depths.plain), ("Basic", lesson.depths.basic), ("Working", lesson.depths.working), ("By the Book", lesson.depths.byTheBook)]
            .compactMap { name, text in text.map { (name, $0) } }
    }

    var body: some View {
        ReadingPage(title: lesson.title) {
            if let body = lesson.body { Text(body) }
            if depths.count > 1 {
                Picker("Depth", selection: $depth) {
                    ForEach(depths.indices, id: \.self) { Text(depths[$0].name).tag($0) }
                }
                .pickerStyle(.segmented)
            }
            if depths.indices.contains(depth) { Text(depths[depth].text).font(.system(.title3, design: .serif)).lineSpacing(4) }
            if let points = lesson.keyPoints { BulletList(items: points) }
            if let check = lesson.check {
                Panel {
                    VStack(alignment: .leading, spacing: 12) {
                        Text(check.question).font(.headline)
                        if showsCheck { Text(check.answer) } else { Button("Show answer") { withAnimation { showsCheck = true } }.frame(minHeight: 44) }
                    }
                }
            }
            if let quiz = lesson.quiz { quizPanel(quiz) }
            SourceList(sources: lesson.sources)
        }
    }

    private func quizPanel(_ quiz: Lesson.Quiz) -> some View {
        Panel {
            VStack(alignment: .leading, spacing: 12) {
                Text(quiz.question).font(.headline)
                ForEach(quiz.options.indices, id: \.self) { i in
                    let isAnswer = picked != nil && i == quiz.correct
                    let isMiss = picked == i && i != quiz.correct
                    Button { withAnimation { picked = i } } label: {
                        HStack {
                            Text(quiz.options[i]).multilineTextAlignment(.leading)
                            Spacer()
                            if isAnswer { Image(systemName: "checkmark").accessibilityLabel("Correct answer") }
                            if isMiss { Image(systemName: "xmark").accessibilityLabel("Your answer, incorrect") }
                        }
                        .padding(12)
                        .frame(minHeight: 48)
                        .foregroundStyle(isAnswer ? AnyShapeStyle(Theme.good) : isMiss ? AnyShapeStyle(Theme.bad) : AnyShapeStyle(.primary))
                        .background(Theme.background, in: .rect(cornerRadius: 12))
                    }
                    .buttonStyle(.plain)
                    .disabled(picked != nil)
                }
                if picked != nil, let why = quiz.explanation { Text(why).font(.subheadline) }
            }
        }
    }
}
