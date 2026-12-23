import GuidonCore
import SwiftUI

struct TodayView: View {
    @Environment(AppModel.self) private var model
    @Binding var tab: RootView.Tab
    @State private var drill: DrillRequest?
    @State private var showsSettings = false

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 16) {
                    if model.content == nil {
                        ProgressView("Opening your study material").frame(maxWidth: .infinity, minHeight: 240)
                    } else {
                        studyPanel
                        WeekPanel(progress: model.progress)
                        boardPanel
                        if let last = model.progress.attempts.last { lastScenario(last) }
                    }
                }
                .padding()
            }
            .paperBackground()
            .navigationTitle("Today")
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button("Settings", systemImage: "gearshape") { showsSettings = true }
                }
            }
            .sheet(isPresented: $showsSettings) { SettingsView() }
            .fullScreenCover(item: $drill) { DrillView(request: $0) }
        }
    }

    private var studyPanel: some View {
        let due = model.dueCount()
        let request = due > 0 ? DrillRequest(pool: .due, limit: 20) : DrillRequest(limit: 12)
        return Panel {
            VStack(alignment: .leading, spacing: 14) {
                if due > 0 {
                    Text(due, format: .number).font(.system(size: 64, weight: .bold, design: .serif)).foregroundStyle(.tint)
                    Text(due == 1 ? "card is ready to review" : "cards are ready to review").font(.title3)
                } else {
                    Text(model.progress.reviews.isEmpty ? "Start with twelve cards" : "You're caught up")
                        .font(.system(.largeTitle, design: .serif, weight: .bold))
                    Text(model.progress.reviews.isEmpty ? "Answer out loud, flip the card, then say how well you knew it." : "Nothing is due. Twelve more cards will keep you moving.")
                        .foregroundStyle(Theme.secondary)
                }
                Button(due > 0 ? "Review now" : "Study 12 cards") { drill = request }
                    .buttonStyle(PrimaryButtonStyle())
                    .accessibilityIdentifier("startStudy")
            }
        }
    }

    @ViewBuilder private var boardPanel: some View {
        if let days = model.progress.daysUntilBoard(from: .now), days >= 0 {
            Panel {
                Label {
                    Text(days == 0 ? "Your board is today" : days == 1 ? "1 day until your board" : "\(days) days until your board").font(.headline)
                } icon: { Image(systemName: "calendar").foregroundStyle(.tint) }
            }
        } else {
            Button { showsSettings = true } label: {
                Panel { Label("Set your board date", systemImage: "calendar.badge.plus").font(.headline) }
            }
            .buttonStyle(.plain)
        }
    }

    private func lastScenario(_ attempt: StudyProgress.Attempt) -> some View {
        Button { tab = .scenarios } label: {
            Panel {
                VStack(alignment: .leading, spacing: 4) {
                    Text("Last scenario").font(.subheadline).foregroundStyle(Theme.secondary)
                    Text(attempt.title).font(.headline)
                    Text(attempt.date, format: .relative(presentation: .named)).font(.subheadline).foregroundStyle(Theme.secondary)
                }
            }
        }
        .buttonStyle(.plain)
    }
}

extension DrillRequest: @retroactive Identifiable {
    public var id: Self { self }
}

/// The last seven days, so a streak is something you can see.
private struct WeekPanel: View {
    let progress: StudyProgress

    private var days: [(date: Date, count: Int)] {
        (0..<7).reversed().map { back in
            let date = LocalDay.adding(-back, to: .now)
            return (date, progress.gradedByDay[LocalDay.string(date)] ?? 0)
        }
    }

    var body: some View {
        let streak = progress.streak.current(at: .now)
        let days = self.days
        let most = max(days.map(\.count).max() ?? 0, 1)
        Panel {
            VStack(alignment: .leading, spacing: 14) {
                HStack {
                    Text(streak == 0 ? "No streak yet" : "\(streak)-day streak").font(.headline)
                    Spacer()
                    Text("\(days.last?.count ?? 0) cards today").foregroundStyle(Theme.secondary)
                }
                HStack(alignment: .bottom, spacing: 8) {
                    ForEach(days, id: \.date) { day in
                        VStack(spacing: 6) {
                            RoundedRectangle(cornerRadius: 4)
                                .fill(day.count > 0 ? AnyShapeStyle(.tint) : AnyShapeStyle(Theme.line.opacity(0.5)))
                                .frame(height: day.count > 0 ? 10 + 38 * CGFloat(day.count) / CGFloat(most) : 4)
                            Text(day.date, format: .dateTime.weekday(.narrow)).font(.caption2).foregroundStyle(Theme.secondary)
                        }
                        .frame(maxWidth: .infinity)
                    }
                }
                .frame(height: 68, alignment: .bottom)
                .accessibilityElement()
                .accessibilityLabel("Last seven days: \(days.reduce(0) { $0 + $1.count }) cards studied on \(days.count { $0.count > 0 }) days")
            }
        }
    }
}
