import GuidonCore
import SwiftUI

struct MockBoardSetup: View {
    private struct Running: Identifiable { let id = UUID(); var session: MockBoardSession; var guide: MockBoardGuide; var seconds: Int? }

    @Environment(AppModel.self) private var model
    @State private var count = 10
    @State private var seconds = 45
    @State private var topic: String?
    @State private var level: CardLevel?
    @State private var running: Running?

    var body: some View {
        WithHandbook { handbook in
            let pool = model.cards.filter { DrillRequest(category: topic, level: level).matches($0, state: nil, now: .now) }
            List {
                Section {
                    Picker("Questions", selection: $count) { ForEach([5, 10, 15, 20], id: \.self) { Text("\($0)").tag($0) } }
                    Picker("Time to answer", selection: $seconds) {
                        ForEach([30, 45, 60, 90], id: \.self) { Text("\($0) seconds").tag($0) }
                        Text("No limit").tag(0)
                    }
                    TopicPickers(topic: $topic, level: $level)
                } footer: { Text("Answer out loud, as you would to the board. Your scores also update when each card comes back in Board Drill.") }
                .listRowBackground(Theme.panel)
                Section {
                    Button("Report to the board") {
                        var rng = SystemRandomNumberGenerator()
                        running = Running(session: MockBoardSession(cards: pool, count: count, maxPoints: handbook.mockBoard.answerScale.map(\.points).max() ?? 2, using: &rng),
                                          guide: handbook.mockBoard, seconds: seconds == 0 ? nil : seconds)
                    }
                    .buttonStyle(PrimaryButtonStyle())
                    .disabled(pool.isEmpty)
                    .accessibilityIdentifier("startMockBoard")
                    .listRowInsets(.init()).listRowBackground(Color.clear)
                }
                if !model.tools.boards.isEmpty {
                    Section("Past boards") {
                        ForEach(model.tools.boards.reversed()) { run in
                            LabeledContent {
                                Text("\(run.overall)%").font(.headline.monospacedDigit())
                            } label: {
                                Text(MockBoardSession.verdict(run.overall))
                                Text(run.date, format: .dateTime.month().day().hour().minute())
                            }
                        }
                    }
                    .listRowBackground(Theme.panel)
                }
                Section { Text(handbook.mockBoard.disclaimer).font(.footnote).foregroundStyle(Theme.secondary).listRowBackground(Color.clear) }
            }
            .paperBackground()
        }
        .navigationTitle("Mock Board")
        .fullScreenCover(item: $running) { MockBoardPlayer(session: $0.session, guide: $0.guide, seconds: $0.seconds) }
    }
}

private struct MockBoardPlayer: View {
    private enum Phase { case brief, questions, ratings, review }

    @State var session: MockBoardSession
    let guide: MockBoardGuide
    let seconds: Int?

    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var phase = Phase.brief
    @State private var isRevealed = false
    @State private var ranOut = false
    @State private var deadline = Date.distantFuture
    @State private var ratings: [String: Int] = [:]
    @State private var confirmsLeaving = false

    var body: some View {
        NavigationStack {
            Group {
                switch phase {
                case .brief: brief
                case .questions: if let card = session.current { question(card) }
                case .ratings: rate
                case .review: review
                }
            }
            .background(Theme.background.ignoresSafeArea())
            .navigationTitle(title)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarLeading) {
                    Button("Close", systemImage: "xmark") { if phase == .questions || phase == .ratings { confirmsLeaving = true } else { dismiss() } }
                }
            }
            .confirmationDialog("Leave this board?", isPresented: $confirmsLeaving, titleVisibility: .visible) {
                Button("Leave", role: .destructive) { dismiss() }
            } message: { Text("You won't get a review for it.") }
        }
        .interactiveDismissDisabled()
    }

    private var title: String {
        switch phase {
        case .brief: "Reporting in"
        case .questions: "Question \(session.points.count + 1) of \(session.cards.count)"
        case .ratings: "How did you carry yourself?"
        case .review: "Board review"
        }
    }

    private func page(@ViewBuilder _ content: () -> some View, button: String, action: @escaping () -> Void) -> some View {
        VStack(spacing: 0) {
            ScrollView { VStack(alignment: .leading, spacing: 18, content: content).frame(maxWidth: .infinity, alignment: .leading).padding() }
            Button(button, action: action).buttonStyle(PrimaryButtonStyle()).padding().accessibilityIdentifier("boardContinue")
        }
    }

    private var brief: some View {
        page({
            Text(guide.reportingIntro)
            ForEach(Array(guide.steps.enumerated()), id: \.offset) { i, step in
                VStack(alignment: .leading, spacing: 4) {
                    Text("\(i + 1). \(step.title)").font(.headline)
                    Text(step.detail).foregroundStyle(Theme.secondary)
                }
            }
            Text("Remember").font(.headline).foregroundStyle(.tint)
            BulletList(items: guide.tips)
        }, button: "I'm seated. Ask me.") { next(.questions) }
    }

    private func question(_ card: Card) -> some View {
        VStack(spacing: 16) {
            if let seconds, !isRevealed { Countdown(end: deadline, seconds: seconds) { ranOut = true; isRevealed = true } }
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    Text(card.category).font(.subheadline).foregroundStyle(Theme.secondary)
                    Text(card.question).font(.system(.title, design: .serif, weight: .semibold))
                    if isRevealed {
                        if ranOut { Text("Time is up.").font(.headline).foregroundStyle(Theme.bad) }
                        Divider()
                        Text(card.boardAnswer ?? card.answer).font(.title3)
                        if let points = card.keyPoints { BulletList(items: points) }
                        SourceList(sources: card.sources)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(22)
            }
            .scrollBounceBehavior(.basedOnSize)
            .background(Theme.panel, in: .rect(cornerRadius: 24))
            if isRevealed {
                Text("How was your answer?").font(.subheadline).foregroundStyle(Theme.secondary)
                HStack(spacing: 8) {
                    ForEach(guide.answerScale.sorted { $0.points < $1.points }) { choice in
                        Button { score(card, choice.points) } label: {
                            Text(choice.label).font(.subheadline.weight(.semibold)).multilineTextAlignment(.center).minimumScaleFactor(0.7)
                                .frame(maxWidth: .infinity, minHeight: 60).padding(.horizontal, 6)
                                .background(Theme.panel, in: .rect(cornerRadius: 16))
                                .overlay { RoundedRectangle(cornerRadius: 16).strokeBorder(Theme.line) }
                        }
                        .buttonStyle(.plain)
                        .accessibilityHint(choice.detail)
                        .accessibilityIdentifier("board-score-\(choice.points)")
                    }
                }
            } else {
                Button("I've answered") { isRevealed = true }.buttonStyle(PrimaryButtonStyle()).accessibilityIdentifier("boardReveal")
            }
        }
        .padding()
    }

    private var rate: some View {
        page({
            Text("Be honest. Nobody else sees this.").foregroundStyle(Theme.secondary)
            ForEach(guide.rubric.filter { $0.id != "knowledge" }) { measure in
                Panel {
                    VStack(alignment: .leading, spacing: 10) {
                        Text(measure.name).font(.headline)
                        Text(measure.detail).font(.subheadline).foregroundStyle(Theme.secondary)
                        Picker(measure.name, selection: Binding(get: { ratings[measure.id] ?? 3 }, set: { ratings[measure.id] = $0 })) {
                            ForEach(1...5, id: \.self) { Text("\($0)").tag($0) }
                        }
                        .pickerStyle(.segmented)
                        HStack { Text("Shaky"); Spacer(); Text("Rock solid") }.font(.caption).foregroundStyle(Theme.secondary)
                    }
                }
            }
        }, button: "See my review") {
            model.updateTools { $0.add(.init(date: .now, overall: session.overall(guide.rubric, ratings: ratings), knowledge: session.knowledgePercent)) }
            next(.review)
        }
    }

    private var review: some View {
        let overall = session.overall(guide.rubric, ratings: ratings)
        return page({
            VStack(alignment: .leading, spacing: 4) {
                Text("\(overall)%").font(.system(size: 64, weight: .bold, design: .serif)).foregroundStyle(.tint).accessibilityIdentifier("boardScore")
                Text(MockBoardSession.verdict(overall)).font(.title2.bold())
                if let last = model.tools.boards.dropLast().last { Text(trend(overall - last.overall)).foregroundStyle(Theme.secondary) }
            }
            Panel {
                VStack(spacing: 10) {
                    ForEach(guide.rubric) { m in
                        LabeledContent(m.name) { Text(m.id == "knowledge" ? "\(session.knowledgePercent)%" : "\(ratings[m.id] ?? 3) of 5").monospacedDigit() }
                    }
                }
            }
            Text("By topic").font(.headline)
            Panel {
                VStack(spacing: 14) {
                    ForEach(session.topics) { topic in
                        VStack(alignment: .leading, spacing: 6) {
                            HStack { Text(topic.name); Spacer(); Text("\(topic.percent)%").monospacedDigit().foregroundStyle(topic.percent < 70 ? Theme.bad : Theme.secondary) }
                            ProgressView(value: Double(topic.percent), total: 100).tint(topic.percent < 70 ? Theme.bad : nil)
                        }
                        .accessibilityElement(children: .combine)
                    }
                }
            }
            Text(guide.compositionIntro).font(.subheadline).foregroundStyle(Theme.secondary)
            BulletList(items: guide.composition)
        }, button: "Done") { dismiss() }
    }

    private func trend(_ change: Int) -> String {
        change == 0 ? "The same as your last board." : change > 0 ? "Up \(change) points from your last board." : "Down \(-change) points from your last board."
    }

    private func score(_ card: Card, _ points: Int) {
        if let grade = session.score(points) { _ = model.grade(card, grade) }
        next(session.isFinished ? .ratings : .questions)
    }

    private func next(_ phase: Phase) {
        isRevealed = false
        ranOut = false
        deadline = seconds.map { .now.addingTimeInterval(Double($0)) } ?? .distantFuture
        withAnimation(.snappy) { self.phase = phase }
    }
}
