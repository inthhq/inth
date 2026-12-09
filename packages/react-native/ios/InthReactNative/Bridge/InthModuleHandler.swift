#if canImport(InthApple)
import InthApple
#endif
#if canImport(InthCore)
// SwiftPM builds the consent kernel as its own module. CocoaPods compiles the vendored
// copy into this module instead, where the import would fail, so it is conditional
// rather than assumed.
import InthCore
#endif
import Foundation

/// Why an async bridge call could not be carried out.
///
/// `code` is what JavaScript sees in the rejection, so the set is small and each one
/// names the fix.
public struct InthBridgeError: Error, Equatable, Sendable {
    public let code: String
    public let message: String

    public init(code: String, message: String) {
        self.code = code
        self.message = message
    }

    /// No core is running, so nothing can be read or recorded.
    ///
    /// The message names both ways to end up here, because the launch hook that
    /// refuses a retired `Info.plist` key reports through the same answer as one that
    /// found no backend at all.
    public static let notBootstrapped = InthBridgeError(
        code: "INTH_NOT_BOOTSTRAPPED",
        message: "Inth has no usable configuration, so the consent core was not started. Set com.inth.backend.url in Info.plist to your Inth project URL, such as https://your-project.inth.app, or install the core yourself before React Native initializes. If the key is set, the console line starting with Inth: says why it was refused."
    )

    /// The overrides document could not be read.
    public static let unreadableOverrides = InthBridgeError(
        code: "INTH_OVERRIDES_REJECTED",
        message: "The overrides document could not be read, so nothing was changed."
    )

    /// The document carried a `gpc` that is neither a boolean nor null.
    ///
    /// Shares the rejection code with ``unreadableOverrides`` and differs in the
    /// message, because the caller's fix is one field rather than the whole document.
    public static let unreadableGpcOverride = InthBridgeError(
        code: "INTH_OVERRIDES_REJECTED",
        message: "The overrides document carries a gpc that is neither true, false, nor null, so nothing was changed."
    )

    /// The overrides document names a field this build retired.
    ///
    /// Separate from ``unreadableOverrides`` on purpose: a host that sees this code has
    /// one line to delete, while the generic code means the document itself is
    /// malformed. The message names the field and the one that replaces it, so nobody
    /// has to guess whether an override they still believe is set actually applied.
    public static func retiredOverrides(_ fields: [String]) -> InthBridgeError {
        InthBridgeError(
            code: "INTH_OVERRIDES_RETIRED",
            message: "The overrides document carries the retired field(s) \(fields.joined(separator: ", ")), which this build does not reinterpret: publisher test mode is a client option and not an override, and v3 has no msa privacy signal. Send country, region, language, and gpc instead; nothing was changed."
        )
    }

    /// The build carries no `NSUserTrackingUsageDescription`, so Apple has no prompt to
    /// show and the request was refused before it was made.
    ///
    /// The message names the plugin parameter that writes the key, because a host that
    /// hits this asked for a prompt on a build that cannot show one, and the failure it
    /// would have seen instead is a silent `denied`.
    public static let trackingNotConfigured = InthBridgeError(
        code: "INTH_TRACKING_NOT_CONFIGURED",
        message: "This build carries no NSUserTrackingUsageDescription, so the App Tracking Transparency prompt cannot be shown and nothing was asked. Set enableAppTrackingTransparency and trackingUsageDescription on the Inth Expo plugin (or write the key yourself) and rebuild; without the key Apple suppresses the dialog and records the answer as denied without telling you. Nothing about consent changed."
    )

    /// This platform, or this OS, has no App Tracking Transparency to ask.
    public static let trackingUnsupported = InthBridgeError(
        code: "INTH_TRACKING_UNSUPPORTED",
        message: "This platform has no App Tracking Transparency, so there was nothing to ask. Tracking readiness reads as unsupported here, which means the platform adds no gate and the Inth decision alone decides; on Android that is permanent, because the advertising identifier sits behind Google Play services rather than a system prompt."
    )

    /// The age is not `{}` or a range of whole years.
    public static let unreadableAge = InthBridgeError(
        code: "INTH_AGE_REJECTED",
        message: "The age could not be read: send {} for unknown, or atLeast and below in whole years. Nothing was changed."
    )

    /// The core refused to re-resolve policy.
    public static let refreshFailed = InthBridgeError(
        code: "INTH_REFRESH_FAILED",
        message: "The consent core could not re-resolve the policy."
    )

    /// The external id could not be attached.
    public static let identifyFailed = InthBridgeError(
        code: "INTH_IDENTIFY_FAILED",
        message: "The subject could not be identified."
    )

    /// The session gate state is not a `NativeSessionGateState` this build reads. The
    /// stored one was dropped, so the pre-JS gate reads closed until the next write.
    public static let unreadableSessionGateState = InthBridgeError(
        code: "INTH_SESSION_GATE_STATE_REJECTED",
        message: "The session gate state could not be read, so the stored one was dropped and the pre-JS gate reads closed."
    )

    /// The session gate state did not reach storage, or there is no store to write it to.
    /// An older state is not left behind to answer for it, so the pre-JS gate reads closed.
    public static let sessionGateStateNotStored = InthBridgeError(
        code: "INTH_SESSION_GATE_STATE_NOT_STORED",
        message: "The session gate state could not be stored, so the pre-JS gate reads closed until the next write."
    )

    /// The stored session gate state could not be removed, so the pre-JS gate may still
    /// read it.
    public static let sessionGateStateNotCleared = InthBridgeError(
        code: "INTH_SESSION_GATE_STATE_NOT_CLEARED",
        message: "The stored session gate state could not be removed, so the pre-JS gate may still read contract 2."
    )
}

/// Everything the TurboModule does, with no React Native in it.
///
/// The iOS module and the Kotlin module are both thin adapters over their core, and
/// the interesting failures live in the shared part: what a payload looks like on the
/// wire, which call needs a running core, what happens before one exists. Keeping
/// that here means it compiles and is tested outside an app build, and that the
/// RN-facing file stays a mapping between two type systems rather than a place where
/// consent behaviour can hide.
public struct InthModuleHandler {
    /// Starts the core if no launch hook did. Injectable so a test can watch the
    /// call count instead of touching `Info.plist`.
    public let startCore: @Sendable () -> Bool

    /// Reads Apple's tracking answer.
    ///
    /// Injectable for the same reason as `startCore`: the four platform states cannot be
    /// produced on a test machine, and the mapping that turns them into arms is the part
    /// worth pinning.
    public let trackingPlatformStatus: @Sendable () -> InthTrackingPlatformStatus?

    /// Whether this binary carries a prompt string.
    public let trackingPromptStringPresent: @Sendable () -> Bool

    /// Shows Apple's dialog. Reached only when ``InthTrackingGate`` chose `.standard`.
    public let trackingPrompt: @Sendable (@escaping (InthTrackingPlatformStatus?) -> Void) -> Void

    /// Whether this runtime answers Apple's expanded European Union request.
    ///
    /// Injectable because the answer is a property of the running system and no test
    /// machine can have both halves of it. The two branches it selects are the two paths
    /// this package supports, so a test that drives both is driving the real decision and
    /// not a copy of it.
    public let trackingExpandedInterfaceAvailable: @Sendable () -> Bool

    /// Shows Apple's expanded request. Reached only when ``InthTrackingGate`` chose
    /// `.expanded`.
    ///
    /// Answers `false` when the call could not be made after all, which sends the request
    /// down ``trackingPrompt`` instead. Returning that boolean rather than assuming the
    /// capability probe is still true a moment later is what keeps a lazily linked App
    /// Tracking Transparency from turning into a tracking request that never resolves: the
    /// caller is told, in the same breath, that nothing was asked.
    public let trackingExpandedPrompt: @Sendable (
        _ preferExpandedInterface: Bool,
        _ additionalInformationSelected: (() -> Void)?,
        _ completion: @escaping (InthTrackingPlatformStatus?) -> Void
    ) -> Bool

    /// The requests waiting on the one Apple call in flight.
    ///
    /// A reference box because this handler is a struct, and the state has to outlive the
    /// copy that a second caller sees.
    public let trackingController: InthTrackingController

    /// Where `setSessionGateState` writes. Injectable so a test can use a memory store.
    public let gateStore: @Sendable () -> InthPolicyGateStore?

    /// Bridges native `onIdentityTokenExpired` requests to JavaScript and back.
    public let identityTokenRefreshBridge: InthIdentityTokenRefreshBridge

    public init(
        startCore: @escaping @Sendable () -> Bool = { InthReactNativeBootstrap.start() },
        trackingPlatformStatus: @escaping @Sendable () -> InthTrackingPlatformStatus? = { InthTracking.platformStatus() },
        trackingPromptStringPresent: @escaping @Sendable () -> Bool = { InthTracking.promptStringPresent() },
        trackingPrompt: @escaping @Sendable (@escaping (InthTrackingPlatformStatus?) -> Void) -> Void = { completion in InthTracking.requestPrompt(completion: completion) },
        trackingExpandedInterfaceAvailable: @escaping @Sendable () -> Bool = { InthTracking.expandedInterfaceAvailable() },
        trackingExpandedPrompt: @escaping @Sendable (
            _ preferExpandedInterface: Bool,
            _ additionalInformationSelected: (() -> Void)?,
            _ completion: @escaping (InthTrackingPlatformStatus?) -> Void
        ) -> Bool = { preferExpanded, additionalInformationSelected, completion in
            InthTracking.requestExpandedPrompt(
                preferExpandedInterface: preferExpanded,
                additionalInformationSelected: additionalInformationSelected,
                completion: completion
            )
        },
        trackingController: InthTrackingController? = nil,
        gateStore: @escaping @Sendable () -> InthPolicyGateStore? = { InthPolicyGateStore.shared },
        identityTokenRefreshBridge: InthIdentityTokenRefreshBridge = .shared
    ) {
        self.startCore = startCore
        self.gateStore = gateStore
        self.identityTokenRefreshBridge = identityTokenRefreshBridge
        self.trackingPlatformStatus = trackingPlatformStatus
        self.trackingPromptStringPresent = trackingPromptStringPresent
        self.trackingPrompt = trackingPrompt
        self.trackingExpandedInterfaceAvailable = trackingExpandedInterfaceAvailable
        self.trackingExpandedPrompt = trackingExpandedPrompt
        self.trackingController = trackingController ?? InthTrackingController(
            trackingPlatformStatus: trackingPlatformStatus,
            trackingPromptStringPresent: trackingPromptStringPresent,
            trackingPrompt: trackingPrompt,
            trackingExpandedInterfaceAvailable: trackingExpandedInterfaceAvailable,
            trackingExpandedPrompt: trackingExpandedPrompt
        )
    }

    /// The `getBootstrap()` payload.
    ///
    /// Reads the snapshot the core already holds. It never waits for the network: the
    /// handshake has to answer during the first render, and a policy that has not
    /// resolved yet is already expressible as `policyPending`.
    public func bootstrapPayload() -> String {
        ensureCore()
        return InthPayload.bootstrap(
            snapshot: Inth.snapshot(),
            hasStoredSnapshot: Inth.hasStoredSnapshot
        )
    }

    /// The `getSnapshot()` payload.
    public func snapshotPayload() -> String {
        ensureCore()
        let core = Inth.current
        let (snapshot, additions) = InthPayload.consistently(snapshot: { Inth.snapshot() }) {
            (core?.iabConsent(), core?.iabAcceptAllChoices(), core?.iabPresentation(),
             core.flatMap { InthTrackingConsent.iabMarketingConsented($0) }, core?.iabCustomVendors() ?? [])
        }
        return InthPayload.snapshot(snapshot, fallbackLanguage: deviceLanguage,
            iabConsent: additions.0, iabAcceptAll: additions.1, iabPresentation: additions.2,
            iabMarketingPurposes: additions.3, iabCustomVendors: additions.4, unclaimed: core?.unclaimed)
    }

    /// The `getWebViewConsent()` payload: `{ state, token, key }`.
    public func webViewConsentPayload() -> String {
        ensureCore()
        let state = Inth.current.map { WebViewConsentState(core: $0) }
            ?? WebViewConsentState(snapshot: Inth.snapshot(), tcString: nil)
        return "{\"state\":\(state.json()),\"token\":\"\(WebViewConsentScript.newToken())\","
            + "\"key\":\"\(WebViewConsentScript.newToken())\"}"
    }

    /// The `getTrackingAuthorization()` payload.
    ///
    /// No `ensureCore()` here, unlike every other read: the platform answer is not consent
    /// state and does not depend on a core existing. Starting one to answer a question
    /// about a dialog would be a side effect nobody asked for, and a host running with no
    /// backend still deserves the honest platform answer.
    public func trackingAuthorizationPayload() -> String {
        InthPayload.trackingAuthorization(
            InthTrackingGate.authorization(
                platform: trackingPlatformStatus(),
                promptStringPresent: trackingPromptStringPresent()
            ),
            answeredAt: trackingPromptStringPresent() ? trackingController.lastAnswerDate() : nil
        )
    }

    /// Ask the platform, or refuse before the question is ever made.
    ///
    /// The gate decides, and the only branch left here is which rejection to hand back.
    /// That ordering is the requirement: calling Apple without a prompt string shows
    /// nothing, records `denied` on the install permanently, and tells the caller nothing,
    /// so a refusal that names the missing key is the only answer the host can act on.
    ///
    /// Nothing here touches the snapshot, and nothing here can. A platform answer is not a
    /// consent decision, so a request that resolves `authorized` leaves every category
    /// exactly where the subject left it.
    ///
    /// `additionalInformation` asks Apple for the Additional Information button, for a caller
    /// that will handle the tap. Without it Apple shows no button.
    public func requestTrackingAuthorization(
        additionalInformation: Bool = false,
        _ completion: @escaping (Result<InthTrackingRequestResult, InthBridgeError>) -> Void
    ) {
        // JavaScript shows its own controls when the request resolves paused, so the native
        // action has nothing to do beyond letting Apple show the button.
        var handled: (@Sendable () -> Void)?
        if additionalInformation { handled = {} }
        trackingController.request(onAdditionalInformation: handled) { (result: Result<InthTrackingRequestResult, InthTrackingError>) in
            completion(result.mapError { error -> InthBridgeError in
                error == .notConfigured ? .trackingNotConfigured : .trackingUnsupported
            })
        }
    }

    /// Apply a consent action, returning the `CommitResult` payload.
    ///
    /// An unreadable intent and a missing core both resolve rather than reject: the
    /// result type carries the reason, and JavaScript renders it.
    public func commitPayload(intent: String) -> String {
        // An unreadable intent is refused before a core is started for it.
        guard InthPayload.parseCommitIntent(intent) != nil else {
            return InthPayload.invalidIntent(raw: intent)
        }
        guard ensureCore(), let core = Inth.current else {
            return InthPayload.notBootstrapped()
        }
        return InthPayload.commit(intent, core: core)
    }

    /// Replace the geographic, language, and GPC overrides.
    ///
    /// Applied as a replacement rather than a merge, because the protocol
    /// distinguishes an explicit null from an omitted field and the core's own merge
    /// cannot. The core re-resolves policy as part of setting overrides.
    ///
    /// A refused document leaves the live overrides exactly as they were, which is the
    /// only reason a refusal can be readable at all: the caller can still ask.
    public func applyOverrides(_ json: String) -> Result<Void, InthBridgeError> {
        guard ensureCore(), let core = Inth.current else { return .failure(.notBootstrapped) }
        switch InthPayload.parseOverrides(json, current: core.currentOverrides) {
        case let .failure(error): return .failure(error)
        case let .success(overrides):
            core.setOverrides(overrides)
            return .success(())
        }
    }

    /// Record that the notice was dismissed. Local only, so nothing to reject.
    public func dismissNotice() {
        guard ensureCore(), let core = Inth.current else { return }
        core.dismissNotice()
    }

    /// Declare categories used at runtime, a JSON array of names. Local only, so nothing
    /// to reject; a body that is not a list of names is ignored.
    public func registerConsentCategories(_ json: String) {
        guard ensureCore(), let core = Inth.current,
              let categories = InthPayload.parseCategoryList(json)
        else { return }
        core.registerConsentCategories(categories)
    }

    /// The `getOptOutState()` payload. Without a core, nothing is offered or held.
    public func optOutStatePayload() -> String {
        guard ensureCore(), let core = Inth.current else { return InthPayload.optOutState(.unavailable) }
        return InthPayload.optOutState(core.optOutState())
    }

    /// Exercise every opt-out right, answering the `OptOutResult` payload.
    public func optOut(_ request: String) async -> String {
        guard ensureCore(), let core = Inth.current else {
            return InthPayload.optOutRefused(InthPayload.reasonNotBootstrapped)
        }
        return InthPayload.optOutResult(await core.optOut(uiSource: InthPayload.parseOptOutRequest(request)))
    }

    /// Lift every exercised opt-out right, answering the `OptInResult` payload.
    public func optIn(_ request: String) async -> String {
        guard ensureCore(), let core = Inth.current else {
            return InthPayload.optInResult(ok: false, reason: InthPayload.reasonNotBootstrapped)
        }
        let result = await core.optIn(uiSource: InthPayload.parseOptOutRequest(request))
        return InthPayload.optInResult(ok: result.ok, reason: result.reason?.rawValue)
    }

    /// Whether a purpose, service or operation's gate is open, as `{ allowed }`. Closed
    /// without a core and for a target that is not one.
    public func hasPayload(_ target: String) -> String {
        guard let parsed = InthPayload.parseHasTarget(target), ensureCore(), let core = Inth.current else {
            return InthPayload.gateAnswer(false)
        }
        return InthPayload.gateAnswer(core.has(parsed))
    }

    /// Whether the committed TC String allows an IAB vendor a purpose, as `{ allowed }`.
    public func iabAllowedPayload(vendorId: Int, purposeId: Int, basis: String) -> String {
        guard ensureCore(), let core = Inth.current else { return InthPayload.gateAnswer(false) }
        let legal: IABLegalBasis = basis == "legitimateInterest" ? .legitimateInterest : .consent
        return InthPayload.gateAnswer(core.isIABAllowed(vendorId: vendorId, purposeId: purposeId, basis: legal))
    }

    /// Whether the committed Additional Consent string allows a provider, as `{ allowed }`.
    public func adTechProviderAllowedPayload(_ providerId: Int) -> String {
        guard ensureCore(), let core = Inth.current else { return InthPayload.gateAnswer(false) }
        return InthPayload.gateAnswer(core.isAdTechProviderAllowed(providerId))
    }

    /// Set the person's age and re-resolve the policy for it.
    public func setAge(_ json: String) async -> Result<Void, InthBridgeError> {
        guard let age = InthPayload.parseAgeInput(json) else { return .failure(.unreadableAge) }
        guard ensureCore(), let core = Inth.current else { return .failure(.notBootstrapped) }
        do {
            try await core.setAge(age)
            return .success(())
        } catch {
            return .failure(.refreshFailed)
        }
    }

    /// The vendors the app declared in code, as `{ vendors }`.
    public func codeVendorsPayload() -> String {
        guard ensureCore(), let core = Inth.current else { return InthPayload.codeVendors([]) }
        return InthPayload.codeVendors(core.codeVendors())
    }

    /// Switch code-declared vendors on or off on this device, answering `{ ok }`.
    public func saveCodeVendors(_ json: String) -> String {
        guard let decisions = InthPayload.parseCodeVendorDecisions(json), ensureCore(), let core = Inth.current else {
            return InthPayload.codeVendorsSaved(false)
        }
        return InthPayload.codeVendorsSaved(core.saveCodeVendors(decisions))
    }

    /// Re-resolve policy and replay the offline queue.
    ///
    /// The contract says the JS-facing `refresh` covers the queue too, and the core's
    /// own refresh only re-runs init, so both go out here.
    public func refreshAll() -> Result<Void, InthBridgeError> {
        guard ensureCore(), let core = Inth.current else { return .failure(.notBootstrapped) }
        core.refresh()
        core.flushPending()
        return .success(())
    }

    /// Attach an external id to the subject. With `identityToken`, the core also links
    /// the subject on the backend, holding the token for that one request only.
    public func identify(
        externalId: String,
        identityToken: String? = nil,
        identityProvider: String? = nil
    ) -> Result<Void, InthBridgeError> {
        guard ensureCore(), let core = Inth.current else { return .failure(.notBootstrapped) }
        let provider = identityProvider?.isEmpty == true ? nil : identityProvider
        core.identify(
            KernelUser(externalId: externalId, identityProvider: provider),
            identityToken: identityToken
        )
        return .success(())
    }

    /// Record whether JavaScript registered an `onIdentityTokenExpired` callback.
    ///
    /// When enabled, ensures the running core routes token-expiry refreshes through the
    /// bridge even if the host installed `ConsentCore` manually. When disabled, any
    /// in-flight request completes with `nil` immediately instead of waiting for timeout.
    public func setIdentityTokenRefresh(_ settings: String) {
        guard let enabled = InthPayload.identityTokenRefreshSettings(settings) else { return }
        identityTokenRefreshBridge.setHandlerEnabled(enabled)
        if enabled, ensureCore(), let core = Inth.current {
            attachIdentityTokenRefreshHandlerIfEnabled(to: core)
        }
    }

    /// Complete a pending `identityTokenExpired` request from JavaScript.
    public func answerIdentityTokenRefresh(requestId: String, token: String?) {
        identityTokenRefreshBridge.answer(requestId: requestId, token: token)
    }

    /// Wire the bridge refresh callback onto `core` when JavaScript has a handler active.
    public func attachIdentityTokenRefreshHandlerIfEnabled(to core: ConsentCore) {
        guard identityTokenRefreshBridge.isHandlerEnabled else { return }
        let bridge = identityTokenRefreshBridge
        core.setOnIdentityTokenExpired {
            await bridge.requestToken()
        }
    }

    /// Detach the external id. The Inth subject id is kept, so consent survives
    /// sign-out.
    public func logout() -> Result<Void, InthBridgeError> {
        guard ensureCore(), let core = Inth.current else { return .failure(.notBootstrapped) }
        core.logout()
        return .success(())
    }

    /// Wipe consent and return the device to the state a first launch boots with.
    ///
    /// The choice prompt is owed again afterwards, so the banner or dialog comes back.
    /// The Inth subject id is kept, because the backend holds an audit history keyed
    /// to it, and overrides plus the configured category scope are configuration
    /// rather than consent.
    public func reset() -> Result<Void, InthBridgeError> {
        guard ensureCore(), let core = Inth.current else { return .failure(.notBootstrapped) }
        core.reset()
        return .success(())
    }

    /// Store the contract-2 session's gate state for the pre-JS gate.
    ///
    /// Needs no core: the state is the JavaScript session's, and the core never reads it.
    public func setSessionGateState(_ json: String) -> Result<Void, InthBridgeError> {
        guard let store = gateStore() else { return .failure(.sessionGateStateNotStored) }
        let data = Data(json.utf8)
        guard InthPolicyGateStore.parse(data) != nil else {
            store.clear()
            return .failure(.unreadableSessionGateState)
        }
        guard store.save(data) else {
            store.clear()
            return .failure(.sessionGateStateNotStored)
        }
        return .success(())
    }

    /// Remove the contract-2 session's gate state, so the pre-JS gate reads contract 1.
    ///
    /// Succeeds when nothing is stored, including when there is no store to hold one.
    public func clearSessionGateState() -> Result<Void, InthBridgeError> {
        guard let store = gateStore() else { return .success(()) }
        return store.clear() ? .success(()) : .failure(.sessionGateStateNotCleared)
    }

    /// Start the core if it is not running.
    ///
    /// - Returns: `true` when a core exists afterwards, so a caller can answer deny-all
    ///   rather than pretend.
    @discardableResult
    public func ensureCore() -> Bool {
        Inth.current != nil || startLatch.start(startCore)
    }

    /// Whether `startCore` already refused. A refusal is a configuration fact (a missing
    /// or refused project URL, a retired key, the opt-out) that holds for the life of the
    /// process, so it is answered once rather than re-read and re-logged on every read
    /// the JavaScript side makes. A core the app installs later is still found first.
    private let startLatch = InthStartLatch()

    /// The device language, used when the snapshot has none.
    public var deviceLanguage: String {
        Locale.preferredLanguages.first ?? InthPayload.defaultLanguage
    }
}

/// Runs a core start once until it succeeds, and remembers a refusal.
///
/// The lock also serialises two threads that read before any core exists, the JS thread's
/// synchronous reads and the module queue's commands, so only one of them starts a core.
final class InthStartLatch: @unchecked Sendable {
    private let lock = NSLock()
    private var refused = false

    /// Start with `start` unless it refused before.
    ///
    /// - Parameter start: The start, which returns whether a core is running.
    /// - Returns: Whether a core is running now.
    func start(_ start: () -> Bool) -> Bool {
        lock.lock()
        defer { lock.unlock() }
        if Inth.current != nil {
            return true
        }
        if refused {
            return false
        }
        let started = start()
        refused = !started
        return started
    }
}

/// Bridges native `onIdentityTokenExpired` callbacks to JavaScript and awaits
/// `answerIdentityTokenRefresh(requestId:token:)` with a bounded timeout.
///
/// If JavaScript has not registered a handler, the module has detached, or the timeout
/// elapses before JavaScript answers, ``requestToken()`` returns `nil` so the native
/// session drops signed-in state cleanly without ever deadlocking.
public final class InthIdentityTokenRefreshBridge: @unchecked Sendable {
    public static let shared = InthIdentityTokenRefreshBridge()
    public static let defaultTimeoutSeconds: TimeInterval = 10.0

    private struct PendingRequest {
        let continuation: CheckedContinuation<String?, Never>
        let timeoutTask: Task<Void, Never>
    }

    private let lock = NSLock()
    private let timeoutNanoseconds: UInt64
    private weak var sink: (any InthEventSink)?
    private var handlerEnabled = false
    private var pending: [String: PendingRequest] = [:]

    public init(timeoutSeconds: TimeInterval = InthIdentityTokenRefreshBridge.defaultTimeoutSeconds) {
        self.timeoutNanoseconds = UInt64(max(0, timeoutSeconds) * 1_000_000_000)
    }

    /// Whether JavaScript currently has an `onIdentityTokenExpired` handler registered.
    public var isHandlerEnabled: Bool {
        lock.withLock { handlerEnabled }
    }

    /// Attach the module's event sink so refresh requests can emit `identityTokenExpired`.
    public func attach(sink: any InthEventSink) {
        lock.withLock {
            self.sink = sink
        }
    }

    /// Detach `sink` and fail any pending refresh requests immediately with `nil`.
    public func detach(sink: any InthEventSink) {
        let entries: [PendingRequest] = lock.withLock {
            guard self.sink === sink else { return [] }
            self.sink = nil
            let drained = Array(pending.values)
            pending.removeAll()
            return drained
        }
        for entry in entries {
            entry.timeoutTask.cancel()
            entry.continuation.resume(returning: nil)
        }
    }

    /// Enable or disable forwarding native refresh requests to JavaScript.
    public func setHandlerEnabled(_ enabled: Bool) {
        let entries: [PendingRequest] = lock.withLock {
            handlerEnabled = enabled
            guard !enabled else { return [] }
            let drained = Array(pending.values)
            pending.removeAll()
            return drained
        }
        for entry in entries {
            entry.timeoutTask.cancel()
            entry.continuation.resume(returning: nil)
        }
    }

    /// Deliver JavaScript's answer for `requestId`. Empty strings normalize to `nil`.
    public func answer(requestId: String, token: String?) {
        complete(requestId: requestId, token: token)
    }

    /// Request a fresh identity token from JavaScript, returning `nil` if no handler is
    /// registered, no emitter is attached, the task is cancelled, or the timeout elapses.
    public func requestToken() async -> String? {
        let requestId = UUID().uuidString
        return await withTaskCancellationHandler {
            await withCheckedContinuation { (continuation: CheckedContinuation<String?, Never>) in
                let targetSink: (any InthEventSink)? = lock.withLock {
                    guard !Task.isCancelled, handlerEnabled, let currentSink = sink else {
                        return nil
                    }
                    let timeoutNs = self.timeoutNanoseconds
                    let timeoutTask = Task { [weak self] in
                        try? await Task.sleep(nanoseconds: timeoutNs)
                        self?.complete(requestId: requestId, token: nil)
                    }
                    pending[requestId] = PendingRequest(continuation: continuation, timeoutTask: timeoutTask)
                    return currentSink
                }
                if let targetSink {
                    targetSink.emit(
                        event: InthPayload.eventIdentityTokenExpired,
                        payload: InthPayload.identityTokenExpiredEvent(requestId: requestId)
                    )
                } else {
                    continuation.resume(returning: nil)
                }
            }
        } onCancel: {
            complete(requestId: requestId, token: nil)
        }
    }

    /// Clear state between tests, failing any pending requests immediately with `nil`.
    public func resetForTests() {
        let entries: [PendingRequest] = lock.withLock {
            sink = nil
            handlerEnabled = false
            let drained = Array(pending.values)
            pending.removeAll()
            return drained
        }
        for entry in entries {
            entry.timeoutTask.cancel()
            entry.continuation.resume(returning: nil)
        }
    }

    private func complete(requestId: String, token: String?) {
        let entry: PendingRequest? = lock.withLock {
            pending.removeValue(forKey: requestId)
        }
        guard let entry else { return }
        entry.timeoutTask.cancel()
        let normalized = token?.isEmpty == true ? nil : token
        entry.continuation.resume(returning: normalized)
    }
}
