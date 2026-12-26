import GuidonCore
import SwiftUI

struct FormList: View {
    let shelf: FormShelf
    @Environment(AppModel.self) private var model
    @State private var query = ""

    var body: some View {
        let shown = query.isEmpty ? shelf.forms : shelf.forms.filter { $0.number.localizedStandardContains(query) || $0.title.localizedStandardContains(query) }
        List {
            let drafts = model.tools.drafts.sorted { $0.edited > $1.edited }
            if query.isEmpty, !drafts.isEmpty {
                Section("Your drafts") {
                    ForEach(drafts) { draft in
                        if let form = shelf.forms.first(where: { $0.id == draft.formID }) {
                            NavigationLink { FormEditor(form: form, draft: draft) } label: {
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(draft.title.isEmpty ? form.title : draft.title).font(.headline)
                                    Text("\(form.number), \(draft.edited.formatted(date: .abbreviated, time: .shortened))").font(.caption).foregroundStyle(Theme.secondary)
                                }
                            }
                        }
                    }
                    .onDelete { rows in
                        let ids = Set(rows.map { drafts[$0].id })
                        model.updateTools { $0.drafts.removeAll { ids.contains($0.id) } }
                    }
                }
                .listRowBackground(Theme.panel)
            }
            ForEach(shelf.categories) { category in
                let forms = shown.filter { $0.category == category.id }
                if !forms.isEmpty {
                    Section(category.title) {
                        ForEach(forms) { form in
                            NavigationLink { FormGuide(form: form, shelf: shelf) } label: {
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(form.number).font(.headline)
                                    Text(form.title).font(.subheadline).foregroundStyle(Theme.secondary)
                                }
                            }
                        }
                    }
                    .listRowBackground(Theme.panel)
                }
            }
            if shown.isEmpty { Text("No form matches \u{201C}\(query)\u{201D}.").foregroundStyle(Theme.secondary).listRowBackground(Theme.panel) }
        }
        .paperBackground()
        .navigationTitle("Forms")
        .searchable(text: $query, prompt: "Form number or name")
    }
}

private struct FormGuide: View {
    let form: ArmyForm
    let shelf: FormShelf
    @State private var draft: FormDraft?

    var body: some View {
        ReadingPage(title: form.number) {
            Text(form.title).font(.title3)
            Button("Start a draft") { draft = FormDraft(formID: form.id, title: "", edited: .now) }.buttonStyle(PrimaryButtonStyle()).accessibilityIdentifier("startDraft")
            if let purpose = form.purpose { part("What it is for", purpose) }
            if let who = form.who { part("Who fills it in", who) }
            if let when = form.when { part("When", when) }
            ForEach(shelf.tables.filter { form.tables?.contains($0.id) ?? false }) { table in
                heading(table.title)
                ForEach(Array(table.rows.enumerated()), id: \.offset) { _, row in part(row.key, row.value) }
            }
            ForEach(shelf.phrases.filter { form.libraries?.contains($0.id) ?? false }) { PhraseList(phrases: $0) }
            if let uses = form.uses {
                heading("When you would see it")
                ForEach(Array(uses.enumerated()), id: \.offset) { _, use in
                    VStack(alignment: .leading, spacing: 6) {
                        Text(use.title).font(.headline)
                        Text(use.situation)
                        Text(use.action).foregroundStyle(Theme.secondary)
                        SourceList(sources: use.sources)
                    }
                }
            }
            if let checks = form.checks {
                heading("Check yourself")
                ForEach(Array(checks.enumerated()), id: \.offset) { _, check in part(check.question, check.answer) }
            }
            if let reference = form.reference { Text(reference).font(.footnote).foregroundStyle(Theme.secondary) }
            SourceList(sources: form.sources)
            Text(shelf.disclaimer).font(.footnote).foregroundStyle(Theme.secondary)
        }
        .navigationDestination(item: $draft) { FormEditor(form: form, draft: $0) }
    }

    private func heading(_ text: String) -> some View { Text(text).font(.title3.bold()).foregroundStyle(.tint).padding(.top, 8).accessibilityAddTraits(.isHeader) }
    private func part(_ title: String, _ text: String) -> some View {
        VStack(alignment: .leading, spacing: 4) { Text(title).font(.headline); Text(text) }
    }
}

private struct PhraseList: View {
    let phrases: FormShelf.Phrases

    var body: some View {
        DisclosureGroup {
            VStack(alignment: .leading, spacing: 16) {
                if let note = phrases.note { Text(note).font(.subheadline).foregroundStyle(Theme.secondary) }
                ForEach(Array(phrases.items.enumerated()), id: \.offset) { _, item in
                    VStack(alignment: .leading, spacing: 4) {
                        HStack { Text(item.title).font(.headline); Spacer(); CopyButton(text: item.text) }
                        Text(item.text)
                    }
                }
            }
            .padding(.top, 10)
        } label: { Text(phrases.title).font(.headline).multilineTextAlignment(.leading) }
    }
}

struct FormEditor: View {
    let form: ArmyForm
    @State var draft: FormDraft
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var confirmsDelete = false

    var body: some View {
        Form {
            Section {
                TextField("Name this draft", text: $draft.title)
            } footer: { Text("Drafts stay on this phone. Leave out Social Security and DoD ID numbers, and copy the final wording onto the official form.") }
            .listRowBackground(Theme.panel)
            ForEach(Array(form.sections.enumerated()), id: \.offset) { _, section in
                Section(section.title) { ForEach(section.fields) { field($0) } }.listRowBackground(Theme.panel)
            }
            Section { Button("Delete draft", role: .destructive) { confirmsDelete = true } }.listRowBackground(Theme.panel)
        }
        .paperBackground()
        .keyboardDone()
        .navigationTitle(form.number)
        .navigationBarTitleDisplayMode(.inline)
        .toolbar { ShareLink(item: draft.text(for: form), subject: Text(form.number)) }
        .onChange(of: draft) { old, new in
            guard old.values != new.values || old.title != new.title else { return }
            draft.edited = .now
            model.updateTools { $0.save(draft) }
        }
        .confirmationDialog("Delete this draft?", isPresented: $confirmsDelete, titleVisibility: .visible) {
            Button("Delete", role: .destructive) {
                model.updateTools { $0.drafts.removeAll { $0.id == draft.id } }
                dismiss()
            }
        }
    }

    private func text(_ id: String) -> Binding<String> {
        Binding(get: { draft.values[id] ?? "" }, set: { draft.values[id] = $0.isEmpty ? nil : $0 })
    }

    @ViewBuilder private func field(_ f: ArmyForm.Field) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(f.label).font(.subheadline.bold())
            switch f.kind {
            case .static: Text(f.example ?? "").foregroundStyle(Theme.secondary)
            case .text: TextField(f.label, text: text(f.id), prompt: Text("Type here")).frame(minHeight: 36)
            case .long, .bullets: TextField(f.label, text: text(f.id), prompt: Text(f.kind == .bullets ? "One per line" : "Type here"), axis: .vertical).lineLimit(3...)
            case .select:
                Picker(f.label, selection: text(f.id)) {
                    Text("Not chosen").tag("")
                    ForEach(f.options ?? [], id: \.self) { Text($0).tag($0) }
                }
                .labelsHidden()
            case .date: dateField(f)
            }
            if let limit = f.maxCharacters, let count = draft.values[f.id]?.count, count > limit { Text("\(count - limit) characters over the \(limit) that fit.").font(.caption).foregroundStyle(Theme.bad) }
            if let limit = f.maxLines, f.kind == .bullets, let count = draft.values[f.id]?.split(separator: "\n").count, count > limit { Text("\(count) lines. The form fits \(limit).").font(.caption).foregroundStyle(Theme.bad) }
            if f.kind != .static, f.example != nil || f.guide != nil { FieldHelp(field: f) { text(f.id).wrappedValue = $0 } }
        }
        .padding(.vertical, 4)
    }

    @ViewBuilder private func dateField(_ f: ArmyForm.Field) -> some View {
        if let day = draft.values[f.id], let date = LocalDay.date(day) {
            HStack {
                DatePicker(f.label, selection: Binding(get: { date }, set: { draft.values[f.id] = LocalDay.string($0) }), displayedComponents: .date).labelsHidden()
                Spacer()
                Button("Clear") { draft.values[f.id] = nil }.buttonStyle(.borderless)
            }
        } else { Button("Add a date") { draft.values[f.id] = LocalDay.string(.now) }.buttonStyle(.borderless).frame(minHeight: 36) }
    }
}

private struct FieldHelp: View {
    let field: ArmyForm.Field
    let use: (String) -> Void
    @State private var isOpen = false

    var body: some View {
        Button(isOpen ? "Hide help" : "Show help") { withAnimation(.snappy) { isOpen.toggle() } }.buttonStyle(.borderless).font(.subheadline).frame(minHeight: 32)
        if isOpen {
            VStack(alignment: .leading, spacing: 8) {
                if let guide = field.guide { Text(guide) }
                if let example = field.example {
                    Text("Example: \(example)").foregroundStyle(Theme.secondary)
                    if field.kind != .select { Button("Start from this example") { use(example) }.buttonStyle(.borderless).frame(minHeight: 32) }
                }
            }
            .font(.subheadline)
        }
    }
}
