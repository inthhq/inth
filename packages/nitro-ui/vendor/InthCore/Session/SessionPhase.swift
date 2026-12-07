import Foundation

/// The session's lifecycle: a port of the TypeScript `sessionMachine`
/// (`packages/sdk/core/src/session/session-machine.ts`). Every change of
/// `ConsentSession`'s status is one of its transitions, and
/// `packages/native-protocol/session/machines.json` (machine `session`)
/// pins the table.
///
/// - `idle`: built; `start()` not called (`pending`).
/// - `starting`: start-up runs (`pending`). It owns that work: a `dispose()`
///   or a 404 ends it, and what is still in flight applies nothing.
/// - `startFailed`: start-up ended before `ready`; `start()` and any refresh
///   run it again.
/// - `ready`: start-up finished. It owns the retries of a first `/state`
///   read that failed. A later `start()` runs start-up again.
/// - `refreshing`: `/init` runs again. A refresh of a failed session keeps
///   its gates held (`held`) and, if `/init` fails, it stays failed.
/// - `failed`: a 404 after start-up; a successful `/init` ends it.
/// - `disposed`: nothing new is built, stored or published. The person's
///   acts still in the outbox are still sent.
///
/// The fields are the TypeScript machine's context, kept in every state as
/// that machine keeps them, so a snapshot of `machines.json` maps to exactly
/// one value.
struct SessionPhase: Equatable, Sendable, CustomStringConvertible {
    enum State: String, CaseIterable, Sendable {
        case idle
        case starting
        case startFailed
        case ready
        case refreshing
        case failed
        case disposed
    }

    enum Event: String, CaseIterable, Sendable {
        case start
        case started
        case startFailed
        case unconfigured
        case refresh
        case refreshed
        case refreshFailed
        case dispose
    }

    var state: State
    /// The backend answered 404 on `/init`, `/state` or `/commands`: the project has no Inth policies enabled.
    var unconfigured: Bool
    /// In `refreshing`: a refresh of a failed session, whose gates stay held until `/init` answers.
    var held: Bool
    /// In `disposed`: the status the session had.
    var last: SessionStatus

    static let initial = SessionPhase(state: .idle, unconfigured: false, held: false, last: .pending)

    var description: String {
        "\(state.rawValue) {held: \(held), last: \(last.rawValue), unconfigured: \(unconfigured)}"
    }

    /// The next phase; an event the current state does not take changes nothing.
    static func transition(_ phase: SessionPhase, _ event: Event) -> SessionPhase {
        var next = phase
        switch (phase.state, event) {
        case (.failed, .dispose):
            next.last = .failed
            next.state = .disposed
        case (.failed, .refresh):
            next.held = true
            next.state = .refreshing
        case (.failed, .refreshed):
            next.unconfigured = false
            next.state = .ready
        case (.failed, .start):
            next.unconfigured = false
            next.state = .starting

        case (.idle, .dispose):
            next.state = .disposed
        case (.idle, .start):
            next.state = .starting
        case (.idle, .unconfigured):
            next.unconfigured = true
            next.state = .startFailed

        case (.ready, .dispose):
            next.last = .ready
            next.state = .disposed
        case (.ready, .refresh):
            next.held = false
            next.state = .refreshing
        case (.ready, .start):
            next.state = .starting
        case (.ready, .unconfigured):
            next.unconfigured = true
            next.state = .failed

        case (.refreshing, .dispose):
            next.last = .refreshing
            next.state = .disposed
        case (.refreshing, .refreshFailed):
            next.state = phase.held ? .failed : .ready
            next.held = false
        case (.refreshing, .refreshed):
            next.held = false
            next.unconfigured = false
            next.state = .ready
        case (.refreshing, .unconfigured):
            next.held = false
            next.unconfigured = true
            next.state = .failed

        case (.startFailed, .dispose):
            next.last = .failed
            next.state = .disposed
        case (.startFailed, .start):
            next.unconfigured = false
            next.state = .starting
        case (.startFailed, .unconfigured):
            next.unconfigured = true

        case (.starting, .dispose):
            next.state = .disposed
        case (.starting, .startFailed):
            next.state = .startFailed
        case (.starting, .started):
            next.state = .ready
        case (.starting, .unconfigured):
            next.unconfigured = true
            next.state = .startFailed

        default:
            break
        }
        return next
    }

    /// The status the TypeScript session reports in this phase (`STATUS_OF`).
    /// `ConsentSession.status` differs in one case: see `statusLocked()`.
    var tableStatus: SessionStatus {
        switch state {
        case .idle, .starting: return .pending
        case .ready: return .ready
        case .refreshing: return .refreshing
        case .failed, .startFailed: return .failed
        case .disposed: return last
        }
    }
}
