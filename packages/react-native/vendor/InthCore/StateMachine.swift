import Foundation

/// Runs a pure state machine and the work each state owns, with the contract
/// of the TypeScript runner (`packages/sdk/core/src/libs/run-fsm.ts`).
///
/// The machine is `transition(state, event)`: a pure function over an enum.
/// This runner adds the effects. Each time the machine enters a state,
/// `onEnter` gets a fresh `StateScope`. Timers and cleanups started through
/// the scope stop when the machine leaves that state, and `isActive` turns
/// false, so a late result can tell it no longer belongs.
///
/// A state ends when `transition` returns a value that is not `==` the
/// current one, a change to an associated value included. An equal value
/// changes nothing and does not enter the state again.
///
/// `send` is serialised. A send from `onEnter`, a cleanup or a timer on the
/// sending thread queues and runs after the current event, in the order
/// sent. A send from another thread waits until the current events finish.
/// Handlers run on the sending thread under the machine's lock: take an
/// outer lock, such as the session's, before you send, never inside a
/// handler.
@_spi(InthInternal) public final class StateMachine<State: Equatable, Event>: @unchecked Sendable {
    private let lock = NSRecursiveLock()
    private let transition: (State, Event) -> State
    private let scheduler: any StateMachineScheduler
    private let onEnter: (State, StateScope) -> Void
    private var queue: [Event] = []
    private var draining = false
    private var started = false
    private var current: State
    private var scope: StateScope

    public init(
        initial: State,
        transition: @escaping (State, Event) -> State,
        scheduler: any StateMachineScheduler = TaskScheduler(),
        onEnter: @escaping (State, StateScope) -> Void = { _, _ in }
    ) {
        current = initial
        self.transition = transition
        self.scheduler = scheduler
        self.onEnter = onEnter
        scope = StateScope(scheduler: scheduler)
    }

    /// The current state.
    public var state: State {
        lock.lock()
        defer { lock.unlock() }
        return current
    }

    /// Enters the initial state, running its `onEnter`, once. `send` starts
    /// the machine first if needed.
    public func start() {
        lock.lock()
        defer { lock.unlock() }
        guard !started else { return }
        started = true
        drain(enterFirst: true)
    }

    /// Applies `event`, then every event sent while it ran.
    public func send(_ event: Event) {
        lock.lock()
        defer { lock.unlock() }
        queue.append(event)
        guard !draining else { return }
        let enterFirst = !started
        started = true
        drain(enterFirst: enterFirst)
    }

    private func drain(enterFirst: Bool) {
        draining = true
        defer { draining = false }
        if enterFirst {
            onEnter(current, scope)
        }
        while !queue.isEmpty {
            let event = queue.removeFirst()
            let next = transition(current, event)
            if next != current {
                scope.close()
                current = next
                scope = StateScope(scheduler: scheduler)
                onEnter(next, scope)
            }
        }
    }
}

/// The work of one state: it ends when the machine leaves that state.
@_spi(InthInternal) public final class StateScope: @unchecked Sendable {
    private final class Cleanup: @unchecked Sendable {
        let run: () -> Void
        init(_ run: @escaping () -> Void) { self.run = run }
    }

    private final class PendingCancel: @unchecked Sendable {
        private let lock = Lock()
        private var cancelValue: @Sendable () -> Void = {}
        var cancel: @Sendable () -> Void {
            get { lock.withLock { cancelValue } }
            set { lock.withLock { cancelValue = newValue } }
        }
    }

    private let lock = Lock()
    private let scheduler: any StateMachineScheduler
    private var open = true
    private var cleanups: [Cleanup] = []

    init(scheduler: any StateMachineScheduler) {
        self.scheduler = scheduler
    }

    /// False once the machine has left the state this scope belongs to.
    public var isActive: Bool {
        lock.withLock { open }
    }

    /// Runs `cleanup` when the state ends, such as cancelling a request the
    /// state started. Runs it at once if the state has already ended.
    public func onExit(_ cleanup: @escaping () -> Void) {
        let added: Bool = lock.withLock {
            guard open else { return false }
            cleanups.append(Cleanup(cleanup))
            return true
        }
        if !added {
            cleanup()
        }
    }

    /// Calls `run` after `delayMs` milliseconds, unless the state ends first.
    /// Returns a cancel. `run` runs outside the machine's lock, so the state
    /// can end while it runs: check `isActive` after any wait.
    @discardableResult
    public func schedule(
        after delayMs: Int64,
        _ run: @escaping @Sendable () -> Void
    ) -> @Sendable () -> Void {
        let timer = PendingCancel()
        let entry = Cleanup { timer.cancel() }
        let added: Bool = lock.withLock {
            guard open else { return false }
            cleanups.append(entry)
            return true
        }
        guard added else { return {} }
        // It fires once, and only while its state has not ended; a cancel that
        // loses the race to the timer finds the entry taken and does nothing.
        timer.cancel = scheduler.schedule(after: delayMs) { [self] in
            if take(entry) {
                run()
            }
        }
        return { [self] in
            if take(entry) {
                timer.cancel()
            }
        }
    }

    func close() {
        let pending: [Cleanup] = lock.withLock {
            open = false
            defer { cleanups.removeAll() }
            return cleanups
        }
        for cleanup in pending {
            cleanup.run()
        }
    }

    /// Removes `entry` if it has not run; true when this call removed it.
    private func take(_ entry: Cleanup) -> Bool {
        lock.withLock {
            guard let index = cleanups.firstIndex(where: { $0 === entry }) else { return false }
            cleanups.remove(at: index)
            return true
        }
    }
}

/// Where scoped timers run. Inject a fake in tests to control time.
@_spi(InthInternal) public protocol StateMachineScheduler: Sendable {
    /// Calls `run` once after `delayMs` milliseconds. Returns a cancel; a
    /// cancel after it ran does nothing.
    func schedule(
        after delayMs: Int64,
        _ run: @escaping @Sendable () -> Void
    ) -> @Sendable () -> Void
}

/// The default scheduler: one `Task` per timer, cancelled through the Task.
@_spi(InthInternal) public struct TaskScheduler: StateMachineScheduler {
    public init() {}

    public func schedule(
        after delayMs: Int64,
        _ run: @escaping @Sendable () -> Void
    ) -> @Sendable () -> Void {
        let task = Task {
            try? await Task.sleep(nanoseconds: UInt64(max(0, delayMs)) * 1_000_000)
            if !Task.isCancelled {
                run()
            }
        }
        return { task.cancel() }
    }
}
