import Foundation

/// Something worth telling the host about.
///
/// `snapshot` carries only the new revision. A binding layer pulls the snapshot
/// itself when a mounted subscriber actually needs it, which keeps a consent
/// change from serializing a 23-field object once per listener.
public enum CoreEvent: Sendable, Equatable {
    /// Bootstrap finished: hydration is done and `snapshot()` is answerable.
    case initialized
    /// State changed.
    case snapshot(revision: Int)
    /// A transport or configuration failure.
    case error(CoreErrorInfo)
    /// A save was written to disk and is waiting to be delivered.
    case saveQueued(subjectId: String)
    /// A save reached the backend and left the queue.
    case saveDelivered(subjectId: String)
    /// A queued save was retried. `ok` is the outcome of this attempt.
    case saveReplayed(subjectId: String, ok: Bool)
    /// The bundled manifest in force has passed its `expiresAt`. The prompt still shows
    /// and choices still save; a live `/init` replaces the manifest once online. Emitted
    /// once per manifest. Read ``ConsentCore/isPolicyStale`` for the current answer.
    case policyStale(BundledPolicyAuthority)
}

/// Fan-out for ``CoreEvent``.
///
/// Each subscriber gets its own `AsyncStream`, so a slow consumer does not stall the
/// core or its peers. The stream buffers without a limit: a consumer that stops
/// reading without cancelling holds every event sent since.
final class EventHub: @unchecked Sendable {
    private let lock = Lock()
    private var continuations: [UUID: AsyncStream<CoreEvent>.Continuation] = [:]

    /// A stream of events from the moment this is called.
    ///
    /// - Parameter onTerminate: called when the consumer stops the stream, so a
    ///   per-category gate can drop its own state.
    func stream(onTerminate: (() -> Void)? = nil) -> AsyncStream<CoreEvent> {
        let id = UUID()
        let stream = AsyncStream<CoreEvent> { continuation in
            self.register(id: id, continuation: continuation)
            continuation.onTermination = { _ in
                self.unregister(id: id)
                onTerminate?()
            }
        }
        return stream
    }

    func emit(_ event: CoreEvent) {
        // Copy the continuations out first: yielding runs consumer code, and a
        // consumer that unsubscribes must not be able to deadlock the core.
        let targets = lock.withLock { Array(continuations.values) }
        for continuation in targets {
            continuation.yield(event)
        }
    }

    /// Number of live consumers. Exposed so a test can prove a terminated stream
    /// actually released its slot.
    var subscriberCount: Int {
        lock.withLock { continuations.count }
    }

    private func register(id: UUID, continuation: AsyncStream<CoreEvent>.Continuation) {
        lock.withLock {
            continuations[id] = continuation
        }
    }

    private func unregister(id: UUID) {
        lock.withLock {
            continuations.removeValue(forKey: id)
            ()
        }
    }
}

/// A live registration. It owns the callback it was created for.
///
/// The core holds the callback until this handle is cancelled or released, for
/// every observer method: ``ConsentCore/onChange(_:)`` and both `gate` overloads.
/// A closure written inline keeps firing with nothing else referencing it, so keep
/// the handle for as long as you want updates. Releasing it ends the registration
/// at once, which is why discarding the return value draws a warning.
///
/// Cancelling is idempotent. A callback that captures its owner should capture it
/// weakly, or the owner keeps its own registration alive.
public final class ConsentSubscription: @unchecked Sendable {
    private let lock = Lock()
    private var handlers: [() -> Void] = []
    private var cancelled = false

    init() {}

    /// Add a teardown step. Every registered step runs on cancel, in order.
    func addHandler(_ handler: @escaping () -> Void) {
        let shouldRun = lock.withLock {
            guard !cancelled else { return true }
            handlers.append(handler)
            return false
        }
        if shouldRun { handler() }
    }

    /// Stop receiving updates. Safe to call more than once.
    public func cancel() {
        let pending: [() -> Void] = lock.withLock {
            guard !cancelled else { return [] }
            cancelled = true
            let pending = handlers
            handlers = []
            return pending
        }
        for handler in pending {
            handler()
        }
    }

    deinit {
        cancel()
    }
}

/// Snapshot callbacks, each held strongly until its ``ConsentSubscription`` ends.
///
/// Nothing here is weak. A weakly held callback can be released while the host
/// still expects updates, and then they stop with no error. The handle is what
/// bounds the lifetime instead: cancelling or releasing it removes the entry.
///
/// Each publisher delivers its own snapshot on its own thread, so a callback that
/// blocks holds back nobody else: a withdrawal published while a grant-time vendor
/// call is still running reaches its subscribers at once. Order is kept per
/// registration by ``LatestDelivery``: a snapshot older than one it already took is
/// dropped, and a callback that returns after a newer one arrived is followed by
/// the newest, so the last snapshot a subscriber handles is the newest published.
final class ObserverSet: @unchecked Sendable {
    typealias Callback = @Sendable (ConsentSnapshot) -> Void

    private struct Registration {
        let id: UUID
        let callback: Callback
        let delivery = LatestDelivery<ConsentSnapshot>()
    }

    private let lock = Lock()
    private var registrations: [Registration] = []

    /// Register a callback. Each call is its own registration with its own handle.
    func add(_ callback: @escaping Callback) -> ConsentSubscription {
        let registration = Registration(id: UUID(), callback: callback)
        let subscription = ConsentSubscription()
        lock.withLock { registrations.append(registration) }
        subscription.addHandler { [weak self] in self?.remove(id: registration.id) }
        return subscription
    }

    func remove(id: UUID) {
        lock.withLock { registrations.removeAll { $0.id == id } }
    }

    /// Deliver to every open registration, outside the lock, so a callback that
    /// cancels its own handle cannot deadlock the set.
    func notify(_ snapshot: ConsentSnapshot) {
        let targets = lock.withLock { registrations }
        for target in targets {
            target.delivery.offer(snapshot, revision: snapshot.revision, dedupe: false, target.callback)
        }
    }

    var count: Int {
        lock.withLock { registrations.count }
    }
}

/// Hands a subscriber values in revision order without making it wait.
///
/// Two publishers on two threads can call the same subscriber at once. Holding a
/// lock across the call would make each wait for the other, and a vendor call that
/// blocks would then hold a withdrawal back. Instead the newest revision seen is
/// kept here: an older value is dropped on arrival, and a call that returns while a
/// newer value arrived during it is followed by that newer value. Calls can overlap,
/// but the last one a subscriber handles always carries the newest value.
final class LatestDelivery<Value: Equatable>: @unchecked Sendable {
    private let lock = Lock()
    private var revision = Int.min
    private var latest: Value?
    /// The value of the call that started last, for `dedupe`.
    private var started: Value?
    private var sequence = 0

    /// Whether any value has started delivery.
    var hasStarted: Bool { lock.withLock { started != nil } }

    /// Offer `value` at `revision`. With `dedupe`, a value equal to the one that
    /// started last is not delivered again.
    func offer(_ value: Value, revision: Int, dedupe: Bool, _ deliver: (Value) -> Void) {
        let first = lock.withLock { () -> (Value, Int)? in
            guard revision >= self.revision else { return nil }
            self.revision = revision
            latest = value
            if dedupe, started == value { return nil }
            started = value
            sequence += 1
            return (value, sequence)
        }
        guard var (current, token) = first else { return }
        while true {
            deliver(current)
            let next = lock.withLock { () -> (Value, Int)? in
                guard sequence != token, let latest, latest != current else { return nil }
                started = latest
                sequence += 1
                return (latest, sequence)
            }
            guard let next else { return }
            (current, token) = next
        }
    }

    /// Deliver `value` only when nothing has started yet: the seed a new gate gets,
    /// which stands down when a publication already reached it.
    func offerInitial(_ value: Value, revision: Int, _ deliver: (Value) -> Void) {
        let claimed = lock.withLock { () -> Int? in
            guard started == nil else { return nil }
            self.revision = max(self.revision, revision)
            latest = value
            started = value
            sequence += 1
            return sequence
        }
        guard var token = claimed else { return }
        var current = value
        while true {
            deliver(current)
            let next = lock.withLock { () -> (Value, Int)? in
                guard sequence != token, let latest, latest != current else { return nil }
                started = latest
                sequence += 1
                return (latest, sequence)
            }
            guard let next else { return }
            (current, token) = next
        }
    }
}
