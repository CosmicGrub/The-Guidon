import Foundation

/// Where a Study Room is, read from the link its host shows.
public struct RoomLink: Equatable, Sendable {
    public enum Problem: Error, Equatable, Sendable {
        case notALink
        /// A room code alone. It names the room but not how to reach it.
        case codeOnly
        /// The link says it is secure but the part that proves it is missing.
        /// It is never opened without that proof.
        case incomplete
        /// An unprotected link that leads somewhere other than the local network.
        case notLocal
    }

    /// `host:port`, or just the host when the link has no port.
    public let host: String
    public let room: String
    /// SHA-256 of the host's public key, in hex. nil for a plain link.
    public let pin: String?

    public init(_ text: String) throws(Problem) {
        let text = text.trimmingCharacters(in: .whitespacesAndNewlines)
        if Self.isRoomCode(Self.normalized(text)) { throw .codeOnly }
        guard let url = URLComponents(string: text.contains("://") ? text : "http://" + text),
              let scheme = url.scheme?.lowercased(), scheme == "http" || scheme == "https",
              let name = url.host, !name.isEmpty else { throw .notALink }
        let path = url.path.split(separator: "/")
        guard path.count == 2, path[0] == "j" else { throw .notALink }
        room = path[1].uppercased()
        guard Self.isRoomCode(room) else { throw .notALink }
        host = name + (url.port.map { ":\($0)" } ?? "")
        if scheme == "https" {
            guard let fragment = url.fragment, fragment.hasPrefix("pin=") else { throw .incomplete }
            let hex = fragment.dropFirst(4)
            guard hex.utf8.count == 64, hex.allSatisfy({ "0123456789abcdef".contains($0) }) else { throw .incomplete }
            pin = String(hex)
        } else {
            guard Self.isLocal(name) else { throw .notLocal }
            pin = nil
        }
    }

    public var socketURL: URL { URL(string: "\(pin == nil ? "ws" : "wss")://\(host)/ws?room=\(room)&role=peer")! }

    static func isRoomCode(_ text: String) -> Bool {
        let parts = text.split(separator: "-", omittingEmptySubsequences: false)
        return parts.count == 3 && words.contains(String(parts[0])) && words.contains(String(parts[1]))
            && parts[2].utf8.count == 2 && parts[2].utf8.allSatisfy { (48...57).contains($0) }
    }

    /// "alpha bravo 42" and "Alpha-Bravo-42" are the same code.
    private static func normalized(_ text: String) -> String {
        text.uppercased().split { !$0.isLetter && !$0.isNumber }.joined(separator: "-")
    }

    static func isLocal(_ name: String) -> Bool {
        let name = name.lowercased().trimmingCharacters(in: ["[", "]"])
        if name.contains(":") { return name == "::1" || name.hasPrefix("fe80:") || name.hasPrefix("fc") || name.hasPrefix("fd") }
        let parts = name.split(separator: ".", omittingEmptySubsequences: false).map { UInt8($0) }
        if parts.count == 4, let a = parts[0], let b = parts[1], parts[2] != nil, parts[3] != nil {
            return a == 10 || a == 127 || (a == 172 && (16...31).contains(b)) || (a == 192 && b == 168) || (a == 169 && b == 254)
        }
        return name == "localhost" || name.hasSuffix(".local") || (!name.contains(".") && !name.allSatisfy(\.isNumber))
    }

    private static let words: Set = [
        "ALPHA", "BRAVO", "CHARLIE", "DELTA", "ECHO", "FOXTROT", "GOLF", "HOTEL", "INDIA", "JULIET", "KILO", "LIMA", "MIKE",
        "NOVEMBER", "OSCAR", "PAPA", "QUEBEC", "ROMEO", "SIERRA", "TANGO", "UNIFORM", "VICTOR", "WHISKEY", "XRAY", "YANKEE", "ZULU",
    ]
}

/// What the host says the room looks like. Every update carries the whole of it.
public struct RoomSnapshot: Decodable, Equatable, Sendable {
    public enum Phase: String, Decodable, Sendable { case lobby, play, recap, ended }
    /// relay: each seat plays a timed round in turn. board: one candidate answers and the rest score.
    public enum Mode: String, Decodable, Sendable { case relay, board }

    public struct CardText: Decodable, Equatable, Sendable { public var q, a: String; public var category: String? }
    public struct Lock: Decodable, Equatable, Sendable { public var scored: [Int]?; public var advance: Bool? }
    public struct Round: Decodable, Equatable, Sendable { public var idx = 0; public var total = 0 }
    public struct Deck: Decodable, Equatable, Sendable { public var category: String?; public var timerSec: Int? }
    public struct Seat: Decodable, Equatable, Sendable, Identifiable {
        public var seatNo: Int
        public var name, fp: String
        public var score: Int
        public var online, ready, done: Bool
        public var id: Int { seatNo }
    }

    public var phase: Phase
    public var mode: Mode
    public var seq: Int
    public var room: String
    public var hostSeat: Int
    public var cardId: String?
    public var cardText: CardText?
    public var turnSeat: Int?
    /// Set once the candidate has answered: the answer may be shown and scored.
    public var lock: Lock?
    public var round: Round?
    public var seats: [Seat]
    public var deck: Deck?

    var isSound: Bool {
        seq >= 0 && RoomLink.isRoomCode(room) && seats.count <= 20 && (cardId?.count ?? 0) <= 40
            && (cardText.map { $0.q.count <= 1500 && $0.a.count <= 1500 } ?? true)
            && (deck?.timerSec.map { (1...3600).contains($0) } ?? true)
            && (round.map { (0...9999).contains($0.idx) && (0...9999).contains($0.total) } ?? true)
            && seats.allSatisfy { $0.name.count <= 24 && $0.score >= 0 }
    }
}

/// One seat in someone else's Study Room. Holds no connection and no clock: it is
/// handed the text that arrives and the time, and gives back the text to send.
/// The rules are those of the web app's `room-schema.js` and `studygroup.js`.
public struct RoomSeat: Sendable {
    public enum Status: Equatable, Sendable {
        case connecting
        /// The host has been asked and has not let this seat in yet.
        case waiting
        /// Let in, but a round is running. The seat opens when it ends.
        case waitingForRound
        case seated
        case over(Ending)
    }
    public enum Ending: Equatable, Sendable {
        case rejected(String), removed(String), ended, hostLeft
        /// The seat is kept for a short while, so joining again picks it back up.
        case lostContact(hadSeat: Bool)
    }

    public static let nameLimit = 24
    static let silenceLimit: TimeInterval = 15
    static let pause: TimeInterval = 3
    static let largestMessage = 4096 + 64

    public let room: String
    public let name: String
    public let fingerprint: String
    public private(set) var status = Status.connecting
    public private(set) var snapshot: RoomSnapshot?
    public private(set) var seatNumber: Int?
    /// The host shared a plan or a session, which this app can't open. Nothing is kept.
    public private(set) var hostSharedSomething = false
    private var token: String?
    private var host: String?
    private var lastHeard: Date
    private var lastChecked: Date

    public init(room: String, name: String, fingerprint: String = Self.newFingerprint(), now: Date) {
        self.room = room
        let trimmed = name.trimmingCharacters(in: .whitespacesAndNewlines)
        // The web app counts UTF-16 units, so an emoji is longer than one letter.
        var clipped = ""
        for c in trimmed where clipped.utf16.count + c.utf16.count <= Self.nameLimit { clipped.append(c) }
        self.name = clipped.isEmpty ? "GUEST" : clipped
        self.fingerprint = fingerprint
        lastHeard = now
        lastChecked = now
    }

    /// Random for every room, so two rooms can't tell it was the same phone.
    public static func newFingerprint() -> String { String((0..<8).map { _ in "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".randomElement()! }) }

    public var hasHeardFromHost: Bool { host != nil }
    public var mySeat: RoomSnapshot.Seat? { snapshot?.seats.first { $0.seatNo == seatNumber } }
    public var turnSeat: RoomSnapshot.Seat? { snapshot?.seats.first { $0.seatNo == snapshot?.turnSeat } }
    public var isMyTurn: Bool { seatNumber != nil && snapshot?.turnSeat == seatNumber }

    /// False when only the bookkeeping moved on, such as when the host was last heard.
    public func looksDifferent(from other: RoomSeat) -> Bool {
        status != other.status || snapshot != other.snapshot || seatNumber != other.seatNumber || hostSharedSomething != other.hostSharedSomething
    }

    // MARK: Sending

    /// Send first on every connection. With a seat already held it asks for that seat back.
    /// "guest" tells the host to send each card's text, so differing content never matters.
    public mutating func hello(now: Date) -> String {
        status = .connecting
        lastHeard = now
        lastChecked = now
        var body: [String: Value] = ["name": .text(name), "bankSig": .text("guest")]
        if let token { body["resume"] = .text(token) }
        return message("hello", body)
    }

    public func ready() -> String { intent("ready") }
    public func answered() -> String { intent("answer") }
    public func askForNextCard() -> String { intent("advance-request") }
    public func score(_ value: Int) -> String {
        var body: [String: Value] = ["value": .number(min(999, max(0, value)))]
        if snapshot?.mode == .board, let id = snapshot?.cardId { body["cardId"] = .text(id) }
        return intent("score", body)
    }
    public func goodbye() -> String { message("bye", [:]) }

    // MARK: Receiving

    /// Takes in one message and returns the reply it calls for, if any. Anything
    /// malformed, too large, from another room or not from the host changes nothing.
    public mutating func receive(_ text: String, now: Date) -> String? {
        if case .over = status { return nil }
        guard text.utf8.count <= Self.largestMessage,
              let frame = try? JSONDecoder().decode(Wire.self, from: Data(text.utf8)).f,
              frame.v == 1, frame.seq >= 0, Self.isFingerprint(frame.from),
              frame.t == "reject" || frame.room == room,
              host == nil || frame.from == host else { return nil }
        let body = frame.body
        switch frame.t {
        case "admit":
            guard status != .seated, body.pending != nil else { return nil }
            status = body.atBoundary == true ? .waitingForRound : .waiting
        case "welcome":
            guard let new = body.snapshot, new.isSound, new.room == room, let seat = body.seatNo, let token = body.token,
                  (1...48).contains(token.count) else { return nil }
            seatNumber = seat
            self.token = token
            // A late repeat of the welcome must not take a seated device back in time.
            if status != .seated || new.seq >= (snapshot?.seq ?? 0) { snapshot = new }
            status = .seated
        case "snapshot":
            guard status == .seated, let new = body.snapshot, new.isSound, new.room == room, new.seq > (snapshot?.seq ?? -1) else { return nil }
            snapshot = new
        case "offer":
            guard status == .seated else { return nil }
            hostSharedSomething = true
        case "reject":
            guard status != .seated, let reason = body.reason, reason.count <= 160 else { return nil }
            token = nil
            status = .over(.rejected(reason))
            return nil
        case "kick":
            guard body.seatNo != nil else { return nil }
            token = nil
            status = .over(.removed(String((body.reason ?? "").prefix(160))))
        case "end":
            snapshot?.phase = .ended
            status = .over(.ended)
        case "bye": status = .over(.hostLeft)
        case "ping":
            guard let n = body.n, n >= 0 else { return nil }
            host = frame.from
            lastHeard = now
            return message("pong", ["n": .number(n)])
        case "pong": break
        default: return nil
        }
        host = frame.from
        lastHeard = now
        return nil
    }

    /// Call about twice a second. Ends the room when the host has gone quiet.
    /// A long gap between calls means the phone paused the app, not that the host
    /// left: messages may be waiting to be read, so the silence is counted afresh.
    public mutating func checkContact(now: Date) {
        if case .over = status { return }
        if now.timeIntervalSince(lastChecked) > Self.pause { lastHeard = now }
        lastChecked = now
        if now.timeIntervalSince(lastHeard) > Self.silenceLimit { lostConnection() }
    }

    public mutating func lostConnection() {
        if case .over = status { return }
        status = .over(.lostContact(hadSeat: token != nil))
    }

    /// The connection was closed on purpose, with the room server's own reason code.
    public mutating func closed(code: UInt16) {
        if case .over = status { return }
        switch code {
        case 4000: status = .over(.hostLeft)
        case 4004: status = .over(.rejected("Room is full."))
        case 4006: status = .over(.rejected("That seat is already in use."))
        case 4007: status = .over(.rejected("There is no room with that code here. Ask the host for a new link."))
        default: lostConnection()
        }
    }

    // MARK: Wire format

    private static func isFingerprint(_ text: String) -> Bool {
        text.utf8.count == 8 && text.utf8.allSatisfy { (65...90).contains($0) || (50...55).contains($0) }
    }

    private struct Wire: Decodable { var f: Frame }
    private struct Frame: Decodable { var v: Int, t: String, room: String, seq: Int, from: String, body: Body }
    private struct Body: Decodable {
        var pending, atBoundary: Bool?
        var seatNo, n: Int?
        var token, reason: String?
        var snapshot: RoomSnapshot?
    }

    private enum Value: Encodable {
        case text(String), number(Int)
        func encode(to encoder: Encoder) throws {
            var c = encoder.singleValueContainer()
            switch self {
            case .text(let s): try c.encode(s)
            case .number(let n): try c.encode(n)
            }
        }
    }
    private struct Outgoing: Encodable {
        struct Frame: Encodable { var v = 1; var t, room: String; var seq: Int; var from: String; var body: [String: Value] }
        var to: String?
        var f: Frame
        enum CodingKeys: CodingKey { case to, f }
        func encode(to encoder: Encoder) throws {
            var c = encoder.container(keyedBy: CodingKeys.self)
            try c.encode(to, forKey: .to)
            try c.encode(f, forKey: .f)
        }
    }

    private func intent(_ kind: String, _ body: [String: Value] = [:]) -> String { message("intent", body.merging(["kind": .text(kind)]) { $1 }) }

    private func message(_ type: String, _ body: [String: Value]) -> String {
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.sortedKeys, .withoutEscapingSlashes]
        let frame = Outgoing.Frame(t: type, room: room, seq: snapshot?.seq ?? 0, from: fingerprint, body: body)
        // Only strings and whole numbers go in, so this can't fail.
        return String(decoding: try! encoder.encode(Outgoing(f: frame)), as: UTF8.self)
    }
}

/// Which topics a room's deck covers. A host can mix several by sending a short
/// code for each, which any device turns back into names from its own cards.
public enum RoomDeck {
    public static func categories(_ label: String?, among all: [String]) -> [String]? {
        guard let label, !label.isEmpty, label != "All" else { return nil }
        if let codes = label.wholeMatch(of: /Mixed deck #([0-9a-z]*)/)?.1 {
            let wanted = Set(stride(from: 0, to: codes.count, by: 5).map { String(codes.dropFirst($0).prefix(5)) })
            return all.filter { wanted.contains(code($0)) }
        }
        if label.hasPrefix("Multi: ") {
            let names = Set(label.dropFirst(7).split(separator: "+").map { $0.trimmingCharacters(in: .whitespaces) })
            return all.filter(names.contains)
        }
        return all.filter { $0 == label }
    }

    static func code(_ name: String) -> String {
        var h: UInt32 = 0x811c9dc5
        for unit in name.utf16 {
            h = (h ^ UInt32(unit & 0xff)) &* 16777619
            h = (h ^ UInt32(unit >> 8)) &* 16777619
        }
        let text = String(h % 60466176, radix: 36)
        return String(repeating: "0", count: 5 - text.count) + text
    }
}
