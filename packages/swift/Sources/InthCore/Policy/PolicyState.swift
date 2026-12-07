import Foundation

// MARK: - State & Command Types

extension Policy {
    /// A scoped pair of values for `"device"` and `"known-person"`.
    public struct Scoped<Value: Equatable & Sendable>: Equatable, Sendable {
        public var device: Value
        public var knownPerson: Value

        public init(device: Value, knownPerson: Value) {
            self.device = device
            self.knownPerson = knownPerson
        }

        public subscript(scope: Scope) -> Value {
            get {
                switch scope {
                case .device: return device
                case .knownPerson: return knownPerson
                }
            }
            set {
                switch scope {
                case .device: device = newValue
                case .knownPerson: knownPerson = newValue
                }
            }
        }
    }

    /// The action performed by an act.
    public enum Action: String, CaseIterable, Codable, Hashable, Sendable {
        case grant
        case refuse
        case withdraw
        case object
        case optOut = "opt-out"
        case limit
        case optBackIn = "opt-back-in"
        case acknowledge
        case dismiss
        case signal
        case respond
    }

    /// A GPC signal activity/right pair carried by a signal act or receipt binding.
    public struct SignalTargetBinding: Codable, Equatable, Hashable, Sendable {
        public let activity: Activity
        public let right: String

        public init(activity: Activity, right: String) {
            self.activity = activity
            self.right = right
        }
    }

    /// What an act targets.
    public enum CommandTarget: Equatable, Hashable, Sendable {
        case operations([String])
        case purposes([Purpose])
        case separate(operation: String, purpose: Purpose, activity: Activity)
        case right(String)
        case notice(notice: String, version: String)
        case prompt
        case signal(signal: SignalKind, bindings: [SignalTargetBinding])
    }

    /// Actor metadata carried on an act.
    public struct ActorInfo: Equatable, Hashable, Sendable {
        public enum ActorType: String, CaseIterable, Codable, Hashable, Sendable {
            case subject
            case guardian
            case agent
            case business
            case `operator` = "operator"
            case system
        }

        public enum PreparedBy: String, CaseIterable, Codable, Hashable, Sendable {
            case agent
        }

        public enum ConfirmedBy: String, CaseIterable, Codable, Hashable, Sendable {
            case subject
            case guardian
        }

        public enum AuthorizationKind: String, CaseIterable, Codable, Hashable, Sendable {
            case signedPermission = "signed-permission"
            case guardian
            case account
        }

        public struct Authorization: Codable, Equatable, Hashable, Sendable {
            public let kind: AuthorizationKind
            public let ref: String

            public init(kind: AuthorizationKind, ref: String) {
                self.kind = kind
                self.ref = ref
            }
        }

        public let type: ActorType
        public let preparedBy: PreparedBy?
        public let confirmedBy: ConfirmedBy?
        public let authorization: Authorization?

        public init(
            type: ActorType,
            preparedBy: PreparedBy? = nil,
            confirmedBy: ConfirmedBy? = nil,
            authorization: Authorization? = nil
        ) {
            self.type = type
            self.preparedBy = preparedBy
            self.confirmedBy = confirmedBy
            self.authorization = authorization
        }
    }

    /// Server-confirmed revisions and queued restrictive request IDs observed
    /// when the act's view was built.
    public struct Observed: Codable, Equatable, Hashable, Sendable {
        public let revisions: Scoped<String>
        public let pending: [String]

        public init(revisions: Scoped<String>, pending: [String]) {
            self.revisions = revisions
            self.pending = pending
        }
    }

    /// One adapter payload carried on an act (for example a TC or AC string).
    public struct ActAdapterRecord: Equatable, Hashable, Sendable {
        public let kind: AdapterKind
        public let version: String
        public let nativeInput: String?
        public let output: String

        public init(kind: AdapterKind, version: String, nativeInput: String?, output: String) {
            self.kind = kind
            self.version = version
            self.nativeInput = nativeInput
            self.output = output
        }
    }

    /// Latest adapter payload stored in session state for a scope and kind.
    public struct StoredAdapterRecord: Equatable, Hashable, Sendable {
        public let version: String
        public let nativeInput: String?
        public let output: String
        public let requestId: String
        public let seq: Int

        public init(version: String, nativeInput: String?, output: String, requestId: String, seq: Int) {
            self.version = version
            self.nativeInput = nativeInput
            self.output = output
            self.requestId = requestId
            self.seq = seq
        }
    }

    /// Per-scope map of stored adapter records keyed by adapter kind.
    public struct ScopedAdapters: Equatable, Hashable, Sendable {
        public var device: [AdapterKind: StoredAdapterRecord]
        public var knownPerson: [AdapterKind: StoredAdapterRecord]

        public init(
            device: [AdapterKind: StoredAdapterRecord] = [:],
            knownPerson: [AdapterKind: StoredAdapterRecord] = [:]
        ) {
            self.device = device
            self.knownPerson = knownPerson
        }

        public subscript(scope: Scope) -> [AdapterKind: StoredAdapterRecord] {
            get {
                switch scope {
                case .device: return device
                case .knownPerson: return knownPerson
                }
            }
            set {
                switch scope {
                case .device: device = newValue
                case .knownPerson: knownPerson = newValue
                }
            }
        }
    }

    /// Verification status of an act.
    public enum Verification: String, CaseIterable, Codable, Hashable, Sendable {
        case verified
        case mismatch
        case legacy
        case unverifiable
    }

    /// UI or system origin of an act.
    public enum ActSource: String, CaseIterable, Codable, Hashable, Sendable {
        case banner
        case dialog
        case widget
        case customUI = "custom-ui"
        case agentTool = "agent-tool"
        case api
        case migration
        case signal
    }

    /// Step number for a two-step lift.
    public enum LiftStep: Int, CaseIterable, Codable, Hashable, Sendable {
        case one = 1
        case two = 2
    }

    /// One command act applied to session state.
    public struct Act: Equatable, Hashable, Sendable {
        public let requestId: String
        public let idempotencyKey: String?
        public let action: Action
        public let target: CommandTarget
        public let scope: Scope
        public let expectedRevision: String
        public let observed: Observed
        public let actor: ActorInfo
        public let verification: Verification
        public let source: ActSource?
        public let step: LiftStep?
        public let occurredAt: String
        public let observedSignals: [SignalKind]?
        public let adapters: [ActAdapterRecord]?

        public init(
            requestId: String,
            idempotencyKey: String? = nil,
            action: Action,
            target: CommandTarget,
            scope: Scope,
            expectedRevision: String,
            observed: Observed,
            actor: ActorInfo,
            verification: Verification,
            source: ActSource? = nil,
            step: LiftStep? = nil,
            occurredAt: String,
            observedSignals: [SignalKind]? = nil,
            adapters: [ActAdapterRecord]? = nil
        ) {
            self.requestId = requestId
            self.idempotencyKey = idempotencyKey
            self.action = action
            self.target = target
            self.scope = scope
            self.expectedRevision = expectedRevision
            self.observed = observed
            self.actor = actor
            self.verification = verification
            self.source = source
            self.step = step
            self.occurredAt = occurredAt
            self.observedSignals = observedSignals
            self.adapters = adapters
        }
    }

    /// Who recorded an effective grant.
    public enum GrantBy: String, CaseIterable, Codable, Hashable, Sendable {
        case subject
        case guardian
        case agent
    }

    /// An effective consent grant stored in session state.
    public struct Grant: Equatable, Hashable, Sendable {
        public let target: String
        public let purpose: Purpose?
        public let activity: Activity?
        public let by: GrantBy
        public let scope: Scope
        public let at: String
        public let seq: Int
        public let requestId: String
        public let legacy: Bool?

        public init(
            target: String,
            purpose: Purpose? = nil,
            activity: Activity? = nil,
            by: GrantBy,
            scope: Scope,
            at: String,
            seq: Int,
            requestId: String,
            legacy: Bool? = nil
        ) {
            self.target = target
            self.purpose = purpose
            self.activity = activity
            self.by = by
            self.scope = scope
            self.at = at
            self.seq = seq
            self.requestId = requestId
            self.legacy = legacy
        }
    }

    /// An effective consent refusal or withdrawal stored in session state.
    public struct Refusal: Equatable, Hashable, Sendable {
        public let target: String
        public let purpose: Purpose?
        public let activity: Activity?
        public let scope: Scope
        public let at: String
        public let seq: Int
        public let requestId: String
        public let migrated: Bool?

        public init(
            target: String,
            purpose: Purpose? = nil,
            activity: Activity? = nil,
            scope: Scope,
            at: String,
            seq: Int,
            requestId: String,
            migrated: Bool? = nil
        ) {
            self.target = target
            self.purpose = purpose
            self.activity = activity
            self.scope = scope
            self.at = at
            self.seq = seq
            self.requestId = requestId
            self.migrated = migrated
        }
    }

    /// An exercised right restriction (`opt-out` or `limit`).
    public struct RightRestriction: Codable, Equatable, Hashable, Sendable {
        public enum Kind: String, CaseIterable, Codable, Hashable, Sendable {
            case optOut = "opt-out"
            case limit
        }

        public let kind: Kind
        public let right: String
        public let scope: Scope
        public let at: String
        public let seq: Int
        public let requestId: String

        public init(kind: Kind, right: String, scope: Scope, at: String, seq: Int, requestId: String) {
            self.kind = kind
            self.right = right
            self.scope = scope
            self.at = at
            self.seq = seq
            self.requestId = requestId
        }
    }

    /// An active objection to an operation or purpose.
    public struct Objection: Codable, Equatable, Hashable, Sendable {
        public let operation: String
        public let scope: Scope
        public let at: String
        public let seq: Int
        public let requestId: String

        public init(operation: String, scope: Scope, at: String, seq: Int, requestId: String) {
            self.operation = operation
            self.scope = scope
            self.at = at
            self.seq = seq
            self.requestId = requestId
        }
    }

    /// A recorded GPC signal binding and its lift state.
    public struct SignalRestriction: Equatable, Hashable, Sendable {
        public let signal: SignalKind
        public let activity: Activity
        public let right: String
        public let scope: Scope
        public let firstSeenAt: String
        public let seq: Int
        public let requestId: String
        public let optedBackInAt: String?
        public let optedBackInRevision: String?
        public let absentAfterOptBackIn: Bool?

        public init(
            signal: SignalKind,
            activity: Activity,
            right: String,
            scope: Scope,
            firstSeenAt: String,
            seq: Int,
            requestId: String,
            optedBackInAt: String? = nil,
            optedBackInRevision: String? = nil,
            absentAfterOptBackIn: Bool? = nil
        ) {
            self.signal = signal
            self.activity = activity
            self.right = right
            self.scope = scope
            self.firstSeenAt = firstSeenAt
            self.seq = seq
            self.requestId = requestId
            self.optedBackInAt = optedBackInAt
            self.optedBackInRevision = optedBackInRevision
            self.absentAfterOptBackIn = absentAfterOptBackIn
        }
    }

    /// Step 1 state for a right that requires a two-step lift.
    public struct PendingOptBackIn: Equatable, Hashable, Sendable {
        public let right: String
        public let scope: Scope
        public let requestId: String
        public let at: String
        public let resultingRevision: String
        public let expectedSeq: Int?
        public let observedSeq: Scoped<Int?>
        public let observedPending: [String]
        public let actor: ActorInfo.ActorType
        public let authority: String?

        public init(
            right: String,
            scope: Scope,
            requestId: String,
            at: String,
            resultingRevision: String,
            expectedSeq: Int?,
            observedSeq: Scoped<Int?>,
            observedPending: [String],
            actor: ActorInfo.ActorType,
            authority: String?
        ) {
            self.right = right
            self.scope = scope
            self.requestId = requestId
            self.at = at
            self.resultingRevision = resultingRevision
            self.expectedSeq = expectedSeq
            self.observedSeq = observedSeq
            self.observedPending = observedPending
            self.actor = actor
            self.authority = authority
        }
    }

    /// Why an act was ineffective, or fell back to device scope.
    public enum IneffectiveReason: String, CaseIterable, Codable, Hashable, Sendable {
        case duplicate
        case unverified
        case actorIneligible = "actor-ineligible"
        case needsPerson = "needs-person"
        case needsGuardian = "needs-guardian"
        case needsAuthority = "needs-authority"
        case revisionConflict = "revision-conflict"
        case alreadyActive = "already-active"
        case stepMismatch = "step-mismatch"
        case stepExpired = "step-expired"
        case nothingToOptBackIn = "nothing-to-opt-back-in"
        case needsSignedPermission = "needs-signed-permission"
    }

    /// One entry in the session state's transition log.
    public struct LogEntry: Equatable, Hashable, Sendable {
        public let requestId: String
        public let action: Action
        public let effective: Bool
        public let reason: IneffectiveReason?
        public let resultingRevision: String

        public init(
            requestId: String,
            action: Action,
            effective: Bool,
            reason: IneffectiveReason? = nil,
            resultingRevision: String
        ) {
            self.requestId = requestId
            self.action = action
            self.effective = effective
            self.reason = reason
            self.resultingRevision = resultingRevision
        }
    }

    /// Last applied act in one scope (for `pending:<requestId>` chaining).
    public struct LastApplied: Codable, Equatable, Hashable, Sendable {
        public let requestId: String
        public let revision: String

        public init(requestId: String, revision: String) {
            self.requestId = requestId
            self.revision = revision
        }
    }

    /// Restrictions previously cleared by an expanding act, retained for
    /// stale-revision checks.
    public struct ClearedRestrictions: Codable, Equatable, Hashable, Sendable {
        public let refusals: [Refusal]
        public let objections: [Objection]
        public let rights: [RightRestriction]

        public init(
            refusals: [Refusal] = [],
            objections: [Objection] = [],
            rights: [RightRestriction] = []
        ) {
            self.refusals = refusals
            self.objections = objections
            self.rights = rights
        }
    }

    /// Recorded notice acknowledgement.
    public struct Acknowledgement: Codable, Equatable, Hashable, Sendable {
        public let notice: String
        public let version: String
        public let scope: Scope
        public let at: String

        public init(notice: String, version: String, scope: Scope, at: String) {
            self.notice = notice
            self.version = version
            self.scope = scope
            self.at = at
        }
    }

    /// Complete visitor consent state produced by the reducer.
    public struct SessionState: Codable, Equatable, Hashable, Sendable {
        public let seq: Int
        public let revisions: Scoped<String>
        public let lastApplied: Scoped<LastApplied?>
        public let seen: [String]
        public let grants: [Grant]
        public let refusals: [Refusal]
        public let rights: [RightRestriction]
        public let objections: [Objection]
        public let signals: [SignalRestriction]
        public let pendingOptBackIns: [PendingOptBackIn]
        public let cleared: ClearedRestrictions
        public let acknowledgements: [Acknowledgement]
        public let adapters: ScopedAdapters
        public let log: [LogEntry]

        public init(
            seq: Int,
            revisions: Scoped<String>,
            lastApplied: Scoped<LastApplied?>,
            seen: [String],
            grants: [Grant],
            refusals: [Refusal],
            rights: [RightRestriction],
            objections: [Objection],
            signals: [SignalRestriction],
            pendingOptBackIns: [PendingOptBackIn],
            cleared: ClearedRestrictions,
            acknowledgements: [Acknowledgement],
            adapters: ScopedAdapters,
            log: [LogEntry]
        ) {
            self.seq = seq
            self.revisions = revisions
            self.lastApplied = lastApplied
            self.seen = seen
            self.grants = grants
            self.refusals = refusals
            self.rights = rights
            self.objections = objections
            self.signals = signals
            self.pendingOptBackIns = pendingOptBackIns
            self.cleared = cleared
            self.acknowledgements = acknowledgements
            self.adapters = adapters
            self.log = log
        }
    }

    /// Context passed alongside an act to ``applyCommand(_:act:context:)``.
    public struct TransitionContext: Equatable, Sendable {
        public struct Receipt: Codable, Equatable, Hashable, Sendable {
            public let gpc: Bool

            public init(gpc: Bool) {
                self.gpc = gpc
            }
        }

        public let policy: ResolvedPolicy
        public let receipt: Receipt?
        public let recordedAt: String?

        public init(policy: ResolvedPolicy, receipt: Receipt? = nil, recordedAt: String? = nil) {
            self.policy = policy
            self.receipt = receipt
            self.recordedAt = recordedAt
        }
    }

    /// Outcome of applying one act to session state.
    public struct Transition: Equatable, Hashable, Sendable {
        public let state: SessionState
        public let effective: Bool
        public let reason: IneffectiveReason?
        public let receiptBindings: [SignalTargetBinding]?

        public init(
            state: SessionState,
            effective: Bool,
            reason: IneffectiveReason? = nil,
            receiptBindings: [SignalTargetBinding]? = nil
        ) {
            self.state = state
            self.effective = effective
            self.reason = reason
            self.receiptBindings = receiptBindings
        }
    }

    /// Returns a fresh empty session state at `"root"` revision for both scopes.
    public static func initialState() -> SessionState {
        SessionState(
            seq: 0,
            revisions: Scoped(device: rootRevision, knownPerson: rootRevision),
            lastApplied: Scoped(device: nil, knownPerson: nil),
            seen: [],
            grants: [],
            refusals: [],
            rights: [],
            objections: [],
            signals: [],
            pendingOptBackIns: [],
            cleared: ClearedRestrictions(),
            acknowledgements: [],
            adapters: ScopedAdapters(),
            log: []
        )
    }

    /// Applies one act to `state` under `context`, returning the resulting
    /// state, whether the act took effect, and any refusal or receipt metadata.
    public static func applyCommand(
        _ state: SessionState,
        act: Act,
        context: TransitionContext
    ) throws -> Transition {
        try PolicyStateEngine.applyCommand(state, act: act, context: context)
    }
}

// MARK: - Reducer Implementation

enum PolicyStateEngine {
    private static let twoStepWindow = "PT15M"

    enum ActionClass {
        case restrictive
        case expanding
        case neutral
    }

    struct Entities {
        var operations: Set<String>
        var purposes: Set<Policy.Purpose>
    }

    struct Restriction: Equatable {
        let id: String
        let requestId: String
        let scope: Policy.Scope
        let seq: Int
        let at: String
    }

    static func classifyAction(_ action: Policy.Action) -> ActionClass {
        switch action {
        case .grant, .optBackIn:
            return .expanding
        case .refuse, .withdraw, .object, .optOut, .limit, .signal:
            return .restrictive
        case .acknowledge, .dismiss, .respond:
            return .neutral
        }
    }

    static func revisionSeq(_ revision: String) -> Int? {
        if revision == Policy.rootRevision {
            return 0
        }
        let bytes = Array(revision.utf8)
        guard bytes.count >= 2, bytes[0] == UInt8(ascii: "r") else {
            return nil
        }
        var value = 0
        for byte in bytes[1...] {
            guard byte >= 0x30 && byte <= 0x39 else { return nil }
            let (mul, ov1) = value.multipliedReportingOverflow(by: 10)
            let (sum, ov2) = mul.addingReportingOverflow(Int(byte - 0x30))
            if ov1 || ov2 { return nil }
            value = sum
        }
        return value
    }

    private static func expectedSeq(_ state: Policy.SessionState, _ act: Policy.Act) -> Int? {
        if act.expectedRevision.hasPrefix("pending:") {
            let requestId = String(act.expectedRevision.dropFirst("pending:".count))
            guard let last = state.lastApplied[act.scope], last.requestId == requestId else {
                return nil
            }
            return revisionSeq(last.revision)
        }
        return revisionSeq(act.expectedRevision)
    }

    private static func observedSeq(_ observed: Policy.Observed) -> Policy.Scoped<Int?> {
        Policy.Scoped(
            device: revisionSeq(observed.revisions.device),
            knownPerson: revisionSeq(observed.revisions.knownPerson)
        )
    }

    private static func entities(
        _ policy: Policy.ResolvedPolicy,
        operations: [String],
        purposes: [Policy.Purpose]
    ) -> Entities {
        var ops = Set(operations)
        let purposeSet = Set(purposes)
        if !purposeSet.isEmpty {
            for op in policy.operations where op.purposes.contains(where: { purposeSet.contains($0) }) {
                ops.insert(op.key)
            }
            for purpose in purposeSet {
                ops.insert(purpose.syntheticOperationKey)
            }
        }
        return Entities(operations: ops, purposes: purposeSet)
    }

    private static func keyEntities(_ policy: Policy.ResolvedPolicy, _ key: String) -> Entities {
        if key.hasPrefix("purpose:"),
           let purpose = Policy.Purpose(rawValue: String(key.dropFirst("purpose:".count)))
        {
            return entities(policy, operations: [], purposes: [purpose])
        }
        return entities(policy, operations: [key], purposes: [])
    }

    private static func overlap(_ a: Entities, _ b: Entities) -> Bool {
        !a.operations.isDisjoint(with: b.operations) || !a.purposes.isDisjoint(with: b.purposes)
    }

    static func restrictionCovers(
        _ policy: Policy.ResolvedPolicy,
        restricted: String,
        expanding: String
    ) -> Bool {
        overlap(keyEntities(policy, expanding), keyEntities(policy, restricted))
    }

    private static func targetEntities(_ policy: Policy.ResolvedPolicy, _ target: Policy.CommandTarget) -> Entities {
        switch target {
        case let .operations(operations):
            return entities(policy, operations: operations, purposes: [])
        case let .purposes(purposes):
            return entities(policy, operations: [], purposes: purposes)
        case let .separate(operation, _, _):
            return entities(policy, operations: [operation], purposes: [])
        case .right, .notice, .prompt, .signal:
            return Entities(operations: [], purposes: [])
        }
    }

    private static func rightTargets(
        _ policy: Policy.ResolvedPolicy,
        right: String,
        activity: Policy.Activity? = nil
    ) -> Entities {
        let targets = (policy.index.rightsByID[right]?.targets ?? [])
            .filter { activity == nil || $0.activity == activity }
        return entities(policy, operations: targets.map(\.operation), purposes: [])
    }

    private static func signalRestriction(_ s: Policy.SignalRestriction) -> Restriction {
        Restriction(
            id: "signal:\(s.activity.rawValue)|\(s.right)|\(s.scope.rawValue)|\(s.firstSeenAt)",
            requestId: s.requestId,
            scope: s.scope,
            seq: s.seq,
            at: s.firstSeenAt
        )
    }

    private static func recorded(_ r: Policy.Refusal) -> Restriction {
        Restriction(id: r.requestId, requestId: r.requestId, scope: r.scope, seq: r.seq, at: r.at)
    }

    private static func recorded(_ o: Policy.Objection) -> Restriction {
        Restriction(id: o.requestId, requestId: o.requestId, scope: o.scope, seq: o.seq, at: o.at)
    }

    private static func recorded(_ r: Policy.RightRestriction) -> Restriction {
        Restriction(id: r.requestId, requestId: r.requestId, scope: r.scope, seq: r.seq, at: r.at)
    }

    static func coveringRestrictions(
        _ state: Policy.SessionState,
        _ act: Policy.Act,
        _ policy: Policy.ResolvedPolicy
    ) -> [Restriction] {
        let refusals = state.refusals + state.cleared.refusals
        let objections = state.objections + state.cleared.objections
        let rights = state.rights + state.cleared.rights

        if case let .right(targetRight) = act.target {
            var out: [Restriction] = []
            for r in rights where r.right == targetRight && r.scope == act.scope {
                out.append(recorded(r))
            }
            for s in state.signals where s.right == targetRight && s.scope == act.scope {
                out.append(signalRestriction(s))
            }
            return out
        }

        let mine = targetEntities(policy, act.target)
        let objected = objections
            .filter { overlap(mine, keyEntities(policy, $0.operation)) }
            .map(recorded)
        if act.action == .optBackIn {
            return objected
        }

        func sameSeparate(_ r: Policy.Refusal) -> Bool {
            guard case let .separate(op, purpose, activity) = act.target else { return false }
            return op == r.target && purpose == r.purpose && activity == r.activity
        }

        var out: [Restriction] = []
        for r in refusals {
            if r.activity == nil ? overlap(mine, keyEntities(policy, r.target)) : sameSeparate(r) {
                out.append(recorded(r))
            }
        }
        out.append(contentsOf: objected)
        for r in rights where overlap(mine, rightTargets(policy, right: r.right)) {
            out.append(recorded(r))
        }
        for s in state.signals where overlap(mine, rightTargets(policy, right: s.right, activity: s.activity)) {
            out.append(signalRestriction(s))
        }
        return out
    }

    private static func actKey(_ act: Policy.Act) -> String {
        act.idempotencyKey ?? "\(act.requestId)#\(act.step?.rawValue ?? 0)"
    }

    private static func scopeDecisionChanged(
        before: Policy.SessionState,
        after: Policy.SessionState,
        scope: Policy.Scope
    ) -> Bool {
        if before.grants.filter({ $0.scope == scope }) != after.grants.filter({ $0.scope == scope }) {
            return true
        }
        if before.refusals.filter({ $0.scope == scope }) != after.refusals.filter({ $0.scope == scope }) {
            return true
        }
        if before.objections.filter({ $0.scope == scope }) != after.objections.filter({ $0.scope == scope }) {
            return true
        }
        if before.rights.filter({ $0.scope == scope }) != after.rights.filter({ $0.scope == scope }) {
            return true
        }
        if before.signals.filter({ $0.scope == scope }) != after.signals.filter({ $0.scope == scope }) {
            return true
        }
        return false
    }

    private static func earlierPartRefused(_ state: Policy.SessionState, _ act: Policy.Act) -> Bool {
        state.log.contains { entry in
            entry.requestId == act.requestId && !entry.effective && entry.reason != .duplicate
        }
    }

    private static func nextScopeAdapters(
        current: [Policy.AdapterKind: Policy.StoredAdapterRecord],
        act: Policy.Act,
        appliedScope: Policy.Scope,
        seq: Int,
        changed: Bool,
        wholeCommand: Bool
    ) -> [Policy.AdapterKind: Policy.StoredAdapterRecord] {
        let carried = (appliedScope == act.scope && wholeCommand) ? (act.adapters ?? []) : []
        if !changed && carried.isEmpty {
            return current
        }
        var next = changed ? [:] : current
        for record in carried {
            next[record.kind] = Policy.StoredAdapterRecord(
                version: record.version,
                nativeInput: record.nativeInput,
                output: record.output,
                requestId: act.requestId,
                seq: seq
            )
        }
        return next
    }

    private struct Patch {
        var grants: [Policy.Grant]?
        var refusals: [Policy.Refusal]?
        var rights: [Policy.RightRestriction]?
        var objections: [Policy.Objection]?
        var signals: [Policy.SignalRestriction]?
        var pendingOptBackIns: [Policy.PendingOptBackIn]?
        var cleared: Policy.ClearedRestrictions?
        var acknowledgements: [Policy.Acknowledgement]?
    }

    private static func commit(
        _ state: Policy.SessionState,
        act: Policy.Act,
        patch: Patch,
        scope: Policy.Scope
    ) -> Policy.Transition {
        let seq = state.seq + 1
        let revision = "r\(seq)"
        let candidate = Policy.SessionState(
            seq: state.seq,
            revisions: state.revisions,
            lastApplied: state.lastApplied,
            seen: state.seen,
            grants: patch.grants ?? state.grants,
            refusals: patch.refusals ?? state.refusals,
            rights: patch.rights ?? state.rights,
            objections: patch.objections ?? state.objections,
            signals: patch.signals ?? state.signals,
            pendingOptBackIns: patch.pendingOptBackIns ?? state.pendingOptBackIns,
            cleared: patch.cleared ?? state.cleared,
            acknowledgements: patch.acknowledgements ?? state.acknowledgements,
            adapters: state.adapters,
            log: state.log
        )
        let changed = scopeDecisionChanged(before: state, after: candidate, scope: scope)
        var adapters = state.adapters
        adapters[scope] = nextScopeAdapters(
            current: state.adapters[scope],
            act: act,
            appliedScope: scope,
            seq: seq,
            changed: changed,
            wholeCommand: !earlierPartRefused(state, act)
        )
        var lastApplied = state.lastApplied
        lastApplied[scope] = Policy.LastApplied(requestId: act.requestId, revision: revision)
        var revisions = state.revisions
        revisions[scope] = revision
        var log = state.log
        log.append(Policy.LogEntry(
            requestId: act.requestId,
            action: act.action,
            effective: true,
            reason: nil,
            resultingRevision: revision
        ))
        var seen = state.seen
        seen.append(actKey(act))

        let nextState = Policy.SessionState(
            seq: seq,
            revisions: revisions,
            lastApplied: lastApplied,
            seen: seen,
            grants: candidate.grants,
            refusals: candidate.refusals,
            rights: candidate.rights,
            objections: candidate.objections,
            signals: candidate.signals,
            pendingOptBackIns: candidate.pendingOptBackIns,
            cleared: candidate.cleared,
            acknowledgements: candidate.acknowledgements,
            adapters: adapters,
            log: log
        )
        return Policy.Transition(state: nextState, effective: true)
    }

    private static func reject(
        _ state: Policy.SessionState,
        act: Policy.Act,
        reason: Policy.IneffectiveReason
    ) -> Policy.Transition {
        var log = state.log
        log.append(Policy.LogEntry(
            requestId: act.requestId,
            action: act.action,
            effective: false,
            reason: reason,
            resultingRevision: state.revisions[act.scope]
        ))
        let seen = reason == .duplicate ? state.seen : state.seen + [actKey(act)]
        let nextState = Policy.SessionState(
            seq: state.seq,
            revisions: state.revisions,
            lastApplied: state.lastApplied,
            seen: seen,
            grants: state.grants,
            refusals: state.refusals,
            rights: state.rights,
            objections: state.objections,
            signals: state.signals,
            pendingOptBackIns: state.pendingOptBackIns,
            cleared: state.cleared,
            acknowledgements: state.acknowledgements,
            adapters: state.adapters,
            log: log
        )
        return Policy.Transition(state: nextState, effective: false, reason: reason)
    }

    private static func hasAccountAuthority(_ act: Policy.Act) -> Bool {
        guard let auth = act.actor.authorization else { return false }
        return act.actor.type != .guardian || auth.kind == .guardian
    }

    private static func effectiveScope(_ act: Policy.Act) -> Policy.Scope {
        act.scope == .knownPerson && !hasAccountAuthority(act) ? .device : act.scope
    }

    private static func lacksSignedPermission(_ act: Policy.Act, _ policy: Policy.ResolvedPolicy) -> Bool {
        guard act.actor.type == .agent,
              policy.agentOptOutRequiresSignedPermission,
              case let .right(targetRight) = act.target,
              act.actor.authorization?.kind != .signedPermission
        else {
            return false
        }
        return policy.index.rightsByID[targetRight]?.agentPermissionMayBeRequired == true
    }

    private enum GrantorResult {
        case granted(Policy.GrantBy)
        case refused(Policy.IneffectiveReason)
    }

    private static func grantor(_ act: Policy.Act, _ settings: Policy.ResolvedSettings) -> GrantorResult {
        let actor = act.actor
        if act.scope == .knownPerson && actor.authorization == nil {
            return .refused(.needsAuthority)
        }
        switch actor.type {
        case .subject:
            return .granted(.subject)
        case .guardian:
            return actor.authorization?.kind == .guardian ? .granted(.guardian) : .refused(.needsGuardian)
        case .agent:
            if actor.confirmedBy == .guardian && actor.authorization?.kind != .guardian {
                return .refused(.needsGuardian)
            }
            return (settings.agentsGrant == .allowed || actor.confirmedBy != nil)
                ? .granted(.agent)
                : .refused(.needsPerson)
        case .business, .operator, .system:
            return .refused(.actorIneligible)
        }
    }

    private static func builtAtSeq(_ state: Policy.SessionState, _ act: Policy.Act) -> Int? {
        if act.expectedRevision.hasPrefix("pending:") {
            let requestId = String(act.expectedRevision.dropFirst("pending:".count))
            for entry in state.log.reversed() where entry.requestId == requestId && entry.effective {
                return revisionSeq(entry.resultingRevision)
            }
            return nil
        }
        return revisionSeq(act.expectedRevision)
    }

    private static func markAbsence(
        _ state: Policy.SessionState,
        _ act: Policy.Act
    ) -> (state: Policy.SessionState, cleared: [Policy.SignalRestriction]) {
        guard let observed = act.observedSignals, !observed.contains(.gpc) else {
            return (state, [])
        }
        let built = builtAtSeq(state, act)
        var cleared: [Policy.SignalRestriction] = []
        let signals: [Policy.SignalRestriction] = state.signals.map { s in
            if s.optedBackInAt == nil || s.absentAfterOptBackIn == true {
                return s
            }
            let seen = act.scope == s.scope
                ? built
                : revisionSeq(act.observed.revisions[s.scope])
            let lifted = revisionSeq(s.optedBackInRevision ?? Policy.rootRevision)
            guard let seen, let lifted, seen >= lifted else {
                return s
            }
            let next = Policy.SignalRestriction(
                signal: s.signal,
                activity: s.activity,
                right: s.right,
                scope: s.scope,
                firstSeenAt: s.firstSeenAt,
                seq: s.seq,
                requestId: s.requestId,
                optedBackInAt: s.optedBackInAt,
                optedBackInRevision: s.optedBackInRevision,
                absentAfterOptBackIn: true
            )
            cleared.append(next)
            return next
        }
        if cleared.isEmpty {
            return (state, [])
        }
        let nextState = Policy.SessionState(
            seq: state.seq,
            revisions: state.revisions,
            lastApplied: state.lastApplied,
            seen: state.seen,
            grants: state.grants,
            refusals: state.refusals,
            rights: state.rights,
            objections: state.objections,
            signals: signals,
            pendingOptBackIns: state.pendingOptBackIns,
            cleared: state.cleared,
            acknowledgements: state.acknowledgements,
            adapters: state.adapters,
            log: state.log
        )
        return (nextState, cleared)
    }

    private static func objectionKeys(_ target: Policy.CommandTarget) -> [String] {
        switch target {
        case let .operations(ops):
            return ops
        case let .purposes(purposes):
            return purposes.map(\.syntheticOperationKey)
        case .separate, .right, .notice, .prompt, .signal:
            return []
        }
    }

    private static func rightAppliedScope(_ act: Policy.Act, _ policy: Policy.ResolvedPolicy) -> Policy.Scope {
        let scope = effectiveScope(act)
        return (scope == .knownPerson && lacksSignedPermission(act, policy)) ? .device : scope
    }

    private static func restrictRight(
        _ state: Policy.SessionState,
        act: Policy.Act,
        policy: Policy.ResolvedPolicy,
        right: String,
        pendingOptBackIns: [Policy.PendingOptBackIn]
    ) -> Policy.Transition {
        let scope = effectiveScope(act)
        let applied = rightAppliedScope(act, policy)
        let deviceOnly = applied != scope
        let kind: Policy.RightRestriction.Kind = act.action == .limit ? .limit : .optOut
        var rights = state.rights
        rights.append(Policy.RightRestriction(
            kind: kind,
            right: right,
            scope: applied,
            at: act.occurredAt,
            seq: state.seq + 1,
            requestId: act.requestId
        ))
        let transition = commit(
            state,
            act: act,
            patch: Patch(rights: rights, pendingOptBackIns: pendingOptBackIns),
            scope: applied
        )
        if !deviceOnly {
            return transition
        }
        var log = transition.state.log
        if let last = log.popLast() {
            log.append(Policy.LogEntry(
                requestId: last.requestId,
                action: last.action,
                effective: last.effective,
                reason: .needsSignedPermission,
                resultingRevision: last.resultingRevision
            ))
        }
        let s = transition.state
        let nextState = Policy.SessionState(
            seq: s.seq,
            revisions: s.revisions,
            lastApplied: s.lastApplied,
            seen: s.seen,
            grants: s.grants,
            refusals: s.refusals,
            rights: s.rights,
            objections: s.objections,
            signals: s.signals,
            pendingOptBackIns: s.pendingOptBackIns,
            cleared: s.cleared,
            acknowledgements: s.acknowledgements,
            adapters: s.adapters,
            log: log
        )
        return Policy.Transition(
            state: nextState,
            effective: transition.effective,
            reason: .needsSignedPermission,
            receiptBindings: transition.receiptBindings
        )
    }

    private static func applyRestrictive(
        _ state: Policy.SessionState,
        act: Policy.Act,
        policy: Policy.ResolvedPolicy
    ) -> Policy.Transition {
        let scope = effectiveScope(act)
        let seq = state.seq + 1
        var restricted = Set<String>()
        var restrictedScope: Policy.Scope = .device
        switch act.target {
        case let .right(right):
            restricted.insert(right)
            restrictedScope = rightAppliedScope(act, policy)
        case let .signal(_, bindings):
            for binding in bindings {
                restricted.insert(binding.right)
            }
        case .operations, .purposes, .separate, .notice, .prompt:
            break
        }
        let pendingOptBackIns = state.pendingOptBackIns.filter { p in
            !restricted.contains(p.right) || (p.scope == .knownPerson && restrictedScope == .device)
        }

        if act.action == .optOut || act.action == .limit {
            if case let .right(right) = act.target {
                return restrictRight(state, act: act, policy: policy, right: right, pendingOptBackIns: pendingOptBackIns)
            }
            return reject(state, act: act, reason: .actorIneligible)
        }

        if act.action == .signal {
            guard case let .signal(_, bindings) = act.target else {
                return reject(state, act: act, reason: .actorIneligible)
            }
            var changed = false
            var signals = state.signals
            for binding in bindings {
                let existingIndex = signals.firstIndex {
                    $0.activity == binding.activity && $0.right == binding.right
                }
                if let idx = existingIndex {
                    let existing = signals[idx]
                    if existing.optedBackInAt == nil || existing.absentAfterOptBackIn != true {
                        continue
                    }
                }
                changed = true
                let record = Policy.SignalRestriction(
                    signal: .gpc,
                    activity: binding.activity,
                    right: binding.right,
                    scope: .device,
                    firstSeenAt: act.occurredAt,
                    seq: seq,
                    requestId: act.requestId
                )
                if let idx = existingIndex {
                    signals[idx] = record
                } else {
                    signals.append(record)
                }
            }
            return changed
                ? commit(state, act: act, patch: Patch(signals: signals, pendingOptBackIns: pendingOptBackIns), scope: .device)
                : reject(state, act: act, reason: .alreadyActive)
        }

        if act.action == .object {
            let keys = objectionKeys(act.target)
            let added = keys.map {
                Policy.Objection(operation: $0, scope: scope, at: act.occurredAt, seq: seq, requestId: act.requestId)
            }
            return commit(state, act: act, patch: Patch(objections: state.objections + added), scope: scope)
        }

        // refuse or withdraw
        let migrated: Bool? = act.source == .migration ? true : nil
        switch act.target {
        case let .separate(operation, purpose, activity):
            let grants = state.grants.filter { g in
                g.scope != scope
                    || !(g.target == operation && g.purpose == purpose && g.activity == activity)
            }
            let refusal = Policy.Refusal(
                target: operation,
                purpose: purpose,
                activity: activity,
                scope: scope,
                at: act.occurredAt,
                seq: seq,
                requestId: act.requestId
            )
            return commit(state, act: act, patch: Patch(grants: grants, refusals: state.refusals + [refusal]), scope: scope)

        case let .operations(operations):
            let ops = Set(operations)
            let grants = state.grants.filter { $0.scope != scope || !ops.contains($0.target) }
            let added = operations.map {
                Policy.Refusal(
                    target: $0,
                    scope: scope,
                    at: act.occurredAt,
                    seq: seq,
                    requestId: act.requestId,
                    migrated: migrated
                )
            }
            return commit(state, act: act, patch: Patch(grants: grants, refusals: state.refusals + added), scope: scope)

        case let .purposes(purposes):
            let covered = entities(policy, operations: [], purposes: purposes)
            let grants = state.grants.filter { g in
                if g.scope != scope { return true }
                if covered.operations.contains(g.target) { return false }
                if g.target.hasPrefix("purpose:"),
                   let q = Policy.Purpose(rawValue: String(g.target.dropFirst(8))),
                   covered.purposes.contains(q)
                {
                    return false
                }
                return true
            }
            let added = purposes.map {
                Policy.Refusal(
                    target: $0.syntheticOperationKey,
                    scope: scope,
                    at: act.occurredAt,
                    seq: seq,
                    requestId: act.requestId
                )
            }
            return commit(state, act: act, patch: Patch(grants: grants, refusals: state.refusals + added), scope: scope)

        case .right, .notice, .prompt, .signal:
            return commit(state, act: act, patch: Patch(), scope: scope)
        }
    }

    private static func authorityOf(_ act: Policy.Act) -> String? {
        guard let auth = act.actor.authorization else { return nil }
        return "\(auth.kind.rawValue):\(auth.ref)"
    }

    private static func expectsStepOne(
        _ state: Policy.SessionState,
        _ act: Policy.Act,
        _ pending: Policy.PendingOptBackIn
    ) -> Bool {
        guard let expected = expectedSeq(state, act),
              let resulting = revisionSeq(pending.resultingRevision)
        else {
            return false
        }
        return expected == resulting
    }

    private static func pendingStep(_ state: Policy.SessionState, _ act: Policy.Act) -> Policy.PendingOptBackIn? {
        guard act.action == .optBackIn, act.step == .two, case let .right(targetRight) = act.target else {
            return nil
        }
        return state.pendingOptBackIns.first { p in
            p.right == targetRight
                && p.scope == act.scope
                && p.requestId == act.requestId
                && expectsStepOne(state, act, p)
        }
    }

    private static func liftRight(
        _ state: Policy.SessionState,
        act: Policy.Act,
        right: String,
        policy: Policy.ResolvedPolicy,
        receivedAt: String
    ) throws -> Policy.Transition {
        let definition = policy.index.rightsByID[right]
        func apply(_ s: Policy.SessionState) -> Policy.Transition {
            let lifted: (Policy.RightRestriction) -> Bool = { $0.right == right && $0.scope == act.scope }
            let rights = s.rights.filter { !lifted($0) }
            let cleared = Policy.ClearedRestrictions(
                refusals: s.cleared.refusals,
                objections: s.cleared.objections,
                rights: s.cleared.rights + s.rights.filter(lifted)
            )
            let signals = s.signals.map { sig -> Policy.SignalRestriction in
                if sig.right == right && sig.scope == act.scope && sig.optedBackInAt == nil {
                    return Policy.SignalRestriction(
                        signal: sig.signal,
                        activity: sig.activity,
                        right: sig.right,
                        scope: sig.scope,
                        firstSeenAt: sig.firstSeenAt,
                        seq: sig.seq,
                        requestId: sig.requestId,
                        optedBackInAt: act.occurredAt,
                        optedBackInRevision: "r\(s.seq + 1)",
                        absentAfterOptBackIn: false
                    )
                }
                return sig
            }
            let pendingOptBackIns = s.pendingOptBackIns.filter { !($0.right == right && $0.scope == act.scope) }
            return commit(
                s,
                act: act,
                patch: Patch(rights: rights, signals: signals, pendingOptBackIns: pendingOptBackIns, cleared: cleared),
                scope: act.scope
            )
        }

        if definition?.twoStepOptBackIn != true {
            return act.step == .two ? reject(state, act: act, reason: .stepMismatch) : apply(state)
        }

        if act.step != .two {
            let pending = Policy.PendingOptBackIn(
                right: right,
                scope: act.scope,
                requestId: act.requestId,
                at: receivedAt,
                resultingRevision: "r\(state.seq + 1)",
                expectedSeq: expectedSeq(state, act),
                observedSeq: observedSeq(act.observed),
                observedPending: act.observed.pending,
                actor: act.actor.type,
                authority: authorityOf(act)
            )
            let filtered = state.pendingOptBackIns.filter {
                !($0.right == right && $0.scope == act.scope && $0.requestId == act.requestId)
            }
            return commit(state, act: act, patch: Patch(pendingOptBackIns: filtered + [pending]), scope: act.scope)
        }

        guard let pending = state.pendingOptBackIns.first(where: {
            $0.right == right && $0.scope == act.scope && $0.requestId == act.requestId
        }),
            pending.actor == act.actor.type,
            pending.authority == authorityOf(act),
            expectsStepOne(state, act, pending)
        else {
            return reject(state, act: act, reason: .stepMismatch)
        }

        let beforeStart = try PolicyCalendar.compareInstants(receivedAt, pending.at) < 0
        let deadline = try PolicyCalendar.addExact(pending.at, twoStepWindow)
        let afterWindow = try PolicyCalendar.compareToExact(receivedAt, deadline) > 0
        if beforeStart || afterWindow {
            return reject(state, act: act, reason: .stepExpired)
        }
        return apply(state)
    }

    private static func restrictionCheck(
        _ state: Policy.SessionState,
        _ act: Policy.Act,
        _ policy: Policy.ResolvedPolicy
    ) -> Policy.IneffectiveReason? {
        let pending = pendingStep(state, act)
        let expected = pending == nil ? expectedSeq(state, act) : pending?.expectedSeq
        let observed = pending?.observedSeq ?? observedSeq(act.observed)
        let observedPending = pending?.observedPending ?? act.observed.pending
        guard let expected else {
            return .revisionConflict
        }
        let covering = coveringRestrictions(state, act, policy)
        let conflict = covering.contains { r in
            if r.seq > expected {
                return true
            }
            let seen = observed[r.scope]
            let seenByRevision = seen != nil && r.seq <= seen!
            let seenByPending = observedPending.contains(r.requestId)
            return !seenByRevision && !seenByPending
        }
        return conflict ? .revisionConflict : nil
    }

    private static func checkExpanding(
        _ state: Policy.SessionState,
        _ act: Policy.Act,
        _ policy: Policy.ResolvedPolicy,
        legacy: Bool
    ) -> GrantorResult {
        if legacy {
            if let reason = restrictionCheck(state, act, policy) {
                return .refused(reason)
            }
            return .granted(.subject)
        }
        if act.verification != .verified {
            return .refused(.unverified)
        }
        let byResult = grantor(act, policy.settings)
        guard case let .granted(by) = byResult else {
            return byResult
        }
        if let reason = restrictionCheck(state, act, policy) {
            return .refused(reason)
        }
        return .granted(by)
    }

    private static func liftObjection(_ state: Policy.SessionState, _ act: Policy.Act) -> Policy.Transition {
        let keys = Set(objectionKeys(act.target))
        let lifted: (Policy.Objection) -> Bool = { keys.contains($0.operation) && $0.scope == act.scope }
        let remaining = state.objections.filter { !lifted($0) }
        if remaining.count == state.objections.count {
            return reject(state, act: act, reason: .nothingToOptBackIn)
        }
        let cleared = Policy.ClearedRestrictions(
            refusals: state.cleared.refusals,
            objections: state.cleared.objections + state.objections.filter(lifted),
            rights: state.cleared.rights
        )
        return commit(state, act: act, patch: Patch(objections: remaining, cleared: cleared), scope: act.scope)
    }

    private static func grantsFor(
        target: Policy.CommandTarget,
        by: Policy.GrantBy,
        scope: Policy.Scope,
        at: String,
        seq: Int,
        requestId: String,
        legacy: Bool?
    ) -> [Policy.Grant] {
        switch target {
        case let .operations(ops):
            return ops.map {
                Policy.Grant(target: $0, by: by, scope: scope, at: at, seq: seq, requestId: requestId, legacy: legacy)
            }
        case let .purposes(purposes):
            return purposes.map {
                Policy.Grant(
                    target: $0.syntheticOperationKey,
                    by: by,
                    scope: scope,
                    at: at,
                    seq: seq,
                    requestId: requestId,
                    legacy: legacy
                )
            }
        case let .separate(operation, purpose, activity):
            return [
                Policy.Grant(
                    target: operation,
                    purpose: purpose,
                    activity: activity,
                    by: by,
                    scope: scope,
                    at: at,
                    seq: seq,
                    requestId: requestId,
                    legacy: legacy
                ),
            ]
        case .right, .notice, .prompt, .signal:
            return []
        }
    }

    private static func sameGrant(_ a: Policy.Grant, _ b: Policy.Grant) -> Bool {
        a.target == b.target
            && a.purpose == b.purpose
            && a.activity == b.activity
            && a.by == b.by
            && a.scope == b.scope
    }

    private static func applyExpanding(
        _ state: Policy.SessionState,
        act: Policy.Act,
        policy: Policy.ResolvedPolicy,
        receivedAt: String
    ) throws -> Policy.Transition {
        let legacy = act.action == .grant && act.verification == .legacy && act.source == .migration
        let by: Policy.GrantBy
        switch checkExpanding(state, act, policy, legacy: legacy) {
        case let .granted(grantor):
            by = grantor
        case let .refused(reason):
            return reject(state, act: act, reason: reason)
        }

        if act.action == .optBackIn {
            if case let .right(right) = act.target {
                return try liftRight(state, act: act, right: right, policy: policy, receivedAt: receivedAt)
            }
            return liftObjection(state, act)
        }

        let added = grantsFor(
            target: act.target,
            by: by,
            scope: act.scope,
            at: act.occurredAt,
            seq: state.seq + 1,
            requestId: act.requestId,
            legacy: legacy ? true : nil
        )
        let grants = state.grants.filter { g in !added.contains { sameGrant(g, $0) } } + added
        let answered: (Policy.Refusal) -> Bool = { r in
            r.scope == act.scope && added.contains { g in
                g.target == r.target && g.activity == r.activity && g.purpose == r.purpose
            }
        }
        let refusals = state.refusals.filter { !answered($0) }
        let cleared = Policy.ClearedRestrictions(
            refusals: state.cleared.refusals + state.refusals.filter(answered),
            objections: state.cleared.objections,
            rights: state.cleared.rights
        )
        return commit(
            state,
            act: act,
            patch: Patch(grants: grants, refusals: refusals, cleared: cleared),
            scope: act.scope
        )
    }

    private static func applyReceiptPresence(
        absence: (state: Policy.SessionState, cleared: [Policy.SignalRestriction]),
        act: Policy.Act,
        context: Policy.TransitionContext
    ) -> (state: Policy.SessionState, bindings: [Policy.SignalTargetBinding]) {
        guard context.receipt?.gpc == true, !absence.cleared.isEmpty else {
            return (absence.state, [])
        }
        let bindings = absence.cleared.compactMap { s -> Policy.SignalTargetBinding? in
            let key = Policy.ResolvedPolicy.SignalBindingKey(activity: s.activity, right: s.right)
            guard context.policy.index.signalBindings.contains(key) else { return nil }
            return Policy.SignalTargetBinding(activity: s.activity, right: s.right)
        }
        if bindings.isEmpty {
            return (absence.state, [])
        }
        let requestId = "receipt-gpc:\(act.requestId)"
        let syntheticAct = Policy.Act(
            requestId: requestId,
            idempotencyKey: requestId,
            action: .signal,
            target: .signal(signal: .gpc, bindings: bindings),
            scope: .device,
            expectedRevision: absence.state.revisions.device,
            observed: Policy.Observed(revisions: absence.state.revisions, pending: []),
            actor: Policy.ActorInfo(type: .system),
            verification: act.verification,
            source: .signal,
            step: nil,
            occurredAt: act.occurredAt,
            observedSignals: [.gpc],
            adapters: nil
        )
        let result = applyRestrictive(absence.state, act: syntheticAct, policy: context.policy)
        return (result.state, result.effective ? bindings : [])
    }

    private static func applyObserved(
        _ observed: Policy.SessionState,
        act: Policy.Act,
        context: Policy.TransitionContext
    ) throws -> Policy.Transition {
        switch classifyAction(act.action) {
        case .restrictive:
            return applyRestrictive(observed, act: act, policy: context.policy)
        case .expanding:
            return try applyExpanding(
                observed,
                act: act,
                policy: context.policy,
                receivedAt: context.recordedAt ?? act.occurredAt
            )
        case .neutral:
            if act.action == .acknowledge, case let .notice(notice, version) = act.target {
                let ack = Policy.Acknowledgement(
                    notice: notice,
                    version: version,
                    scope: act.scope,
                    at: act.occurredAt
                )
                return commit(
                    observed,
                    act: act,
                    patch: Patch(acknowledgements: observed.acknowledgements + [ack]),
                    scope: act.scope
                )
            }
            return commit(observed, act: act, patch: Patch(), scope: act.scope)
        }
    }

    static func applyCommand(
        _ state: Policy.SessionState,
        act: Policy.Act,
        context: Policy.TransitionContext
    ) throws -> Policy.Transition {
        if state.seen.contains(actKey(act)) {
            return reject(state, act: act, reason: .duplicate)
        }
        let absence = markAbsence(state, act)
        let receipt = applyReceiptPresence(absence: absence, act: act, context: context)
        let transition = try applyObserved(receipt.state, act: act, context: context)
        if receipt.bindings.isEmpty {
            return transition
        }
        return Policy.Transition(
            state: transition.state,
            effective: transition.effective,
            reason: transition.reason,
            receiptBindings: receipt.bindings
        )
    }

    static func reduceState(
        _ acts: [Policy.Act],
        context: Policy.TransitionContext,
        seed: Policy.SessionState = Policy.initialState()
    ) throws -> Policy.SessionState {
        var state = seed
        for act in acts {
            state = try applyCommand(state, act: act, context: context).state
        }
        return state
    }

    static func canResolicit(
        refusedAt: String,
        policy: Policy.ResolvedPolicy,
        at: PolicyCalendar.ExactInstant
    ) throws -> Bool {
        guard let reaskAfter = policy.reaskAfter else {
            return false
        }
        let refusedExact = try PolicyCalendar.parseInstant(refusedAt)
        if let min = try PolicyCalendar.pickExact(refusedExact, policy.settings.refusalMin ?? [], earliest: false),
           at < min
        {
            return false
        }
        let reaskDeadline = try PolicyCalendar.addExact(refusedExact, reaskAfter)
        return at >= reaskDeadline
    }
}

// MARK: - Codable Conformances for State Types

extension Policy.Scoped: Hashable where Value: Hashable {}

extension Policy.Scoped: Codable where Value: Codable {
    private enum CodingKeys: String, CodingKey {
        case device
        case knownPerson = "known-person"
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        device = try c.decode(Value.self, forKey: .device)
        knownPerson = try c.decode(Value.self, forKey: .knownPerson)
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        // Always encode both keys explicitly, including explicit JSON null when Value is Optional.
        try c.encode(device, forKey: .device)
        try c.encode(knownPerson, forKey: .knownPerson)
    }
}

extension Policy.CommandTarget: Codable {
    private enum CodingKeys: String, CodingKey {
        case kind, operations, purposes, operation, purpose, activity
        case right, notice, version, signal, bindings
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        let kind = try c.decode(String.self, forKey: .kind)
        switch kind {
        case "operations":
            self = .operations(try c.decode([String].self, forKey: .operations))
        case "purposes":
            self = .purposes(try c.decode([Policy.Purpose].self, forKey: .purposes))
        case "separate":
            self = .separate(
                operation: try c.decode(String.self, forKey: .operation),
                purpose: try c.decode(Policy.Purpose.self, forKey: .purpose),
                activity: try c.decode(Policy.Activity.self, forKey: .activity)
            )
        case "right":
            self = .right(try c.decode(String.self, forKey: .right))
        case "notice":
            self = .notice(
                notice: try c.decode(String.self, forKey: .notice),
                version: try c.decode(String.self, forKey: .version)
            )
        case "prompt":
            self = .prompt
        case "signal":
            self = .signal(
                signal: try c.decode(Policy.SignalKind.self, forKey: .signal),
                bindings: try c.decode([Policy.SignalTargetBinding].self, forKey: .bindings)
            )
        default:
            throw DecodingError.dataCorruptedError(
                forKey: .kind,
                in: c,
                debugDescription: "Unknown command target kind '\(kind)'"
            )
        }
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        switch self {
        case let .operations(operations):
            try c.encode("operations", forKey: .kind)
            try c.encode(operations, forKey: .operations)
        case let .purposes(purposes):
            try c.encode("purposes", forKey: .kind)
            try c.encode(purposes, forKey: .purposes)
        case let .separate(operation, purpose, activity):
            try c.encode("separate", forKey: .kind)
            try c.encode(operation, forKey: .operation)
            try c.encode(purpose, forKey: .purpose)
            try c.encode(activity, forKey: .activity)
        case let .right(right):
            try c.encode("right", forKey: .kind)
            try c.encode(right, forKey: .right)
        case let .notice(notice, version):
            try c.encode("notice", forKey: .kind)
            try c.encode(notice, forKey: .notice)
            try c.encode(version, forKey: .version)
        case .prompt:
            try c.encode("prompt", forKey: .kind)
        case let .signal(signal, bindings):
            try c.encode("signal", forKey: .kind)
            try c.encode(signal, forKey: .signal)
            try c.encode(bindings, forKey: .bindings)
        }
    }
}

extension Policy.ActorInfo: Codable {
    private enum CodingKeys: String, CodingKey {
        case type, preparedBy, confirmedBy, authorization
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        type = try c.decode(ActorType.self, forKey: .type)
        preparedBy = try c.decodeIfPresent(PreparedBy.self, forKey: .preparedBy)
        confirmedBy = try c.decodeIfPresent(ConfirmedBy.self, forKey: .confirmedBy)
        authorization = try c.decodeIfPresent(Authorization.self, forKey: .authorization)
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(type, forKey: .type)
        try c.encodeIfPresent(preparedBy, forKey: .preparedBy)
        try c.encodeIfPresent(confirmedBy, forKey: .confirmedBy)
        try c.encodeIfPresent(authorization, forKey: .authorization)
    }
}

extension Policy.ActAdapterRecord: Codable {
    private enum CodingKeys: String, CodingKey {
        case kind, version, nativeInput, output
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        kind = try c.decode(Policy.AdapterKind.self, forKey: .kind)
        version = try c.decode(String.self, forKey: .version)
        nativeInput = try c.decode(String?.self, forKey: .nativeInput)
        output = try c.decode(String.self, forKey: .output)
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(kind, forKey: .kind)
        try c.encode(version, forKey: .version)
        try c.encode(nativeInput, forKey: .nativeInput)
        try c.encode(output, forKey: .output)
    }
}

extension Policy.StoredAdapterRecord: Codable {
    private enum CodingKeys: String, CodingKey {
        case version, nativeInput, output, requestId, seq
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        version = try c.decode(String.self, forKey: .version)
        nativeInput = try c.decode(String?.self, forKey: .nativeInput)
        output = try c.decode(String.self, forKey: .output)
        requestId = try c.decode(String.self, forKey: .requestId)
        seq = try c.decode(Int.self, forKey: .seq)
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(version, forKey: .version)
        try c.encode(nativeInput, forKey: .nativeInput)
        try c.encode(output, forKey: .output)
        try c.encode(requestId, forKey: .requestId)
        try c.encode(seq, forKey: .seq)
    }
}

extension Policy.ScopedAdapters: Codable {
    private enum CodingKeys: String, CodingKey {
        case device
        case knownPerson = "known-person"
    }

    private static func decodeMap(
        from container: KeyedDecodingContainer<CodingKeys>,
        forKey key: CodingKeys
    ) throws -> [Policy.AdapterKind: Policy.StoredAdapterRecord] {
        let nested = try container.nestedContainer(keyedBy: PolicyDynamicCodingKey.self, forKey: key)
        var map: [Policy.AdapterKind: Policy.StoredAdapterRecord] = [:]
        for dynamicKey in nested.allKeys {
            guard let kind = Policy.AdapterKind(rawValue: dynamicKey.stringValue) else {
                throw DecodingError.dataCorruptedError(
                    forKey: dynamicKey,
                    in: nested,
                    debugDescription: "Unknown adapter kind '\(dynamicKey.stringValue)'"
                )
            }
            map[kind] = try nested.decode(Policy.StoredAdapterRecord.self, forKey: dynamicKey)
        }
        return map
    }

    private static func encodeMap(
        _ map: [Policy.AdapterKind: Policy.StoredAdapterRecord],
        to container: inout KeyedEncodingContainer<CodingKeys>,
        forKey key: CodingKeys
    ) throws {
        var nested = container.nestedContainer(keyedBy: PolicyDynamicCodingKey.self, forKey: key)
        for (kind, record) in map {
            try nested.encode(record, forKey: PolicyDynamicCodingKey(stringValue: kind.rawValue))
        }
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        device = try Self.decodeMap(from: c, forKey: .device)
        knownPerson = try Self.decodeMap(from: c, forKey: .knownPerson)
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try Self.encodeMap(device, to: &c, forKey: .device)
        try Self.encodeMap(knownPerson, to: &c, forKey: .knownPerson)
    }
}

extension Policy.Act: Codable {
    private enum CodingKeys: String, CodingKey {
        case requestId, idempotencyKey, action, target, scope
        case expectedRevision, observed, actor, verification
        case source, step, occurredAt, observedSignals, adapters
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        requestId = try c.decode(String.self, forKey: .requestId)
        idempotencyKey = try c.decodeIfPresent(String.self, forKey: .idempotencyKey)
        action = try c.decode(Policy.Action.self, forKey: .action)
        target = try c.decode(Policy.CommandTarget.self, forKey: .target)
        scope = try c.decode(Policy.Scope.self, forKey: .scope)
        expectedRevision = try c.decode(String.self, forKey: .expectedRevision)
        observed = try c.decode(Policy.Observed.self, forKey: .observed)
        actor = try c.decode(Policy.ActorInfo.self, forKey: .actor)
        verification = try c.decode(Policy.Verification.self, forKey: .verification)
        source = try c.decodeIfPresent(Policy.ActSource.self, forKey: .source)
        step = try c.decodeIfPresent(Policy.LiftStep.self, forKey: .step)
        occurredAt = try c.decode(String.self, forKey: .occurredAt)
        observedSignals = try c.decodeIfPresent([Policy.SignalKind].self, forKey: .observedSignals)
        adapters = try c.decodeIfPresent([Policy.ActAdapterRecord].self, forKey: .adapters)
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(requestId, forKey: .requestId)
        try c.encodeIfPresent(idempotencyKey, forKey: .idempotencyKey)
        try c.encode(action, forKey: .action)
        try c.encode(target, forKey: .target)
        try c.encode(scope, forKey: .scope)
        try c.encode(expectedRevision, forKey: .expectedRevision)
        try c.encode(observed, forKey: .observed)
        try c.encode(actor, forKey: .actor)
        try c.encode(verification, forKey: .verification)
        try c.encodeIfPresent(source, forKey: .source)
        try c.encodeIfPresent(step, forKey: .step)
        try c.encode(occurredAt, forKey: .occurredAt)
        try c.encodeIfPresent(observedSignals, forKey: .observedSignals)
        try c.encodeIfPresent(adapters, forKey: .adapters)
    }
}

extension Policy.Grant: Codable {
    private enum CodingKeys: String, CodingKey {
        case target, purpose, activity, by, scope, at, seq, requestId, legacy
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        target = try c.decode(String.self, forKey: .target)
        purpose = try c.decodeIfPresent(Policy.Purpose.self, forKey: .purpose)
        activity = try c.decodeIfPresent(Policy.Activity.self, forKey: .activity)
        by = try c.decode(Policy.GrantBy.self, forKey: .by)
        scope = try c.decode(Policy.Scope.self, forKey: .scope)
        at = try c.decode(String.self, forKey: .at)
        seq = try c.decode(Int.self, forKey: .seq)
        requestId = try c.decode(String.self, forKey: .requestId)
        legacy = try c.decodeIfPresent(Bool.self, forKey: .legacy)
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(target, forKey: .target)
        try c.encodeIfPresent(purpose, forKey: .purpose)
        try c.encodeIfPresent(activity, forKey: .activity)
        try c.encode(by, forKey: .by)
        try c.encode(scope, forKey: .scope)
        try c.encode(at, forKey: .at)
        try c.encode(seq, forKey: .seq)
        try c.encode(requestId, forKey: .requestId)
        try c.encodeIfPresent(legacy, forKey: .legacy)
    }
}

extension Policy.Refusal: Codable {
    private enum CodingKeys: String, CodingKey {
        case target, purpose, activity, scope, at, seq, requestId, migrated
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        target = try c.decode(String.self, forKey: .target)
        purpose = try c.decodeIfPresent(Policy.Purpose.self, forKey: .purpose)
        activity = try c.decodeIfPresent(Policy.Activity.self, forKey: .activity)
        scope = try c.decode(Policy.Scope.self, forKey: .scope)
        at = try c.decode(String.self, forKey: .at)
        seq = try c.decode(Int.self, forKey: .seq)
        requestId = try c.decode(String.self, forKey: .requestId)
        migrated = try c.decodeIfPresent(Bool.self, forKey: .migrated)
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(target, forKey: .target)
        try c.encodeIfPresent(purpose, forKey: .purpose)
        try c.encodeIfPresent(activity, forKey: .activity)
        try c.encode(scope, forKey: .scope)
        try c.encode(at, forKey: .at)
        try c.encode(seq, forKey: .seq)
        try c.encode(requestId, forKey: .requestId)
        try c.encodeIfPresent(migrated, forKey: .migrated)
    }
}

extension Policy.SignalRestriction: Codable {
    private enum CodingKeys: String, CodingKey {
        case signal, activity, right, scope, firstSeenAt, seq, requestId
        case optedBackInAt, optedBackInRevision, absentAfterOptBackIn
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        signal = try c.decode(Policy.SignalKind.self, forKey: .signal)
        activity = try c.decode(Policy.Activity.self, forKey: .activity)
        right = try c.decode(String.self, forKey: .right)
        scope = try c.decode(Policy.Scope.self, forKey: .scope)
        firstSeenAt = try c.decode(String.self, forKey: .firstSeenAt)
        seq = try c.decode(Int.self, forKey: .seq)
        requestId = try c.decode(String.self, forKey: .requestId)
        optedBackInAt = try c.decodeIfPresent(String.self, forKey: .optedBackInAt)
        optedBackInRevision = try c.decodeIfPresent(String.self, forKey: .optedBackInRevision)
        absentAfterOptBackIn = try c.decodeIfPresent(Bool.self, forKey: .absentAfterOptBackIn)
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(signal, forKey: .signal)
        try c.encode(activity, forKey: .activity)
        try c.encode(right, forKey: .right)
        try c.encode(scope, forKey: .scope)
        try c.encode(firstSeenAt, forKey: .firstSeenAt)
        try c.encode(seq, forKey: .seq)
        try c.encode(requestId, forKey: .requestId)
        try c.encodeIfPresent(optedBackInAt, forKey: .optedBackInAt)
        try c.encodeIfPresent(optedBackInRevision, forKey: .optedBackInRevision)
        try c.encodeIfPresent(absentAfterOptBackIn, forKey: .absentAfterOptBackIn)
    }
}

extension Policy.PendingOptBackIn: Codable {
    private enum CodingKeys: String, CodingKey {
        case right, scope, requestId, at, resultingRevision
        case expectedSeq, observedSeq, observedPending, actor, authority
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        right = try c.decode(String.self, forKey: .right)
        scope = try c.decode(Policy.Scope.self, forKey: .scope)
        requestId = try c.decode(String.self, forKey: .requestId)
        at = try c.decode(String.self, forKey: .at)
        resultingRevision = try c.decode(String.self, forKey: .resultingRevision)
        expectedSeq = try c.decode(Int?.self, forKey: .expectedSeq)
        observedSeq = try c.decode(Policy.Scoped<Int?>.self, forKey: .observedSeq)
        observedPending = try c.decode([String].self, forKey: .observedPending)
        actor = try c.decode(Policy.ActorInfo.ActorType.self, forKey: .actor)
        authority = try c.decode(String?.self, forKey: .authority)
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(right, forKey: .right)
        try c.encode(scope, forKey: .scope)
        try c.encode(requestId, forKey: .requestId)
        try c.encode(at, forKey: .at)
        try c.encode(resultingRevision, forKey: .resultingRevision)
        try c.encode(expectedSeq, forKey: .expectedSeq)
        try c.encode(observedSeq, forKey: .observedSeq)
        try c.encode(observedPending, forKey: .observedPending)
        try c.encode(actor, forKey: .actor)
        try c.encode(authority, forKey: .authority)
    }
}

extension Policy.LogEntry: Codable {
    private enum CodingKeys: String, CodingKey {
        case requestId, action, effective, reason, resultingRevision
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        requestId = try c.decode(String.self, forKey: .requestId)
        action = try c.decode(Policy.Action.self, forKey: .action)
        effective = try c.decode(Bool.self, forKey: .effective)
        reason = try c.decodeIfPresent(Policy.IneffectiveReason.self, forKey: .reason)
        resultingRevision = try c.decode(String.self, forKey: .resultingRevision)
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(requestId, forKey: .requestId)
        try c.encode(action, forKey: .action)
        try c.encode(effective, forKey: .effective)
        try c.encodeIfPresent(reason, forKey: .reason)
        try c.encode(resultingRevision, forKey: .resultingRevision)
    }
}

extension Policy.Transition: Codable {
    private enum CodingKeys: String, CodingKey {
        case state, effective, reason, receiptBindings
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        state = try c.decode(Policy.SessionState.self, forKey: .state)
        effective = try c.decode(Bool.self, forKey: .effective)
        reason = try c.decodeIfPresent(Policy.IneffectiveReason.self, forKey: .reason)
        receiptBindings = try c.decodeIfPresent([Policy.SignalTargetBinding].self, forKey: .receiptBindings)
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(state, forKey: .state)
        try c.encode(effective, forKey: .effective)
        try c.encodeIfPresent(reason, forKey: .reason)
        try c.encodeIfPresent(receiptBindings, forKey: .receiptBindings)
    }
}
