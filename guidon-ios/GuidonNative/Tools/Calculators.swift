import GuidonCore
import SwiftUI

/// A whole number typed on the number pad, kept inside its range.
struct NumberRow: View {
    let title: String
    @Binding var value: Int
    let range: ClosedRange<Int>
    var note: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack {
                Text(title)
                Spacer(minLength: 12)
                NumberBox(title: title, value: $value, range: range)
            }
            if let note { Text(note).font(.caption).foregroundStyle(Theme.secondary) }
        }
    }
}

private struct NumberBox: View {
    let title: String
    @Binding var value: Int
    let range: ClosedRange<Int>

    var body: some View {
        // Zero shows as an empty box, so there is never a stray 0 in front of what is typed.
        TextField("0", text: Binding(
            get: { value == 0 ? "" : String(value) },
            set: { value = min(max(Int($0.filter(\.isNumber).prefix(5)) ?? 0, range.lowerBound), range.upperBound) }))
            .keyboardType(.numberPad)
            .multilineTextAlignment(.trailing)
            .font(.headline.monospacedDigit())
            .frame(minWidth: 56, maxWidth: 80, minHeight: 36)
            .padding(.horizontal, 10)
            .background(Theme.background, in: .rect(cornerRadius: 10))
            .accessibilityLabel(title)
    }
}

/// The number pad has no return key, so screens that use it add one.
private struct KeyboardDone: ViewModifier {
    @FocusState private var focused: Bool

    func body(content: Content) -> some View {
        content.focused($focused).scrollDismissesKeyboard(.interactively).toolbar {
            ToolbarItemGroup(placement: .keyboard) {
                Spacer()
                Button("Done") { UIApplication.shared.sendAction(#selector(UIResponder.resignFirstResponder), to: nil, from: nil, for: nil) }
            }
        }
    }
}

extension View {
    func keyboardDone() -> some View { modifier(KeyboardDone()) }
}

struct FitnessCalculator: View {
    let tables: FitnessTables
    let promotion: PromotionRules
    @Environment(AppModel.self) private var model
    @State private var sent = false

    private var entry: FitnessEntry { model.tools.fitness ?? FitnessEntry() }
    private func bind<T>(_ path: WritableKeyPath<FitnessEntry, T>) -> Binding<T> {
        Binding(get: { entry[keyPath: path] }, set: { new in
            sent = false
            model.updateTools { var e = $0.fitness ?? FitnessEntry(); e[keyPath: path] = new; $0.fitness = e }
        })
    }

    var body: some View {
        let result = FitnessResult(entry, tables: tables)
        List {
            Section { summary(result) }.listRowBackground(Theme.panel)
            Section {
                Picker("Age", selection: bind(\.ageBand)) { ForEach(tables.ageBands.indices, id: \.self) { Text(tables.ageBands[$0]).tag($0) } }
                Picker("Standard", selection: bind(\.isCombat)) { Text("General, 300").tag(false); Text("Combat, 350").tag(true) }
                if !entry.isCombat { Picker("Sex", selection: bind(\.isFemale)) { Text("Male").tag(false); Text("Female").tag(true) } }
            }
            .listRowBackground(Theme.panel)
            Section("Your results") { ForEach(tables.events) { event in row(event, result) } }.listRowBackground(Theme.panel)
            Section {
                Button(sent ? "Sent to Promotion points" : "Use this score in Promotion points") {
                    model.updateTools { var p = $0.promotion ?? PromotionEntry(); p.aft = result.total; $0.promotion = p }
                    sent = true
                }
                .disabled(!result.countsForPromotion || sent)
            } footer: { Text("\(tables.source.pub), \(tables.source.edition ?? ""). Your official score is the one on your scorecard.") }
            .listRowBackground(Theme.panel)
        }
        .paperBackground()
        .keyboardDone()
        .navigationTitle("AFT calculator")
        .navigationBarTitleDisplayMode(.inline)
    }

    private func summary(_ r: FitnessResult) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(alignment: .firstTextBaseline, spacing: 6) {
                Text("\(r.total)").font(.system(size: 56, weight: .bold, design: .serif)).foregroundStyle(.tint).accessibilityIdentifier("aftTotal")
                Text("of 500").foregroundStyle(Theme.secondary)
            }
            if !r.failed.isEmpty {
                Text("Under 60 on \(names(r.failed)). Every event needs at least 60, whatever the total is.").foregroundStyle(Theme.bad)
            } else if !r.missing.isEmpty {
                Text("Still to enter: \(names(r.missing)).").foregroundStyle(Theme.secondary)
            } else if r.passes {
                Text("Meets the \(entry.isCombat ? "combat" : "general") standard. Worth \(promotion.aftPoints[min(r.total, 500)]) promotion points.").foregroundStyle(Theme.good)
            } else {
                Text("\(r.minimum - r.total) points short of the \(r.minimum) minimum.").foregroundStyle(Theme.bad)
            }
        }
    }

    private func names(_ ids: [String]) -> String { ids.compactMap { id in tables.events.first { $0.id == id }?.title }.formatted(.list(type: .and)) }

    private func row(_ event: FitnessTables.Event, _ result: FitnessResult) -> some View {
        let value = Binding(get: { entry.results[event.id] ?? 0 }, set: { new in bind(\.results).wrappedValue[event.id] = new == 0 ? nil : new })
        return VStack(alignment: .leading, spacing: 6) {
            HStack {
                Text(event.title).font(.headline)
                Spacer()
                if let points = result.points[event.id] { Text("\(points) points").font(.subheadline.monospacedDigit()).foregroundStyle(points < 60 ? Theme.bad : Theme.secondary) }
            }
            HStack(spacing: 8) {
                if event.isTime {
                    NumberBox(title: "\(event.title), minutes", value: Binding(get: { value.wrappedValue / 60 }, set: { value.wrappedValue = min($0 * 60 + value.wrappedValue % 60, event.max) }), range: 0...59)
                    Text("min").foregroundStyle(Theme.secondary)
                    NumberBox(title: "\(event.title), seconds", value: Binding(get: { value.wrappedValue % 60 }, set: { value.wrappedValue = min(value.wrappedValue / 60 * 60 + $0, event.max) }), range: 0...59)
                    Text("sec").foregroundStyle(Theme.secondary)
                } else {
                    NumberBox(title: event.title, value: value, range: 0...event.max)
                    Text(event.unit).foregroundStyle(Theme.secondary)
                }
            }
        }
        .padding(.vertical, 4)
    }
}

struct PromotionCalculator: View {
    let rules: PromotionRules
    @Environment(AppModel.self) private var model

    private var entry: PromotionEntry { model.tools.promotion ?? PromotionEntry() }
    private func bind<T>(_ path: WritableKeyPath<PromotionEntry, T>) -> Binding<T> {
        Binding(get: { entry[keyPath: path] }, set: { new in model.updateTools { var e = $0.promotion ?? PromotionEntry(); e[keyPath: path] = new; $0.promotion = e } })
    }

    var body: some View {
        List {
            if let rank = rules.ranks.first(where: { $0.id == entry.rank }), let weapon = rules.weapons.first(where: { $0.id == entry.weapon }),
               let result = PromotionEstimate(entry, rules: rules) {
                Section {
                    Picker("Rank", selection: bind(\.rank)) { ForEach(rules.ranks) { Text($0.title).tag($0.id) } }.pickerStyle(.segmented)
                    summary(result, rank)
                } footer: { Text("An estimate for practice. Your official total is the worksheet in IPPS-A.") }
                .listRowBackground(Theme.panel)
                moves(result)
                training(rank, weapon)
                awardsAndSchools(rank)
                civilian(rank)
                Section { Text(rules.regulation).font(.footnote).foregroundStyle(Theme.secondary) }.listRowBackground(Color.clear)
            }
        }
        .paperBackground()
        .keyboardDone()
        .navigationTitle("Promotion points")
        .navigationBarTitleDisplayMode(.inline)
    }

    private func summary(_ r: PromotionEstimate, _ rank: PromotionRules.Rank) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(alignment: .firstTextBaseline, spacing: 6) {
                Text("\(r.total)").font(.system(size: 56, weight: .bold, design: .serif)).foregroundStyle(.tint).accessibilityIdentifier("promotionTotal")
                Text(r.schoolBonus > 0 ? "\(r.subtotal) of \(rules.total), plus \(r.schoolBonus) for \(rank.school)" : "of \(rules.total)").foregroundStyle(Theme.secondary)
            }
            bar("Weapons and AFT", r.training, rank.caps.training)
            bar("Awards", r.awards, rank.caps.awards)
            bar("Military education", r.militaryEducation, rank.caps.militaryEducation)
            bar("Civilian education", r.civilianEducation, rank.caps.civilianEducation)
            if entry.cutoff > 0 {
                let gap = entry.cutoff - r.total
                Text(gap > 0 ? "\(gap) points short of \(entry.cutoff)." : gap == 0 ? "Right at the cutoff of \(entry.cutoff)." : "\(-gap) points above \(entry.cutoff).").font(.headline).foregroundStyle(gap > 0 ? Theme.bad : Theme.good)
            }
        }
    }

    private func bar(_ title: String, _ value: Int, _ cap: Int) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack { Text(title); Spacer(); Text("\(value) of \(cap)").monospacedDigit().foregroundStyle(Theme.secondary) }.font(.subheadline)
            ProgressView(value: Double(value), total: Double(cap))
        }
        .accessibilityElement(children: .combine)
    }

    private func moves(_ r: PromotionEstimate) -> some View {
        Section("Where your next points are") {
            ForEach(r.moves.prefix(5)) { move in
                HStack(alignment: .firstTextBaseline, spacing: 12) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(move.action).font(.headline)
                        Text(move.why).font(.subheadline).foregroundStyle(Theme.secondary)
                    }
                    Spacer()
                    if move.points > 0 { Text("+\(move.points)").font(.headline.monospacedDigit()).foregroundStyle(Theme.good) }
                }
                .accessibilityElement(children: .combine)
            }
            NumberRow(title: "This month's cutoff", value: bind(\.cutoff), range: 0...800, note: "From the monthly HQDA list for your MOS. It changes every month, so GUIDON does not include it.")
        }
        .listRowBackground(Theme.panel)
    }

    private func training(_ rank: PromotionRules.Rank, _ weapon: PromotionRules.Weapon) -> some View {
        Section("Weapons and fitness") {
            Picker("Scorecard", selection: Binding(get: { entry.weapon }, set: { new in
                bind(\.weapon).wrappedValue = new
                bind(\.hits).wrappedValue = min(entry.hits, rules.weapons.first { $0.id == new }?.maxHits ?? 40)
            })) { ForEach(rules.weapons) { Text($0.title).tag($0.id) } }
            .pickerStyle(.navigationLink)
            NumberRow(title: "Hits", value: bind(\.hits), range: 0...weapon.maxHits, note: "Out of \(weapon.maxHits), from your last record fire. Good for 24 months.")
            NumberRow(title: "AFT total", value: bind(\.aft), range: 0...500, note: "The total out of 500, not points. The calculator converts it.")
        }
        .listRowBackground(Theme.panel)
    }

    private func awardsAndSchools(_ rank: PromotionRules.Rank) -> some View {
        Group {
            Section("Awards") {
                NumberRow(title: "Award points", value: bind(\.awardPoints), range: 0...rank.caps.awards, note: "From IPPS-A.")
                NumberRow(title: "Months in a combat zone", value: bind(\.combatZoneMonths), range: 0...40, note: "2 points a month, up to \(rank.combatZoneMax).")
            }
            .listRowBackground(Theme.panel)
            Section("Military education") {
                NumberRow(title: "Weeks of resident courses", value: bind(\.residentWeeks), range: 0...40, note: "4 points a week, up to \(rank.residentMax). Not MOS or badge courses.")
                NumberRow(title: "Hours of correspondence courses", value: bind(\.correspondenceHours), range: 0...600, note: "1 point for 5 hours, up to \(rank.correspondenceMax). Completed courses only.")
                Picker("School honors", selection: bind(\.schoolHonors)) { Text("None").tag(0); Text("Commandant's List").tag(20); Text("Distinguished honor graduate").tag(40) }
                Toggle("Ranger, Special Forces or Sapper", isOn: bind(\.hasRangerSFSapper))
                Toggle("\(rank.school) graduate", isOn: bind(\.isSchoolGraduate))
            }
            .listRowBackground(Theme.panel)
        }
    }

    private func civilian(_ rank: PromotionRules.Rank) -> some View {
        Section("Civilian education") {
            NumberRow(title: "Semester hour points", value: bind(\.semesterHourPoints), range: 0...rank.caps.civilianEducation, note: "Copy this from your worksheet in IPPS-A.")
            Toggle("Degree completed", isOn: bind(\.hasDegree))
            NumberRow(title: "Credentials for your MOS", value: bind(\.mosCredentials), range: 0...5, note: "15 points each.")
            NumberRow(title: "Professional credentials", value: bind(\.professionalCredentials), range: 0...5, note: "10 points each.")
            NumberRow(title: "Personal credentials", value: bind(\.personalCredentials), range: 0...10, note: "5 points each. All credentials together stop at 50.")
            NumberRow(title: "CLEP, DSST or ACT hours", value: bind(\.examHours), range: 0...60, note: "2 points an hour.")
            Toggle("DLPT 1/1 or higher", isOn: bind(\.hasDLPT))
        }
        .listRowBackground(Theme.panel)
    }
}

struct DrillList: View {
    let drills: [PRTDrill]

    var body: some View {
        List(drills) { drill in
            NavigationLink { DrillDetail(drill: drill) } label: {
                VStack(alignment: .leading, spacing: 4) {
                    Text(drill.title).font(.headline)
                    Text(drill.purpose).font(.subheadline).foregroundStyle(Theme.secondary)
                }
                .padding(.vertical, 4)
            }
            .listRowBackground(Theme.panel)
        }
        .paperBackground()
        .navigationTitle("PRT drills")
    }
}

private struct DrillDetail: View {
    let drill: PRTDrill

    var body: some View {
        ReadingPage(title: drill.title) {
            Text(drill.purpose)
            if let cadence = drill.cadence { Text(cadence).font(.subheadline).foregroundStyle(Theme.secondary) }
            ForEach(Array(drill.exercises.enumerated()), id: \.element.id) { i, exercise in
                Panel {
                    VStack(alignment: .leading, spacing: 10) {
                        Text("\(i + 1). \(exercise.title)").font(.title3.bold())
                        if let counts = exercise.counts { Text("\(counts)-count").font(.subheadline).foregroundStyle(Theme.secondary) }
                        Text("Start").font(.headline).foregroundStyle(.tint)
                        Text(exercise.start)
                        Text("Movement").font(.headline).foregroundStyle(.tint)
                        Text(exercise.movement)
                        if exercise.isUnverified { Text("Not yet checked against the manual.").font(.subheadline).foregroundStyle(Theme.caution) }
                        SourceList(sources: exercise.sources)
                    }
                }
            }
            if let reps = drill.repetitions { Text(reps).font(.footnote).foregroundStyle(Theme.secondary) }
        }
    }
}
