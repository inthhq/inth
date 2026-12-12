import Foundation

// MARK: - ConsentCore Policies Session Backing & Public Session API

extension ConsentCore {
    /// Creates a `ConsentCore` backed directly by a `ConsentSession` (wire schema 3).
    ///
    /// The session's ``SessionOptions/readGpc`` is the only GPC source for this core:
    /// ``setOverrides(_:)`` does not change GPC, and the snapshot reports what the
    /// session reads.
    @_spi(InthInternal) public convenience init(session: ConsentSession) {
        self.init()
        attachSession(session)
    }

    /// The underlying policies session when this core runs on wire schema 3.
    @_spi(InthInternal) public var session: ConsentSession? {
        lock.withLock { activeSession }
    }

    /// The current policy envelope for device scope, or `nil` while pending or held.
    public var envelope: Policy.Envelope? {
        lock.withLock { activeSession }?.currentEnvelope
    }

    /// The first-layer UI owed now (`.choice`, `.notice`, or `.none`).
    public var firstLayer: Policy.FirstLayer {
        lock.withLock { activeSession }?.currentFirstLayer ?? .none
    }

    /// Pending step-1 two-step lifts waiting for confirmation within their window.
    public var pendingOptBackIns: [SessionPendingOptBackIn] {
        lock.withLock { activeSession }?.currentPendingLifts ?? []
    }

    /// The assigned experiment arm for this core's policies session, or `nil` when none is running.
    public var experiment: SessionExperimentAssignment? {
        lock.withLock { activeSession }?.currentExperiment
    }

    /// Theme overrides of the assigned experiment arm, or `nil` for `"control"` or no experiment.
    public var experimentTheme: SessionExperimentArmTheme? {
        lock.withLock { activeSession }?.currentExperimentTheme
    }

    /// Evaluates the policy gate for a purpose, service, or operation synchronously.
    public func policyGate(_ target: SessionHasTarget) -> SessionGateResult {
        guard let session = lock.withLock({ activeSession }) else {
            return SessionGateResult(open: false, reasons: [.policyPending], nextChangeAt: nil)
        }
        return session.gate(target)
    }

    /// Whether the policy gate for a purpose, service, or operation is currently open.
    public func has(_ target: SessionHasTarget) -> Bool {
        if case let .purpose(purpose) = target, let category = ConsentCategory(policyPurpose: purpose) {
            noteRuntimeCategory(category)
        }
        guard let session = lock.withLock({ activeSession }) else { return false }
        return session.has(target)
    }

    /// Whether an activity (such as `.sale` or `.targetedAds`) is currently permitted.
    public func allows(_ activity: Policy.Activity) -> Bool {
        guard let session = lock.withLock({ activeSession }) else { return false }
        return session.allows(activity)
    }

    /// Formatted wording slot from the server's resolved policy wording, or `nil` if absent.
    public func slotText(_ slot: String) -> SessionSlotText? {
        lock.withLock { activeSession }?.slotText(slot)
    }

    /// Records local delivery of a notice version or objection route target.
    public func markDelivered(_ target: String) {
        lock.withLock { activeSession }?.markDelivered(target)
    }

    /// Presses a control in the current policy envelope (accept-all, reject-all, switch, right-link, etc.).
    @discardableResult
    public func press(
        _ control: String,
        options: SessionPressOptions = SessionPressOptions()
    ) async -> SessionPressResult {
        guard let session = lock.withLock({ activeSession }) else {
            return .failed(.policyPending)
        }
        return await session.press(control, options: options)
    }

    /// Saves staged or explicit control choices through the policies session.
    @discardableResult
    public func saveSession(_ options: SessionSaveOptions = SessionSaveOptions()) async -> SessionPressResult {
        guard let session = lock.withLock({ activeSession }) else {
            return .failed(.policyPending)
        }
        return await session.save(options)
    }

    /// Confirms step 2 of a two-step opt-out lift.
    @discardableResult
    public func confirmOptBackIn(
        _ requestId: String,
        source: Policy.ActSource = .customUI
    ) async -> SessionPressResult {
        guard let session = lock.withLock({ activeSession }) else {
            return .failed(.policyPending)
        }
        return await session.confirm(requestId, source: source)
    }

    /// Cancels a pending step-1 two-step lift.
    public func cancelOptBackIn(_ requestId: String) {
        lock.withLock { activeSession }?.cancel(requestId)
    }

    /// Sets the visitor's age input and refreshes the policy view if needed.
    public func setAge(_ age: Policy.AgeInput) async throws {
        guard let session = lock.withLock({ activeSession }) else { return }
        try await session.setAge(age)
    }

    /// Sets the preferred wording language and refreshes the policy view if needed.
    public func setLanguage(_ tag: String?) async {
        guard let session = lock.withLock({ activeSession }) else { return }
        await session.setLanguage(tag)
    }

    /// Sets the handler invoked once when `/v1/consent/state` or `/v1/consent/commands`
    /// returns HTTP 401 (`identity_token_invalid`). Return a fresh token to retry once,
    /// or `nil` to drop signed-in state while keeping device-scope consent.
    public func setOnIdentityTokenExpired(_ handler: (@Sendable () async throws -> String?)?) {
        lock.withLock { activeSession }?.setOnIdentityTokenExpired(handler)
    }

    // MARK: - Internal Session Wiring

    func attachSession(_ session: ConsentSession, emitInitialized: Bool = true) {
        // Contract 1: a save the device could not store is refused, not kept in memory.
        session.refuseUnstoredActs()
        let (initialSnapshot, busPub, fetchPlan, shownEvent): (
            ConsentSnapshot,
            (bus: any TcStorageBusWriting, values: [String: TcBusValue])?,
            SessionIABAssetFetchPlan?,
            SurfaceShownEvent?
        ) = lock.withLock {
            bootstrapped = true
            activeSession = session
            restoredFromStore = session.currentRecord.server != nil || session.currentView != nil
            hydrateSessionIABAssetsLocked(session: session)
            let plan = syncSessionIABLocked(session)
            let previous = currentSnapshot
            var projected = projectSessionSnapshotLocked(session, bumpRevision: session.currentView != nil)
            // A session that already started can owe a banner from the first snapshot: it counts
            // as shown now, as `handleSessionDidChange` stamps one that appears later.
            let shown = Self.shownSurface(previous: previous, next: projected, sessionReady: session.currentStatus == .ready)
            var shownEvent: SurfaceShownEvent?
            if let shown, projected.surfaceShownAt[shown] == nil {
                let shownAt = session.clock.wallMs()
                projected.surfaceShownAt[shown] = shownAt
                shownEvent = SurfaceShownEvent(surface: shown, shownAt: shownAt, snapshot: projected,
                    experiment: exposedExperimentLocked(session, snapshot: projected))
            }
            currentSnapshot = projected
            scheduleSessionDeadlineLocked(session)
            let bus = sessionStorageBusPublicationLocked(session)
            return (projected, bus, plan, shownEvent)
        }
        if let busPub {
            busPub.bus.write(busPub.values)
        }
        let unsubscribe = session.subscribe { [weak self] _ in
            self?.handleSessionDidChange()
        }
        let unsubscribeChoices = session.observeChoices { [weak self] choice in
            self?.handleSessionChoice(choice)
        }
        lock.withLock {
            sessionUnsubscribe = unsubscribe
            sessionChoiceUnsubscribe = unsubscribeChoices
        }
        if let fetchPlan {
            scheduleSessionIABAssetFetch(plan: fetchPlan)
        }
        if emitInitialized {
            events.emit(.initialized)
        }
        observers.notify(initialSnapshot)
        if let shownEvent {
            events.emit(.surfaceShown(shownEvent))
        }
    }

    func bootstrapSession(_ config: CoreConfig) {
        let gpcFlag = sessionGpc
        lock.withLock {
            gpcFlag.set(GpcSignal.derive(override: overrides.gpc, detected: config.gpc ?? false).active)
        }
        var options = SessionOptions(
            property: config.property,
            transport: config.sessionTransport,
            store: config.store,
            clock: SessionClock(wallClock: config.now),
            uuid: config.makeIdempotencyKey,
            autoFlush: true,
            dryRun: config.dryRun,
            testContext: config.testContext,
            initialAge: config.initialAge,
            initialLanguage: config.initialLanguage ?? config.overrides.language,
            initialCountry: config.overrides.country,
            initialRegion: config.overrides.region,
            hydrateCachedInit: config.hydrateCachedInit,
            onDiagnostic: { [weak self] code, detail in
                guard let self else { return }
                if code == "init-failed" || code == "policies-unconfigured" {
                    let info = CoreErrorInfo(code: code, message: detail ?? code)
                    self.lock.withLock { self.sessionDiagnosticError = info }
                    self.events.emit(.error(info))
                }
            },
            onIdentityTokenExpired: config.onIdentityTokenExpired,
            experiment: config.experiment,
            identityToken: config.identityToken,
            // The declared and registered categories; nothing declared offers `necessary` alone.
            choicePurposes: lock.withLock { declaredChoicePurposesLocked() },
            readGpc: { gpcFlag.get() }
        )
        // The session's timers (a failed send's retry, a first `/state` read's retry) run
        // where the core's do.
        options.scheduler = config.scheduler
        // A send the session starts after a press is the core's scheduled work too.
        options.runInBackground = { [weak self] job in
            guard let self else {
                Task { await job() }
                return
            }
            self.trackSessionWork(job)
        }
        let session = ConsentSession(options.withCodeVendors(config.codeVendors))
        session.refuseUnstoredActs()

        let (initialSnapshot, busPub, fetchPlan): (
            ConsentSnapshot,
            (bus: any TcStorageBusWriting, values: [String: TcBusValue])?,
            SessionIABAssetFetchPlan?
        ) = lock.withLock {
            activeSession = session
            restoredFromStore = session.currentRecord.server != nil || session.currentView != nil
            hydrateSessionIABAssetsLocked(session: session)
            let plan = syncSessionIABLocked(session)
            let projected = projectSessionSnapshotLocked(session, bumpRevision: restoredFromStore)
            currentSnapshot = projected
            scheduleSessionDeadlineLocked(session)
            let bus = sessionStorageBusPublicationLocked(session)
            return (projected, bus, plan)
        }

        if let busPub {
            busPub.bus.write(busPub.values)
        }

        let unsubscribe = session.subscribe { [weak self] _ in
            self?.handleSessionDidChange()
        }
        let unsubscribeChoices = session.observeChoices { [weak self] choice in
            self?.handleSessionChoice(choice)
        }
        lock.withLock {
            sessionUnsubscribe = unsubscribe
            sessionChoiceUnsubscribe = unsubscribeChoices
        }

        if let fetchPlan {
            scheduleSessionIABAssetFetch(plan: fetchPlan)
        }

        events.emit(.initialized)
        observers.notify(initialSnapshot)

        if config.dryRun {
            NSLog("%@", "Inth: dryRun is on. Consent records are dropped, not queued or sent.")
        }

        scheduleSessionWork { [weak self] in
            await session.start()
            self?.handleSessionDidChange(emitRefreshEvent: true)
        }
    }

    func handleSessionDidChange(emitRefreshEvent: Bool = false) {
        let result: (
            snapshot: ConsentSnapshot,
            changed: Bool,
            error: CoreErrorInfo?,
            busPub: (bus: any TcStorageBusWriting, values: [String: TcBusValue])?,
            fetchPlan: SessionIABAssetFetchPlan?,
            followUps: [CoreEvent]
        )? = lock.withLock {
            // Work a disposed core started still lands here. It publishes nothing: the bus,
            // observers and events belong to whichever core runs now.
            guard !disposedLocked, let session = activeSession else { return nil }
            let previous = currentSnapshot
            let fetchPlan = syncSessionIABLocked(session)
            var projected = projectSessionSnapshotLocked(session, bumpRevision: true)
            projected.surfaceShownAt = previous.surfaceShownAt
            // Web's `resolveShownSurface` and `stampSurfaceShownAt`: the banner's first
            // impression is when it is owed on a ready session, once per core.
            let shown = Self.shownSurface(
                previous: previous,
                next: projected,
                sessionReady: session.currentStatus == .ready
            )
            let shownAt = shown.map { _ in session.clock.wallMs() }
            if let shown, let shownAt, projected.surfaceShownAt[shown] == nil {
                projected.surfaceShownAt[shown] = shownAt
            }
            let changed = snapshotDiffers(previous, projected)
            var followUps: [CoreEvent] = []
            if changed {
                currentSnapshot = projected
                if session.currentRecord.server != nil || session.currentView != nil {
                    persistedRevision = projected.revision
                }
                let adopted = currentSnapshot
                if previous.effectivePermissions != adopted.effectivePermissions {
                    followUps.append(.permissionsChanged(PermissionsChangedEvent(
                        snapshot: adopted,
                        previous: previous.effectivePermissions
                    )))
                }
                if let shown, let shownAt {
                    followUps.append(.surfaceShown(SurfaceShownEvent(
                        surface: shown,
                        shownAt: shownAt,
                        snapshot: adopted,
                        experiment: exposedExperimentLocked(session, snapshot: adopted)
                    )))
                }
            }
            // Before observers run: one of them may commit again.
            let commit = session.currentCommitSeq
            if commit > 0, committedSnapshots[commit] == nil {
                committedSnapshots[commit] = currentSnapshot
                committedSnapshots = committedSnapshots.filter { $0.key > commit - 16 }
            }
            scheduleSessionDeadlineLocked(session)
            let err = session.currentStatus == .failed ? sessionDiagnosticError : nil
            let busPub = sessionStorageBusPublicationLocked(session)
            if let unclaimed = session.currentView?.unclaimed, !sessionUnclaimedWarned {
                sessionUnclaimedWarned = true
                NSLog("%@", InthBuild.unclaimedSandboxWarning(expiresAt: unclaimed.expiresAt))
            }
            return (currentSnapshot, changed, err, busPub, fetchPlan, followUps)
        }
        guard let result else { return }
        if let busPub = result.busPub {
            busPub.bus.write(busPub.values)
        }
        if let fetchPlan = result.fetchPlan {
            scheduleSessionIABAssetFetch(plan: fetchPlan)
        }
        if result.changed {
            observers.notify(result.snapshot)
            events.emit(.snapshot(revision: result.snapshot.revision))
            for event in result.followUps {
                events.emit(event)
            }
        }
        if let err = result.error {
            events.emit(.error(err))
        }
        flushPendingRuntimeCategoryWarnings()
    }

    /// Keep one timer for the snapshot's next deadline. A grant reaching its maximum age changes
    /// the gates with no other event, so the session recomputes then and its change notification
    /// republishes the snapshot, the gates and the TC storage bus. Caller holds `lock`.
    func scheduleSessionDeadlineLocked(_ session: ConsentSession) {
        let now = session.clock.nowMs()
        let at = currentSnapshot.nextDeadline.flatMap { $0 > now ? $0 : nil }
        guard at != sessionDeadlineAt else { return }
        sessionDeadlineTask?.cancel()
        sessionDeadlineTask = nil
        sessionDeadlineAt = at
        guard let at, !disposedLocked else { return }
        let sleep = sleepUntilDeadline
        // Weak: a deadline a year out must not keep an abandoned core alive until then.
        sessionDeadlineTask = Task.detached { [weak self] in
            do { try await sleep(at - now + 1) } catch { return }
            guard !Task.isCancelled else { return }
            self?.sessionDeadlineReached(at)
        }
    }

    private func sessionDeadlineReached(_ at: Int64) {
        let session: ConsentSession? = lock.withLock {
            guard sessionDeadlineAt == at, !disposedLocked else { return nil }
            sessionDeadlineTask = nil
            sessionDeadlineAt = nil
            return activeSession
        }
        session?.recompute()
    }

    /// The surface `next` shows for the first time. Web's `resolveShownSurface`: the
    /// banner counts once, when it is owed and the session is ready or it just
    /// became owed; the dialog counts each time it opens.
    static func shownSurface(
        previous: ConsentSnapshot,
        next: ConsentSnapshot,
        sessionReady: Bool
    ) -> PromptSurface? {
        if previous.surfaceShownAt.banner == nil,
           next.activeUI == .banner,
           previous.activeUI != .banner || sessionReady
        {
            return .banner
        }
        if previous.activeUI != .dialog, next.activeUI == .dialog {
            return .dialog
        }
        return nil
    }

    /// The arm an event reports: the visitor's arm once the banner showed it.
    /// Web's `exposedExperiment`. Caller holds `lock`.
    func exposedExperimentLocked(
        _ session: ConsentSession,
        snapshot: ConsentSnapshot
    ) -> SessionExperimentAssignment? {
        snapshot.surfaceShownAt.banner == nil ? nil : session.currentExperiment
    }

    /// Whether the project `/init` served is an unclaimed temporary sandbox: its expiry,
    /// or `nil`. Web's `snapshot.unclaimed`. A release build can't install against a
    /// sandbox host, so this is for a debug build's banner or log.
    public var unclaimed: SessionUnclaimed? {
        lock.withLock { activeSession }?.currentView?.unclaimed
    }

    /// Code-declared vendors a preferences screen shows a switch for, with whether
    /// each is switched off. Empty while no policy is ready, under an IAB policy, or
    /// on a core without the policies session. Web's `codeVendors.declared`.
    public func codeVendors() -> [SessionCodeVendor] {
        lock.withLock { activeSession }?.currentCodeVendors ?? []
    }

    /// Records switch positions for code-declared vendors on this device: `false`
    /// switches one off, so ``has(_:)`` answers `false` for it whatever its category
    /// says. Ids without a switch are ignored. Nothing is sent to the backend, as on
    /// the web. A ``reset()`` forgets them.
    ///
    /// - Returns: `false` when the store refused the write; nothing changed then.
    @discardableResult
    public func saveCodeVendors(_ decisions: [String: Bool], actionAtMs: Int64? = nil) -> Bool {
        guard !isDisposed, let session = lock.withLock({ activeSession }) else { return false }
        return session.saveCodeVendors(decisions, actionAtMs: actionAtMs)
    }

    /// Announces a choice the session committed. Web's `choiceRecordedEventOf`.
    func handleSessionChoice(_ choice: SessionCommittedChoice) {
        let event: ChoiceRecordedEvent? = lock.withLock {
            guard !isDisposedLocked, let session = activeSession else { return nil }
            let snapshot = committedSnapshots[choice.commitSeq] ?? currentSnapshot
            let uiSource: SaveUISource
            switch choice.source {
            case .banner: uiSource = .banner
            case .dialog: uiSource = .dialog
            case .widget: uiSource = .widget
            default: uiSource = .none
            }
            let consentAction: ConsentAction
            switch choice.controlKind {
            case Policy.ControlKind.acceptAll.rawValue: consentAction = .all
            case Policy.ControlKind.rejectAll.rawValue, "close", "continue": consentAction = .necessary
            default: consentAction = .custom
            }
            var timeToDecisionMs: Int64?
            let surface: PromptSurface? = uiSource == .banner ? .banner : uiSource == .dialog ? .dialog : nil
            if let surface, let shownAt = snapshot.surfaceShownAt[surface], choice.actionAt >= shownAt {
                timeToDecisionMs = choice.actionAt - shownAt
            }
            return ChoiceRecordedEvent(
                snapshot: snapshot,
                confirmed: choice.confirmed,
                actionAt: choice.actionAt,
                uiSource: uiSource,
                consentAction: consentAction,
                timeToDecisionMs: timeToDecisionMs,
                experiment: exposedExperimentLocked(session, snapshot: snapshot)
            )
        }
        if let event {
            events.emit(.choiceRecorded(event))
        }
    }

    // MARK: - Session-Backed IAB Reads (Caller Holds `lock`)

    func sessionIABConsentLocked(_ session: ConsentSession) -> IABCommittedConsent? {
        guard session.currentView != nil, session.currentStatus != .failed,
              sessionIabAdapter != nil
        else { return nil }
        return sessionCommittedIAB
    }

    func sessionIsIABAllowedLocked(
        _ session: ConsentSession,
        vendorId: Int,
        purposeId: Int,
        basis: IABLegalBasis
    ) -> Bool {
        guard session.currentView != nil, session.currentStatus != .failed,
              sessionIabAdapter != nil,
              let consent = sessionCommittedIAB,
              let gvl = sessionGvl
        else { return false }
        return SessionIAB.evaluateVendorAllowed(
            vendorId: vendorId,
            purposeId: purposeId,
            basis: basis,
            consent: consent,
            gvl: gvl,
            gates: session.currentGates,
            policy: session.currentPolicy
        )
    }

    func sessionIABStatusLocked(_ session: ConsentSession) -> IABLifecycleStatus {
        guard session.currentView != nil, session.currentStatus != .failed else {
            return IABLifecycleStatus(
                availability: config?.iab == nil ? .unavailable : .missing,
                requiresConsent: false,
                revision: currentSnapshot.revision,
                vendorListVersion: nil,
                policyVersion: nil
            )
        }
        guard sessionIabAdapter != nil else {
            return IABLifecycleStatus(
                availability: .unavailable,
                requiresConsent: false,
                revision: currentSnapshot.revision,
                vendorListVersion: nil,
                policyVersion: nil
            )
        }
        let availability: IABListAvailability
        if sessionIabConfig == nil {
            availability = .unavailable
        } else if sessionGvl == nil {
            availability = .missing
        } else {
            availability = sessionGvlFromCache ? .cached : .fresh
        }
        return IABLifecycleStatus(
            availability: availability,
            requiresConsent: sessionCommittedIAB == nil || sessionGvl == nil,
            revision: currentSnapshot.revision,
            vendorListVersion: sessionGvl?.vendorListVersion,
            policyVersion: sessionGvl?.tcfPolicyVersion
        )
    }

    func sessionAdditionalConsentStatusLocked() -> IABListAvailability {
        guard let adapter = sessionIabAdapter, sessionIabConfig != nil else {
            return .unavailable
        }
        if sessionAdTechProvidersList != nil {
            return sessionGvlFromCache ? .cached : .fresh
        }
        if adapter.additionalConsent?.providers.isEmpty == false {
            return .missing
        }
        return .unavailable
    }

    func sessionOpenIABDraftLocked(_ session: ConsentSession) -> IABDraft? {
        guard session.currentView != nil, session.currentStatus != .failed,
              sessionIabAdapter != nil, sessionIabConfig != nil, sessionGvl != nil
        else { return nil }
        return IABDraft(
            revision: currentSnapshot.revision,
            choices: sessionCommittedIAB?.choices ?? IABChoices()
        )
    }

    func sessionIABAcceptAllChoicesLocked(_ session: ConsentSession) -> IABChoices? {
        guard session.currentView != nil, session.currentStatus != .failed,
              sessionIabAdapter != nil,
              let configuration = sessionIabConfig,
              let gvl = sessionGvl
        else { return nil }
        return IABAuthority.accepting(
            gvl,
            configuration: configuration,
            adTechProviders: sessionAdTechProvidersList?.providers.map(\.id),
            customVendors: sessionCustomVendors
        )
    }

    func sessionIABPresentationLocked(_ session: ConsentSession) -> IABPresentation? {
        guard sessionIabAdapter != nil,
              let configuration = sessionIabConfig,
              let list = sessionGvl
        else { return nil }
        let canEdit = session.currentView != nil && session.currentStatus != .failed
        let draft = IABDraft(
            revision: currentSnapshot.revision,
            choices: sessionCommittedIAB?.choices ?? IABChoices()
        )
        let active = list.activeVendors
        return IABPresentation(
            canEdit: canEdit,
            draft: draft,
            list: list,
            vendors: Dictionary(uniqueKeysWithValues: active.map { ($0.id, configuration.disclosure(for: $0)) }),
            adTechProviders: sessionAdTechProvidersList?.providers,
            customVendors: sessionCustomVendors,
            consentStorageMaxDays: SessionIAB.consentMaxDays(from: session.currentPolicy, nowMs: session.clock.nowMs()),
            language: configuration.consentLanguage
        )
    }

    func rebuildSessionTcStorageBus(_ session: ConsentSession) {
        let busPub: (bus: any TcStorageBusWriting, values: [String: TcBusValue])? = lock.withLock {
            _ = syncSessionIABLocked(session, forceRestore: true)
            return sessionStorageBusPublicationLocked(session)
        }
        if let busPub {
            busPub.bus.write(busPub.values)
        }
    }

    // MARK: - Session IAB Sync, Asset Cache & Storage Bus

    struct SessionIABAssetFetchPlan: Sendable {
        let key: String
        let transport: any SessionTransport
        let store: (any ConsentStore)?
        let testContext: String?
        let needGvl: Bool
        let vendors: [Int]?
        let gvlUrl: URL?
        let needAtp: Bool
        let atpProviders: [Int]
        let atpUrl: URL?
        let nowMs: Int64
    }

    private func sessionGvlCacheKeyLocked(session: ConsentSession) -> String {
        let isTest = (config?.testContext ?? session.options.testContext) != nil
        return isTest ? SessionStorageKey.testIabGvl : SessionStorageKey.iabGvl
    }

    private func sessionAtpCacheKeyLocked(session: ConsentSession) -> String {
        let isTest = (config?.testContext ?? session.options.testContext) != nil
        return isTest ? SessionStorageKey.testIabAtp : SessionStorageKey.iabAtp
    }

    private func sessionListIdentitiesKeyLocked(session: ConsentSession) -> String {
        let isTest = (config?.testContext ?? session.options.testContext) != nil
        return isTest ? SessionStorageKey.testIabLists : SessionStorageKey.iabLists
    }

    /// How many saved TC strings keep their list identity, newest last: the Kotlin core's four.
    private static let maxListIdentities = 4

    private struct StoredListIdentity: Codable {
        let tcString: String
        let identity: String
        let objections: SessionIAB.Objections?
    }

    /// A TC string can be identical for different people. Only restore the local objection
    /// details for the device and account that saved them, without copying their identifiers.
    private func objectionScope(_ session: ConsentSession, subjectId: String, externalId: String?) -> String? {
        try? Policy.digest(type: "iab-objections", value: [session.options.property, subjectId, externalId])
    }

    private func storedListIdentityLocked(for tcString: String, session: ConsentSession) -> StoredListIdentity? {
        guard let store = config?.store ?? session.options.store,
              let raw = store.data(for: sessionListIdentitiesKeyLocked(session: session)),
              let entries = try? InthJSON.decode([StoredListIdentity].self, from: raw)
        else { return nil }
        return entries.last { $0.tcString == tcString }
    }

    /// The TC string records which interests are on, but an off bit alone cannot tell us
    /// whether the person explicitly objected. Keep just those IDs with the matching decision.
    private func rememberListIdentityLocked(_ identity: String, for decision: IABCommittedConsent, session: ConsentSession) {
        guard let store = config?.store ?? session.options.store else { return }
        let choices = decision.choices
        var objections: SessionIAB.Objections?
        if !choices.purposeObjections.isEmpty || !choices.vendorObjections.isEmpty,
           let scope = objectionScope(session, subjectId: decision.subjectId, externalId: decision.externalId) {
            objections = SessionIAB.Objections(scope: scope, purposes: choices.purposeObjections, vendors: choices.vendorObjections)
        }
        Self.rememberListIdentity(identity, for: decision.tcString, in: store,
                                  key: sessionListIdentitiesKeyLocked(session: session), objections: objections)
    }

    static func rememberListIdentity(
        _ identity: String, for tcString: String, in store: any ConsentStore, key: String,
        objections: SessionIAB.Objections? = nil
    ) {
        var entries = store.data(for: key).flatMap { try? InthJSON.decode([StoredListIdentity].self, from: $0) } ?? []
        entries.removeAll { $0.tcString == tcString }
        entries.append(StoredListIdentity(tcString: tcString, identity: identity, objections: objections))
        guard let data = try? InthJSON.encode(Array(entries.suffix(maxListIdentities))) else { return }
        _ = store.set(data, for: key)
    }

    private func hydrateSessionIABAssetsLocked(session: ConsentSession) {
        if let configuredGvl = config?.gvl {
            sessionBaseGvl = configuredGvl
            sessionGvlFetchedAt = session.clock.wallMs()
            sessionGvlFromCache = false
            sessionAssetMachineLocked().send(.hydrated(fromCache: false))
            persistSessionGvl(
                configuredGvl,
                fetchedAt: session.clock.wallMs(),
                store: config?.store ?? session.options.store,
                key: sessionGvlCacheKeyLocked(session: session)
            )
        } else if sessionBaseGvl == nil,
                  let store = config?.store ?? session.options.store,
                  let raw = store.data(for: sessionGvlCacheKeyLocked(session: session)),
                  let cached = try? InthJSON.decode(GlobalVendorList.self, from: raw)
        {
            sessionBaseGvl = cached
            sessionGvlFetchedAt = store.data(for: Self.fetchedAtKey(sessionGvlCacheKeyLocked(session: session)))
                .flatMap { Int64(String(decoding: $0, as: UTF8.self)) }
            sessionGvlFromCache = true
            sessionAssetMachineLocked().send(.hydrated(fromCache: true))
        }

        if let configuredAtp = config?.adTechProviders {
            let list = AdditionalConsentList(providers: configuredAtp, fetchedAt: session.clock.nowMs())
            sessionAdTechProvidersList = list
            persistSessionAtp(list, store: config?.store ?? session.options.store, key: sessionAtpCacheKeyLocked(session: session))
        } else if sessionAdTechProvidersList == nil,
                  let store = config?.store ?? session.options.store,
                  let raw = store.data(for: sessionAtpCacheKeyLocked(session: session)),
                  let cached = try? InthJSON.decode(AdditionalConsentList.self, from: raw)
        {
            sessionAdTechProvidersList = cached
        }

        if let custom = config?.customVendors, !custom.isEmpty {
            sessionCustomVendors = custom
        }
    }

    private func persistSessionGvl(_ gvl: GlobalVendorList, fetchedAt: Int64, store: (any ConsentStore)?, key: String) {
        guard let store, let data = try? InthJSON.encode(gvl) else { return }
        _ = store.set(data, for: key)
        _ = store.set(Data(String(fetchedAt).utf8), for: Self.fetchedAtKey(key))
    }

    /// Where the fetch time of the vendor list cached under `key` is stored.
    static func fetchedAtKey(_ key: String) -> String { "\(key).fetchedAt" }

    /// Whether the session's vendor list is younger than ``CoreConfig/iabListMaxAgeMs``. A stale
    /// list is fetched again; until then IAB saves are refused and no saved TC string stands.
    /// Caller holds `lock`.
    func sessionIABListUsableLocked(_ session: ConsentSession) -> Bool {
        guard sessionBaseGvl != nil, let fetched = sessionGvlFetchedAt else { return false }
        let now = session.clock.wallMs()
        return now >= fetched && now - fetched < sessionIABListMaxAgeMs
    }

    /// When the session's vendor list goes stale, on the session's timeline. Caller holds `lock`.
    func sessionIABListDeadlineLocked(_ session: ConsentSession) -> Int64? {
        guard sessionIabAdapter != nil, sessionIABListUsableLocked(session), let fetched = sessionGvlFetchedAt else { return nil }
        return fetched + sessionIABListMaxAgeMs + session.clock.offsetMs
    }

    private var sessionIABListMaxAgeMs: Int64 { config?.iabListMaxAgeMs ?? 604_800_000 }

    private func persistSessionAtp(_ list: AdditionalConsentList, store: (any ConsentStore)?, key: String) {
        guard let store, let data = try? InthJSON.encode(list) else { return }
        _ = store.set(data, for: key)
    }

    /// Synchronizes session IAB adapter config, narrowed GVL, and restored/narrowed TCF consent.
    /// Caller holds `lock`. Returns an async fetch plan when GVL or ATP needs to be fetched.
    @discardableResult
    private func syncSessionIABLocked(
        _ session: ConsentSession,
        forceRestore: Bool = false
    ) -> SessionIABAssetFetchPlan? {
        guard let view = session.currentView, session.currentStatus != .failed else {
            return nil
        }
        guard let adapter = SessionTCFAdapter.find(in: view.adapters) else {
            sessionIabAdapter = nil
            sessionIabConfig = nil
            sessionGvl = nil
            sessionGvlIdentity = nil
            sessionCommittedIAB = nil
            sessionIabLastRestoreKey = nil
            sessionIabAskAgain = nil
            return nil
        }

        sessionIabAdapter = adapter
        let resolvedConfig = adapter.resolveConfiguration(
            fallback: config?.iab,
            wordingLanguage: view.wording.language
        )
        sessionIabConfig = resolvedConfig
        let activeVendors = adapter.resolveVendors(fallback: config?.vendors)

        if let base = sessionBaseGvl {
            let narrowed = base.narrowed(toVendorIds: activeVendors)
            sessionGvl = narrowed
            if let held = sessionGvlIdentity, held.vendors == activeVendors, held.base == base {
                // The same list in the same scope: the same identity.
            } else {
                sessionGvlIdentity = (base, activeVendors, try? IABAuthority.listIdentity(narrowed))
            }
        } else {
            sessionGvl = nil
            sessionGvlIdentity = nil
        }

        // Restore and narrow stored adapter record from session state. A stale list carries no
        // saved TC string until it is fetched again.
        let listUsable = sessionIABListUsableLocked(session)
        let stored = session.currentAdapterRecords(scope: .device)[.iabTCF]
        if listUsable, let stored, let effectiveConfig = resolvedConfig, let gvl = sessionGvl {
            let gatesSig = session.currentGates
                .sorted { $0.key < $1.key }
                .map { "\($0.key):\($0.value.open ? 1 : 0)" }
                .joined(separator: "|")
            // The Google ATP providers a saved grant may stand for: those the policy names and,
            // once it is here, Google's list for them carries. A policy without an
            // `additionalConsent` section names none, as one with an empty list: a list an earlier
            // policy loaded keeps no grant alive.
            let policyProviders = Set(adapter.additionalConsent?.providers ?? [])
            let listProviders = sessionAdTechProvidersList.map { Set($0.providers.map(\.id)) }
            let listed = listProviders.map { policyProviders.intersection($0) } ?? policyProviders
            let restrictionsSig = effectiveConfig.publisherRestrictions
                .map { "\($0.purposeId):\($0.type):\($0.vendorIds.sorted().map(String.init).joined(separator: ","))" }
                .sorted()
                .joined(separator: ";")
            let settingsSig = "\(effectiveConfig.cmpId)|\(effectiveConfig.cmpVersion)|\(effectiveConfig.publisherCountryCode)|\(effectiveConfig.consentScreen)|\(effectiveConfig.consentLanguage)|\(restrictionsSig)"
            // The disclosures the saved decision was made against, and the ones held now.
            let listIdentity = sessionGvlIdentity?.identity
            let saved = storedListIdentityLocked(for: stored.output, session: session)
            let savedIdentity = saved?.identity
                ?? (sessionPendingCommittedIAB?.tcString == stored.output ? sessionPendingListIdentity : nil)
            let subjectId = session.currentSubjectId
            let objections = saved?.objections.flatMap {
                $0.scope == objectionScope(session, subjectId: subjectId, externalId: user?.externalId) ? $0 : nil
            }
            let restoreKey = "\(objections?.scope ?? "")|\(stored.output)|\(stored.nativeInput ?? "")|\(gatesSig)|\(settingsSig)|\(listed.sorted().map(String.init).joined(separator: ","))|\(gvl.vendorListVersion)|\(listIdentity ?? "")|\(savedIdentity ?? "")"
            if !forceRestore && restoreKey == sessionIabLastRestoreKey {
                // Nothing the restore reads has changed.
            } else if listIdentity == nil || savedIdentity != listIdentity {
                // A decision made against other disclosures is not this list's: it is dropped and
                // the person is asked again, as the Kotlin core does. That covers an added or
                // removed vendor, a changed purpose or legal basis, a new TCF policy version, and
                // a decision saved before identities were recorded. A republished list with the
                // same disclosures (only `vendorListVersion` or `lastUpdated` moved) keeps it.
                sessionCommittedIAB = nil
                sessionIabLastRestoreKey = restoreKey
                sessionIabAskAgain = stored.output
            } else {
                let previous = sessionPendingCommittedIAB ?? sessionCommittedIAB
                sessionCommittedIAB = SessionIAB.restoreAndNarrow(
                    record: stored,
                    configuration: effectiveConfig,
                    gvl: gvl,
                    gates: session.currentGates,
                    policy: view.policy,
                    subjectId: subjectId,
                    externalId: user?.externalId,
                    fingerprint: view.hashes.policy,
                    additionalConsentList: sessionAdTechProvidersList,
                    listedAdTechProviders: listed,
                    customVendors: sessionCustomVendors,
                    previous: previous,
                    savedObjections: objections
                )
                sessionIabLastRestoreKey = restoreKey
                let asksAgain = sessionCommittedIAB == nil
                    && SessionIAB.restrictionsChanged(stored, configuration: effectiveConfig, gvl: gvl)
                sessionIabAskAgain = asksAgain ? stored.output : nil
            }
        } else {
            sessionCommittedIAB = nil
            sessionIabLastRestoreKey = nil
            // Without a saved decision there is nothing to ask again for. A list that is loading
            // again keeps the question open until it can be read.
            if stored == nil { sessionIabAskAgain = nil }
        }

        // Plan async asset fetch if GVL or configured ATP list is still missing.
        let needGvl = sessionBaseGvl == nil || !listUsable
        let configuredAtpIds = adapter.additionalConsent?.providers ?? []
        let needAtp = !configuredAtpIds.isEmpty && sessionAdTechProvidersList == nil
        guard (needGvl || needAtp), let transport = config?.sessionTransport ?? session.options.transport else {
            return nil
        }
        // A list that went stale is a new load: its fetch time is part of the key.
        let loadKey = "\(needGvl ? 1 : 0)|\(sessionGvlFetchedAt.map(String.init) ?? "")|\(activeVendors?.map(String.init).joined(separator: ",") ?? "")|\(adapter.gvlUrl ?? "")|\(needAtp ? 1 : 0)|\(configuredAtpIds.map(String.init).joined(separator: ","))|\(adapter.additionalConsent?.url ?? "")"
        // One fetch per key, and none for a key still waiting out a failure's backoff.
        let assets = sessionAssetMachineLocked()
        let before = assets.state
        assets.send(.plan(loadKey))
        guard assets.state != before, case .loading = assets.state else { return nil }
        return SessionIABAssetFetchPlan(
            key: loadKey,
            transport: transport,
            store: config?.store ?? session.options.store,
            testContext: config?.testContext ?? session.options.testContext,
            needGvl: needGvl,
            vendors: activeVendors,
            gvlUrl: adapter.gvlUrl.flatMap(URL.init(string:)),
            needAtp: needAtp,
            atpProviders: configuredAtpIds,
            atpUrl: adapter.additionalConsent?.url.flatMap(URL.init(string:)),
            nowMs: session.clock.nowMs()
        )
    }

    private func scheduleSessionIABAssetFetch(plan: SessionIABAssetFetchPlan) {
        scheduleSessionWork { [weak self] in
            var fetchedGvl: GlobalVendorList?
            var fetchedAtp: [AdTechProvider]?
            var failure: String?
            if plan.needGvl {
                do {
                    fetchedGvl = try await plan.transport.fetchGVL(vendorIds: plan.vendors, url: plan.gvlUrl)
                } catch {
                    failure = "The vendor list could not be fetched: \(error)"
                }
            }
            if plan.needAtp {
                do {
                    fetchedAtp = try await plan.transport.fetchAdTechProviders(
                        providerIds: plan.atpProviders,
                        url: plan.atpUrl
                    )
                } catch {
                    failure = (failure.map { $0 + " " } ?? "") + "The Google ATP list could not be fetched: \(error)"
                }
            }
            // A list asked for and not served is a failed fetch too: without one the
            // next session change would ask again at once.
            if failure == nil, plan.needGvl, fetchedGvl == nil {
                failure = "The vendor list fetch answered with no list."
            } else if failure == nil, plan.needAtp, fetchedAtp == nil {
                failure = "The Google ATP list fetch answered with no list."
            }
            guard let self else { return }
            let didUpdate: Bool = self.lock.withLock {
                guard !self.isDisposedLocked else { return false }
                let assets = self.sessionAssetMachineLocked()
                if failure != nil {
                    assets.send(.fetchFailed(key: plan.key))
                } else {
                    assets.send(.fetched(key: plan.key, fromCache: plan.needGvl ? false : self.sessionGvlFromCache))
                }
                var updated = false
                if let gvl = fetchedGvl {
                    let fetchedAt = self.activeSession?.clock.wallMs() ?? self.config?.now() ?? plan.nowMs
                    self.sessionBaseGvl = gvl
                    self.sessionGvlFetchedAt = fetchedAt
                    self.sessionGvlFromCache = false
                    let gvlKey = plan.testContext != nil ? SessionStorageKey.testIabGvl : SessionStorageKey.iabGvl
                    self.persistSessionGvl(gvl, fetchedAt: fetchedAt, store: plan.store, key: gvlKey)
                    updated = true
                }
                if let atp = fetchedAtp {
                    let list = AdditionalConsentList(providers: atp, fetchedAt: plan.nowMs)
                    self.sessionAdTechProvidersList = list
                    let atpKey = plan.testContext != nil ? SessionStorageKey.testIabAtp : SessionStorageKey.iabAtp
                    self.persistSessionAtp(list, store: plan.store, key: atpKey)
                    updated = true
                }
                return updated
            }
            if let failure {
                self.events.emit(.error(CoreErrorInfo(code: "iab-assets-unavailable", message: failure)))
            }
            if didUpdate {
                self.handleSessionDidChange()
            }
        }
    }

    private func sessionStorageBusPublicationLocked(
        _ session: ConsentSession
    ) -> (bus: any TcStorageBusWriting, values: [String: TcBusValue])? {
        guard let bus = config?.storageBus else { return nil }
        let policyReady = session.currentView != nil && session.currentStatus != .failed
        let isIAB = policyReady && sessionIabAdapter != nil
        let effectiveConfig = isIAB ? sessionIabConfig : config?.iab
        let saved = isIAB ? sessionCommittedIAB : nil

        var values = TcStorageBus.sessionValues(
            isIAB: isIAB,
            configuration: effectiveConfig,
            gvl: isIAB ? sessionGvl : nil,
            iabConsent: saved,
            policyReady: policyReady
        )
        let gpcActive = sessionPrivacySignalsLocked(session).gpc.active
        let gppSignal = SessionGPPResolver.resolve(
            session: session,
            tcString: saved?.tcString,
            options: config?.gpp,
            gpcActive: gpcActive,
            overrides: overrides
        )
        let gppValues = GPPStorageBus.values(gppSignal, iabConsent: saved)
        values.merge(gppValues) { _, new in new }
        return (bus, values)
    }

    // MARK: - Session-Backed Implementations of Existing ConsentCore Methods

    /// A session refusal as the contract-1 code a save reports, as Kotlin's `commitRefusalCode`:
    /// the bridges and `CommitResult.error.code` read these codes, not the session's own.
    static func commitRefusalCode(_ failure: SessionPressFailure) -> String {
        switch failure {
        case .policyPending: "policy-pending"
        case .queueWriteFailed: "queue-write-failed"
        case .staleView, .stepExpired: "concurrent-change"
        case .locked, .notInEnvelope, .needsPerson, .needsGuardian, .needsSelf: "invalid-intent"
        }
    }

    func saveOnSession(_ intent: CommitIntent, expectedRevision: Int?) -> CommitResult {
        enum SavePrep {
            case failure(CoreErrorInfo)
            case nonIAB(ConsentSession)
            case iab(
                session: ConsentSession,
                blanket: SessionIAB.Blanket?,
                draft: [(id: String, value: Bool)],
                built: IABCommittedConsent,
                record: Policy.ActAdapterRecord,
                confirmed: [OptionalConsentCategory: Bool],
                listIdentity: String?
            )
        }

        let prep: SavePrep = lock.withLock {
            guard let session = activeSession else {
                return .failure(CoreErrorInfo(code: "not-bootstrapped", message: "ConsentCore has not been bootstrapped."))
            }
            if let expectedRevision, expectedRevision != currentSnapshot.revision {
                return .failure(CoreErrorInfo(
                    code: "concurrent-change",
                    message: "The draft was based on an older consent snapshot."
                ))
            }
            guard let view = session.currentView, session.currentStatus != .failed else {
                return .failure(CoreErrorInfo(
                    code: "policy-pending",
                    message: "Policy has not resolved yet."
                ))
            }

            let isIABPolicy = SessionTCFAdapter.find(in: view.adapters) != nil
            if case .iab = intent {
                guard isIABPolicy else {
                    return .failure(CoreErrorInfo(
                        code: "iab-unavailable",
                        message: "The resolved policy does not use IAB."
                    ))
                }
                guard expectedRevision != nil else {
                    return .failure(CoreErrorInfo(
                        code: "iab-draft-required",
                        message: "Open a native IAB draft and save its disclosure revision."
                    ))
                }
            }

            guard isIABPolicy else {
                return .nonIAB(session)
            }

            // Custom category save under TCF drops the TCF adapter record (matches web session behavior).
            if case .custom = intent {
                return .nonIAB(session)
            }

            // Reject-all without a loaded GVL still allows refusing optional categories.
            if case .necessary = intent, (sessionIabConfig == nil || sessionGvl == nil) {
                return .nonIAB(session)
            }
            // A stale list cannot back a TC string: refresh it first. Reject-all still refuses
            // the optional categories, as it does with no list.
            if sessionBaseGvl != nil, !sessionIABListUsableLocked(session) {
                if case .necessary = intent { return .nonIAB(session) }
                return .failure(CoreErrorInfo(code: "iab-list-stale", message: "Refresh the vendor list before saving."))
            }

            guard let iabConfig = sessionIabConfig, let gvl = sessionGvl else {
                return .failure(CoreErrorInfo(
                    code: "iab-unavailable",
                    message: "IAB saves require CMP configuration and a disclosed vendor list."
                ))
            }

            let blanket: SessionIAB.Blanket?
            let rawChoices: IABChoices
            let resolvedCategories: [OptionalConsentCategory: Bool]
            let resolvedPurposeCategories: [Policy.Purpose: Bool]

            switch intent {
            case .all:
                blanket = .accept
                rawChoices = IABAuthority.accepting(
                    gvl,
                    configuration: iabConfig,
                    adTechProviders: sessionAdTechProvidersList?.providers.map(\.id),
                    customVendors: sessionCustomVendors
                )
                resolvedCategories = Dictionary(uniqueKeysWithValues: OptionalConsentCategory.ordered.map { ($0, true) })
                resolvedPurposeCategories = Dictionary(uniqueKeysWithValues: Policy.Purpose.allCases.map { ($0, true) })

            case .necessary:
                blanket = .reject
                rawChoices = IABChoices()
                resolvedCategories = Dictionary(uniqueKeysWithValues: OptionalConsentCategory.ordered.map { ($0, false) })
                resolvedPurposeCategories = [
                    .necessary: true,
                    .functionality: false,
                    .experience: false,
                    .analytics: false,
                    .marketing: false,
                ]

            case let .iab(choices, explicitCategories):
                blanket = nil
                if let presentation = sessionIABPresentationLocked(session),
                   !presentation.restrictionConflicts(choices).isEmpty
                {
                    return .failure(CoreErrorInfo(
                        code: "invalid-iab-choices",
                        message: "Choices contradict publisher restrictions."
                    ))
                }
                rawChoices = choices
                var mapped = SessionIAB.tcfPurposesToCategories(Set(choices.purposeConsents))
                var cats: [OptionalConsentCategory: Bool] = [:]
                for cat in OptionalConsentCategory.ordered {
                    cats[cat] = mapped[cat.policyPurpose] ?? false
                }
                for (cat, val) in explicitCategories {
                    cats[cat] = val
                    mapped[cat.policyPurpose] = val
                }
                resolvedCategories = cats
                resolvedPurposeCategories = mapped

            case .custom:
                return .nonIAB(session)
            }

            let sessionDraft = SessionIAB.buildSessionDraft(
                envelope: session.currentEnvelope,
                categories: resolvedPurposeCategories
            )
            let predictedGates = SessionIAB.predictPostSaveGates(
                session: session,
                blanket: blanket,
                customDraft: sessionDraft
            )
            let narrowed = SessionIAB.narrowChoices(
                rawChoices,
                gates: predictedGates,
                policy: view.policy
            )

            let actionAt = session.clock.nowMs()
            let previousForBuild: IABCommittedConsent?
            if let prev = sessionCommittedIAB, actionAt >= prev.createdAt {
                previousForBuild = prev
            } else {
                previousForBuild = nil
            }

            let built: IABCommittedConsent
            do {
                built = try IABAuthority.build(
                    configuration: iabConfig,
                    choices: narrowed.choices,
                    gvl: gvl,
                    subjectId: session.currentSubjectId,
                    externalId: user?.externalId,
                    fingerprint: view.hashes.policy,
                    actionAt: actionAt,
                    previous: previousForBuild,
                    additionalConsentList: sessionAdTechProvidersList,
                    customVendors: sessionCustomVendors
                )
            } catch let info as CoreErrorInfo {
                return .failure(info)
            } catch {
                return .failure(CoreErrorInfo(
                    code: "invalid-iab-choices",
                    message: "Native IAB validation failed."
                ))
            }

            let record = Policy.ActAdapterRecord(
                kind: .iabTCF,
                version: "1",
                nativeInput: built.addtlConsent,
                output: built.tcString
            )

            return .iab(
                session: session,
                blanket: blanket,
                draft: sessionDraft,
                built: built,
                record: record,
                confirmed: resolvedCategories,
                listIdentity: sessionGvlIdentity?.identity
            )
        }

        switch prep {
        case let .failure(error):
            let snap = snapshot()
            return CommitResult(
                status: .rejected,
                revision: snap.revision,
                permissions: snap.effectivePermissions,
                consentAction: intentAction(intent),
                confirmed: [:],
                error: error,
                queued: false
            )

        case let .iab(session, blanket, draft, built, record, confirmed, listIdentity):
            lock.withLock {
                sessionPendingCommittedIAB = built
                sessionPendingListIdentity = listIdentity
            }
            let pressResult: SessionPressResult
            let env = session.currentEnvelope
            if blanket == .accept, env?.controls.contains(where: { $0.kind == .acceptAll }) == true {
                pressResult = session.pressSync(
                    "accept-all",
                    options: SessionPressOptions(source: .banner, adapters: [record])
                )
            } else if blanket == .reject, env?.controls.contains(where: { $0.kind == .rejectAll }) == true {
                pressResult = session.pressSync(
                    "reject-all",
                    options: SessionPressOptions(source: .banner, adapters: [record])
                )
            } else {
                var options = SessionSaveOptions(source: .dialog, draft: draft, adapters: [record])
                // Without the bulk buttons, as once the first layer is answered, a bulk choice
                // still reports itself as accept or reject, not as a custom save.
                switch blanket {
                case .accept: options.controlKind = Policy.ControlKind.acceptAll.rawValue
                case .reject: options.controlKind = Policy.ControlKind.rejectAll.rawValue
                case nil: break
                }
                pressResult = session.saveSync(options)
            }

            lock.withLock {
                sessionPendingCommittedIAB = nil
                sessionPendingListIdentity = nil
                // The list this decision was made against, so a restore can tell it from another.
                if pressResult.isOK, let listIdentity {
                    rememberListIdentityLocked(listIdentity, for: built, session: session)
                }
            }
            if pressResult.isOK {
                handleSessionDidChange()
            }

            let updated = snapshot()
            switch pressResult {
            case let .ok(acts, _):
                let dryRun = lock.withLock { config?.dryRun ?? false }
                let finalConfirmed: [OptionalConsentCategory: Bool]
                if blanket == .accept {
                    finalConfirmed = Dictionary(uniqueKeysWithValues: OptionalConsentCategory.ordered.map {
                        ($0, session.has(.purpose($0.policyPurpose)))
                    })
                } else {
                    finalConfirmed = confirmed
                }
                return CommitResult(
                    status: acts.isEmpty ? .noop : .committed,
                    revision: updated.revision,
                    permissions: updated.effectivePermissions,
                    consentAction: intentAction(intent),
                    confirmed: finalConfirmed,
                    error: nil,
                    queued: !dryRun && !acts.isEmpty
                )

            case let .failed(reason):
                return CommitResult(
                    status: .rejected,
                    revision: updated.revision,
                    permissions: updated.effectivePermissions,
                    consentAction: intentAction(intent),
                    confirmed: [:],
                    error: CoreErrorInfo(code: Self.commitRefusalCode(reason), message: "Session refused save: \(reason.rawValue)"),
                    queued: false
                )
            }

        case let .nonIAB(session):
            let pressResult: SessionPressResult
            let confirmed: [OptionalConsentCategory: Bool]
            switch intent {
            case .all:
                pressResult = setEverySwitch(session, to: true)
                confirmed = Dictionary(uniqueKeysWithValues: OptionalConsentCategory.ordered.map {
                    ($0, session.has(.purpose($0.policyPurpose)))
                })

            case .necessary:
                pressResult = setEverySwitch(session, to: false)
                confirmed = Dictionary(uniqueKeysWithValues: OptionalConsentCategory.ordered.map {
                    ($0, false)
                })

            case let .custom(categories):
                let draftPairs: [(id: String, value: Bool)] = categories.compactMap { cat, val in
                    let purposeId = "purpose:\(cat.policyPurpose.rawValue)"
                    if let env = session.currentEnvelope {
                        if env.controls.contains(where: { $0.id == purposeId }) {
                            return (purposeId, val)
                        }
                        let opControls = env.controls.filter { c in
                            if case let .operationSwitch(_, _, _, purposes, _, _, _, _, _) = c.payload {
                                return purposes.contains(cat.policyPurpose)
                            }
                            return false
                        }
                        if !opControls.isEmpty {
                            return nil
                        }
                    }
                    return (purposeId, val)
                }
                var expandedPairs = draftPairs
                if let env = session.currentEnvelope {
                    for (cat, val) in categories {
                        let purposeId = "purpose:\(cat.policyPurpose.rawValue)"
                        if !env.controls.contains(where: { $0.id == purposeId }) {
                            for c in env.controls {
                                if case let .operationSwitch(_, _, _, purposes, _, _, _, _, _) = c.payload,
                                   purposes.contains(cat.policyPurpose)
                                {
                                    expandedPairs.append((c.id, val))
                                }
                            }
                        }
                    }
                }
                pressResult = session.saveSync(SessionSaveOptions(source: .dialog, draft: expandedPairs))
                confirmed = categories

            case .iab:
                let snap = snapshot()
                return CommitResult(
                    status: .rejected,
                    revision: snap.revision,
                    permissions: snap.effectivePermissions,
                    consentAction: .custom,
                    confirmed: [:],
                    error: CoreErrorInfo(
                        code: "iab-unavailable",
                        message: "The resolved policy does not use IAB."
                    ),
                    queued: false
                )
            }

            let updated = snapshot()
            switch pressResult {
            case let .ok(acts, _):
                let dryRun = lock.withLock { config?.dryRun ?? false }
                return CommitResult(
                    status: acts.isEmpty ? .noop : .committed,
                    revision: updated.revision,
                    permissions: updated.effectivePermissions,
                    consentAction: intentAction(intent),
                    confirmed: confirmed,
                    error: nil,
                    queued: !dryRun && !acts.isEmpty
                )

            case let .failed(reason):
                return CommitResult(
                    status: .rejected,
                    revision: updated.revision,
                    permissions: updated.effectivePermissions,
                    consentAction: intentAction(intent),
                    confirmed: [:],
                    error: CoreErrorInfo(code: Self.commitRefusalCode(reason), message: "Session refused save: \(reason.rawValue)"),
                    queued: false
                )
            }
        }
    }

    /// Accept or reject everything: the envelope's Accept all or Reject all control
    /// while one is shown, else every switch the envelope offers, as Android does. The
    /// first layer closes after the first answer, so a later Accept all from the app's
    /// own settings screen has no control to press.
    private func setEverySwitch(_ session: ConsentSession, to value: Bool) -> SessionPressResult {
        let controls = session.currentEnvelope?.controls ?? []
        let shown = controls.first { control in
            switch control.payload {
            case .acceptAll: return value
            case .rejectAll: return !value
            default: return false
            }
        }
        if let shown {
            return session.pressSync(shown.id, options: SessionPressOptions(source: .banner))
        }
        let draft: [(id: String, value: Bool)] = controls.compactMap { control in
            switch control.payload {
            case .purposeSwitch: return (control.id, value)
            case let .operationSwitch(_, _, _, _, _, _, _, disabled, _): return disabled ? nil : (control.id, value)
            default: return nil
            }
        }
        var options = SessionSaveOptions(source: .dialog, draft: draft)
        // Still an accept-all or reject-all, so its choice reports that action.
        options.controlKind = value ? "accept-all" : "reject-all"
        return session.saveSync(options)
    }

    func dismissNoticeOnSession(_ session: ConsentSession) -> Bool {
        let res = session.dismissNoticeSync(source: .banner)
        return res.isOK
    }

    func identifyOnSession(_ session: ConsentSession, user: KernelUser, identityToken: String?) {
        lock.withLock {
            self.user = user
        }
        if let identityToken, !identityToken.isEmpty {
            let needsFetch = session.prepareIdentifySync(identityToken)
            handleSessionDidChange()
            if needsFetch {
                scheduleSessionWork { [weak self] in
                    await session.fetchStateAfterIdentify()
                    self?.handleSessionDidChange()
                }
            }
        } else {
            // A user without a token signs the session out, as in TypeScript: the
            // previous user's token must not sign this user's acts.
            session.signOut()
            handleSessionDidChange()
        }
    }

    func logoutOnSession(_ session: ConsentSession) {
        lock.withLock {
            self.user = nil
        }
        session.signOut()
        handleSessionDidChange()
    }

    /// GPC as the session records it. A bootstrapped core feeds its session the configured
    /// signal and the override; a session passed to ``init(session:)`` reads its own
    /// `readGpc`, which is the only source. Callers hold `lock`.
    func sessionPrivacySignalsLocked(_ session: ConsentSession) -> PrivacySignals {
        guard let config else { return PrivacySignals(detected: session.options.readGpc(), override: nil) }
        return PrivacySignals(detected: config.gpc ?? false, override: overrides.gpc)
    }

    func setOverridesOnSession(_ session: ConsentSession, overrides: ConsentOverrides) {
        let (epoch, gpcChanged): (Int?, Bool) = lock.withLock {
            guard self.overrides != overrides else { return (nil, false) }
            let previous = self.overrides
            self.overrides = overrides
            self.configuredOverrides = overrides
            // An attached session reads GPC through its own `readGpc`: the override does not apply.
            var gpcChanged = false
            if config != nil {
                let gpc = GpcSignal.derive(override: overrides.gpc, detected: config?.gpc ?? false).active
                gpcChanged = sessionGpc.get() != gpc
                sessionGpc.set(gpc)
            }
            let languageChanged = previous.language != overrides.language
            guard languageChanged || previous.country != overrides.country || previous.region != overrides.region
            else { return (nil, gpcChanged) }
            if languageChanged { initLanguagePending = true }
            initInputsEpoch += 1
            return (initInputsEpoch, gpcChanged)
        }
        if gpcChanged {
            // Gates close at once; `signal.applied` is queued once the session is ready.
            session.observeSignals()
        }
        handleSessionDidChange()
        guard let epoch else { return }
        scheduleOrderedSessionWork { [weak self] in
            // `/init` resolves the policy for the territory, so a new one needs a new
            // `/init`, as a new language does. These jobs run in order, and only the newest
            // change's job does anything, with the overrides current when it runs: the
            // session gets the latest language and territory and fetches once.
            guard let self else { return }
            let next: (overrides: ConsentOverrides, language: Bool)? = self.lock.withLock {
                guard self.initInputsEpoch == epoch else { return nil }
                defer { self.initLanguagePending = false }
                return (self.overrides, self.initLanguagePending)
            }
            guard let next else { return }
            await session.setTerritory(country: next.overrides.country, region: next.overrides.region, refresh: !next.language)
            if next.language { await session.setLanguage(next.overrides.language) }
            self.handleSessionDidChange(emitRefreshEvent: true)
        }
    }

    func resetOnSession(_ session: ConsentSession) {
        let bus: (any TcStorageBusWriting)? = lock.withLock {
            persistedRevision = 0
            restoredFromStore = false
            _ = (config?.store ?? session.options.store)?.set(nil, for: sessionListIdentitiesKeyLocked(session: session))
            sessionCommittedIAB = nil
            sessionPendingCommittedIAB = nil
            sessionPendingListIdentity = nil
            sessionIabLastRestoreKey = nil
            sessionIabAskAgain = nil
            return config?.storageBus
        }
        bus?.clear()
        session.clearSync()
        scheduleSessionWork { [weak self] in
            await session.refresh()
            self?.handleSessionDidChange(emitRefreshEvent: true)
        }
    }

    // MARK: - Snapshot Projection

    func projectSessionSnapshotLocked(_ session: ConsentSession, bumpRevision: Bool) -> ConsentSnapshot {
        let view = session.currentView
        let status = session.currentStatus
        let policyPending = (view == nil || status == .failed)
        let ready = (status == .ready) || (view != nil && status != .failed)

        let permissions: ConsentState
        if policyPending {
            permissions = .necessaryOnly
        } else {
            let necessaryAllowed: Bool
            if let necGate = session.currentGates["purpose:necessary"] {
                let prohibited = necGate.reasons.contains {
                    if case .engine(.prohibited) = $0 { return true }
                    return false
                }
                necessaryAllowed = !prohibited
            } else {
                necessaryAllowed = true
            }
            permissions = ConsentState(
                necessary: necessaryAllowed,
                functionality: session.has(.purpose(.functionality)),
                experience: session.has(.purpose(.experience)),
                analytics: session.has(.purpose(.analytics)),
                marketing: session.has(.purpose(.marketing))
            )
        }

        let firstLayer = session.currentFirstLayer
        let promptRequirement: PromptRequirement
        let activeUI: ActiveUI
        switch firstLayer {
        case .choice:
            promptRequirement = PromptRequirement(kind: .choice, reason: .missing)
            activeUI = .banner
        case .notice:
            promptRequirement = PromptRequirement(kind: .notice, reason: .missing)
            activeUI = .banner
        case .none where !policyPending && sessionIabAdapter != nil && sessionIabAskAgain != nil:
            // The saved IAB decision no longer stands under the policy's publisher restrictions:
            // a new one is owed though the category grants stand (the web's `askAgain`).
            promptRequirement = PromptRequirement(kind: .choice, reason: .policyChanged)
            activeUI = .banner
        case .none:
            promptRequirement = .none
            activeUI = .none
        }

        let isIABPolicy = !policyPending && sessionIabAdapter != nil
        let model: ConsentModel
        if isIABPolicy {
            model = .iab
        } else if let policy = view?.policy {
            if policy.constraints.contains(where: { $0.requirement == .consent }) {
                model = .optIn
            } else if policy.constraints.contains(where: { $0.requirement == .optOut }) {
                model = .optOut
            } else {
                model = .none
            }
        } else {
            model = .optIn
        }

        let explicitChoice = deriveExplicitChoice(from: session)
        let consentCategories = deriveConsentCategories(from: view, envelope: session.envelope())
        let resolution: PolicyResolutionInfo
        if let view {
            resolution = PolicyResolutionInfo(
                status: .matched,
                policyId: view.hashes.release,
                fingerprint: view.hashes.policy
            )
        } else if status == .failed {
            resolution = PolicyResolutionInfo(
                status: .failed,
                policyId: nil,
                fingerprint: nil,
                reason: sessionDiagnosticError?.code ?? "init-failed"
            )
        } else {
            resolution = .pending
        }

        let location: LocationContext?
        if let territory = view?.resolution.place.territory {
            let parts = territory.split(separator: "-", maxSplits: 1)
            if parts.count == 2 {
                location = LocationContext(countryCode: String(parts[0]), regionCode: String(parts[1]))
            } else {
                location = LocationContext(countryCode: territory, regionCode: nil)
            }
        } else {
            location = nil
        }

        let privacySignals = sessionPrivacySignalsLocked(session)

        // A detected signal is only a restriction where the resolved policy
        // binds it. Once it turns off, a saved opt-out remains reversible.
        var restrictions: [OptionalConsentCategory: [RestrictionReason]] = [:]
        for category in OptionalConsentCategory.allCases {
            guard let gate = session.currentGates["purpose:\(category.rawValue)"] else { continue }
            var reasons: [RestrictionReason] = []
            for reason in gate.reasons {
                let restriction: RestrictionReason
                switch reason {
                case .engine(.signalActive):
                    restriction = privacySignals.gpc.active ? .gpc : .explicitDenial
                case .engine(.rightExercised), .engine(.objected), .engine(.migratedDenial):
                    restriction = .explicitDenial
                default: continue
                }
                if !reasons.contains(restriction) { reasons.append(restriction) }
            }
            if !reasons.isEmpty { restrictions[category] = reasons }
        }

        let nextDeadline: Int64? = (session.currentGates.values
            .compactMap { $0.nextChangeAt.flatMap(SessionClock.parseISO) }
            + [sessionIABListDeadlineLocked(session)].compactMap { $0 })
            .min()

        let iabState: KernelIABState? = isIABPolicy ? sessionGvl.map(KernelIABState.init) : nil
        let gppString: String? = SessionGPPResolver.resolve(
            session: session,
            tcString: isIABPolicy ? sessionCommittedIAB?.tcString : nil,
            options: config?.gpp,
            gpcActive: privacySignals.gpc.active,
            overrides: overrides
        )?.gppString

        let nextRev = bumpRevision ? (currentSnapshot.revision + 1) : currentSnapshot.revision
        var projected = ConsentSnapshot(
            revision: nextRev,
            policyPending: policyPending,
            ready: ready,
            model: model,
            activeUI: activeUI,
            promptRequirement: promptRequirement,
            effectivePermissions: permissions,
            explicitChoice: explicitChoice,
            consentCategories: consentCategories,
            restrictions: restrictions,
            resolution: resolution,
            policySnapshotToken: nil,
            subject: SubjectSnapshot(id: session.currentSubjectId, externalId: user?.externalId),
            location: location,
            overrides: overrides,
            privacySignals: privacySignals,
            translations: nil,
            nextDeadline: nextDeadline,
            evaluatedAt: session.clock.nowMs(),
            error: status == .failed ? sessionDiagnosticError : nil,
            iab: iabState,
            gppString: gppString,
            branding: session.currentView?.branding ?? currentSnapshot.branding
        )
        projected.refusedServices = session.currentRefusedServices
        return projected
    }

    private func deriveExplicitChoice(from session: ConsentSession) -> ExplicitChoice? {
        let state = session.currentState
        let fingerprint = session.currentView?.hashes.policy ?? ""
        var entries: [OptionalConsentCategory: CategoryDecision] = [:]
        for cat in OptionalConsentCategory.ordered {
            let target = "purpose:\(cat.policyPurpose.rawValue)"
            let latestGrant = state.grants.filter { $0.target == target && $0.activity == nil }.max { $0.seq < $1.seq }
            let latestRefusal = state.refusals.filter { $0.target == target && $0.activity == nil }.max { $0.seq < $1.seq }
            switch (latestGrant, latestRefusal) {
            case let (g?, r?):
                if g.seq >= r.seq {
                    entries[cat] = CategoryDecision(
                        value: true,
                        confirmedAt: SessionClock.parseISO(g.at) ?? 0,
                        basis: .choiceV1(fingerprint: fingerprint)
                    )
                } else {
                    entries[cat] = CategoryDecision(
                        value: false,
                        confirmedAt: SessionClock.parseISO(r.at) ?? 0,
                        basis: .choiceV1(fingerprint: fingerprint)
                    )
                }
            case let (g?, nil):
                entries[cat] = CategoryDecision(
                    value: true,
                    confirmedAt: SessionClock.parseISO(g.at) ?? 0,
                    basis: .choiceV1(fingerprint: fingerprint)
                )
            case let (nil, r?):
                entries[cat] = CategoryDecision(
                    value: false,
                    confirmedAt: SessionClock.parseISO(r.at) ?? 0,
                    basis: .choiceV1(fingerprint: fingerprint)
                )
            case (nil, nil):
                break
            }
        }
        return entries.isEmpty ? nil : ExplicitChoice(categories: entries)
    }

    private func deriveConsentCategories(
        from view: SessionPolicyView?,
        envelope: Policy.Envelope?
    ) -> [ConsentCategory]? {
        if let envelope {
            var set = Set<ConsentCategory>([.necessary])
            for control in envelope.controls {
                if case let .purposeSwitch(purposes, _, _) = control.payload {
                    for p in purposes {
                        if let cat = ConsentCategory(policyPurpose: p) {
                            set.insert(cat)
                        }
                    }
                }
            }
            return ConsentCategory.allCases.filter { set.contains($0) }
        }
        guard let policy = view?.policy else { return nil }
        var set = Set<ConsentCategory>([.necessary])
        for op in policy.operations {
            for p in op.purposes {
                if let cat = ConsentCategory(policyPurpose: p) {
                    set.insert(cat)
                }
            }
        }
        return ConsentCategory.allCases.filter { set.contains($0) }
    }

    private func snapshotDiffers(_ a: ConsentSnapshot, _ b: ConsentSnapshot) -> Bool {
        a.policyPending != b.policyPending
            || a.ready != b.ready
            || a.model != b.model
            || a.activeUI != b.activeUI
            || a.promptRequirement != b.promptRequirement
            || a.effectivePermissions != b.effectivePermissions
            || a.explicitChoice != b.explicitChoice
            || a.consentCategories != b.consentCategories
            || a.resolution != b.resolution
            || a.subject != b.subject
            || a.location != b.location
            || a.overrides != b.overrides
            || a.privacySignals != b.privacySignals
            || a.nextDeadline != b.nextDeadline
            || a.error != b.error
            || a.iab != b.iab
            || a.gppString != b.gppString
            || a.surfaceShownAt != b.surfaceShownAt
            || a.refusedServices != b.refusedServices
            || a.branding != b.branding
    }

    private func intentAction(_ intent: CommitIntent) -> ConsentAction {
        switch intent {
        case .all: return .all
        case .necessary: return .necessary
        case .custom, .iab: return .custom
        }
    }
}

// MARK: - Category <-> Policy.Purpose Mapping

public extension OptionalConsentCategory {
    var policyPurpose: Policy.Purpose {
        switch self {
        case .functionality: return .functionality
        case .experience: return .experience
        case .analytics: return .analytics
        case .marketing: return .marketing
        }
    }
}

public extension ConsentCategory {
    var policyPurpose: Policy.Purpose {
        switch self {
        case .necessary: return .necessary
        case .functionality: return .functionality
        case .experience: return .experience
        case .analytics: return .analytics
        case .marketing: return .marketing
        }
    }

    init?(policyPurpose: Policy.Purpose) {
        switch policyPurpose {
        case .necessary: self = .necessary
        case .functionality: self = .functionality
        case .experience: self = .experience
        case .analytics: self = .analytics
        case .marketing: self = .marketing
        }
    }
}

/// GPC as the session reads it (`readGpc`), under a lock of its own.
final class SessionGpcFlag: @unchecked Sendable {
    private let lock = Lock()
    private var value = false

    func get() -> Bool { lock.withLock { value } }
    func set(_ newValue: Bool) { lock.withLock { value = newValue } }
}
