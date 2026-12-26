import CryptoKit
import Foundation
import GuidonCore
import Network
import Observation
import Security

/// Keeps one seat in a Study Room connected to its host over the local network.
///
/// This uses Network framework, not URLSession, so the app needs no exception to
/// the phone's web security rules: a secure link is checked here against the key
/// printed in the link itself, and nothing else in the app talks to a network.
@MainActor @Observable
final class RoomConnection: Identifiable {
    let link: RoomLink
    private(set) var seat: RoomSeat

    @ObservationIgnored private var connection: NWConnection?
    @ObservationIgnored private var clock: Task<Void, Never>?

    init(link: RoomLink, name: String) {
        self.link = link
        seat = RoomSeat(room: link.room, name: name, now: .now)
    }

    /// Joins, or takes the same seat back after losing contact.
    func join() {
        drop()
        let socket = NWProtocolWebSocket.Options()
        socket.autoReplyPing = true
        socket.maximumMessageSize = 8192
        let parameters = link.pin.map { NWParameters(tls: Self.tls(pinnedTo: $0)) } ?? .tcp
        parameters.defaultProtocolStack.applicationProtocols.insert(socket, at: 0)
        let connection = NWConnection(to: .url(link.socketURL), using: parameters)
        self.connection = connection
        let hello = seat.hello(now: .now)
        connection.stateUpdateHandler = { [weak self, weak connection] state in
            MainActor.assumeIsolated {
                guard let self, let connection, connection === self.connection else { return }
                switch state {
                case .ready:
                    self.send(hello)
                    self.listen(on: connection)
                case .failed: self.seat.lostConnection(); self.drop()
                // .waiting covers "allow local network access?", so give the person time; the clock ends it.
                default: break
                }
            }
        }
        connection.start(queue: .main)
        clock = Task { [weak self] in
            while !Task.isCancelled {
                try? await Task.sleep(for: .milliseconds(500))
                guard let self, !Task.isCancelled else { return }
                self.seat.checkContact(now: .now)
                self.stopIfOver()
            }
        }
    }

    func leave() {
        if let connection, seat.status == .seated {
            let goodbye = Data(seat.goodbye().utf8)
            connection.send(content: goodbye, contentContext: Self.text, completion: .contentProcessed { _ in connection.cancel() })
            self.connection = nil
        }
        drop()
    }

    func ready() { send(seat.ready()) }
    func answered() { send(seat.answered()) }
    func askForNextCard() { send(seat.askForNextCard()) }
    func score(_ value: Int) { send(seat.score(value)) }

    // MARK: The connection

    private static var text: NWConnection.ContentContext {
        .init(identifier: "room", metadata: [NWProtocolWebSocket.Metadata(opcode: .text)])
    }

    private func send(_ message: String) {
        connection?.send(content: Data(message.utf8), contentContext: Self.text, completion: .contentProcessed { _ in })
    }

    private func listen(on connection: NWConnection) {
        connection.receiveMessage { [weak self, weak connection] data, context, _, error in
            let arrival = Arrival(data, context, error)
            MainActor.assumeIsolated {
                guard let self, let connection, connection === self.connection else { return }
                switch arrival {
                case .message(let text): if let reply = self.seat.receive(text, now: .now) { self.send(reply) }
                case .closed(let code): if let code { self.seat.closed(code: code) } else { self.seat.lostConnection() }
                case .other: break
                }
                self.stopIfOver()
                if connection === self.connection { self.listen(on: connection) }
            }
        }
    }

    private enum Arrival: Sendable {
        case message(String), closed(UInt16?), other

        nonisolated init(_ data: Data?, _ context: NWConnection.ContentContext?, _ error: NWError?) {
            let metadata = context?.protocolMetadata(definition: NWProtocolWebSocket.definition) as? NWProtocolWebSocket.Metadata
            switch metadata?.opcode {
            case .text: self = .message(String(decoding: data ?? Data(), as: UTF8.self))
            case .close: if case .privateCode(let code) = metadata?.closeCode { self = .closed(code) } else { self = .closed(nil) }
            case .some where error == nil: self = .other
            default: self = .closed(nil)
            }
        }
    }

    private func stopIfOver() {
        if case .over = seat.status { drop() }
    }

    private func drop() {
        clock?.cancel()
        clock = nil
        connection?.cancel()
        connection = nil
    }

    // MARK: Proving it is the right host

    private static func tls(pinnedTo pin: String) -> NWProtocolTLS.Options {
        let options = NWProtocolTLS.Options()
        sec_protocol_options_set_verify_block(options.securityProtocolOptions, { _, trust, finish in
            finish(publicKeyHash(sec_trust_copy_ref(trust).takeRetainedValue()) == pin)
        }, .main)
        return options
    }

    /// The host makes its own certificate with a P-256 key. iOS hands back only the
    /// key's point, so the standard header is put in front before hashing.
    nonisolated private static func publicKeyHash(_ trust: SecTrust) -> String? {
        guard let certificate = (SecTrustCopyCertificateChain(trust) as? [SecCertificate])?.first,
              let key = SecCertificateCopyKey(certificate),
              let point = SecKeyCopyExternalRepresentation(key, nil) as Data?, point.count == 65 else { return nil }
        let header: [UInt8] = [0x30, 0x59, 0x30, 0x13, 0x06, 0x07, 0x2A, 0x86, 0x48, 0xCE, 0x3D, 0x02, 0x01,
                               0x06, 0x08, 0x2A, 0x86, 0x48, 0xCE, 0x3D, 0x03, 0x01, 0x07, 0x03, 0x42, 0x00]
        return SHA256.hash(data: Data(header) + point).map { String(format: "%02x", $0) }.joined()
    }
}
