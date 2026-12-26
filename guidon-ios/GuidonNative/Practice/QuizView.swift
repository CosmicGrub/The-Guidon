import GuidonCore
import SwiftUI

/// The topic and level pickers every practice mode shares.
struct TopicPickers: View {
    @Environment(AppModel.self) private var model
    @Binding var topic: String?
    @Binding var level: CardLevel?

    var body: some View {
        Picker("Topic", selection: $topic) {
            Text("All topics").tag(String?.none)
            ForEach(Set(model.cards.map(\.category)).sorted { $0.localizedStandardCompare($1) == .orderedAscending }, id: \.self) { Text($0).tag(String?.some($0)) }
        }
        .pickerStyle(.navigationLink)
        Picker("Level", selection: $level) {
            Text("Any level").tag(CardLevel?.none)
            ForEach(CardLevel.allCases) { Text($0.title).tag(CardLevel?.some($0)) }
        }
    }
}

struct QuizSetup: View {
    private struct Running: Identifiable {
        let id = UUID()
        var session: QuizSession
        var scoreKey: String
    }

    @Environment(AppModel.self) private var model
    @State private var topic: String?
    @State private var level: CardLevel?
    @State private var length = 20
    @State private var isTimed = false
    @State private var running: Running?

    private var scoreKey: String { "\(topic ?? "all")|\(level?.rawValue ?? "any")" }

    var body: some View {
        let pool = model.cards.filter { DrillRequest(category: topic, level: level).matches($0, state: nil, now: .now) }
        List {
            Section {
                TopicPickers(topic: $topic, level: $level)
                Picker("Questions", selection: $length) {
                    ForEach([10, 20, 50], id: \.self) { Text("\($0)").tag($0) }
                    Text("All \(pool.count)").tag(0)
                }
                Toggle("20 seconds a question", isOn: $isTimed)
            } footer: {
                if let best = model.tools.quizBest[scoreKey] { Text("Your best here is \(best)%.") }
                else { Text("A wrong answer brings that card back sooner in Board Drill. A right one does not count as knowing it cold.") }
            }
            .listRowBackground(Theme.panel)
            Section {
                Button("Start quiz") {
                    var rng = SystemRandomNumberGenerator()
                    running = Running(session: QuizSession(cards: pool, bank: model.cards, limit: length == 0 ? nil : length, using: &rng), scoreKey: scoreKey)
                }
                .buttonStyle(PrimaryButtonStyle())
                .disabled(pool.count < 2)
                .accessibilityIdentifier("startQuiz")
                .listRowInsets(.init()).listRowBackground(Color.clear)
            }
        }
        .paperBackground()
        .navigationTitle("Quiz")
        .fullScreenCover(item: $running) { QuizPlayer(session: $0.session, scoreKey: $0.scoreKey, isTimed: isTimed) }
    }
}

private struct QuizPlayer: View {
    @State var session: QuizSession
    let scoreKey: String
    let isTimed: Bool

    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    /// The question on screen. It stays up after it is answered, until Next.
    @State private var shown = 0
    @State private var deadline = Date.now.addingTimeInterval(20)

    var body: some View {
        NavigationStack {
            Group {
                if shown < session.questions.count { question(session.questions[shown]) } else { results }
            }
            .background(Theme.background.ignoresSafeArea())
            .navigationTitle(shown < session.questions.count ? "Question \(shown + 1) of \(session.questions.count)" : "Quiz review")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .topBarLeading) { Button("Close", systemImage: "xmark") { dismiss() } } }
        }
        .sensoryFeedback(trigger: session.picks.count) { _, count in
            guard model.hapticsEnabled, count > 0 else { return nil }
            return session.picks[count - 1] == session.questions[count - 1].correct ? .success : .warning
        }
    }

    private func question(_ q: QuizQuestion) -> some View {
        let isAnswered = session.picks.count > shown
        let pick = isAnswered ? session.picks[shown] : nil
        return VStack(spacing: 16) {
            if isTimed && !isAnswered { Countdown(end: deadline, seconds: 20) { answer(nil) } }
            else { ProgressView(value: Double(session.picks.count), total: Double(session.questions.count)) }
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    Text(q.card.category).font(.subheadline).foregroundStyle(Theme.secondary)
                    Text(q.card.question).font(.system(.title2, design: .serif, weight: .semibold)).padding(.bottom, 6)
                    ForEach(q.options.indices, id: \.self) { i in option(q, i, isAnswered: isAnswered, pick: pick) }
                    if isAnswered {
                        if pick == nil { Text("Time ran out.").font(.headline).foregroundStyle(Theme.bad) }
                        SourceList(sources: q.card.sources).padding(.top, 6)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            .scrollBounceBehavior(.basedOnSize)
            if isAnswered {
                Button(shown + 1 < session.questions.count ? "Next question" : "See results", action: next)
                    .buttonStyle(PrimaryButtonStyle()).accessibilityIdentifier("quizNext")
            }
        }
        .padding()
    }

    private func option(_ q: QuizQuestion, _ i: Int, isAnswered: Bool, pick: Int?) -> some View {
        let isRight = isAnswered && i == q.correct
        let isMiss = isAnswered && i == pick && i != q.correct
        return Button { answer(i) } label: {
            HStack(alignment: .firstTextBaseline, spacing: 12) {
                Text(q.options[i]).multilineTextAlignment(.leading).frame(maxWidth: .infinity, alignment: .leading)
                if isRight { Image(systemName: "checkmark").accessibilityLabel("Correct answer") }
                if isMiss { Image(systemName: "xmark").accessibilityLabel("Your answer, incorrect") }
            }
            .padding(14)
            .frame(minHeight: 52)
            .foregroundStyle(isRight ? AnyShapeStyle(Theme.good) : isMiss ? AnyShapeStyle(Theme.bad) : AnyShapeStyle(.primary))
            .background(Theme.panel, in: .rect(cornerRadius: 16))
            .overlay { RoundedRectangle(cornerRadius: 16).strokeBorder(isRight ? Theme.good : isMiss ? Theme.bad : Theme.line.opacity(0.6), lineWidth: isRight || isMiss ? 2 : 1) }
        }
        .buttonStyle(.plain)
        .allowsHitTesting(!isAnswered)
        .accessibilityIdentifier("option-\(i)")
    }

    private var results: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                Text("\(session.percent)%").font(.system(size: 64, weight: .bold, design: .serif)).foregroundStyle(.tint).accessibilityIdentifier("quizScore")
                Text("\(session.correctCount) of \(session.questions.count) right.").font(.title3)
                if !session.missed.isEmpty {
                    Text("Look at these again").font(.headline).padding(.top, 8)
                    ForEach(session.missed) { q in
                        Panel {
                            VStack(alignment: .leading, spacing: 8) {
                                Text(q.card.question).font(.headline)
                                Text(q.card.shortAnswer)
                                SourceList(sources: q.card.sources)
                            }
                        }
                    }
                }
                Button("Done") { dismiss() }.buttonStyle(PrimaryButtonStyle()).padding(.top, 8)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding()
        }
    }

    private func answer(_ option: Int?) {
        guard session.picks.count == shown, let q = session.current else { return }
        withAnimation(.snappy) { if !session.answer(option) { _ = model.grade(q.card, .needsHelp) } }
        if session.isFinished { model.updateTools { $0.quizBest[scoreKey] = max($0.quizBest[scoreKey] ?? 0, session.percent) } }
    }

    private func next() {
        deadline = .now.addingTimeInterval(20)
        shown += 1
    }
}
