import Foundation

extension Policy {
    /// First-layer presentation owed by the policy.
    public enum FirstLayer: String, CaseIterable, Codable, Hashable, Sendable {
        case none
        case notice
        case choice
    }

    /// Control discriminator in a UI envelope.
    public enum ControlKind: String, CaseIterable, Codable, Hashable, Sendable {
        case acceptAll = "accept-all"
        case rejectAll = "reject-all"
        case settingsLink = "settings-link"
        case purposeSwitch = "purpose-switch"
        case operationSwitch = "operation-switch"
        case separateSwitch = "separate-switch"
        case consentStep = "consent-step"
        case objectionSwitch = "objection-switch"
        case rightLink = "right-link"
        case noticeAtCollectionLink = "notice-at-collection-link"
        case acknowledge
        case close
        case signalStatus = "signal-status"
    }

    /// Which layer a control belongs to.
    public enum ControlLayer: String, CaseIterable, Codable, Hashable, Sendable {
        case first
        case settings
    }

    /// Prominence weight applied to primary choice buttons when equal prominence holds.
    public enum ControlWeight: String, CaseIterable, Codable, Hashable, Sendable {
        case equal
    }

    /// Why a switch or consent step is locked in settings.
    public enum LockReason: String, CaseIterable, Codable, Hashable, Sendable {
        case exempt
        case rightExercised = "right-exercised"
        case signalActive = "signal-active"
        case prohibited
        case needsGuardian = "needs-guardian"
    }

    /// Initial value of a switch or step control: explicit boolean or `"unanswered"`.
    public enum ControlValue: Equatable, Hashable, Sendable {
        case bool(Bool)
        case unanswered
    }

    /// Operations and purposes affected by `accept-all` or `reject-all`.
    public struct ControlTargets: Codable, Equatable, Hashable, Sendable {
        public let operations: [String]
        public let purposes: [Purpose]

        public init(operations: [String], purposes: [Purpose]) {
            self.operations = operations
            self.purposes = purposes
        }
    }

    /// Notice identifier and version attached to an `acknowledge` or `links:settings` control.
    public struct ControlNotice: Codable, Equatable, Hashable, Sendable {
        public let id: String
        public let version: String

        public init(id: String, version: String) {
            self.id = id
            self.version = version
        }
    }

    /// One required or optional UI control in an ``Envelope``.
    public struct Control: Equatable, Hashable, Sendable {
        /// Kind-specific fields carried by a control.
        public enum Payload: Equatable, Hashable, Sendable {
            case acceptAll(weight: ControlWeight?, grants: ControlTargets)
            case rejectAll(weight: ControlWeight?, refuses: ControlTargets)
            case settingsLink(notice: ControlNotice?)
            case purposeSwitch(purposes: [Purpose], value: ControlValue, preselected: Bool?)
            case operationSwitch(
                parent: String,
                operation: String,
                vendor: String?,
                purposes: [Purpose],
                requirement: Requirement?,
                value: ControlValue,
                preselected: Bool?,
                disabled: Bool,
                lockReason: LockReason?
            )
            case separateSwitch(
                parent: String,
                operation: String,
                purposes: [Purpose],
                requirement: Requirement,
                activity: Activity,
                actor: Actor,
                value: ControlValue,
                disabled: Bool,
                lockReason: LockReason?
            )
            case consentStep(
                parent: String,
                operation: String,
                purposes: [Purpose],
                requirement: Requirement,
                actor: Actor,
                value: ControlValue,
                disabled: Bool,
                lockReason: LockReason?
            )
            case objectionSwitch(
                operation: String,
                vendor: String?,
                value: ControlValue
            )
            case rightLink(
                rights: [String],
                exercised: [String],
                titles: [String: String],
                icon: RightIcon?,
                alternativeGroup: String?
            )
            case noticeAtCollectionLink
            case acknowledge(notice: ControlNotice)
            case close
            case signalStatus

            /// The wire `"kind"` for this payload.
            public var kind: ControlKind {
                switch self {
                case .acceptAll: return .acceptAll
                case .rejectAll: return .rejectAll
                case .settingsLink: return .settingsLink
                case .purposeSwitch: return .purposeSwitch
                case .operationSwitch: return .operationSwitch
                case .separateSwitch: return .separateSwitch
                case .consentStep: return .consentStep
                case .objectionSwitch: return .objectionSwitch
                case .rightLink: return .rightLink
                case .noticeAtCollectionLink: return .noticeAtCollectionLink
                case .acknowledge: return .acknowledge
                case .close: return .close
                case .signalStatus: return .signalStatus
                }
            }
        }

        public let id: String
        public let layer: ControlLayer
        public let group: String
        public let required: Bool
        public let locked: Bool
        public let scope: Scope
        public let viewRevision: String
        public let payload: Payload

        /// The wire `"kind"` discriminator of this control.
        public var kind: ControlKind { payload.kind }

        public init(
            id: String,
            layer: ControlLayer,
            group: String,
            required: Bool,
            locked: Bool,
            scope: Scope,
            viewRevision: String,
            payload: Payload
        ) {
            self.id = id
            self.layer = layer
            self.group = group
            self.required = required
            self.locked = locked
            self.scope = scope
            self.viewRevision = viewRevision
            self.payload = payload
        }
    }

    /// View-specific parameters passed to ``envelope(_:)``.
    public struct ViewContext: Codable, Equatable, Hashable, Sendable {
        public let scope: Scope
        /// Defaults to the state's revision for `scope` when `nil`.
        public let viewRevision: String?
        /// Whether a privacy signal (GPC) is currently present on the page.
        public let signalsPresent: Bool?

        public init(scope: Scope, viewRevision: String? = nil, signalsPresent: Bool? = nil) {
            self.scope = scope
            self.viewRevision = viewRevision
            self.signalsPresent = signalsPresent
        }

        public func encode(to encoder: any Encoder) throws {
            var c = encoder.container(keyedBy: CodingKeys.self)
            try c.encode(scope, forKey: .scope)
            try c.encodeIfPresent(viewRevision, forKey: .viewRevision)
            try c.encodeIfPresent(signalsPresent, forKey: .signalsPresent)
        }

        private enum CodingKeys: String, CodingKey {
            case scope, viewRevision, signalsPresent
        }
    }

    /// Input to ``envelope(_:)``.
    public struct EnvelopeInput: Equatable, Sendable {
        public let policy: ResolvedPolicy
        public let state: SessionState
        public let delivered: Deliveries
        public let at: String
        public let view: ViewContext
        /// Semantics flags the client supports; `nil` assumes every flag.
        public let semantics: [String]?
        /// Optional consent-choice purpose scope for category-only, non-IAB policies.
        public let choicePurposes: [Purpose]?

        public init(
            policy: ResolvedPolicy,
            state: SessionState,
            delivered: Deliveries,
            at: String,
            view: ViewContext,
            semantics: [String]? = nil,
            choicePurposes: [Purpose]? = nil
        ) {
            self.policy = policy
            self.state = state
            self.delivered = delivered
            self.at = at
            self.view = view
            self.semantics = semantics
            self.choicePurposes = choicePurposes
        }
    }

    /// Language metadata on an ``Envelope``.
    public struct EnvelopeLanguages: Equatable, Hashable, Sendable {
        public let `default`: String?
        public let offer: [String]

        public init(default: String?, offer: [String]) {
            self.`default` = `default`
            self.offer = offer
        }
    }

    /// Complete UI specification emitted by ``envelope(_:)`` for the current
    /// policy, session state, deliveries, instant, and view.
    public struct Envelope: Codable, Equatable, Hashable, Sendable {
        public let engine: String
        public let firstLayer: FirstLayer
        public let container: Container
        public let edgeStyle: EdgeStyle
        public let blocking: Bool
        public let rejectOnFirstLayer: Bool
        public let equalProminence: Bool
        public let onClose: DismissBehavior
        public let onContinue: DismissBehavior
        public let controls: [Control]
        public let languages: EnvelopeLanguages
        public let notices: [String]
        public let hash: String

        public init(
            engine: String,
            firstLayer: FirstLayer,
            container: Container,
            edgeStyle: EdgeStyle,
            blocking: Bool,
            rejectOnFirstLayer: Bool,
            equalProminence: Bool,
            onClose: DismissBehavior,
            onContinue: DismissBehavior,
            controls: [Control],
            languages: EnvelopeLanguages,
            notices: [String],
            hash: String
        ) {
            self.engine = engine
            self.firstLayer = firstLayer
            self.container = container
            self.edgeStyle = edgeStyle
            self.blocking = blocking
            self.rejectOnFirstLayer = rejectOnFirstLayer
            self.equalProminence = equalProminence
            self.onClose = onClose
            self.onContinue = onContinue
            self.controls = controls
            self.languages = languages
            self.notices = notices
            self.hash = hash
        }
    }

    /// Computes the UI envelope (first layer, controls, notices, and digest)
    /// owed to a visitor under `input`.
    public static func envelope(_ input: EnvelopeInput) throws -> Envelope {
        try PolicyEnvelopeEngine.envelope(input)
    }
}

// MARK: - Envelope Implementation

enum PolicyEnvelopeEngine {
    private static func uniqueSortedStrings(_ values: some Sequence<String>) -> [String] {
        var seen = Set<String>()
        var out: [String] = []
        for value in values where seen.insert(value).inserted {
            out.append(value)
        }
        out.sort(by: PolicyDigest.compareUTF16)
        return out
    }

    private static func uniqueSortedPurposes(_ values: some Sequence<Policy.Purpose>) -> [Policy.Purpose] {
        var seen = Set<Policy.Purpose>()
        var out: [Policy.Purpose] = []
        for value in values where seen.insert(value).inserted {
            out.append(value)
        }
        out.sort { PolicyDigest.compareUTF16($0.rawValue, $1.rawValue) }
        return out
    }

    private static func uniqueSortedActors(_ values: some Sequence<Policy.Actor>) -> [Policy.Actor] {
        var seen = Set<Policy.Actor>()
        var out: [Policy.Actor] = []
        for value in values where seen.insert(value).inserted {
            out.append(value)
        }
        out.sort { PolicyDigest.compareUTF16($0.rawValue, $1.rawValue) }
        return out
    }

    private static func siteOperations(_ input: Policy.GateInput) -> [Policy.ResolvedOperation] {
        input.policy.operations.filter { !$0.synthetic }
    }

    private static func constraintsOf(_ input: Policy.GateInput, _ key: String) -> [Policy.Constraint] {
        input.policy.index.constraintsByOperation[key] ?? []
    }

    private static func met(
        _ input: Policy.GateInput,
        _ op: Policy.ResolvedOperation,
        _ constraint: Policy.Constraint,
        atExact: inout PolicyCalendar.ExactInstant?
    ) throws -> Bool {
        try PolicyGateEngine.exactConstraintReasons(input, op: op, constraint: constraint, atExact: &atExact).reasons.isEmpty
    }

    private static func unmetConsent(
        _ input: Policy.GateInput,
        _ op: Policy.ResolvedOperation,
        atExact: inout PolicyCalendar.ExactInstant?
    ) throws -> [Policy.Constraint] {
        var out: [Policy.Constraint] = []
        for c in constraintsOf(input, op.key) where c.requirement == .consent {
            if !(try met(input, op, c, atExact: &atExact)) {
                out.append(c)
            }
        }
        return out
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

    private static func rememberedRefusal(
        _ input: Policy.GateInput,
        _ op: Policy.ResolvedOperation,
        atExact: inout PolicyCalendar.ExactInstant?
    ) throws -> Bool {
        var targets = Set<String>([op.key])
        for q in op.purposes {
            targets.insert(q.syntheticOperationKey)
        }
        let separate = constraintsOf(input, op.key).filter { $0.requirement == .consent && $0.separate }
        for r in input.state.refusals {
            let answers: Bool
            if r.activity == nil {
                answers = targets.contains(r.target)
            } else {
                answers = r.target == op.key && separate.contains {
                    $0.purpose == r.purpose && $0.activity == r.activity
                }
            }
            if answers {
                let now = try resolveAt(input.at, cache: &atExact)
                if !(try PolicyStateEngine.canResolicit(refusedAt: r.at, policy: input.policy, at: now)) {
                    return true
                }
            }
        }
        return false
    }

    private static func othersSatisfiable(
        _ input: Policy.GateInput,
        _ op: Policy.ResolvedOperation,
        atExact: inout PolicyCalendar.ExactInstant?
    ) throws -> Bool {
        if !PolicyGateEngine.blockedByRestrictions(input, key: op.key).isEmpty {
            return false
        }
        for c in constraintsOf(input, op.key) {
            if c.requirement == .prohibited {
                return false
            }
            if c.requirement == .canObject {
                let reasons = try PolicyGateEngine.exactConstraintReasons(
                    input, op: op, constraint: c, atExact: &atExact
                ).reasons
                if reasons.contains(where: { if case .objected = $0 { return true }; return false }) {
                    return false
                }
            }
        }
        return true
    }

    private static func grantable(
        _ input: Policy.GateInput,
        _ op: Policy.ResolvedOperation,
        atExact: inout PolicyCalendar.ExactInstant?
    ) throws -> Bool {
        guard !(try unmetConsent(input, op, atExact: &atExact)).isEmpty else { return false }
        guard try othersSatisfiable(input, op, atExact: &atExact) else { return false }
        return !(try rememberedRefusal(input, op, atExact: &atExact))
    }

    private static func noticeOutstanding(
        _ input: Policy.GateInput,
        _ op: Policy.ResolvedOperation,
        atExact: inout PolicyCalendar.ExactInstant?
    ) throws -> Bool {
        for c in constraintsOf(input, op.key) where c.requirement == .notice || c.requirement == .canObject {
            let reasons = try PolicyGateEngine.exactConstraintReasons(
                input, op: op, constraint: c, atExact: &atExact
            ).reasons
            for reason in reasons {
                if case let .noticeUndelivered(notice) = reason, notice != Policy.settingsLinkNotice {
                    return true
                }
            }
        }
        return false
    }

    private static func layerRank(_ layer: Policy.FirstLayer) -> Int {
        switch layer {
        case .none: return 0
        case .notice: return 1
        case .choice: return 2
        }
    }

    static func firstLayer(_ input: Policy.GateInput) throws -> Policy.FirstLayer {
        var atExact: PolicyCalendar.ExactInstant?
        return try firstLayer(input, atExact: &atExact)
    }

    private static func effectiveChoicePurposes(_ input: Policy.GateInput) -> Set<Policy.Purpose>? {
        guard let choicePurposes = input.choicePurposes else { return nil }
        guard input.policy.operations.allSatisfy({ $0.key.hasPrefix("purpose:") }),
              !(input.policy.adapters?.contains(where: { $0.kind == .iabTCF }) ?? false)
        else {
            return nil
        }
        var allowed = Set<Policy.Purpose>([.necessary])
        for purpose in choicePurposes {
            allowed.insert(purpose)
        }
        return allowed
    }

    private static func inChoiceScope(
        _ op: Policy.ResolvedOperation,
        _ choiceSet: Set<Policy.Purpose>?
    ) -> Bool {
        guard let choiceSet else { return true }
        return op.purposes.contains { choiceSet.contains($0) }
    }

    private static func hasRememberedChoiceRefusal(
        _ input: Policy.GateInput,
        _ choiceSet: Set<Policy.Purpose>,
        atExact: inout PolicyCalendar.ExactInstant?
    ) throws -> Bool {
        for r in input.state.refusals {
            if r.migrated == true || r.activity != nil || !r.target.hasPrefix("purpose:") {
                continue
            }
            guard let purpose = Policy.Purpose(rawValue: String(r.target.dropFirst("purpose:".count))),
                  purpose != .necessary,
                  choiceSet.contains(purpose)
            else {
                continue
            }
            let now = try resolveAt(input.at, cache: &atExact)
            if !(try PolicyStateEngine.canResolicit(refusedAt: r.at, policy: input.policy, at: now)) {
                return true
            }
        }
        return false
    }

    private static func firstLayer(
        _ input: Policy.GateInput,
        atExact: inout PolicyCalendar.ExactInstant?
    ) throws -> Policy.FirstLayer {
        let site = siteOperations(input)
        let choiceSet = effectiveChoicePurposes(input)
        let choiceOps = choiceSet == nil ? site : site.filter { inChoiceScope($0, choiceSet) }
        let choiceSuppressed: Bool
        if let choiceSet {
            choiceSuppressed = try hasRememberedChoiceRefusal(input, choiceSet, atExact: &atExact)
        } else {
            choiceSuppressed = false
        }
        var needsChoice = false
        if !choiceSuppressed {
            for op in choiceOps {
                if try grantable(input, op, atExact: &atExact) {
                    needsChoice = true
                    break
                }
            }
        }
        var needsNotice = false
        for op in site {
            if try noticeOutstanding(input, op, atExact: &atExact) {
                needsNotice = true
                break
            }
        }
        if !needsNotice {
            needsNotice = input.policy.operations.contains {
                !PolicyGateEngine.collectionNoticeDelivered(input, key: $0.key)
            }
        }
        var layer: Policy.FirstLayer = needsChoice ? .choice : (needsNotice ? .notice : .none)
        let floor: Policy.FirstLayer
        switch input.policy.settings.firstLayerFloor ?? .none {
        case .none: floor = .none
        case .notice: floor = .notice
        case .choice: floor = .choice
        }
        let effectiveFloor: Policy.FirstLayer =
            (choiceSet != nil && floor == .choice && !needsChoice)
                ? (needsNotice ? .notice : .none)
                : floor
        if layerRank(effectiveFloor) > layerRank(layer) {
            var outstanding = false
            for op in site {
                if !(try rememberedRefusal(input, op, atExact: &atExact)),
                   try othersSatisfiable(input, op, atExact: &atExact)
                {
                    let grantableInScope = try !choiceSuppressed
                        && inChoiceScope(op, choiceSet)
                        && grantable(input, op, atExact: &atExact)
                    if try grantableInScope
                        || noticeOutstanding(input, op, atExact: &atExact)
                        || !PolicyGateEngine.collectionNoticeDelivered(input, key: op.key)
                    {
                        outstanding = true
                        break
                    }
                }
            }
            if outstanding {
                layer = effectiveFloor
            }
        }
        return layer
    }

    private static func lockReason(
        _ input: Policy.GateInput,
        _ op: Policy.ResolvedOperation
    ) -> Policy.LockReason? {
        let blocked = PolicyGateEngine.blockedByRestrictions(input, key: op.key)
        if blocked.contains(where: { if case .rightExercised = $0 { return true }; return false }) {
            return .rightExercised
        }
        if !blocked.isEmpty {
            return .signalActive
        }
        if constraintsOf(input, op.key).contains(where: { $0.requirement == .prohibited }) {
            return .prohibited
        }
        return nil
    }

    private static func grantCurrent(
        _ input: Policy.GateInput,
        grant: Policy.Grant,
        purposes: [Policy.Purpose],
        atExact: inout PolicyCalendar.ExactInstant?
    ) throws -> Bool {
        let grantExact = try PolicyCalendar.parseInstant(grant.at)
        if let deadline = try PolicyCalendar.pickExact(grantExact, input.policy.settings.consentMax ?? [], earliest: true) {
            let now = try resolveAt(input.at, cache: &atExact)
            if now >= deadline {
                return false
            }
        }
        for q in purposes {
            if let before = input.policy.settings.invalidateGrantsBefore?[q] {
                let beforeExact = try PolicyCalendar.parseInstant(before)
                if grantExact <= beforeExact {
                    return false
                }
            }
        }
        return true
    }

    private static func switchValue(
        _ input: Policy.GateInput,
        target: String,
        purpose: Policy.Purpose? = nil,
        activity: Policy.Activity? = nil,
        by: Policy.Actor? = nil,
        atExact: inout PolicyCalendar.ExactInstant?
    ) throws -> Policy.ControlValue {
        let scope = input.scope
        let separate = activity != nil

        var latestGrant: Policy.Grant?
        var latestRefusal: Policy.Refusal?

        for g in input.state.grants {
            guard g.scope == scope,
                  g.target == target,
                  g.activity == activity,
                  (!separate || g.purpose == purpose)
            else {
                continue
            }
            if let by {
                let matches = by == .guardian ? (g.by == .guardian) : (g.by == .subject)
                if !matches { continue }
            }
            if latestGrant == nil || g.seq > latestGrant!.seq {
                latestGrant = g
            }
        }

        for r in input.state.refusals {
            let sameTarget = r.scope == scope
                && r.target == target
                && r.activity == activity
                && (!separate || r.purpose == purpose)
            let parentRefusal = separate
                && r.scope == scope
                && r.activity == nil
                && (r.target == target || (purpose != nil && r.target == purpose!.syntheticOperationKey))
            guard sameTarget || parentRefusal else { continue }
            if latestRefusal == nil || r.seq > latestRefusal!.seq {
                latestRefusal = r
            }
        }

        switch (latestGrant, latestRefusal) {
        case (nil, nil):
            return .unanswered
        case let (nil, .some(refusal)):
            let now = try resolveAt(input.at, cache: &atExact)
            return try PolicyStateEngine.canResolicit(refusedAt: refusal.at, policy: input.policy, at: now)
                ? .unanswered
                : .bool(false)
        case let (.some(grant), .some(refusal)) where refusal.seq > grant.seq:
            let now = try resolveAt(input.at, cache: &atExact)
            return try PolicyStateEngine.canResolicit(refusedAt: refusal.at, policy: input.policy, at: now)
                ? .unanswered
                : .bool(false)
        case let (.some(grant), _):
            let purposes: [Policy.Purpose]
            if let purpose {
                purposes = [purpose]
            } else if target.hasPrefix("purpose:"),
                      let parsed = Policy.Purpose(rawValue: String(target.dropFirst("purpose:".count)))
            {
                purposes = [parsed]
            } else {
                purposes = input.policy.index.operationsByKey[target]?.purposes ?? []
            }
            return try grantCurrent(input, grant: grant, purposes: purposes, atExact: &atExact) ? .bool(true) : .unanswered
        }
    }

    private static func acceptAllMeets(_ c: Policy.Constraint) -> Bool {
        !c.separate && c.grantBy != .guardian
    }

    private static func isPurposePreselected(_ policy: Policy.ResolvedPolicy, _ q: Policy.Purpose) -> Bool {
        guard policy.settings.preselected == .allowed,
              let optional = Policy.OptionalPurpose(rawValue: q.rawValue)
        else {
            return false
        }
        return policy.preselected.contains(optional)
    }

    private static func isOperationPreselected(
        _ input: Policy.GateInput,
        op: Policy.ResolvedOperation,
        value: Policy.ControlValue,
        denied: Set<String>,
        reason: Policy.LockReason?,
        atExact: inout PolicyCalendar.ExactInstant?
    ) throws -> Bool {
        guard value == .unanswered, reason == nil, !denied.contains(op.key), !op.purposes.isEmpty else {
            return false
        }
        for p in op.purposes {
            if !isPurposePreselected(input.policy, p) {
                return false
            }
            if try switchValue(input, target: p.syntheticOperationKey, atExact: &atExact) != .unanswered {
                return false
            }
        }
        return true
    }

    private static func deniedOperations(_ input: Policy.GateInput) -> Set<String> {
        var out = Set<String>()
        for op in siteOperations(input) {
            if PolicyGateEngine.migratedDenial(input.state, op, constraintsOf(input, op.key)) {
                out.insert(op.key)
            }
        }
        return out
    }

    static func envelope(_ viewInput: Policy.EnvelopeInput) throws -> Policy.Envelope {
        let input = Policy.GateInput(
            policy: viewInput.policy,
            state: viewInput.state,
            delivered: viewInput.delivered,
            at: viewInput.at,
            scope: viewInput.view.scope,
            semantics: viewInput.semantics,
            choicePurposes: viewInput.choicePurposes
        )
        let policy = input.policy
        let settings = policy.settings
        let view = viewInput.view
        let viewRevision = view.viewRevision ?? input.state.revisions[view.scope]

        var atExact: PolicyCalendar.ExactInstant?
        let layer = try firstLayer(input, atExact: &atExact)

        var controls: [Policy.Control] = []

        func push(
            id: String,
            layer: Policy.ControlLayer,
            group: String,
            required: Bool,
            locked: Bool,
            payload: Policy.Control.Payload
        ) {
            controls.append(Policy.Control(
                id: id,
                layer: layer,
                group: group,
                required: required,
                locked: locked,
                scope: view.scope,
                viewRevision: viewRevision,
                payload: payload
            ))
        }

        // 1. Choice controls (accept-all, reject-all)
        let choiceSet = effectiveChoicePurposes(input)
        if layer == .choice {
            var acceptOps = Set<String>()
            var acceptPurposes = Set<Policy.Purpose>()
            var refuseOps = Set<String>()
            var refusePurposes = Set<Policy.Purpose>()
            var operationPurposes = Set<Policy.Purpose>()
            let siteOps = choiceSet == nil
                ? siteOperations(input)
                : siteOperations(input).filter { inChoiceScope($0, choiceSet) }

            for op in siteOps {
                func perPurpose(_ c: Policy.Constraint) -> Bool {
                    op.key.hasPrefix("purpose:")
                        || PolicyGateEngine.grantGranularity(policy, purpose: c.purpose) == .purpose
                }
                for c in constraintsOf(input, op.key) where c.requirement == .consent {
                    refusePurposes.insert(c.purpose)
                    if !perPurpose(c) {
                        refuseOps.insert(op.key)
                    }
                }
                let unmet = try unmetConsent(input, op, atExact: &atExact)
                if try unmet.isEmpty
                    || !othersSatisfiable(input, op, atExact: &atExact)
                    || rememberedRefusal(input, op, atExact: &atExact)
                {
                    continue
                }
                let ordinary = unmet.filter { !$0.separate }
                if ordinary.isEmpty || ordinary.contains(where: { !acceptAllMeets($0) }) {
                    continue
                }
                for c in ordinary {
                    if perPurpose(c) {
                        acceptPurposes.insert(c.purpose)
                    } else {
                        acceptOps.insert(op.key)
                        operationPurposes.insert(c.purpose)
                    }
                }
            }
            for q in operationPurposes {
                let purposeSiteOps = siteOps.filter { op in
                    !op.key.hasPrefix("purpose:")
                        && constraintsOf(input, op.key).contains {
                            $0.purpose == q && $0.requirement == .consent
                        }
                        && PolicyGateEngine.siteOperationBlockReason(input, key: op.key) == nil
                }
                var allCovered = !purposeSiteOps.isEmpty
                for op in purposeSiteOps {
                    let opConstraints = constraintsOf(input, op.key)
                    let consentForQ = opConstraints.filter {
                        $0.purpose == q && $0.requirement == .consent
                    }
                    if acceptOps.contains(op.key) {
                        for c in consentForQ where c.separate {
                            if !(try met(input, op, c, atExact: &atExact)) {
                                allCovered = false
                                break
                            }
                        }
                        if !allCovered { break }
                        continue
                    }
                    if try !othersSatisfiable(input, op, atExact: &atExact)
                        || PolicyGateEngine.migratedDenial(input.state, op, opConstraints)
                    {
                        allCovered = false
                        break
                    }
                    for c in consentForQ {
                        if !(try met(input, op, c, atExact: &atExact)) {
                            allCovered = false
                            break
                        }
                    }
                    if !allCovered { break }
                }
                if allCovered {
                    acceptPurposes.insert(q)
                }
            }
            if !(choiceSet != nil
                && acceptOps.isEmpty
                && acceptPurposes.isEmpty
                && refuseOps.isEmpty
                && refusePurposes.isEmpty)
            {
                let weight: Policy.ControlWeight? = settings.equalProminence == true ? .equal : nil
                push(
                    id: "accept-all",
                    layer: .first,
                    group: "primary",
                    required: true,
                    locked: false,
                    payload: .acceptAll(
                        weight: weight,
                        grants: Policy.ControlTargets(
                            operations: uniqueSortedStrings(acceptOps),
                            purposes: uniqueSortedPurposes(acceptPurposes)
                        )
                    )
                )
                push(
                    id: "reject-all",
                    layer: settings.rejectOnFirstLayer == true ? .first : .settings,
                    group: "primary",
                    required: settings.rejectOnFirstLayer == true,
                    locked: false,
                    payload: .rejectAll(
                        weight: weight,
                        refuses: Policy.ControlTargets(
                            operations: uniqueSortedStrings(refuseOps),
                            purposes: uniqueSortedPurposes(refusePurposes)
                        )
                    )
                )
            }
        }

        // 2. Switch controls (purpose-switch, operation-switch, then deferred separate-switch & consent-step)
        let denied = deniedOperations(input)
        func consentPurposes(_ op: Policy.ResolvedOperation) -> [Policy.Purpose] {
            let cs = constraintsOf(input, op.key)
            return op.purposes.filter { p in
                cs.contains { $0.requirement == .consent && $0.purpose == p }
            }
        }

        var deferredControls: [Policy.Control] = []
        for q in Policy.Purpose.allCases {
            if let choiceSet, !choiceSet.contains(q) { continue }
            let ops = policy.operations.filter { op in
                (!op.synthetic || op.key == q.syntheticOperationKey)
                    && (constraintsOf(input, op.key).contains { $0.requirement == .consent && $0.purpose == q }
                        || (denied.contains(op.key) && op.purposes.contains(q)))
            }
            if ops.isEmpty { continue }
            let siteOps = ops.filter { !$0.synthetic }
            let hasSeparateOnSynthetic = ops.contains { op in
                op.synthetic && constraintsOf(input, op.key).contains { $0.separate }
            }
            if siteOps.isEmpty && !hasSeparateOnSynthetic { continue }

            let rawPurposeValue = try switchValue(input, target: q.syntheticOperationKey, atExact: &atExact)
            var opControls: [Policy.Control] = []

            for op in ops {
                let consent = constraintsOf(input, op.key).filter { $0.requirement == .consent && $0.purpose == q }
                let reason = lockReason(input, op)
                let ownSwitch = !op.synthetic
                    && !op.key.hasPrefix("purpose:")
                    && ((PolicyGateEngine.grantGranularity(policy, purpose: q) == .operation && !consent.isEmpty)
                        || denied.contains(op.key))
                let entryID = "op:\(op.key)@\(q.rawValue)"

                if ownSwitch {
                    let opValue = try switchValue(input, target: op.key, atExact: &atExact)
                    let preselectedFlag = try isOperationPreselected(
                        input, op: op, value: opValue, denied: denied, reason: reason, atExact: &atExact
                    )
                    let opConsentPurposes = consentPurposes(op)
                    opControls.append(Policy.Control(
                        id: entryID,
                        layer: .settings,
                        group: "vendor:\(op.vendor ?? "")",
                        required: true,
                        locked: false,
                        scope: view.scope,
                        viewRevision: viewRevision,
                        payload: .operationSwitch(
                            parent: q.syntheticOperationKey,
                            operation: op.key,
                            vendor: op.vendor,
                            purposes: opConsentPurposes.isEmpty ? op.purposes : opConsentPurposes,
                            requirement: consent.isEmpty ? nil : .consent,
                            value: opValue,
                            preselected: preselectedFlag ? true : nil,
                            disabled: reason != nil,
                            lockReason: reason
                        )
                    ))
                }

                let parent = ownSwitch ? entryID : q.syntheticOperationKey
                // Insertion-ordered map matching JS `new Map<string, Constraint>()`.
                var stepOrder: [String] = []
                var stepMap: [String: Policy.Constraint] = [:]
                for c in consent where c.separate {
                    let base = "sep:\(op.key)#\(q.rawValue)#\(c.activity.rawValue)"
                    let stepID = c.grantBy == .person ? base : "\(base)@\(c.grantBy.rawValue)"
                    if stepMap[stepID] == nil {
                        stepOrder.append(stepID)
                    }
                    stepMap[stepID] = c
                }
                for stepID in stepOrder {
                    let c = stepMap[stepID]!
                    let sepValue = try switchValue(
                        input,
                        target: op.key,
                        purpose: q,
                        activity: c.activity,
                        by: c.grantBy == .person ? nil : c.grantBy,
                        atExact: &atExact
                    )
                    deferredControls.append(Policy.Control(
                        id: stepID,
                        layer: .settings,
                        group: parent,
                        required: true,
                        locked: false,
                        scope: view.scope,
                        viewRevision: viewRevision,
                        payload: .separateSwitch(
                            parent: parent,
                            operation: op.key,
                            purposes: [q],
                            requirement: .consent,
                            activity: c.activity,
                            actor: c.grantBy,
                            value: sepValue,
                            disabled: reason != nil,
                            lockReason: reason
                        )
                    ))
                }

                if !op.synthetic {
                    let actors = uniqueSortedActors(
                        consent.filter { !$0.separate && $0.grantBy != .person }.map(\.grantBy)
                    )
                    for actor in actors {
                        let stepValue = try switchValue(
                            input,
                            target: ownSwitch ? op.key : q.syntheticOperationKey,
                            by: actor,
                            atExact: &atExact
                        )
                        deferredControls.append(Policy.Control(
                            id: "step:\(actor.rawValue):\(op.key)@\(q.rawValue)",
                            layer: .settings,
                            group: parent,
                            required: true,
                            locked: false,
                            scope: view.scope,
                            viewRevision: viewRevision,
                            payload: .consentStep(
                                parent: parent,
                                operation: op.key,
                                purposes: [q],
                                requirement: .consent,
                                actor: actor,
                                value: stepValue,
                                disabled: reason != nil,
                                lockReason: reason
                            )
                        ))
                    }
                }
            }

            var purposeValue = rawPurposeValue
            if PolicyGateEngine.grantGranularity(policy, purpose: q) == .operation && !opControls.isEmpty {
                var enabledValues: [Policy.ControlValue] = []
                for control in opControls {
                    if case let .operationSwitch(_, _, _, _, _, opVal, _, disabled, _) = control.payload, !disabled {
                        enabledValues.append(opVal)
                    }
                }
                if !enabledValues.isEmpty {
                    if enabledValues.allSatisfy({ $0 == .bool(true) }) {
                        purposeValue = .bool(true)
                    } else if enabledValues.allSatisfy({ $0 == .bool(false) }) {
                        purposeValue = .bool(false)
                    } else if enabledValues.allSatisfy({ $0 == .unanswered }) {
                        purposeValue = rawPurposeValue == .bool(false) ? .bool(false) : .unanswered
                    } else {
                        purposeValue = .unanswered
                    }
                }
            }

            let purposePreselected: Bool
            if !opControls.isEmpty {
                purposePreselected = purposeValue == .unanswered && opControls.allSatisfy { control in
                    if case let .operationSwitch(_, _, _, _, _, _, preselected, _, _) = control.payload {
                        return preselected == true
                    }
                    return false
                }
            } else {
                purposePreselected = purposeValue == .unanswered && isPurposePreselected(policy, q)
            }
            push(
                id: q.syntheticOperationKey,
                layer: .settings,
                group: q.syntheticOperationKey,
                required: true,
                locked: false,
                payload: .purposeSwitch(
                    purposes: [q],
                    value: purposeValue,
                    preselected: purposePreselected ? true : nil
                )
            )
            controls.append(contentsOf: opControls)
        }
        controls.append(contentsOf: deferredControls)

        // 3. Objection controls
        let objectionLayer: Policy.ControlLayer = settings.objectionPlacement == .firstLayer ? .first : .settings
        for op in siteOperations(input) {
            guard constraintsOf(input, op.key).contains(where: { $0.requirement == .canObject }) else {
                continue
            }
            let objected = input.state.objections.contains { o in
                o.operation == op.key || op.purposes.contains { o.operation == $0.syntheticOperationKey }
            }
            push(
                id: "object:\(op.key)",
                layer: objectionLayer,
                group: "objections",
                required: true,
                locked: false,
                payload: .objectionSwitch(
                    operation: op.key,
                    vendor: op.vendor,
                    value: .bool(!objected)
                )
            )
        }

        // 4. Right controls (built before settings-link check, appended right after settings-link)
        func isRightExercised(_ rightID: String) -> Bool {
            if input.state.rights.contains(where: { $0.right == rightID }) {
                return true
            }
            return input.state.signals.contains { s in
                s.right == rightID
                    && s.optedBackInAt == nil
                    && policy.index.signalBindings.contains(
                        Policy.ResolvedPolicy.SignalBindingKey(activity: s.activity, right: s.right)
                    )
            }
        }

        var rightGroups: [String: [Policy.ResolvedRight]] = [:]
        for right in policy.rights {
            let groupKey = right.alternativeGroup ?? right.id
            rightGroups[groupKey, default: []].append(right)
        }
        let sortedGroupKeys = rightGroups.keys.sorted(by: PolicyDigest.compareUTF16)
        var rightControls: [Policy.Control] = []
        for groupKey in sortedGroupKeys {
            guard let groupRights = rightGroups[groupKey], let first = groupRights.first else { continue }
            let placements = Set(groupRights.flatMap(\.placement))
            rightControls.append(Policy.Control(
                id: first.alternativeGroup != nil ? "right-group:\(groupKey)" : "right:\(groupKey)",
                layer: placements.contains(.firstLayer) ? .first : .settings,
                group: "rights",
                required: true,
                locked: true,
                scope: view.scope,
                viewRevision: viewRevision,
                payload: .rightLink(
                    rights: groupRights.map(\.id),
                    exercised: groupRights.filter { isRightExercised($0.id) }.map(\.id),
                    titles: first.titles,
                    icon: first.icon,
                    alternativeGroup: first.alternativeGroup
                )
            ))
        }

        // 5. Primary settings-link
        let hasSettingsTargets = controls.contains { $0.kind != .acceptAll && $0.kind != .rejectAll }
            || rightControls.contains { $0.layer == .settings }
        if hasSettingsTargets {
            push(
                id: "settings-link",
                layer: .first,
                group: "primary",
                required: true,
                locked: false,
                payload: .settingsLink(notice: nil)
            )
        }

        // 6. Append rights
        controls.append(contentsOf: rightControls)

        // 7. Notice at collection link
        if settings.noticeAtCollection == true {
            push(
                id: Policy.noticeAtCollectionID,
                layer: .first,
                group: "links",
                required: true,
                locked: true,
                payload: .noticeAtCollectionLink
            )
        }

        // 8. Shown notices & links:settings
        let shown = policy.notices.filter { n in
            n.scope == view.scope
                && (PolicyGateEngine.noticeKind(n) != .settingsLink
                    || PolicyGateEngine.settingsLinkShown(policy, n))
        }
        if let link = shown.first(where: { PolicyGateEngine.noticeKind($0) == .settingsLink }) {
            push(
                id: "links:settings",
                layer: .first,
                group: "links",
                required: true,
                locked: false,
                payload: .settingsLink(notice: Policy.ControlNotice(id: link.id, version: link.version))
            )
        }

        // 9. Acknowledge control for notice first layer
        let acknowledged = shown.first(where: { PolicyGateEngine.noticeKind($0) == .firstLayer })
            ?? shown.first(where: { PolicyGateEngine.noticeKind($0) == .noticeAtCollection })
        if layer == .notice, let acknowledged {
            push(
                id: "acknowledge",
                layer: .first,
                group: "primary",
                required: true,
                locked: false,
                payload: .acknowledge(notice: Policy.ControlNotice(id: acknowledged.id, version: acknowledged.version))
            )
        }

        // 10. Signal status
        let signalPresent = view.signalsPresent == true
            || input.state.signals.contains { $0.optedBackInAt == nil }
        if settings.signalStatus == true && signalPresent {
            push(
                id: "signal-status",
                layer: .first,
                group: "links",
                required: true,
                locked: true,
                payload: .signalStatus
            )
        }

        // 11. Close control
        if layer != .none && policy.close {
            push(
                id: "close",
                layer: .first,
                group: "primary",
                required: false,
                locked: false,
                payload: .close
            )
        }

        let noticeVersions = uniqueSortedStrings(
            shown
                .filter { $0.placement == .persistentLink || layer != .none }
                .map(\.version)
        )

        let unhashed = Policy.Envelope(
            engine: Policy.engineVersion,
            firstLayer: layer,
            container: policy.container,
            edgeStyle: policy.edgeStyle,
            blocking: policy.block && settings.pageBlocking == .allowed,
            rejectOnFirstLayer: settings.rejectOnFirstLayer == true,
            equalProminence: settings.equalProminence == true,
            onClose: settings.onClose ?? .nothing,
            onContinue: settings.onContinue ?? .nothing,
            controls: controls,
            languages: Policy.EnvelopeLanguages(
                default: settings.languageDefault,
                offer: settings.languagesOffer ?? []
            ),
            notices: noticeVersions,
            hash: ""
        )
        let hash = try Policy.digest(type: "envelope", value: unhashed, exclude: ["hash"])
        return Policy.Envelope(
            engine: unhashed.engine,
            firstLayer: unhashed.firstLayer,
            container: unhashed.container,
            edgeStyle: unhashed.edgeStyle,
            blocking: unhashed.blocking,
            rejectOnFirstLayer: unhashed.rejectOnFirstLayer,
            equalProminence: unhashed.equalProminence,
            onClose: unhashed.onClose,
            onContinue: unhashed.onContinue,
            controls: unhashed.controls,
            languages: unhashed.languages,
            notices: unhashed.notices,
            hash: hash
        )
    }
}

// MARK: - Codable Conformances

extension Policy.ControlValue: Codable {
    public init(from decoder: any Decoder) throws {
        let single = try decoder.singleValueContainer()
        if let flag = try? single.decode(Bool.self) {
            self = .bool(flag)
            return
        }
        let text = try single.decode(String.self)
        guard text == "unanswered" else {
            throw DecodingError.dataCorruptedError(
                in: single,
                debugDescription: "Unknown control value '\(text)'"
            )
        }
        self = .unanswered
    }

    public func encode(to encoder: any Encoder) throws {
        var single = encoder.singleValueContainer()
        switch self {
        case let .bool(flag):
            try single.encode(flag)
        case .unanswered:
            try single.encode("unanswered")
        }
    }
}

extension Policy.EnvelopeLanguages: Codable {
    private enum CodingKeys: String, CodingKey {
        case `default`
        case offer
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.`default` = try c.decode(String?.self, forKey: .default)
        self.offer = try c.decode([String].self, forKey: .offer)
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(self.`default`, forKey: .default)
        try c.encode(offer, forKey: .offer)
    }
}

extension Policy.Control: Codable {
    private enum CodingKeys: String, CodingKey {
        case id, kind, layer, group, weight, required, locked, scope, viewRevision
        case value, preselected, disabled, lockReason, parent, purposes
        case operation, vendor, requirement, activity, actor
        case grants, refuses, rights, exercised, titles, icon, alternativeGroup, notice
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        layer = try c.decode(Policy.ControlLayer.self, forKey: .layer)
        group = try c.decode(String.self, forKey: .group)
        required = try c.decode(Bool.self, forKey: .required)
        locked = try c.decode(Bool.self, forKey: .locked)
        scope = try c.decode(Policy.Scope.self, forKey: .scope)
        viewRevision = try c.decode(String.self, forKey: .viewRevision)

        let rawKind = try c.decode(String.self, forKey: .kind)
        guard let kind = Policy.ControlKind(rawValue: rawKind) else {
            throw DecodingError.dataCorruptedError(
                forKey: .kind,
                in: c,
                debugDescription: "Unknown control kind '\(rawKind)'"
            )
        }
        switch kind {
        case .acceptAll:
            payload = .acceptAll(
                weight: try c.decodeIfPresent(Policy.ControlWeight.self, forKey: .weight),
                grants: try c.decode(Policy.ControlTargets.self, forKey: .grants)
            )
        case .rejectAll:
            payload = .rejectAll(
                weight: try c.decodeIfPresent(Policy.ControlWeight.self, forKey: .weight),
                refuses: try c.decode(Policy.ControlTargets.self, forKey: .refuses)
            )
        case .settingsLink:
            payload = .settingsLink(
                notice: try c.decodeIfPresent(Policy.ControlNotice.self, forKey: .notice)
            )
        case .purposeSwitch:
            payload = .purposeSwitch(
                purposes: try c.decode([Policy.Purpose].self, forKey: .purposes),
                value: try c.decode(Policy.ControlValue.self, forKey: .value),
                preselected: try c.decodeIfPresent(Bool.self, forKey: .preselected)
            )
        case .operationSwitch:
            payload = .operationSwitch(
                parent: try c.decode(String.self, forKey: .parent),
                operation: try c.decode(String.self, forKey: .operation),
                vendor: try c.decode(String?.self, forKey: .vendor),
                purposes: try c.decode([Policy.Purpose].self, forKey: .purposes),
                requirement: try c.decodeIfPresent(Policy.Requirement.self, forKey: .requirement),
                value: try c.decode(Policy.ControlValue.self, forKey: .value),
                preselected: try c.decodeIfPresent(Bool.self, forKey: .preselected),
                disabled: try c.decode(Bool.self, forKey: .disabled),
                lockReason: try c.decodeIfPresent(Policy.LockReason.self, forKey: .lockReason)
            )
        case .separateSwitch:
            payload = .separateSwitch(
                parent: try c.decode(String.self, forKey: .parent),
                operation: try c.decode(String.self, forKey: .operation),
                purposes: try c.decode([Policy.Purpose].self, forKey: .purposes),
                requirement: try c.decode(Policy.Requirement.self, forKey: .requirement),
                activity: try c.decode(Policy.Activity.self, forKey: .activity),
                actor: try c.decode(Policy.Actor.self, forKey: .actor),
                value: try c.decode(Policy.ControlValue.self, forKey: .value),
                disabled: try c.decode(Bool.self, forKey: .disabled),
                lockReason: try c.decodeIfPresent(Policy.LockReason.self, forKey: .lockReason)
            )
        case .consentStep:
            payload = .consentStep(
                parent: try c.decode(String.self, forKey: .parent),
                operation: try c.decode(String.self, forKey: .operation),
                purposes: try c.decode([Policy.Purpose].self, forKey: .purposes),
                requirement: try c.decode(Policy.Requirement.self, forKey: .requirement),
                actor: try c.decode(Policy.Actor.self, forKey: .actor),
                value: try c.decode(Policy.ControlValue.self, forKey: .value),
                disabled: try c.decode(Bool.self, forKey: .disabled),
                lockReason: try c.decodeIfPresent(Policy.LockReason.self, forKey: .lockReason)
            )
        case .objectionSwitch:
            payload = .objectionSwitch(
                operation: try c.decode(String.self, forKey: .operation),
                vendor: try c.decode(String?.self, forKey: .vendor),
                value: try c.decode(Policy.ControlValue.self, forKey: .value)
            )
        case .rightLink:
            payload = .rightLink(
                rights: try c.decode([String].self, forKey: .rights),
                exercised: try c.decode([String].self, forKey: .exercised),
                titles: try c.decode([String: String].self, forKey: .titles),
                icon: try c.decodeIfPresent(Policy.RightIcon.self, forKey: .icon),
                alternativeGroup: try c.decodeIfPresent(String.self, forKey: .alternativeGroup)
            )
        case .noticeAtCollectionLink:
            payload = .noticeAtCollectionLink
        case .acknowledge:
            payload = .acknowledge(notice: try c.decode(Policy.ControlNotice.self, forKey: .notice))
        case .close:
            payload = .close
        case .signalStatus:
            payload = .signalStatus
        }
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(id, forKey: .id)
        try c.encode(kind, forKey: .kind)
        try c.encode(layer, forKey: .layer)
        try c.encode(group, forKey: .group)
        try c.encode(required, forKey: .required)
        try c.encode(locked, forKey: .locked)
        try c.encode(scope, forKey: .scope)
        try c.encode(viewRevision, forKey: .viewRevision)
        switch payload {
        case let .acceptAll(weight, grants):
            try c.encodeIfPresent(weight, forKey: .weight)
            try c.encode(grants, forKey: .grants)
        case let .rejectAll(weight, refuses):
            try c.encodeIfPresent(weight, forKey: .weight)
            try c.encode(refuses, forKey: .refuses)
        case let .settingsLink(notice):
            try c.encodeIfPresent(notice, forKey: .notice)
        case let .purposeSwitch(purposes, value, preselected):
            try c.encode(purposes, forKey: .purposes)
            try c.encode(value, forKey: .value)
            try c.encodeIfPresent(preselected, forKey: .preselected)
        case let .operationSwitch(parent, operation, vendor, purposes, requirement, value, preselected, disabled, lockReason):
            try c.encode(parent, forKey: .parent)
            try c.encode(operation, forKey: .operation)
            try c.encode(vendor, forKey: .vendor)
            try c.encode(purposes, forKey: .purposes)
            try c.encodeIfPresent(requirement, forKey: .requirement)
            try c.encode(value, forKey: .value)
            try c.encodeIfPresent(preselected, forKey: .preselected)
            try c.encode(disabled, forKey: .disabled)
            try c.encodeIfPresent(lockReason, forKey: .lockReason)
        case let .separateSwitch(parent, operation, purposes, requirement, activity, actor, value, disabled, lockReason):
            try c.encode(parent, forKey: .parent)
            try c.encode(operation, forKey: .operation)
            try c.encode(purposes, forKey: .purposes)
            try c.encode(requirement, forKey: .requirement)
            try c.encode(activity, forKey: .activity)
            try c.encode(actor, forKey: .actor)
            try c.encode(value, forKey: .value)
            try c.encode(disabled, forKey: .disabled)
            try c.encodeIfPresent(lockReason, forKey: .lockReason)
        case let .consentStep(parent, operation, purposes, requirement, actor, value, disabled, lockReason):
            try c.encode(parent, forKey: .parent)
            try c.encode(operation, forKey: .operation)
            try c.encode(purposes, forKey: .purposes)
            try c.encode(requirement, forKey: .requirement)
            try c.encode(actor, forKey: .actor)
            try c.encode(value, forKey: .value)
            try c.encode(disabled, forKey: .disabled)
            try c.encodeIfPresent(lockReason, forKey: .lockReason)
        case let .objectionSwitch(operation, vendor, value):
            try c.encode(operation, forKey: .operation)
            try c.encode(vendor, forKey: .vendor)
            try c.encode(value, forKey: .value)
        case let .rightLink(rights, exercised, titles, icon, alternativeGroup):
            try c.encode(rights, forKey: .rights)
            try c.encode(exercised, forKey: .exercised)
            try c.encode(titles, forKey: .titles)
            try c.encodeIfPresent(icon, forKey: .icon)
            try c.encodeIfPresent(alternativeGroup, forKey: .alternativeGroup)
        case .noticeAtCollectionLink, .close, .signalStatus:
            break
        case let .acknowledge(notice):
            try c.encode(notice, forKey: .notice)
        }
    }
}
