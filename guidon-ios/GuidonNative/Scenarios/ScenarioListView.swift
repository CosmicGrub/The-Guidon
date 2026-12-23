import GuidonCore
import SwiftUI

struct ScenarioListView: View {
    @Environment(AppModel.self) private var model
    @State private var query = ""
    @State private var difficulty: String?
    @State private var playing: Scenario?

    var body: some View {
        let all = model.scenarios
        let shown = all.filter { s in
            (difficulty == nil || s.difficulty == difficulty) &&
                (query.isEmpty || s.title.localizedStandardContains(query) || (s.summary ?? "").localizedStandardContains(query))
        }
        let best = bestResults
        NavigationStack {
            List(shown) { scenario in
                Button { playing = scenario } label: { row(scenario, best: best[scenario.id]) }
                    .listRowBackground(Theme.panel)
            }
            .paperBackground()
            .navigationTitle("Scenarios")
            .searchable(text: $query, prompt: "Find a scenario")
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Menu("Difficulty", systemImage: difficulty == nil ? "line.3.horizontal.decrease.circle" : "line.3.horizontal.decrease.circle.fill") {
                        Picker("Difficulty", selection: $difficulty) {
                            Text("Any difficulty").tag(String?.none)
                            ForEach(Set(all.map(\.difficulty)).sorted(), id: \.self) { Text($0).tag(String?.some($0)) }
                        }
                    }
                }
            }
            .overlay {
                if model.content == nil { ProgressView() } else if shown.isEmpty { ContentUnavailableView("No scenarios match", systemImage: "magnifyingglass") }
            }
            .fullScreenCover(item: $playing) { ScenarioPlayer(scenario: $0) }
        }
    }

    /// The best result so far, in words that fit the kind of scenario.
    private var bestResults: [String: String] {
        Dictionary(grouping: model.progress.attempts, by: \.scenarioID).mapValues { attempts in
            if let percent = attempts.compactMap(\.percent).max() { return "Best \(percent)%" }
            return "Best \(ScenarioRun.letterGrade(for: attempts.map(\.total).max() ?? 0))"
        }
    }

    private func row(_ s: Scenario, best: String?) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(s.title).font(.headline).foregroundStyle(.primary)
            if let summary = s.summary { Text(summary).font(.subheadline).foregroundStyle(Theme.secondary).lineLimit(3) }
            HStack(spacing: 14) {
                Text(s.difficulty)
                if let minutes = s.estMinutes { Text("\(Int(minutes.rounded(.up))) min") }
                if let best { Label(best, systemImage: "checkmark").foregroundStyle(Theme.good) }
            }
            .font(.footnote).foregroundStyle(Theme.secondary)
        }
        .padding(.vertical, 6)
        .frame(maxWidth: .infinity, alignment: .leading)
        .contentShape(.rect)
    }
}
