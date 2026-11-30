import Foundation

// The legacy core's lifecycles as pure transitions. Each one used to be a set of
// loose flags, counters and detached tasks that could disagree; here each is one
// enum, and ``StateMachine`` runs the effects a state owns. Nothing in this file
// reads a clock or the network, so every rule below can be checked on its own.

// MARK: - Core lifecycle

/// Which kernel a running core drives.
enum CoreMode: Equatable, Sendable {
    /// `/init`, the pending save queue and the snapshot this file's core owns.
    case legacy
    /// The schema-3 policies session.
    case session
}

/// Where a ``ConsentCore`` is in its life.
///
/// `disposed` is terminal: a disposed core answers reads from the last state it
/// published, starts nothing and applies no late answer.
enum CoreLifecycle: Equatable, Sendable {
    case unstarted
    case running(CoreMode)
    case disposed

    enum Event: Sendable {
        /// `bootstrap` adopted a config. A second start is a no-op.
        case start(CoreMode)
        case dispose
    }

    static func transition(_ state: CoreLifecycle, _ event: Event) -> CoreLifecycle {
        switch (state, event) {
        case let (.unstarted, .start(mode)): return .running(mode)
        case (.disposed, _): return .disposed
        case (_, .dispose): return .disposed
        case (.running, .start): return state
        }
    }

    var isRunning: Bool {
        if case .running = self { return true }
        return false
    }
}

// MARK: - Init (policy fetch)

/// One `/init` at a time, with a generation per chain of attempts.
///
/// `generation` names a chain: a request that finds the machine idle or waiting
/// out a backoff starts a new chain, and an answer from any other generation is
/// stale. A request whose context matches the fetch in flight joins it. A request
/// with another context is remembered in `requested`, and the answer in flight is
/// followed by one more fetch, because it was asked for something else. Retries
/// stay inside a generation and stop after `maxAttempts`; the next lifecycle
/// trigger (foreground, network gain, refresh) starts a new chain.
enum InitPhase<Context: Equatable & Sendable>: Equatable, Sendable {
    case idle(generation: Int)
    /// One request in flight for `context`. The fetch starts on entry while
    /// `requested` is `nil`; the same fetch keeps running when a newer context
    /// is recorded.
    case fetching(generation: Int, attempt: Int, context: Context, requested: Context?)
    /// Waiting `delayMs` before attempt `attempt + 1`.
    case backoff(generation: Int, attempt: Int, delayMs: Int64)
    case disposed

    enum Event: Sendable {
        case request(Context)
        /// The fetch of `generation` answered. `applied` is false when the core
        /// refused the answer because its context had changed. `current` is the
        /// context a follow-up fetch would send.
        case answered(generation: Int, applied: Bool, current: Context)
        case failed(generation: Int, current: Context)
        case retryDue(generation: Int, current: Context)
        case dispose
    }

    var generation: Int? {
        switch self {
        case let .idle(generation), let .fetching(generation, _, _, _), let .backoff(generation, _, _):
            return generation
        case .disposed:
            return nil
        }
    }

    /// Whether the fetch of `generation` is the one this state is waiting for.
    func awaits(_ generation: Int) -> Bool {
        if case let .fetching(current, _, _, _) = self { return current == generation }
        return false
    }

    /// - Parameters:
    ///   - maxAttempts: attempts per chain, the first included.
    ///   - delay: backoff after a failed attempt `n`, in milliseconds.
    static func transition(
        maxAttempts: Int,
        delay: @escaping (Int) -> Int64
    ) -> (InitPhase, Event) -> InitPhase {
        { state, event in
            switch (state, event) {
            case (.disposed, _):
                return .disposed
            case (_, .dispose):
                return .disposed

            case let (.idle(generation), .request(context)),
                let (.backoff(generation, _, _), .request(context)):
                return .fetching(generation: generation + 1, attempt: 1, context: context, requested: nil)
            case let (.fetching(generation, attempt, context, requested), .request(next)):
                guard next != context else { return state }
                guard next != requested else { return state }
                return .fetching(generation: generation, attempt: attempt, context: context, requested: next)

            case let (.fetching(generation, _, _, requested), .answered(answered, applied, current)):
                guard answered == generation else { return state }
                if !applied || requested != nil {
                    return .fetching(generation: generation + 1, attempt: 1, context: current, requested: nil)
                }
                return .idle(generation: generation)

            case let (.fetching(generation, attempt, _, requested), .failed(failed, current)):
                guard failed == generation else { return state }
                if requested != nil {
                    return .fetching(generation: generation + 1, attempt: 1, context: current, requested: nil)
                }
                guard attempt < maxAttempts else { return .idle(generation: generation) }
                return .backoff(generation: generation, attempt: attempt, delayMs: max(0, delay(attempt)))

            case let (.backoff(generation, attempt, _), .retryDue(due, current)):
                guard due == generation else { return state }
                return .fetching(generation: generation, attempt: attempt + 1, context: current, requested: nil)

            default:
                return state
            }
        }
    }
}

// MARK: - IAB and manifest deadline

/// The one timer the legacy core keeps: the next instant a stored decision, a
/// vendor list or a bundled manifest stops counting.
enum DeadlinePhase: Equatable, Sendable {
    case idle
    /// A timer runs until `deadline`, epoch milliseconds.
    case armed(deadline: Int64)
    case disposed

    enum Event: Sendable {
        case arm(Int64)
        case disarm
        /// The timer for `deadline` ran. Only the timer that is armed counts.
        case fired(Int64)
        case dispose
    }

    static func transition(_ state: DeadlinePhase, _ event: Event) -> DeadlinePhase {
        switch (state, event) {
        case (.disposed, _): return .disposed
        case (_, .dispose): return .disposed
        case let (_, .arm(deadline)): return .armed(deadline: deadline)
        case (_, .disarm): return .idle
        case let (.armed(armed), .fired(deadline)): return armed == deadline ? .idle : state
        case (.idle, .fired): return state
        }
    }

    /// The longest single wait. A later deadline re-arms when this one runs.
    static let maxDelayMs: Int64 = 86_400_000
}

// MARK: - Delivery pass

/// Who holds the core's one pass over the pending save queue.
///
/// `idle(requestPending: true)` is a pass that stopped at an unreachable endpoint
/// with a request still recorded, so the next wake reads the queue again.
enum DeliveryPassPhase: Equatable, Sendable {
    case idle(requestPending: Bool)
    case running(requested: Bool)

    enum Event: Sendable {
        /// Take the pass, or record a request on the one running.
        case acquire
        /// The running pass claims the recorded request.
        case takeRequest
        /// The running pass read the queue. `unreachable` keeps a recorded
        /// request for the next wake instead of reading again now.
        case finish(unreachable: Bool)
    }

    static func transition(_ state: DeliveryPassPhase, _ event: Event) -> DeliveryPassPhase {
        switch (state, event) {
        case let (.idle(pending), .acquire): return .running(requested: pending)
        case (.running, .acquire): return .running(requested: true)
        case (.running, .takeRequest): return .running(requested: false)
        case let (.running(requested), .finish(unreachable)):
            if requested && !unreachable { return .running(requested: false) }
            return .idle(requestPending: requested)
        case (.idle, .takeRequest), (.idle, .finish): return state
        }
    }

    var isRunning: Bool {
        if case .running = self { return true }
        return false
    }

    var hasRequest: Bool {
        switch self {
        case let .idle(pending): return pending
        case let .running(requested): return requested
        }
    }
}

// MARK: - Session IAB assets

/// The vendor list and Google ATP list a session core fetches for its IAB adapter.
///
/// A failed fetch used to be silent, and every session change planned the same
/// fetch again at once. Here a failure waits out a backoff; the timer only opens
/// the way for the next plan, so nothing is fetched on a cadence. A plan for
/// another key (another vendor scope, URL or list) is not held back.
enum IABAssetPhase: Equatable, Sendable {
    case idle
    case loading(key: String, attempt: Int)
    /// The lists in hand came from this run's fetch or configuration (`false`), or
    /// from the store (`true`).
    case loaded(fromCache: Bool)
    /// Attempt `attempt` for `key` failed; `key` is not fetched again for `delayMs`.
    case failed(key: String, attempt: Int, delayMs: Int64)
    /// The backoff for `key` is over; its next plan is attempt `attempt + 1`.
    case retryReady(key: String, attempt: Int)
    case disposed

    enum Event: Sendable {
        /// Lists restored from the store or the configuration.
        case hydrated(fromCache: Bool)
        case plan(String)
        case fetched(key: String, fromCache: Bool)
        case fetchFailed(key: String)
        case retryDue(key: String)
        case dispose
    }

    static let baseDelayMs: Int64 = 2_000
    static let maxDelayMs: Int64 = 300_000

    static func delay(afterAttempt attempt: Int) -> Int64 {
        min(baseDelayMs << Int64(min(max(attempt - 1, 0), 16)), maxDelayMs)
    }

    static func transition(_ state: IABAssetPhase, _ event: Event) -> IABAssetPhase {
        switch (state, event) {
        case (.disposed, _): return .disposed
        case (_, .dispose): return .disposed

        case let (.idle, .hydrated(fromCache)), let (.loaded, .hydrated(fromCache)):
            return .loaded(fromCache: fromCache)

        case let (.idle, .plan(key)), let (.loaded, .plan(key)):
            return .loading(key: key, attempt: 1)
        case let (.loading(current, _), .plan(key)), let (.failed(current, _, _), .plan(key)):
            return current == key ? state : .loading(key: key, attempt: 1)
        case let (.retryReady(current, attempt), .plan(key)):
            return .loading(key: key, attempt: current == key ? attempt + 1 : 1)

        case let (.loading(current, _), .fetched(key, fromCache)):
            return current == key ? .loaded(fromCache: fromCache) : state
        case let (.loading(current, attempt), .fetchFailed(key)):
            return current == key ? .failed(key: key, attempt: attempt, delayMs: delay(afterAttempt: attempt)) : state
        case let (.failed(current, attempt, _), .retryDue(key)):
            return current == key ? .retryReady(key: key, attempt: attempt) : state

        default:
            return state
        }
    }

    /// Whether the lists in hand came from the store.
    var fromCache: Bool {
        if case let .loaded(fromCache) = self { return fromCache }
        return true
    }
}
