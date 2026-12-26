import GuidonCore
import SwiftUI

struct RoomView: View {
    let room: RoomConnection

    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @Environment(\.scenePhase) private var scenePhase
    @State private var hasJoined = false
    @State private var isLeaving = false
    @State private var round: Round?
    /// The card this phone last scored, so each is only scored into the review schedule once.
    @State private var selfScored: Int?
    @State private var given: (card: Int, points: Int)?

    private struct Round: Identifiable { let id = UUID(); let game: RapidFireGame }

    var body: some View {
        let seat = room.seat
        NavigationStack {
            Group {
                switch seat.status {
                case .connecting: message("Reaching the host", "If your phone asks to find devices on your network, tap Allow.", isBusy: true)
                case .waiting: message("Waiting to be let in", "The host sees your name and can let you in.", isBusy: true)
                case .waitingForRound: message("You're next in", "A round is running. You'll be seated when it ends.", isBusy: true)
                case .over(let ending): over(ending)
                case .seated: if let snapshot = seat.snapshot { seated(seat, snapshot) }
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(Theme.background.ignoresSafeArea())
            .navigationTitle(room.link.room)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarLeading) {
                    Button("Leave", systemImage: "xmark") { if seat.status == .seated { isLeaving = true } else { dismiss() } }
                }
            }
            .confirmationDialog("Leave this room?", isPresented: $isLeaving, titleVisibility: .visible) {
                Button("Leave", role: .destructive) { dismiss() }
            }
        }
        .fullScreenCover(item: $round) { round in RapidFirePlayer(game: round.game) { room.score($0) } }
        .onAppear {
            guard !hasJoined else { return }
            hasJoined = true
            room.join()
            UIApplication.shared.isIdleTimerDisabled = true
        }
        .onDisappear {
            // Also called when the round covers this screen, which is not leaving.
            guard round == nil else { return }
            UIApplication.shared.isIdleTimerDisabled = false
            room.leave()
        }
        .onChange(of: scenePhase) { _, phase in
            if phase == .active, seat.status == .over(.lostContact(hadSeat: true)) { room.join() }
        }
    }

    // MARK: In the room

    @ViewBuilder private func seated(_ seat: RoomSeat, _ snapshot: RoomSnapshot) -> some View {
        VStack(spacing: 0) {
            ScrollView {
                VStack(alignment: .leading, spacing: 18) {
                    switch snapshot.phase {
                    case .lobby: lobby(snapshot)
                    case .play: if snapshot.mode == .board { board(seat, snapshot) } else { relay(seat, snapshot) }
                    case .recap, .ended: recap(snapshot)
                    }
                    if seat.hostSharedSomething {
                        Text("The host shared a plan or training session. This app can't open those yet, so nothing was saved.").font(.subheadline).foregroundStyle(Theme.secondary)
                    }
                    if snapshot.phase != .recap { roster(snapshot.seats, turn: snapshot.phase == .play ? snapshot.turnSeat : nil, showsReady: snapshot.phase == .lobby) }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding()
            }
            actions(seat, snapshot).padding([.horizontal, .bottom])
        }
    }

    @ViewBuilder private func lobby(_ snapshot: RoomSnapshot) -> some View {
        title(snapshot.mode == .board ? "Board room" : "Rapid Fire relay")
        Text(snapshot.mode == .board
             ? "One Soldier answers each question aloud. Everyone else scores the answer."
             : "Seats take turns. On your turn, answer as many cards as you can\(snapshot.deck?.timerSec.map { " in \($0) seconds" } ?? "").")
        .foregroundStyle(Theme.secondary)
    }

    @ViewBuilder private func board(_ seat: RoomSeat, _ snapshot: RoomSnapshot) -> some View {
        let round = snapshot.round ?? .init()
        Text("Card \(round.idx + 1) of \(round.total)").font(.subheadline).foregroundStyle(Theme.secondary).monospacedDigit()
        title(seat.isMyTurn ? "You're answering" : "\(seat.turnSeat?.name ?? "The candidate") is answering")
        if let text = snapshot.cardText {
            Panel {
                VStack(alignment: .leading, spacing: 16) {
                    if let category = text.category { Text(category).font(.subheadline).foregroundStyle(Theme.secondary) }
                    Text(text.q).font(.system(.title2, design: .serif, weight: .semibold))
                    if snapshot.lock != nil { Divider(); Text(text.a).font(.title3).accessibilityIdentifier("roomAnswer") }
                }
            }
        } else { Text("The host's card did not come through. Ask them to move to the next one.").foregroundStyle(Theme.secondary) }
    }

    @ViewBuilder private func relay(_ seat: RoomSeat, _ snapshot: RoomSnapshot) -> some View {
        if seat.isMyTurn, seat.mySeat?.done == false {
            title("Your turn")
            Text("Play your round on this phone. Your count of right answers goes to the room.").foregroundStyle(Theme.secondary)
        } else {
            title(seat.turnSeat.map { "\($0.name) is up" } ?? "Between rounds")
            Text("Your Start button appears here when it's your turn.").foregroundStyle(Theme.secondary)
        }
    }

    @ViewBuilder private func recap(_ snapshot: RoomSnapshot) -> some View {
        title("Final scores").accessibilityIdentifier("roomRecap")
        roster(snapshot.seats.sorted { ($0.score, $1.seatNo) > ($1.score, $0.seatNo) }, turn: nil, showsReady: false)
        Text("The host can close the room now.").foregroundStyle(Theme.secondary)
    }

    @ViewBuilder private func actions(_ seat: RoomSeat, _ snapshot: RoomSnapshot) -> some View {
        let card = snapshot.round?.idx ?? 0
        switch (snapshot.phase, snapshot.mode) {
        case (.lobby, _):
            if seat.mySeat?.ready == false { Button("I'm ready", action: room.ready).buttonStyle(PrimaryButtonStyle()).accessibilityIdentifier("roomReady") }
            else { hint("Waiting for the host to start.") }
        case (.play, .relay):
            if seat.isMyTurn, seat.mySeat?.done == false { Button("Start my round") { startRound(snapshot) }.buttonStyle(PrimaryButtonStyle()).accessibilityIdentifier("roomStartRound") }
        case (.play, .board):
            if seat.isMyTurn {
                if snapshot.lock == nil { Button("I've answered", action: room.answered).buttonStyle(PrimaryButtonStyle()).accessibilityIdentifier("roomAnswered") }
                else if selfScored == card || snapshot.lock?.advance == true { hint("Waiting for the host to move on.") }
                else {
                    scoreButtons("Score yourself. This sets when the card comes back for you, and the room doesn't see it.", chosen: nil) { points in
                        selfScored = card
                        if let known = model.content?.cards.first(where: { $0.id == snapshot.cardId }) {
                            _ = model.grade(known, points >= 2 ? .knowIt : points >= 1 ? .somewhat : .needsHelp)
                        }
                        room.askForNextCard()
                    }
                }
            } else if snapshot.lock == nil { hint("The answer appears once they have given theirs.") }
            else {
                scoreButtons("Score the answer you heard.", chosen: given?.card == card ? given?.points : nil) { points in
                    given = (card, points)
                    room.score(points)
                }
            }
        default: EmptyView()
        }
    }

    private func scoreButtons(_ prompt: String, chosen: Int?, _ choose: @escaping (Int) -> Void) -> some View {
        VStack(spacing: 10) {
            hint(prompt)
            HStack(spacing: 8) {
                ForEach([(0, "Missed"), (1, "Partial"), (2, "Nailed it")], id: \.0) { points, label in
                    Button { choose(points) } label: {
                        Text(label).font(.subheadline.weight(.semibold)).frame(maxWidth: .infinity, minHeight: 60)
                            .background(Theme.panel, in: .rect(cornerRadius: 16))
                            .overlay { RoundedRectangle(cornerRadius: 16).strokeBorder(chosen == points ? AnyShapeStyle(.tint) : AnyShapeStyle(Theme.line), lineWidth: chosen == points ? 3 : 1) }
                    }
                    .buttonStyle(.plain)
                    .accessibilityAddTraits(chosen == points ? .isSelected : [])
                    .accessibilityIdentifier("room-score-\(points)")
                }
            }
        }
    }

    private func roster(_ seats: [RoomSnapshot.Seat], turn: Int?, showsReady: Bool) -> some View {
        Panel {
            VStack(spacing: 14) {
                ForEach(seats) { person in
                    HStack {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(person.name + (person.seatNo == room.seat.seatNumber ? " (you)" : "")).font(.headline)
                            if !person.online { Text("Away").font(.subheadline).foregroundStyle(Theme.secondary) }
                            else if person.seatNo == turn { Text("Answering now").font(.subheadline).foregroundStyle(.tint) }
                        }
                        Spacer()
                        if showsReady { Text(person.ready ? "Ready" : "Not ready").foregroundStyle(person.ready ? Theme.good : Theme.secondary) }
                        else { Text("\(person.score)").font(.headline.monospacedDigit()) }
                    }
                    .accessibilityElement(children: .combine)
                }
            }
        }
    }

    /// The round is dealt from this phone's own cards, in the topics the host chose.
    private func startRound(_ snapshot: RoomSnapshot) {
        let all = model.cards
        let topics = RoomDeck.categories(snapshot.deck?.category, among: Array(Set(all.map(\.category))))
        let chosen = topics.map { names in all.filter { names.contains($0.category) } } ?? all
        var rng = SystemRandomNumberGenerator()
        round = Round(game: RapidFireGame(mode: .solo, names: [], cards: chosen.isEmpty ? all : chosen, seconds: snapshot.deck?.timerSec, passedCardsReturn: true, using: &rng))
    }

    // MARK: Before and after

    @ViewBuilder private func over(_ ending: RoomSeat.Ending) -> some View {
        switch ending {
        case .rejected(let reason): message("You couldn't join", reason)
        case .removed(let reason): message("The host removed you", reason)
        case .ended, .hostLeft:
            if let snapshot = room.seat.snapshot, snapshot.phase != .lobby {
                ScrollView {
                    VStack(alignment: .leading, spacing: 18) {
                        title("The room is closed")
                        roster(snapshot.seats, turn: nil, showsReady: false)
                    }
                    .padding()
                }
                Button("Done") { dismiss() }.buttonStyle(PrimaryButtonStyle()).padding()
            } else { message("The room is closed", "The host ended it or lost their connection.") }
        case .lostContact(let hadSeat):
            message(hadSeat ? "Connection lost" : "No answer from the host",
                    hadSeat ? "Your seat is kept for about a minute." : "Check that you're on the same Wi-Fi or hotspot as the host, and that GUIDON is allowed under Local Network in this phone's privacy settings.",
                    retry: hadSeat ? "Rejoin" : "Try again")
        }
    }

    private func message(_ heading: String, _ detail: String, isBusy: Bool = false, retry: String? = nil) -> some View {
        VStack(spacing: 16) {
            Spacer()
            if isBusy { ProgressView().controlSize(.large) }
            title(heading).multilineTextAlignment(.center).accessibilityIdentifier("roomMessage")
            Text(detail).foregroundStyle(Theme.secondary).multilineTextAlignment(.center)
            Spacer()
            if let retry { Button(retry, action: room.join).buttonStyle(PrimaryButtonStyle()) }
            if !isBusy { Button("Close") { dismiss() }.frame(minHeight: 44) }
        }
        .padding()
    }

    private func title(_ text: String) -> some View { Text(text).font(.system(.title, design: .serif, weight: .bold)) }
    private func hint(_ text: String) -> some View { Text(text).font(.subheadline).foregroundStyle(Theme.secondary).multilineTextAlignment(.center).frame(maxWidth: .infinity) }
}
