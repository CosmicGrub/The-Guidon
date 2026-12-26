#if DEBUG
import Foundation

/// Switches between the tabs by itself and prints how long each switch kept the
/// screen from responding. UI tests can't measure this: reading the screen for a
/// test keeps the app busier than the app does. Not in the build people install.
@MainActor
enum TabTour {
    static let isWanted = ProcessInfo.processInfo.arguments.contains("-tabTour")

    static func run(_ select: (RootView.Tab) -> Void) async {
        try? await Task.sleep(for: .seconds(5))
        for round in 1...3 {
            for tab in [RootView.Tab.board, .reference, .board, .scenarios, .board, .tools, .board, .today] {
                let cpu = processorSeconds()
                let clock = ContinuousClock()
                let start = clock.now
                var longest = Duration.zero
                select(tab)
                while clock.now - start < .seconds(3) {
                    let tick = clock.now
                    try? await Task.sleep(for: .milliseconds(20))
                    longest = max(longest, clock.now - tick)
                }
                say("TOUR \(round) \(tab): blocked \(longest / .milliseconds(1)) ms, processor \(processorSeconds() - cpu) s of \((clock.now - start) / .seconds(1)) s")
            }
        }
        say("TOUR done")
    }

    /// Straight to the output file: `print` would hold the lines back in a buffer.
    private static func say(_ line: String) { FileHandle.standardOutput.write(Data((line + "\n").utf8)) }

    /// Time this app really spent computing, so a slow machine doesn't look like a slow app.
    private static func processorSeconds() -> Double { Double(clock_gettime_nsec_np(CLOCK_PROCESS_CPUTIME_ID)) / 1e9 }
}
#endif
