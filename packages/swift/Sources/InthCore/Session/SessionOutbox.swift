import Foundation

// MARK: - Durable Outbox v2 (Port of packages/sdk/core/src/session/outbox.ts)

/// An act's place in delivery. It moves only along
/// `queued → sent → acknowledged | rejected | undelivered`, back to `queued`
/// from `sent` for a retry, and from `queued` straight to `rejected` for an
/// act that cannot be sent at all.
@_spi(InthInternal) public enum QueuedActStatus: String, Codable, Equatable, Sendable {
    case queued
    case sent
    case acknowledged
    case rejected
    case undelivered

    /// Whether an act in this status may move to `next`.
    public func canMove(to next: QueuedActStatus) -> Bool {
        switch (self, next) {
        case (.queued, .sent), (.queued, .rejected):
            return true
        case (.sent, .acknowledged), (.sent, .rejected), (.sent, .queued), (.sent, .undelivered):
            return true
        default:
            return false
        }
    }
}

@_spi(InthInternal) public struct QueuedActView: Codable, Equatable, Hashable, Sendable {
    public let age: String
    public let artifact: String
    public let language: String
    public let policy: String
    public let territory: String?

    public init(age: String, artifact: String, language: String, policy: String, territory: String?) {
        self.age = age
        self.artifact = artifact
        self.language = language
        self.policy = policy
        self.territory = territory
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(age, forKey: .age)
        try c.encode(artifact, forKey: .artifact)
        try c.encode(language, forKey: .language)
        try c.encode(policy, forKey: .policy)
        try c.encode(territory, forKey: .territory)
    }

    private enum CodingKeys: String, CodingKey {
        case age, artifact, language, policy, territory
    }
}

@_spi(InthInternal) public struct QueuedAct: Codable, Equatable, Sendable {
    public var v: Int
    public var command: SessionWireCommand
    public var digest: String
    public var observed: Policy.Observed
    public var shown: QueuedActView
    public var observedSignals: [Policy.SignalKind]
    public var envelopeHash: String?
    public var experiment: SessionExperimentRef?
    public var noticeId: String?
    public var localOnly: Bool?
    public var subjectId: String
    public var property: String?
    public var account: String?
    public var clearGen: Int
    public var createdAt: Int64
    public var attempts: Int
    public var nextAt: Int64
    public var status: QueuedActStatus
    public var seq: Int?
    public var effective: Bool?
    public var eventId: String?
    public var receipt: String?
    public var resultingRevision: String?
    public var ackGen: Int?
    public var code: String?
    public var answered: [String]?

    public init(
        command: SessionWireCommand,
        digest: String,
        observed: Policy.Observed,
        shown: QueuedActView,
        observedSignals: [Policy.SignalKind] = [],
        envelopeHash: String? = nil,
        noticeId: String? = nil,
        localOnly: Bool? = nil,
        subjectId: String,
        property: String?,
        account: String? = nil,
        clearGen: Int = 0,
        createdAt: Int64,
        attempts: Int = 0,
        nextAt: Int64 = 0,
        status: QueuedActStatus = .queued,
        seq: Int? = nil,
        experiment: SessionExperimentRef? = nil
    ) {
        self.v = 2
        self.command = command
        self.digest = digest
        self.observed = observed
        self.shown = shown
        self.observedSignals = observedSignals
        self.envelopeHash = envelopeHash
        self.experiment = experiment
        self.noticeId = noticeId
        self.localOnly = localOnly
        self.subjectId = subjectId
        self.property = property
        self.account = account
        self.clearGen = clearGen
        self.createdAt = createdAt
        self.attempts = attempts
        self.nextAt = nextAt
        self.status = status
        self.seq = seq
    }

    public var isRestrictive: Bool {
        PolicyStateEngine.classifyAction(command.action) == .restrictive
    }

    public var isOpen: Bool {
        status == .queued || status == .sent
    }

    /// Acts the mirror re-applies: open ones and refused restrictive ones.
    public var isMirrored: Bool {
        isOpen || (status == .rejected && isRestrictive)
    }
}

@_spi(InthInternal) public struct OutboxStreamLedger: Codable, Equatable, Sendable {
    public var settled: Int
    public var exceptions: [Int]
    public var next: Int
    public var gen: Int
    public var personGen: Int
    public var clearedGen: Int

    public init(settled: Int = 0, exceptions: [Int] = [], next: Int = 1, gen: Int = 0, personGen: Int = 0, clearedGen: Int = 0) {
        self.settled = settled
        self.exceptions = exceptions
        self.next = next
        self.gen = gen
        self.personGen = personGen
        self.clearedGen = clearedGen
    }
}

@_spi(InthInternal) public struct OutboxDoc: Codable, Equatable, Sendable {
    public var v: Int
    public var clearGen: Int
    public var acts: [QueuedAct]
    public var streams: [String: OutboxStreamLedger]

    public init(v: Int = 3, clearGen: Int = 0, acts: [QueuedAct] = [], streams: [String: OutboxStreamLedger] = [:]) {
        self.v = v
        self.clearGen = clearGen
        self.acts = acts
        self.streams = streams
    }
}

@_spi(InthInternal) public struct PlannedBatch: Sendable {
    public let acts: [QueuedAct]
    public let passUntil: Int64
}

/// Append-only durable outbox persisted to `ConsentStore` (`outbox.ts` semantics, single-process).
@_spi(InthInternal) public final class SessionOutbox: @unchecked Sendable {
    public static let maxActs = 500
    public static let maxBytes = 512 * 1024
    public static let backoffStartMs: Int64 = 1_000
    public static let backoffMaxMs: Int64 = 60 * 60 * 1_000
    public static let expandingRetryWindowMs: Int64 = 30 * 24 * 60 * 60 * 1_000

    private let lock = Lock()
    private let store: (any ConsentStore)?
    private let key: String
    private var doc: OutboxDoc
    private var unsaved: [QueuedAct] = []
    /// The outbox before an open batch, and what the batch appended so far. See ``beginBatch()``.
    private var batch: (doc: OutboxDoc, unsaved: [QueuedAct], acts: [QueuedAct], drops: [(QueuedAct, String)])?
    /// Each act's JSON as last encoded, by idempotency key, kept while the act is
    /// unchanged: a save encodes the act it adds, not the whole queue again, to
    /// check the bound and to write the queue. Guarded by `lock`.
    private var encoded: [String: (act: QueuedAct, json: Data)] = [:]
    public var onDrop: (@Sendable (QueuedAct, String) -> Void)?
    public var onUnsaved: (@Sendable (QueuedAct) -> Void)?

    public init(store: (any ConsentStore)?, key: String) {
        self.store = store
        self.key = key
        self.doc = Self.load(from: store, key: key)
    }

    public static func streamKey(subjectId: String, property: String?) -> String {
        let value: Policy.Value = .array([.string(subjectId), property.map { .string($0) } ?? .null])
        return (try? PolicyDigest.canonicalize(value)) ?? "[\"\",\"\"]"
    }

    /// Next retry delay: 1 s doubling to 1 h (`backoffMs` in outbox.ts).
    public static func backoffMs(attempts: Int) -> Int64 {
        let exp = max(0, attempts - 1)
        if exp >= 20 { return backoffMaxMs }
        let delay = backoffStartMs * (1 << exp)
        return min(backoffMaxMs, delay)
    }

    public static func jsonBytes<T: Encodable>(_ value: T) -> Int {
        guard let data = try? JSONEncoder().encode(value) else { return 0 }
        return data.count
    }

    public var clearGen: Int {
        lock.withLock { doc.clearGen }
    }

    public func gen(stream: String) -> Int {
        lock.withLock { doc.streams[stream]?.gen ?? 0 }
    }

    public func clearedGen(stream: String) -> Int {
        lock.withLock { doc.streams[stream]?.clearedGen ?? 0 }
    }

    public func personGen(stream: String) -> Int {
        lock.withLock { doc.streams[stream]?.personGen ?? 0 }
    }

    public func all() -> [QueuedAct] {
        lock.withLock {
            let storedKeys = Set(doc.acts.map(\.command.idempotencyKey))
            return doc.acts + unsaved.filter { !storedKeys.contains($0.command.idempotencyKey) }
        }
    }

    public func open() -> [QueuedAct] {
        all().filter(\.isOpen)
    }

    public func mirrored() -> [QueuedAct] {
        all().filter(\.isMirrored)
    }

    public func find(_ idempotencyKey: String) -> QueuedAct? {
        all().first { $0.command.idempotencyKey == idempotencyKey }
    }

    /// Appends one act durably. If storage fails, keeps the act in memory (`unsaved`) and reports `onUnsaved`.
    @discardableResult
    public func append(_ act: QueuedAct, prepare: (() -> Void)? = nil) -> Bool {
        prepare?()
        let (stored, dropped, failedAct): (Bool, [(QueuedAct, String)], QueuedAct?) = lock.withLock {
            var nextDoc = doc
            let stream = Self.streamKey(subjectId: act.subjectId, property: act.property)
            var ledger = nextDoc.streams[stream] ?? OutboxStreamLedger()
            var numbered = act
            numbered.seq = ledger.next
            ledger.next += 1
            nextDoc.streams[stream] = ledger
            nextDoc.acts.append(numbered)
            var drops: [(QueuedAct, String)] = []
            enforceBoundsLocked(&nextDoc) { droppedAct in
                drops.append((droppedAct, "outbox-overflow"))
            }
            if batch != nil {
                // Held in memory, where `all()` sees it, until the batch is written.
                doc = nextDoc
                batch?.acts.append(act)
                batch?.drops.append(contentsOf: drops)
                return (true, [], nil)
            }
            if persistLocked(nextDoc) {
                doc = nextDoc
                return (true, drops, nil)
            } else {
                unsaved.append(act)
                return (false, [], act)
            }
        }
        for (a, reason) in dropped { onDrop?(a, reason) }
        if let failedAct { onUnsaved?(failedAct) }
        return stored
    }

    /// Holds the appends that follow in memory until ``commitBatch(keepUnsaved:)`` writes them
    /// all at once, so a save of several acts is stored whole or not at all. Each act is in
    /// ``all()`` as soon as it is appended, so a later act of the batch can chain on an earlier
    /// one. The caller holds whatever lock serializes this outbox's writes until the commit.
    public func beginBatch() {
        lock.withLock { batch = (doc: doc, unsaved: unsaved, acts: [], drops: []) }
    }

    /// Writes every act appended since ``beginBatch()`` in one write. When the write fails the
    /// outbox is as it was before the batch: none of its acts is stored. With `keepUnsaved` the
    /// acts then stay in memory (`unsaved`) and `onUnsaved` reports each, as a failed
    /// ``append(_:prepare:)`` does; without it they are dropped.
    @discardableResult
    public func commitBatch(keepUnsaved: Bool = true) -> Bool {
        let (stored, dropped, failed): (Bool, [(QueuedAct, String)], [QueuedAct]) = lock.withLock {
            guard let open = batch else { return (true, [], []) }
            batch = nil
            if open.acts.isEmpty { return (true, [], []) }
            if persistLocked(doc) { return (true, open.drops, []) }
            doc = open.doc
            unsaved = open.unsaved
            guard keepUnsaved else { return (false, [], []) }
            unsaved.append(contentsOf: open.acts)
            return (false, [], open.acts)
        }
        for (a, reason) in dropped { onDrop?(a, reason) }
        for act in failed { onUnsaved?(act) }
        return stored
    }

    /// Mutates the outbox under its lock and persists atomically.
    @discardableResult
    public func mutate(_ change: (inout OutboxDoc, inout [QueuedAct]) -> Void) -> Bool {
        let dropped: [(QueuedAct, String)] = lock.withLock {
            var nextDoc = doc
            // Retry moving any previously unsaved acts into storage first.
            if !unsaved.isEmpty {
                let storedKeys = Set(nextDoc.acts.map(\.command.idempotencyKey))
                for act in unsaved where !storedKeys.contains(act.command.idempotencyKey) && act.isMirrored {
                    let stream = Self.streamKey(subjectId: act.subjectId, property: act.property)
                    var ledger = nextDoc.streams[stream] ?? OutboxStreamLedger()
                    var numbered = act
                    numbered.seq = ledger.next
                    ledger.next += 1
                    nextDoc.streams[stream] = ledger
                    nextDoc.acts.append(numbered)
                }
            }
            var nextUnsaved = unsaved
            change(&nextDoc, &nextUnsaved)
            var drops: [(QueuedAct, String)] = []
            enforceBoundsLocked(&nextDoc) { drops.append(($0, "outbox-overflow")) }
            Self.updateWatermarks(&nextDoc)
            if persistLocked(nextDoc) {
                doc = nextDoc
                unsaved = []
                return drops
            } else {
                // Keep in-memory state consistent even if disk write failed.
                doc = nextDoc
                unsaved = nextUnsaved
                return drops
            }
        }
        for (a, reason) in dropped { onDrop?(a, reason) }
        return true
    }

    public func update(_ idempotencyKey: String, _ transform: (inout QueuedAct) -> Void) {
        mutate { doc, unsaved in
            for i in doc.acts.indices where doc.acts[i].command.idempotencyKey == idempotencyKey {
                transform(&doc.acts[i])
            }
            for i in unsaved.indices where unsaved[i].command.idempotencyKey == idempotencyKey {
                transform(&unsaved[i])
            }
        }
    }

    /// Moves the act to `status` and applies `patch`, only when its current
    /// status may move there (`QueuedActStatus.canMove`). A late or repeated
    /// answer for an act that already moved on changes nothing. Returns whether
    /// it moved.
    @discardableResult
    public func move(
        _ idempotencyKey: String,
        to status: QueuedActStatus,
        _ patch: (inout QueuedAct) -> Void = { _ in }
    ) -> Bool {
        var moved = false
        mutate { doc, unsaved in
            for i in doc.acts.indices where doc.acts[i].command.idempotencyKey == idempotencyKey
                && doc.acts[i].status.canMove(to: status)
            {
                doc.acts[i].status = status
                patch(&doc.acts[i])
                moved = true
            }
            for i in unsaved.indices where unsaved[i].command.idempotencyKey == idempotencyKey
                && unsaved[i].status.canMove(to: status)
            {
                unsaved[i].status = status
                patch(&unsaved[i])
                moved = true
            }
        }
        return moved
    }

    public func remove(_ idempotencyKey: String) {
        mutate { doc, unsaved in
            doc.acts.removeAll { $0.command.idempotencyKey == idempotencyKey }
            unsaved.removeAll { $0.command.idempotencyKey == idempotencyKey }
        }
    }

    /// Clears every older act and bumps `clearGen`.
    @discardableResult
    public func clear() -> Int {
        var newGen = 0
        mutate { doc, unsaved in
            doc.clearGen += 1
            newGen = doc.clearGen
            for stream in doc.streams.keys {
                var ledger = doc.streams[stream]!
                ledger.gen += 1
                ledger.clearedGen = ledger.gen
                doc.streams[stream] = ledger
            }
            doc.acts.removeAll { $0.clearGen < newGen }
            unsaved.removeAll { $0.clearGen < newGen }
        }
        return newGen
    }

    /// Re-reads from backing store (used in tests simulating process restart).
    public func reload() {
        lock.withLock {
            doc = Self.load(from: store, key: key)
        }
    }

    // MARK: - Batch Planning (Exact port of planBatch in outbox.ts)

    public static func planBatch(
        acts: [QueuedAct],
        nowMs: Int64,
        needsBody: (String) -> Bool,
        sendable: (QueuedAct) -> Bool = { _ in true },
        queued: (QueuedAct) -> Bool = { _ in true },
        sendAs: (QueuedAct) -> String? = { _ in nil },
        requested: (QueuedAct) -> Bool = { _ in false },
        alone: (QueuedAct) -> Bool = { _ in false },
        requestBytes: ([QueuedAct]) -> Int
    ) -> PlannedBatch {
        func isSendable(_ act: QueuedAct) -> Bool {
            act.status == .queued && sendable(act)
        }
        let queue = acts.filter { ($0.status == .queued || ($0.status == .sent && !requested($0))) && queued($0) }

        func dependsOn(_ act: QueuedAct, _ requestIds: Set<String>) -> Bool {
            guard act.command.expectedRevision.hasPrefix("pending:") else { return false }
            let ref = String(act.command.expectedRevision.dropFirst("pending:".count))
            return requestIds.contains(ref)
        }

        // Find head of queue (`headOf` in outbox.ts)
        var passing = false
        var passUntil = Int64.max
        var passed = Set<String>()
        var headIndex: Int?

        for (idx, act) in queue.enumerated() {
            if passing && !act.isRestrictive {
                passed.insert(act.command.requestId)
                continue
            }
            let eligible = isSendable(act)
            if eligible && act.nextAt <= nowMs && !dependsOn(act, passed) {
                headIndex = idx
                break
            }
            if act.isRestrictive || !eligible {
                return PlannedBatch(acts: [], passUntil: Int64.max)
            }
            passing = true
            if act.nextAt > nowMs {
                passUntil = min(passUntil, act.nextAt)
            }
            passed.insert(act.command.requestId)
        }

        guard let startIdx = headIndex else {
            return PlannedBatch(acts: [], passUntil: Int64.max)
        }

        let first = queue[startIdx]
        func captureKey(_ act: QueuedAct) -> String {
            let sigs = act.observedSignals.map(\.rawValue).sorted(by: PolicyDigest.compareUTF16)
            let parts: [Policy.Value] = [
                .string(act.shown.artifact),
                .string(act.shown.policy),
                act.shown.territory.map { .string($0) } ?? .null,
                .string(act.shown.age),
                .string(act.shown.language),
                .string(act.observed.revisions.device),
                .string(act.observed.revisions.knownPerson),
                .array(act.observed.pending.map { .string($0) }),
                .array(sigs.map { .string($0) }),
                .string(act.subjectId),
                act.property.map { .string($0) } ?? .null,
                sendAs(act).map { .string($0) } ?? .null,
                act.experiment.map { .array([.string($0.id), .string($0.arm)]) } ?? .null,
            ]
            return (try? PolicyDigest.canonicalize(.array(parts))) ?? ""
        }

        func bodyOf(_ act: QueuedAct) -> String? {
            guard let hash = act.envelopeHash, needsBody(hash) else { return nil }
            return hash
        }

        var batch: [QueuedAct] = [first]
        let firstCapture = captureKey(first)
        var bodyHash = bodyOf(first)

        for act in queue[(startIdx + 1)...] {
            let needs = bodyOf(act)
            let canJoin = batch.count < SessionWire.batchMaxCommands
                && !alone(first)
                && !alone(act)
                && act.nextAt <= nowMs
                && isSendable(act)
                && (!passing || act.isRestrictive)
                && !dependsOn(act, passed)
                && captureKey(act) == firstCapture
                && (needs == nil || bodyHash == nil || needs == bodyHash)
                && requestBytes(batch + [act]) <= SessionWire.batchMaxBytes
            if !canJoin { break }
            if bodyHash == nil { bodyHash = needs }
            batch.append(act)
        }

        return PlannedBatch(acts: batch, passUntil: passUntil)
    }

    // MARK: - Persistence Helpers

    private func enforceBoundsLocked(_ doc: inout OutboxDoc, drop: (QueuedAct) -> Void) {
        func tooBig() -> Bool {
            doc.acts.count > Self.maxActs || actsBytesLocked(doc.acts) > Self.maxBytes
        }
        while tooBig() {
            guard let index = doc.acts.firstIndex(where: { !$0.isRestrictive }) else { break }
            let dropped = doc.acts.remove(at: index)
            drop(dropped)
        }
    }

    private static func updateWatermarks(_ doc: inout OutboxDoc) {
        var lowest: [String: Int] = [:]
        for act in doc.acts {
            if let seq = act.seq {
                let stream = streamKey(subjectId: act.subjectId, property: act.property)
                lowest[stream] = min(lowest[stream] ?? seq, seq)
            }
        }
        for stream in doc.streams.keys {
            var ledger = doc.streams[stream]!
            let nextSettled = (lowest[stream] ?? ledger.next) - 1
            ledger.settled = max(ledger.settled, nextSettled)
            ledger.exceptions = []
            doc.streams[stream] = ledger
        }
    }

    /// The act's JSON, from `encoded` while the act is unchanged.
    private func jsonLocked(_ act: QueuedAct) -> Data? {
        let id = act.command.idempotencyKey
        if let hit = encoded[id], hit.act == act { return hit.json }
        guard let json = try? JSONEncoder().encode(act) else { return nil }
        encoded[id] = (act, json)
        return json
    }

    /// `jsonBytes(acts)` from each act's JSON: `[`, the acts joined by `,`, `]`.
    private func actsBytesLocked(_ acts: [QueuedAct]) -> Int {
        guard !acts.isEmpty else { return 2 }
        return acts.reduce(1 + acts.count) { $0 + (jsonLocked($1)?.count ?? 0) }
    }

    /// The document `JSONEncoder().encode(doc)` writes, built from each act's JSON.
    private func encodeLocked(_ doc: OutboxDoc) -> Data? {
        guard let streams = try? JSONEncoder().encode(doc.streams) else { return nil }
        var data = Data(#"{"v":\#(doc.v),"clearGen":\#(doc.clearGen),"acts":["#.utf8)
        for (index, act) in doc.acts.enumerated() {
            guard let json = jsonLocked(act) else { return nil }
            if index > 0 { data.append(UInt8(ascii: ",")) }
            data.append(json)
        }
        data.append(contentsOf: #"],"streams":"#.utf8)
        data.append(streams)
        data.append(UInt8(ascii: "}"))
        return data
    }

    private func persistLocked(_ nextDoc: OutboxDoc) -> Bool {
        // Forget acts that left the queue.
        if encoded.count > nextDoc.acts.count + unsaved.count + 16 {
            let kept = Set(nextDoc.acts.map(\.command.idempotencyKey) + unsaved.map(\.command.idempotencyKey))
            encoded = encoded.filter { kept.contains($0.key) }
        }
        guard let store else { return true }
        guard let data = encodeLocked(nextDoc) else { return false }
        return store.set(data, for: key)
    }

    private static func normalizeLegacyCommand(_ cmd: [String: Any]) -> [String: Any] {
        var next = cmd
        if let action = cmd["action"] as? String, action == "lift" {
            next["action"] = "opt-back-in"
        }
        if let kind = cmd["kind"] as? String, kind == "opt_out.lifted" {
            next["kind"] = "opt_out.opted_back_in"
        }
        if let target = cmd["target"] as? String, target == "purpose:measurement" {
            next["target"] = "purpose:analytics"
        }
        if let decisions = cmd["decisions"] as? [[String: Any]] {
            next["decisions"] = decisions.map { decision -> [String: Any] in
                var d = decision
                if let op = decision["operation"] as? String, op == "purpose:measurement" {
                    d["operation"] = "purpose:analytics"
                }
                if let purpose = decision["purpose"] as? String, purpose == "measurement" {
                    d["purpose"] = "analytics"
                }
                return d
            }
        }
        return next
    }

    private static func normalizeLegacyOutboxData(_ data: Data) -> Data {
        guard var doc = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let acts = doc["acts"] as? [[String: Any]]
        else {
            return data
        }
        doc["acts"] = acts.map { act -> [String: Any] in
            guard let cmd = act["command"] as? [String: Any] else { return act }
            var next = act
            next["command"] = normalizeLegacyCommand(cmd)
            return next
        }
        return (try? JSONSerialization.data(withJSONObject: doc)) ?? data
    }

    private static func load(from store: (any ConsentStore)?, key: String) -> OutboxDoc {
        guard let rawData = store?.data(for: key),
              let data = Optional(normalizeLegacyOutboxData(rawData)),
              var decoded = try? JSONDecoder().decode(OutboxDoc.self, from: data),
              decoded.v == 3
        else {
            return OutboxDoc()
        }
        var seen = Set<String>()
        decoded.acts = decoded.acts.filter { act in
            guard act.v == 2,
                  !act.command.idempotencyKey.isEmpty,
                  seen.insert(act.command.idempotencyKey).inserted
            else { return false }
            if let exp = act.experiment {
                guard !exp.id.isEmpty, exp.id.utf16.count <= SessionWire.experimentMaxChars,
                      !exp.arm.isEmpty, exp.arm.utf16.count <= SessionWire.experimentMaxChars
                else { return false }
            }
            if let adapters = act.command.adapters {
                guard adapters.count <= SessionWire.commandMaxAdapters,
                      adapters.allSatisfy({ r in
                          SessionWire.isValidAdapterVersion(r.version)
                              && r.output.utf16.count <= SessionWire.adapterRecordMaxChars
                              && (r.nativeInput?.utf16.count ?? 0) <= SessionWire.adapterRecordMaxChars
                      })
                else { return false }
            }
            if let seq = act.seq {
                let stream = streamKey(subjectId: act.subjectId, property: act.property)
                if let ledger = decoded.streams[stream], seq <= ledger.settled {
                    return false
                }
            }
            return true
        }
        // An act stored as sent lost its sender (the app stopped mid-request): it
        // is sent again unchanged, under the same idempotency key. Left as sent,
        // it would hold the head of its stream and nothing behind it would send.
        for i in decoded.acts.indices where decoded.acts[i].status == .sent {
            decoded.acts[i].status = .queued
        }
        return decoded
    }
}
