import AVFoundation
import GuidonCore
import SwiftUI

/// Joining a Study Room that someone else hosts from GUIDON on a computer.
struct RoomJoin: View {
    @AppStorage("roomName") private var name = ""
    @State private var address = ""
    @State private var problem: String?
    @State private var isScanning = false
    @State private var room: RoomConnection?

    var body: some View {
        List {
            Section {
                if CodeScanner.isSupported { Button("Scan the host's code", systemImage: "qrcode.viewfinder", action: scan) }
                HStack {
                    TextField("Or paste the join link", text: $address, axis: .vertical)
                        .lineLimit(1...3)
                        .keyboardType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled()
                        .accessibilityIdentifier("roomLink")
                    PasteButton(payloadType: String.self) { items in
                        guard let text = items.first else { return }
                        Task { @MainActor in address = text }
                    }
                    .labelStyle(.iconOnly).buttonBorderShape(.capsule)
                }
                TextField("Your name in the room", text: $name)
                    .textInputAutocapitalization(.words).autocorrectionDisabled()
                    .accessibilityIdentifier("roomName")
            } footer: {
                if let problem { Text(problem).foregroundStyle(Theme.bad).accessibilityIdentifier("roomProblem") }
                else { Text("Someone hosts the room from GUIDON on a computer. Join the same Wi-Fi or hotspot, then scan the code on their screen.") }
            }
            .listRowBackground(Theme.panel)

            Section {
                Button("Join", action: { join(address) })
                    .buttonStyle(PrimaryButtonStyle())
                    .disabled(address.trimmingCharacters(in: .whitespaces).isEmpty)
                    .accessibilityIdentifier("joinRoom")
                    .listRowInsets(.init()).listRowBackground(Color.clear)
            }

            Section("Before you join") {
                Text("Use personal or off-duty Wi-Fi, or a hotspot. Don't join from a DoD or Army network unless your organization has authorized this app and connection (AR 25-2, DoDI 8510.01).")
                Text("The room sees the name you type here, a random ID made for this room and your scores in it. Your rank, MOS, progress and notes stay on this phone.")
                Text("GUIDON is an unofficial study aid. It is not endorsed by the Army or the Department of Defense.")
            }
            .font(.subheadline)
            .listRowBackground(Theme.panel)
        }
        .paperBackground()
        .navigationTitle("Study Rooms")
        .sheet(isPresented: $isScanning) {
            CodeScanner { text in
                isScanning = false
                address = text
                join(text)
            }
            .ignoresSafeArea()
            .overlay(alignment: .bottom) { Button("Cancel") { isScanning = false }.buttonStyle(PrimaryButtonStyle()).padding() }
        }
        .fullScreenCover(item: $room) { RoomView(room: $0) }
    }

    private func scan() {
        Task {
            if await AVCaptureDevice.requestAccess(for: .video) { isScanning = true }
            else { problem = "GUIDON can't use the camera. Allow it in the phone's Settings, or paste the link here." }
        }
    }

    private func join(_ text: String) {
        do {
            let link = try RoomLink(text)
            problem = nil
            room = RoomConnection(link: link, name: name)
        } catch {
            problem = switch error {
            case .notALink: "That isn't a Study Room link. Scan the code on the host's screen, or paste the link shown with it."
            case .codeOnly: "That's the room's code. It doesn't say where the host is, so scan their code or paste the full link."
            case .incomplete: "Part of this secure link is missing. Copy all of it, or scan the host's code."
            case .notLocal: "Study Rooms only work on your own Wi-Fi or hotspot, and this link leads somewhere else."
            }
        }
    }
}
