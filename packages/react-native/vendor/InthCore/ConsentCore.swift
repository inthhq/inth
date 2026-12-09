import Foundation

/// Everything `bootstrap` needs. Pure data: nothing runs at construction.
///
/// The policy always comes from the Inth backend through ``sessionTransport``. The
/// last `/v1/consent/init` answer is kept in ``store``, so a later launch without
/// network starts from it. A first launch without network fails closed and retries.
public struct CoreConfig: @unchecked Sendable {
    /// Where the protected items live.
    public let store: any ConsentStore
    /// Development and CI only. The prompt, storage, gating and consent signals work as
    /// normal, and consent records are dropped: not queued, not sent. Refused in a
    /// release build, see ``InthBuild/isDebug``.
    public let dryRun: Bool
    /// Categories to offer. On a category-only policy the choice controls offer these
    /// plus the ones the app's integrations register through
    /// ``ConsentCore/registerConsentCategories(_:)``. `nil` or empty with nothing
    /// registered offers `necessary` alone, as on the web.
    public let consentCategories: [ConsentCategory]?
    /// The vendor ids this deployment may disclose, or `nil` for no declaration.
    ///
    /// The native twin of `iab.vendors` on web. It travels as the `x-inth-vendors`
    /// header and as the vendor list request's `vendorIds` parameter, so the served
    /// list is scoped to these partners. `nil` and `[]` are the same answer: no scope
    /// declared, so the served list is kept as it arrived.
    public let vendors: [Int]?
    /// Approved CMP identity and publisher settings, required for native IAB commits.
    public let iab: IABConfiguration?
    public let overrides: ConsentOverrides
    public let user: KernelUser?
    /// The Global Privacy Control signal as the host app reports it.
    ///
    /// There is no user-agent GPC flag to read natively, so the value has to come
    /// from wherever the signal actually lives: a `WKWebView`'s
    /// `isGlobalPrivacyControlEnabled`, an equivalent Android check, or the React
    /// Native layer. `nil` means the host has no signal, which is not the same
    /// answer as `false`. Publisher test mode is a different switch and never
    /// stands in for this one.
    public let gpc: Bool?
    /// Evaluation clock in epoch milliseconds. Injectable so a test can put the
    /// clock anywhere it needs without waiting for it.
    public let now: @Sendable () -> Int64
    /// Where the `IABTCF_*` storage bus lands, or `nil` to write no bus at all.
    ///
    /// The bus is an egress projection of the snapshot, not a second consent
    /// store: ``TcStorageBusWriting`` never answers a read, and nothing in the
    /// core trusts a value that reached it -- the Keychain stays authoritative.
    /// A host on iOS wires ``UserDefaultsStorageBus`` (standard `UserDefaults`,
    /// which is what S1's CMP API table tells a vendor SDK to read); a host
    /// that ships no ad SDK leaves this `nil` and the core's behavior is
    /// byte-identical to a build with no bus at all.
    @_spi(InthInternal) public let storageBus: (any TcStorageBusWriting)?
    /// Turns on the IAB GPP string: ``ConsentSnapshot/gppString`` and the `IABGPP_*`
    /// rows on ``storageBus``. `nil`, the default, writes no GPP signal.
    public let gpp: GPPOptions?
    /// Makes each save's idempotency key: a UUIDv7 from the same generator as the
    /// subject id. Internal API, so a fixture can pin the key it expects.
    @_spi(InthInternal) public let makeIdempotencyKey: @Sendable () -> String
    /// Schema-3 policies session transport. `nil` opens no socket: the core starts from
    /// the stored `/init` answer, if any, and stays fail-closed otherwise. Internal API
    /// for tests and fixtures.
    @_spi(InthInternal) public let sessionTransport: (any SessionTransport)?
    /// Vendors declared in code, each with a switch and a gate though the policy
    /// does not list it. Web's `vendors` option.
    public let codeVendors: [CodeVendor]
    /// Property identifier sent on schema-3 state and command payloads.
    public let property: String?
    /// Optional test-context header value (also isolates storage keys when non-nil).
    public let testContext: String?
    /// Initial visitor age input for `/v1/consent/init`.
    public let initialAge: Policy.AgeInput
    /// Initial preferred wording language for `/v1/consent/init`.
    public let initialLanguage: String?
    /// Whether to hydrate the cached `/v1/consent/init` view synchronously on cold launch.
    public let hydrateCachedInit: Bool
    /// Optional pre-loaded Global Vendor List for policies session IAB TCF mode.
    public let gvl: GlobalVendorList?
    /// Optional pre-loaded Google Additional Consent providers for policies session IAB TCF mode.
    public let adTechProviders: [AdTechProvider]?
    /// Optional non-IAB custom vendors for policies session IAB TCF mode.
    public let customVendors: [IABCustomVendor]
    /// How long a fetched IAB vendor list stays usable. An older one is fetched again,
    /// and until it is, IAB saves are refused with `iab-list-stale` and no saved TC
    /// string is published. Seven days, as the TCF requires.
    public let iabListMaxAgeMs: Int64
    /// Called once when the backend answers HTTP 401 (`identity_token_invalid`) on
    /// `/v1/consent/state` or `/v1/consent/commands`. Return a fresh token to retry
    /// once, or `nil` to drop signed-in state and keep device scope.
    public let onIdentityTokenExpired: (@Sendable () async throws -> String?)?
    /// Optional A/B experiment on consent UI look (`theme` tokens and action styles).
    public let experiment: SessionExperiment?
    /// Optional identity token known at launch so the policies session starts signed in.
    public let identityToken: String?
    /// Where the core's timers run: the IAB list fetch backoff and the session's
    /// retries, such as a failed send's. Internal API, so a test drives time with a fake.
    @_spi(InthInternal) public let scheduler: any StateMachineScheduler

    /// Internal API for tests and first-party fixtures. Apps install through
    /// `InthApple.install(InthAppleConfiguration(projectURL:))`.
    @_spi(InthInternal) public init(
        store: any ConsentStore = InMemoryStore(),
        dryRun: Bool = false,
        consentCategories: [ConsentCategory]? = nil,
        vendors: [Int]? = nil,
        iab: IABConfiguration? = nil,
        overrides: ConsentOverrides = .default(),
        user: KernelUser? = nil,
        gpc: Bool? = nil,
        now: @escaping @Sendable () -> Int64 = { Int64(Date().timeIntervalSince1970 * 1_000) },
        storageBus: (any TcStorageBusWriting)? = nil,
        gpp: GPPOptions? = nil,
        makeIdempotencyKey: (@Sendable () -> String)? = nil,
        sessionTransport: (any SessionTransport)? = nil,
        property: String? = nil,
        testContext: String? = nil,
        initialAge: Policy.AgeInput = .unknown,
        initialLanguage: String? = nil,
        hydrateCachedInit: Bool = true,
        gvl: GlobalVendorList? = nil,
        adTechProviders: [AdTechProvider]? = nil,
        customVendors: [IABCustomVendor] = [],
        iabListMaxAgeMs: Int64 = 604_800_000,
        onIdentityTokenExpired: (@Sendable () async throws -> String?)? = nil,
        experiment: SessionExperiment? = nil,
        identityToken: String? = nil,
        scheduler: (any StateMachineScheduler)? = nil,
        codeVendors: [CodeVendor] = []
    ) {
        self.codeVendors = codeVendors
        self.store = store
        self.scheduler = scheduler ?? TaskScheduler()
        self.dryRun = dryRun
        self.consentCategories = consentCategories
        self.vendors = vendors
        self.iab = iab
        self.overrides = overrides
        self.user = user
        self.gpc = gpc
        self.now = now
        self.storageBus = storageBus
        self.gpp = gpp
        self.makeIdempotencyKey = makeIdempotencyKey ?? { SubjectId.generate() }
        self.sessionTransport = sessionTransport
        self.property = property
        self.testContext = testContext
        self.initialAge = initialAge
        self.initialLanguage = initialLanguage
        self.hydrateCachedInit = hydrateCachedInit
        self.gvl = gvl
        self.adTechProviders = adTechProviders
        self.customVendors = customVendors
        self.iabListMaxAgeMs = max(1, iabListMaxAgeMs)
        self.onIdentityTokenExpired = onIdentityTokenExpired
        self.experiment = experiment
        self.identityToken = identityToken
    }
}

/// The native consent kernel.
///
/// A final class rather than an actor, because ``snapshot()`` and
/// ``isAllowed(_:)`` are synchronous and called from ad SDKs on the main thread.
/// An actor would turn both into suspending calls, which is exactly what the
/// contract forbids. Thread safety is one lock over in-memory state, held only for
/// in-memory reads and publication. Network work and snapshot observers never hold it.
///
/// The policy comes from the Inth backend: the core runs on a ``ConsentSession``
/// (wire schema 3). State is a single immutable ``ConsentSnapshot`` projected from
/// that session. Anything that reads it takes a copy of a value nobody can change
/// underneath, so there is no torn read.
public final class ConsentCore: @unchecked Sendable {
    // MARK: - Mutable state, guarded by `lock`

    let lock = Lock()
    /// Where this core is in its life. Read and sent under `lock`.
    private let lifecycle = StateMachine<CoreLifecycle, CoreLifecycle.Event>(
        initial: .unstarted, transition: CoreLifecycle.transition)
    var currentSnapshot = ConsentSnapshot.coldStart {
        // Every installed state passes here, in order and under `lock`, so this is where the
        // owed prompt is named. Assigning inside `didSet` does not run it again.
        didSet {
            let since = ConsentSnapshot.owedSince(previous: oldValue, next: currentSnapshot)
            if currentSnapshot.promptOwedSince != since { currentSnapshot.promptOwedSince = since }
            // A rebuilt state carries no impressions; a stamp lasts for the core's life.
            let shown = currentSnapshot.surfaceShownAt.keeping(oldValue.surfaceShownAt)
            if currentSnapshot.surfaceShownAt != shown { currentSnapshot.surfaceShownAt = shown }
        }
    }
    /// Whether a config has been adopted. The session wiring sets it; that is a start.
    /// Callers hold `lock`.
    var bootstrapped: Bool {
        get { lifecycle.state.isRunning }
        set { if newValue { lifecycle.send(.start) } }
    }
    /// Whether ``dispose()`` ran. Callers hold `lock`.
    var disposedLocked: Bool { lifecycle.state == .disposed }
    /// ``disposedLocked`` for the session wiring. Callers hold `lock`.
    var isDisposedLocked: Bool { disposedLocked }
    var config: CoreConfig?
    var activeSession: ConsentSession?
    /// Whether GPC is on, as the session reads it. It has its own lock: the
    /// session reads it under the session's lock, and the core calls into the
    /// session while holding `lock`.
    let sessionGpc = SessionGpcFlag()
    var sessionUnsubscribe: (@Sendable () -> Void)?
    /// Counts language and territory changes, so only the newest one's scheduled work
    /// hands the session its inputs. Guarded by `lock`.
    var initInputsEpoch = 0
    /// A change since the session last took its inputs moved the language. Guarded by `lock`.
    var initLanguagePending = false
    /// The last job ``scheduleOrderedSessionWork(_:)`` started. Guarded by `lock`.
    var orderedSessionWorkTail: Task<Void, Never>?
    /// The one timer for the session's next authority boundary, such as a grant reaching its
    /// maximum age, and the instant it waits for. Guarded by `lock`.
    var sessionDeadlineTask: Task<Void, Never>?
    var sessionDeadlineAt: Int64?
    /// Sleeps until a deadline. Tests replace it to fire a deadline on demand.
    var sleepUntilDeadline: @Sendable (_ milliseconds: Int64) async throws -> Void = { milliseconds in
        try await Task.sleep(nanoseconds: UInt64(max(0, milliseconds)) * 1_000_000)
    }
    var sessionChoiceUnsubscribe: (@Sendable () -> Void)?
    /// Whether this core logged that its project is an unclaimed sandbox. Callers hold `lock`.
    var sessionUnclaimedWarned = false
    var sessionDiagnosticError: CoreErrorInfo?
    /// The snapshot first published after each session commit, by the session's commit count, so a
    /// choice reports its own state even when an observer saved again before it was announced.
    /// Guarded by `lock`.
    var committedSnapshots: [Int: ConsentSnapshot] = [:]
    /// Categories app code registered with ``registerConsentCategories(_:)``.
    var registeredConsentCategories: Set<ConsentCategory> = []
    /// Held from a registration's union until the session has its category list.
    let categoryRegistrationLock = NSRecursiveLock()
    /// Test seam: runs after a registration builds its category list, before the
    /// session receives it.
    var choicePurposesWillApply: (() -> Void)?
    /// Undeclared categories already warned about, once each.
    var undeclaredCategoryWarnings: Set<ConsentCategory> = []
    /// Undeclared categories used before a policy resolved.
    var pendingRuntimeCategories: Set<ConsentCategory> = []
    /// Where debug-build warnings go. Tests replace it.
    var developmentWarning: @Sendable (String) -> Void = { NSLog("%@", $0) }
    var sessionIabAdapter: SessionTCFAdapter?
    var sessionIabConfig: IABConfiguration?
    var sessionBaseGvl: GlobalVendorList?
    /// When ``sessionBaseGvl`` was fetched, on the device's wall clock. `nil` for a cached
    /// list stored without it, which counts as stale.
    var sessionGvlFetchedAt: Int64?
    var sessionGvl: GlobalVendorList?
    /// ``IABAuthority/listIdentity(_:)`` of ``sessionGvl``, with the base list and scope it was
    /// narrowed from, so an unchanged list is not hashed again on every sync.
    var sessionGvlIdentity: (base: GlobalVendorList, vendors: [Int]?, identity: String?)?
    /// Whether the session's vendor list came from the store. Kept beside the
    /// asset machine because a later fetch for the ATP list alone does not change
    /// where the vendor list came from.
    var sessionGvlFromCache = true
    /// The session's vendor-list and ATP fetch, with its backoff. Created on first
    /// use, on the config's scheduler. Read and sent under `lock`.
    private var sessionAssetMachineStorage: StateMachine<IABAssetPhase, IABAssetPhase.Event>?

    /// The asset machine, created on first use. Callers hold `lock`.
    func sessionAssetMachineLocked() -> StateMachine<IABAssetPhase, IABAssetPhase.Event> {
        if let machine = sessionAssetMachineStorage { return machine }
        let machine = StateMachine<IABAssetPhase, IABAssetPhase.Event>(
            initial: .idle, transition: IABAssetPhase.transition,
            scheduler: config?.scheduler ?? TaskScheduler(),
            onEnter: { state, scope in
                guard case let .failed(key, _, delayMs) = state else { return }
                // The timer opens the way for the next plan and fetches nothing.
                scope.schedule(after: delayMs) { [weak self] in
                    guard let self else { return }
                    self.lock.withLock { self.sessionAssetMachineStorage }?.send(.retryDue(key: key))
                }
            })
        sessionAssetMachineStorage = machine
        return machine
    }

    /// Where the session's IAB asset fetch is. A test seam.
    var sessionAssetPhase: IABAssetPhase? {
        lock.withLock { sessionAssetMachineStorage }?.state
    }
    var sessionAdTechProvidersList: AdditionalConsentList?
    var sessionCustomVendors: [IABCustomVendor] = []
    var sessionCommittedIAB: IABCommittedConsent?
    var sessionPendingCommittedIAB: IABCommittedConsent?
    /// The list identity ``sessionPendingCommittedIAB`` was built against, which stands for its
    /// TC string while the save is in flight and is stored once it lands.
    var sessionPendingListIdentity: String?
    var sessionIabLastRestoreKey: String?
    /// The saved TC string the core asks again for, while it does: one saved against other
    /// disclosures (a vendor list whose ``IABAuthority/listIdentity(_:)`` differs, or none
    /// recorded) or under publisher restrictions the policy no longer has. The policy session
    /// owes no choice then, so the snapshot owes one for it, as the web's `askAgain` opens the
    /// banner and as the Kotlin core's `iabAskAgain` does. A decision restored against the
    /// list and restrictions in force ends it.
    var sessionIabAskAgain: String?

    /// The last native decision. The bridge does not receive the full draft.
    public func iabConsent() -> IABCommittedConsent? {
        lock.withLock { iabConsentLocked() }
    }

    /// The published snapshot and the TC String it goes with, read under one lock, so
    /// a web view never pairs one revision's permissions with another's string.
    /// The snapshot, its committed TC string and the app's CMP ID (the policy adapter's,
    /// else `CoreConfig.iab`'s), read together for the WebView state.
    func webViewStateInputs() -> (snapshot: ConsentSnapshot, tcString: String?, cmpId: Int?) {
        lock.withLock { (currentSnapshot, iabConsentLocked()?.tcString, (sessionIabConfig ?? config?.iab)?.cmpId) }
    }

    private func iabConsentLocked() -> IABCommittedConsent? {
        activeSession.flatMap { sessionIABConsentLocked($0) }
    }

    /// Check a vendor and purpose together from current native authority, before JS starts.
    public func isIABAllowed(vendorId: Int, purposeId: Int, basis: IABLegalBasis) -> Bool {
        // Read authority and its disclosure under the same lock as the commit.
        lock.withLock {
            guard let session = activeSession else { return false }
            return sessionIsIABAllowedLocked(session, vendorId: vendorId, purposeId: purposeId, basis: basis)
        }
    }

    /// List state and disclosure versions without a full-GVL bridge payload.
    public func iabStatus() -> IABLifecycleStatus {
        lock.withLock {
            guard let session = activeSession else {
                return IABLifecycleStatus(availability: .unavailable, requiresConsent: true,
                    revision: currentSnapshot.revision, vendorListVersion: nil, policyVersion: nil)
            }
            return sessionIABStatusLocked(session)
        }
    }

    /// Last readable provider disclosures, including stale copy. Check additionalConsentStatus
    /// before offering a new grant. Reading does not renew list authority.
    public func adTechProviderDisclosures() -> [AdTechProvider]? {
        lock.withLock { sessionIabAdapter != nil ? sessionAdTechProvidersList?.providers : nil }
    }

    /// Read ATP disclosures once when opening native preferences, without a JS fetch.
    public func adTechProviders() -> [AdTechProvider]? {
        lock.withLock { sessionIabAdapter != nil ? sessionAdTechProvidersList?.providers : nil }
    }

    /// The custom (non-IAB) vendors `/init` served, in the order served. Empty when none.
    public func iabCustomVendors() -> [IABCustomVendor] {
        lock.withLock { sessionIabAdapter != nil ? sessionCustomVendors : [] }
    }

    /// Check committed custom vendor consent without a JS runtime. ATT remains a separate gate.
    public func isCustomVendorAllowed(_ id: String) -> Bool {
        iabConsent()?.choices.customVendorConsents.contains(id) == true
    }

    /// The Inth categories the committed TC String grants, by the web's derivation
    /// (``IABPurposeCategories``), or `nil` when no decision is current. Registered vendors after
    /// publisher restrictions, custom vendors and listed ad tech providers decide which purposes
    /// count.
    public func iabPurposeCategories() -> [OptionalConsentCategory: Bool]? {
        guard let consent = iabConsent(), let presentation = iabPresentation() else { return nil }
        let basis = IABPurposeCategories.consentBasis(
            vendorConsentPurposes: presentation.vendors.values.map(\.consentPurposes),
            customVendors: presentation.customVendors,
            adTechProvidersListed: presentation.adTechProviders?.isEmpty == false)
        return IABPurposeCategories.categories(purposeConsents: Set(consent.choices.purposeConsents), basis: basis)
    }

    /// Check committed ATP consent without a JS runtime. ATT remains a separate gate.
    public func isAdTechProviderAllowed(_ id: Int) -> Bool {
        iabConsent()?.choices.adTechProviderConsents?.contains(id) == true
    }

    /// Distinguish an unavailable ATP list from a deliberately empty configured list.
    public func additionalConsentStatus() -> IABListAvailability {
        lock.withLock { activeSession == nil ? .unavailable : sessionAdditionalConsentStatusLocked() }
    }

    /// Open a draft on the current disclosed list. Retry after a missing or stale list.
    public func openIABDraft() -> IABDraft? {
        lock.withLock { activeSession.flatMap { sessionOpenIABDraftLocked($0) } }
    }

    /// The publisher restrictions this core was configured with, empty without IAB. A screen that
    /// shows the served list as it is discloses the wrong legal bases while any are set; the core's
    /// own projection is in ``iabPresentation()``.
    public var iabPublisherRestrictions: [IABPublisherRestriction] {
        lock.withLock { sessionIabAdapter != nil ? (sessionIabConfig?.publisherRestrictions ?? []) : [] }
    }

    /// What Accept all saves on the current disclosed list: every live partner's bases under the
    /// publisher's disclosure and restrictions, exactly as ``save(_:expectedRevision:)`` builds them
    /// for ``CommitIntent/all``. `nil` whenever ``openIABDraft()`` is.
    public func iabAcceptAllChoices() -> IABChoices? {
        lock.withLock { activeSession.flatMap { sessionIABAcceptAllChoicesLocked($0) } }
    }

    /// Capture retained disclosure and a draft atomically. Check `canEdit` before offering grants.
    public func iabPresentation() -> IABPresentation? {
        lock.withLock { activeSession.flatMap { sessionIABPresentationLocked($0) } }
    }

    /// Save against the exact revision shown by a native presenter.
    public func saveIAB(_ draft: IABDraft, categories: [OptionalConsentCategory: Bool]) -> CommitResult {
        save(.iab(draft.choices, categories: categories), expectedRevision: draft.revision)
    }

    var user: KernelUser?
    var overrides = ConsentOverrides.default()
    /// The overrides the host configured, as opposed to the ones the snapshot carries.
    /// ``reset()`` keeps a country pinned for QA.
    var configuredOverrides = ConsentOverrides.default()
    /// Highest revision already written to the store.
    var persistedRevision = 0
    /// Whether the session started from stored state. Backs ``hasStoredSnapshot``,
    /// which a binding layer reports in its handshake.
    var restoredFromStore = false
    /// Scheduled work and the callers waiting for it to finish.
    private let work = WorkCounter()

    // MARK: - Collaborators

    let events = EventHub()
    let observers = ObserverSet()

    public init() {}

    // MARK: - Bootstrap

    /// Start the kernel. Idempotent and safe to call from any launch hook,
    /// including several of them, which is what a library that can be installed by
    /// both a Swift app and a React Native bridge has to tolerate.
    ///
    /// The stored session record and the last `/init` answer are read synchronously,
    /// so the first ``snapshot()`` after this returns already reflects stored consent
    /// with no network. A first launch with nothing stored stays fail-closed until
    /// `/init` answers. ``refresh()`` and ``replayThenRefresh()`` retry it.
    ///
    /// Internal API. Apps install through `InthApple.install(InthAppleConfiguration(projectURL:))`.
    /// A `dryRun` configuration in a release build is refused: nothing starts and
    /// reads stay deny-all.
    @_spi(InthInternal) public func bootstrap(_ config: CoreConfig) {
        if config.dryRun, !InthBuild.isDebug {
            NSLog("%@", "Inth: \(InthBuild.dryRunRefusal()) The consent core was not started.")
            return
        }
        let adopted = lock.withLock {
            guard lifecycle.state == .unstarted else { return false }
            lifecycle.send(.start)
            self.config = config
            self.overrides = config.overrides
            self.configuredOverrides = config.overrides
            self.user = config.user
            return true
        }
        // A second call is a no-op, not an error: re-adopting a store mid-session
        // would silently orphan the subject id.
        guard adopted else { return }
        // A refused vendor-storage publication fails closed, and says so.
        (config.storageBus as? UserDefaultsStorageBus)?.addFailureReporter { [weak self] in
            self?.events.emit(.error(CoreErrorInfo(
                code: "storage-bus-write-failed",
                message: "The IABTCF_ and IABGPP_ keys could not be written, so they were cleared. Vendors read no consent until the next publication lands.")))
        }
        bootstrapSession(config)
    }

    /// Stop this core for good.
    ///
    /// The core keeps answering reads from the last state it published, so a gate
    /// that still holds it stays where it was. Everything else ends: no refresh or
    /// list fetch starts again, and writes are refused with `disposed`. Safe to call
    /// more than once. ``Inth`` disposes a core it drops.
    public func dispose() {
        let (assets, unsubscribe) = lock.withLock { () -> (StateMachine<IABAssetPhase, IABAssetPhase.Event>?, (@Sendable () -> Void)?) in
            guard !disposedLocked else { return (nil, nil) }
            lifecycle.send(.dispose)
            let views: (@Sendable () -> Void)? = sessionUnsubscribe
            let choices: (@Sendable () -> Void)? = sessionChoiceUnsubscribe
            sessionUnsubscribe = nil
            sessionDeadlineTask?.cancel()
            sessionDeadlineTask = nil
            sessionDeadlineAt = nil
            sessionChoiceUnsubscribe = nil
            let unsubscribe: @Sendable () -> Void = {
                views?()
                choices?()
            }
            return (sessionAssetMachineStorage, unsubscribe)
        }
        assets?.send(.dispose)
        unsubscribe?()
    }

    /// Whether ``dispose()`` has run.
    public var isDisposed: Bool {
        lock.withLock { disposedLocked }
    }

    /// Whether ``bootstrap(_:)`` has taken effect.
    public var isBootstrapped: Bool {
        lock.withLock { bootstrapped }
    }

    /// The overrides in force, whether or not a policy has resolved.
    ///
    /// A binding layer merges a partial override document against this rather than
    /// against ``ConsentSnapshot/overrides``, because the snapshot only carries the
    /// context a policy was evaluated against: while ``ConsentSnapshot/policyPending``
    /// is set, nothing has been evaluated, and merging against a snapshot that has not
    /// caught up would drop the values an earlier call set.
    public var currentOverrides: ConsentOverrides {
        lock.withLock { overrides }
    }

    /// The identified user currently attached to this core, if any.
    @_spi(InthInternal) public var currentUser: KernelUser? {
        lock.withLock { user }
    }

    /// Whether consent state exists on disk: either the session started from a stored
    /// record or `/init` answer, or it has persisted one since.
    ///
    /// A binding layer reports this in its handshake so JavaScript can tell "cold
    /// install, nothing stored" apart from "returning user, cached consent", which
    /// is the difference between showing a banner at first frame and waiting for the
    /// network to say the same thing. Reads stay synchronous either way.
    public var hasStoredSnapshot: Bool {
        lock.withLock { restoredFromStore || persistedRevision > 0 }
    }

    // MARK: - Reads

    /// The current state. Synchronous, and never touches disk or the network.
    public func snapshot() -> ConsentSnapshot {
        lock.withLock { currentSnapshot }
    }

    /// The vendor list this device last was served, for a host app's own Swift code.
    ///
    /// The same value the React Native boundary reads at `snapshot.iab.gvl`, read off
    /// the same snapshot, so a dialog rendered natively and a dialog rendered in
    /// JavaScript cannot end up describing different vendors. Synchronous, and it never
    /// fetches: `nil` means no list has been served that this build could read, which
    /// is the normal answer for every policy that is not `iab`.
    public func globalVendorList() -> GlobalVendorList? {
        lock.withLock { currentSnapshot.iab?.gvl }
    }

    /// Whether processing in `category` is permitted right now.
    ///
    /// Synchronous, and never touches disk or the network. While the policy is still
    /// outstanding this answers `false` for every optional category, whichever way
    /// the eventual default lands.
    public func isAllowed(_ category: ConsentCategory) -> Bool {
        noteRuntimeCategory(category)
        return lock.withLock {
            if currentSnapshot.policyPending, category != .necessary { return false }
            return currentSnapshot.effectivePermissions.value(for: category)
        }
    }

    /// Whether a real answer exists: the core has a policy from the backend, live or
    /// stored, and that policy is in force.
    ///
    /// The two flags a gate must consult, combined into the question a host asks first:
    /// ``ConsentCore/decision(for:)`` says what is permitted, and this says whether
    /// that answer is final yet or still `pending`. Synchronous, one read of in-memory
    /// state, no disk, no network, because ad SDKs call it from
    /// `applicationDidFinishLaunching` and a block there is a watchdog kill.
    public func isReady() -> Bool {
        lock.withLock { currentSnapshot.ready && !currentSnapshot.policyPending }
    }

    /// Why `category` may or may not run, for a host app's own Swift code.
    ///
    /// This is the answer an analytics or advertising SDK needs when it starts before
    /// the React Native bundle exists, and it is a public API in its own right rather
    /// than a detail behind the bridge. ``isAllowed(_:)`` cannot carry it: `false` means
    /// both "the subject refused" and "nothing has resolved", and those need opposite
    /// handling. See ``ConsentDecision`` for what each case obliges the caller to do.
    ///
    /// Derived from ``snapshot()`` and nothing else, so the gate can never disagree with
    /// the state the UI is showing, and no platform authorization can move a category
    /// from `pending` or `denied` to `granted`. Same hot-path rule as ``isAllowed(_:)``:
    /// one read of in-memory state.
    ///
    /// - Parameter category: The category to answer for, `necessary` included.
    /// - Returns: `.granted`, `.denied`, or `.pending` for the current snapshot.
    public func decision(for category: ConsentCategory) -> ConsentDecision {
        lock.withLock { ConsentDecision(snapshot: currentSnapshot, category: category) }
    }

    /// Watch one category. Fires with the current value immediately, then on every
    /// change to that category.
    ///
    /// Firing immediately is what lets a script gate be written as "register and
    /// load if allowed" without a separate read, and without a race between the two.
    ///
    /// The core holds `onChange` until the returned handle is cancelled or released.
    public func gate(
        _ category: OptionalConsentCategory,
        _ onChange: @escaping @Sendable (Bool) -> Void
    ) -> ConsentSubscription {
        noteRuntimeCategory(category.category)
        let subscription = GateSubscription(category: category, onChange: onChange)
        let registration = observers.add { subscription.consentDidChange($0) }
        let (allowed, revision) = lock.withLock { () -> (Bool, Int) in
            let readable = currentSnapshot
            return (readable.effectivePermissions.value(for: category), readable.revision)
        }
        subscription.deliverInitial(allowed, revision: revision)
        return registration
    }

    /// Watch one category as a ``ConsentDecision``, and keep watching it.
    ///
    /// The rules the boolean ``gate(_:_:)`` already has, plus the one that matters to a
    /// late starter: a listener registered after the decision has been reached still
    /// receives that decision rather than silence, so an SDK that initializes two
    /// seconds into the launch does not have to know what it missed. The callback fires
    /// at registration with the current decision, again on every change of decision, and
    /// ``ConsentSubscription/cancel()`` on the returned handle ends it.
    ///
    /// `pending` is a real delivery, not a placeholder: a listener that hears it must
    /// stay registered, because the same handle is what tells it the answer. A host that
    /// only ever wants to start something reads ``decision(for:)`` once and registers
    /// only when that answer is `pending`.
    ///
    /// Delivery runs on whichever queue published the change, off the main thread unless
    /// the host arranges otherwise.
    ///
    /// - Parameters:
    ///   - category: The category to watch. Takes `necessary`, which always answers
    ///     `granted`, so that a gate written over every category needs no special case.
    ///   - onChange: Called with the current decision, then with each new one.
    /// - Returns: A handle that owns `onChange`. Cancelling or releasing it ends the
    ///   subscription.
    public func gate(
        _ category: ConsentCategory,
        _ onChange: @escaping @Sendable (ConsentDecision) -> Void
    ) -> ConsentSubscription {
        noteRuntimeCategory(category)
        let subscription = DecisionGateSubscription(category: category, onChange: onChange)
        // Register before the first read, in that order: a change that lands between
        // the two is delivered by the observer, and the seed below then stands down
        // rather than putting an older decision on the end of the callback's sequence.
        // Missing a change would leave an SDK switched off with nothing left listening,
        // which is the failure this gate exists to prevent, so the possible cost here
        // is one redundant delivery instead.
        let registration = observers.add { subscription.consentDidChange($0) }
        let (current, revision) = lock.withLock { () -> (ConsentDecision, Int) in
            let readable = currentSnapshot
            return (ConsentDecision(snapshot: readable, category: category), readable.revision)
        }
        subscription.deliverInitial(current, revision: revision)
        return registration
    }

    /// Watch the whole snapshot.
    ///
    /// The core holds `observer` until the returned handle is cancelled or released,
    /// so an inline closure keeps firing with nothing else referencing it. Keep the
    /// handle for as long as you want updates. A closure that captures its owner
    /// should capture it weakly, or the owner keeps its own registration alive.
    ///
    /// Called on an arbitrary queue, off the main thread unless the host arranges
    /// otherwise. UI layers must hop.
    ///
    /// - Parameter observer: Called with each published snapshot.
    /// - Returns: A handle that owns `observer`.
    public func onChange(
        _ observer: @escaping @Sendable (ConsentSnapshot) -> Void
    ) -> ConsentSubscription {
        observers.add(observer)
    }

    /// Events as a stream, from the moment this is called.
    public var eventStream: AsyncStream<CoreEvent> {
        events.stream()
    }

    // MARK: - Writes

    /// Record a consent decision.
    ///
    /// Returns as soon as the decision is local and durable; delivery to the backend
    /// is asynchronous. ``CommitResult/Status-enum/committed`` asserts the device side
    /// only. A save that cannot be recorded answers ``rejected`` with
    /// `not-bootstrapped`, `concurrent-change`, `policy-pending`, `queue-write-failed`
    /// (the device could not store it) or `disposed`, and changes nothing.
    @discardableResult
    public func save(_ intent: CommitIntent, expectedRevision: Int? = nil) -> CommitResult {
        if isDisposed {
            let info = Self.disposedError("save")
            return CommitResult(
                status: .rejected, revision: snapshot().revision,
                permissions: snapshot().effectivePermissions, consentAction: intent.action, error: info)
        }
        return saveOnSession(intent, expectedRevision: expectedRevision)
    }

    /// Record that the notice was dismissed. Grants nothing: a dismissal is not a
    /// choice, and the optional categories stay wherever the policy left them.
    /// - Returns: True only after durable local storage accepts the acknowledgement.
    @discardableResult
    public func dismissNotice() -> Bool {
        guard !isDisposed, let session = lock.withLock({ activeSession }) else { return false }
        return dismissNoticeOnSession(session)
    }

    /// Fetch the policy again. The contract's refresh, called on foreground or after a
    /// reachability change. A first launch that failed to fetch the policy retries here.
    public func refresh() {
        guard !isDisposed, let session = lock.withLock({ activeSession }) else { return }
        scheduleSessionWork { [weak self] in
            await session.refresh()
            self?.handleSessionDidChange(emitRefreshEvent: true)
        }
    }

    /// Send queued records, then fetch the policy again, after foreground or
    /// connectivity recovery. Returns after scheduling.
    public func replayThenRefresh() {
        guard !isDisposed, let session = lock.withLock({ activeSession }) else { return }
        scheduleSessionWork { [weak self] in
            await session.flush()
            await session.refresh()
            self?.handleSessionDidChange(emitRefreshEvent: true)
        }
    }

    /// Attach an identified user. The Inth subject id does not change: an external
    /// id is a second key on the same subject, not a new subject.
    ///
    /// With an `identityToken` the session signs its requests and reads the user's
    /// state. Without one it signs out, so the previous user's token never signs this
    /// user's acts. Under `dryRun` nothing is sent.
    public func identify(_ user: KernelUser, identityToken: String? = nil) {
        guard !isDisposed, let session = lock.withLock({ activeSession }) else { return }
        identifyOnSession(session, user: user, identityToken: identityToken)
    }

    /// Forget the external id. Consent records and the subject id stay: the
    /// subject's decisions belong to the device's subject, not to the account that
    /// happened to be signed in when they were made.
    public func logout() {
        guard !isDisposed, let session = lock.withLock({ activeSession }) else { return }
        logoutOnSession(session)
    }

    /// Change the geographic, language, or GPC context.
    ///
    /// GPC applies at once. A new territory or language fetches the policy again. On a
    /// core built with ``init(session:)``, `gpc` does not apply: the session's
    /// `readGpc` owns GPC.
    public func setOverrides(_ overrides: ConsentOverrides) {
        guard !isDisposed, let session = lock.withLock({ activeSession }) else { return }
        setOverridesOnSession(session, overrides: overrides)
    }

    /// Ask for every queued record to be delivered. Call on launch, on foreground,
    /// and on a reachability change.
    public func flushPending() {
        guard !isDisposed, let session = lock.withLock({ activeSession }) else { return }
        scheduleSessionWork { [weak self] in
            await session.flush()
            self?.handleSessionDidChange()
        }
    }

    /// Wipe consent and return the device to the state a first launch is in.
    ///
    /// No choice survives, so the prompt is owed again once the policy is fetched,
    /// which this does without the caller asking. The subject id rotates, the vendor
    /// storage bus is cleared, and the host's configured overrides stay.
    /// `packages/native-protocol/CONTRACT.md` states this under "Wiping consent (reset)".
    public func reset() {
        guard !isDisposed, let session = lock.withLock({ activeSession }) else { return }
        resetOnSession(session)
    }

    /// Everything waiting to reach the backend. Under `dryRun` that is nothing: the session
    /// keeps the records on the device and never sends them.
    public func pendingSaveCount() -> Int {
        let (session, dryRun) = lock.withLock { (activeSession, config?.dryRun ?? false) }
        guard !dryRun else { return 0 }
        return session?.currentOutbox.open().count ?? 0
    }

    /// Repair vendor storage from current native authority and its validity clock.
    /// Never restore a raw stored grant or treat the vendor mirror as consent.
    public func rebuildTcStorageBus() {
        guard !isDisposed, let session = lock.withLock({ activeSession }) else { return }
        rebuildSessionTcStorageBus(session)
    }

    // MARK: - Idle

    /// Await everything the core has scheduled.
    ///
    /// A binding layer rarely wants this; a test wants it constantly, because
    /// "the record was stored before the call" and "the replay sent the same
    /// bytes" are only observable once the scheduled work has landed.
    public func waitUntilIdle() async {
        await work.waitUntilIdle()
    }

    // MARK: - Async work

    /// Like ``scheduleSessionWork(_:)``, but each job starts only once the one scheduled before
    /// it has ended, so jobs run in the order they were scheduled.
    func scheduleOrderedSessionWork(_ job: @escaping @Sendable () async -> Void) {
        work.begin()
        lock.withLock {
            let previous = orderedSessionWorkTail
            orderedSessionWorkTail = Task.detached(priority: .userInitiated) {
                await previous?.value
                if !self.isDisposed { await job() }
                self.work.end()
            }
        }
    }

    func scheduleSessionWork(_ job: @escaping @Sendable () async -> Void) {
        work.begin()
        Task.detached(priority: .userInitiated) {
            // Work scheduled before a dispose starts nothing once it runs.
            if !self.isDisposed { await job() }
            self.work.end()
        }
    }

    /// Work the session starts on its own. Unlike ``scheduleSessionWork(_:)`` it runs after a
    /// dispose as well: a dispose does not stop the person's records from going out.
    func trackSessionWork(_ job: @escaping @Sendable () async -> Void) {
        work.begin()
        Task.detached(priority: .userInitiated) {
            await job()
            self.work.end()
        }
    }

    static func disposedError(_ operation: String) -> CoreErrorInfo {
        CoreErrorInfo(code: "disposed", message: "ConsentCore.\(operation)() was called after dispose().")
    }

    // MARK: - Gate plumbing

    /// One boolean gate's callback, in revision order, waking only on a change.
    private final class GateSubscription: @unchecked Sendable {
        private let category: OptionalConsentCategory
        private let onChange: @Sendable (Bool) -> Void
        private let delivery = LatestDelivery<Bool>()

        init(category: OptionalConsentCategory, onChange: @escaping @Sendable (Bool) -> Void) {
            self.category = category
            self.onChange = onChange
        }

        func deliverInitial(_ value: Bool, revision: Int) {
            delivery.offerInitial(value, revision: revision, onChange)
        }

        func consentDidChange(_ snapshot: ConsentSnapshot) {
            delivery.offer(
                snapshot.effectivePermissions.value(for: category), revision: snapshot.revision,
                dedupe: true, onChange)
        }
    }

    /// One decision gate's callback, kept in order.
    ///
    /// The decision is what changed, not the snapshot: a revision that rewrites the
    /// prompt or the location without moving this category's permission must not wake a
    /// gate. ``LatestDelivery`` drops an older revision, makes the registration seed
    /// stand down once a publication arrived, and follows a late call with the newest
    /// decision, without holding a lock across the callback.
    private final class DecisionGateSubscription: @unchecked Sendable {
        private let category: ConsentCategory
        private let onChange: @Sendable (ConsentDecision) -> Void
        private let delivery = LatestDelivery<ConsentDecision>()

        init(
            category: ConsentCategory,
            onChange: @escaping @Sendable (ConsentDecision) -> Void
        ) {
            self.category = category
            self.onChange = onChange
        }

        /// Deliver the decision in force at registration, unless a publication already
        /// delivered a newer one while the registration was being wired up.
        func deliverInitial(_ decision: ConsentDecision, revision: Int) {
            delivery.offerInitial(decision, revision: revision, onChange)
        }

        func consentDidChange(_ snapshot: ConsentSnapshot) {
            delivery.offer(
                ConsentDecision(snapshot: snapshot, category: category), revision: snapshot.revision,
                dedupe: true, onChange)
        }
    }
}


extension CommitIntent {
    var action: ConsentAction {
        switch self {
        case .all: return .all
        case .necessary: return .necessary
        case .custom, .iab: return .custom
        }
    }
}

/// Work the core has scheduled, and the callers waiting for none. A leaf lock: the
/// state machines count work from their handlers, under their own locks.
final class WorkCounter: @unchecked Sendable {
    private let lock = Lock()
    private var count = 0
    private var waiters: [CheckedContinuation<Void, Never>] = []

    func begin() {
        lock.withLock { count += 1 }
    }

    func end() {
        let ready = lock.withLock { () -> [CheckedContinuation<Void, Never>] in
            count -= 1
            guard count <= 0 else { return [] }
            count = 0
            defer { waiters = [] }
            return waiters
        }
        for waiter in ready { waiter.resume() }
    }

    var isIdle: Bool { lock.withLock { count == 0 } }

    func waitUntilIdle() async {
        while true {
            await withCheckedContinuation { (continuation: CheckedContinuation<Void, Never>) in
                let busy = lock.withLock { () -> Bool in
                    guard count > 0 else { return false }
                    waiters.append(continuation)
                    return true
                }
                if !busy { continuation.resume() }
            }
            if isIdle { return }
        }
    }
}