import GuidonCore
import SwiftUI

struct ScenarioPlayer: View {
    let scenario: Scenario

    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var run: ScenarioRun
    @State private var askToLeave = false

    init(scenario: Scenario) {
        self.scenario = scenario
        _run = State(initialValue: ScenarioRun(scenario))
    }

    var body: some View {
        NavigationStack {
            ScrollViewReader { proxy in
                ScrollView {
                    VStack(alignment: .leading, spacing: 18) {
                        Color.clear.frame(height: 0).id("top")
                        if let outcome = run.outcome { ScenarioReview(run: run, outcome: outcome) } else { scene }
                        if run.picked != nil { feedback.id("feedback") }
                    }
                    .padding()
                }
                .onChange(of: run.nodeID) { withAnimation { proxy.scrollTo("top", anchor: .top) } }
                .onChange(of: run.picked != nil) { _, picked in
                    if picked { withAnimation { proxy.scrollTo("feedback", anchor: .bottom) } }
                }
            }
            .background(Theme.background.ignoresSafeArea())
            .safeAreaInset(edge: .bottom) { bottomBar }
            .navigationTitle(scenario.title)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarLeading) {
                    Button("Close", systemImage: "xmark") { if run.outcome == nil && run.decisions > 0 { askToLeave = true } else { dismiss() } }
                }
            }
            .confirmationDialog("Leave this scenario?", isPresented: $askToLeave, titleVisibility: .visible) {
                Button("Leave", role: .destructive) { dismiss() }
                Button("Keep going", role: .cancel) {}
            } message: { Text("Your choices so far won't be saved.") }
        }
        .onChange(of: run.outcome != nil, initial: true) { _, finished in if finished { model.record(run) } }
        .sensoryFeedback(trigger: run.decisions) { _, _ in
            guard model.hapticsEnabled, let picked = run.picked else { return nil }
            return picked.verdict == .weak ? .warning : .selection
        }
    }

    @ViewBuilder private var scene: some View {
        if run.decisions == 0, let objective = scenario.learningObjective {
            Text(objective).font(.subheadline).foregroundStyle(Theme.secondary)
        }
        if let place = run.node?.beat ?? scenario.scene { Text(place).font(.subheadline.bold()).foregroundStyle(.tint) }
        ForEach(Array((run.node?.narration ?? []).enumerated()), id: \.offset) { Text($0.element) }
        if let prompt = run.node?.prompt { Text(prompt).font(.system(.title3, design: .serif)) }
        DialogueView(lines: run.node?.dialogue ?? [])
        VStack(spacing: 10) {
            ForEach(Array(run.choices.enumerated()), id: \.offset) { index, choice in choiceButton(index, choice) }
        }
    }

    private func choiceButton(_ index: Int, _ choice: Scenario.Choice) -> some View {
        let isPicked = run.picked?.text == choice.text && run.picked?.target == choice.target
        // Training modules have one right answer, so show it once the Soldier has committed.
        let isAnswer = run.picked != nil && choice.correct == true
        let edge = isAnswer ? Theme.good : isPicked ? choice.verdict.color : Theme.line
        return Button { withAnimation(.snappy) { run.choose(index) } } label: {
            HStack(alignment: .firstTextBaseline, spacing: 12) {
                Text(choice.say.map { "\u{201C}\($0)\u{201D}" } ?? choice.text).multilineTextAlignment(.leading)
                Spacer(minLength: 0)
                if isAnswer { Image(systemName: "checkmark").foregroundStyle(Theme.good) } else if isPicked { Image(systemName: "arrow.turn.down.right").foregroundStyle(edge) }
            }
            .padding(16)
            .frame(maxWidth: .infinity, minHeight: 52, alignment: .leading)
            .background(Theme.panel, in: .rect(cornerRadius: 16))
            .overlay { RoundedRectangle(cornerRadius: 16).strokeBorder(edge, lineWidth: isPicked || isAnswer ? 2 : 1) }
            .opacity(run.picked == nil || isPicked || isAnswer ? 1 : 0.5)
        }
        .buttonStyle(.plain)
        // Not .disabled, which would also fade the choice the feedback is about.
        .allowsHitTesting(run.picked == nil)
        .accessibilityIdentifier("choice-\(index)")
    }

    @ViewBuilder private var feedback: some View {
        if let picked = run.picked {
            DialogueView(lines: picked.reply ?? [])
            Panel {
                VStack(alignment: .leading, spacing: 10) {
                    Label(picked.verdict.title(isQuiz: picked.correct != nil), systemImage: picked.verdict.symbol)
                        .font(.headline).foregroundStyle(picked.verdict.color)
                    if let text = picked.feedback { Text(text) }
                    if picked.correct == false, let why = run.choices.first(where: { $0.correct == true })?.feedback { Text("Correct answer: \(why)") }
                    if let tradeoff = picked.tradeoff { Text("Tradeoff: \(tradeoff)").foregroundStyle(Theme.secondary) }
                }
            }
        }
    }

    @ViewBuilder private var bottomBar: some View {
        if run.outcome != nil {
            HStack(spacing: 12) {
                Button("Try again") { run = ScenarioRun(scenario) }.font(.headline).frame(maxWidth: .infinity, minHeight: 52)
                Button("Done") { dismiss() }.buttonStyle(PrimaryButtonStyle()).accessibilityIdentifier("scenarioDone")
            }
            .padding(.horizontal).padding(.vertical, 8).background(Theme.background)
        } else if run.picked != nil {
            Button("Continue") { withAnimation(.snappy) { run.advance() } }
                .buttonStyle(PrimaryButtonStyle())
                .accessibilityIdentifier("scenarioContinue")
                .padding(.horizontal).padding(.vertical, 8).background(Theme.background)
        }
    }
}

private struct DialogueView: View {
    let lines: [Scenario.Line]

    var body: some View {
        ForEach(Array(lines.enumerated()), id: \.offset) { _, line in
            VStack(alignment: .leading, spacing: 4) {
                Text(line.speaker).font(.subheadline.bold()).foregroundStyle(line.tone == "tense" ? Theme.bad : Theme.secondary)
                Text(line.line)
            }
            .padding(.leading, 14)
            .overlay(alignment: .leading) { Capsule().fill(Theme.line).frame(width: 3) }
            .accessibilityElement(children: .combine)
        }
    }
}

private struct ScenarioReview: View {
    let run: ScenarioRun
    let outcome: ScenarioRun.Outcome

    var body: some View {
        VStack(alignment: .leading, spacing: 18) {
            HStack(alignment: .firstTextBaseline, spacing: 14) {
                Text(result).font(.system(size: 56, weight: .bold, design: .serif)).foregroundStyle(resultColor)
                Text("After-action review").font(.title2.bold())
            }
            .accessibilityElement(children: .combine)
            .accessibilityIdentifier("afterAction")
            if let closing = outcome.closing { Text(closing).font(.system(.title3, design: .serif)) }
            if let text = outcome.text { Panel { Text(text) } }
            if !run.scenario.isTraining, !moved.isEmpty {
                Panel {
                    VStack(alignment: .leading, spacing: 10) {
                        Text("How you led").font(.headline)
                        ForEach(moved, id: \.0) { name, points in
                            HStack {
                                Text(name)
                                Spacer()
                                Text(points, format: .number.sign(strategy: .always())).monospacedDigit().foregroundStyle(points > 0 ? Theme.good : Theme.bad)
                            }
                            .accessibilityElement(children: .combine)
                        }
                    }
                }
            }
            SourceList(sources: run.scenario.sources)
        }
    }

    private var moved: [(String, Int)] { ScenarioRun.dimensions.compactMap { d in run.score[d].flatMap { $0 == 0 ? nil : (d, $0) } } }
    private var result: String { run.scenario.isTraining ? "\(run.percentCorrect ?? 0)%" : run.letterGrade }
    private var resultColor: Color {
        if run.scenario.isTraining { return (run.percentCorrect ?? 0) >= 80 ? Theme.good : Theme.bad }
        return run.total >= 4 ? Theme.good : run.total >= 0 ? Theme.caution : Theme.bad
    }
}

private extension Scenario.Choice.Verdict {
    var color: Color {
        switch self {
        case .strong: Theme.good
        case .mixed: Theme.caution
        case .weak: Theme.bad
        }
    }
    var symbol: String {
        switch self {
        case .strong: "checkmark.circle.fill"
        case .mixed: "circle.lefthalf.filled"
        case .weak: "exclamationmark.triangle.fill"
        }
    }
    func title(isQuiz: Bool) -> String {
        switch self {
        case .strong: isQuiz ? "Correct" : "Strong choice"
        case .mixed: "Mixed result"
        case .weak: isQuiz ? "Not quite" : "This one costs you"
        }
    }
}
