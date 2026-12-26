import GuidonCore
import SwiftUI

struct ToolsView: View {
    var body: some View {
        NavigationStack {
            WithHandbook { handbook in
                List {
                    Section("Lead") {
                        tool("Forms", "Guides, examples and drafts", "doc.text") { FormList(shelf: handbook.forms) }
                        tool("Counseling", "Build a DA 4856, step by step", "bubble.left.and.bubble.right") { CounselingHome(handbook: handbook) }
                        links(handbook, .leading)
                    }
                    Section("Fitness") {
                        tool("AFT calculator", "Score every event", "stopwatch") { FitnessCalculator(tables: handbook.aft, promotion: handbook.promotion) }
                        tool("PRT drills", "Every exercise, count by count", "figure.strengthtraining.functional") { DrillList(drills: handbook.drills) }
                        links(handbook, .fitness)
                    }
                    Section("Career") {
                        tool("Promotion points", "SGT and SSG estimate", "chevron.up.2") { PromotionCalculator(rules: handbook.promotion) }
                        tool("Records check", "What to fix before the cutoff", "checklist.checked") { RecordsCheck(groups: handbook.records) }
                        tool("MOS finder", "Scores, status and certifications", "magnifyingglass") { JobList(shelf: handbook.career) }
                        links(handbook, .career)
                    }
                    Section("Money") { links(handbook, .money) }
                    Section("Health") { links(handbook, .health) }
                    Section("Leaving the Army") { links(handbook, .transition) }
                }
                .paperBackground()
            }
            .navigationTitle("Tools")
        }
    }

    private func tool(_ title: String, _ detail: String, _ symbol: String, @ViewBuilder _ destination: @escaping () -> some View) -> some View {
        NavigationLink { destination() } label: {
            Label {
                VStack(alignment: .leading, spacing: 2) {
                    Text(title).font(.headline)
                    Text(detail).font(.subheadline).foregroundStyle(Theme.secondary)
                }
            } icon: { Image(systemName: symbol).foregroundStyle(.tint) }
            .padding(.vertical, 4)
        }
        .listRowBackground(Theme.panel)
    }

    private func links(_ handbook: Handbook, _ shelf: Handbook.Page.Shelf) -> some View {
        ForEach(handbook.pages.filter { $0.shelf == shelf }) { page in
            NavigationLink(page.title) { HandbookPage(page: page) }.listRowBackground(Theme.panel)
        }
    }
}

struct HandbookPage: View {
    let page: Handbook.Page

    var body: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 18) {
                Text(page.title).font(.system(.title, design: .serif, weight: .bold))
                Text(page.summary).foregroundStyle(Theme.secondary)
                ForEach(Array(page.sections.enumerated()), id: \.offset) { _, section in
                    if let title = section.title { Text(title).font(.title3.bold()).foregroundStyle(.tint).padding(.top, 10).accessibilityAddTraits(.isHeader) }
                    ForEach(Array(section.blocks.enumerated()), id: \.offset) { _, block in BlockView(block: block) }
                }
                if let warning = page.warning { Text(warning).font(.footnote).foregroundStyle(Theme.secondary).padding(.top, 12) }
            }
            .frame(maxWidth: 680, alignment: .leading)
            .frame(maxWidth: .infinity)
            .padding()
        }
        .paperBackground()
        .navigationBarTitleDisplayMode(.inline)
        .textSelection(.enabled)
    }
}

private struct BlockView: View {
    let block: Handbook.Block

    var body: some View {
        switch block.kind {
        case .text: Text(block.text ?? "")
        case .note: Text(block.text ?? "").font(.subheadline).foregroundStyle(Theme.secondary)
        case .warning: Label(block.text ?? "", systemImage: "exclamationmark.triangle").foregroundStyle(Theme.caution)
        case .bullets: BulletList(items: block.items ?? [])
        case .sources: SourceList(sources: block.sources ?? [])
        case .copy:
            Panel {
                VStack(alignment: .leading, spacing: 12) {
                    HStack {
                        Text(block.title ?? "").font(.headline)
                        Spacer()
                        CopyButton(text: block.text ?? "")
                    }
                    Text(block.text ?? "").font(.subheadline)
                }
            }
        case .item:
            VStack(alignment: .leading, spacing: 6) {
                Text(block.title ?? "").font(.headline)
                if let detail = block.detail { Text(detail).font(.subheadline).foregroundStyle(Theme.secondary) }
                if let text = block.text { Text(text) }
                if let items = block.items { BulletList(items: items).padding(.top, 2) }
                if let url = block.url { Link(url.host() ?? url.absoluteString, destination: url).font(.subheadline).frame(minHeight: 32) }
                SourceList(sources: block.sources ?? [])
            }
        }
    }
}

struct CopyButton: View {
    let text: String
    @State private var copied = false

    var body: some View {
        Button(copied ? "Copied" : "Copy", systemImage: copied ? "checkmark" : "doc.on.doc") {
            UIPasteboard.general.string = text
            copied = true
        }
        .font(.subheadline)
        .frame(minHeight: 44)
        .task(id: copied) {
            guard copied else { return }
            try? await Task.sleep(for: .seconds(2))
            copied = false
        }
    }
}

struct RecordsCheck: View {
    let groups: [Handbook.RecordsGroup]
    @Environment(AppModel.self) private var model

    var body: some View {
        let done = model.tools.recordsDone
        let total = groups.reduce(0) { $0 + $1.items.count }
        let count = groups.flatMap(\.items).count { done.contains($0.id) }
        List {
            Section {
                VStack(alignment: .leading, spacing: 8) {
                    Text("\(count) of \(total) confirmed").font(.headline)
                    ProgressView(value: Double(count), total: Double(total))
                }
                .accessibilityElement(children: .combine)
            } footer: { Text("Your promotion points come from your records. A fix keyed after a month's cutoff counts for the next month, not this one. AR 600-8-19, para 3-14.") }
            .listRowBackground(Theme.panel)
            ForEach(Array(groups.enumerated()), id: \.offset) { _, group in
                Section {
                    ForEach(group.items) { item in
                        let isDone = done.contains(item.id)
                        Button {
                            model.updateTools { if isDone { $0.recordsDone.remove(item.id) } else { $0.recordsDone.insert(item.id) } }
                        } label: {
                            HStack(alignment: .firstTextBaseline, spacing: 12) {
                                Image(systemName: isDone ? "checkmark.circle.fill" : "circle").foregroundStyle(isDone ? AnyShapeStyle(Theme.good) : AnyShapeStyle(Theme.secondary))
                                Text(item.text).foregroundStyle(Color.primary)
                            }
                            .padding(.vertical, 4)
                        }
                        .accessibilityAddTraits(isDone ? .isSelected : [])
                    }
                } header: { Text(group.title) } footer: { Text(group.why) }
                .listRowBackground(Theme.panel)
            }
        }
        .paperBackground()
        .navigationTitle("Records check")
    }
}

struct JobList: View {
    let shelf: CareerShelf
    @State private var query = ""

    var body: some View {
        let shown = query.isEmpty ? shelf.jobs : shelf.jobs.filter { $0.code.localizedStandardContains(query) || $0.title.localizedStandardContains(query) }
        List {
            ForEach(shelf.fields) { field in
                let jobs = shown.filter { $0.field == field.id }
                if !jobs.isEmpty {
                    Section("\(field.id) \(field.title)") {
                        ForEach(jobs) { job in
                            NavigationLink { JobDetail(job: job, field: field, shelf: shelf) } label: {
                                VStack(alignment: .leading, spacing: 2) {
                                    Text("\(job.code) \(job.title)")
                                    if let status = job.statusText { Text(status).font(.caption).foregroundStyle(Theme.caution) }
                                }
                            }
                        }
                    }
                    .listRowBackground(Theme.panel)
                }
            }
            if shown.isEmpty { Text("Nothing matches \u{201C}\(query)\u{201D}.").foregroundStyle(Theme.secondary).listRowBackground(Theme.panel) }
        }
        .paperBackground()
        .navigationTitle("MOS finder")
        .searchable(text: $query, prompt: "MOS code or job")
    }
}

private struct JobDetail: View {
    let job: CareerShelf.Job
    let field: CareerShelf.Field
    let shelf: CareerShelf

    var body: some View {
        ReadingPage(title: "\(job.code) \(job.title)") {
            Text("\(field.title), career field \(field.id)").foregroundStyle(Theme.secondary)
            if let status = job.statusText { Label("\(status) as of \(shelf.asOf)", systemImage: "info.circle").foregroundStyle(Theme.caution) }
            if let score = job.lineScore { row("ASVAB line score", score) }
            if let fitness = job.fitness { row("OPAT category", fitness.capitalized) }
            if let notes = job.notes { Text(notes) }
            if let list = field.certifications {
                Text("Civilian certifications to look at").font(.headline)
                BulletList(items: list)
            }
            Text(shelf.disclaimer).font(.footnote).foregroundStyle(Theme.secondary)
        }
    }

    private func row(_ title: String, _ value: String) -> some View {
        VStack(alignment: .leading, spacing: 2) { Text(title).font(.subheadline).foregroundStyle(Theme.secondary); Text(value).font(.headline) }
    }
}
