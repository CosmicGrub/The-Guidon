import GuidonCore
import SwiftUI

struct BoardView: View {
    @Environment(AppModel.self) private var model
    @State private var pool = DrillRequest.Pool.all
    @State private var level: CardLevel?
    @State private var drill: DrillRequest?
    @State private var filterText = ""

    private struct Topic: Identifiable {
        var name: String
        var total: Int
        var known: Int
        var id: String { name }
    }

    var body: some View {
        let now = Date.now
        let request = DrillRequest(pool: pool, level: level)
        let matching = model.cards.filter { request.matches($0, state: model.progress.reviews[$0.id], now: now) }
        let topics = self.topics(matching)
        NavigationStack {
            List {
                Section {
                    Picker("Cards", selection: $pool) {
                        Text("All").tag(DrillRequest.Pool.all)
                        Text("Due").tag(DrillRequest.Pool.due)
                        Text("Starred").tag(DrillRequest.Pool.starred)
                        Text("Struggling").tag(DrillRequest.Pool.struggling)
                    }
                    .pickerStyle(.segmented)
                    Picker("Level", selection: $level) {
                        Text("Any level").tag(CardLevel?.none)
                        ForEach(CardLevel.allCases) { Text($0.title).tag(CardLevel?.some($0)) }
                    }
                    Button("Study \(matching.count) cards, mixed") { drill = request }
                        .buttonStyle(PrimaryButtonStyle())
                        .disabled(matching.isEmpty)
                        .accessibilityIdentifier("startDrill")
                }
                .listRowBackground(Theme.panel)

                if filterText.isEmpty {
                    Section("Other ways to practice") {
                        NavigationLink { QuizSetup() } label: { mode("Quiz", "Four choices, one right answer", "checklist") }
                        NavigationLink { RapidFireSetup() } label: { mode("Rapid Fire", "Beat the clock, alone or with others", "bolt") }
                        NavigationLink { MockBoardSetup() } label: { mode("Mock Board", "Report in, answer aloud, get a review", "person.3") }
                        NavigationLink { RoomJoin() } label: { mode("Study Rooms", "Join a room on the same Wi-Fi", "wifi") }
                    }
                    .listRowBackground(Theme.panel)
                }

                Section("Topics") {
                    if topics.isEmpty { Text(emptyMessage).foregroundStyle(Theme.secondary) }
                    ForEach(topics) { topic in
                        Button {
                            var r = request
                            r.category = topic.name
                            drill = r
                        } label: { row(topic) }
                    }
                }
                .listRowBackground(Theme.panel)
            }
            .paperBackground()
            .navigationTitle("Board Drill")
            .searchable(text: $filterText, prompt: "Find a topic")
            .fullScreenCover(item: $drill) { DrillView(request: $0) }
            .overlay { if model.content == nil { ProgressView() } }
        }
    }

    private func mode(_ title: String, _ detail: String, _ symbol: String) -> some View {
        Label {
            VStack(alignment: .leading, spacing: 2) {
                Text(title).font(.headline)
                Text(detail).font(.subheadline).foregroundStyle(Theme.secondary)
            }
        } icon: { Image(systemName: symbol).foregroundStyle(.tint) }
        .padding(.vertical, 4)
    }

    private var emptyMessage: String {
        if !filterText.isEmpty { return "No topic matches \u{201C}\(filterText)\u{201D}." }
        switch pool {
        case .all: return "No cards at this level."
        case .due: return "Nothing is due right now."
        case .starred: return "Star a card while you study and it shows up here."
        case .struggling: return "Cards you miss four times or more show up here."
        }
    }

    private func topics(_ cards: [Card]) -> [Topic] {
        Dictionary(grouping: cards, by: \.category)
            .map { name, cards in
                Topic(name: name, total: cards.count, known: cards.count { model.progress.reviews[$0.id]?.isMastered ?? false })
            }
            .filter { filterText.isEmpty || $0.name.localizedStandardContains(filterText) }
            .sorted { $0.name.localizedStandardCompare($1.name) == .orderedAscending }
    }

    private func row(_ topic: Topic) -> some View {
        HStack(spacing: 12) {
            VStack(alignment: .leading, spacing: 6) {
                Text(topic.name).foregroundStyle(Color.primary)
                ProgressView(value: Double(topic.known), total: Double(topic.total))
            }
            Text("\(topic.known)/\(topic.total)").font(.subheadline.monospacedDigit()).foregroundStyle(Theme.secondary)
        }
        .padding(.vertical, 4)
        .contentShape(.rect)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(topic.name), \(topic.known) of \(topic.total) known")
        .accessibilityAddTraits(.isButton)
    }
}
