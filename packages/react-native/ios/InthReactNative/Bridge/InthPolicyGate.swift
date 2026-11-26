import Foundation

/// The part of a contract-2 `ClientPolicy` (`ResolvedPolicy` without `explain`) that
/// `gate` reads. Field names are the engine's, so the JSON the JavaScript session holds
/// decodes as is; everything else in it is ignored.
public struct InthGatePolicy: Decodable, Sendable {
    public struct Operation: Decodable, Sendable {
        public let key: String
        public let purposes: [String]
        public let synthetic: Bool
        public let requires: [String]?
    }

    public struct Constraint: Codable, Hashable, Sendable {
        public let operation: String
        public let purpose: String
        public let activity: String
        public let requirement: String
        public let grantBy: String
        public let separate: Bool
        public let pack: String
        public let sources: [String]
    }

    public struct RightTarget: Decodable, Sendable {
        public let operation: String
        public let purpose: String
        public let activity: String
    }

    public struct Right: Decodable, Sendable {
        public let id: String
        public let activities: [String]
        public let targets: [RightTarget]
    }

    public struct SignalBinding: Decodable, Sendable {
        public let activity: String
        public let right: String
    }

    public struct Notice: Decodable, Sendable {
        public let id: String
        public let version: String
        public let placement: String
        public let scope: String
        public let operations: [String]
    }

    public struct Duties: Decodable, Sendable {
        public let vendors: String?
        public let consentMax: [String]?
        public let noticeRepeat: [String]?
        public let invalidateGrantsBefore: [String: String]?
        public let noticeAtCollection: Bool?
    }

    public let hash: String
    public let operations: [Operation]
    public let constraints: [Constraint]
    public let rights: [Right]
    public let signals: [SignalBinding]
    public let notices: [Notice]
    public let duties: Duties

    let operationsByKey: [String: Operation]
    let constraintsByOperation: [String: [Constraint]]
    let granularity: [String: Granularity]

    enum Granularity: Sendable { case purpose, operation }

    private enum CodingKeys: String, CodingKey {
        case hash, operations, constraints, rights, signals, notices, duties
    }

    public init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        hash = try container.decode(String.self, forKey: .hash)
        operations = try container.decode([Operation].self, forKey: .operations)
        constraints = try container.decode([Constraint].self, forKey: .constraints)
        rights = try container.decode([Right].self, forKey: .rights)
        signals = try container.decode([SignalBinding].self, forKey: .signals)
        notices = try container.decode([Notice].self, forKey: .notices)
        duties = try container.decode(Duties.self, forKey: .duties)

        operationsByKey = Dictionary(operations.map { ($0.key, $0) }, uniquingKeysWith: { _, last in last })
        var byOperation: [String: [Constraint]] = [:]
        for constraint in constraints {
            byOperation[constraint.operation, default: []].append(constraint)
        }
        constraintsByOperation = byOperation
        var granularity: [String: Granularity] = [:]
        for operation in operations {
            for purpose in operation.purposes where granularity[purpose] == nil {
                granularity[purpose] = Self.purposeGranularity(
                    vendors: duties.vendors, operations: operations, constraints: byOperation, purpose: purpose)
            }
        }
        self.granularity = granularity
    }

    /// Consent per operation when vendors = choice or the purpose mixes requirements
    /// across its site operations; else per purpose (spec §3). A site with no declared
    /// services for the purpose has only `purpose:<q>` operations, which stay per purpose.
    private static func purposeGranularity(
        vendors: String?, operations: [Operation], constraints: [String: [Constraint]], purpose: String
    ) -> Granularity {
        let siteOps = operations.filter {
            !$0.synthetic && !$0.key.hasPrefix("purpose:") && $0.purposes.contains(purpose)
        }
        if siteOps.isEmpty { return .purpose }
        if vendors == "choice" { return .operation }
        var signatures = Set<String>()
        for operation in siteOps {
            let requirements = (constraints[operation.key] ?? [])
                .filter { $0.purpose == purpose }
                .map(\.requirement)
            signatures.insert(Set(requirements).sorted().joined(separator: ","))
        }
        return signatures.count > 1 ? .operation : .purpose
    }
}

/// The part of the engine's `SessionState` that `gate` reads.
public struct InthGateState: Decodable, Sendable {
    public struct Grant: Decodable, Sendable {
        public let target: String
        public let purpose: String?
        public let activity: String?
        public let by: String
        public let at: String
        public let seq: Int
    }

    public struct Refusal: Decodable, Sendable {
        public let target: String
        public let purpose: String?
        public let activity: String?
        public let seq: Int
        public let migrated: Bool?
    }

    public struct RightRestriction: Decodable, Sendable {
        public let right: String
        public let scope: String
    }

    public struct Objection: Decodable, Sendable {
        public let operation: String
    }

    public struct Signal: Decodable, Sendable {
        public let activity: String
        public let right: String
        public let liftedAt: String?
    }

    public let grants: [Grant]
    public let refusals: [Refusal]
    public let rights: [RightRestriction]
    public let objections: [Objection]
    public let signals: [Signal]
}

/// Delivery instant per notice version, and the operations whose objection route was
/// delivered. The engine's `Deliveries`.
public struct InthGateDeliveries: Decodable, Sendable {
    public let notices: [String: String]
    public let objectionRoutes: [String]

    public init(notices: [String: String], objectionRoutes: [String]) {
        self.notices = notices
        self.objectionRoutes = objectionRoutes
    }
}

/// Why an operation is closed. The engine's `GateReason`, one case per `kind`, plus the
/// session's `policy-pending`, which `gate` never gives.
public enum InthGateReason: Hashable, Sendable {
    case rightExercised(right: String, scope: String)
    case signalActive(activity: String, right: String)
    case noticeUndelivered(notice: String)
    case objectionRouteUndelivered(operation: String)
    case objected(operation: String)
    case migratedDenial(operation: String)
    case noGrant(purpose: String, grantBy: String, activity: String?)
    case grantExpired(purpose: String, deadline: String)
    case grantInvalidated(purpose: String, before: String)
    case prohibited(constraint: InthGatePolicy.Constraint)
    case unknownOperation(operation: String)
    case unsupportedSemantics(semantics: String)
    /// The session holds the gate closed while its policy is read again (an age change)
    /// or failed to load.
    case policyPending

    public var kind: String {
        switch self {
        case .rightExercised: return "right-exercised"
        case .signalActive: return "signal-active"
        case .noticeUndelivered: return "notice-undelivered"
        case .objectionRouteUndelivered: return "objection-route-undelivered"
        case .objected: return "objected"
        case .migratedDenial: return "migrated-denial"
        case .noGrant: return "no-grant"
        case .grantExpired: return "grant-expired"
        case .grantInvalidated: return "grant-invalidated"
        case .prohibited: return "prohibited"
        case .unknownOperation: return "unknown-operation"
        case .unsupportedSemantics: return "unsupported-semantics"
        case .policyPending: return "policy-pending"
        }
    }

    /// The reason as the engine writes it.
    public var jsonObject: [String: Any] {
        var object: [String: Any] = ["kind": kind]
        switch self {
        case let .rightExercised(right, scope):
            object["right"] = right
            object["scope"] = scope
        case let .signalActive(activity, right):
            object["signal"] = "gpc"
            object["activity"] = activity
            object["right"] = right
        case let .noticeUndelivered(notice):
            object["notice"] = notice
        case let .objectionRouteUndelivered(operation), let .objected(operation),
             let .migratedDenial(operation), let .unknownOperation(operation):
            object["operation"] = operation
        case let .noGrant(purpose, grantBy, activity):
            object["purpose"] = purpose
            object["grantBy"] = grantBy
            if let activity { object["activity"] = activity }
        case let .grantExpired(purpose, deadline):
            object["purpose"] = purpose
            object["deadline"] = deadline
        case let .grantInvalidated(purpose, before):
            object["purpose"] = purpose
            object["before"] = before
        case let .prohibited(c):
            object["constraint"] = [
                "operation": c.operation, "purpose": c.purpose, "activity": c.activity,
                "requirement": c.requirement, "grantBy": c.grantBy, "separate": c.separate,
                "pack": c.pack, "sources": c.sources,
            ] as [String: Any]
        case let .unsupportedSemantics(semantics):
            object["semantics"] = semantics
        case .policyPending:
            break
        }
        return object
    }
}

public struct InthGateResult: Sendable {
    public let open: Bool
    public let reasons: [InthGateReason]
    /// The earliest instant the outcome can change without a new act.
    public let nextChangeAt: String?
}

/// `gate(o, input)` from `@inth/policy-packs/gate`, ported line for line so a native SDK
/// can read a permission before JavaScript starts (impl/sdk.md §4.7). Same inputs,
/// same reasons in the same order; `packages/native-protocol/policy-gate/cases.json`
/// holds it to the engine and to `packages/policy-packs/vectors/gate.json`.
///
/// Throws only for an instant or period the engine would also reject.
public struct InthPolicyGate: Sendable {
    public let policy: InthGatePolicy
    public let state: InthGateState
    public let delivered: InthGateDeliveries
    public let at: String
    /// The scope whose notices count.
    public let scope: String
    /// Semantics flags the client supports; `nil` means every flag.
    public let semantics: [String]?

    public init(
        policy: InthGatePolicy, state: InthGateState, delivered: InthGateDeliveries,
        at: String, scope: String = "device", semantics: [String]? = nil
    ) {
        self.policy = policy
        self.state = state
        self.delivered = delivered
        self.at = at
        self.scope = scope
        self.semantics = semantics
    }

    static let settingsLinkNotice = "@settings-link"
    static let noticeAtCollection = "notice-at-collection"

    private enum NoticeKind { case firstLayer, settingsLink, noticeAtCollection }

    private static func syntheticKey(_ purpose: String) -> String { "purpose:\(purpose)" }

    private static func noticeKind(_ notice: InthGatePolicy.Notice) -> NoticeKind {
        if notice.id == settingsLinkNotice { return .settingsLink }
        return notice.placement == "first-layer" ? .firstLayer : .noticeAtCollection
    }

    /// D16: who may meet a constraint naming `actor`.
    private static func actorMeets(_ by: String, _ actor: String) -> Bool {
        switch actor {
        case "guardian": return by == "guardian"
        case "self": return by == "subject"
        default: return true
        }
    }

    private func settingsLinkShown(_ notice: InthGatePolicy.Notice) -> Bool {
        notice.operations.contains { policy.operationsByKey[$0]?.synthetic == false }
    }

    private func currentNotice(_ kind: NoticeKind, _ key: String) -> InthGatePolicy.Notice? {
        policy.notices.first { Self.noticeKind($0) == kind && $0.scope == scope && $0.operations.contains(key) }
    }

    private func settingsLinkDelivered(_ key: String) -> Bool {
        guard let link = currentNotice(.settingsLink, key) else { return false }
        return settingsLinkShown(link) && delivered.notices[link.version] != nil
    }

    private func noticeStatus(_ key: String) throws -> (current: Bool, until: InthGateInstant?, id: String) {
        let notice = currentNotice(.firstLayer, key)
        if notice == nil, let link = currentNotice(.settingsLink, key) {
            return (settingsLinkDelivered(key), nil, link.id)
        }
        let id = notice?.id ?? "first-layer"
        guard let notice, let deliveredAt = delivered.notices[notice.version] else {
            return (false, nil, id)
        }
        let until = try InthGateCalendar.earliest(deliveredAt, policy.duties.noticeRepeat ?? [])
        let current = try until.map { try InthGateCalendar.parseInstant(at) < $0 } ?? true
        return (current, until, id)
    }

    private func collectionNoticeDelivered(_ key: String) -> Bool {
        if policy.duties.noticeAtCollection != true { return true }
        guard let notice = currentNotice(.noticeAtCollection, key) else { return false }
        return delivered.notices[notice.version] != nil
    }

    private func siteRouteDelivered(_ key: String) -> Bool {
        delivered.objectionRoutes.contains(key) || settingsLinkDelivered(key)
    }

    private func routeDelivered(_ op: InthGatePolicy.Operation) -> Bool {
        if !op.synthetic { return siteRouteDelivered(op.key) }
        // A synthetic operation's route counts when every site operation of its purpose has one (§10.7).
        let purpose = op.purposes.first
        let site = policy.operations.filter { o in
            !o.synthetic && purpose.map { o.purposes.contains($0) } == true
        }
        let every = !site.isEmpty && site.allSatisfy { siteRouteDelivered($0.key) }
        if let link = currentNotice(.settingsLink, op.key) {
            return every && site.contains { link.operations.contains($0.key) }
        }
        return delivered.objectionRoutes.contains(op.key) || every
    }

    private func objected(_ op: InthGatePolicy.Operation) -> Bool {
        state.objections.contains { o in
            o.operation == op.key || op.purposes.contains { o.operation == Self.syntheticKey($0) }
        }
    }

    /// A later refusal answers a constraint: an ordinary refusal of the operation or of
    /// the constraint's purpose answers every constraint on it; a separate refusal only
    /// the separate constraint naming the same operation, purpose and activity (D23).
    private func refusedAfter(_ grant: InthGateState.Grant, _ key: String, _ c: InthGatePolicy.Constraint) -> Bool {
        state.refusals.contains { r in
            if r.seq <= grant.seq { return false }
            if r.activity != nil {
                return c.separate && r.target == key && r.purpose == c.purpose && r.activity == c.activity
            }
            return r.target == key || r.target == Self.syntheticKey(c.purpose)
        }
    }

    private func grantCovers(
        _ grant: InthGateState.Grant, _ op: InthGatePolicy.Operation, _ c: InthGatePolicy.Constraint
    ) -> Bool {
        if !Self.actorMeets(grant.by, c.grantBy) { return false }
        if c.separate {
            return grant.target == op.key && grant.purpose == c.purpose && grant.activity == c.activity
        }
        if grant.activity != nil { return false }
        if op.synthetic || (policy.granularity[c.purpose] ?? .purpose) == .operation {
            return grant.target == op.key
        }
        return grant.target == op.key || grant.target == Self.syntheticKey(c.purpose)
    }

    private func consentReason(
        _ op: InthGatePolicy.Operation, _ c: InthGatePolicy.Constraint
    ) throws -> (reason: InthGateReason?, expiresAt: InthGateInstant?) {
        let candidates = state.grants.filter { grantCovers($0, op, c) && !refusedAfter($0, op.key, c) }
        var failure: InthGateReason?
        for grant in candidates {
            let deadline = try InthGateCalendar.earliest(grant.at, policy.duties.consentMax ?? [])
            if let deadline, try InthGateCalendar.parseInstant(at) >= deadline {
                // At or before `at`, so within year 9999.
                failure = .grantExpired(purpose: c.purpose, deadline: InthGateCalendar.toInstant(deadline) ?? "")
                continue
            }
            if let before = policy.duties.invalidateGrantsBefore?[c.purpose],
               try InthGateCalendar.parseInstant(grant.at) <= InthGateCalendar.parseInstant(before) {
                failure = .grantInvalidated(purpose: c.purpose, before: before)
                continue
            }
            return (nil, deadline)
        }
        if let failure { return (failure, nil) }
        return (.noGrant(purpose: c.purpose, grantBy: c.grantBy, activity: c.separate ? c.activity : nil), nil)
    }

    /// A migrated vendor denial (D11) closes the operation under any non-exempt
    /// requirement until a later effective grant naming that operation.
    private func migratedDenial(_ op: InthGatePolicy.Operation, _ constraints: [InthGatePolicy.Constraint]) -> Bool {
        if constraints.allSatisfy({ $0.requirement == "exempt" }) { return false }
        return state.refusals.contains { r in
            r.migrated == true && r.target == op.key
                && !state.grants.contains { $0.seq > r.seq && $0.activity == nil && $0.target == op.key }
        }
    }

    /// Exercised rights and active signal bindings that target the operation (D1).
    private func blockedByRestrictions(_ key: String) -> [InthGateReason] {
        var reasons: [InthGateReason] = []
        for right in policy.rights where right.targets.contains(where: { $0.operation == key }) {
            for exercised in state.rights where exercised.right == right.id {
                reasons.append(.rightExercised(right: right.id, scope: exercised.scope))
            }
        }
        for signal in state.signals where signal.liftedAt == nil {
            let bound = policy.signals.contains { $0.activity == signal.activity && $0.right == signal.right }
            let right = policy.rights.first { $0.id == signal.right }
            if bound, right?.targets.contains(where: { $0.operation == key && $0.activity == signal.activity }) == true {
                reasons.append(.signalActive(activity: signal.activity, right: signal.right))
            }
        }
        return reasons
    }

    private func constraintReasons(
        _ op: InthGatePolicy.Operation, _ c: InthGatePolicy.Constraint
    ) throws -> (reasons: [InthGateReason], expiresAt: InthGateInstant?) {
        switch c.requirement {
        case "exempt", "opt-out":
            // Opt-out is enforced through rights and signal targets above (D1).
            return ([], nil)
        case "notice":
            let notice = try noticeStatus(op.key)
            return (notice.current ? [] : [.noticeUndelivered(notice: notice.id)], notice.current ? notice.until : nil)
        case "objectable":
            var reasons: [InthGateReason] = []
            let notice = try noticeStatus(op.key)
            if !notice.current { reasons.append(.noticeUndelivered(notice: notice.id)) }
            if !routeDelivered(op) { reasons.append(.objectionRouteUndelivered(operation: op.key)) }
            if objected(op) { reasons.append(.objected(operation: op.key)) }
            return (reasons, notice.current ? notice.until : nil)
        case "consent":
            let result = try consentReason(op, c)
            return (result.reason.map { [$0] } ?? [], result.expiresAt)
        default:
            return ([.prohibited(constraint: c)], nil)
        }
    }

    public func gate(_ key: String) throws -> InthGateResult {
        guard let op = policy.operationsByKey[key] else {
            return InthGateResult(open: false, reasons: [.unknownOperation(operation: key)], nextChangeAt: nil)
        }
        let constraints = policy.constraintsByOperation[key] ?? []
        var reasons = blockedByRestrictions(key)
        if let semantics {
            let supported = Set(semantics)
            for flag in op.requires ?? [] where !supported.contains(flag) {
                reasons.append(.unsupportedSemantics(semantics: flag))
            }
        }
        if !collectionNoticeDelivered(key) {
            reasons.append(.noticeUndelivered(notice: currentNotice(.noticeAtCollection, key)?.id ?? Self.noticeAtCollection))
        }
        if migratedDenial(op, constraints) {
            reasons.append(.migratedDenial(operation: key))
        }
        var next: InthGateInstant?
        for c in constraints {
            let result = try constraintReasons(op, c)
            reasons.append(contentsOf: result.reasons)
            if let expiresAt = result.expiresAt, next.map({ expiresAt < $0 }) ?? true {
                next = expiresAt
            }
        }
        var seen = Set<InthGateReason>()
        let unique = reasons.filter { seen.insert($0).inserted }
        // A deadline past year 9999 is later than every instant the gate can be asked about.
        return InthGateResult(open: unique.isEmpty, reasons: unique, nextChangeAt: next.flatMap(InthGateCalendar.toInstant))
    }

    /// D12: `has(purpose)` gates the synthetic operation.
    public func has(purpose: String) throws -> Bool { try gate(Self.syntheticKey(purpose)).open }

    /// D12: a service gates its base operation, or `service/operation`.
    public func has(service: String, operation: String? = nil) throws -> Bool {
        try gate(operation.map { "\(service)/\($0)" } ?? service).open
    }

    /// Advisory (§10.7): no exercised right and no active signal binding blocks the
    /// activity. Gates stay the authority.
    public func allows(_ activity: String) -> Bool {
        let exercised = policy.rights.contains { right in
            right.activities.contains(activity) && state.rights.contains { $0.right == right.id }
        }
        let signalled = state.signals.contains { s in
            s.liftedAt == nil && s.activity == activity
                && policy.signals.contains { $0.activity == s.activity && $0.right == s.right }
        }
        return !exercised && !signalled
    }
}
