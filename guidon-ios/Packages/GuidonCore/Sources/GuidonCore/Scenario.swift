import Foundation

public enum FlagValue: Codable, Equatable, Sendable {
    case bool(Bool), number(Double), string(String)

    public init(from decoder: Decoder) throws {
        let c = try decoder.singleValueContainer()
        if let v = try? c.decode(Bool.self) { self = .bool(v) }
        else if let v = try? c.decode(Double.self) { self = .number(v) }
        else { self = .string(try c.decode(String.self)) }
    }
    public func encode(to encoder: Encoder) throws {
        var c = encoder.singleValueContainer()
        switch self {
        case .bool(let v): try c.encode(v)
        case .number(let v): try c.encode(v)
        case .string(let v): try c.encode(v)
        }
    }
    var isTruthy: Bool {
        switch self {
        case .bool(let v): v
        case .number(let v): v != 0
        case .string(let v): !v.isEmpty
        }
    }
}

/// When a choice is offered: "flag", {flag, is}, {not}, {all}, {any} or a list (all).
public indirect enum Condition: Decodable, Sendable {
    case flag(String, FlagValue?)
    case not(Condition)
    case all([Condition])
    case any([Condition])

    private enum Keys: String, CodingKey { case flag, `is`, not, all, any }

    public init(from decoder: Decoder) throws {
        if let single = try? decoder.singleValueContainer() {
            if let name = try? single.decode(String.self) { self = .flag(name, nil); return }
            if let list = try? single.decode([Condition].self) { self = .all(list); return }
        }
        let c = try decoder.container(keyedBy: Keys.self)
        if let v = try c.decodeIfPresent([Condition].self, forKey: .all) { self = .all(v) }
        else if let v = try c.decodeIfPresent([Condition].self, forKey: .any) { self = .any(v) }
        else if let v = try c.decodeIfPresent(Condition.self, forKey: .not) { self = .not(v) }
        else { self = .flag(try c.decode(String.self, forKey: .flag), try c.decodeIfPresent(FlagValue.self, forKey: .is)) }
    }

    public func isMet(_ flags: [String: FlagValue]) -> Bool {
        switch self {
        case .flag(let name, let expected?): flags[name] == expected
        case .flag(let name, nil): flags[name]?.isTruthy ?? false
        case .not(let c): !c.isMet(flags)
        case .all(let cs): cs.allSatisfy { $0.isMet(flags) }
        case .any(let cs): cs.contains { $0.isMet(flags) }
        }
    }
}

public struct Scenario: Decodable, Identifiable, Sendable {
    public struct Line: Decodable, Hashable, Sendable {
        public var speaker: String
        public var role: String?
        public var line: String
        public var tone: String?
    }
    public struct Choice: Decodable, Sendable {
        public var text: String
        public var say: String?
        public var reply: [Line]?
        public var target: String?
        public var score: [String: Int]?
        public var feedback: String?
        public var flag: String?
        public var set: [String: FlagValue]?
        public var tradeoff: String?
        public var correct: Bool?
        public var condition: Condition?

        public enum Verdict: Sendable { case strong, mixed, weak }

        public var verdict: Verdict {
            if let correct { return correct ? .strong : .weak }
            if flag == "counterproductive" { return .weak }
            let values = (score ?? [:]).values
            let net = values.reduce(0, +)
            if net > 0, !values.contains(where: { $0 < 0 }) { return .strong }
            return net < 0 ? .weak : .mixed
        }
        /// "Continue" buttons carry nothing to learn from, so they skip the feedback step.
        public var hasConsequence: Bool {
            feedback != nil || tradeoff != nil || say != nil || !(reply ?? []).isEmpty || correct != nil
        }
    }
    public struct Node: Decodable, Sendable {
        public var beat: String?
        public var prompt: String?
        public var narration: [String]?
        public var dialogue: [Line]?
        public var end: Bool?
        public var outcome: String?
        public var next: String?
        public var choices: [Choice]?
    }

    public var id: String
    public var title: String
    public var summary: String?
    public var scene: String?
    public var difficulty: String
    public var estMinutes: Double?
    public var learningObjective: String?
    public var pillar: String?
    public var tiers: [String]?
    public var mos: [String]?
    public var competency: [String]?
    public var sources: [Source]
    public var isTraining: Bool
    public var start: String
    public var nodes: [String: Node]
}

/// Plays one scenario. Same graph rules and scoring as the web engine.
public struct ScenarioRun: Sendable {
    public static let dimensions = ["Leads", "Develops", "Achieves", "Character", "Presence", "Intellect"]
    static let maxSteps = 60

    public struct Outcome: Sendable {
        public var closing: String?
        public var text: String?
    }

    public let scenario: Scenario
    public private(set) var nodeID: String
    public private(set) var choices: [Scenario.Choice] = []
    public private(set) var picked: Scenario.Choice?
    public private(set) var outcome: Outcome?
    public private(set) var score: [String: Int] = [:]
    public private(set) var decisions = 0
    public private(set) var correct = 0
    public private(set) var answered = 0
    private var steps = 0
    private var flags: [String: FlagValue] = [:]
    private var rng: SystemRandomNumberGenerator = .init()

    public init(_ scenario: Scenario) {
        self.scenario = scenario
        nodeID = scenario.start
        enter()
    }

    public var node: Scenario.Node? { scenario.nodes[nodeID] }
    public var total: Int { Self.dimensions.reduce(0) { $0 + (score[$1] ?? 0) } }
    /// Percent right, for the scenarios that are marked as training modules.
    public var percentCorrect: Int? { answered > 0 ? Int((Double(correct) / Double(answered) * 100).rounded()) : nil }
    public var letterGrade: String { Self.letterGrade(for: total) }
    public static func letterGrade(for total: Int) -> String { total >= 8 ? "A" : total >= 4 ? "B" : total >= 0 ? "C" : "F" }

    public mutating func choose(_ index: Int) {
        guard picked == nil, outcome == nil, choices.indices.contains(index) else { return }
        let choice = choices[index]
        for (dimension, delta) in choice.score ?? [:] where Self.dimensions.contains(dimension) { score[dimension, default: 0] += delta }
        flags.merge(choice.set ?? [:]) { $1 }
        steps += 1
        if choice.hasConsequence { decisions += 1 }
        if let isCorrect = choice.correct { answered += 1; if isCorrect { correct += 1 } }
        picked = choice
        if !choice.hasConsequence { advance() }
    }

    public mutating func advance() {
        guard let choice = picked else { return }
        picked = nil
        if steps > Self.maxSteps {
            finish(closing: "You've made a lot of decisions in this run.", text: "Reached the decision limit for a single run.")
            return
        }
        nodeID = choice.target ?? ""
        enter()
    }

    private mutating func enter() {
        choices = []
        guard let node else {
            finish(closing: nil, text: "This path leads to a missing scene, so the scenario ends here.")
            return
        }
        let offered = (node.choices ?? []).filter { $0.condition?.isMet(flags) ?? true }
        if node.end == true || (offered.isEmpty && node.next == nil) {
            finish(closing: node.prompt, text: node.outcome)
        } else if offered.isEmpty, let next = node.next {
            choices = [Scenario.Choice(text: "Continue", target: next)]
        } else {
            // The best answer is usually authored first; shuffle so position gives nothing away.
            choices = offered.shuffled(using: &rng)
        }
    }

    private mutating func finish(closing: String?, text: String?) {
        choices = []
        outcome = Outcome(closing: closing, text: text)
    }
}
