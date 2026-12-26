import SwiftUI

@main
struct GuidonApp: App {
    @State private var model = AppModel()

    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(model)
                .task { await model.start() }
        }
    }
}

struct RootView: View {
    enum Tab: Hashable { case today, board, scenarios, reference, tools }

    @Environment(AppModel.self) private var model
    @Environment(\.scenePhase) private var scenePhase
    @State private var tab = Tab.today
    @State private var lock = AppLock()
    @AppStorage(Appearance.key) private var appearance = Appearance.system

    var body: some View {
        TabView(selection: $tab) {
            SwiftUI.Tab("Today", systemImage: "sun.max", value: Tab.today) { TodayView(tab: $tab) }
            SwiftUI.Tab("Board", systemImage: "rectangle.on.rectangle.angled", value: Tab.board) { BoardView() }
            SwiftUI.Tab("Scenarios", systemImage: "signpost.right.and.left", value: Tab.scenarios) { ScenarioListView() }
            SwiftUI.Tab("Reference", systemImage: "books.vertical", value: Tab.reference) { ReferenceView() }
            SwiftUI.Tab("Tools", systemImage: "wrench.and.screwdriver", value: Tab.tools) { ToolsView() }
        }
        #if DEBUG
        .task { if TabTour.isWanted { await TabTour.run { tab = $0 } } }
        #endif
        .environment(lock)
        .preferredColorScheme(appearance.colorScheme)
        .alert("Something needs your attention", isPresented: Binding(get: { model.problem != nil }, set: { if !$0 { model.problem = nil } })) {
            Button("OK") {}
        } message: { Text(model.problem ?? "") }
        .onChange(of: scenePhase, initial: true) { _, phase in
            lock.phaseChanged(to: phase, enabled: model.lockEnabled)
            if phase == .background { model.saveNow() }
        }
    }
}
