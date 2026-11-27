import Foundation

// MARK: - ConsentCore Policies Session Backing & Public Session API

extension ConsentCore {
    /// Creates a `ConsentCore` backed directly by a `ConsentSession` (wire schema 3).
    public convenience init(session: ConsentSession) {
        self.init()
        attachSession(session)
    }

    /// The underlying policies session when this core runs on wire schema 3.
    public var session: ConsentSession? {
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
    public var pendingLifts: [SessionPendingLift] {
        lock.withLock { activeSession }?.currentPendingLifts ?? []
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
    public func confirmLift(
        _ requestId: String,
        source: Policy.ActSource = .customUI
    ) async -> SessionPressResult {
        guard let session = lock.withLock({ activeSession }) else {
            return .failed(.policyPending)
        }
        return await session.confirm(requestId, source: source)
    }

    /// Cancels a pending step-1 two-step lift.
    public func cancelLift(_ requestId: String) {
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

    // MARK: - Internal Session Wiring

    func attachSession(_ session: ConsentSession, emitInitialized: Bool = true) {
        let initialSnapshot: ConsentSnapshot = lock.withLock {
            bootstrapped = true
            activeSession = session
            restoredFromStore = session.currentRecord.server != nil || session.currentView != nil
            let projected = projectSessionSnapshotLocked(session, bumpRevision: session.currentView != nil)
            currentSnapshot = projected
            return projected
        }
        let unsubscribe = session.subscribe { [weak self] _ in
            self?.handleSessionDidChange()
        }
        lock.withLock {
            sessionUnsubscribe = unsubscribe
        }
        if emitInitialized {
            events.emit(.initialized)
        }
        observers.notify(initialSnapshot)
    }

    func bootstrapSession(_ config: CoreConfig) {
        let session = ConsentSession(SessionOptions(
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
            hydrateCachedInit: config.hydrateCachedInit,
            onDiagnostic: { [weak self] code, detail in
                guard let self else { return }
                if code == "init-failed" || code == "policies-unconfigured" {
                    let info = CoreErrorInfo(code: code, message: detail ?? code)
                    self.lock.withLock { self.sessionDiagnosticError = info }
                    self.events.emit(.error(info))
                }
            }
        ))

        let initialSnapshot: ConsentSnapshot = lock.withLock {
            activeSession = session
            restoredFromStore = session.currentRecord.server != nil || session.currentView != nil
            let projected = projectSessionSnapshotLocked(session, bumpRevision: restoredFromStore)
            currentSnapshot = projected
            return projected
        }

        let unsubscribe = session.subscribe { [weak self] _ in
            self?.handleSessionDidChange()
        }
        lock.withLock {
            sessionUnsubscribe = unsubscribe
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
        let result: (snapshot: ConsentSnapshot, changed: Bool, error: CoreErrorInfo?)? = lock.withLock {
            guard let session = activeSession else { return nil }
            let previous = currentSnapshot
            let projected = projectSessionSnapshotLocked(session, bumpRevision: true)
            let changed = snapshotDiffers(previous, projected)
            if changed {
                currentSnapshot = projected
                if session.currentRecord.server != nil || session.currentView != nil {
                    persistedRevision = projected.revision
                }
            }
            let err = session.currentStatus == .failed ? sessionDiagnosticError : nil
            return (currentSnapshot, changed, err)
        }
        guard let result else { return }
        if result.changed {
            observers.notify(result.snapshot)
            events.emit(.snapshot(revision: result.snapshot.revision))
        }
        if let err = result.error {
            events.emit(.error(err))
        }
    }

    // MARK: - Session-Backed Implementations of Existing ConsentCore Methods

    func saveOnSession(_ intent: CommitIntent, expectedRevision: Int?) -> CommitResult {
        let check: Result<(ConsentSession, ConsentSnapshot), CoreErrorInfo> = lock.withLock {
            guard let session = activeSession else {
                return .failure(CoreErrorInfo(code: "not-bootstrapped", message: "ConsentCore has not been bootstrapped."))
            }
            if let expectedRevision, expectedRevision != currentSnapshot.revision {
                return .failure(CoreErrorInfo(
                    code: "concurrent-change",
                    message: "The draft was based on an older consent snapshot."
                ))
            }
            guard session.currentView != nil, session.currentStatus != .failed else {
                return .failure(CoreErrorInfo(
                    code: "policy-pending",
                    message: "Policy has not resolved yet."
                ))
            }
            return .success((session, currentSnapshot))
        }

        switch check {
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

        case let .success((session, _)):
            let pressResult: SessionPressResult
            let confirmed: [OptionalConsentCategory: Bool]
            switch intent {
            case .all:
                pressResult = session.pressSync("accept-all", options: SessionPressOptions(source: .banner))
                confirmed = Dictionary(uniqueKeysWithValues: OptionalConsentCategory.ordered.map {
                    ($0, session.has(.purpose($0.policyPurpose)))
                })

            case .necessary:
                pressResult = session.pressSync("reject-all", options: SessionPressOptions(source: .banner))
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
                        // If policy uses per-operation switches instead of purpose switches, toggle matching operations.
                        let opControls = env.controls.filter { c in
                            if case let .operationSwitch(_, _, _, purposes, _, _, _, _, _) = c.payload {
                                return purposes.contains(cat.policyPurpose)
                            }
                            return false
                        }
                        if !opControls.isEmpty {
                            // Handled below via flatMap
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
                        message: "IAB TCF commits are not supported in the policies session yet."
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
                    error: CoreErrorInfo(code: reason.rawValue, message: "Session refused save: \(reason.rawValue)"),
                    queued: false
                )
            }
        }
    }

    func dismissNoticeOnSession(_ session: ConsentSession) -> Bool {
        let res = session.dismissNoticeSync(source: .banner)
        return res.isOK
    }

    func identifyOnSession(_ session: ConsentSession, user: KernelUser, identityToken: String?) {
        lock.withLock {
            self.user = user
        }
        handleSessionDidChange()
        if let identityToken, !identityToken.isEmpty {
            scheduleSessionWork { [weak self] in
                await session.identify(identityToken)
                self?.handleSessionDidChange()
            }
        }
    }

    func logoutOnSession(_ session: ConsentSession) {
        lock.withLock {
            self.user = nil
        }
        session.signOut()
        handleSessionDidChange()
    }

    func setOverridesOnSession(_ session: ConsentSession, overrides: ConsentOverrides) {
        let langChanged: (changed: Bool, lang: String?) = lock.withLock {
            guard self.overrides != overrides else { return (false, nil) }
            let prevLang = self.overrides.language
            self.overrides = overrides
            self.configuredOverrides = overrides
            return (prevLang != overrides.language, overrides.language)
        }
        handleSessionDidChange()
        if langChanged.changed {
            scheduleSessionWork { [weak self] in
                await session.setLanguage(langChanged.lang)
                self?.handleSessionDidChange(emitRefreshEvent: true)
            }
        }
    }

    func resetOnSession(_ session: ConsentSession) {
        lock.withLock {
            persistedRevision = 0
            restoredFromStore = false
        }
        scheduleSessionWork { [weak self] in
            await session.clear()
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
                measurement: session.has(.purpose(.measurement)),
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
        case .none:
            promptRequirement = .none
            activeUI = .none
        }

        let model: ConsentModel
        if let policy = view?.policy {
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
        let consentCategories = deriveConsentCategories(from: view)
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

        let nextDeadline: Int64? = session.currentGates.values
            .compactMap { $0.nextChangeAt.flatMap(SessionClock.parseISO) }
            .min()

        let nextRev = bumpRevision ? (currentSnapshot.revision + 1) : currentSnapshot.revision
        return ConsentSnapshot(
            revision: nextRev,
            policyPending: policyPending,
            ready: ready,
            model: model,
            activeUI: activeUI,
            promptRequirement: promptRequirement,
            effectivePermissions: permissions,
            explicitChoice: explicitChoice,
            consentCategories: consentCategories,
            restrictions: [:],
            resolution: resolution,
            policySnapshotToken: nil,
            subject: SubjectSnapshot(id: session.currentSubjectId, externalId: user?.externalId),
            location: location,
            overrides: overrides,
            privacySignals: .none,
            translations: nil,
            nextDeadline: nextDeadline,
            evaluatedAt: session.clock.nowMs(),
            error: status == .failed ? sessionDiagnosticError : nil,
            iab: nil,
            gppString: nil
        )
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

    private func deriveConsentCategories(from view: SessionPolicyView?) -> [ConsentCategory]? {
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
            || a.nextDeadline != b.nextDeadline
            || a.error != b.error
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
        case .measurement: return .measurement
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
        case .measurement: return .measurement
        case .marketing: return .marketing
        }
    }

    init?(policyPurpose: Policy.Purpose) {
        switch policyPurpose {
        case .necessary: self = .necessary
        case .functionality: self = .functionality
        case .experience: self = .experience
        case .measurement: self = .measurement
        case .marketing: self = .marketing
        }
    }
}
