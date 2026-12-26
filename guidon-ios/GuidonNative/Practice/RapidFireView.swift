import GuidonCore
import SwiftUI

struct RapidFireSetup: View {
    private enum Cards: Hashable { case all, weak, topic(String) }
    private struct Running: Identifiable { let id = UUID(); var game: RapidFireGame }

    @Environment(AppModel.self) private var model
    @State private var mode = RapidFireGame.Mode.solo
    @State private var names = ["", ""]
    @State private var cards = Cards.all
    @State private var matchesRank = false
    @State private var seconds = 60
    @State private var turns = 1
    @State private var passedCardsReturn = true
    @State private var running: Running?

    var body: some View {
        let deck = self.deck
        List {
            Section {
                Picker("Players", selection: $mode) {
                    Text("Solo").tag(RapidFireGame.Mode.solo)
                    Text("Group").tag(RapidFireGame.Mode.party)
                    Text("Teams").tag(RapidFireGame.Mode.team)
                }
                .pickerStyle(.segmented)
                if mode != .solo {
                    ForEach(names.indices, id: \.self) { i in TextField(mode == .team ? "Team \(i + 1)" : "Player \(i + 1)", text: $names[i]).textInputAutocapitalization(.words) }
                        .onDelete { if names.count > 2 { names.remove(atOffsets: $0) } }
                    if names.count < 8 { Button(mode == .team ? "Add a team" : "Add a player", systemImage: "plus") { names.append("") } }
                    Stepper("\(turns) \(turns == 1 ? "turn" : "turns") each", value: $turns, in: 1...5)
                }
            } footer: { Text(explanation) }
            .listRowBackground(Theme.panel)

            Section {
                Picker("Cards", selection: $cards) {
                    Text("All topics").tag(Cards.all)
                    Text("My three weakest topics").tag(Cards.weak)
                    ForEach(Set(model.cards.map(\.category)).sorted { $0.localizedStandardCompare($1) == .orderedAscending }, id: \.self) { Text($0).tag(Cards.topic($0)) }
                }
                .pickerStyle(.navigationLink)
                if RapidFireGame.level(for: model.progress.tier) != nil { Toggle("Only questions at my rank's level", isOn: $matchesRank) }
                Picker("Time", selection: $seconds) {
                    ForEach([30, 60, 90], id: \.self) { Text("\($0) seconds").tag($0) }
                    Text("No clock").tag(0)
                }
                Toggle("Passed cards come back", isOn: $passedCardsReturn)
            } footer: { Text("Rapid Fire never changes when your cards come up for review.") }
            .listRowBackground(Theme.panel)

            Section {
                Button("Start") {
                    var rng = SystemRandomNumberGenerator()
                    running = Running(game: RapidFireGame(mode: mode, names: names, cards: deck, seconds: seconds == 0 ? nil : seconds,
                                                          passedCardsReturn: passedCardsReturn, turnsPerSide: turns, using: &rng))
                }
                .buttonStyle(PrimaryButtonStyle())
                .disabled(deck.isEmpty)
                .accessibilityIdentifier("startRapidFire")
                .listRowInsets(.init()).listRowBackground(Color.clear)
                if deck.isEmpty { Text("No cards match these choices.").foregroundStyle(Theme.secondary).listRowBackground(Color.clear) }
            }
        }
        .paperBackground()
        .navigationTitle("Rapid Fire")
        .fullScreenCover(item: $running) { RapidFirePlayer(game: $0.game) }
    }

    private var explanation: String {
        switch mode {
        case .solo: "Say the answer, show it, then judge yourself."
        case .party: "One person holds the phone and reads. The player whose turn it is answers aloud."
        case .team: "The other team holds the phone and reads. Your team answers together."
        }
    }

    private var deck: [Card] {
        let level = matchesRank ? RapidFireGame.level(for: model.progress.tier) : nil
        let all = model.cards.filter { level == nil || $0.level == level }
        switch cards {
        case .all: return all
        case .weak:
            let weak = Set(RapidFireGame.weakestCategories(all, states: model.progress.reviews))
            return all.filter { weak.contains($0.category) }
        case .topic(let name): return all.filter { $0.category == name }
        }
    }
}

struct RapidFirePlayer: View {
    @State var game: RapidFireGame
    /// Told once how many were right, when the round is over or is closed early.
    var finished: ((Int) -> Void)?

    init(game: RapidFireGame, finished: ((Int) -> Void)? = nil) {
        _game = State(initialValue: game)
        self.finished = finished
    }

    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var isPlaying = false
    @State private var isRevealed = false
    @State private var deadline = Date.distantFuture

    var body: some View {
        NavigationStack {
            Group {
                if game.isFinished { recap } else if isPlaying, let card = game.current { turn(card) } else { ready }
            }
            .padding()
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(Theme.background.ignoresSafeArea())
            .navigationTitle("Rapid Fire")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .topBarLeading) { Button("Close", systemImage: "xmark") { if !game.isFinished { finished?(game.sides[0].correct) }; dismiss() } } }
        }
        .onChange(of: game.isFinished) { finished?(game.sides[0].correct) }
        .sensoryFeedback(trigger: game.cardsLeft) { _, _ in model.hapticsEnabled ? .impact(weight: .medium) : nil }
        .sensoryFeedback(trigger: game.turn) { _, _ in model.hapticsEnabled ? .warning : nil }
    }

    private var ready: some View {
        VStack(spacing: 16) {
            Spacer()
            if game.mode != .solo, game.turn > 0 { standings.padding(.bottom, 12) }
            Text(game.mode == .solo ? "Ready?" : "\(game.side.name), you're up").font(.system(.largeTitle, design: .serif, weight: .bold)).multilineTextAlignment(.center)
            Text(game.seconds.map { "\($0) seconds. Answer as many as you can." } ?? "No clock. Stop when you like.").foregroundStyle(Theme.secondary)
            Spacer()
            Button("Go") {
                isRevealed = false
                deadline = game.seconds.map { .now.addingTimeInterval(Double($0)) } ?? .distantFuture
                isPlaying = true
            }
            .buttonStyle(PrimaryButtonStyle()).accessibilityIdentifier("rapidGo")
        }
    }

    private func turn(_ card: Card) -> some View {
        let showsAnswer = game.mode != .solo || isRevealed
        return VStack(spacing: 16) {
            if let seconds = game.seconds { Countdown(end: deadline, seconds: seconds, finished: endTurn) }
            HStack {
                Text(game.mode == .solo ? "\(game.side.correct) right" : "\(game.side.name): \(game.side.correct) right")
                Spacer()
                Text("\(game.side.points) points\(game.streak > 1 ? ", \(game.streak) in a row" : "")").monospacedDigit()
            }
            .font(.subheadline.weight(.semibold)).foregroundStyle(Theme.secondary)
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    Text(card.category).font(.subheadline).foregroundStyle(Theme.secondary)
                    Text(card.question).font(.system(.title, design: .serif, weight: .semibold))
                    if showsAnswer { Divider(); Text(card.shortAnswer).font(.title3).foregroundStyle(.tint) }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(22)
            }
            .scrollBounceBehavior(.basedOnSize)
            .background(Theme.panel, in: .rect(cornerRadius: 24))
            if showsAnswer {
                HStack(spacing: 12) {
                    Button("Pass") { game.pass(); isRevealed = false }.buttonStyle(SecondaryButtonStyle())
                    Button("Correct") { game.correct(); isRevealed = false }.buttonStyle(PrimaryButtonStyle()).accessibilityIdentifier("rapidCorrect")
                }
            } else {
                Button("Show answer") { isRevealed = true }.buttonStyle(PrimaryButtonStyle()).accessibilityIdentifier("rapidReveal")
            }
            Button(game.mode == .solo ? "End the round" : "End this turn", action: endTurn).frame(minHeight: 44).accessibilityIdentifier("rapidEnd")
        }
    }

    private func endTurn() {
        guard isPlaying else { return }
        isPlaying = false
        game.endTurn()
    }

    private var standings: some View {
        VStack(spacing: 10) {
            ForEach(game.ranking) { side in
                HStack {
                    Text(side.name).font(.headline)
                    Spacer()
                    Text("\(side.correct) right").foregroundStyle(Theme.secondary)
                    Text("\(side.points)").font(.headline.monospacedDigit()).frame(minWidth: 56, alignment: .trailing)
                }
                .accessibilityElement(children: .combine)
            }
        }
        .padding(18)
        .background(Theme.panel, in: .rect(cornerRadius: 20))
    }

    private var recap: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                Text(headline).font(.system(.largeTitle, design: .serif, weight: .bold)).accessibilityIdentifier("rapidRecap")
                if game.mode == .solo {
                    Text("\(game.side.points) points. Your longest run was \(game.side.bestStreak).").foregroundStyle(Theme.secondary)
                } else { standings }
                if !game.passedCards.isEmpty {
                    Text("Passed cards").font(.headline).padding(.top, 8)
                    ForEach(game.passedCards) { card in
                        Panel {
                            VStack(alignment: .leading, spacing: 8) {
                                Text(card.question).font(.headline)
                                Text(card.shortAnswer)
                            }
                        }
                    }
                }
                Button("Done") { dismiss() }.buttonStyle(PrimaryButtonStyle()).padding(.top, 8)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }

    private var headline: String {
        let top = game.ranking
        if game.mode == .solo { return "\(game.side.correct) right" }
        return top.count > 1 && top[0].points == top[1].points ? "It's a tie" : "\(top[0].name) wins"
    }
}
