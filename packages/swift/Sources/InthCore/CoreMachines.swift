import Foundation

// The core's lifecycles as pure transitions. Each one is one enum, and
// ``StateMachine`` runs the effects a state owns. Nothing in this file reads a
// clock or the network, so every rule below can be checked on its own.

// MARK: - Core lifecycle

/// Where a ``ConsentCore`` is in its life.
///
/// `disposed` is terminal: a disposed core answers reads from the last state it
/// published, starts nothing and applies no late answer.
enum CoreLifecycle: Equatable, Sendable {
    case unstarted
    case running
    case disposed

    enum Event: Sendable {
        /// `bootstrap` adopted a config. A second start is a no-op.
        case start
        case dispose
    }

    static func transition(_ state: CoreLifecycle, _ event: Event) -> CoreLifecycle {
        switch (state, event) {
        case (.unstarted, .start): return .running
        case (.disposed, _): return .disposed
        case (_, .dispose): return .disposed
        case (.running, .start): return state
        }
    }

    var isRunning: Bool {
        self == .running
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
