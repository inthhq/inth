import Foundation

extension Policy {
    /// Notice delivery instants and delivered objection routes passed to ``gate(_:input:)``
    /// and ``envelope(_:)``.
    public struct Deliveries: Codable, Equatable, Hashable, Sendable {
        /// Delivery instant per notice version (`"notice:..."`).
        public let notices: [String: String]
        /// Operation keys whose objection route was delivered.
        public let objectionRoutes: [String]

        public init(notices: [String: String] = [:], objectionRoutes: [String] = []) {
            self.notices = notices
            self.objectionRoutes = objectionRoutes
        }
    }

    /// Input to ``gate(_:input:)``.
    public struct GateInput: Equatable, Sendable {
        public let policy: ResolvedPolicy
        public let state: SessionState
        public let delivered: Deliveries
        public let at: String
        /// The scope whose notices count; defaults to `.device`.
        public let scope: Scope
        /// Semantics flags the client supports; `nil` assumes every flag.
        public let semantics: [String]?
        /// Optional consent-choice purpose scope for category-only, non-IAB policies.
        /// Read only by ``PolicyEnvelopeEngine/firstLayer(_:)`` and ``Policy/envelope(_:)``.
        public let choicePurposes: [Purpose]?

        public init(
            policy: ResolvedPolicy,
            state: SessionState,
            delivered: Deliveries,
            at: String,
            scope: Scope = .device,
            semantics: [String]? = nil,
            choicePurposes: [Purpose]? = nil
        ) {
            self.policy = policy
            self.state = state
            self.delivered = delivered
            self.at = at
            self.scope = scope
            self.semantics = semantics
            self.choicePurposes = choicePurposes
        }
    }

    /// Why an operation gate is closed.
    public enum GateReason: Equatable, Hashable, Sendable {
        case rightExercised(right: String, scope: Scope)
        case signalActive(signal: SignalKind, activity: Activity, right: String)
        case noticeUndelivered(notice: String)
        case objectionRouteUndelivered(operation: String)
        case objected(operation: String)
        case migratedDenial(operation: String)
        case noGrant(purpose: Purpose, grantBy: Actor, activity: Activity?)
        case grantExpired(purpose: Purpose, deadline: String)
        case grantInvalidated(purpose: Purpose, before: String)
        case prohibited(constraint: Constraint)
        case unknownOperation(operation: String)
        case unsupportedSemantics(semantics: String)

        /// The wire `"kind"` discriminator for this reason.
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
            }
        }
    }

    /// Whether an operation may run at `input.at`, why not if closed, and the
    /// earliest instant the answer can change without a new act.
    public struct GateResult: Equatable, Hashable, Sendable {
        public let open: Bool
        public let reasons: [GateReason]
        public let nextChangeAt: String?

        public init(open: Bool, reasons: [GateReason], nextChangeAt: String?) {
            self.open = open
            self.reasons = reasons
            self.nextChangeAt = nextChangeAt
        }
    }

    /// Evaluates whether the operation named `key` may run under `input`.
    ///
    /// Throws ``Error/invalidInstant(_:)`` or ``Error/invalidPeriod(_:)`` if an
    /// evaluated timestamp or duty period is malformed.
    public static func gate(_ key: String, input: GateInput) throws -> GateResult {
        try PolicyGateEngine.gate(key, input: input)
    }
}

@_spi(InthInternal)
@_spi(InthInternal) public enum PolicyGateEngine {
    enum NoticeKind: String {
        case firstLayer = "first-layer"
        case settingsLink = "settings-link"
        case noticeAtCollection = "notice-at-collection"
    }

    static func noticeKind(_ notice: Policy.NoticeVersion) -> NoticeKind {
        if notice.id == Policy.settingsLinkNotice { return .settingsLink }
        return notice.placement == .firstLayer ? .firstLayer : .noticeAtCollection
    }

    static func grantGranularity(
        _ policy: Policy.ResolvedPolicy,
        purpose: Policy.Purpose
    ) -> Policy.ResolvedPolicy.Granularity {
        policy.index.granularityByPurpose[purpose] ?? .purpose
    }

    @_spi(InthInternal)
    public static func isPerOperationGranularity(
        _ policy: Policy.ResolvedPolicy,
        purpose: Policy.Purpose
    ) -> Bool {
        grantGranularity(policy, purpose: purpose) == .operation
    }

    static func actorMeets(_ by: Policy.GrantBy, _ actor: Policy.Actor) -> Bool {
        switch actor {
        case .guardian: return by == .guardian
        case .self: return by == .subject
        case .person: return true
        }
    }

    static func settingsLinkShown(
        _ policy: Policy.ResolvedPolicy,
        _ notice: Policy.NoticeVersion
    ) -> Bool {
        notice.operations.contains { policy.index.operationsByKey[$0]?.synthetic == false }
    }

    static func currentNotice(
        _ input: Policy.GateInput,
        kind: NoticeKind,
        key: String
    ) -> Policy.NoticeVersion? {
        input.policy.notices.first {
            noticeKind($0) == kind && $0.scope == input.scope && $0.operations.contains(key)
        }
    }

    static func settingsLinkDelivered(_ input: Policy.GateInput, key: String) -> Bool {
        guard let link = currentNotice(input, kind: .settingsLink, key: key) else {
            return false
        }
        return settingsLinkShown(input.policy, link) && input.delivered.notices[link.version] != nil
    }

    static func firstLayerRouteDelivered(_ input: Policy.GateInput, key: String) -> Bool {
        if input.policy.settings.objectionPlacement == .firstLayer
            || (input.policy.settings.firstLayerFloor ?? .none) == .none
        {
            return false
        }
        guard let notice = currentNotice(input, kind: .firstLayer, key: key) else {
            return false
        }
        return input.delivered.notices[notice.version] != nil
    }

    static func collectionNoticeDelivered(_ input: Policy.GateInput, key: String) -> Bool {
        if input.policy.settings.noticeAtCollection != true {
            return true
        }
        guard let notice = currentNotice(input, kind: .noticeAtCollection, key: key) else {
            return false
        }
        return input.delivered.notices[notice.version] != nil
    }

    private static func siteRouteDelivered(_ input: Policy.GateInput, key: String) -> Bool {
        input.delivered.objectionRoutes.contains(key)
            || settingsLinkDelivered(input, key: key)
            || firstLayerRouteDelivered(input, key: key)
    }

    private static func routeDelivered(_ input: Policy.GateInput, _ op: Policy.ResolvedOperation) -> Bool {
        if !op.synthetic {
            return siteRouteDelivered(input, key: op.key)
        }
        let purpose = op.purposes.first
        let site = input.policy.operations.filter { o in
            !o.synthetic && purpose.map { o.purposes.contains($0) } == true
        }
        let every = !site.isEmpty && site.allSatisfy { siteRouteDelivered(input, key: $0.key) }
        if let link = currentNotice(input, kind: .settingsLink, key: op.key) {
            return every && site.contains { link.operations.contains($0.key) }
        }
        return input.delivered.objectionRoutes.contains(op.key)
            || every
            || (site.isEmpty && firstLayerRouteDelivered(input, key: op.key))
    }

    private static func objected(_ state: Policy.SessionState, _ op: Policy.ResolvedOperation) -> Bool {
        state.objections.contains { o in
            o.operation == op.key || op.purposes.contains { o.operation == $0.syntheticOperationKey }
        }
    }

    private static func refusedAfter(
        _ refusals: [Policy.Refusal],
        grant: Policy.Grant,
        key: String,
        constraint: Policy.Constraint
    ) -> Bool {
        refusals.contains { r in
            if r.seq <= grant.seq { return false }
            if r.activity != nil {
                return constraint.separate
                    && r.target == key
                    && r.purpose == constraint.purpose
                    && r.activity == constraint.activity
            }
            return r.target == key || r.target == constraint.purpose.syntheticOperationKey
        }
    }

    private static func grantCovers(
        _ input: Policy.GateInput,
        grant: Policy.Grant,
        op: Policy.ResolvedOperation,
        constraint: Policy.Constraint
    ) -> Bool {
        if !actorMeets(grant.by, constraint.grantBy) {
            return false
        }
        if constraint.separate {
            return grant.target == op.key
                && grant.purpose == constraint.purpose
                && grant.activity == constraint.activity
        }
        if grant.activity != nil {
            return false
        }
        if op.synthetic || grantGranularity(input.policy, purpose: constraint.purpose) == .operation {
            return grant.target == op.key
        }
        return grant.target == op.key || grant.target == constraint.purpose.syntheticOperationKey
    }

    static func migratedDenial(
        _ state: Policy.SessionState,
        _ op: Policy.ResolvedOperation,
        _ constraints: [Policy.Constraint]
    ) -> Bool {
        if constraints.allSatisfy({ $0.requirement == .exempt }) {
            return false
        }
        return state.refusals.contains { r in
            r.migrated == true
                && r.target == op.key
                && !state.grants.contains { $0.seq > r.seq && $0.activity == nil && $0.target == op.key }
        }
    }

    static func blockedByRestrictions(
        _ input: Policy.GateInput,
        key: String
    ) -> [Policy.GateReason] {
        var reasons: [Policy.GateReason] = []
        for right in input.policy.rights where right.targets.contains(where: { $0.operation == key }) {
            for exercised in input.state.rights where exercised.right == right.id {
                reasons.append(.rightExercised(right: right.id, scope: exercised.scope))
            }
        }
        for signal in input.state.signals where signal.optedBackInAt == nil {
            let bindingKey = Policy.ResolvedPolicy.SignalBindingKey(activity: signal.activity, right: signal.right)
            if input.policy.index.signalBindings.contains(bindingKey),
               input.policy.index.rightsByID[signal.right]?.targets.contains(where: {
                   $0.operation == key && $0.activity == signal.activity
               }) == true
            {
                reasons.append(.signalActive(signal: .gpc, activity: signal.activity, right: signal.right))
            }
        }
        return reasons
    }

    private static func noticeStatus(
        _ input: Policy.GateInput,
        key: String,
        atExact: inout PolicyCalendar.ExactInstant?
    ) throws -> (current: Bool, until: PolicyCalendar.ExactInstant?, id: String) {
        let notice = currentNotice(input, kind: .firstLayer, key: key)
        if notice == nil, let link = currentNotice(input, kind: .settingsLink, key: key) {
            return (settingsLinkDelivered(input, key: key), nil, link.id)
        }
        let id = notice?.id ?? "first-layer"
        guard let notice, let deliveredAt = input.delivered.notices[notice.version] else {
            return (false, nil, id)
        }
        let until = try PolicyCalendar.pickExact(
            deliveredAt,
            input.policy.settings.noticeRepeat ?? [],
            earliest: true
        )
        if let until {
            let now = try resolveAt(input.at, cache: &atExact)
            return (now < until, until, id)
        }
        return (true, nil, id)
    }

    private static func resolveAt(
        _ at: String,
        cache: inout PolicyCalendar.ExactInstant?
    ) throws -> PolicyCalendar.ExactInstant {
        if let cached = cache { return cached }
        let parsed = try PolicyCalendar.parseInstant(at)
        cache = parsed
        return parsed
    }

    static func siteOperationBlockReason(
        _ input: Policy.GateInput,
        key: String
    ) -> Policy.GateReason? {
        if let firstBlocked = blockedByRestrictions(input, key: key).first {
            return firstBlocked
        }
        if let prohibited = (input.policy.index.constraintsByOperation[key] ?? []).first(where: {
            $0.requirement == .prohibited
        }) {
            return .prohibited(constraint: prohibited)
        }
        return nil
    }

    private static func siteConsentOperations(
        _ policy: Policy.ResolvedPolicy,
        purpose: Policy.Purpose
    ) -> [Policy.ResolvedOperation] {
        policy.operations.filter { op in
            !op.synthetic
                && !op.key.hasPrefix("purpose:")
                && (policy.index.constraintsByOperation[op.key] ?? []).contains {
                    $0.purpose == purpose && $0.requirement == .consent
                }
        }
    }

    /// Whether no consent for `constraint` on `op` stands at `input.at`: none was given, or the
    /// one given expired or was invalidated. An instant that does not parse counts as none.
    static func consentLapsed(
        _ input: Policy.GateInput,
        op: Policy.ResolvedOperation,
        constraint: Policy.Constraint
    ) -> Bool {
        var atExact: PolicyCalendar.ExactInstant?
        guard let result = try? directConsentReason(input, op: op, constraint: constraint, atExact: &atExact) else {
            return true
        }
        return result.reason != nil
    }

    private static func directConsentReason(
        _ input: Policy.GateInput,
        op: Policy.ResolvedOperation,
        constraint: Policy.Constraint,
        atExact: inout PolicyCalendar.ExactInstant?
    ) throws -> (reason: Policy.GateReason?, expiresAt: PolicyCalendar.ExactInstant?) {
        let consentMax = input.policy.settings.consentMax ?? []
        let invalidateBefore = input.policy.settings.invalidateGrantsBefore?[constraint.purpose]
        var invalidateExact: PolicyCalendar.ExactInstant?

        var failure: Policy.GateReason?
        var latest: PolicyCalendar.ExactInstant?

        for grant in input.state.grants {
            guard grantCovers(input, grant: grant, op: op, constraint: constraint),
                  !refusedAfter(input.state.refusals, grant: grant, key: op.key, constraint: constraint)
            else {
                continue
            }
            let grantExact = try PolicyCalendar.parseInstant(grant.at)
            let deadline = try PolicyCalendar.pickExact(grantExact, consentMax, earliest: true)
            if let deadline {
                let now = try resolveAt(input.at, cache: &atExact)
                if now >= deadline {
                    failure = .grantExpired(
                        purpose: constraint.purpose,
                        deadline: try PolicyCalendar.wireInstant(deadline)
                    )
                    continue
                }
            }
            if let before = invalidateBefore {
                let beforeExact: PolicyCalendar.ExactInstant
                if let cached = invalidateExact {
                    beforeExact = cached
                } else {
                    beforeExact = try PolicyCalendar.parseInstant(before)
                    invalidateExact = beforeExact
                }
                if grantExact <= beforeExact {
                    failure = .grantInvalidated(purpose: constraint.purpose, before: before)
                    continue
                }
            }
            guard let deadline else {
                return (nil, nil)
            }
            if latest == nil || deadline > latest! {
                latest = deadline
            }
        }
        if let latest {
            return (nil, latest)
        }
        if let failure {
            return (failure, nil)
        }
        return (
            .noGrant(
                purpose: constraint.purpose,
                grantBy: constraint.grantBy,
                activity: constraint.separate ? constraint.activity : nil
            ),
            nil
        )
    }

    private static func actorRank(_ actor: Policy.Actor) -> Int {
        switch actor {
        case .guardian: return 2
        case .self: return 1
        case .person: return 0
        }
    }

    private static func preferConsentFailure(
        _ existing: Policy.GateReason?,
        _ incoming: Policy.GateReason
    ) -> Policy.GateReason {
        guard let existing else { return incoming }
        if case .unsupportedSemantics = existing { return existing }
        if case .unsupportedSemantics = incoming { return incoming }
        guard case let .noGrant(_, grantBy, _) = incoming else { return existing }
        if case let .noGrant(_, existingGrantBy, _) = existing {
            return actorRank(grantBy) > actorRank(existingGrantBy) ? incoming : existing
        }
        return incoming
    }

    private static func consentReason(
        _ input: Policy.GateInput,
        op: Policy.ResolvedOperation,
        constraint: Policy.Constraint,
        atExact: inout PolicyCalendar.ExactInstant?
    ) throws -> (reason: Policy.GateReason?, expiresAt: PolicyCalendar.ExactInstant?) {
        guard op.synthetic,
              !constraint.separate,
              grantGranularity(input.policy, purpose: constraint.purpose) == .operation
        else {
            return try directConsentReason(input, op: op, constraint: constraint, atExact: &atExact)
        }
        let allSiteOps = siteConsentOperations(input.policy, purpose: constraint.purpose)
        if allSiteOps.isEmpty {
            return try directConsentReason(input, op: op, constraint: constraint, atExact: &atExact)
        }
        let siteOps = allSiteOps.filter { siteOperationBlockReason(input, key: $0.key) == nil }
        if siteOps.isEmpty {
            let blockReason = allSiteOps.first.flatMap { siteOperationBlockReason(input, key: $0.key) }
                ?? .noGrant(purpose: constraint.purpose, grantBy: constraint.grantBy, activity: nil)
            return (blockReason, nil)
        }
        let supported = input.semantics.map(Set.init)
        var allOpsOpen = true
        var opsEarliest: PolicyCalendar.ExactInstant?
        var opsFailure: Policy.GateReason?
        for siteOp in siteOps {
            if let supported {
                for flag in siteOp.requires ?? [] where !supported.contains(flag) {
                    allOpsOpen = false
                    opsFailure = preferConsentFailure(opsFailure, .unsupportedSemantics(semantics: flag))
                }
            }
            let opConstraints = input.policy.index.constraintsByOperation[siteOp.key] ?? []
            if migratedDenial(input.state, siteOp, opConstraints) {
                allOpsOpen = false
                if opsFailure == nil {
                    opsFailure = .migratedDenial(operation: siteOp.key)
                }
            }
            let siteConstraints = opConstraints.filter {
                $0.purpose == constraint.purpose && $0.requirement == .consent
            }
            let hasOrdinary = siteConstraints.contains { !$0.separate }
            let checks: [Policy.Constraint] =
                (hasOrdinary
                    && constraint.grantBy != .person
                    && !siteConstraints.contains { !$0.separate && $0.grantBy == constraint.grantBy })
                ? siteConstraints + [constraint]
                : siteConstraints
            for sc in checks {
                let outcome = try directConsentReason(input, op: siteOp, constraint: sc, atExact: &atExact)
                if let reason = outcome.reason {
                    allOpsOpen = false
                    opsFailure = preferConsentFailure(opsFailure, reason)
                } else if let exp = outcome.expiresAt {
                    if opsEarliest == nil || exp < opsEarliest! {
                        opsEarliest = exp
                    }
                }
            }
        }
        if allOpsOpen {
            return (nil, opsEarliest)
        }
        return (
            opsFailure ?? .noGrant(purpose: constraint.purpose, grantBy: constraint.grantBy, activity: nil),
            nil
        )
    }

    static func exactConstraintReasons(
        _ input: Policy.GateInput,
        op: Policy.ResolvedOperation,
        constraint: Policy.Constraint,
        atExact: inout PolicyCalendar.ExactInstant?
    ) throws -> (reasons: [Policy.GateReason], expiresAt: PolicyCalendar.ExactInstant?) {
        switch constraint.requirement {
        case .exempt, .optOut:
            return ([], nil)
        case .notice:
            let notice = try noticeStatus(input, key: op.key, atExact: &atExact)
            return (
                notice.current ? [] : [.noticeUndelivered(notice: notice.id)],
                notice.current ? notice.until : nil
            )
        case .canObject:
            var reasons: [Policy.GateReason] = []
            let notice = try noticeStatus(input, key: op.key, atExact: &atExact)
            if !notice.current {
                reasons.append(.noticeUndelivered(notice: notice.id))
            }
            if !routeDelivered(input, op) {
                reasons.append(.objectionRouteUndelivered(operation: op.key))
            }
            if objected(input.state, op) {
                reasons.append(.objected(operation: op.key))
            }
            return (reasons, notice.current ? notice.until : nil)
        case .consent:
            let result = try consentReason(input, op: op, constraint: constraint, atExact: &atExact)
            return (result.reason.map { [$0] } ?? [], result.expiresAt)
        case .prohibited:
            return ([.prohibited(constraint: constraint)], nil)
        }
    }

    static func gate(_ key: String, input: Policy.GateInput) throws -> Policy.GateResult {
        guard let op = input.policy.index.operationsByKey[key] else {
            return Policy.GateResult(
                open: false,
                reasons: [.unknownOperation(operation: key)],
                nextChangeAt: nil
            )
        }
        let constraints = input.policy.index.constraintsByOperation[key] ?? []
        var reasons = blockedByRestrictions(input, key: key)
        if let semantics = input.semantics {
            let supported = Set(semantics)
            for flag in op.requires ?? [] where !supported.contains(flag) {
                reasons.append(.unsupportedSemantics(semantics: flag))
            }
        }
        if !collectionNoticeDelivered(input, key: key) {
            let noticeID = currentNotice(input, kind: .noticeAtCollection, key: key)?.id
                ?? Policy.noticeAtCollectionID
            reasons.append(.noticeUndelivered(notice: noticeID))
        }
        if migratedDenial(input.state, op, constraints) {
            reasons.append(.migratedDenial(operation: key))
        }
        var atExact: PolicyCalendar.ExactInstant?
        var next: PolicyCalendar.ExactInstant?
        for constraint in constraints {
            let result = try exactConstraintReasons(input, op: op, constraint: constraint, atExact: &atExact)
            reasons.append(contentsOf: result.reasons)
            if let expiresAt = result.expiresAt {
                if next == nil || expiresAt < next! {
                    next = expiresAt
                }
            }
        }
        var seen = Set<Policy.GateReason>()
        seen.reserveCapacity(reasons.count)
        let unique = reasons.filter { seen.insert($0).inserted }
        return Policy.GateResult(
            open: unique.isEmpty,
            reasons: unique,
            nextChangeAt: next.flatMap(PolicyCalendar.toInstant)
        )
    }

    @_spi(InthInternal)
    public static func allows(_ activity: Policy.Activity, input: Policy.GateInput) -> Bool {
        let exercised = input.policy.rights.contains { right in
            right.activities.contains(activity)
                && input.state.rights.contains { $0.right == right.id }
        }
        if exercised { return false }
        let signalled = input.state.signals.contains { s in
            s.optedBackInAt == nil
                && s.activity == activity
                && input.policy.index.signalBindings.contains(
                    Policy.ResolvedPolicy.SignalBindingKey(activity: s.activity, right: s.right)
                )
        }
        return !signalled
    }
}

extension Policy.GateReason: Codable {
    private enum CodingKeys: String, CodingKey {
        case kind, right, scope, signal, activity, notice, operation
        case purpose, grantBy, deadline, before, constraint, semantics
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        let kind = try c.decode(String.self, forKey: .kind)
        switch kind {
        case "right-exercised":
            self = .rightExercised(
                right: try c.decode(String.self, forKey: .right),
                scope: try c.decode(Policy.Scope.self, forKey: .scope)
            )
        case "signal-active":
            self = .signalActive(
                signal: try c.decode(Policy.SignalKind.self, forKey: .signal),
                activity: try c.decode(Policy.Activity.self, forKey: .activity),
                right: try c.decode(String.self, forKey: .right)
            )
        case "notice-undelivered":
            self = .noticeUndelivered(notice: try c.decode(String.self, forKey: .notice))
        case "objection-route-undelivered":
            self = .objectionRouteUndelivered(operation: try c.decode(String.self, forKey: .operation))
        case "objected":
            self = .objected(operation: try c.decode(String.self, forKey: .operation))
        case "migrated-denial":
            self = .migratedDenial(operation: try c.decode(String.self, forKey: .operation))
        case "no-grant":
            self = .noGrant(
                purpose: try c.decode(Policy.Purpose.self, forKey: .purpose),
                grantBy: try c.decode(Policy.Actor.self, forKey: .grantBy),
                activity: try c.decodeIfPresent(Policy.Activity.self, forKey: .activity)
            )
        case "grant-expired":
            self = .grantExpired(
                purpose: try c.decode(Policy.Purpose.self, forKey: .purpose),
                deadline: try c.decode(String.self, forKey: .deadline)
            )
        case "grant-invalidated":
            self = .grantInvalidated(
                purpose: try c.decode(Policy.Purpose.self, forKey: .purpose),
                before: try c.decode(String.self, forKey: .before)
            )
        case "prohibited":
            self = .prohibited(constraint: try c.decode(Policy.Constraint.self, forKey: .constraint))
        case "unknown-operation":
            self = .unknownOperation(operation: try c.decode(String.self, forKey: .operation))
        case "unsupported-semantics":
            self = .unsupportedSemantics(semantics: try c.decode(String.self, forKey: .semantics))
        default:
            throw DecodingError.dataCorruptedError(
                forKey: .kind,
                in: c,
                debugDescription: "Unknown gate reason kind '\(kind)'"
            )
        }
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(kind, forKey: .kind)
        switch self {
        case let .rightExercised(right, scope):
            try c.encode(right, forKey: .right)
            try c.encode(scope, forKey: .scope)
        case let .signalActive(signal, activity, right):
            try c.encode(signal, forKey: .signal)
            try c.encode(activity, forKey: .activity)
            try c.encode(right, forKey: .right)
        case let .noticeUndelivered(notice):
            try c.encode(notice, forKey: .notice)
        case let .objectionRouteUndelivered(operation),
             let .objected(operation),
             let .migratedDenial(operation),
             let .unknownOperation(operation):
            try c.encode(operation, forKey: .operation)
        case let .noGrant(purpose, grantBy, activity):
            try c.encode(purpose, forKey: .purpose)
            try c.encode(grantBy, forKey: .grantBy)
            try c.encodeIfPresent(activity, forKey: .activity)
        case let .grantExpired(purpose, deadline):
            try c.encode(purpose, forKey: .purpose)
            try c.encode(deadline, forKey: .deadline)
        case let .grantInvalidated(purpose, before):
            try c.encode(purpose, forKey: .purpose)
            try c.encode(before, forKey: .before)
        case let .prohibited(constraint):
            try c.encode(constraint, forKey: .constraint)
        case let .unsupportedSemantics(semantics):
            try c.encode(semantics, forKey: .semantics)
        }
    }
}

extension Policy.GateResult: Codable {
    private enum CodingKeys: String, CodingKey {
        case open, reasons, nextChangeAt
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        open = try c.decode(Bool.self, forKey: .open)
        reasons = try c.decode([Policy.GateReason].self, forKey: .reasons)
        nextChangeAt = try c.decode(String?.self, forKey: .nextChangeAt)
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(open, forKey: .open)
        try c.encode(reasons, forKey: .reasons)
        try c.encode(nextChangeAt, forKey: .nextChangeAt)
    }
}
