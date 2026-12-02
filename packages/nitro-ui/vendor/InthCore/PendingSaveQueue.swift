import Foundation

/// One save that has not reached the backend yet.
///
/// `body` is the serialized `POST /v1/consent/records` body, not a re-encodable
/// model. That is the point: a queued action is replayed as the exact bytes the
/// subject produced, idempotency key included, so a policy that changes while the
/// entry waits has nothing to rewrite and the backend records the action once.
struct PendingSaveEntry: Sendable, Codable, Equatable {
    /// Stable identity so a successful delivery removes its own entry and nothing
    /// else, even if the queue changed while the request was in flight.
    let id: String
    let subjectId: String
    /// `givenAt` of the action, from the body. Used only for ordering.
    let actionAt: Int64
    let queuedAt: Int64
    var attempts: Int
    let body: Data
    var retainWithdrawal: Bool? = nil

    var isProtectedWithdrawal: Bool {
        ConsentDelivery.isWithdrawal(body)
    }
}

/// A frozen denial remains owed after the local policy or identity changes.
/// No consent or legitimate-interest grant may use this delivery exception.
enum ConsentDelivery {
    /// Compare frozen delivery ownership, never the currently signed-in account.
    ///
    /// `subjectIds` are the ids of one subject: its current id and the ones a canonical
    /// id replaced. Two bodies frozen under any of them have the same subject.
    static func sameOwner(_ left: Data, _ right: Data, subjectIds: Set<String> = []) -> Bool {
        guard let a = InthJSON.parse(left), let b = InthJSON.parse(right),
            let leftSubject = a["subjectId"]?.stringValue, a["property"]?.stringValue != nil
        else { return false }
        let rightSubject = b["subjectId"]?.stringValue
        let sameSubject = leftSubject == rightSubject
            || subjectIds.contains(leftSubject) && rightSubject.map(subjectIds.contains) == true
        return sameSubject && ["externalId", "property"].allSatisfy {
            a[$0]?.stringValue == b[$0]?.stringValue
        }
    }

    /// Whether `newer`'s answer names every category `older`'s does, so replacing `older`
    /// with it loses no receipt the backend has not seen. A later answer can name fewer,
    /// as when a new policy fingerprint leaves the earlier receipts out of the choice.
    static func covers(_ newer: Data, _ older: Data) -> Bool {
        guard let mine = InthJSON.parse(newer)?["answer"]?["categories"]?.objectValue,
            let theirs = InthJSON.parse(older)?["answer"]?["categories"]?.objectValue
        else { return false }
        return Set(theirs.keys).isSubset(of: Set(mine.keys))
    }

    /// A body whose complete answer grants no optional category, and which either is a
    /// reject-all or confirmed at least one denial. `necessary` is implied by `answer`.
    static func isWithdrawal(_ body: Data) -> Bool {
        guard let wire = InthJSON.parse(body),
            let answer = wire["answer"]?["categories"]?.objectValue,
            ["functionality", "measurement", "experience", "marketing"].allSatisfy({ answer[$0]?["value"]?.boolValue != true })
        else { return false }
        if let ac = wire["addtlConsent"]?.stringValue, !ac.hasPrefix("2~~dv.") { return false }
        guard let encoded = wire["tcString"]?.stringValue else {
            let confirmed = wire["confirmed"]?.arrayValue?.compactMap(\.stringValue) ?? []
            return wire["consentAction"]?.stringValue == "necessary"
                || !confirmed.isEmpty && confirmed.allSatisfy { answer[$0]?["value"]?.boolValue == false }
        }
        guard case let .decoded(tc) = TcStringWireReader.read(encoded) else { return false }
        var vectors = [tc.purposeConsents, tc.purposeLegitimateInterests, tc.vendorConsents,
            tc.vendorLegitimateInterests, tc.specialFeatureOptIns]
        if let p = tc.publisherSection {
            vectors += [p.publisherConsents, p.publisherLegitimateInterests,
                p.publisherCustomConsents, p.publisherCustomLegitimateInterests]
        }
        return vectors.allSatisfy { $0.ids.isEmpty }
    }
}

/// What one replay pass did.
public struct ReplayReport: Sendable, Equatable {
    public let attempted: Int
    public let delivered: Int
    public let remaining: Int
    public let lastError: CoreErrorInfo?
    /// Whether the backend could not be reached for some part of this pass.
    ///
    /// The answer that decides whether reading the queue again is worth anything. A
    /// refusal says these bytes were read and turned away, so another read can find a
    /// different entry waiting and worth trying; an endpoint that never answered says the
    /// same thing about whatever else is queued, so a second read spends an attempt on
    /// every entry behind it to deliver nothing. See
    /// ``ConsentCore/requestDeliveryPass(ownSend:)``.
    public let transportUnreachable: Bool

    public init(
        attempted: Int,
        delivered: Int,
        remaining: Int,
        lastError: CoreErrorInfo? = nil,
        transportUnreachable: Bool = false
    ) {
        self.attempted = attempted
        self.delivered = delivered
        self.remaining = remaining
        self.lastError = lastError
        self.transportUnreachable = transportUnreachable
    }

    public static let empty = ReplayReport(attempted: 0, delivered: 0, remaining: 0)
}

/// What the queue decided to do with an entry after a delivery attempt failed.
///
/// The distinction that matters is between "still owed" and "no longer owed", so
/// every case other than ``retrying`` is one the caller has to announce. A queue
/// that releases a decision quietly is the state where a subject's consent exists
/// in the app's memory of itself and in nobody else's records.
enum FailedAttempt: Sendable, Equatable {
    /// Still queued, with one attempt spent.
    case retrying
    /// Released at the attempt ceiling.
    case droppedAfterAttempts(attempts: Int)
    /// Released because it waited longer than the queue's retention window.
    case droppedAsTooOld(queuedAt: Int64)
    /// Was not in the queue: another path delivered it, or a reset cleared it.
    case alreadyGone

    /// Whether this leaves the queue holding one fewer obligation.
    var dropsEntry: Bool {
        switch self {
        case .retrying, .alreadyGone: return false
        case .droppedAfterAttempts, .droppedAsTooOld: return true
        }
    }
}

/// Persists consent saves before they are sent, and replays them unchanged.
///
/// Order is the entire contract. Write, then send, then delete on success. A
/// process that dies at any point in that sequence either has the entry on disk
/// or has confirmation it arrived, so there is no window where a subject's
/// decision exists only in memory.
///
/// The lock covers the queue's own bookkeeping only. Network delivery happens
/// between locked operations, never inside one, so a hung request cannot block a
/// new consent action.
final class PendingSaveQueue: @unchecked Sendable {
    /// Newest payloads kept. Beyond this the oldest are dropped, which matches the
    /// web queue and keeps a permanently-failing backend from growing storage.
    static let maxEntries = 20

    /// An entry older than this is not worth delivering: the subject's decision is
    /// stale enough that a newer action, or a newer policy, will supersede it.
    static let maxAgeMs: Int64 = 7 * 24 * 60 * 60 * 1_000

    /// Past this many tries the entry is dropped. A backend that has refused a
    /// body ten times will not accept it on the eleventh.
    static let maxAttempts = 10

    private let store: any ConsentStore
    private let now: () -> Int64
    private let newID: () -> String
    private let lock = Lock()

    init(
        store: any ConsentStore,
        now: @escaping () -> Int64,
        newID: @escaping () -> String = { UUID().uuidString }
    ) {
        self.store = store
        self.now = now
        self.newID = newID
    }

    /// Persist a body and return its id. Returns `nil` when the write did not
    /// land, which the caller must treat as "do not send": sending something that
    /// is not durable would break the exactly-once story the queue exists for.
    @discardableResult
    func enqueue(body: Data, subjectId: String, actionAt: Int64) -> String? {
        let id = newID()
        let queuedAt = now()
        let wrote = lock.withLock {
            var entries = readEntries()
            if ConsentDelivery.isWithdrawal(body) {
                entries.removeAll { ConsentDelivery.sameOwner($0.body, body) && ConsentDelivery.covers(body, $0.body) }
            }
            entries.sort { left, right in
                left.actionAt == right.actionAt ? left.queuedAt < right.queuedAt : left.actionAt < right.actionAt
            }
            entries.append(PendingSaveEntry(
                id: id,
                subjectId: subjectId,
                actionAt: actionAt,
                queuedAt: queuedAt,
                attempts: 0,
                body: body
            ))
            // Newest 20 only, oldest dropped first.
            while entries.count > Self.maxEntries {
                guard let discard = entries.firstIndex(where: { !$0.isProtectedWithdrawal && $0.id != id }) else { return false }
                entries.remove(at: discard)
            }
            return writeEntries(entries)
        }
        return wrote ? id : nil
    }

    /// Remove one entry after its body was accepted.
    func remove(id: String) {
        lock.withLock {
            let entries = readEntries().filter { $0.id != id }
            _ = writeEntries(entries)
        }
    }

    /// Everything waiting, oldest action first.
    func entries() -> [PendingSaveEntry] {
        lock.withLock { readEntries() }
    }

    func count() -> Int {
        entries().count
    }

    /// Whether this entry is still waiting to be delivered.
    ///
    /// A sender asks immediately before it sends, because its own copy of the entry can
    /// be older than this moment: a pass reads the queue once and delivers entry by
    /// entry, while the save that queued a body carries that one entry in hand, so
    /// either can still be holding a body the other has already landed. Re-sending it
    /// is the resend the contract in `packages/native-protocol/CONTRACT.md` describes -- identical frozen
    /// bytes, same consent id, nothing in stored state moved -- and this queue is the
    /// only record of what is owed.
    func isPending(id: String) -> Bool {
        lock.withLock { readEntries().contains { $0.id == id } }
    }

    /// Remove queued grants after authority invalidation, retaining owed withdrawals.
    /// - Returns: whether the shorter queue reached storage.
    @discardableResult
    func discardGrants() -> Bool {
        lock.withLock { writeEntries(readEntries().filter { $0.isProtectedWithdrawal }) }
    }

    /// Drop every entry when its stored subject cannot be recovered.
    /// - Returns: whether the empty queue reached storage.
    @discardableResult
    func clear() -> Bool {
        lock.withLock { writeEntries([]) }
    }

    /// Release every entry past the retention window, owed withdrawals excepted.
    ///
    /// The age limit used to be enforced only when a send failed, so an entry the
    /// core held back -- a grant whose disclosure went stale, or one that never got
    /// a send at all -- stayed queued for good. A pass runs this before it reads the
    /// queue, so nothing older than ``maxAgeMs`` is ever sent or kept.
    ///
    /// - Returns: the released entries, so the caller can say each one stopped
    ///   being owed.
    func dropExpired() -> [PendingSaveEntry] {
        let cutoff = now() - Self.maxAgeMs
        return lock.withLock {
            let entries = readEntries()
            let expired = entries.filter { !$0.isProtectedWithdrawal && $0.queuedAt < cutoff }
            guard !expired.isEmpty else { return [] }
            let ids = Set(expired.map(\.id))
            guard writeEntries(entries.filter { !ids.contains($0.id) }) else { return [] }
            return expired
        }
    }

    /// Account for a send that never reached the backend: offline, a dropped
    /// socket, a timeout. It spends no attempt, because it says nothing about the
    /// body; only the retention window can release the entry.
    @discardableResult
    func recordUnreachable(id: String) -> FailedAttempt {
        let cutoff = now() - Self.maxAgeMs
        return lock.withLock {
            var entries = readEntries()
            guard let index = entries.firstIndex(where: { $0.id == id }) else { return .alreadyGone }
            let entry = entries[index]
            guard !entry.isProtectedWithdrawal, entry.queuedAt < cutoff else { return .retrying }
            entries.remove(at: index)
            _ = writeEntries(entries)
            return .droppedAsTooOld(queuedAt: entry.queuedAt)
        }
    }

    /// Account for a failed send by what it says: a backend answer spends an
    /// attempt, an unreachable endpoint does not.
    @discardableResult
    func recordFailure(id: String, error: InthError) -> FailedAttempt {
        error.reachedBackend ? recordFailedAttempt(id: id) : recordUnreachable(id: id)
    }

    /// Account for a delivery attempt that did not land.
    ///
    /// Every send the backend answered and refused spends an attempt, whether it came
    /// from the save that queued the body or from a later replay. A send that never
    /// reached the backend goes through ``recordUnreachable(id:)`` instead. Without that, the attempt ceiling is only ever
    /// reached by replays, so a body a transport refuses on the first try stays queued
    /// across launches forever, which is the state where a consent decision looks
    /// delivered to everyone and is remembered by nothing.
    ///
    /// Age and attempt limits are enforced here, at the moment a delivery fails,
    /// rather than on read, so a live read never silently drops something the caller is
    /// about to send.
    ///
    /// - Returns: what the queue did with the entry, including which ceiling released
    ///   it. The reason is part of the answer rather than a detail: an entry that ran
    ///   out of attempts and an entry that went stale are two different things to
    ///   debug, and the caller only gets one line to say it in.
    @discardableResult
    func recordFailedAttempt(id: String) -> FailedAttempt {
        let cutoff = now() - Self.maxAgeMs
        return lock.withLock {
            var entries = readEntries()
            guard let index = entries.firstIndex(where: { $0.id == id }) else { return .alreadyGone }
            entries[index].attempts = min(entries[index].attempts, Self.maxAttempts) + 1
            let entry = entries[index]

            if entry.isProtectedWithdrawal {
                _ = writeEntries(entries)
                return .retrying
            }
            if entry.attempts >= Self.maxAttempts {
                entries.remove(at: index)
                _ = writeEntries(entries)
                return .droppedAfterAttempts(attempts: entry.attempts)
            }
            if entry.queuedAt < cutoff {
                entries.remove(at: index)
                _ = writeEntries(entries)
                return .droppedAsTooOld(queuedAt: entry.queuedAt)
            }

            _ = writeEntries(entries)
            return .retrying
        }
    }

    /// Send everything waiting, in save order.
    ///
    /// Entries are read once, then delivered one at a time so order is preserved
    /// and a flaky endpoint is not burst-attacked. Each result is applied to a
    /// freshly-read queue, so an action taken during a replay is never clobbered.
    ///
    /// An entry the queue no longer holds is skipped rather than sent. The caller is
    /// expected to hold the core's delivery pass, which is what makes "gone" mean
    /// "already landed" instead of "someone cleared it" -- see
    /// ``ConsentCore/requestDeliveryPass(ownSend:)``.
    ///
    /// - Parameters:
    ///   - onResult: called per entry, so the core can emit an event for each replay
    ///     rather than one for the pass.
    ///   - onDrop: called when an entry leaves this queue with its body still
    ///     unaccepted, with the error that spent its last allowance. A pass that
    ///     reports only what it delivered leaves the caller to assume the rest is
    ///     still waiting, which is exactly the wrong assumption to make about a
    ///     decision that has just stopped being owed.
    func replay(
        using transport: any InthTransport,
        onResult: ((PendingSaveEntry, Result<String?, InthError>) -> Void)? = nil,
        onDrop: ((PendingSaveEntry, InthError, FailedAttempt) -> Void)? = nil
    ) async -> ReplayReport {
        await replay(using: transport, shouldDeliver: { _ in true }, onResult: onResult, onDrop: onDrop)
    }

    func replay(
        using transport: any InthTransport,
        shouldDeliver: (PendingSaveEntry) -> Bool,
        onResult: ((PendingSaveEntry, Result<String?, InthError>) -> Void)? = nil,
        onDrop: ((PendingSaveEntry, InthError, FailedAttempt) -> Void)? = nil
    ) async -> ReplayReport {
        let expired = dropExpired()
        for entry in expired {
            onDrop?(entry, .transport("not sent within the retention window"), .droppedAsTooOld(queuedAt: entry.queuedAt))
        }
        let pending = entries()
        guard !pending.isEmpty else { return .empty }

        var attempted = 0
        var delivered = 0
        var lastError: CoreErrorInfo?
        var unreachable = false

        for entry in pending {
            // Asked last, immediately before the send, because the read that brought
            // this entry here is older than this moment. A body another sender already
            // landed is not this pass's to send: the frozen bytes carry the same
            // consent id, so the backend would dedupe it and the only evidence that it
            // ever happened is one more POST than the subject's decision called for.
            guard isPending(id: entry.id), shouldDeliver(entry) else { continue }
            attempted += 1

            let result = await transport.sendSave(entry.body)
            switch result {
            case .success:
                delivered += 1
                remove(id: entry.id)
            case let .failure(error):
                lastError = error.info
                // Anything the producer did not decide by reading the body says the
                // endpoint is the problem rather than these bytes.
                if !error.isPermanentlyRejected {
                    unreachable = true
                }
                let outcome = recordFailure(id: entry.id, error: error)
                if outcome.dropsEntry {
                    onDrop?(entry, error, outcome)
                }
            }
            onResult?(entry, result)
            // A send that never reached the backend says the next one will not
            // either. The rest wait for the next wake, with no attempt spent.
            if case let .failure(error) = result, !error.reachedBackend { break }
        }

        return ReplayReport(
            attempted: attempted,
            delivered: delivered,
            remaining: count(),
            lastError: lastError,
            transportUnreachable: unreachable
        )
    }

    /// Write the decision and its pending obligations as one protected item.
    /// IAB decisions supersede queued grants; category decisions retain their history.
    func commit(
        _ envelope: StoredEnvelope, body: Data, subjectId: String, actionAt: Int64,
        supersedeGrants: Bool = true, subjectIds: Set<String> = []
    ) -> String? {
        lock.withLock {
            let entry = PendingSaveEntry(
                id: newID(), subjectId: subjectId, actionAt: actionAt,
                queuedAt: now(), attempts: 0, body: body, retainWithdrawal: true)
            var next = envelope
            var entries = readEntries().filter {
                (!supersedeGrants || $0.isProtectedWithdrawal)
                    && !(entry.isProtectedWithdrawal
                        && ConsentDelivery.sameOwner($0.body, body, subjectIds: subjectIds)
                        && ConsentDelivery.covers(body, $0.body))
            }
            entries.sort { left, right in
                left.actionAt == right.actionAt ? left.queuedAt < right.queuedAt : left.actionAt < right.actionAt
            }
            entries.append(entry)
            while entries.count > Self.maxEntries {
                guard let discard = entries.firstIndex(where: { !$0.isProtectedWithdrawal && $0.id != entry.id }) else { return nil }
                entries.remove(at: discard)
            }
            next.pendingSaves = entries
            guard store.encode(next, for: StorageKey.snapshot) else { return nil }
            return entry.id
        }
    }

    /// Commit a tombstone while retaining frozen withdrawals under their original owner.
    func replace(_ envelope: StoredEnvelope) -> Bool {
        lock.withLock {
            var next = envelope
            next.pendingSaves = readEntries().filter { $0.isProtectedWithdrawal }
            return store.encode(next, for: StorageKey.snapshot)
        }
    }

    /// Ordinary publications retain delivery bookkeeping from the atomic record.
    /// `droppingQueue` empties the queue in the same write, for a dry-run save.
    func persist(_ envelope: StoredEnvelope, droppingQueue: Bool = false) -> Bool {
        lock.withLock {
            let stored = store.data(for: StorageKey.snapshot).flatMap(StoredEnvelope.decode)
            guard stored == nil || stored!.snapshot.revision <= envelope.snapshot.revision else {
                return false
            }
            var next = envelope
            next.pendingSaves = droppingQueue ? [] : stored?.pendingSaves
            return store.encode(next, for: StorageKey.snapshot)
        }
    }

    // MARK: - Storage

    /// Read without validating every field. Callers get entries the queue itself
    /// wrote; a queue file that does not decode is treated as empty and replaced,
    /// which denies a replay rather than guessing at a body.
    private func readEntries() -> [PendingSaveEntry] {
        if let raw = store.data(for: StorageKey.snapshot) {
            guard let envelope = StoredEnvelope.decode(raw) else { return [] }
            if let pending = envelope.pendingSaves { return pending }
        }
        guard let data = store.data(for: StorageKey.pendingSaves) else { return [] }
        guard let entries = try? InthJSON.decode([PendingSaveEntry].self, from: data) else {
            return []
        }
        return entries.sorted { left, right in
            left.actionAt == right.actionAt ? left.queuedAt < right.queuedAt : left.actionAt < right.actionAt
        }
    }

    private func writeEntries(_ entries: [PendingSaveEntry]) -> Bool {
        if let raw = store.data(for: StorageKey.snapshot), var envelope = StoredEnvelope.decode(raw),
            envelope.pendingSaves != nil
        {
            envelope.pendingSaves = entries
            return store.encode(envelope, for: StorageKey.snapshot)
        }
        guard !entries.isEmpty else {
            return store.set(nil, for: StorageKey.pendingSaves) || store.data(for: StorageKey.pendingSaves) == nil
        }
        return store.encode(entries, for: StorageKey.pendingSaves)
    }
}
