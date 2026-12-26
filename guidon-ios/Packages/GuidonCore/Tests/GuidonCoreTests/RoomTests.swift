import Foundation
import Testing
@testable import GuidonCore

private struct RoomVectors: Decodable {
    struct Room: Decodable { var room, name, fingerprint: String; var steps: [Step] }
    struct Step: Decodable { var send: String?; var value: Int?; var wire: JSON?; var receive: String?; var replies: [JSON]?; var view: View? }
    struct View: Decodable {
        var join: String, seq: Int, seatNo: Int?, phase: String, mode: String?, turnSeat: Int?, question, answer: String?, locked: Bool, seats: [String]
    }
    var rooms: [Room]
    var codes: [[String]]

    static func load() throws -> RoomVectors {
        let url = try #require(Bundle.module.url(forResource: "room-vectors", withExtension: "json", subdirectory: "Fixtures"))
        return try JSONDecoder().decode(RoomVectors.self, from: Data(contentsOf: url))
    }
}

/// Any JSON, compared by value so key order doesn't matter.
private enum JSON: Decodable, Equatable {
    case null, number(Double), text(String), list([JSON]), object([String: JSON])
    init(from decoder: Decoder) throws {
        let c = try decoder.singleValueContainer()
        if c.decodeNil() { self = .null }
        else if let v = try? c.decode(Double.self) { self = .number(v) }
        else if let v = try? c.decode(String.self) { self = .text(v) }
        else if let v = try? c.decode([JSON].self) { self = .list(v) }
        else { self = .object(try c.decode([String: JSON].self)) }
    }
    init(_ text: String) throws { self = try JSONDecoder().decode(JSON.self, from: Data(text.utf8)) }
}

private let start = Date(timeIntervalSince1970: 1_000)

@Suite struct RoomTests {
    @Test func followsTheWebAppMessageForMessage() throws {
        for vector in try RoomVectors.load().rooms {
            var seat = RoomSeat(room: vector.room, name: vector.name, fingerprint: vector.fingerprint, now: start)
            for step in vector.steps {
                if let send = step.send {
                    let said = switch send {
                    case "hello": seat.hello(now: start)
                    case "ready": seat.ready()
                    case "answered": seat.answered()
                    case "askForNextCard": seat.askForNextCard()
                    default: seat.score(step.value ?? 0)
                    }
                    #expect(try JSON(said) == step.wire)
                } else {
                    let reply = seat.receive(try #require(step.receive), now: start)
                    #expect(try [reply].compactMap { $0 }.map { try JSON($0) } == step.replies)
                    try expect(seat, matches: try #require(step.view))
                }
            }
        }
    }

    private func expect(_ seat: RoomSeat, matches view: RoomVectors.View) throws {
        let join = switch seat.status {
        case .connecting: "hello"
        case .waiting: "pending"
        case .waitingForRound: "admitted"
        case .seated: "seated"
        case .over(.ended): "ended"
        case .over(.hostLeft): "host-left"
        case .over(.rejected): "rejected"
        case .over(.removed): "kicked"
        case .over(.lostContact): "network-lost"
        }
        #expect(join == view.join)
        #expect(seat.seatNumber == view.seatNo)
        guard let snapshot = seat.snapshot else { #expect(view.seq == 0); return }
        #expect(snapshot.seq == view.seq)
        #expect(snapshot.phase.rawValue == view.phase)
        #expect(snapshot.mode.rawValue == view.mode)
        #expect(snapshot.turnSeat == view.turnSeat)
        #expect(snapshot.cardText?.q == view.question)
        #expect(snapshot.cardText?.a == view.answer)
        #expect((snapshot.lock != nil) == view.locked)
        #expect(snapshot.seats.map { "\($0.name)|\($0.score)|\($0.ready)|\($0.done)|\($0.online)" } == view.seats)
    }

    private func seated() throws -> RoomSeat {
        let vector = try #require(try RoomVectors.load().rooms.first)
        var seat = RoomSeat(room: vector.room, name: vector.name, fingerprint: vector.fingerprint, now: start)
        for step in vector.steps {
            if let text = step.receive { _ = seat.receive(text, now: start) }
            if seat.status == .seated { break }
        }
        #expect(seat.status == .seated)
        return seat
    }

    @Test func silenceEndsTheRoomAndTheSeatCanBeTakenBack() throws {
        var seat = try seated()
        for second in 1...15 { seat.checkContact(now: start + Double(second)) }
        #expect(seat.status == .seated)
        seat.checkContact(now: start + 15.5)
        #expect(seat.status == .over(.lostContact(hadSeat: true)))
        let again = seat.hello(now: start + 20)
        #expect(again.contains("\"resume\":\"TOKEN"))
        #expect(seat.status == .connecting)
        // The host no longer has the seat, so the next try starts over.
        _ = seat.receive(#"{"to":null,"f":{"v":1,"t":"reject","room":"ALPHA-BRAVO-42","seq":0,"from":"HOSTAAAA","body":{"reason":"No."}}}"#, now: start + 21)
        #expect(seat.status == .over(.rejected("No.")))
        #expect(!seat.hello(now: start + 22).contains("resume"))
    }

    @Test func onlyVisibleChangesRedrawTheRoom() throws {
        let before = try seated()
        var seat = before
        seat.checkContact(now: start + 1)
        #expect(!seat.looksDifferent(from: before))
        seat.lostConnection()
        #expect(seat.looksDifferent(from: before))
    }

    @Test func aPausedAppGetsTimeToCatchUp() throws {
        var seat = try seated()
        seat.checkContact(now: start + 40)
        #expect(seat.status == .seated)
        for second in 41...55 { seat.checkContact(now: start + Double(second)) }
        #expect(seat.status == .seated)
        seat.checkContact(now: start + 56)
        #expect(seat.status == .over(.lostContact(hadSeat: true)))
    }

    @Test func nobodyAnsweringIsNotALostSeat() {
        var seat = RoomSeat(room: "ALPHA-BRAVO-42", name: "A", now: start)
        for second in 1...16 { seat.checkContact(now: start + Double(second)) }
        #expect(seat.status == .over(.lostContact(hadSeat: false)))
        #expect(!seat.hasHeardFromHost)
    }

    @Test func badMessagesChangeNothing() throws {
        var seat = try seated()
        let before = seat.snapshot
        func frame(_ type: String, _ body: String, v: Int = 1, room: String = "ALPHA-BRAVO-42", from: String = "HOSTAAAA") -> String {
            #"{"to":null,"f":{"v":\#(v),"t":"\#(type)","room":"\#(room)","seq":99,"from":"\#(from)","body":\#(body)}}"#
        }
        let bad = ["", "[]", "{", frame("end", "{}", v: 2), frame("end", "{}", room: "ALPHA-BRAVO-43"), frame("end", "{}", from: "SOMEONEE"),
                   frame("end", "{}", from: "host"), frame("snapshot", "{}"), frame("reject", #"{"reason":"x"}"#), frame("mystery", "{}"),
                   frame("end", #"{"reason":"\#(String(repeating: "x", count: 5000))"}"#)]
        for text in bad {
            let reply = seat.receive(text, now: start)
            #expect(reply == nil)
            #expect(seat.status == .seated)
            #expect(seat.snapshot == before)
        }
    }

    @Test func namesFitTheRoom() {
        #expect(RoomSeat(room: "ALPHA-BRAVO-42", name: "  ", now: start).name == "GUEST")
        let long = RoomSeat(room: "ALPHA-BRAVO-42", name: String(repeating: "🎖️", count: 20), now: start).name
        #expect(long.utf16.count <= 24 && long.first == "🎖️")
        let fingerprint = RoomSeat.newFingerprint()
        #expect(fingerprint.wholeMatch(of: /[A-Z2-7]{8}/) != nil)
    }

    @Test func readsJoinLinks() throws {
        let plain = try RoomLink(" http://192.168.1.20:8787/j/alpha-bravo-42 ")
        #expect(plain.socketURL.absoluteString == "ws://192.168.1.20:8787/ws?room=ALPHA-BRAVO-42&role=peer")
        #expect(try RoomLink("10.0.0.5:8787/j/ALPHA-BRAVO-42/?x=1").host == "10.0.0.5:8787")
        let pin = String(repeating: "0a", count: 32)
        let secure = try RoomLink("https://192.168.1.20:8788/j/ALPHA-BRAVO-42#pin=\(pin)")
        #expect(secure.pin == pin)
        #expect(secure.socketURL.scheme == "wss")

        func problem(_ text: String) -> RoomLink.Problem? {
            do { _ = try RoomLink(text); return nil } catch { return error }
        }
        #expect(problem("alpha bravo 42") == .codeOnly)
        #expect(problem("https://192.168.1.20:8788/j/ALPHA-BRAVO-42") == .incomplete)
        #expect(problem("https://192.168.1.20:8788/j/ALPHA-BRAVO-42#pin=\(pin.uppercased())") == .incomplete)
        #expect(problem("http://example.com/j/ALPHA-BRAVO-42") == .notLocal)
        #expect(problem("http://172.32.0.1/j/ALPHA-BRAVO-42") == .notLocal)
        for text in ["", "hello", "http://192.168.1.20/j/ALPHA-NOPE-42", "http://192.168.1.20/ALPHA-BRAVO-42", "ftp://192.168.1.20/j/ALPHA-BRAVO-42"] {
            #expect(problem(text) == .notALink)
        }
    }

    @Test func readsMixedDecks() throws {
        let codes = try RoomVectors.load().codes
        for pair in codes { #expect(RoomDeck.code(pair[0]) == pair[1]) }
        let all = codes.map { $0[0] }
        #expect(RoomDeck.categories(nil, among: all) == nil)
        #expect(RoomDeck.categories(all[1], among: all) == [all[1]])
        #expect(RoomDeck.categories("Mixed deck #" + codes[0][1] + codes[2][1], among: all) == [all[0], all[2]])
        #expect(RoomDeck.categories("Mixed deck #zzzzz", among: all) == [])
    }
}
