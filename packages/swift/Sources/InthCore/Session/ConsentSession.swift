import Foundation

// MARK: - Consent Session (Port of packages/sdk/core/src/session/session.ts)

/// Native consent session: fetches resolved policies (`/v1/consent/init`),
/// restores subject state (`/v1/consent/state`), builds the mirror (server
/// state + unacknowledged acts), evaluates gates synchronously, and delivers
/// commands durably via `SessionOutbox` to `/v1/consent/commands`.
@_spi(InthInternal) public final class ConsentSession: @unchecked Sendable {
    static let maxBodyRetries = 1
    static let maxStaleViewRetries = 2
    static let terminalBatchStatuses: Set<Int> = [400, 401, 404, 409, 413, 422]
    static let settingsLinkNotice = "core:settings-link"
    static let previewUUID = "00000000-0000-0000-0000-000000000000"

    // MARK: - Internal State

    struct LiftMemory: Sendable {
        var requestId: String
        var at: Int64
        var scope: Policy.Scope
        var actor: Policy.ActorInfo.ActorType
        var authority: String?
        var observed: Policy.Observed
        var resultingRevision: String?
    }

    struct PressedView: Equatable, Sendable {
        let policy: String?
        let templateSet: String?
        let language: String?
        let account: String?
        let resets: Int
        let subjectId: String
    }

    struct DraftView: Sendable {
        let env: Policy.Envelope
        let expectedRevision: String
        let observed: Policy.Observed
    }

    struct SubmittedDraft: Sendable {
        var draft: SessionActDraft
        var view: DraftView?
    }

    struct ViewCheck: Sendable {
        let capture: SessionCapture
        let drafts: [SessionActDraft]?
    }

    struct BuildContext: Sendable {
        var actor: Policy.ActorInfo
        var scope: Policy.Scope
        var source: Policy.ActSource
        var env: Policy.Envelope?
        var pressed: Policy.Control?
        var surface: Policy.ControlLayer?
        var notice: Policy.ControlNotice?
        var actionAtMs: Int64?
        var expectedRevision: String?
        var observed: Policy.Observed?
        var requestId: String?
        var expiresAt: Int64?
        var stepOnePending: (@Sendable () -> Bool)?
        var explicitNotExpanding: [SubmittedDraft]? = nil
        var views: [ViewCheck] = []
        /// GPC as read when the act was built: its `observedSignals` capture.
        var gpc: Bool = false
        /// GPC read once for a press, so its size check, its signal act and the acts it builds
        /// all use one reading. `nil` reads it when building.
        var gpcSampled: Bool? = nil
        /// Set for a press, save or dismiss, whose committed decisions are reported
        /// to ``observeChoices(_:)``. Web's `choiceMeta`.
        var choiceMeta: ChoiceCommitMeta? = nil
        /// Collects what ``enqueue(drafts:ctx:)`` queued while `choiceMeta` is set.
        var committed: CommittedActCollector? = nil
    }

    /// The clear, the reset and the subject a request was made under. Its
    /// answer applies only while all three still hold: a `clear()`, a reset or
    /// a subject rotation since then supersedes it.
    struct SessionEpoch: Equatable, Sendable {
        let clearGen: Int
        let resets: Int
        let subjectId: String
    }

    struct InFlightBatch: Sendable {
        let batch: [QueuedAct]
        let bodyHash: String?
        let clearGen: Int
        let identity: String?
        let request: SessionCommandBatch
        let resets: Int

        var epoch: SessionEpoch {
            SessionEpoch(clearGen: clearGen, resets: resets, subjectId: request.subjectId)
        }
    }

    struct SendErrorLoop {
        var staleRetries: Int = 0
        var subjectRotations: Int = 0
        var tokenRefreshes: Int = 0
    }

    let lock = Lock()
    let options: SessionOptions
    let clock: SessionClock
    let outbox: SessionOutbox
    let recordKey: String
    let cachedInitKey: String
    let envelopePrefix: String
    let receiptPrefix: String
    let experimentKey: String
    let experimentAssignment: SessionExperimentAssignment?
    let experimentTheme: SessionExperimentArmTheme?

    // Core mutable state (guarded by `lock` for sync reads/writes)
    /// The lifecycle (`SessionPhase`). Send to it only while holding `lock`;
    /// its `onEnter` runs under that lock and never takes it.
    var phaseMachine: StateMachine<SessionPhase, SessionPhase.Event>!
    /// The work of the current phase: start-up's in `starting`, the first
    /// `/state` retries in `ready`. Set by the machine, read under `lock`.
    var phaseScope: StateScope?
    /// The running start-up, which a second `start()` waits for.
    var startUpTask: Task<Void, Never>?
    /// The pending retry of a first `/state` read that failed (tests await it).
    var firstStateRetryTask: Task<Void, Never>?
    /// The timer that sends again once the soonest act waiting on backoff falls
    /// due, and that instant on the session clock. Read and set under `lock`.
    var retryTimer: (at: Int64, cancel: @Sendable () -> Void)?
    /// The send the retry timer started (tests await it).
    var retryFlushTask: Task<Void, Never>?
    /// `/state` requests in flight.
    var statePending: Int = 0
    /// A signal act was queued that no flush has picked up yet. See `flushQueuedSignals()`.
    var signalFlushWanted = false
    /// Serializes code-vendor refusal saves and clears. Taken before `lock`, never under it.
    let codeVendorWriteLock = Lock()
    var subjectId: String = ""
    var minted: Bool = false
    var serverDiscarded: Bool = false
    var identityToken: String?
    var account: String?
    var age: Policy.AgeInput
    var language: String?
    var country: String?
    var region: String?
    var view: SessionPolicyView?
    var deviceState: SessionWireState?
    var personState: SessionWireState?
    var server: SessionWireState?
    var stateConfirmed: Bool = true
    var awaiting: Set<Policy.Scope> = []
    var mirror: Policy.SessionState = Policy.initialState()
    var mirrorPending: [String] = []
    var gates: [String: SessionGateResult] = [:]
    var gateInput: SessionGateInput?
    var envelopes: [Policy.Scope: Policy.Envelope] = [:]
    /// The consent-choice purposes, from ``SessionOptions/choicePurposes`` until
    /// ``setChoicePurposes(_:)`` replaces them.
    var choicePurposes: [Policy.Purpose]?
    var envelopeObserved: [String: Policy.Observed] = [:]
    var deliveredNotices: [String: String] = [:]
    var routes: Set<String> = []
    var bodies: [String: Policy.Envelope] = [:]
    var sentBodies: Set<String> = []
    var alone: Set<String> = []
    var resulting: [String: String] = [:]
    var events: [String: String] = [:]
    var receipts: [String: String] = [:]
    var actReceipts: [String: String] = [:]
    var lifts: [String: LiftMemory] = [:]
    var cancelledOptBackIns: [String: Int64] = [:]
    var localEffective: [String: Bool] = [:]
    var draft: [(id: String, value: Bool)] = []
    var record: StoredStateV4 = .empty()
    var legacyDecisions: [String: StoredDecisionV4] = [:]
    var importRestrictions: [Policy.Act] = []
    var legacyImported: Bool = false
    var resolvedLegacyInput: LegacyConsentImportInput?
    var clearGen: Int = 0
    var stateGen: Int = 0
    var personGen: Int = 0
    var resets: Int = 0
    var staleRejections: Int = 0
    var dismissed: SessionDismissal?
    var knownPersonUnavailable: Bool = false
    /// Whether an act that could not be stored is refused (``refuseUnstoredActs()``).
    var refusesUnstoredActs = false
    /// Whether this session already sent the old Swift SDK's queued deliveries.
    var legacyDeliveriesTried = false
    var stateSeq: Int = 0
    var initSeq: Int = 0
    var lastInitQuery: SessionInitQuery?
    /// The send loop: one pass at a time (`flush()`).
    var sender: SenderState = .idle
    var listeners: [UUID: @Sendable (SessionView) -> Void] = [:]
    var choiceListeners: [UUID: @Sendable (SessionCommittedChoice) -> Void] = [:]
    /// How many submissions queued acts. Each one's listeners run before the next can start.
    var commitSeq = 0
    /// ``commitSeq`` now.
    var currentCommitSeq: Int { lock.withLock { commitSeq } }
    /// Code-declared vendors switched off on this device, sorted. Web's `refusedServices`.
    var refusedServices: [String] = []
    var identityTokenExpiredHandler: (@Sendable () async throws -> String?)?
    var experimentReported: Set<String> = []
    var experimentStored: Bool = false
    var experimentImpressionWarned: Bool = false
    var pendingImpressionTasks: [Task<Void, Never>] = []

    // MARK: - Init

    public init(_ options: SessionOptions = SessionOptions()) {
        self.options = options
        self.clock = options.clock
        self.choicePurposes = options.choicePurposes.map(Self.canonicalChoicePurposes)
        self.age = options.initialAge
        self.language = options.initialLanguage
        self.country = options.initialCountry
        self.region = options.initialRegion
        self.identityTokenExpiredHandler = options.onIdentityTokenExpired
        if let initialToken = options.identityToken, !initialToken.isEmpty {
            self.identityToken = initialToken
            self.account = SessionIdentity.accountOf(initialToken)
        }
        let isTest = options.testContext != nil
        self.recordKey = isTest ? SessionStorageKey.testRecordV4 : SessionStorageKey.recordV4
        self.cachedInitKey = isTest ? SessionStorageKey.testCachedInit : SessionStorageKey.cachedInit
        self.envelopePrefix = isTest ? SessionStorageKey.testEnvelopePrefix : SessionStorageKey.envelopePrefix
        self.receiptPrefix = isTest ? SessionStorageKey.testReceiptPrefix : SessionStorageKey.receiptPrefix
        self.experimentKey = isTest ? SessionStorageKey.testExperiment : SessionStorageKey.experiment
        let outboxKey = isTest ? SessionStorageKey.testOutboxV2 : SessionStorageKey.outboxV2
        self.outbox = SessionOutbox(store: options.store, key: outboxKey)
        self.clearGen = outbox.clearGen

        if let experiment = options.experiment {
            do {
                try experiment.validate()
                let assignment = SessionExperimentEngine.assign(
                    experiment,
                    store: options.store,
                    storageKey: self.experimentKey,
                    random: options.random
                )
                self.experimentAssignment = assignment
                self.experimentTheme = SessionExperimentEngine.themeFor(experiment, assignment: assignment)
            } catch {
                self.experimentAssignment = nil
                self.experimentTheme = nil
                options.onDiagnostic?("experiment-invalid", String(describing: error))
            }
        } else {
            self.experimentAssignment = nil
            self.experimentTheme = nil
        }

        phaseMachine = StateMachine(
            initial: SessionPhase.initial,
            transition: SessionPhase.transition,
            scheduler: options.scheduler,
            onEnter: { [weak self] phase, scope in self?.enterPhaseLocked(phase, scope: scope) }
        )

        restoreRecordOnInit()
        restoreRefusedServicesOnInit()
        if options.hydrateCachedInit {
            restoreCachedInitOnInit()
        }
    }

    // MARK: - Public Read Properties

    public var currentStatus: SessionStatus { lock.withLock { status } }
    public var currentSubjectId: String { lock.withLock { subjectId } }
    public var currentPolicy: Policy.ResolvedPolicy? { lock.withLock { view?.policy } }
    public var currentView: SessionPolicyView? { lock.withLock { view } }
    public var currentState: Policy.SessionState { lock.withLock { mirror } }
    public var currentRecord: StoredStateV4 { lock.withLock { record } }
    public var currentGates: [String: SessionGateResult] { lock.withLock { gates } }
    public var currentGateInput: SessionGateInput? { lock.withLock { gateInput } }
    public var currentAdapters: [Policy.ResolvedAdapter] { lock.withLock { view?.adapters ?? [] } }
    public var currentStaleRejections: Int { lock.withLock { staleRejections } }
    public var currentOutbox: SessionOutbox { outbox }
    /// The assigned experiment arm for this session, or `nil` when no experiment is running.
    public var currentExperiment: SessionExperimentAssignment? { experimentAssignment }
    /// Theme overrides of the assigned experiment arm, or `nil` for `"control"` or no experiment.
    public var currentExperimentTheme: SessionExperimentArmTheme? { experimentTheme }

    public func currentAdapterRecords(scope: Policy.Scope = .device) -> [Policy.AdapterKind: Policy.StoredAdapterRecord] {
        lock.withLock { mirror.adapters[scope] }
    }

    public var currentFirstLayer: Policy.FirstLayer {
        lock.withLock { computeFirstLayerLocked() }
    }

    public var currentEnvelope: Policy.Envelope? {
        lock.withLock {
            guard !ageHeldLocked() else { return nil }
            return envelopeForLocked(scope: .device)
        }
    }

    public func envelope(for scope: Policy.Scope = .device) -> Policy.Envelope? {
        lock.withLock {
            guard !ageHeldLocked() else { return nil }
            return envelopeForLocked(scope: scope)
        }
    }

    public var currentDismissed: SessionDismissal? {
        lock.withLock {
            guard let dismissed, dismissed.policy == view?.policy.hash else { return nil }
            return dismissed
        }
    }

    public var currentPendingLifts: [SessionPendingOptBackIn] {
        lock.withLock {
            let device = pendingOptBackInsLocked(scope: .device)
            guard identityToken != nil else { return device }
            return device + pendingOptBackInsLocked(scope: .knownPerson)
        }
    }

    public func pendingOptBackIns(for scope: Policy.Scope = .device) -> [SessionPendingOptBackIn] {
        lock.withLock { pendingOptBackInsLocked(scope: scope) }
    }

    public var currentSessionView: SessionView {
        lock.withLock { sessionViewLocked() }
    }

    // MARK: - Subscriptions

    @discardableResult
    public func subscribe(_ listener: @escaping @Sendable (SessionView) -> Void) -> @Sendable () -> Void {
        let token = UUID()
        lock.withLock {
            listeners[token] = listener
        }
        return { [weak self] in
            self?.lock.withLock {
                _ = self?.listeners.removeValue(forKey: token)
            }
        }
    }

    /// Ends the session: nothing new is applied, stored or published, and no
    /// timer runs. The person's acts already in the outbox are still sent.
    public func dispose() {
        lock.withLock {
            phaseMachine.send(.dispose)
            cancelRetryLocked()
            listeners.removeAll()
            choiceListeners.removeAll()
        }
    }

    // MARK: - Synchronous Gate Reads

    public func gate(_ target: SessionHasTarget) -> SessionGateResult {
        gate(key: target.operationKey)
    }

    public func gate(key: String) -> SessionGateResult {
        lock.withLock {
            if let existing = gates[key] {
                return existing
            }
            return SessionGateResult(
                open: false,
                reasons: [.engine(.unknownOperation(operation: key))],
                nextChangeAt: nil
            )
        }
    }

    public func has(_ target: SessionHasTarget) -> Bool {
        lock.withLock {
            guard view != nil, !ageHeldLocked() else { return false }
            let key = target.operationKey
            if let gate = gates[key] { return gate.open }
            return codeDeclaredGateLocked(target) ?? false
        }
    }

    public func allows(_ activity: Policy.Activity, scope: Policy.Scope = .device) -> Bool {
        lock.withLock {
            guard let policy = view?.policy, !ageHeldLocked(), !policiesUnconfigured else {
                return false
            }
            return PolicyGateEngine.allows(activity, input: gateInputLocked(policy: policy, scope: scope))
        }
    }

    // MARK: - Wording Slots

    public func slotText(_ slot: String) -> SessionSlotText? {
        lock.withLock { () -> SessionSlotText? in
            guard let row = view?.wording.slots.first(where: { $0.slot == slot }) else {
                return nil
            }
            return SessionSlotText(text: row.text, locked: row.locked, lang: row.lang)
        }
    }

    // MARK: - Draft & Delivery

    public func set(_ controlId: String, value: Bool) {
        lock.withLock {
            if let idx = draft.firstIndex(where: { $0.id == controlId }) {
                draft[idx] = (controlId, value)
            } else {
                draft.append((controlId, value))
            }
        }
    }

    public func clearDraft() {
        lock.withLock { draft.removeAll() }
    }

    /// Records that `target` was shown. Only a first delivery recomputes: a
    /// repeat neither writes the record nor notifies listeners, so a view that
    /// marks what it draws cannot feed itself.
    public func markDelivered(_ target: String) {
        let changed: Bool = lock.withLock {
            let at = clock.now()
            if target.hasPrefix("notice:") {
                guard deliveredNotices[target] == nil else { return false }
                deliveredNotices[target] = at
                return true
            }
            if target.hasPrefix("operation:") {
                return routes.insert(String(target.dropFirst("operation:".count))).inserted
            }
            var added = false
            for notice in view?.policy.notices ?? [] where notice.id == target && deliveredNotices[notice.version] == nil {
                deliveredNotices[notice.version] = at
                added = true
            }
            return added
        }
        guard changed else { return }
        recompute()
    }

    // MARK: - Capture

    public func capture(
        actor: Policy.ActorInfo = Policy.ActorInfo(type: .subject),
        scope: Policy.Scope = .device
    ) -> SessionCapture? {
        lock.withLock { captureLocked(actor: actor, scope: scope) }
    }

    // MARK: - Lifecycle: Start, Refresh, Age, Language, Identify, Clear

    /// Starts the session. A call while start-up runs waits for it instead of
    /// running it twice. A call after start-up ended runs it again; one during
    /// a refresh or after `dispose()` does nothing.
    public func start() async {
        let task: Task<Void, Never>? = lock.withLock {
            switch phase.state {
            case .idle, .startFailed, .ready, .failed:
                phaseMachine.send(.start)
                guard let scope = phaseScope else { return nil }
                let plan = planStartUpLocked()
                let task = Task { await self.runStartUp(scope: scope, plan: plan) }
                startUpTask = task
                return task
            case .starting:
                return startUpTask
            case .refreshing, .disposed:
                return nil
            }
        }
        await task?.value
    }

    struct StartUpPlan: Sendable {
        let withoutMirror: Bool
        let fetchesState: Bool
        let stateScope: Policy.Scope
    }

    /// What start-up reads; marks the scopes whose `/state` answer it awaits.
    private func planStartUpLocked() -> StartUpPlan {
        let noMirror = record.server == nil
        let hasLegacy = resolvedLegacyInput != nil && !legacyImported
        let knownWithoutMirror = noMirror && (
            options.subjectId != nil || hasLegacy || (!minted && serverDiscarded)
        )
        let initialDeviceFetch = knownWithoutMirror && options.transport != nil
        let initialPersonFetch = options.transport != nil && identityToken != nil && !knownPersonUnavailable
        if initialDeviceFetch {
            awaiting.insert(.device)
            stateConfirmed = false
        }
        if initialPersonFetch {
            awaiting.insert(.knownPerson)
        }
        return StartUpPlan(
            withoutMirror: noMirror,
            fetchesState: initialDeviceFetch || initialPersonFetch,
            stateScope: initialPersonFetch ? .knownPerson : .device
        )
    }

    /// Start-up, owned by the `starting` phase: once that phase ends (a 404,
    /// or `dispose()`), what is still in flight stops here and applies nothing
    /// more.
    private func runStartUp(scope: StateScope, plan: StartUpPlan) async {
        let active = { [self] in lock.withLock { scope.isActive } }
        async let stateTask: Void = {
            if plan.fetchesState {
                await self.fetchState(scope: plan.stateScope)
            }
        }()

        do {
            try await runInit()
            try await initForCurrentInputs()
        } catch {
            _ = await stateTask
            if active() {
                reportInitFailure(error)
                // Ends start-up; a 404 has already ended it. A cached view keeps
                // answering (see `status`), and the next refresh runs start-up again.
                lock.withLock {
                    if scope.isActive { phaseMachine.send(.startFailed) }
                }
            }
            recompute()
            return
        }
        guard active() else {
            _ = await stateTask
            recompute()
            return
        }

        // One-time legacy import from pre-v4 storage (runs once per subject).
        applyLegacyImportIfNeeded(withoutMirror: plan.withoutMirror)
        recompute()

        await stateTask
        if plan.fetchesState {
            let needsDeviceFallback: Bool = lock.withLock {
                scope.isActive && awaiting.contains(.device) && identityToken == nil
            }
            if needsDeviceFallback {
                await fetchState(scope: .device)
            }
            if active() {
                do {
                    // An input the app changed while `/state` was pending: no refresh ran for it.
                    try await initForCurrentInputs()
                } catch {
                    if active() { reportInitFailure(error) }
                }
            }
            guard active() else {
                recompute()
                return
            }
            recompute()
        }

        // A listener of the recompute above can change the language or territory while
        // start-up is pending, which stores it without a refresh. Start-up ends only on a view
        // that answers the current inputs.
        var started = false
        for round in 0 ..< 4 {
            let outcome: (active: Bool, current: Bool) = lock.withLock {
                guard scope.isActive else { return (false, true) }
                let current = round == 3 || lastInitQuery.map { initQueryLocked() == $0 } ?? true
                if current {
                    // Writer rule (§3.9): decide on `signal.applied` once the mirror holds the server's
                    // bindings. While `/state` is still awaited, the retry or its fallback queues it.
                    if awaiting.isEmpty { queueSignalsLocked() }
                    phaseMachine.send(.started)
                }
                return (true, current)
            }
            if !outcome.active { break }
            if outcome.current {
                started = true
                break
            }
            do {
                try await initForCurrentInputs()
            } catch {
                if active() { reportInitFailure(error) }
            }
            recompute()
        }
        recompute()
        guard started else { return }

        await sendLegacyDeliveriesOnce()
        if options.autoFlush, !lock.withLock({ disposed }), !openActsForOwnStream().isEmpty {
            await flush()
        }
    }

    /// Sends the saves the old Swift SDK queued and never delivered, once, then deletes
    /// them. Each body goes out unchanged: its idempotency key lets the backend record it
    /// once. A body the backend has not taken for good stays for the next launch: one the
    /// backend could not take yet, and a withdrawal even when refused, as the old SDK kept it.
    private func sendLegacyDeliveriesOnce() async {
        guard let store = options.store, let transport = options.transport, !options.dryRun else { return }
        let first: Bool = lock.withLock {
            guard !legacyDeliveriesTried, !disposed else { return false }
            legacyDeliveriesTried = true
            return true
        }
        guard first, let deliveries = SessionLegacyImport.readLegacyDeliveries(store) else { return }
        var kept: [SessionLegacyImport.LegacyDelivery] = []
        for (index, delivery) in deliveries.enumerated() {
            do {
                try await transport.sendLegacyRecord(delivery.body)
            } catch let error as SessionRequestError where SessionLegacyImport.refusesLegacyDeliveryForGood(error) {
                diagnostic("legacy-record-refused", nil)
                if SessionLegacyImport.isLegacyWithdrawal(delivery.body) { kept.append(delivery) }
            } catch is SessionLegacyRecordUnsupportedError {
                break
            } catch {
                // Not taken yet: this one and the rest wait for the next launch.
                kept += deliveries[index...]
                break
            }
        }
        SessionLegacyImport.removeLegacyDeliveries(store, keeping: kept)
    }

    private enum RefreshPlan {
        case none
        case startUp
        case initOnly
    }

    /// Re-runs `/init`; while the session is failed, its gates stay held until
    /// `/init` answers. After a start-up that failed, runs start-up again:
    /// `/init` alone would skip the `/state` read, the legacy import and the
    /// first flush.
    public func refresh() async {
        let plan: RefreshPlan = lock.withLock {
            switch phase.state {
            case .startFailed:
                return .startUp
            case .ready, .refreshing, .failed:
                phaseMachine.send(.refresh)
                return .initOnly
            case .idle, .starting, .disposed:
                return .none
            }
        }
        switch plan {
        case .none:
            return
        case .startUp:
            await start()
            return
        case .initOnly:
            break
        }
        recompute(persist: false)

        do {
            // A later refresh owns the status; after `dispose()` nothing does.
            guard try await runInit() else { return }
            try await initForCurrentInputs()
        } catch {
            if let reqErr = error as? SessionRequestError, reqErr.status == 404 {
                markPoliciesUnconfigured(reqErr.description)
            } else {
                diagnostic("init-failed", String(describing: error))
                lock.withLock { phaseMachine.send(.refreshFailed) }
            }
            recompute()
            return
        }

        lock.withLock {
            if awaiting.isEmpty {
                // A binding the new policy requires applies before the view is published (§3.9).
                queueSignalsLocked()
            }
            phaseMachine.send(.refreshed)
        }
        recompute()
    }

    /// Replaces the consent-choice purposes and recomputes the envelope.
    ///
    /// `setChoicePurposes` in `packages/sdk/core/src/session/session.ts`. `nil` stops
    /// narrowing; a list narrows a category-only policy to it, `necessary` always
    /// included. An unchanged list does nothing.
    public func setChoicePurposes(_ purposes: [Policy.Purpose]?) {
        let next = purposes.map(Self.canonicalChoicePurposes)
        let changed = lock.withLock { () -> Bool in
            guard choicePurposes != next else { return false }
            choicePurposes = next
            envelopes.removeAll()
            envelopeObserved.removeAll()
            return true
        }
        if changed { recompute(persist: false) }
    }

    /// `necessary` plus `purposes`, deduplicated and sorted, as `canonicalChoicePurposes`
    /// in `packages/sdk/core/src/session/choice-purposes.model.ts`.
    static func canonicalChoicePurposes(_ purposes: [Policy.Purpose]) -> [Policy.Purpose] {
        Set(purposes + [.necessary]).sorted { $0.rawValue < $1.rawValue }
    }

    public func setAge(_ newAge: Policy.AgeInput) async throws {
        if case let .range(range) = newAge, !SessionAge.isValidRange(range) {
            throw SessionInvalidAgeError()
        }
        let isPending = lock.withLock { () -> Bool in
            age = newAge
            return status == .pending
        }
        if isPending {
            recompute()
        } else {
            await refresh()
        }
    }

    public func setLanguage(_ tag: String?) async {
        let isPending = lock.withLock { () -> Bool in
            language = tag
            return status == .pending
        }
        if !isPending {
            await refresh()
        }
    }

    /// Sets the country and region overrides `/init` sends, then fetches `/init`
    /// again unless start-up has not asked yet. `refresh: false` only stores them,
    /// for a caller that fetches next anyway.
    public func setTerritory(country: String?, region: String?, refresh: Bool = true) async {
        let isPending = lock.withLock { () -> Bool in
            self.country = country
            self.region = region
            return status == .pending
        }
        if refresh, !isPending {
            await self.refresh()
        }
    }

    public func identify(_ token: String) async {
        if token.isEmpty {
            let hadIdentity: Bool = lock.withLock {
                guard identityToken != nil || personState != nil else { return false }
                clearIdentityStateLocked()
                return true
            }
            if hadIdentity { recompute() }
            return
        }
        let needsFetch = prepareIdentifySync(token)
        guard needsFetch else { return }
        recompute()
        await fetchState(scope: .knownPerson)
    }

    /// Synchronously records `token` on the session. Returns `true` when the session
    /// has already started and the caller should follow up with `/v1/consent/state`;
    /// returns `false` when called before `start()` (remembered and applied at start).
    func prepareIdentifySync(_ token: String) -> Bool {
        lock.withLock { () -> Bool in
            if policiesUnconfigured { return false }
            if knownPersonUnavailable {
                diagnostic("known-person-not-available", nil)
                return false
            }
            let nextAccount = SessionIdentity.accountOf(token)
            if nextAccount != account, let existingPerson = personState {
                personState = SessionWireState(revision: existingPerson.revision)
                refreshServerLocked()
            }
            identityToken = token
            account = nextAccount
            // Before start(), start-up reads it.
            guard phase.state != .idle else {
                return false
            }
            awaiting.insert(.knownPerson)
            return true
        }
    }

    func fetchStateAfterIdentify() async {
        recompute()
        await fetchState(scope: .knownPerson)
    }

    public func signOut() {
        let hadIdentity: Bool = lock.withLock {
            guard identityToken != nil || personState != nil else { return false }
            clearIdentityStateLocked()
            return true
        }
        if hadIdentity { recompute() }
    }

    /// Updates the handler called once when `/v1/consent/state` or `/v1/consent/commands`
    /// returns HTTP 401 (`identity_token_invalid`).
    public func setOnIdentityTokenExpired(_ handler: (@Sendable () async throws -> String?)?) {
        lock.withLock {
            identityTokenExpiredHandler = handler
        }
    }

    func isIdentityTokenError(_ error: Error) -> SessionRequestError? {
        guard let reqErr = error as? SessionRequestError,
              reqErr.status == 401,
              reqErr.code == "identity_token_invalid"
                  || reqErr.code == "identity_token_required"
                  || reqErr.code == nil
        else { return nil }
        return reqErr
    }

    func tryRefreshIdentityToken(failedToken: String?) async -> String? {
        let handler: (@Sendable () async throws -> String?)? = lock.withLock {
            guard let failedToken, !disposed, identityToken == failedToken else { return nil }
            return identityTokenExpiredHandler
        }
        guard let handler else { return nil }
        let refreshed: String?
        do {
            refreshed = try await handler()
        } catch {
            diagnostic("identity-token-refresh-failed", String(describing: error))
            return nil
        }
        return lock.withLock { () -> String? in
            guard !disposed,
                  identityToken == failedToken,
                  let next = refreshed,
                  !next.isEmpty
            else {
                return nil
            }
            let nextAccount = SessionIdentity.accountOf(next)
            if nextAccount != account, let existingPerson = personState {
                personState = SessionWireState(revision: existingPerson.revision)
                refreshServerLocked()
            }
            identityToken = next
            account = nextAccount
            return next
        }
    }

    func failIdentityTokenLocked(_ error: SessionRequestError) {
        clearIdentityStateLocked()
        diagnostic("identity-token-invalid", error.description)
    }

    func markKnownPersonUnavailableLocked(_ error: SessionRequestError) {
        knownPersonUnavailable = true
        clearIdentityStateLocked()
        diagnostic("known-person-not-available", error.description)
    }

    func clearIdentityStateLocked() {
        stateSeq += 1
        identityToken = nil
        account = nil
        personState = nil
        personGen = 0
        awaiting.remove(.knownPerson)
        for (key, memory) in lifts where memory.scope == .knownPerson {
            lifts.removeValue(forKey: key)
        }
        refreshServerLocked()
    }

    public func clear() async {
        clearSync()
    }

    func clearSync() {
        let cleanup: (subjectId: String, receiptKeys: [String], envelopeHashes: [String]) = lock.withLock {
            let prevSubject = subjectId
            var receiptKeySet = Set(record.receiptKeys ?? [])
            for key in actReceipts.keys {
                receiptKeySet.insert(key)
            }
            let existingActs = outbox.all()
            let hadActs = !existingActs.isEmpty
            var bodyHashes = Set(bodies.keys)
            for act in existingActs {
                if let hash = act.envelopeHash {
                    bodyHashes.insert(hash)
                }
            }
            let newGen = outbox.clear()
            resetSessionLocked(newClearGen: newGen, hadActs: hadActs)
            let stream = ownStreamLocked()
            stateGen = max(stateGen, outbox.gen(stream: stream), outbox.clearedGen(stream: stream))
            personGen = max(personGen, stateGen)
            return (prevSubject, Array(receiptKeySet), Array(bodyHashes))
        }
        clearRefusedServices()
        if let store = options.store {
            _ = store.set(nil, for: recordKey)
            _ = store.set(nil, for: cachedInitKey)
            _ = store.set(nil, for: cachedInitTerritoryKey)
            for key in cleanup.receiptKeys {
                _ = store.set(nil, for: "\(receiptPrefix)\(cleanup.subjectId).\(key)")
            }
            for hash in cleanup.envelopeHashes {
                _ = store.set(nil, for: "\(envelopePrefix)\(hash)")
            }
            // The old Swift SDK's records: without the v4 record's migration mark, a relaunch
            // would import them again under the subject this reset retired. The withdrawals it
            // still owes the backend stay for a later launch to send.
            SessionLegacyImport.keepOwedWithdrawalsOnReset(store)
            for key in [StorageKey.snapshot, StorageKey.subject] {
                _ = store.set(nil, for: key)
            }
        }
        recompute(persist: false)
    }

    // MARK: - Interactive Actions: Press, Save, Confirm, Cancel, Dismiss, Acknowledge

    public func press(
        _ controlId: String,
        options pressOptions: SessionPressOptions = SessionPressOptions(),
        actor: Policy.ActorInfo = Policy.ActorInfo(type: .subject),
        scope: Policy.Scope = .device
    ) async -> SessionPressResult {
        enum Prep {
            case fail(SessionPressFailure)
            case ready(
                policy: Policy.ResolvedPolicy,
                env: Policy.Envelope,
                control: Policy.Control,
                base: BuildContext
            )
        }

        let prep: Prep = lock.withLock {
            guard let policy = view?.policy, let current = envelopeForLocked(scope: scope) else {
                return .fail(.policyPending)
            }
            let revision = server?.revision ?? SessionWire.rootRevision
            if let viewRev = pressOptions.viewRevision, viewRev != revision {
                return .fail(.staleView)
            }
            var capturedObserved: Policy.Observed?
            if let captured = pressOptions.view {
                guard let resolved = observedOfCaptureLocked(captured) else {
                    return .fail(.staleView)
                }
                capturedObserved = resolved
            }
            let env = pressOptions.view?.envelope ?? current
            guard let control = env.controls.first(where: { $0.id == controlId }) else {
                return .fail(.notInEnvelope)
            }
            if SessionCommands.isDisabled(control) {
                return .fail(.locked)
            }
            var base = BuildContext(
                actor: actor,
                scope: scope,
                source: pressOptions.source,
                env: env,
                pressed: control,
                surface: nil,
                notice: nil,
                actionAtMs: pressOptions.actionAtMs,
                expectedRevision: pressOptions.view?.expected,
                observed: capturedObserved,
                requestId: nil,
                expiresAt: nil,
                stepOnePending: nil,
                views: []
            )
            base.choiceMeta = pressChoiceMeta(control, actionAtMs: pressOptions.actionAtMs)
            if let captured = pressOptions.view {
                if control.kind == .acceptAll {
                    base.views = [ViewCheck(
                        capture: captured,
                        drafts: SessionCommands.acceptAllActs(policy, control: control)
                    )]
                } else {
                    base.views = [ViewCheck(capture: captured, drafts: nil)]
                }
            }
            return .ready(policy: policy, env: env, control: control, base: base)
        }

        switch prep {
        case let .fail(reason):
            return .failed(reason)
        case let .ready(policy, env, control, base):
            return await pressControl(
                policy: policy,
                env: env,
                control: control,
                pressOptions: pressOptions,
                actor: actor,
                base: base
            )
        }
    }

    public func save(
        _ saveOptions: SessionSaveOptions = SessionSaveOptions(),
        actor: Policy.ActorInfo = Policy.ActorInfo(type: .subject),
        scope: Policy.Scope = .device
    ) async -> SessionPressResult {
        enum PlanResult {
            case fail(SessionPressFailure)
            case ready(
                submitted: [(id: String, value: Bool)],
                drafts: [SubmittedDraft],
                ctx: BuildContext
            )
        }

        let planned: PlanResult = lock.withLock {
            guard let policy = view?.policy, let current = envelopeForLocked(scope: scope) else {
                return .fail(.policyPending)
            }
            let revision = server?.revision ?? SessionWire.rootRevision
            if let viewRev = saveOptions.viewRevision, viewRev != revision {
                return .fail(.staleView)
            }
            let submitted = saveOptions.draft ?? draft
            if let wrong = wrongSaveActorLocked(
                draft: submitted,
                current: current,
                actor: actor,
                options: saveOptions
            ) {
                return .fail(wrong)
            }
            guard let plan = planSaveLocked(
                policy: policy,
                current: current,
                submitted: submitted,
                options: saveOptions
            ) else {
                return .fail(.staleView)
            }
            let ctx = BuildContext(
                actor: actor,
                scope: scope,
                source: saveOptions.source,
                env: plan.env,
                pressed: nil,
                surface: .settings,
                notice: nil,
                actionAtMs: saveOptions.actionAtMs,
                expectedRevision: plan.expectedRevision,
                observed: plan.observed,
                requestId: nil,
                expiresAt: nil,
                stepOnePending: nil,
                explicitNotExpanding: plan.explicitNotExpanding,
                views: plan.views,
                choiceMeta: saveChoiceMetaLocked(submitted: submitted, current: current, options: saveOptions)
            )
            var drafts = plan.drafts
            if let adapters = saveOptions.adapters, !adapters.isEmpty, !drafts.isEmpty {
                drafts[drafts.count - 1].draft.adapters = adapters
            }
            return .ready(submitted: submitted, drafts: drafts, ctx: ctx)
        }

        switch planned {
        case let .fail(reason):
            return .failed(reason)
        case let .ready(submitted, drafts, ctx):
            let result = await submit(drafts: drafts, ctx: ctx)
            if result.isOK, saveOptions.draft == nil {
                lock.withLock {
                    for (id, value) in submitted {
                        if let idx = draft.firstIndex(where: { $0.id == id && $0.value == value }) {
                            draft.remove(at: idx)
                        }
                    }
                }
            }
            return result
        }
    }

    public func confirm(
        _ requestId: String,
        source: Policy.ActSource = .customUI,
        actionAtMs: Int64? = nil,
        actor: Policy.ActorInfo = Policy.ActorInfo(type: .subject),
        scope: Policy.Scope = .device
    ) async -> SessionPressResult {
        enum ConfirmPrep {
            case fail(SessionPressFailure)
            case ready(
                effectiveScope: Policy.Scope,
                env: Policy.Envelope,
                control: Policy.Control,
                right: String,
                memory: LiftMemory,
                viewed: PressedView
            )
        }

        let prep: ConfirmPrep = lock.withLock {
            let effectiveScope: Policy.Scope
            if scope == .device,
               identityToken != nil,
               !pendingOptBackInsLocked(scope: .device).contains(where: { $0.requestId == requestId }),
               pendingOptBackInsLocked(scope: .knownPerson).contains(where: { $0.requestId == requestId })
            {
                effectiveScope = .knownPerson
            } else {
                effectiveScope = scope
            }
            guard view != nil, let env = envelopeForLocked(scope: effectiveScope) else {
                return .fail(.policyPending)
            }
            guard let pending = pendingOptBackInsLocked(scope: effectiveScope).first(where: { $0.requestId == requestId }),
                  let memory = stepOneLocked(right: pending.right, scope: effectiveScope)
            else {
                return .fail(.stepExpired)
            }
            if memory.actor != actor.type || memory.authority != authorityLocked(actor: actor, scope: effectiveScope) {
                return .fail(.staleView)
            }
            guard let controlId = pending.control,
                  let control = env.controls.first(where: { $0.id == controlId })
            else {
                return .fail(.notInEnvelope)
            }
            return .ready(
                effectiveScope: effectiveScope,
                env: env,
                control: control,
                right: pending.right,
                memory: memory,
                viewed: viewAtPressLocked()
            )
        }

        switch prep {
        case let .fail(reason):
            return .failed(reason)
        case let .ready(effectiveScope, env, control, right, memory, viewed):
            let expectedRevision = await stepTwoRevision(memory: memory)
            let check: Result<[Policy.ActAdapterRecord], SessionPressFailure> = lock.withLock {
                if !stillViewedLocked(viewed) { return .failure(.staleView) }
                if stepOneLocked(right: right, scope: effectiveScope)?.requestId != requestId {
                    return .failure(.stepExpired)
                }
                return .success(heldAdapterRecordsLocked(scope: effectiveScope))
            }
            let held: [Policy.ActAdapterRecord]
            switch check {
            case let .failure(fail):
                return .failed(fail)
            case let .success(records):
                held = records
            }
            let drafts = Self.attach(SessionCommands.liftRightActs(control: control, right: right, step: .two), held)
                .map { SubmittedDraft(draft: $0, view: nil) }
            let ctx = BuildContext(
                actor: actor,
                scope: effectiveScope,
                source: source,
                env: env,
                pressed: control,
                surface: nil,
                notice: nil,
                actionAtMs: actionAtMs,
                expectedRevision: expectedRevision,
                observed: memory.observed,
                requestId: requestId,
                expiresAt: memory.at + SessionStateModel.twoStepWindowMs,
                stepOnePending: { [weak self] in
                    self?.stepOneLocked(right: right, scope: effectiveScope)?.requestId == requestId
                },
                views: []
            )
            let result = await submit(drafts: drafts, ctx: ctx)
            if result.isOK {
                lock.withLock {
                    _ = lifts.removeValue(forKey: Self.liftKey(right: right, scope: effectiveScope))
                }
                recompute()
            }
            return result
        }
    }

    public func cancel(_ requestId: String) {
        lock.withLock {
            let pending = mirror.pendingOptBackIns.first { $0.requestId == requestId }
            var at = pending.flatMap { SessionClock.parseISO($0.at) } ?? clock.nowMs()
            for (key, memory) in lifts where memory.requestId == requestId {
                at = memory.at
                lifts.removeValue(forKey: key)
            }
            cancelledOptBackIns[requestId] = at
        }
        recompute()
    }

    public func dismiss(
        _ how: SessionDismissal.How,
        source: Policy.ActSource = .customUI,
        actionAtMs: Int64? = nil,
        view captured: SessionCapture? = nil,
        actor: Policy.ActorInfo = Policy.ActorInfo(type: .subject),
        scope: Policy.Scope = .device
    ) async -> SessionPressResult {
        enum DismissPrep {
            case fail(SessionPressFailure)
            case ready(env: Policy.Envelope, drafts: [SubmittedDraft], ctx: BuildContext, epoch: SessionEpoch)
        }
        let prep: DismissPrep = lock.withLock {
            guard let policy = view?.policy, let current = envelopeForLocked(scope: scope) else {
                return .fail(.policyPending)
            }
            var capturedObserved: Policy.Observed?
            if let captured {
                guard let resolved = observedOfCaptureLocked(captured) else {
                    return .fail(.staleView)
                }
                capturedObserved = resolved
            }
            let env = captured?.envelope ?? current
            let drafts = SessionCommands.dismissActs(policy, state: mirror, env: env, how: how)
                .map { SubmittedDraft(draft: $0, view: nil) }
            let ctx = BuildContext(
                actor: actor,
                scope: scope,
                source: source,
                env: env,
                pressed: nil,
                surface: source == .dialog ? .settings : .first,
                notice: nil,
                actionAtMs: actionAtMs,
                expectedRevision: captured?.expected,
                observed: capturedObserved,
                requestId: nil,
                expiresAt: nil,
                stepOnePending: nil,
                views: [],
                choiceMeta: dismissChoiceMeta(how, actionAtMs: actionAtMs)
            )
            return .ready(env: env, drafts: drafts, ctx: ctx, epoch: epochLocked())
        }
        switch prep {
        case let .fail(reason): return .failed(reason)
        case let .ready(env, drafts, ctx, epoch):
            let res = await submit(drafts: drafts, ctx: ctx)
            return applyDismissal(env: env, how: how, result: res, epoch: epoch)
        }
    }

    public func acknowledge(
        _ ackOptions: SessionAcknowledgeOptions = SessionAcknowledgeOptions(),
        actor: Policy.ActorInfo = Policy.ActorInfo(type: .subject),
        scope: Policy.Scope = .device
    ) async -> SessionPressResult {
        enum AckPrep {
            case fail(SessionPressFailure)
            case ready(drafts: [SubmittedDraft], ctx: BuildContext)
        }
        let prep: AckPrep = lock.withLock {
            guard let policy = view?.policy, let current = envelopeForLocked(scope: scope) else {
                return .fail(.policyPending)
            }
            let revision = server?.revision ?? SessionWire.rootRevision
            if let viewRev = ackOptions.viewRevision, viewRev != revision {
                return .fail(.staleView)
            }
            var capturedObserved: Policy.Observed?
            if let captured = ackOptions.view {
                guard let resolved = observedOfCaptureLocked(captured) else {
                    return .fail(.staleView)
                }
                capturedObserved = resolved
            }
            let env = ackOptions.view?.envelope ?? current
            let control = env.controls.first { $0.kind == .acknowledge }
            let controlNotice: Policy.ControlNotice?
            if let control, case let .acknowledge(n) = control.payload {
                controlNotice = n
            } else {
                controlNotice = nil
            }
            let notice = noticeForLocked(env: env, scope: scope, requested: ackOptions.notice)
            guard let control, let controlNotice, let notice, notice.version == controlNotice.version else {
                return .fail(.notInEnvelope)
            }
            guard policy.notices.contains(where: {
                $0.scope == scope && $0.id == notice.id && $0.version == notice.version
            }) else {
                return .fail(.staleView)
            }
            let draft = SessionActDraft(
                action: .acknowledge,
                target: "notice:\(scope.rawValue)",
                control: control.id
            )
            let ctx = BuildContext(
                actor: actor,
                scope: scope,
                source: ackOptions.source,
                env: env,
                pressed: control,
                surface: nil,
                notice: notice,
                actionAtMs: ackOptions.actionAtMs,
                expectedRevision: ackOptions.view?.expected,
                observed: capturedObserved,
                requestId: nil,
                expiresAt: nil,
                stepOnePending: nil,
                views: []
            )
            return .ready(drafts: [SubmittedDraft(draft: draft, view: nil)], ctx: ctx)
        }
        switch prep {
        case let .fail(reason): return .failed(reason)
        case let .ready(drafts, ctx): return await submit(drafts: drafts, ctx: ctx)
        }
    }

    // MARK: - Press Control Helpers

    private func pressControl(
        policy: Policy.ResolvedPolicy,
        env: Policy.Envelope,
        control: Policy.Control,
        pressOptions: SessionPressOptions,
        actor: Policy.ActorInfo,
        base: BuildContext
    ) async -> SessionPressResult {
        func attachAdapters(_ drafts: [SessionActDraft]) -> [SubmittedDraft] {
            var out = drafts.map { SubmittedDraft(draft: $0, view: nil) }
            if let adapters = pressOptions.adapters, !adapters.isEmpty, !out.isEmpty {
                out[out.count - 1].draft.adapters = adapters
            }
            return out
        }

        switch control.kind {
        case .acceptAll:
            let drafts = SessionCommands.acceptAllActs(policy, control: control)
            return await submit(drafts: attachAdapters(drafts), ctx: base)

        case .rejectAll:
            let mirrorSnapshot = lock.withLock { mirror }
            let drafts = SessionCommands.rejectAllActs(policy, state: mirrorSnapshot, env: env, control: control)
            return await submit(drafts: attachAdapters(drafts), ctx: base)

        case .objectionSwitch:
            let currentVal: Bool
            if case let .objectionSwitch(_, _, value) = control.payload {
                currentVal = (value == .bool(true))
            } else {
                currentVal = false
            }
            let drafts = SessionCommands.objectionActs(control: control, value: pressOptions.value ?? !currentVal)
            return await submit(drafts: attachAdapters(drafts), ctx: base)

        case .consentStep:
            if let wrong = wrongActor(control: control, actor: actor) {
                return .failed(wrong)
            }
            let drafts = SessionCommands.consentStepActs(policy, control: control, value: pressOptions.value ?? true)
            return await submit(drafts: attachAdapters(drafts), ctx: base)

        case .purposeSwitch, .operationSwitch, .separateSwitch:
            let value: Bool
            if let explicit = pressOptions.value {
                value = explicit
            } else {
                let isOn: Bool
                switch control.payload {
                case let .purposeSwitch(_, val, preselected):
                    isOn = val == .bool(true) || (val == .unanswered && preselected == true)
                case let .operationSwitch(_, _, _, _, _, val, preselected, _, _):
                    isOn = val == .bool(true) || (val == .unanswered && preselected == true)
                case let .separateSwitch(_, _, _, _, _, _, val, _, _):
                    isOn = val == .bool(true)
                default:
                    isOn = false
                }
                value = !isOn
            }
            if control.kind == .separateSwitch, value, let wrong = wrongActor(control: control, actor: actor) {
                return .failed(wrong)
            }
            let mirrorSnapshot = lock.withLock { mirror }
            let drafts = SessionCommands.saveActs(
                policy,
                state: mirrorSnapshot,
                env: env,
                draft: [(control.id, value)],
                controlId: control.id,
                includeUntouched: false
            )
            return await submit(drafts: attachAdapters(drafts), ctx: base)

        case .rightLink:
            return await pressRight(
                policy: policy,
                env: env,
                control: control,
                pressOptions: pressOptions,
                actor: actor,
                base: base
            )

        case .close:
            let (mirrorSnapshot, epoch) = lock.withLock { (mirror, epochLocked()) }
            let drafts = SessionCommands.dismissActs(policy, state: mirrorSnapshot, env: env, how: .close)
            let res = await submit(drafts: attachAdapters(drafts), ctx: base)
            return applyDismissal(env: env, how: .close, result: res, epoch: epoch)

        case .acknowledge:
            guard case let .acknowledge(notice) = control.payload else {
                return .failed(.notInEnvelope)
            }
            var ctx = base
            ctx.notice = notice
            let draft = SessionActDraft(
                action: .acknowledge,
                target: "notice:\(base.scope.rawValue)",
                control: control.id
            )
            return await submit(drafts: [SubmittedDraft(draft: draft, view: nil)], ctx: ctx)

        default:
            let held = lock.withLock { ageHeldLocked() }
            if held {
                return .failed(.policyPending)
            }
            lock.withLock {
                noteDeliveredLocked(env: env, pressed: control, surface: control.layer)
            }
            recompute()
            return .ok(acts: [])
        }
    }

    /// Adapter kinds whose readers narrow stored records against session gates on read.
    static let narrowableAdapterKinds: Set<Policy.AdapterKind> = [.iabTCF]

    /// The adapter records the session holds for `scope`, to carry across right
    /// and signal transitions (`heldAdapterRecords` in session.ts). The engine
    /// drops a scope's records when its decisions change under a command that
    /// carries none. Exercising or lifting a right, or recording a GPC signal,
    /// narrows or restores what a right covers without withdrawing unrelated
    /// consent; restrictive transitions pass `kinds` so only narrowable records
    /// (`iab-tcf`) are carried and the others drop. Caller holds `lock`.
    func heldAdapterRecordsLocked(
        scope: Policy.Scope,
        kinds: Set<Policy.AdapterKind>? = nil
    ) -> [Policy.ActAdapterRecord] {
        mirror.adapters[scope]
            .filter { kinds?.contains($0.key) ?? true }
            .sorted { $0.key.rawValue < $1.key.rawValue }
            .map { Policy.ActAdapterRecord(kind: $0.key, version: $0.value.version, nativeInput: $0.value.nativeInput, output: $0.value.output) }
    }

    /// `drafts` with `adapters` on the last one (`attachAdapters` in commands.model.ts).
    static func attach(
        _ drafts: [SessionActDraft],
        _ adapters: [Policy.ActAdapterRecord],
        kinds: Set<Policy.AdapterKind>? = nil
    ) -> [SessionActDraft] {
        guard !drafts.isEmpty else { return drafts }
        var out = drafts
        out[out.count - 1].heldAdapters = true
        out[out.count - 1].heldAdapterKinds = kinds
        if !adapters.isEmpty { out[out.count - 1].adapters = adapters }
        return out
    }

    /// `drafts` with their held adapter records read again, for drafts built after a wait in
    /// which a save can have committed a newer record. Caller holds `lock`.
    func rereadHeldAdaptersLocked(_ drafts: [SubmittedDraft], scope: Policy.Scope) -> [SubmittedDraft] {
        drafts.map { item in
            guard item.draft.heldAdapters else { return item }
            var next = item
            let held = heldAdapterRecordsLocked(scope: scope, kinds: item.draft.heldAdapterKinds)
            next.draft.adapters = held.isEmpty ? nil : held
            return next
        }
    }

    /// Chooses the scope for a right opt-out, limit, or lift press:
    /// - explicit `.knownPerson` stays `.knownPerson`;
    /// - anonymous sessions and device-only rights stay `.device`;
    /// - signed-in sessions exercise `.both`/`.knownPerson` rights at `.knownPerson`;
    /// - signed-in lifts target `.knownPerson` when exercised or pending there, and
    ///   fall back to `.device` when only a device right/signal/pending-lift is active.
    private func rightActionScopeLocked(
        policy: Policy.ResolvedPolicy,
        baseScope: Policy.Scope,
        right: String,
        lift: Bool
    ) -> Policy.Scope {
        if baseScope == .knownPerson {
            return .knownPerson
        }
        guard identityToken != nil else {
            return .device
        }
        guard let def = policy.rights.first(where: { $0.id == right }), def.scope != .device else {
            return .device
        }
        if lift {
            let hasKnownPerson = mirror.rights.contains(where: { $0.right == right && $0.scope == .knownPerson })
                || mirror.pendingOptBackIns.contains(where: { $0.right == right && $0.scope == .knownPerson })
            if hasKnownPerson {
                return .knownPerson
            }
            let hasDevice = mirror.rights.contains(where: { $0.right == right && $0.scope == .device })
                || mirror.signals.contains(where: { $0.right == right && $0.scope == .device && $0.optedBackInAt == nil })
                || mirror.pendingOptBackIns.contains(where: { $0.right == right && $0.scope == .device })
            if hasDevice {
                return .device
            }
        }
        return .knownPerson
    }

    private func pressRight(
        policy: Policy.ResolvedPolicy,
        env: Policy.Envelope,
        control: Policy.Control,
        pressOptions: SessionPressOptions,
        actor: Policy.ActorInfo,
        base: BuildContext
    ) async -> SessionPressResult {
        guard let right = rightOf(control: control, requested: pressOptions.right) else {
            return .failed(.notInEnvelope)
        }
        let targetScope = lock.withLock {
            rightActionScopeLocked(
                policy: policy,
                baseScope: base.scope,
                right: right,
                lift: pressOptions.lift
            )
        }
        var scopedBase = base
        if targetScope != base.scope {
            scopedBase.scope = targetScope
            let (promotedAuthority, currentAccount): (String?, String?) = lock.withLock {
                (authorityLocked(actor: actor, scope: targetScope), account)
            }
            scopedBase.views = base.views.map { entry in
                guard entry.capture.authority == nil,
                      let capAccount = entry.capture.account,
                      capAccount == currentAccount
                else { return entry }
                let cap = entry.capture
                let promoted = SessionCapture(
                    envelope: cap.envelope,
                    expected: cap.expected,
                    observed: cap.observed,
                    restrictions: cap.restrictions,
                    policy: cap.policy,
                    templateSet: cap.templateSet,
                    language: cap.language,
                    account: cap.account,
                    authority: promotedAuthority,
                    subjectId: cap.subjectId,
                    resets: cap.resets
                )
                return ViewCheck(capture: promoted, drafts: entry.drafts)
            }
        }
        if !pressOptions.lift {
            let held: [Policy.ActAdapterRecord] = lock.withLock {
                lifts.removeValue(forKey: Self.liftKey(right: right, scope: targetScope))
                return heldAdapterRecordsLocked(scope: targetScope, kinds: Self.narrowableAdapterKinds)
            }
            let drafts = Self.attach(SessionCommands.exerciseRightActs(policy, control: control, right: right), held,
                kinds: Self.narrowableAdapterKinds)
                .map { SubmittedDraft(draft: $0, view: nil) }
            return await submit(drafts: drafts, ctx: scopedBase)
        }

        // Lift right
        enum LiftPrep {
            case alreadyPending(SessionConfirmationRequired)
            case singleStep([SessionActDraft])
            case twoStep(requestId: String, nowMs: Int64, observed: Policy.Observed, viewed: PressedView, epoch: SessionEpoch)
        }

        let prep: LiftPrep = lock.withLock {
            if let waiting = stepOneLocked(right: right, scope: targetScope),
               clock.nowMs() - waiting.at <= SessionStateModel.twoStepWindowMs
            {
                return .alreadyPending(Self.confirmation(for: control, memory: waiting))
            }
            let definition = view?.policy.rights.first { $0.id == right }
            if definition?.twoStepOptBackIn != true {
                return .singleStep(SessionCommands.liftRightActs(control: control, right: right))
            }
            let reqId = options.uuid()
            let nowMs = clock.nowMs()
            let obs = scopedBase.observed ?? envelopeObserved[env.hash] ?? currentObservedLocked()
            return .twoStep(requestId: reqId, nowMs: nowMs, observed: obs, viewed: viewAtPressLocked(), epoch: epochLocked())
        }

        switch prep {
        case let .alreadyPending(confirmReq):
            return .ok(acts: [], confirmationRequired: confirmReq)

        case let .singleStep(drafts):
            let held = lock.withLock { heldAdapterRecordsLocked(scope: targetScope) }
            return await submit(
                drafts: Self.attach(drafts, held).map { SubmittedDraft(draft: $0, view: nil) },
                ctx: scopedBase
            )

        case let .twoStep(requestId, nowMs, observed, viewed, epoch):
            let stillSame = lock.withLock { stillViewedLocked(viewed) }
            guard stillSame else { return .failed(.staleView) }

            var ctx = scopedBase
            ctx.requestId = requestId
            let held = lock.withLock { heldAdapterRecordsLocked(scope: targetScope) }
            let drafts = Self.attach(SessionCommands.liftRightActs(control: control, right: right, step: .one), held)
                .map { SubmittedDraft(draft: $0, view: nil) }
            let result = await submit(drafts: drafts, ctx: ctx)
            guard case let .ok(acts, _) = result else { return result }

            let confirmation: SessionConfirmationRequired? = lock.withLock {
                // A clear() while step one was submitted forgot it: no lift waits for step two.
                guard epochLocked() == epoch else { return nil }
                let queuedStepOne = outbox.all().first {
                    $0.command.requestId == requestId && $0.command.action == .optBackIn && $0.command.step == .one
                }
                let memory = LiftMemory(
                    requestId: requestId,
                    at: nowMs,
                    scope: targetScope,
                    actor: actor.type,
                    authority: authorityLocked(actor: actor, scope: targetScope),
                    observed: queuedStepOne?.observed ?? observed,
                    resultingRevision: nil
                )
                lifts[Self.liftKey(right: right, scope: targetScope)] = memory
                return Self.confirmation(for: control, memory: memory)
            }
            guard let confirmation else { return .failed(.staleView) }
            recompute()
            return .ok(acts: acts, confirmationRequired: confirmation)
        }
    }

    /// Records the dismissal of a press made in `epoch`. One that a `clear()`
    /// overtook while it was submitted does not land: the clear forgot it.
    func applyDismissal(
        env: Policy.Envelope,
        how: SessionDismissal.How,
        result: SessionPressResult,
        epoch: SessionEpoch
    ) -> SessionPressResult {
        guard result.isOK else { return result }
        let shouldNotify = lock.withLock { () -> Bool in
            guard let hash = view?.policy.hash, !disposed, epochLocked() == epoch else { return false }
            dismissed = SessionDismissal(policy: hash, firstLayer: env.firstLayer, how: how)
            return true
        }
        if shouldNotify {
            notifyListeners()
        }
        return result
    }

    // MARK: - Submission & Enqueue

    func submit(drafts: [SubmittedDraft], ctx: BuildContext) async -> SessionPressResult {
        var ctx = ctx
        if ctx.gpcSampled == nil { ctx.gpcSampled = options.readGpc() }
        // A refused press can still have queued a signal act in its stale check.
        defer { flushQueuedSignals() }
        return await reportingChoice(ctx) { await submitActs(drafts: drafts, ctx: $0) }
    }

    private func submitActs(drafts: [SubmittedDraft], ctx: BuildContext) async -> SessionPressResult {
        enum ImmediateCheck {
            case fail(SessionPressFailure)
            case refuseForAge
            case withoutAccount
            case immediate(observed: Policy.Observed, refusal: SessionPressFailure?)
            case waitThenExpand(
                observed: Policy.Observed,
                earlyDrafts: [SubmittedDraft],
                remaining: [SubmittedDraft],
                deferredDrafts: [SubmittedDraft],
                viewed: PressedView,
                pressedIn: SessionCapture?
            )
        }

        let check: ImmediateCheck = lock.withLock {
            guard view != nil else { return .fail(.policyPending) }
            let observed = observedForLocked(ctx: ctx)
            if ageHeldLocked() {
                return .refuseForAge
            }
            if ctx.scope == .knownPerson && identityToken == nil {
                return .withoutAccount
            }
            let expandingDrafts = drafts.filter { PolicyStateEngine.classifyAction($0.draft.action) == .expanding }
            let hasExpanding = !expandingDrafts.isEmpty
            let viewed = viewAtPressLocked()
            let pressedIn = captureLocked(actor: ctx.actor, scope: ctx.scope, env: ctx.env)
            let waits = hasExpanding && options.transport != nil && !openActsForOwnStreamLocked().isEmpty

            let refusal: SessionPressFailure?
            if hasExpanding {
                if isStaleLocked(expanding: expandingDrafts.map(\.draft), pressedIn: pressedIn, ctx: ctx) {
                    refusal = .staleView
                } else if isExpiredLocked(ctx: ctx) {
                    refusal = .stepExpired
                } else {
                    refusal = nil
                }
            } else {
                refusal = nil
            }

            if !waits || refusal != nil {
                return .immediate(observed: observed, refusal: refusal)
            }
            let deferImplicit = ctx.explicitNotExpanding != nil && ctx.explicitNotExpanding!.isEmpty
            let earlyDrafts = deferImplicit
                ? []
                : drafts.filter { PolicyStateEngine.classifyAction($0.draft.action) != .expanding }
            let deferredDrafts = deferImplicit ? drafts : expandingDrafts
            return .waitThenExpand(
                observed: observed,
                earlyDrafts: earlyDrafts,
                remaining: expandingDrafts,
                deferredDrafts: deferredDrafts,
                viewed: viewed,
                pressedIn: pressedIn
            )
        }

        switch check {
        case let .fail(reason):
            return .failed(reason)

        case .refuseForAge:
            let restrictive = drafts.filter { PolicyStateEngine.classifyAction($0.draft.action) == .restrictive }
            var scoped = ctx
            if scoped.scope == .knownPerson, lock.withLock({ identityToken == nil }) {
                scoped.scope = .device
            }
            if restrictive.count == drafts.count {
                guard let acts = enqueue(drafts: restrictive, ctx: scoped) else { return .failed(.queueWriteFailed) }
                return .ok(acts: acts)
            }
            let explicit = (ctx.explicitNotExpanding ?? restrictive).filter {
                PolicyStateEngine.classifyAction($0.draft.action) == .restrictive
            }
            _ = enqueue(drafts: explicit, ctx: scoped)
            return .failed(.policyPending)

        case .withoutAccount:
            var deviceCtx = ctx
            deviceCtx.scope = .device
            let restrictive = drafts.filter { PolicyStateEngine.classifyAction($0.draft.action) != .expanding }
            if restrictive.count == drafts.count {
                guard let acts = enqueue(drafts: restrictive, ctx: deviceCtx) else { return .failed(.queueWriteFailed) }
                return .ok(acts: acts)
            }
            let explicit = ctx.explicitNotExpanding ?? restrictive
            _ = enqueue(drafts: explicit, ctx: deviceCtx)
            return .failed(ctx.actor.type == .guardian ? .needsGuardian : .needsPerson)

        case let .immediate(observed, refusal):
            var withObs = ctx
            withObs.observed = observed
            if let refusal {
                let notExpanding = ctx.explicitNotExpanding
                    ?? drafts.filter { PolicyStateEngine.classifyAction($0.draft.action) != .expanding }
                if lock.withLock({ draftsFitBatchLocked(drafts: notExpanding, ctx: withObs, observed: observed) }) {
                    _ = enqueue(drafts: notExpanding, ctx: withObs)
                }
                return .failed(refusal)
            }
            if !lock.withLock({ draftsFitBatchLocked(drafts: drafts, ctx: withObs, observed: observed) }) {
                await flush()
                return .failed(.staleView)
            }
            guard let acts = enqueue(drafts: drafts, ctx: withObs) else { return .failed(.queueWriteFailed) }
            return .ok(acts: acts)

        case let .waitThenExpand(observed, earlyDrafts, remaining, deferredDrafts, viewed, pressedIn):
            var withObs = ctx
            withObs.observed = observed
            if !lock.withLock({ draftsFitBatchLocked(drafts: earlyDrafts, ctx: withObs, observed: observed) }) {
                await flush()
                return .failed(.staleView)
            }
            guard let early = enqueue(drafts: earlyDrafts, ctx: withObs) else { return .failed(.queueWriteFailed) }
            let expected = ctx.expectedRevision ?? (early.last.map { "pending:\($0.requestId)" } ?? pressedIn?.expected)
            await flush()

            // GPC may have changed during the wait: the deferred part reads it once again.
            let deferredGpc = options.readGpc()
            // A save during the wait can have committed a newer record than the one held at the press.
            var deferredDrafts = deferredDrafts
            let afterWait: SessionPressFailure? = lock.withLock {
                deferredDrafts = rereadHeldAdaptersLocked(deferredDrafts, scope: ctx.scope)
                if ageHeldLocked() { return .policyPending }
                if !stillViewedLocked(viewed)
                    || isStaleLocked(expanding: remaining.map(\.draft), pressedIn: pressedIn, ctx: ctx)
                {
                    return .staleView
                }
                if isExpiredLocked(ctx: ctx) { return .stepExpired }
                var nextCtx = ctx
                nextCtx.expectedRevision = expected
                nextCtx.gpcSampled = deferredGpc
                if !draftsFitBatchLocked(drafts: deferredDrafts, ctx: nextCtx, observed: observed) {
                    return .staleView
                }
                return nil
            }
            if let fail = afterWait {
                return .failed(fail)
            }
            var nextCtx = withObs
            nextCtx.expectedRevision = expected
            nextCtx.gpcSampled = deferredGpc
            guard let expanded = enqueue(drafts: deferredDrafts, ctx: nextCtx) else { return .failed(.queueWriteFailed) }
            return .ok(acts: early + expanded)
        }
    }

    /// Makes this session refuse an act it cannot store (``SessionPressFailure/queueWriteFailed``)
    /// instead of keeping it in memory. A ``ConsentCore`` asks for this: contract 1 refuses a save
    /// the device could not store.
    func refuseUnstoredActs() {
        lock.withLock { refusesUnstoredActs = true }
    }

    /// Queues `drafts` as acts, stored in one write. `nil` when they could not be stored and
    /// this session refuses unstored acts: none of them stays queued, in memory or on disk.
    func enqueue(drafts: [SubmittedDraft], ctx: BuildContext) -> [SessionPressedAct]? {
        guard !drafts.isEmpty else { return [] }
        let hosted = options.transport != nil && !options.dryRun
        let committed: (pressed: [SessionPressedAct], impression: SessionImpressionRequest?)? = lock.withLock {
            // Held records are read under the lock that queues the act: a save committed since
            // the press can hold a newer record than the one read then.
            let drafts = rereadHeldAdaptersLocked(drafts, scope: ctx.scope)
            let gpc = ctx.gpcSampled ?? options.readGpc()
            queueSignalsLocked(gpc: gpc)
            var withGpc = ctx
            withGpc.gpc = gpc
            if let env = ctx.env, !ageHeldLocked() {
                noteDeliveredLocked(env: env, pressed: ctx.pressed, surface: ctx.surface ?? ctx.pressed?.layer ?? .first)
            }
            var created: [QueuedAct] = []
            // One write for the whole save: a refused save leaves none of its acts on the device.
            outbox.beginBatch()
            for item in drafts {
                let act = buildActLocked(draft: item, ctx: withGpc, preview: false)
                outbox.append(act) { [self] in
                    persistBodiesLocked([act.envelopeHash])
                }
                created.append(act)
            }
            if !outbox.commitBatch(keepUnsaved: !refusesUnstoredActs), refusesUnstoredActs {
                recomputeMirrorLocked(persist: false)
                return nil
            }
            // What this commit did is read before listeners hear of it: one of them may commit
            // again before this call returns.
            let impression = recomputeLocked(persist: true)
            commitSeq += 1
            ctx.committed?.noteCommit(commitSeq)
            let pressed = created.map { act in
                let locallyEffective = localEffective[act.command.idempotencyKey] ?? false
                ctx.committed?.append(act.command, locallyEffective: locallyEffective)
                return SessionPressedAct(
                    requestId: act.command.requestId,
                    action: act.command.action,
                    effective: hosted ? .pending : .bool(locallyEffective)
                )
            }
            return (pressed, impression)
        }
        guard let (pressed, impression) = committed else { return nil }
        publishRecompute(impression)
        if options.autoFlush, hosted {
            options.runInBackground { [weak self] in
                await self?.flush()
            }
        }
        return pressed
    }

    // MARK: - Act Building

    func buildActLocked(draft item: SubmittedDraft, ctx: BuildContext, preview: Bool) -> QueuedAct {
        var actCtx = ctx
        if let v = item.view {
            actCtx.env = v.env
            actCtx.expectedRevision = v.expectedRevision
            actCtx.observed = v.observed
        }
        let reqId = actCtx.requestId ?? (preview ? Self.previewUUID : options.uuid())
        let occurredAt = actCtx.actionAtMs.map { SessionClock.formatISO($0) } ?? clock.now()
        let actObserved = observedForLocked(ctx: actCtx)
        let rawExpected = actCtx.expectedRevision ?? expectedRevisionLocked(for: item.draft.action)
        let resolvedExpected = resolveExpectedLocked(
            expected: rawExpected,
            fallback: actObserved.revisions[actCtx.scope]
        )

        var command = SessionWireCommand(
            kind: SessionCommands.commandKind(
                action: item.draft.action,
                target: item.draft.target,
                control: item.draft.control
            ),
            action: item.draft.action,
            target: item.draft.target,
            scope: actCtx.scope,
            idempotencyKey: preview ? Self.previewUUID : options.uuid(),
            requestId: reqId,
            expectedRevision: resolvedExpected,
            occurredAt: occurredAt,
            actor: actCtx.actor
        )

        // Interactive fields
        if actCtx.source == .signal || actCtx.env == nil {
            command.source = Policy.ActSource.signal
        } else if let env = actCtx.env {
            command.source = actCtx.source
            command.control = item.draft.control
            command.envelope = env.hash
            command.viewRevision = (env.controls.first { $0.id == item.draft.control } ?? env.controls.first)?.viewRevision
                ?? server?.revision
                ?? SessionWire.rootRevision
            if let wording = wordingForLocked(control: item.draft.control, env: env) {
                command.wording = wording
            }
            if !preview {
                bodies[env.hash] = env
            }
        }

        // Draft fields
        if let decisions = item.draft.decisions { command.decisions = decisions }
        if let right = item.draft.right { command.right = right }
        if let step = item.draft.step { command.step = step }
        if let bindings = item.draft.bindings {
            command.signal = Policy.SignalKind.gpc
            command.bindings = bindings
        }
        if let adapters = item.draft.adapters, !adapters.isEmpty {
            command.adapters = adapters
        }
        if item.draft.action == .acknowledge, let notice = actCtx.notice {
            command.notice = notice.version
        }

        let digestValue: String
        if preview {
            digestValue = "command:preview"
        } else {
            digestValue = (try? Policy.digest(type: "command", value: command)) ?? "command:error"
        }
        let backendFree = options.transport == nil || options.dryRun
        let experimentRef = experimentAssignment.map { SessionExperimentRef(id: $0.id, arm: $0.arm) }
        return QueuedAct(
            command: command,
            digest: digestValue,
            observed: actObserved,
            shown: shownForLocked(),
            observedSignals: actCtx.gpc ? [.gpc] : [],
            envelopeHash: command.envelope,
            noticeId: item.draft.action == .acknowledge ? actCtx.notice?.id : nil,
            localOnly: backendFree ? true : nil,
            subjectId: subjectId,
            property: options.property,
            account: account,
            clearGen: clearGen,
            createdAt: clock.nowMs(),
            attempts: 0,
            nextAt: 0,
            status: .queued,
            experiment: experimentRef
        )
    }

    // MARK: - Init & State Transport

    @discardableResult
    func runInit() async throws -> Bool {
        guard let transport = options.transport else { return true }
        let (query, seq): (SessionInitQuery, Int) = lock.withLock {
            initSeq += 1
            return (initQueryLocked(), initSeq)
        }
        let output = try await transport.fetchInit(query)
        return lock.withLock {
            // A newer `/init` owns the view; after dispose() nothing is applied.
            guard seq == initSeq, !disposed else { return false }
            lastInitQuery = query
            clock.anchor(output.serverTime)
            view = SessionPolicyView.from(output)
            if let store = options.store, let data = try? JSONEncoder().encode(output) {
                _ = store.set(data, for: cachedInitKey)
                // Stored only for a territory override, so the default keeps one key.
                let territory = Self.territoryKey(query.country, query.region)
                _ = store.set(territory == Self.territoryKey(nil, nil) ? nil : Data(territory.utf8), for: cachedInitTerritoryKey)
            }
            return true
        }
    }

    func initForCurrentInputs() async throws {
        for _ in 0 ..< 4 {
            let needsRefresh = lock.withLock { () -> Bool in
                guard let last = lastInitQuery else { return false }
                return initQueryLocked() != last
            }
            if !needsRefresh { return }
            try await runInit()
        }
    }

    func fetchState(
        scope: Policy.Scope,
        attempt: Int = 1,
        seq: Int? = nil,
        tokenRefreshed: Bool = false
    ) async {
        guard let transport = options.transport else { return }
        let started: (request: SessionStateRequest, seq: Int, epoch: SessionEpoch)? = lock.withLock {
            if policiesUnconfigured { return nil }
            let nextSeq = seq ?? (stateSeq + 1)
            stateSeq = nextSeq
            let token = scope == .knownPerson ? identityToken : nil
            let req = SessionStateRequest(subjectId: subjectId, property: options.property, identityToken: token)
            return (req, nextSeq, epochLocked())
        }
        guard let (request, activeSeq, epoch) = started else { return }

        lock.withLock { statePending += 1 }
        do {
            let wireState = try await transport.fetchState(request)
            lock.withLock { statePending -= 1 }
            let applied: Bool = lock.withLock {
                guard stateReadCurrentLocked(seq: activeSeq, epoch: epoch) else {
                    diagnostic("state-superseded", nil)
                    return false
                }
                let nextGen = max(stateGen, personGen) + 1
                commitStateLocked(wireState, gen: nextGen, identity: request.identityToken)
                stateConfirmed = true
                awaiting.remove(scope)
                if scope == .knownPerson {
                    awaiting.remove(.device)
                }
                // A signal observed while this scope was awaited was deferred: queue it now,
                // from a mirror rebuilt on this answer, which may have cleared a binding.
                if awaiting.isEmpty, phase.state == .ready {
                    recomputeMirrorLocked(persist: false)
                    queueSignalsLocked()
                }
                return true
            }
            if applied {
                recompute()
            }
        } catch {
            lock.withLock { statePending -= 1 }
            let stillCurrent: Bool = lock.withLock { stateReadCurrentLocked(seq: activeSeq, epoch: epoch) }
            if !stillCurrent {
                diagnostic("state-superseded", nil)
                return
            }
            if let tokenErr = isIdentityTokenError(error) {
                await handleStateTokenError(
                    scope: scope,
                    attempt: attempt,
                    seq: activeSeq,
                    epoch: epoch,
                    tokenRefreshed: tokenRefreshed,
                    identity: request.identityToken,
                    error: tokenErr
                )
                return
            }
            let outcome = handleStateError(error)
            if outcome.needsRecompute {
                recompute()
            }
            if outcome.retryable && attempt < 3 && lock.withLock({ stateReadCurrentLocked(seq: activeSeq, epoch: epoch) }) {
                let delayMs = SessionOutbox.backoffMs(attempts: attempt)
                try? await Task.sleep(nanoseconds: UInt64(delayMs) * 1_000_000)
                if lock.withLock({ stateReadCurrentLocked(seq: activeSeq, epoch: epoch) }) {
                    await fetchState(scope: scope, attempt: attempt + 1, seq: activeSeq, tokenRefreshed: tokenRefreshed)
                }
            }
        }
    }

    private func handleStateTokenError(
        scope: Policy.Scope,
        attempt: Int,
        seq: Int,
        epoch: SessionEpoch,
        tokenRefreshed: Bool,
        identity: String?,
        error: SessionRequestError
    ) async {
        let canTryRefresh: Bool = lock.withLock {
            !tokenRefreshed
                && identity != nil
                && stateReadCurrentLocked(seq: seq, epoch: epoch)
        }
        if canTryRefresh {
            let fresh = await tryRefreshIdentityToken(failedToken: identity)
            if fresh != nil && lock.withLock({ stateReadCurrentLocked(seq: seq, epoch: epoch) }) {
                await fetchState(scope: scope, attempt: attempt, seq: seq, tokenRefreshed: true)
                return
            }
        }
        let applied: Bool = lock.withLock {
            guard stateReadCurrentLocked(seq: seq, epoch: epoch) else {
                return false
            }
            if let identity, identity == identityToken {
                failIdentityTokenLocked(error)
            } else {
                awaiting.remove(.knownPerson)
            }
            return true
        }
        if applied {
            recompute()
        }
    }

    private func handleStateError(_ error: Error) -> (retryable: Bool, needsRecompute: Bool) {
        if let reqErr = error as? SessionRequestError {
            if reqErr.status == 404 {
                markPoliciesUnconfigured(reqErr.description)
                return (false, true)
            }
            if reqErr.status == 422 && reqErr.reason == "known-person-not-available" {
                lock.withLock {
                    markKnownPersonUnavailableLocked(reqErr)
                }
                return (false, true)
            }
            if reqErr.status == 409 && reqErr.code == "identity_conflict" {
                diagnostic("identity-conflict", reqErr.description)
                return (false, false)
            }
            diagnostic("state-failed", reqErr.description)
            return (reqErr.status >= 500 || reqErr.status == 408 || reqErr.status == 429, false)
        }
        diagnostic("state-failed", String(describing: error))
        return (true, false)
    }

    func reportInitFailure(_ error: Error) {
        if let reqErr = error as? SessionRequestError, reqErr.status == 404 {
            markPoliciesUnconfigured(reqErr.description)
        } else {
            diagnostic("init-failed", String(describing: error))
        }
    }

    /// Whether this session holds anything to persist in record v4: a prior stored
    /// or explicit subject, signed-in state, confirmed server state, queued or
    /// mirrored acts, imported/legacy choices, delivered notices, pending or
    /// cancelled two-step lifts, or receipts. A fresh visitor who has made no
    /// choice and sent no signal leaves no identifier in storage.
    func hasStateToPersistLocked() -> Bool {
        !minted
            || identityToken != nil
            || personState != nil
            || deviceState != nil
            || stateGen > 0
            || !importRestrictions.isEmpty
            || !legacyDecisions.isEmpty
            || !deliveredNotices.isEmpty
            || !lifts.isEmpty
            || !cancelledOptBackIns.isEmpty
            || !actReceipts.isEmpty
            || !receipts.isEmpty
            || !mirror.grants.isEmpty
            || !mirror.refusals.isEmpty
            || !mirror.objections.isEmpty
            || !mirror.rights.isEmpty
            || !mirror.signals.isEmpty
            || !mirror.pendingOptBackIns.isEmpty
            || outbox.all().contains { $0.isMirrored && belongsLocked($0) }
    }

    // MARK: - Mirror Recomputation, Gates & Persistence

    func recompute(persist: Bool = true) {
        let pendingImpression = lock.withLock { recomputeLocked(persist: persist) }
        publishRecompute(pendingImpression)
    }

    /// The locked half of ``recompute(persist:)``. Returns the impression to send.
    func recomputeLocked(persist: Bool) -> SessionImpressionRequest? {
        recomputeMirrorLocked(persist: persist)
        return view?.policy == nil ? nil : reportExperimentFirstLayerLocked()
    }

    /// The unlocked half of ``recompute(persist:)``: tells listeners, which may act again.
    func publishRecompute(_ pendingImpression: SessionImpressionRequest?) {
        if let pendingImpression {
            dispatchExperimentImpression(pendingImpression)
        }
        notifyListeners()
        flushQueuedSignals()
    }

    /// Rebuilds the mirror, gates and envelopes from the server state and the
    /// outbox. Caller holds `lock` and notifies listeners after releasing it.
    func recomputeMirrorLocked(persist: Bool) {
        guard let policy = view?.policy else {
            gates = [:]
            gateInput = nil
            envelopes.removeAll()
            envelopeObserved.removeAll()
            return
        }

        let stepOnes: [String: SessionStateModel.StepOneSeed] = Dictionary(
            uniqueKeysWithValues: lifts.values.map { mem in
                (
                    mem.requestId,
                    SessionStateModel.StepOneSeed(
                        actor: mem.actor,
                        authority: mem.authority,
                        observed: mem.observed,
                        resultingRevision: mem.resultingRevision
                    )
                )
            }
        )
        var state = SessionStateModel.seedFromServer(server ?? .empty(), stepOnes: stepOnes)

        // Apply imported legacy restrictions until confirmed on server
        importRestrictions = importRestrictions.filter { act in
            !(stateConfirmed && importAnsweredLocked(act))
        }
        for act in importRestrictions {
            var narrowed = narrowImportLocked(policy: policy, act: act)
            narrowed = Policy.Act(
                requestId: narrowed.requestId,
                idempotencyKey: narrowed.idempotencyKey,
                action: narrowed.action,
                target: narrowed.target,
                scope: narrowed.scope,
                expectedRevision: state.revisions.device,
                observed: Policy.Observed(revisions: state.revisions, pending: []),
                actor: narrowed.actor,
                verification: narrowed.verification,
                source: narrowed.source,
                step: narrowed.step,
                occurredAt: narrowed.occurredAt,
                observedSignals: narrowed.observedSignals,
                adapters: narrowed.adapters
            )
            if let transition = try? Policy.applyCommand(state, act: narrowed, context: Policy.TransitionContext(policy: policy)) {
                state = transition.state
            }
        }

        // Replay mirrored outbox acts in queue order
        var applied = Set<String>()
        var pendingApplied: [String] = []
        var pendingSeen = Set<String>()
        localEffective.removeAll()

        for queued in overlayLocked() {
            var effective = false
            for act in overlayActsLocked(state: state, queued: queued, open: applied) {
                if let transition = try? Policy.applyCommand(state, act: act, context: Policy.TransitionContext(policy: policy)) {
                    state = transition.state
                    effective = effective || transition.effective
                }
            }
            let reqId = queued.command.requestId
            applied.insert(reqId)
            if effective && queued.isRestrictive && queued.isOpen && !pendingSeen.contains(reqId) {
                pendingSeen.insert(reqId)
                pendingApplied.append(reqId)
            }
            localEffective[queued.command.idempotencyKey] = effective
        }

        mirror = state
        mirrorPending = pendingApplied
        computeGatesLocked(policy: policy)
        envelopes.removeAll()
        envelopeObserved.removeAll()
        if persist && hasStateToPersistLocked() {
            persistRecordLocked()
        }
    }

    private func reportExperimentFirstLayerLocked() -> SessionImpressionRequest? {
        guard let assignment = experimentAssignment,
              status == .ready,
              view != nil
        else { return nil }
        let key = "\(assignment.id)\u{0000}\(assignment.arm)"
        guard !experimentReported.contains(key),
              computeFirstLayerLocked() != .none
        else { return nil }
        experimentReported.insert(key)
        if !experimentStored && options.testContext == nil {
            experimentStored = true
            SessionExperimentEngine.persist(
                assignment,
                store: options.store,
                storageKey: experimentKey
            )
        }
        guard !options.dryRun, options.transport != nil else { return nil }
        let shown = shownForLocked()
        return SessionImpressionRequest(
            subjectId: subjectId,
            property: options.property,
            experiment: SessionExperimentRef(id: assignment.id, arm: assignment.arm),
            shown: SessionImpressionShown(
                age: shown.age,
                artifact: shown.artifact,
                language: shown.language,
                policy: shown.policy,
                territory: shown.territory
            ),
            sdk: options.sdk.isEmpty ? nil : options.sdk
        )
    }

    private func dispatchExperimentImpression(_ impression: SessionImpressionRequest) {
        guard let transport = options.transport else { return }
        let task = Task { [weak self] in
            for attempt in 0 ..< 2 {
                if attempt > 0, self?.lock.withLock({ self?.disposed ?? true }) == true {
                    return
                }
                do {
                    try await transport.sendImpression(impression)
                    return
                } catch let reqErr as SessionRequestError {
                    if SessionExperimentEngine.warnedImpressionStatuses.contains(reqErr.status),
                       let self
                    {
                        let shouldWarn: Bool = self.lock.withLock {
                            guard !self.disposed, !self.experimentImpressionWarned else { return false }
                            self.experimentImpressionWarned = true
                            return true
                        }
                        if shouldWarn {
                            self.diagnostic("impression-rejected", reqErr.description)
                        }
                    }
                    return
                } catch {
                    // Best-effort network failure: retry once, then drop.
                }
            }
        }
        lock.withLock {
            pendingImpressionTasks.append(task)
        }
    }

    /// Waits for any detached first-layer experiment impression tasks to finish (testing helper).
    func waitForPendingImpressions() async {
        while true {
            let tasks: [Task<Void, Never>] = lock.withLock {
                let current = pendingImpressionTasks
                pendingImpressionTasks.removeAll()
                return current
            }
            if tasks.isEmpty { return }
            for task in tasks {
                await task.value
            }
        }
    }

    func notifyListeners() {
        let (viewSnapshot, callbacks) = lock.withLock {
            (sessionViewLocked(), Array(listeners.values))
        }
        for cb in callbacks {
            cb(viewSnapshot)
        }
    }

    // MARK: - Internal Locked Helpers

    func epochLocked() -> SessionEpoch {
        SessionEpoch(clearGen: clearGen, resets: resets, subjectId: subjectId)
    }

    /// The answer of an in-flight batch still applies.
    func isCurrentLocked(_ sent: InFlightBatch) -> Bool {
        epochLocked() == sent.epoch
    }

    /// The answer of `/state` read `seq` still applies: no newer read, clear,
    /// reset or subject since, and not disposed.
    func stateReadCurrentLocked(seq: Int, epoch: SessionEpoch) -> Bool {
        seq == stateSeq && epochLocked() == epoch && !disposed
    }

    func ownStreamLocked() -> String {
        SessionOutbox.streamKey(subjectId: subjectId, property: options.property)
    }

    func belongsLocked(_ act: QueuedAct) -> Bool {
        act.subjectId == subjectId && act.property == options.property && act.clearGen >= clearGen
    }

    func mirrorableLocked(_ act: QueuedAct) -> Bool {
        guard belongsLocked(act) else { return false }
        if act.command.scope == .knownPerson {
            return account != nil && act.account == account
        }
        return true
    }

    func openActsForOwnStream() -> [QueuedAct] {
        lock.withLock { openActsForOwnStreamLocked() }
    }

    func openActsForOwnStreamLocked() -> [QueuedAct] {
        outbox.open().filter { belongsLocked($0) }
    }

    func overlayLocked() -> [QueuedAct] {
        var out: [QueuedAct] = []
        for act in outbox.all() {
            if let eventId = act.eventId {
                events[eventId] = act.command.requestId
            }
            guard mirrorableLocked(act) else { continue }
            if act.isMirrored {
                out.append(act)
            }
        }
        return out.sorted { ($0.seq ?? Int.max) < ($1.seq ?? Int.max) }
    }

    func overlayActsLocked(
        state: Policy.SessionState,
        queued: QueuedAct,
        open: Set<String>
    ) -> [Policy.Act] {
        let cmd = queued.command
        var expected = builtAtLocked(cmd.expectedRevision, open: open)
        if cmd.step == .two, expectsStepOneLocked(cmd) {
            if let pendingLift = state.pendingOptBackIns.first(where: {
                $0.right == cmd.right && $0.scope == cmd.scope && $0.requestId == cmd.requestId
            }) {
                expected = pendingLift.resultingRevision
            }
        }
        let capture = SessionActCapture(
            observed: queued.observed,
            observedSignals: queued.observedSignals,
            noticeId: queued.noticeId
        )
        let acts = SessionCommands.localActs(cmd, capture: capture, expected: expected)
        return acts.map { act in
            if act.scope == .knownPerson && identityToken != nil && act.actor.authorization == nil {
                let actor = Policy.ActorInfo(
                    type: act.actor.type,
                    preparedBy: act.actor.preparedBy,
                    confirmedBy: act.actor.confirmedBy,
                    authorization: Policy.ActorInfo.Authorization(
                        kind: .account,
                        ref: SessionStateModel.identityTokenRef
                    )
                )
                return Policy.Act(
                    requestId: act.requestId,
                    idempotencyKey: act.idempotencyKey,
                    action: act.action,
                    target: act.target,
                    scope: act.scope,
                    expectedRevision: act.expectedRevision,
                    observed: act.observed,
                    actor: actor,
                    verification: act.verification,
                    source: act.source,
                    step: act.step,
                    occurredAt: act.occurredAt,
                    observedSignals: act.observedSignals,
                    adapters: act.adapters
                )
            }
            return act
        }
    }

    private func builtAtLocked(_ expected: String, open: Set<String>) -> String {
        guard expected.hasPrefix("pending:") else { return expected }
        let ref = String(expected.dropFirst("pending:".count))
        if open.contains(ref) { return expected }
        if let res = resulting[ref] { return res }
        if let seq = SessionStateModel.serverSeqOf(server, requestId: ref) {
            return "r\(seq)"
        }
        return expected
    }

    private func expectsStepOneLocked(_ cmd: SessionWireCommand) -> Bool {
        if cmd.expectedRevision == "pending:\(cmd.requestId)" { return true }
        if let res = resulting[cmd.requestId], cmd.expectedRevision == res { return true }
        return false
    }

    func deliveriesLocked() -> Policy.Deliveries {
        var notices = SessionStateModel.serverDeliveries(server)
        for (k, v) in deliveredNotices {
            notices[k] = v
        }
        return Policy.Deliveries(notices: notices, objectionRoutes: Array(routes))
    }

    func gateInputLocked(policy: Policy.ResolvedPolicy, scope: Policy.Scope = .device) -> Policy.GateInput {
        let at = clock.now()
        let filteredState: Policy.SessionState
        if awaiting.isEmpty {
            filteredState = mirror
        } else {
            filteredState = Policy.SessionState(
                seq: mirror.seq,
                revisions: mirror.revisions,
                lastApplied: mirror.lastApplied,
                seen: mirror.seen,
                grants: mirror.grants.filter { !awaiting.contains($0.scope) },
                refusals: mirror.refusals,
                rights: mirror.rights,
                objections: mirror.objections,
                signals: mirror.signals,
                pendingOptBackIns: mirror.pendingOptBackIns,
                cleared: mirror.cleared,
                acknowledgements: mirror.acknowledgements,
                adapters: mirror.adapters,
                log: mirror.log
            )
        }
        return Policy.GateInput(
            policy: policy,
            state: withObservedSignalsLocked(policy: policy, state: filteredState, at: at),
            delivered: deliveriesLocked(),
            at: at,
            scope: scope,
            semantics: SessionWire.supportedSemantics,
            choicePurposes: choicePurposes
        )
    }

    /// GPC blocks its bound activities as soon as it is observed (§3.9 rule 1),
    /// before the `signal.applied` that records it is queued: that waits for
    /// the server's bindings (the writer rule). A lifted binding not yet seen
    /// absent is not applied again.
    func withObservedSignalsLocked(
        policy: Policy.ResolvedPolicy,
        state: Policy.SessionState,
        at: String
    ) -> Policy.SessionState {
        let applications = SessionStateModel.signalApplications(state: mirror, gpc: options.readGpc(), policy: policy)
        var next = state
        for app in applications {
            let act = Policy.Act(
                requestId: "observed:\(app.right)",
                action: .signal,
                target: .signal(signal: .gpc, bindings: app.bindings),
                scope: .device,
                expectedRevision: next.revisions.device,
                observed: Policy.Observed(revisions: next.revisions, pending: []),
                actor: Policy.ActorInfo(type: .subject),
                verification: .verified,
                source: .signal,
                occurredAt: at
            )
            if let transition = try? Policy.applyCommand(next, act: act, context: Policy.TransitionContext(policy: policy)) {
                next = transition.state
            }
        }
        return next
    }

    /// Writer rule (§3.9): `signal.applied` goes before any other act built
    /// while GPC is present, one per right (`queueSignals` in session.ts).
    /// Caller holds `lock` and recomputes or notifies after releasing it.
    /// Returns the idempotency keys of the acts it queued.
    @discardableResult
    func queueSignalsLocked(gpc sampled: Bool? = nil) -> Set<String> {
        var queued = Set<String>()
        guard !disposed, let policy = view?.policy else { return queued }
        let gpc = sampled ?? options.readGpc()
        for app in SessionStateModel.signalApplications(state: mirror, gpc: gpc, policy: policy) {
            let held = heldAdapterRecordsLocked(scope: .device, kinds: Self.narrowableAdapterKinds)
            let draft = SessionActDraft(
                action: .signal,
                target: "right:\(app.right)",
                control: "signal",
                bindings: app.bindings,
                adapters: held.isEmpty ? nil : held
            )
            let act = buildActLocked(
                draft: SubmittedDraft(draft: draft, view: nil),
                ctx: BuildContext(
                    actor: Policy.ActorInfo(type: .subject),
                    scope: .device,
                    source: .signal,
                    // A restrictive system signal never needs shown.pending.
                    observed: Policy.Observed(revisions: confirmedRevisionsLocked(), pending: []),
                    gpc: gpc
                ),
                preview: false
            )
            outbox.append(act)
            queued.insert(act.command.idempotencyKey)
            recomputeMirrorLocked(persist: true)
        }
        if !queued.isEmpty { signalFlushWanted = true }
        return queued
    }

    /// Sends signal acts queued since the last call, in the background, on every path that
    /// queues them: a refresh, a `/state` answer, a refused press. Called outside `lock`. Never
    /// awaited by its caller, because `flush()` can call `refresh()` again.
    func flushQueuedSignals() {
        let wanted: Bool = lock.withLock {
            guard signalFlushWanted, phase.state == .ready, !disposed else { return false }
            signalFlushWanted = false
            return true
        }
        guard wanted, options.autoFlush, options.transport != nil, !options.dryRun else { return }
        options.runInBackground { [weak self] in
            await self?.flush()
        }
    }

    /// Reads GPC again: gates close at once, and `signal.applied` is queued
    /// once the session is ready and holds the server's bindings.
    public func observeSignals() {
        lock.withLock {
            guard phase.state == .ready, awaiting.isEmpty else { return }
            queueSignalsLocked()
        }
        recompute()
    }

    func computeGatesLocked(policy: Policy.ResolvedPolicy) {
        let input = gateInputLocked(policy: policy, scope: .device)
        let failed = failedHoldLocked()
        let ageHold = ageHeldLocked()
        let hold: SessionGateInput.Hold? = ageHold ? .age : (failed ? .failed : nil)
        gateInput = SessionGateInput(input: input, hold: hold)

        var nextGates: [String: SessionGateResult] = [:]
        for op in policy.operations {
            let base = (try? Policy.gate(op.key, input: input))
                ?? Policy.GateResult(open: false, reasons: [], nextChangeAt: nil)
            let isExemptOnly = policy.constraints
                .filter { $0.operation == op.key }
                .allSatisfy { $0.requirement == .exempt }
            if ageHold || (failed && !isExemptOnly) {
                nextGates[op.key] = SessionGateResult(
                    open: false,
                    reasons: base.reasons.map { .engine($0) } + [.policyPending],
                    nextChangeAt: base.nextChangeAt
                )
            } else {
                nextGates[op.key] = SessionGateResult(engineResult: base)
            }
        }
        gates = nextGates
    }

    func computeFirstLayerLocked() -> Policy.FirstLayer {
        guard let policy = view?.policy, !failedHoldLocked(), !ageHeldLocked() else {
            return .none
        }
        return (try? PolicyEnvelopeEngine.firstLayer(gateInputLocked(policy: policy, scope: .device))) ?? .none
    }

    func envelopeForLocked(scope: Policy.Scope) -> Policy.Envelope? {
        guard let policy = view?.policy else { return nil }
        if let cached = envelopes[scope] { return cached }
        let observed = currentObservedLocked()
        let input = gateInputLocked(policy: policy, scope: scope)
        let envInput = Policy.EnvelopeInput(
            policy: input.policy,
            state: input.state,
            delivered: input.delivered,
            at: input.at,
            view: Policy.ViewContext(
                scope: scope,
                viewRevision: server?.revision ?? SessionWire.rootRevision,
                signalsPresent: options.readGpc()
            ),
            semantics: input.semantics,
            choicePurposes: input.choicePurposes
        )
        guard let env = try? Policy.envelope(envInput) else { return nil }
        envelopes[scope] = env
        envelopeObserved[env.hash] = observed
        return env
    }

    func confirmedRevisionsLocked() -> Policy.Scoped<String> {
        Policy.Scoped(
            device: deviceState?.revisions.device ?? SessionWire.rootRevision,
            knownPerson: personState?.revisions.knownPerson ?? SessionWire.rootRevision
        )
    }

    func currentObservedLocked() -> Policy.Observed {
        Policy.Observed(revisions: confirmedRevisionsLocked(), pending: mirrorPending)
    }

    func observedForLocked(ctx: BuildContext) -> Policy.Observed {
        if let obs = ctx.observed { return obs }
        if let env = ctx.env, let obs = envelopeObserved[env.hash] { return obs }
        return currentObservedLocked()
    }

    func expectedRevisionLocked(for action: Policy.Action) -> String {
        let last = openActsForOwnStreamLocked().last { mirrorableLocked($0) }
        if let last,
           PolicyStateEngine.classifyAction(action) != .restrictive || last.isRestrictive
        {
            return "pending:\(last.command.requestId)"
        }
        return server?.revision ?? SessionWire.rootRevision
    }

    func resolveExpectedLocked(expected: String, fallback: String) -> String {
        guard expected.hasPrefix("pending:") else { return expected }
        let ref = String(expected.dropFirst("pending:".count))
        if openActsForOwnStreamLocked().contains(where: { $0.command.requestId == ref }) {
            return expected
        }
        if let res = resulting[ref] { return res }
        if let seq = SessionStateModel.serverSeqOf(server, requestId: ref) {
            return "r\(seq)"
        }
        return fallback
    }

    func commitStateLocked(_ state: SessionWireState, gen: Int, identity: String?) {
        deviceState = state.ofScope(.device)
        stateGen = gen
        if let identity, identity == identityToken {
            personState = state.ofScope(.knownPerson)
            personGen = gen
        }
        refreshServerLocked()
    }

    func refreshServerLocked() {
        if deviceState == nil && personState == nil {
            server = nil
            return
        }
        let d = deviceState ?? .empty()
        let p = personState ?? .empty()
        let revision = (personState != nil && (deviceState == nil || personGen > stateGen))
            ? p.revision
            : d.revision
        server = SessionWireState(
            adapters: SessionWireStateAdapters(
                device: d.adapters.device,
                knownPerson: p.adapters.knownPerson
            ),
            grants: d.grants + p.grants,
            notices: d.notices + p.notices,
            objections: d.objections + p.objections,
            pendingOptBackIns: d.pendingOptBackIns + p.pendingOptBackIns,
            refusals: d.refusals + p.refusals,
            revision: revision,
            revisions: Policy.Scoped(
                device: d.revisions.device,
                knownPerson: p.revisions.knownPerson
            ),
            rights: d.rights + p.rights,
            signals: d.signals + p.signals
        )
    }

    func viewMatchesCurrentAgeLocked(_ currentView: SessionPolicyView) -> Bool {
        let widened = SessionAge.widen(age, bounds: currentView.ageBounds)
        return widened == currentView.resolution.age.input
    }

    func ageHeldLocked() -> Bool {
        guard let currentView = view else { return false }
        return !viewMatchesCurrentAgeLocked(currentView)
    }

    func initQueryLocked() -> SessionInitQuery {
        let wired = SessionAge.wireAge(age, bounds: view?.ageBounds)
        return SessionInitQuery(
            b: nil,
            age: SessionAge.encodeParam(wired),
            lang: language,
            country: country,
            region: region
        )
    }

    func shownAgeParamLocked(_ currentView: SessionPolicyView) -> String {
        switch currentView.resolution.age.input {
        case .unknown:
            return "unknown"
        case let .range(r):
            if r.atLeast == nil && r.below == nil { return "0-" }
            return SessionAge.encodeParam(.range(r))
        }
    }

    func shownForLocked() -> QueuedActView {
        guard let currentView = view else {
            return QueuedActView(age: "unknown", artifact: "", language: "en", policy: "", territory: nil)
        }
        return QueuedActView(
            age: shownAgeParamLocked(currentView),
            artifact: currentView.hashes.artifact,
            language: currentView.wording.language,
            policy: currentView.hashes.policy,
            territory: currentView.resolution.place.territory
        )
    }

    func wordingForLocked(control: String, env: Policy.Envelope) -> SessionCommandWording? {
        guard let wording = view?.wording else { return nil }
        let matchedControl = env.controls.first { $0.id == control }
        let own: String
        if matchedControl?.kind == .noticeAtCollectionLink {
            own = "noticeAtCollection.title"
        } else if control == "links:settings" {
            own = "settingsLink.label"
        } else {
            own = "control.\(control)"
        }
        let slots = wording.slots.map(\.slot).filter {
            $0.hasPrefix("firstLayer.") || $0 == own
        }
        return SessionCommandWording(
            codeLabels: [],
            language: wording.language,
            slots: slots,
            templateSet: wording.templateSet,
            variables: [:]
        )
    }

    func noteDeliveredLocked(env: Policy.Envelope, pressed: Policy.Control?, surface: Policy.ControlLayer) {
        let at = clock.now()
        if let pressed, case let .objectionSwitch(op, _, _) = pressed.payload {
            routes.insert(op)
        }
        let notices = view?.policy.notices ?? []
        let linked = Set(notices.filter { $0.placement == .persistentLink }.map(\.version))
        let settingsLink = Set(notices.filter { $0.id == Self.settingsLinkNotice }.map(\.version))
        let shownNotice: Policy.ControlNotice? = env.controls.compactMap { c in
            if case let .acknowledge(n) = c.payload { return n }
            return nil
        }.first

        let shouldDeliver: (String) -> Bool
        if pressed?.kind == .noticeAtCollectionLink {
            shouldDeliver = { linked.contains($0) && !settingsLink.contains($0) }
        } else if surface == .first && pressed?.group != "links" {
            shouldDeliver = { $0 == shownNotice?.version || !linked.contains($0) }
        } else {
            return
        }
        for notice in env.notices where shouldDeliver(notice) {
            if deliveredNotices[notice] == nil {
                deliveredNotices[notice] = at
            }
        }
    }

    // MARK: - View Capture & Stale Checking

    func viewAtPressLocked() -> PressedView {
        PressedView(
            policy: view?.hashes.policy,
            templateSet: view?.hashes.templateSet,
            language: view?.wording.language,
            account: account,
            resets: resets,
            subjectId: subjectId
        )
    }

    func stillViewedLocked(_ viewed: PressedView) -> Bool {
        view?.hashes.policy == viewed.policy
            && view?.hashes.templateSet == viewed.templateSet
            && view?.wording.language == viewed.language
            && account == viewed.account
            && subjectId == viewed.subjectId
            && resets == viewed.resets
    }

    func stillViewedLocked(_ seen: SessionCapture) -> Bool {
        stillViewedLocked(PressedView(
            policy: seen.policy,
            templateSet: seen.templateSet,
            language: seen.language,
            account: seen.account,
            resets: seen.resets,
            subjectId: seen.subjectId
        ))
    }

    func captureLocked(
        actor: Policy.ActorInfo,
        scope: Policy.Scope,
        env explicitEnv: Policy.Envelope? = nil
    ) -> SessionCapture? {
        guard let env = explicitEnv ?? envelopeForLocked(scope: scope) else { return nil }
        var restrictions = Set<String>()
        for id in SessionStateModel.restrictionIds(of: mirror) {
            restrictions.insert(id)
            if let req = events[id] {
                restrictions.insert(req)
            }
        }
        let viewed = viewAtPressLocked()
        return SessionCapture(
            envelope: env,
            expected: expectedRevisionLocked(for: .grant),
            observed: envelopeObserved[env.hash] ?? currentObservedLocked(),
            restrictions: Array(restrictions),
            policy: viewed.policy,
            templateSet: viewed.templateSet,
            language: viewed.language,
            account: viewed.account,
            authority: authorityLocked(actor: actor, scope: scope),
            subjectId: viewed.subjectId,
            resets: viewed.resets
        )
    }

    func observedOfCaptureLocked(_ captured: SessionCapture) -> Policy.Observed? {
        if let obs = envelopeObserved[captured.envelope.hash] {
            return obs
        }
        // Validate revisions are well-formed
        let d = captured.observed.revisions.device
        let p = captured.observed.revisions.knownPerson
        guard PolicyStateEngine.revisionSeq(d) != nil, PolicyStateEngine.revisionSeq(p) != nil else {
            return nil
        }
        return captured.observed
    }

    func isStaleLocked(expanding: [SessionActDraft], pressedIn: SessionCapture?, ctx: BuildContext) -> Bool {
        // A signal observed now is queued before anything is built, and may cover the expansion.
        queueSignalsLocked()
        var checks = ctx.views
        if let pressedIn {
            checks.append(ViewCheck(capture: pressedIn, drafts: nil))
        }
        return checks.contains { check in
            overtakenLocked(drafts: check.drafts ?? expanding, seen: check.capture, ctx: ctx)
        }
    }

    func overtakenLocked(drafts: [SessionActDraft], seen: SessionCapture, ctx: BuildContext) -> Bool {
        guard let policy = view?.policy else { return true }
        let viewed = PressedView(
            policy: seen.policy,
            templateSet: seen.templateSet,
            language: seen.language,
            account: seen.account,
            resets: seen.resets,
            subjectId: seen.subjectId
        )
        if !stillViewedLocked(viewed) || seen.authority != authorityLocked(actor: ctx.actor, scope: ctx.scope) {
            return true
        }
        let shown = Set(seen.restrictions)
        func isUnseen(_ id: String) -> Bool {
            if shown.contains(id) { return false }
            if let req = events[id], shown.contains(req) { return false }
            return true
        }
        let revision = mirror.revisions[ctx.scope]
        for draft in drafts {
            if PolicyStateEngine.classifyAction(draft.action) != .expanding || draft.step == .two {
                continue
            }
            var cmd = SessionWireCommand(
                kind: SessionCommands.commandKind(action: draft.action, target: draft.target, control: draft.control),
                action: draft.action,
                target: draft.target,
                scope: ctx.scope,
                idempotencyKey: "view-check",
                requestId: "view-check",
                expectedRevision: revision,
                occurredAt: clock.now(),
                actor: ctx.actor
            )
            cmd.decisions = draft.decisions
            cmd.right = draft.right
            cmd.step = draft.step
            let capture = SessionActCapture(observed: currentObservedLocked(), observedSignals: [], noticeId: nil)
            for act in SessionCommands.localActs(cmd, capture: capture, expected: revision) {
                let covering = PolicyStateEngine.coveringRestrictions(mirror, act, policy)
                if covering.contains(where: { isUnseen($0.id) }) {
                    return true
                }
            }
        }
        return false
    }

    func isExpiredLocked(ctx: BuildContext) -> Bool {
        if let expiresAt = ctx.expiresAt, clock.nowMs() > expiresAt {
            return true
        }
        if let pending = ctx.stepOnePending, !pending() {
            return true
        }
        return false
    }

    // MARK: - Save Planning

    struct SavePlan {
        let drafts: [SubmittedDraft]
        let explicitNotExpanding: [SubmittedDraft]
        let env: Policy.Envelope
        let expectedRevision: String?
        let observed: Policy.Observed?
        let views: [ViewCheck]
    }

    private func groupSaveByCaptureLocked(
        submitted: [(id: String, value: Bool)],
        options saveOptions: SessionSaveOptions
    ) -> [(capture: SessionCapture?, switches: [(id: String, value: Bool)])]? {
        if let fallback = saveOptions.view, observedOfCaptureLocked(fallback) == nil {
            return nil
        }
        var groups: [(capture: SessionCapture?, switches: [(id: String, value: Bool)])] = []
        for item in submitted {
            let seen = saveOptions.views?[item.id] ?? saveOptions.view
            if let seen, observedOfCaptureLocked(seen) == nil {
                return nil
            }
            if let idx = groups.firstIndex(where: { $0.capture == seen }) {
                groups[idx].switches.append(item)
            } else {
                groups.append((capture: seen, switches: [item]))
            }
        }
        return groups
    }

    private func filterOutOffDecisions(
        policy: Policy.ResolvedPolicy,
        expanding: [(entryIndex: Int, item: SubmittedDraft)],
        offDecisions: [SessionDecision]
    ) -> [(entryIndex: Int, item: SubmittedDraft)] {
        var out: [(entryIndex: Int, item: SubmittedDraft)] = []
        for entry in expanding {
            guard let decisions = entry.item.draft.decisions else {
                out.append(entry)
                continue
            }
            let kept = SessionCommands.dropCoveredByRefusals(policy, expanding: decisions, off: offDecisions)
            if !kept.isEmpty {
                var updated = entry.item
                updated.draft.decisions = kept
                out.append((entryIndex: entry.entryIndex, item: updated))
            }
        }
        return out
    }

    private func planSingleViewSaveLocked(
        policy: Policy.ResolvedPolicy,
        current: Policy.Envelope,
        submitted: [(id: String, value: Bool)],
        options saveOptions: SessionSaveOptions,
        seen: SessionCapture?
    ) -> SavePlan? {
        if submitted.isEmpty, let seen, !stillViewedLocked(seen) {
            return nil
        }
        let env = seen?.envelope ?? current
        let includeUntouched = seen == nil || stillViewedLocked(seen!)
        let explicitNotExpanding: [SubmittedDraft] = submitted.isEmpty
            ? []
            : SessionCommands.saveActs(
                policy,
                state: mirror,
                env: env,
                draft: submitted,
                controlId: "save",
                includeUntouched: false
            )
            .filter { PolicyStateEngine.classifyAction($0.action) != .expanding }
            .map { SubmittedDraft(draft: $0, view: nil) }
        var rawDrafts = SessionCommands.saveActs(
            policy,
            state: mirror,
            env: env,
            draft: submitted,
            controlId: "save",
            includeUntouched: includeUntouched,
            at: clock.now()
        )
        if rawDrafts.isEmpty, let adapters = saveOptions.adapters, !adapters.isEmpty, !submitted.isEmpty {
            rawDrafts = SessionCommands.repeatSaveActs(policy, state: mirror, env: env, draft: submitted)
        }
        let expanding = rawDrafts.filter { PolicyStateEngine.classifyAction($0.action) == .expanding }
        let checks: [ViewCheck] = (seen != nil && !expanding.isEmpty)
            ? [ViewCheck(capture: seen!, drafts: expanding)]
            : []
        return SavePlan(
            drafts: rawDrafts.map { SubmittedDraft(draft: $0, view: nil) },
            explicitNotExpanding: explicitNotExpanding,
            env: env,
            expectedRevision: seen?.expected,
            observed: seen.flatMap { observedOfCaptureLocked($0) },
            views: checks
        )
    }

    private func planMultiViewSaveLocked(
        policy: Policy.ResolvedPolicy,
        current: Policy.Envelope,
        groups: [(capture: SessionCapture?, switches: [(id: String, value: Bool)])],
        submitted: [(id: String, value: Bool)],
        fallbackView: SessionCapture?
    ) -> SavePlan {
        var entries = groups
        if !entries.contains(where: { $0.capture == fallbackView }) {
            entries.append((capture: fallbackView, switches: []))
        }
        let excluded = Set(submitted.map(\.id))
        var restrictive: [SubmittedDraft] = []
        var explicitNotExpanding: [SubmittedDraft] = []
        var expanding: [(entryIndex: Int, item: SubmittedDraft)] = []
        var offDecisions: [SessionDecision] = []
        for (entryIndex, entry) in entries.enumerated() {
            let cap = entry.capture
            let groupDraft = entry.switches
            let draftView: DraftView? = cap.flatMap { c in
                observedOfCaptureLocked(c).map {
                    DraftView(env: c.envelope, expectedRevision: c.expected, observed: $0)
                }
            }
            let groupEnv = cap?.envelope ?? current
            let includeUntouched = cap == fallbackView && (cap == nil || stillViewedLocked(cap!))
            if !groupDraft.isEmpty {
                for d in SessionCommands.saveActs(
                    policy,
                    state: mirror,
                    env: groupEnv,
                    draft: groupDraft,
                    controlId: "save",
                    includeUntouched: false
                ) where PolicyStateEngine.classifyAction(d.action) != .expanding {
                    explicitNotExpanding.append(SubmittedDraft(draft: d, view: draftView))
                }
            }
            for d in SessionCommands.saveActs(
                policy,
                state: mirror,
                env: groupEnv,
                draft: groupDraft,
                controlId: "save",
                includeUntouched: includeUntouched,
                excludedUntouched: excluded,
                at: clock.now()
            ) {
                let tagged = SubmittedDraft(draft: d, view: draftView)
                if PolicyStateEngine.classifyAction(d.action) == .expanding {
                    expanding.append((entryIndex: entryIndex, item: tagged))
                } else {
                    offDecisions.append(contentsOf: d.decisions ?? [])
                    restrictive.append(tagged)
                }
            }
        }
        let filtered = filterOutOffDecisions(policy: policy, expanding: expanding, offDecisions: offDecisions)
        var checks: [ViewCheck] = []
        for (entryIndex, entry) in entries.enumerated() {
            guard let cap = entry.capture else { continue }
            let groupExpanding = filtered
                .filter { $0.entryIndex == entryIndex }
                .map(\.item.draft)
            if !groupExpanding.isEmpty {
                checks.append(ViewCheck(capture: cap, drafts: groupExpanding))
            }
        }
        return SavePlan(
            drafts: restrictive + filtered.map(\.item),
            explicitNotExpanding: explicitNotExpanding,
            env: current,
            expectedRevision: nil,
            observed: nil,
            views: checks
        )
    }

    func planSaveLocked(
        policy: Policy.ResolvedPolicy,
        current: Policy.Envelope,
        submitted: [(id: String, value: Bool)],
        options saveOptions: SessionSaveOptions
    ) -> SavePlan? {
        guard let groups = groupSaveByCaptureLocked(submitted: submitted, options: saveOptions) else {
            return nil
        }
        if groups.count > 1 || (groups.count == 1 && groups[0].capture != saveOptions.view) {
            return planMultiViewSaveLocked(
                policy: policy,
                current: current,
                groups: groups,
                submitted: submitted,
                fallbackView: saveOptions.view
            )
        }
        let seen = groups.first?.capture ?? (submitted.isEmpty ? saveOptions.view : nil)
        return planSingleViewSaveLocked(
            policy: policy,
            current: current,
            submitted: submitted,
            options: saveOptions,
            seen: seen
        )
    }

    func wrongSaveActorLocked(
        draft submitted: [(id: String, value: Bool)],
        current: Policy.Envelope,
        actor: Policy.ActorInfo,
        options saveOptions: SessionSaveOptions
    ) -> SessionPressFailure? {
        for (id, value) in submitted where value {
            let seenEnv = (saveOptions.views?[id] ?? saveOptions.view)?.envelope ?? current
            if let control = seenEnv.controls.first(where: { $0.id == id }),
               control.kind == .separateSwitch,
               let wrong = wrongActor(control: control, actor: actor)
            {
                return wrong
            }
        }
        return nil
    }

    // MARK: - Lift & Actor Helpers

    static func liftKey(right: String, scope: Policy.Scope) -> String {
        "\(right)|\(scope.rawValue)"
    }

    static func confirmation(for control: Policy.Control, memory: LiftMemory) -> SessionConfirmationRequired {
        SessionConfirmationRequired(
            control: control.id,
            step: 2,
            requestId: memory.requestId,
            expiresAt: SessionClock.formatISO(memory.at + SessionStateModel.twoStepWindowMs)
        )
    }

    func authorityLocked(actor: Policy.ActorInfo, scope: Policy.Scope) -> String? {
        if let auth = actor.authorization {
            return "\(auth.kind.rawValue):\(auth.ref)"
        }
        if scope == .knownPerson && identityToken != nil {
            return "account:\(SessionStateModel.identityTokenRef)"
        }
        return nil
    }

    func wrongActor(control: Policy.Control, actor: Policy.ActorInfo) -> SessionPressFailure? {
        let requiredActor: Policy.Actor?
        switch control.payload {
        case let .consentStep(_, _, _, _, a, _, _, _): requiredActor = a
        case let .separateSwitch(_, _, _, _, _, a, _, _, _): requiredActor = a
        default: requiredActor = nil
        }
        if requiredActor == .guardian && actor.type != .guardian { return .needsGuardian }
        if requiredActor == .self && actor.type != .subject { return .needsSelf }
        return nil
    }

    func rightOf(control: Policy.Control, requested: String?) -> String? {
        guard case let .rightLink(rights, _, _, _, _) = control.payload else { return nil }
        if let requested {
            return rights.contains(requested) ? requested : nil
        }
        return rights.count == 1 ? rights[0] : nil
    }

    func stepOneLocked(right: String, scope: Policy.Scope) -> LiftMemory? {
        let key = Self.liftKey(right: right, scope: scope)
        if let mem = lifts[key],
           cancelledOptBackIns[mem.requestId] == nil,
           mirror.pendingOptBackIns.contains(where: { $0.requestId == mem.requestId })
        {
            return mem
        }
        lifts.removeValue(forKey: key)
        guard let pending = mirror.pendingOptBackIns.first(where: {
            $0.right == right && $0.scope == scope && cancelledOptBackIns[$0.requestId] == nil
        }) else {
            return nil
        }
        let queued = outbox.all().first {
            $0.command.requestId == pending.requestId && $0.command.action == .optBackIn && $0.command.step == .one
        }
        return LiftMemory(
            requestId: pending.requestId,
            at: SessionClock.parseISO(pending.at) ?? clock.nowMs(),
            scope: scope,
            actor: pending.actor,
            authority: pending.authority,
            observed: queued?.observed ?? Policy.Observed(
                revisions: confirmedRevisionsLocked(),
                pending: pending.observedPending
            ),
            resultingRevision: resulting[pending.requestId]
        )
    }

    func stepTwoRevision(memory: LiftMemory) async -> String? {
        let stepOneOpen = { [self] () -> Bool in
            lock.withLock {
                openActsForOwnStreamLocked().contains {
                    $0.command.requestId == memory.requestId && $0.command.step == .one
                }
            }
        }
        if stepOneOpen() {
            let isLast = lock.withLock {
                openActsForOwnStreamLocked().last?.command.requestId == memory.requestId
            }
            if isLast {
                return "pending:\(memory.requestId)"
            }
            if options.transport != nil {
                await flush()
            }
        }
        return lock.withLock {
            if let known = memory.resultingRevision ?? resulting[memory.requestId] {
                return known
            }
            if openActsForOwnStreamLocked().contains(where: {
                $0.command.requestId == memory.requestId && $0.command.step == .one
            }) {
                return mirror.pendingOptBackIns.first { $0.requestId == memory.requestId }?.resultingRevision
            }
            return nil
        }
    }

    func pendingOptBackInsLocked(scope: Policy.Scope) -> [SessionPendingOptBackIn] {
        guard let policy = view?.policy else { return [] }
        let env = envelopeForLocked(scope: scope)
        let now = clock.nowMs()
        var out: [SessionPendingOptBackIn] = []
        for definition in policy.rights {
            guard let memory = stepOneLocked(right: definition.id, scope: scope),
                  now - memory.at <= SessionStateModel.twoStepWindowMs
            else { continue }
            let control = env?.controls.first { c in
                if case let .rightLink(rights, _, _, _, _) = c.payload {
                    return rights.contains(definition.id)
                }
                return false
            }
            out.append(SessionPendingOptBackIn(
                requestId: memory.requestId,
                control: control?.id,
                right: definition.id,
                scope: scope,
                expiresAt: SessionClock.formatISO(memory.at + SessionStateModel.twoStepWindowMs)
            ))
        }
        return out
    }

    func noticeForLocked(env: Policy.Envelope?, scope: Policy.Scope, requested: String?) -> Policy.ControlNotice? {
        let notices = view?.policy.notices.filter { $0.scope == scope } ?? []
        if let requested, let match = notices.first(where: { $0.id == requested }) {
            return Policy.ControlNotice(id: match.id, version: match.version)
        }
        if let ack = env?.controls.first(where: { $0.kind == .acknowledge }),
           case let .acknowledge(n) = ack.payload
        {
            return n
        }
        if let shown = notices.first(where: { $0.placement == .firstLayer }) ?? notices.first {
            return Policy.ControlNotice(id: shown.id, version: shown.version)
        }
        return nil
    }

    // MARK: - Record v4 Persistence & Legacy Import

    private func restoreRecordOnInit() {
        var foundV4Record = false
        if let store = options.store,
           let data = store.data(for: recordKey),
           let decoded = StoredStateV4.decode(data)
        {
            let stored = decoded.record
            let fitsProperty = stored.property == options.property
            let fitsSubject = options.subjectId == nil || stored.subject?.subjectId == options.subjectId
            if fitsProperty && fitsSubject {
                foundV4Record = true
                serverDiscarded = decoded.discardedServer
                adoptRecordLocked(stored)
                if let existingId = stored.subject?.subjectId, !existingId.isEmpty {
                    subjectId = existingId
                    minted = false
                    if !legacyImported, let explicitLegacy = options.legacyInput {
                        resolvedLegacyInput = explicitLegacy
                    }
                    return
                }
            }
        }

        // One-time read of legacy pre-v4 storage only when no v4 record has migrated yet.
        if !foundV4Record && !legacyImported {
            if let explicitLegacy = options.legacyInput {
                resolvedLegacyInput = explicitLegacy
            } else if options.testContext == nil, let store = options.store {
                resolvedLegacyInput = SessionLegacyImport.readLegacySwiftStore(store)
            }
        }

        if let explicit = options.subjectId, !explicit.isEmpty {
            subjectId = explicit
            minted = false
        } else if let legacySubjectId = resolvedLegacyInput?.subjectId, !legacySubjectId.isEmpty {
            subjectId = legacySubjectId
            minted = false
        } else {
            subjectId = options.uuid()
            minted = true
        }
    }

    private static func normalizeLegacyWordingOrControlId(_ s: String) -> String {
        if s == "purpose:measurement" { return "purpose:analytics" }
        if s == "control.purpose:measurement" { return "control.purpose:analytics" }
        if s.hasPrefix("control.purpose:measurement.") {
            return "control.purpose:analytics." + s.dropFirst("control.purpose:measurement.".count)
        }
        if s.hasPrefix("control.op:") {
            var out = s
            if out.hasPrefix("control.op:purpose:measurement@") {
                out = "control.op:purpose:analytics@" + out.dropFirst("control.op:purpose:measurement@".count)
            }
            if out.hasSuffix("@measurement") {
                return String(out.dropLast("@measurement".count)) + "@analytics"
            }
            if let range = out.range(of: "@measurement.") {
                return out.replacingCharacters(in: range, with: "@analytics.")
            }
            return out
        }
        if s.hasPrefix("control.sep:") {
            var out = s
            if out.hasPrefix("control.sep:purpose:measurement#") {
                out = "control.sep:purpose:analytics#" + out.dropFirst("control.sep:purpose:measurement#".count)
            }
            if let range = out.range(of: "#measurement#") {
                out = out.replacingCharacters(in: range, with: "#analytics#")
            }
            return out
        }
        return s
    }

    private static func normalizeLegacyCachedInitValue(_ value: Any, key: String?) -> Any {
        if let str = value as? String {
            let normalized = normalizeLegacyWordingOrControlId(str)
            if normalized != str { return normalized }
            if key == "purpose" && str == "measurement" { return "analytics" }
            return str
        }
        if let arr = value as? [Any] {
            let isPurposeList = key == "purposes" || key == "preselected" || key == "alsoServes"
            return arr.map { elem -> Any in
                if isPurposeList, let s = elem as? String, s == "measurement" {
                    return "analytics"
                }
                return normalizeLegacyCachedInitValue(elem, key: nil)
            }
        }
        if let dict = value as? [String: Any] {
            var out: [String: Any] = [:]
            for (k, v) in dict {
                let mappedKey = normalizeLegacyWordingOrControlId(k)
                if mappedKey == k || out[mappedKey] == nil {
                    out[mappedKey] = normalizeLegacyCachedInitValue(v, key: mappedKey)
                }
            }
            return out
        }
        return value
    }

    private static func normalizeLegacyCachedInitData(_ data: Data) -> Data {
        guard let str = String(data: data, encoding: .utf8),
              str.contains("measurement"),
              let obj = try? JSONSerialization.jsonObject(with: data)
        else { return data }
        let normalized = normalizeLegacyCachedInitValue(obj, key: nil)
        return (try? JSONSerialization.data(withJSONObject: normalized)) ?? data
    }

    /// The cached `/init` answers the territory it was fetched for. One fetched for another
    /// territory is not restored, so gates never run on another place's policy. A cache from
    /// before the territory was stored was fetched with none.
    private func restoreCachedInitOnInit() {
        guard let store = options.store,
              let rawData = store.data(for: cachedInitKey),
              let data = Optional(Self.normalizeLegacyCachedInitData(rawData)),
              let output = try? JSONDecoder().decode(SessionInitOutput.self, from: data)
        else { return }
        let cachedTerritory = store.data(for: cachedInitTerritoryKey).map { String(decoding: $0, as: UTF8.self) }
            ?? Self.territoryKey(nil, nil)
        guard cachedTerritory == Self.territoryKey(country, region) else { return }
        view = SessionPolicyView.from(output)
        recompute(persist: false)
    }

    var cachedInitTerritoryKey: String { "\(cachedInitKey).territory" }

    static func territoryKey(_ country: String?, _ region: String?) -> String { "\(country ?? "")|\(region ?? "")" }

    private func adoptRecordLocked(_ stored: StoredStateV4) {
        record = stored
        if let srv = stored.server {
            deviceState = srv.ofScope(.device)
            refreshServerLocked()
            stateConfirmed = true
        }
        for (version, delivery) in stored.deliveries {
            deliveredNotices[version] = delivery.at
        }
        if let imported = stored.imported {
            importRestrictions = imported
        }
        legacyImported = stored.legacyMigrated == true
        if let evs = stored.events {
            for (k, v) in evs { events[k] = v }
        }
        if let storedLifts = stored.lifts {
            for (key, entry) in storedLifts {
                switch entry {
                case let .active(lift):
                    lifts[key] = LiftMemory(
                        requestId: lift.requestId,
                        at: lift.at,
                        scope: lift.scope,
                        actor: lift.actor,
                        authority: lift.authority,
                        observed: lift.observed,
                        resultingRevision: lift.resultingRevision
                    )
                case let .cancelled(c):
                    cancelledOptBackIns[c.requestId] = c.at
                }
            }
        }
        if let recs = stored.receipts {
            for (k, v) in recs { receipts[k] = v }
        }
        if let g = stored.stateGen { stateGen = g }
    }

    private func applyLegacyImportIfNeeded(withoutMirror: Bool) {
        lock.withLock {
            guard !legacyImported, let policy = view?.policy else { return }
            if let input = resolvedLegacyInput, withoutMirror {
                let imported = SessionLegacyImport.importRecords(input, policy: policy)
                let known = Set(importRestrictions.map(\.requestId))
                if record.decisions.isEmpty {
                    legacyDecisions = imported.legacyDecisions
                }
                for act in imported.restrictions where !known.contains(act.requestId) {
                    importRestrictions.append(act)
                }
            }
            resolvedLegacyInput = nil
            legacyImported = true
        }
    }

    private func importAnsweredLocked(_ act: Policy.Act) -> Bool {
        guard let server else { return false }
        let keys = namedKeys(act)
        guard !keys.isEmpty else { return false }
        for key in keys {
            let hasAnswer = server.grants.contains(where: { $0.operation == key })
                || server.refusals.contains(where: { $0.operation == key })
                || server.objections.contains(where: { $0.target == key || $0.target == "operation:\(key)" })
                || server.rights.contains(where: { "right:\($0.right)" == key })
            if !hasAnswer { return false }
        }
        return true
    }

    private func narrowImportLocked(policy: Policy.ResolvedPolicy, act: Policy.Act) -> Policy.Act {
        guard let server else { return act }
        switch act.target {
        case let .operations(ops):
            let remaining = ops.filter { key in
                !server.grants.contains(where: { $0.operation == key })
                    && !server.refusals.contains(where: { $0.operation == key })
            }
            guard remaining.count != ops.count, !remaining.isEmpty else { return act }
            return Policy.Act(
                requestId: act.requestId,
                idempotencyKey: act.idempotencyKey,
                action: act.action,
                target: .operations(remaining),
                scope: act.scope,
                expectedRevision: act.expectedRevision,
                observed: act.observed,
                actor: act.actor,
                verification: act.verification,
                source: act.source,
                step: act.step,
                occurredAt: act.occurredAt,
                observedSignals: act.observedSignals,
                adapters: act.adapters
            )
        default:
            return act
        }
    }

    private func namedKeys(_ act: Policy.Act) -> [String] {
        switch act.target {
        case let .operations(ops): return ops
        case let .purposes(purposes): return purposes.map { "purpose:\($0.rawValue)" }
        case let .right(r): return ["right:\(r)"]
        default: return []
        }
    }

    func persistRecordLocked() {
        // After dispose() nothing new is stored.
        guard !disposed else { return }
        let next = buildRecordLocked()
        record = next
        guard let store = options.store, let data = try? JSONEncoder().encode(next) else { return }
        if store.set(data, for: recordKey) {
            minted = false
        }
    }

    func buildRecordLocked() -> StoredStateV4 {
        let openIds = Set(openActsForOwnStreamLocked().map(\.command.requestId))
        let decisions: [String: StoredDecisionV4]
        if let policy = view?.policy {
            let derived = StoredStateV4.decisionsFromState(
                mirror,
                policy: policy,
                pending: openIds,
                previous: record.decisions
            )
            decisions = derived.isEmpty ? legacyDecisions : derived
        } else {
            decisions = record.decisions
        }
        let context: StoredStateV4.Context? = view.map { v in
            StoredStateV4.Context(
                artifact: v.hashes.artifact,
                policy: v.hashes.policy,
                release: v.hashes.release,
                config: v.hashes.config,
                issuedAt: clock.now(),
                ageBounds: v.ageBounds
            )
        }
        var storedDeliveries: [String: StoredStateV4.Delivery] = [:]
        for (version, at) in deliveredNotices {
            storedDeliveries[version] = StoredStateV4.Delivery(version: version, at: at)
        }
        var storedLifts: [String: StoredLiftEntryV4] = [:]
        for (key, mem) in lifts {
            storedLifts[key] = .active(StoredLiftV4(
                requestId: mem.requestId,
                at: mem.at,
                scope: mem.scope,
                actor: mem.actor,
                authority: mem.authority,
                observed: mem.observed,
                resultingRevision: mem.resultingRevision
            ))
        }
        for (reqId, at) in cancelledOptBackIns {
            storedLifts["cancelled:\(reqId)"] = .cancelled(CancelledLiftV4(requestId: reqId, at: at))
        }
        let hashes = StoredStateV4.Hashes(
            envelope: envelopes[.device]?.hash ?? record.hashes.envelope,
            templateSet: view?.hashes.templateSet ?? record.hashes.templateSet
        )
        return StoredStateV4(
            v: 4,
            subject: StoredStateV4.Subject(subjectId: subjectId),
            property: options.property,
            revision: deviceState?.revision ?? SessionWire.rootRevision,
            context: context,
            decisions: decisions,
            server: deviceState,
            deliveries: storedDeliveries,
            signals: SessionStateModel.signalMemory(state: mirror, previous: record.signals),
            hashes: hashes,
            receipts: receipts.isEmpty ? nil : receipts,
            receiptKeys: actReceipts.isEmpty ? nil : Array(actReceipts.keys).sorted(),
            imported: importRestrictions.isEmpty ? nil : importRestrictions,
            clearGen: clearGen,
            stateGen: stateGen,
            lifts: storedLifts.isEmpty ? nil : storedLifts,
            events: events.isEmpty ? nil : events,
            legacyMigrated: legacyImported ? true : nil
        )
    }

    func bodyOfLocked(_ hash: String) -> Policy.Envelope? {
        if let inMem = bodies[hash] { return inMem }
        if let store = options.store,
           let data = store.data(for: "\(envelopePrefix)\(hash)"),
           let env = try? JSONDecoder().decode(Policy.Envelope.self, from: data)
        {
            bodies[hash] = env
            return env
        }
        return nil
    }

    func persistBodiesLocked(_ hashes: [String?]) {
        guard let store = options.store else { return }
        for case let hash? in hashes {
            guard let env = bodies[hash], let data = try? JSONEncoder().encode(env) else { continue }
            _ = store.set(data, for: "\(envelopePrefix)\(hash)")
        }
    }

    func releaseBodiesLocked(_ hashes: [String?]) {
        let openHashes = Set(outbox.open().compactMap(\.envelopeHash))
        for case let hash? in hashes where !openHashes.contains(hash) {
            bodies.removeValue(forKey: hash)
            _ = options.store?.set(nil, for: "\(envelopePrefix)\(hash)")
        }
    }

    func needsBodyLocked(_ hash: String) -> Bool {
        !sentBodies.contains(hash) && bodyOfLocked(hash) != nil
    }

    func resetSessionLocked(newClearGen: Int, hadActs: Bool) {
        clearGen = newClearGen
        resets += 1
        stateSeq += 1
        if options.subjectId == nil
            && (!minted || server != nil || deviceState != nil || stateGen > 0 || hadActs)
        {
            subjectId = options.uuid()
            minted = true
        }
        deviceState = nil
        personState = nil
        server = nil
        let stream = ownStreamLocked()
        stateGen = outbox.clearedGen(stream: stream)
        personGen = stateGen
        stateConfirmed = true
        awaiting.removeAll()
        mirror = Policy.initialState()
        mirrorPending = []
        deliveredNotices.removeAll()
        routes.removeAll()
        bodies.removeAll()
        sentBodies.removeAll()
        alone.removeAll()
        resulting.removeAll()
        events.removeAll()
        receipts.removeAll()
        actReceipts.removeAll()
        lifts.removeAll()
        cancelledOptBackIns.removeAll()
        localEffective.removeAll()
        draft.removeAll()
        legacyDecisions.removeAll()
        importRestrictions.removeAll()
        resolvedLegacyInput = nil
        legacyImported = true
        dismissed = nil
        record = .empty()
    }

    func sessionViewLocked() -> SessionView {
        SessionView(
            status: status,
            firstLayer: computeFirstLayerLocked(),
            held: ageHeldLocked(),
            pending: openActsForOwnStreamLocked().count,
            policy: view?.hashes.policy,
            revision: server?.revision ?? SessionWire.rootRevision,
            contract: 2
        )
    }

    func diagnostic(_ code: String, _ detail: String?) {
        options.onDiagnostic?(code, detail)
    }
}
