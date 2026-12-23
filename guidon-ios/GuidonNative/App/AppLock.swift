import LocalAuthentication
import Observation
import SwiftUI
import UIKit

/// Face ID over the app, with the phone's passcode as the fallback.
///
/// The cover is its own window above everything, because a sheet or a
/// full-screen study session would otherwise sit on top of it.
@MainActor @Observable
final class AppLock {
    private(set) var isUnlocked = false
    private(set) var failed = false
    @ObservationIgnored private var isAsking = false
    @ObservationIgnored private var cover: UIWindow?

    func phaseChanged(to phase: ScenePhase, enabled: Bool) {
        guard enabled else {
            cover = nil
            return
        }
        switch phase {
        case .active:
            if isUnlocked { cover = nil } else {
                showCover()
                // The Face ID prompt itself makes the app inactive and active again,
                // so after a refusal wait for the button instead of asking in a loop.
                if !failed { unlock() }
            }
        case .background:
            isUnlocked = false
            failed = false
            showCover()
        default:
            // Hides the screen in the app switcher.
            showCover()
        }
    }

    func unlock() {
        guard !isUnlocked, !isAsking else { return }
        isAsking = true
        failed = false
        Task {
            isUnlocked = await Self.authenticate(reason: "Unlock GUIDON")
            failed = !isUnlocked
            isAsking = false
            if isUnlocked { cover = nil }
        }
    }

    /// Switching the lock on or off both ask first: on proves it will open
    /// again, off proves it's the owner.
    func confirmChange(reason: String) async -> Bool {
        guard await Self.authenticate(reason: reason) else { return false }
        isUnlocked = true
        return true
    }

    private static func authenticate(reason: String) async -> Bool {
        (try? await LAContext().evaluatePolicy(.deviceOwnerAuthentication, localizedReason: reason)) ?? false
    }

    private func showCover() {
        guard cover == nil, let scene = UIApplication.shared.connectedScenes.compactMap({ $0 as? UIWindowScene }).first else { return }
        let window = UIWindow(windowScene: scene)
        window.windowLevel = .alert + 1
        window.rootViewController = UIHostingController(rootView: LockCover(lock: self))
        window.isHidden = false
        cover = window
    }
}

struct LockCover: View {
    let lock: AppLock
    @AppStorage(Appearance.key) private var appearance = Appearance.system

    var body: some View {
        ZStack {
            Theme.background.ignoresSafeArea()
            VStack(spacing: 20) {
                Image(systemName: "lock.fill").font(.largeTitle).foregroundStyle(.tint)
                Text("GUIDON is locked").font(.title2.bold())
                if lock.failed {
                    Button("Unlock") { lock.unlock() }.buttonStyle(.borderedProminent).controlSize(.large)
                }
            }
        }
        .accessibilityAddTraits(.isModal)
        .preferredColorScheme(appearance.colorScheme)
    }
}
