import Foundation

/// AR 600-8-19 point limits and tables, exported from the web app's own copy.
public struct PromotionRules: Decodable, Sendable {
    public struct Caps: Decodable, Equatable, Sendable {
        public var training: Int
        public var awards: Int
        public var militaryEducation: Int
        public var civilianEducation: Int
    }
    public struct Rank: Decodable, Identifiable, Sendable {
        public var id: String
        public var title: String
        public var school: String
        public var caps: Caps
        public var weaponsMax: Int
        public var aftMax: Int
        public var residentMax: Int
        public var correspondenceMax: Int
        public var combatZoneMax: Int
    }
    public struct Weapon: Decodable, Identifiable, Sendable {
        public var id: String
        public var title: String
        public var maxHits: Int
        /// Points by hit count, for each rank.
        public var points: [String: [Int]]
    }
    public var regulation: String
    public var total: Int
    public var ranks: [Rank]
    public var weapons: [Weapon]
    /// Points for each total from 0 to 500.
    public var aftPoints: [Int]
}

public struct PromotionEntry: Codable, Equatable, Sendable {
    public var rank = "SGT"
    public var weapon = "rifle"
    public var hits = 0
    public var aft = 0
    public var awardPoints = 0
    public var combatZoneMonths = 0
    public var residentWeeks = 0
    public var correspondenceHours = 0
    /// 0, 20 for the Commandant's List, 40 for distinguished honor graduate.
    public var schoolHonors = 0
    public var hasRangerSFSapper = false
    public var semesterHourPoints = 0
    public var hasDegree = false
    public var mosCredentials = 0
    public var professionalCredentials = 0
    public var personalCredentials = 0
    public var examHours = 0
    public var hasDLPT = false
    public var isSchoolGraduate = false
    public var cutoff = 0
    public init() {}
}

public struct PromotionEstimate: Equatable, Sendable {
    public struct Move: Equatable, Identifiable, Sendable {
        public var points: Int
        public var action: String
        public var why: String
        public var id: String { action }
    }

    public let training: Int
    public let awards: Int
    public let militaryEducation: Int
    public let civilianEducation: Int
    public let weaponPoints: Int
    public let aftPoints: Int
    /// Up to the 800 limit.
    public let subtotal: Int
    /// Graduating the rank's school counts on top of the limit.
    public let schoolBonus: Int
    public let moves: [Move]
    public var total: Int { subtotal + schoolBonus }

    /// nil when the saved rank is not one the point system covers.
    public init?(_ e: PromotionEntry, rules: PromotionRules) {
        guard let rank = rules.ranks.first(where: { $0.id == e.rank }),
              let weapon = rules.weapons.first(where: { $0.id == e.weapon }) ?? rules.weapons.first else { return nil }
        let hitTable = weapon.points[rank.id] ?? []
        let topWeapon = min(hitTable.last ?? 0, rank.weaponsMax)
        weaponPoints = hitTable.isEmpty ? 0 : min(hitTable[min(max(e.hits, 0), hitTable.count - 1)], rank.weaponsMax)
        func aft(_ score: Int) -> Int { min(rules.aftPoints[min(max(score, 0), rules.aftPoints.count - 1)], rank.aftMax) }
        aftPoints = aft(e.aft)

        let caps = rank.caps
        training = min(weaponPoints + aftPoints, caps.training)
        awards = min(e.awardPoints + min(e.combatZoneMonths * 2, rank.combatZoneMax), caps.awards)
        militaryEducation = min(min(e.residentWeeks * 4, rank.residentMax) + min(e.correspondenceHours / 5, rank.correspondenceMax)
            + e.schoolHonors + (e.hasRangerSFSapper ? 40 : 0), caps.militaryEducation)
        let credentials = min(e.mosCredentials * 15 + e.professionalCredentials * 10 + e.personalCredentials * 5, 50)
        civilianEducation = min(e.semesterHourPoints + (e.hasDegree ? 20 : 0) + credentials + e.examHours * 2 + (e.hasDLPT ? 25 : 0), caps.civilianEducation)
        subtotal = min(training + awards + militaryEducation + civilianEducation, rules.total)
        schoolBonus = e.isSchoolGraduate ? 150 : 0

        var moves: [Move] = []
        // Weapons and the AFT share one limit, so the second move only gets what the first leaves.
        var trainingRoom = caps.training - training
        if topWeapon > weaponPoints, trainingRoom > 0 {
            let gain = min(topWeapon - weaponPoints, trainingRoom)
            trainingRoom -= gain
            moves.append(.init(points: gain, action: "Shoot \(weapon.maxHits) of \(weapon.maxHits)", why: "Points follow your hit count, so every round on target helps."))
        }
        let nextAFT = min(500, (max(e.aft, 299) / 5 + 1) * 5)
        let aftGain = min(aft(nextAFT) - aftPoints, trainingRoom)
        if aftGain > 0 { moves.append(.init(points: aftGain, action: "Raise your AFT to \(nextAFT)", why: "From 310, each 5 points on the test adds 3 promotion points.")) }
        let schoolRoom = min(caps.militaryEducation - militaryEducation, rank.correspondenceMax - min(e.correspondenceHours / 5, rank.correspondenceMax), 20)
        if schoolRoom > 0 { moves.append(.init(points: schoolRoom, action: "Finish \(schoolRoom * 5) hours of correspondence courses", why: "One point for every 5 completed hours, with no travel.")) }
        let credentialRoom = min(caps.civilianEducation - civilianEducation, 50 - credentials, 15)
        if credentialRoom > 0 { moves.append(.init(points: credentialRoom, action: "Earn one credential tied to your MOS", why: "Check Army COOL for the ones that count and how to get them paid for.")) }
        if awards < caps.awards { moves.append(.init(points: 0, action: "Check that every award is in IPPS-A", why: "These are points you already earned. Missing awards are a common reason for a low total.")) }
        if !e.isSchoolGraduate { moves.append(.init(points: 150, action: "Graduate \(rank.school)", why: "These points sit on top of the \(rules.total) limit.")) }
        self.moves = moves.sorted { $0.points > $1.points }
    }
}
