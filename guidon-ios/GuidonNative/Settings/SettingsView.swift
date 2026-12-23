import GuidonCore
import SwiftUI
import UniformTypeIdentifiers

struct SettingsView: View {
    @Environment(AppModel.self) private var model
    @Environment(AppLock.self) private var lock
    @Environment(\.dismiss) private var dismiss
    @AppStorage(Appearance.key) private var appearance = Appearance.system
    @AppStorage("reminderOn") private var reminderOn = false
    @AppStorage("reminderMinutes") private var reminderMinutes = 19 * 60
    @State private var importing = false
    @State private var exportFile: JSONFile?
    @State private var message: String?

    var body: some View {
        NavigationStack {
            Form {
                Group {
                    board
                    content
                    phone
                    progress
                    about
                }
                .listRowBackground(Theme.panel)
            }
            .tint(.accentColor)
            .paperBackground()
            .navigationTitle("Settings")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } }
            .fileImporter(isPresented: $importing, allowedContentTypes: [.json], onCompletion: restore)
            .fileExporter(isPresented: Binding(get: { exportFile != nil }, set: { if !$0 { exportFile = nil } }), document: exportFile, contentType: .json,
                          defaultFilename: "guidon-iphone-\(LocalDay.string(.now))") { result in
                if case .success = result { message = "Your progress was saved." }
                if case .failure = result { message = "The copy could not be saved." }
            }
            .alert(message ?? "", isPresented: Binding(get: { message != nil }, set: { if !$0 { message = nil } })) { Button("OK") {} }
        }
    }

    private var board: some View {
        let day = model.progress.boardDay.flatMap { LocalDay.date($0) }
        return Section("Your board") {
            Toggle("I have a board date", isOn: Binding(get: { day != nil }, set: { model.setBoardDay($0 ? LocalDay.adding(30, to: .now) : nil) }))
            if let day { DatePicker("Date", selection: Binding(get: { day }, set: { model.setBoardDay($0) }), displayedComponents: .date) }
        }
    }

    private var content: some View {
        Section {
            Picker("Show content for", selection: Binding(get: { model.progress.tier }, set: { model.setTier($0) })) {
                Text("Every rank").tag(String?.none)
                ForEach(1...9, id: \.self) { Text("E\($0)").tag(String?.some("E\($0)")) }
            }
            ForEach(model.content?.mosDecks ?? []) { deck in
                Toggle(deck.label, isOn: Binding(get: { model.progress.mosOptIn.contains(deck.code) }, set: { model.setMOS(deck.code, on: $0) }))
            }
        } header: { Text("What you study") } footer: { Text("Cards for a specific MOS stay hidden until you turn them on.") }
    }

    private var phone: some View {
        @Bindable var model = model
        return Section("This phone") {
            Picker("Appearance", selection: $appearance) {
                ForEach(Appearance.allCases, id: \.self) { Text($0.title) }
            }
            Toggle("Lock with Face ID", isOn: Binding(get: { model.lockEnabled }, set: { setLock($0) }))
            Toggle("Vibration", isOn: $model.hapticsEnabled)
            Toggle("Daily study reminder", isOn: Binding(get: { reminderOn }, set: { setReminder(on: $0) }))
            if reminderOn {
                DatePicker("Remind me at", selection: Binding(get: { reminderTime() }, set: { date in
                    let c = Calendar.current.dateComponents([.hour, .minute], from: date)
                    reminderMinutes = (c.hour ?? 19) * 60 + (c.minute ?? 0)
                    setReminder(on: true)
                }), displayedComponents: .hourAndMinute)
            }
        }
    }

    private var progress: some View {
        Section {
            Button("Bring in a GUIDON backup") { importing = true }.disabled(model.content == nil)
            Button("Save a copy of my progress") {
                do { exportFile = JSONFile(data: try model.savedCopy()) } catch { message = "The copy could not be made." }
            }
        } header: { Text("Your progress") } footer: {
            Text("Export a backup from GUIDON on your Home Screen or another device, then choose it here. For each card, whichever review is more recent is kept.")
        }
    }

    private var about: some View {
        Section {
            LabeledContent("Version", value: Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "")
            LabeledContent("Content from GUIDON", value: model.content?.webVersion ?? "")
            if let time = model.loadTime { LabeledContent("Content opened in", value: time.formatted(.units(allowed: [.milliseconds]))) }
        } header: { Text("About") } footer: {
            Text("A study aid, not an official Army product. Confirm anything that matters in the current publication. Everything stays on this phone.")
        }
    }

    private func setLock(_ on: Bool) {
        Task {
            if await lock.confirmChange(reason: on ? "Turn on the GUIDON lock" : "Turn off the GUIDON lock") { model.lockEnabled = on }
            else { message = "The lock was not changed." }
        }
    }

    private func reminderTime() -> Date {
        Calendar.current.date(bySettingHour: reminderMinutes / 60, minute: reminderMinutes % 60, second: 0, of: .now) ?? .now
    }

    private func setReminder(on: Bool) {
        guard on else {
            reminderOn = false
            Reminder.cancel()
            return
        }
        Task {
            do {
                reminderOn = try await Reminder.schedule(hour: reminderMinutes / 60, minute: reminderMinutes % 60)
                if !reminderOn { message = "Notifications are off for GUIDON. Turn them on in iPhone Settings, then try again." }
            } catch { reminderOn = false; message = "The reminder could not be set." }
        }
    }

    private func restore(_ result: Result<URL, Error>) {
        do {
            let s = try model.restore(from: result.get())
            var text = s.cards == 0 && s.attempts == 0 ? "Everything in that backup was already here." : "Brought in \(s.cards) cards and \(s.attempts) scenario results."
            if s.skipped > 0 { text += " \(s.skipped) damaged items were left out." }
            message = text
        } catch {
            message = (error as? WebBackup.Problem)?.errorDescription ?? "That file could not be opened."
        }
    }
}

struct JSONFile: FileDocument {
    static let readableContentTypes = [UTType.json]
    var data: Data

    init(data: Data) { self.data = data }
    init(configuration: ReadConfiguration) throws { data = configuration.file.regularFileContents ?? Data() }
    func fileWrapper(configuration: WriteConfiguration) throws -> FileWrapper { FileWrapper(regularFileWithContents: data) }
}
