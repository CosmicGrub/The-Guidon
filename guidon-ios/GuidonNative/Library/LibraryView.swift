import GuidonCore
import SwiftUI

struct LibraryView: View {
    @State private var publications: [Publication] = []
    @State private var failed = false

    var body: some View {
        List {
            Section {
                ForEach(publications) { p in
                    NavigationLink { PublicationReader(publication: p) } label: {
                        VStack(alignment: .leading, spacing: 4) {
                            Text(p.citation).font(.headline)
                            Text(p.title).font(.subheadline)
                            Text("\(p.pageCount) pages\(p.note.map { ". \($0)" } ?? "")").font(.caption).foregroundStyle(Theme.secondary)
                        }
                        .padding(.vertical, 4)
                    }
                }
                if failed { Text("The publications are missing from this copy of the app. Please install it again.") }
            } footer: { Text("The text of each publication, for study. Figures and page layout are only in the official copies at armypubs.army.mil. If they differ, the official copy is right.") }
            .listRowBackground(Theme.panel)
        }
        .paperBackground()
        .navigationTitle("Army publications")
        .task {
            guard publications.isEmpty else { return }
            if let url = Bundle.main.url(forResource: "library-index", withExtension: "json"), let data = try? Data(contentsOf: url),
               let list = try? JSONDecoder().decode([Publication].self, from: data) { publications = list } else { failed = true }
        }
    }
}

private struct PublicationReader: View {
    let publication: Publication

    @State private var text: PublicationText?
    @State private var failed = false
    @State private var query = ""
    @State private var hits: [PublicationText.Hit] = []
    @State private var position = ScrollPosition(idType: Int.self)
    @State private var showsContents = false
    @State private var goesTo: Int?
    @AppStorage private var lastPage: Int

    init(publication: Publication) {
        self.publication = publication
        _lastPage = AppStorage(wrappedValue: 0, "library-page-\(publication.id)")
    }

    private var isSearching: Bool { !query.trimmingCharacters(in: .whitespaces).isEmpty }

    var body: some View {
        Group {
            if let text {
                ZStack {
                    reader(text)
                    if isSearching { results.background(Theme.background) }
                }
            } else if failed {
                ContentUnavailableView("This publication could not be opened", systemImage: "book.closed", description: Text("Please install the app again."))
            } else { ProgressView().frame(maxWidth: .infinity, maxHeight: .infinity) }
        }
        .paperBackground()
        .navigationTitle(publication.citation)
        .navigationBarTitleDisplayMode(.inline)
        .searchable(text: $query, placement: .navigationBarDrawer(displayMode: .always), prompt: "Search \(publication.citation)")
        .toolbar {
            Button("Contents", systemImage: "list.bullet") { showsContents = true }.disabled(text == nil)
        }
        .sheet(isPresented: $showsContents, onDismiss: jump) { if let text { contents(text) } }
        .task {
            guard text == nil else { return }
            guard let url = Bundle.main.url(forResource: "library-\(publication.id)", withExtension: "json"),
                  let loaded = try? await Task.detached(priority: .userInitiated, operation: { try PublicationText.load(from: url) }).value else { failed = true; return }
            text = loaded
            if lastPage > 0 { goesTo = lastPage; jump() }
        }
        .task(id: query) {
            guard let text else { return }
            let query = query
            try? await Task.sleep(for: .milliseconds(200))
            guard !Task.isCancelled else { return }
            let found = await Task.detached(priority: .userInitiated) { text.search(query, limit: 200) }.value
            if !Task.isCancelled { hits = found }
        }
        .onChange(of: position.viewID(type: Int.self)) { _, page in if let page { lastPage = page } }
    }

    private func reader(_ text: PublicationText) -> some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 28) {
                ForEach(text.pages.indices, id: \.self) { i in
                    VStack(alignment: .leading, spacing: 10) {
                        Text("Page \(i + 1) of \(text.pages.count)").font(.caption.bold()).foregroundStyle(Theme.secondary)
                        Text(text.pages[i]).font(.system(.body, design: .serif)).lineSpacing(4).textSelection(.enabled)
                        Divider()
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                }
            }
            .scrollTargetLayout()
            .padding()
        }
        .scrollPosition($position, anchor: .top)
        .accessibilityHidden(isSearching)
    }

    private var results: some View {
        List {
            Section {
                ForEach(hits) { hit in
                    Button {
                        goesTo = hit.page
                        query = ""
                        jump()
                    } label: {
                        VStack(alignment: .leading, spacing: 4) {
                            Text("\(Text(hit.before))\(Text(hit.match).bold().foregroundStyle(.tint))\(Text(hit.after))").font(.subheadline)
                            Text("Page \(hit.page + 1)").font(.caption).foregroundStyle(Theme.secondary)
                        }
                    }
                    .foregroundStyle(.primary)
                }
            } header: { Text(hits.isEmpty ? "No matches" : hits.count == 200 ? "First 200 pages with a match" : hits.count == 1 ? "1 page" : "\(hits.count) pages") }
            .listRowBackground(Theme.panel)
        }
        .paperBackground()
    }

    private func contents(_ text: PublicationText) -> some View {
        NavigationStack {
            List(Array(text.sections.enumerated()), id: \.offset) { _, title in
                Button(title) {
                    goesTo = text.page(ofSection: title)
                    showsContents = false
                }
                .foregroundStyle(.primary)
                .listRowBackground(Theme.panel)
            }
            .paperBackground()
            .navigationTitle("Contents")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { showsContents = false } } }
        }
    }

    private func jump() {
        guard let page = goesTo else { return }
        goesTo = nil
        position.scrollTo(id: page, anchor: .top)
    }
}
