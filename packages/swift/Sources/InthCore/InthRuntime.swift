import Foundation

/// The process-wide consent kernel, so a host app and its bindings share one core.
///
/// ``ConsentCore`` is a plain class, which means a React Native bridge and an
/// `AppDelegate` that both call `ConsentCore()` end up with two kernels over one
/// Keychain: two subject ids, two pending queues, two snapshots, and a write race
/// between them. This install point is what makes "attach to the running core"
/// possible instead of "start another one".
///
/// It mirrors the Kotlin `Inth` object, so a binding layer on either platform
/// reads the same way: install once, then reach the core through `current`.
///
/// Nothing here owns consent state. It holds a reference to the one ``ConsentCore``
/// and forwards reads, which keeps it out of the contract's "one kernel" rule
/// rather than making it a second one.
public final class Inth: @unchecked Sendable {
    private static let lock = Lock()
    /// Serializes ``bootstrap(_:)`` callers, so a core is started before it is
    /// published and two launch hooks cannot both build one.
    private static let bootstrapLock = NSLock()
    private static var installed: ConsentCore?
    private static var uninstallListeners: [@Sendable (ConsentCore) -> Void] = []

    private init() {}

    /// Adopt a core the host app already owns.
    ///
    /// Call this before any binding layer starts when the app constructs and
    /// bootstraps its own kernel: the bindings then attach to it rather than
    /// installing a second one. Installing a second core while one is running
    /// returns `false` and leaves the running core alone, because silently
    /// swapping cores would orphan the subject id mid-session.
    ///
    /// - Parameter core: The core to publish as the process-wide instance.
    /// - Returns: `true` when `core` is the running instance after the call.
    @discardableResult
    public static func install(_ core: ConsentCore) -> Bool {
        lock.withLock {
            if let installed {
                return installed === core
            }
            installed = core
            return true
        }
    }

    /// Publish a core and start it with `config`.
    ///
    /// Convenience for the common case where nothing else owns the kernel. It is
    /// idempotent in the same way ``ConsentCore/bootstrap(_:)`` is: a second call
    /// returns the running core and ignores the new config, so two launch hooks
    /// cannot disagree about which store is authoritative.
    ///
    /// - Parameter config: Configuration to start with, used only on the call that
    ///   actually starts the core.
    /// - Returns: The running core. A `dryRun` configuration in a release build is
    ///   refused: with no core running, the result is an unstarted core that was not
    ///   published.
    ///
    /// Internal API. Apps install through `InthApple.install(InthAppleConfiguration(projectURL:))`.
    @discardableResult
    @_spi(InthInternal) public static func bootstrap(_ config: CoreConfig) -> ConsentCore {
        bootstrapLock.lock()
        defer { bootstrapLock.unlock() }
        if let running = current {
            running.bootstrap(config)
            return running
        }
        let created = ConsentCore()
        if config.dryRun, !InthBuild.isDebug {
            created.bootstrap(config)
            return created
        }
        // Started before it is published: a reader that finds it through `current`
        // never sees a core that is installed but not yet bootstrapped.
        created.bootstrap(config)
        let published = lock.withLock { () -> ConsentCore in
            if let installed { return installed }
            installed = created
            return created
        }
        if published !== created {
            // ``install(_:)`` adopted a host core meanwhile. That one runs.
            created.dispose()
        }
        return published
    }

    /// The running core, or `nil` before anything installed one.
    ///
    /// A binding layer that finds `nil` answers deny-all rather than starting a
    /// core with defaults it invented, which would put a store and a transport the
    /// app never chose behind a consent decision.
    public static var current: ConsentCore? {
        lock.withLock { installed }
    }

    /// The current snapshot, or a cold-start deny-all snapshot when no core runs.
    ///
    /// Failing closed here is deliberate: a caller that forgot to install a core
    /// gets the same answer as an un-hydrated cold start, which is the answer the
    /// contract requires when state is unavailable, rather than a crash or a guess.
    public static func snapshot() -> ConsentSnapshot {
        current?.snapshot() ?? .coldStart
    }

    /// Whether `category` may run, or `false` when no core runs.
    public static func isAllowed(_ category: ConsentCategory) -> Bool {
        guard let current else { return false }
        return current.isAllowed(category)
    }

    /// Why `category` may run, answered from the running core, or from a cold-start
    /// snapshot when none is installed.
    ///
    /// With no core this is the same deny-all shape ``snapshot()`` serves: `necessary`
    /// `granted`, every optional category `pending`. That is `pending` rather than
    /// `denied` on purpose. An app that forgot to install a core is not a subject who
    /// refused, and a host that keeps listening is the outcome the contract wants; the
    /// category stays switched off either way.
    ///
    /// - Parameter category: The category to answer for, `necessary` included.
    /// - Returns: The running core's decision, or the cold-start decision.
    public static func decision(for category: ConsentCategory) -> ConsentDecision {
        guard let current else {
            return ConsentDecision(snapshot: .coldStart, category: category)
        }
        return current.decision(for: category)
    }

    /// Whether the running core has a final answer, or `false` with no core.
    public static func isReady() -> Bool {
        current?.isReady() ?? false
    }

    /// Whether the running core has consent on disk, or `false` with no core.
    public static var hasStoredSnapshot: Bool {
        current?.hasStoredSnapshot ?? false
    }

    /// The running core's underlying policies session, or `nil` when none is running.
    @_spi(InthInternal) public static var session: ConsentSession? {
        current?.session
    }

    /// The running core's current policy envelope, or `nil` while pending or with no core.
    public static var envelope: Policy.Envelope? {
        current?.envelope
    }

    /// The first layer currently owed by the running core's policy, or `.none`.
    public static var firstLayer: Policy.FirstLayer {
        current?.firstLayer ?? .none
    }

    /// Pending step-1 two-step opt-out lifts waiting for confirmation.
    public static var pendingOptBackIns: [SessionPendingOptBackIn] {
        current?.pendingOptBackIns ?? []
    }

    /// The assigned experiment arm on the running core, or `nil` when none is running.
    public static var experiment: SessionExperimentAssignment? {
        current?.experiment
    }

    /// Theme overrides of the assigned experiment arm on the running core, or `nil`.
    public static var experimentTheme: SessionExperimentArmTheme? {
        current?.experimentTheme
    }

    /// Whether the policy gate for `target` is open on the running core.
    public static func has(_ target: SessionHasTarget) -> Bool {
        current?.has(target) ?? false
    }

    /// Evaluates the policy gate for `target` on the running core.
    public static func policyGate(_ target: SessionHasTarget) -> SessionGateResult {
        current?.policyGate(target)
            ?? SessionGateResult(open: false, reasons: [.policyPending], nextChangeAt: nil)
    }

    /// Whether `activity` is permitted by the running core's policy.
    public static func allows(_ activity: Policy.Activity) -> Bool {
        current?.allows(activity) ?? false
    }

    /// Sets the handler invoked once when the backend rejects the current identity
    /// token with HTTP 401 (`identity_token_invalid`) on the running core.
    public static func setOnIdentityTokenExpired(_ handler: (@Sendable () async throws -> String?)?) {
        current?.setOnIdentityTokenExpired(handler)
    }

    /// Drop the installed core and dispose it.
    ///
    /// Tests only. A production app installs once at launch and never needs this,
    /// and calling it mid-session strands any observer still holding the old core.
    /// The dropped core starts nothing more, so its retries and timers cannot write
    /// the shared storage bus beside the next one.
    @_spi(InthInternal) public static func resetForTests() {
        let (dropped, listeners) = lock.withLock { () -> (ConsentCore?, [@Sendable (ConsentCore) -> Void]) in
            defer { installed = nil }
            return (installed, uninstallListeners)
        }
        guard let dropped else { return }
        dropped.dispose()
        for listener in listeners { listener(dropped) }
    }

    /// Run `listener` with each core the runtime drops, so a layer that keeps something per core,
    /// such as the stock consent UI, lets it go with the core. Mirrors the Kotlin `Inth.onUninstall`.
    public static func onUninstall(_ listener: @escaping @Sendable (ConsentCore) -> Void) {
        lock.withLock { uninstallListeners.append(listener) }
    }
}
