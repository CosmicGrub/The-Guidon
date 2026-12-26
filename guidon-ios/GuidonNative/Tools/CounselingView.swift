import GuidonCore
import SwiftUI

struct CounselingHome: View {
    let handbook: Handbook

    var body: some View {
        let shelf = handbook.counseling
        if let form = handbook.forms.forms.first(where: { $0.id == "da4856" }) {
            List {
                Section("Build one from tested lines") {
                    ForEach(shelf.topics) { topic in NavigationLink(topic.name) { CounselingBuilder(topic: topic, tiers: shelf.tiers, form: form) } }
                }
                .listRowBackground(Theme.panel)
                Section("Start from a full example") {
                    NavigationLink("\(shelf.examples.count) examples") { ExampleList(examples: shelf.examples, form: form) }
                }
                .listRowBackground(Theme.panel)
                Section { Text(shelf.disclaimer).font(.footnote).foregroundStyle(Theme.secondary) }.listRowBackground(Color.clear)
            }
            .paperBackground()
            .navigationTitle("Counseling")
        }
    }
}

private struct CounselingBuilder: View {
    let topic: CounselingShelf.Topic
    let tiers: [String]
    let form: ArmyForm

    @State private var tier: String
    @State private var names = CounselingNames()
    @State private var date = Date.now
    @State private var picked: Set<CounselingShelf.Line> = []
    @State private var draft: FormDraft?

    init(topic: CounselingShelf.Topic, tiers: [String], form: ArmyForm) {
        self.topic = topic; self.form = form
        let used = Set((topic.purpose + topic.keyPoints + topic.plan + topic.leader).map(\.tier))
        self.tiers = tiers.filter(used.contains)
        _tier = State(initialValue: tiers.first(where: used.contains) ?? "")
    }

    var body: some View {
        Form {
            Section("Soldier") {
                TextField("Rank", text: $names.rank).textInputAutocapitalization(.characters)
                TextField("Last name", text: $names.name).textInputAutocapitalization(.words)
                TextField("Unit", text: $names.unit)
                Picker("Pronoun", selection: $names.pronoun) { ForEach(CounselingNames.Pronoun.allCases) { Text($0.rawValue.capitalized).tag($0) } }
                DatePicker("Date", selection: $date, displayedComponents: .date)
            }
            .listRowBackground(Theme.panel)
            Section {
                Picker("Kind of counseling", selection: $tier) { ForEach(tiers, id: \.self) { Text($0.capitalized).tag($0) } }
            } footer: { Text("For anything serious, talk to your chain of command and legal office first.") }
            .listRowBackground(Theme.panel)
            lines("Purpose", topic.purpose)
            lines("Key points", topic.keyPoints)
            lines("Plan of action", topic.plan)
            lines("Leader responsibilities", topic.leader)
            Section {
                Button("Create the draft", action: create).buttonStyle(PrimaryButtonStyle()).disabled(picked.isEmpty)
                    .accessibilityIdentifier("createCounseling").listRowInsets(.init()).listRowBackground(Color.clear)
            }
        }
        .paperBackground()
        .navigationTitle(topic.name)
        .navigationBarTitleDisplayMode(.inline)
        .onChange(of: tier) { picked = [] }
        .navigationDestination(item: $draft) { FormEditor(form: form, draft: $0) }
    }

    private var filled: CounselingNames {
        var n = names
        n.date = date.formatted(date: .abbreviated, time: .omitted)
        return n
    }

    @ViewBuilder private func lines(_ title: String, _ all: [CounselingShelf.Line]) -> some View {
        let shown = all.filter { $0.tier == tier }
        if !shown.isEmpty {
            Section(title) {
                ForEach(shown, id: \.self) { line in
                    let isOn = picked.contains(line)
                    Button { if isOn { picked.remove(line) } else { picked.insert(line) } } label: {
                        HStack(alignment: .firstTextBaseline, spacing: 12) {
                            Image(systemName: isOn ? "checkmark.circle.fill" : "circle").foregroundStyle(isOn ? AnyShapeStyle(.tint) : AnyShapeStyle(Theme.secondary))
                            VStack(alignment: .leading, spacing: 6) {
                                Text(filled.fill(line.text)).foregroundStyle(.primary)
                                Text(line.sources.map(\.citation).joined(separator: "; ")).font(.caption).foregroundStyle(Theme.secondary)
                            }
                        }
                    }
                    .buttonStyle(.plain)
                    .accessibilityAddTraits(isOn ? .isSelected : [])
                }
            }
            .listRowBackground(Theme.panel)
        }
    }

    private func create() {
        func join(_ all: [CounselingShelf.Line]) -> String? {
            let chosen = all.filter(picked.contains).map { filled.fill($0.text) }
            return chosen.isEmpty ? nil : chosen.joined(separator: "\n")
        }
        var values: [String: String] = ["date": LocalDay.string(date)]
        values["name"] = names.name.isEmpty ? nil : names.name
        values["rank"] = names.rank.isEmpty ? nil : names.rank
        values["org"] = names.unit.isEmpty ? nil : names.unit
        values["purpose"] = join(topic.purpose)
        values["keypoints"] = join(topic.keyPoints)
        values["plan"] = join(topic.plan)
        values["leaderresp"] = join(topic.leader)
        draft = FormDraft(formID: form.id, title: [topic.name, names.rank, names.name].filter { !$0.isEmpty }.joined(separator: " "), edited: .now, values: values)
    }
}

private struct ExampleList: View {
    let examples: [CounselingShelf.Example]
    let form: ArmyForm
    @State private var query = ""

    var body: some View {
        let shown = query.isEmpty ? examples : examples.filter { $0.title.localizedStandardContains(query) || $0.category.localizedStandardContains(query) }
        List {
            ForEach(Set(shown.map(\.category)).sorted(), id: \.self) { category in
                Section(category) {
                    ForEach(shown.filter { $0.category == category }) { e in NavigationLink(e.title) { ExampleDetail(example: e, form: form) } }
                }
                .listRowBackground(Theme.panel)
            }
        }
        .paperBackground()
        .navigationTitle("Examples")
        .searchable(text: $query, prompt: "Find an example")
    }
}

private struct ExampleDetail: View {
    let example: CounselingShelf.Example
    let form: ArmyForm
    @State private var draft: FormDraft?

    var body: some View {
        ReadingPage(title: example.title) {
            Button("Use this in a draft") {
                var values: [String: String] = [:]
                values["purpose"] = example.purpose
                values["keypoints"] = example.keyPoints
                values["plan"] = example.plan
                values["leaderresp"] = example.leader
                values["remarks"] = example.remarks
                draft = FormDraft(formID: form.id, title: example.title, edited: .now, values: values)
            }
            .buttonStyle(PrimaryButtonStyle())
            part("Purpose", example.purpose)
            part("Key points", example.keyPoints)
            part("Plan of action", example.plan)
            part("Leader responsibilities", example.leader)
            part("Remarks", example.remarks)
            SourceList(sources: example.sources)
        }
        .navigationDestination(item: $draft) { FormEditor(form: form, draft: $0) }
    }

    @ViewBuilder private func part(_ title: String, _ text: String?) -> some View {
        if let text { VStack(alignment: .leading, spacing: 4) { Text(title).font(.headline).foregroundStyle(.tint); Text(text) } }
    }
}
