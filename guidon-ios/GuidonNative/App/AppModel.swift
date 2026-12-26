import Foundation
import GuidonCore
import Observation
import OSLog

/// Owns the bundled content and the Soldier's progress. Views read from it and
/// change progress only through it, so every change is saved.
@MainActor @Observable
final class AppModel {
    private(set) var content: StudyContent?
    private(set) var search: SearchIndex?
    /// Forms, tables and pages. Read from disk the first time a tool needs it.
    private(set) var handbook: Handbook?
    private(set) var loadTime: Duration?
    private(set) var progress = StudyProgress()
    /// A plain-language message for something that did not work.
    var problem: String?

    var lockEnabled: Bool { didSet { defaults.set(lockEnabled, forKey: "lockEnabled") } }
    var hapticsEnabled: Bool { didSet { defaults.set(hapticsEnabled, forKey: "hapticsEnabled") } }

    @ObservationIgnored private let defaults = UserDefaults.standard
    @ObservationIgnored private let store: ProgressStore
    @ObservationIgnored private var saveTask: Task<Void, Never>?
    @ObservationIgnored private let log = Logger(subsystem: "app.guidon.native", category: "model")
    /// Off when the saved file could not be read or moved aside, so it is never overwritten.
    @ObservationIgnored private var canSave = true

    init() {
        #if DEBUG
        if ProcessInfo.processInfo.arguments.contains("-resetForUITests") {
            defaults.removePersistentDomain(forName: Bundle.main.bundleIdentifier!)
            try? FileManager.default.removeItem(at: ProgressStore.defaultURL)
        }
        #endif
        lockEnabled = defaults.bool(forKey: "lockEnabled")
        hapticsEnabled = defaults.object(forKey: "hapticsEnabled") as? Bool ?? true
        store = ProgressStore(url: ProgressStore.defaultURL)
        switch store.load() {
        case .none: break
        case .loaded(let saved): progress = saved
        case .setAside: problem = "Your saved progress could not be read, so GUIDON started fresh. The damaged file was kept on this phone and was not deleted."
        case .unreadable:
            canSave = false
            problem = "Your saved progress can't be opened right now. Nothing has been changed. Close GUIDON, unlock your phone and open it again. Anything you study before then won't be saved."
        }
    }

    func start() async {
        guard content == nil else { return }
        let clock = ContinuousClock()
        let began = clock.now
        guard let url = Bundle.main.url(forResource: "content", withExtension: "json") else {
            problem = "The study content is missing from this copy of the app. Please install it again."
            return
        }
        do {
            content = try await Task.detached(priority: .userInitiated) { try StudyContent.load(from: url) }.value
            loadTime = clock.now - began
            log.info("content ready in \(String(describing: self.loadTime), privacy: .public)")
        } catch {
            log.error("content failed: \(error, privacy: .public)")
            problem = "The study content could not be opened. Please install the app again."
        }
        await rebuildSearch()
    }

    func loadHandbook() async {
        guard handbook == nil else { return }
        guard let url = Bundle.main.url(forResource: "reference", withExtension: "json"),
              let loaded = try? await Task.detached(priority: .userInitiated, operation: { try Handbook.load(from: url) }).value else {
            log.error("handbook failed to load")
            problem = "This part of the app could not be opened. Please install the app again."
            return
        }
        handbook = loaded
    }

    // MARK: Content the Soldier can see

    var cards: [Card] { content?.cards.filter { progress.filter.allows(tiers: $0.tiers, mos: $0.mos) } ?? [] }
    var scenarios: [Scenario] { content?.scenarios.filter { progress.filter.allows(tiers: $0.tiers, mos: $0.mos) } ?? [] }

    func dueCount(now: Date = .now) -> Int { cards.count { progress.reviews[$0.id]?.isDue(at: now) ?? false } }

    // MARK: Changes

    /// Returns a sentence to show when a recall came too early to move the card's date.
    func grade(_ card: Card, _ grade: Grade) -> String? {
        let result = progress.grade(card, grade, now: .now)
        save()
        guard result.wasEarly else { return nil }
        let when = result.state.dueDate.formatted(.relative(presentation: .named))
        return "Extra practice. This card still comes back \(when)."
    }

    var tools: ToolData { progress.tools ?? ToolData() }

    func updateTools(_ change: (inout ToolData) -> Void) {
        var tools = self.tools
        change(&tools)
        guard tools != self.tools else { return }
        progress.tools = tools
        save()
    }

    func toggleStar(_ card: Card) {
        progress.toggleStar(card.id)
        save()
    }

    func record(_ run: ScenarioRun) {
        let isTraining = run.scenario.isTraining
        progress.record(.init(scenarioID: run.scenario.id, title: run.scenario.title, date: .now,
                              total: isTraining ? 0 : run.total, percent: isTraining ? run.percentCorrect : nil))
        save()
    }

    func setBoardDay(_ date: Date?) {
        progress.boardDay = date.map { LocalDay.string($0) }
        save()
    }

    func setTier(_ tier: String?) {
        progress.tier = tier
        filterChanged()
    }

    func setMOS(_ code: String, on: Bool) {
        if on { progress.mosOptIn.insert(code) } else { progress.mosOptIn.remove(code) }
        filterChanged()
    }

    /// Accepts a backup from the web or Android app, or a copy this app saved.
    func restore(from url: URL) throws -> WebBackup.Summary {
        let scoped = url.startAccessingSecurityScopedResource()
        defer { if scoped { url.stopAccessingSecurityScopedResource() } }
        let data = try Data(contentsOf: url)
        let summary: WebBackup.Summary
        if let copy = SavedCopy.read(data) {
            let added = progress.merge(copy.progress)
            summary = .init(cards: added.cards, attempts: added.attempts)
        } else {
            let backup = try WebBackup(data)
            summary = backup.merge(into: &progress, knownCards: Set((content?.cards ?? []).map(\.id)), knownMOS: (content?.mosDecks ?? []).map(\.code))
        }
        filterChanged()
        return summary
    }

    func savedCopy() throws -> Data { try JSONEncoder().encode(SavedCopy(progress: progress, savedAt: .now)) }

    // MARK: Saving

    private func filterChanged() {
        save()
        Task { await rebuildSearch() }
    }

    private func rebuildSearch() async {
        guard let content else { return }
        let filter = progress.filter
        let index = await Task.detached(priority: .utility) { SearchIndex(content: content, filter: filter) }.value
        // A newer filter may have been picked while this was building.
        if filter == progress.filter { search = index }
    }

    private func save() {
        saveTask?.cancel()
        saveTask = Task {
            try? await Task.sleep(for: .milliseconds(400))
            if !Task.isCancelled { saveNow() }
        }
    }

    func saveNow() {
        saveTask?.cancel()
        guard canSave else { return }
        do { try store.save(progress) } catch {
            log.error("save failed: \(error, privacy: .public)")
            problem = "Your latest progress could not be saved. Your phone may be out of space."
        }
    }
}

/// One JSON file in Application Support, replaced in a single step on every save.
struct ProgressStore {
    enum Loaded { case none, loaded(StudyProgress), setAside, unreadable }

    static var defaultURL: URL { URL.applicationSupportDirectory.appending(path: "progress.json") }
    let url: URL

    func load() -> Loaded {
        guard FileManager.default.fileExists(atPath: url.path) else { return .none }
        guard let data = try? Data(contentsOf: url) else { return .unreadable }
        if let progress = try? JSONDecoder().decode(StudyProgress.self, from: data) { return .loaded(progress) }
        let aside = url.deletingLastPathComponent().appending(path: "progress-damaged-\(Int(Date.now.timeIntervalSince1970)).json")
        do { try FileManager.default.moveItem(at: url, to: aside) } catch { return .unreadable }
        return .setAside
    }

    func save(_ progress: StudyProgress) throws {
        try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        try JSONEncoder().encode(progress).write(to: url, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
    }
}
