import GuidonCore
import SwiftUI

struct DrillView: View {
    let request: DrillRequest

    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.dynamicTypeSize) private var typeSize
    @State private var session: DrillSession?
    @State private var isFlipped = false
    @State private var drag: CGFloat = 0
    @State private var notice: String?
    @State private var lastGrade: Grade?

    private static let swipeDistance: CGFloat = 110

    var body: some View {
        NavigationStack {
            Group {
                if let session {
                    if let card = session.current { drill(session, card) } else { DrillSummary(session: session, again: restart) { dismiss() } }
                } else {
                    ProgressView().frame(maxWidth: .infinity, maxHeight: .infinity)
                }
            }
            .background(Theme.background.ignoresSafeArea())
            .navigationTitle(request.category ?? "Board Drill")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarLeading) { Button("Close", systemImage: "xmark") { dismiss() } }
                if let card = session?.current {
                    ToolbarItem(placement: .topBarTrailing) {
                        let starred = model.progress.reviews[card.id]?.starred ?? false
                        Button(starred ? "Remove star" : "Star this card", systemImage: starred ? "star.fill" : "star") { model.toggleStar(card) }
                    }
                }
            }
        }
        .onAppear { if session == nil { restart() } }
        .sensoryFeedback(trigger: session?.graded.count) { _, count in
            guard model.hapticsEnabled, let count, count > 0, let lastGrade else { return nil }
            return lastGrade.isRecall ? .success : .warning
        }
        .sensoryFeedback(trigger: isFlipped) { _, flipped in model.hapticsEnabled && flipped ? .impact(weight: .light) : nil }
    }

    private func restart() {
        var rng = SystemRandomNumberGenerator()
        session = DrillSession(cards: model.cards, states: model.progress.reviews, request: request, now: .now, using: &rng)
        isFlipped = false
    }

    private func drill(_ session: DrillSession, _ card: Card) -> some View {
        VStack(spacing: 16) {
            VStack(spacing: 6) {
                ProgressView(value: Double(session.clearedCount), total: Double(max(session.cardCount, 1)))
                Text("\(session.clearedCount) of \(session.cardCount) known this session").font(.caption).foregroundStyle(Theme.secondary)
            }
            CardFace(card: card, isFlipped: isFlipped, flip: flip)
                // A new identity per turn: the next card arrives face down instead of un-flipping its answer.
                .id(session.index)
                .offset(x: drag)
                .rotationEffect(.degrees(reduceMotion ? 0 : drag / 28))
                .overlay(alignment: .top) { swipeHint }
                .simultaneousGesture(swipe(card), including: isFlipped ? .all : .subviews)
                .transition(reduceMotion ? .opacity : .asymmetric(insertion: .scale(scale: 0.94).combined(with: .opacity), removal: .opacity))
            if let notice { Text(notice).font(.footnote).foregroundStyle(Theme.secondary).multilineTextAlignment(.center) }
            controls(card)
        }
        .padding()
    }

    @ViewBuilder private func controls(_ card: Card) -> some View {
        if isFlipped {
            // Two by two at the largest text sizes, where four across breaks "Somewhat" in half.
            LazyVGrid(columns: Array(repeating: GridItem(spacing: 8), count: typeSize.isAccessibilitySize ? 2 : 4), spacing: 8) {
                ForEach(Grade.allCases, id: \.self) { grade in
                    Button { self.grade(card, grade) } label: {
                        VStack(spacing: 6) {
                            Image(systemName: grade.symbol).font(.title3)
                            Text(grade.title).font(.caption.weight(.semibold)).multilineTextAlignment(.center).minimumScaleFactor(0.8)
                        }
                        .frame(maxWidth: .infinity, minHeight: 64)
                        .foregroundStyle(grade.color)
                        .background(Theme.panel, in: .rect(cornerRadius: 16))
                        .overlay { RoundedRectangle(cornerRadius: 16).strokeBorder(grade.color.opacity(0.5)) }
                    }
                    .buttonStyle(.plain)
                    .accessibilityIdentifier("grade-\(grade.rawValue)")
                }
            }
        } else {
            Button("Show answer", action: flip).buttonStyle(PrimaryButtonStyle()).accessibilityIdentifier("showAnswer")
        }
    }

    @ViewBuilder private var swipeHint: some View {
        if abs(drag) > 30 {
            let grade: Grade = drag > 0 ? .knowIt : .needsHelp
            Label(grade.title, systemImage: grade.symbol)
                .font(.headline)
                .padding(.horizontal, 16).padding(.vertical, 10)
                .foregroundStyle(grade.color)
                .background(Theme.panel, in: .capsule)
                .overlay { Capsule().strokeBorder(grade.color) }
                .opacity(min(1, abs(drag) / Self.swipeDistance))
                .padding(.top, 16)
                .accessibilityHidden(true)
        }
    }

    private func swipe(_ card: Card) -> some Gesture {
        DragGesture(minimumDistance: 24)
            .onChanged { value in
                // Mostly vertical movement is the Soldier scrolling a long answer.
                if drag != 0 || abs(value.translation.width) > abs(value.translation.height) * 1.5 { drag = value.translation.width }
            }
            .onEnded { value in
                let passed = drag != 0 && abs(value.translation.width) > Self.swipeDistance
                if passed { grade(card, value.translation.width > 0 ? .knowIt : .needsHelp) } else { withAnimation(.snappy) { drag = 0 } }
            }
    }

    private func flip() {
        notice = nil
        withAnimation(reduceMotion ? .easeOut(duration: 0.15) : .spring(duration: 0.45, bounce: 0.15)) { isFlipped.toggle() }
    }

    private func grade(_ card: Card, _ grade: Grade) {
        lastGrade = grade
        notice = model.grade(card, grade)
        withAnimation(.snappy(duration: 0.25)) {
            session?.grade(grade)
            isFlipped = false
            drag = 0
        }
    }
}

private struct CardFace: View {
    let card: Card
    let isFlipped: Bool
    let flip: () -> Void
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        ZStack {
            face { question }
                .opacity(isFlipped ? 0 : 1)
                .accessibilityHidden(isFlipped)
            face { answer }
                .rotation3DEffect(.degrees(reduceMotion ? 0 : 180), axis: (0, 1, 0))
                .opacity(isFlipped ? 1 : 0)
                .accessibilityHidden(!isFlipped)
        }
        .rotation3DEffect(.degrees(isFlipped && !reduceMotion ? 180 : 0), axis: (0, 1, 0), perspective: 0.4)
    }

    private func face(@ViewBuilder _ content: () -> some View) -> some View {
        ScrollView {
            content()
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(22)
                .contentShape(.rect)
                .onTapGesture(perform: flip)
        }
        .scrollBounceBehavior(.basedOnSize)
        .background {
            RoundedRectangle(cornerRadius: 24).fill(Theme.panel).stroke(Theme.line).onTapGesture(perform: flip)
        }
        .clipShape(.rect(cornerRadius: 24))
    }

    private var question: some View {
        VStack(alignment: .leading, spacing: 16) {
            Text("\(card.category), \(card.level.title.lowercased())").font(.subheadline).foregroundStyle(Theme.secondary)
            Text(card.question).font(.system(.title, design: .serif, weight: .semibold))
        }
    }

    private var answer: some View {
        VStack(alignment: .leading, spacing: 18) {
            Text(card.question).font(.subheadline).foregroundStyle(Theme.secondary)
            // A one-line answer can shout. A paragraph has to be readable.
            Text(card.answer).font(.system(.title3, design: .serif, weight: card.answer.count > 160 ? .regular : .semibold))
            if let board = card.boardAnswer, board != card.answer { section("Say it to the board") { Text(board) } }
            if let points = card.keyPoints { section("Key points") { BulletList(items: points) } }
            SourceList(sources: card.sources)
        }
    }

    private func section(_ title: String, @ViewBuilder content: () -> some View) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(title).font(.headline).foregroundStyle(.tint)
            content()
        }
    }
}

private struct DrillSummary: View {
    let session: DrillSession
    let again: () -> Void
    let done: () -> Void

    var body: some View {
        VStack(spacing: 20) {
            Spacer()
            if session.cardCount == 0 {
                Text("No cards here right now").font(.system(.title, design: .serif, weight: .bold))
            } else {
                Image(systemName: "checkmark.seal.fill").font(.system(size: 56)).foregroundStyle(.tint).accessibilityHidden(true)
                Text("Set complete").font(.system(.largeTitle, design: .serif, weight: .bold)).accessibilityIdentifier("setComplete")
                Text(summary).multilineTextAlignment(.center).foregroundStyle(Theme.secondary)
            }
            Spacer()
            Button("Done", action: done).buttonStyle(PrimaryButtonStyle()).accessibilityIdentifier("drillDone")
            if session.cardCount > 0 { Button("Study another set", action: again).font(.headline).frame(minHeight: 44) }
        }
        .padding()
        .frame(maxWidth: .infinity)
    }

    private var summary: String {
        let repeats = session.graded.count - session.recalledCount
        let cards = session.cardCount == 1 ? "1 card" : "\(session.cardCount) cards"
        return repeats == 0 ? "You knew all \(cards) the first time." : "You worked through \(cards). \(repeats == 1 ? "One answer needed another look, so that card comes" : "\(repeats) answers needed another look, so those cards come") back sooner."
    }
}
