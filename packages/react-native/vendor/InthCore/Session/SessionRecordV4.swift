import Foundation

// MARK: - Storage Keys for Policies Session

@_spi(InthInternal) public enum SessionStorageKey {
    /// Record v4 (`StoredStateV4`).
    public static let recordV4 = "com.inth.v4.record"
    /// Test-namespace record v4 (`testContext != nil`).
    public static let testRecordV4 = "com.inth.v4.test.record"
    /// Durable append-only outbox v2 (`OutboxDoc`).
    public static let outboxV2 = "com.inth.v2.outbox"
    /// Test-namespace outbox v2.
    public static let testOutboxV2 = "com.inth.v2.test.outbox"
    /// Cached `/v1/consent/init` view for synchronous pre-first-frame gating on relaunch.
    public static let cachedInit = "com.inth.v4.init-cache"
    /// Test-namespace cached `/v1/consent/init`.
    public static let testCachedInit = "com.inth.v4.test.init-cache"
    /// Envelope bodies keyed by `com.inth.v2.envelope.<hash>`.
    public static let envelopePrefix = "com.inth.v2.envelope."
    /// Test-namespace envelope bodies.
    public static let testEnvelopePrefix = "com.inth.v2.test.envelope."
    /// Receipts keyed by `com.inth.v4.receipt.<subjectId>.<idempotencyKey>`.
    public static let receiptPrefix = "com.inth.v4.receipt."
    /// Test-namespace receipts.
    public static let testReceiptPrefix = "com.inth.v4.test.receipt."
    /// Cached IAB Global Vendor List for synchronous relaunch under TCF policies.
    public static let iabGvl = "com.inth.v4.iab.gvl"
    /// Test-namespace cached IAB Global Vendor List.
    public static let testIabGvl = "com.inth.v4.test.iab.gvl"
    /// Cached Google Additional Consent provider list for synchronous relaunch.
    public static let iabAtp = "com.inth.v4.iab.atp"
    /// Test-namespace cached Google Additional Consent provider list.
    public static let testIabAtp = "com.inth.v4.test.iab.atp"
    /// The vendor-list identity (``IABAuthority/listIdentity(_:)``) each recently saved TC
    /// string was decided against, oldest first. The Kotlin core stores the same pairs under
    /// the same key.
    public static let iabLists = "com.inth.v4.iab.lists"
    /// Test-namespace vendor-list identities.
    public static let testIabLists = "com.inth.v4.test.iab.lists"
    /// Persisted experiment arm (`{"id", "arm"}`) written once the first layer is shown.
    public static let experiment = "com.inth.v4.experiment"
    /// Test-namespace experiment arm storage key.
    public static let testExperiment = "com.inth.v4.test.experiment"
}

// MARK: - Record v4 Types (Port of record-v4.model.ts)

@_spi(InthInternal) public struct StoredDecisionV4: Codable, Equatable, Sendable {
    public enum Status: String, Codable, Equatable, Sendable {
        case pending
        case effective
        case ineffective
        case legacy
    }

    public var value: Bool
    public var at: String
    public var requestId: String
    public var status: Status
    public var legacyUntil: String?
    public var receipt: String?

    public init(
        value: Bool,
        at: String,
        requestId: String,
        status: Status,
        legacyUntil: String? = nil,
        receipt: String? = nil
    ) {
        self.value = value
        self.at = at
        self.requestId = requestId
        self.status = status
        self.legacyUntil = legacyUntil
        self.receipt = receipt
    }
}

@_spi(InthInternal) public struct StoredSignalV4: Codable, Equatable, Sendable {
    public var firstSeenAt: String
    public var optedBackInAt: String?
    public var absentSinceOptBackIn: Bool?

    private enum CodingKeys: String, CodingKey {
        case firstSeenAt
        case optedBackInAt
        case absentSinceOptBackIn
        case liftedAt
        case absentSinceLift
    }

    public init(firstSeenAt: String, optedBackInAt: String? = nil, absentSinceOptBackIn: Bool? = nil) {
        self.firstSeenAt = firstSeenAt
        self.optedBackInAt = optedBackInAt
        self.absentSinceOptBackIn = absentSinceOptBackIn
    }

    public init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        self.firstSeenAt = try container.decode(String.self, forKey: .firstSeenAt)
        self.optedBackInAt = try container.decodeIfPresent(String.self, forKey: .optedBackInAt)
            ?? container.decodeIfPresent(String.self, forKey: .liftedAt)
        self.absentSinceOptBackIn = try container.decodeIfPresent(Bool.self, forKey: .absentSinceOptBackIn)
            ?? container.decodeIfPresent(Bool.self, forKey: .absentSinceLift)
    }

    public func encode(to encoder: Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        try container.encode(firstSeenAt, forKey: .firstSeenAt)
        try container.encodeIfPresent(optedBackInAt, forKey: .optedBackInAt)
        try container.encodeIfPresent(absentSinceOptBackIn, forKey: .absentSinceOptBackIn)
    }
}

@_spi(InthInternal) public struct StoredLiftV4: Codable, Equatable, Sendable {
    public var requestId: String
    public var at: Int64
    public var scope: Policy.Scope
    public var actor: Policy.ActorInfo.ActorType
    public var authority: String?
    public var observed: Policy.Observed
    public var resultingRevision: String?

    public init(
        requestId: String,
        at: Int64,
        scope: Policy.Scope,
        actor: Policy.ActorInfo.ActorType,
        authority: String?,
        observed: Policy.Observed,
        resultingRevision: String? = nil
    ) {
        self.requestId = requestId
        self.at = at
        self.scope = scope
        self.actor = actor
        self.authority = authority
        self.observed = observed
        self.resultingRevision = resultingRevision
    }
}

@_spi(InthInternal) public struct CancelledLiftV4: Codable, Equatable, Sendable {
    public var requestId: String
    public var at: Int64
    public var cancelled: Bool

    public init(requestId: String, at: Int64) {
        self.requestId = requestId
        self.at = at
        self.cancelled = true
    }
}

@_spi(InthInternal) public enum StoredLiftEntryV4: Equatable, Sendable {
    case active(StoredLiftV4)
    case cancelled(CancelledLiftV4)
}

extension StoredLiftEntryV4: Codable {
    private enum CodingKeys: String, CodingKey {
        case cancelled
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        if try c.decodeIfPresent(Bool.self, forKey: .cancelled) == true {
            self = .cancelled(try CancelledLiftV4(from: decoder))
        } else {
            self = .active(try StoredLiftV4(from: decoder))
        }
    }

    public func encode(to encoder: any Encoder) throws {
        switch self {
        case let .active(lift): try lift.encode(to: encoder)
        case let .cancelled(lift): try lift.encode(to: encoder)
        }
    }
}

@_spi(InthInternal) public struct StoredStateV4: Codable, Equatable, Sendable {
    public struct Subject: Codable, Equatable, Sendable {
        public var subjectId: String?
        public var externalId: String?
        public var identityProvider: String?

        public init(subjectId: String? = nil, externalId: String? = nil, identityProvider: String? = nil) {
            self.subjectId = subjectId
            self.externalId = externalId
            self.identityProvider = identityProvider
        }
    }

    public struct Context: Codable, Equatable, Sendable {
        public var artifact: String
        public var policy: String
        public var release: String
        public var config: String
        public var issuedAt: String
        public var ageBounds: [Int]

        public init(
            artifact: String,
            policy: String,
            release: String,
            config: String,
            issuedAt: String,
            ageBounds: [Int]
        ) {
            self.artifact = artifact
            self.policy = policy
            self.release = release
            self.config = config
            self.issuedAt = issuedAt
            self.ageBounds = ageBounds
        }
    }

    public struct Delivery: Codable, Equatable, Sendable {
        public var version: String
        public var at: String

        public init(version: String, at: String) {
            self.version = version
            self.at = at
        }
    }

    public struct Hashes: Codable, Equatable, Sendable {
        public var envelope: String?
        public var templateSet: String?

        public init(envelope: String? = nil, templateSet: String? = nil) {
            self.envelope = envelope
            self.templateSet = templateSet
        }
    }

    public var v: Int
    public var subject: Subject?
    public var property: String?
    public var revision: String
    public var context: Context?
    public var decisions: [String: StoredDecisionV4]
    public var server: SessionWireState?
    public var deliveries: [String: Delivery]
    public var signals: [String: StoredSignalV4]
    public var hashes: Hashes
    public var receipts: [String: String]?
    public var receiptKeys: [String]?
    public var imported: [Policy.Act]?
    public var clearGen: Int?
    public var stateGen: Int?
    public var lifts: [String: StoredLiftEntryV4]?
    public var events: [String: String]?
    /// Whether one-time legacy migration from pre-v4 storage has already run.
    public var legacyMigrated: Bool?

    public init(
        v: Int = 4,
        subject: Subject? = nil,
        property: String? = nil,
        revision: String = SessionWire.rootRevision,
        context: Context? = nil,
        decisions: [String: StoredDecisionV4] = [:],
        server: SessionWireState? = nil,
        deliveries: [String: Delivery] = [:],
        signals: [String: StoredSignalV4] = [:],
        hashes: Hashes = Hashes(),
        receipts: [String: String]? = nil,
        receiptKeys: [String]? = nil,
        imported: [Policy.Act]? = nil,
        clearGen: Int? = nil,
        stateGen: Int? = nil,
        lifts: [String: StoredLiftEntryV4]? = nil,
        events: [String: String]? = nil,
        legacyMigrated: Bool? = nil
    ) {
        self.v = v
        self.subject = subject
        self.property = property
        self.revision = revision
        self.context = context
        self.decisions = decisions
        self.server = server
        self.deliveries = deliveries
        self.signals = signals
        self.hashes = hashes
        self.receipts = receipts
        self.receiptKeys = receiptKeys
        self.imported = imported
        self.clearGen = clearGen
        self.stateGen = stateGen
        self.lifts = lifts
        self.events = events
        self.legacyMigrated = legacyMigrated
    }

    public static func empty() -> StoredStateV4 { StoredStateV4() }

    /// Key for one decision entry: `${target}|${purpose}|${activity or ''}|${actor}|${scope}`.
    public static func decisionKey(
        target: String,
        purpose: Policy.Purpose,
        activity: Policy.Activity?,
        actor: Policy.GrantBy,
        scope: Policy.Scope
    ) -> String {
        "\(target)|\(purpose.rawValue)|\(activity?.rawValue ?? "")|\(actor.rawValue)|\(scope.rawValue)"
    }

    /// Derives `decisions` map from the mirror state (`decisionsFromState` in record-v4.model.ts).
    public static func decisionsFromState(
        _ state: Policy.SessionState,
        policy: Policy.ResolvedPolicy,
        pending: Set<String>,
        previous: [String: StoredDecisionV4] = [:]
    ) -> [String: StoredDecisionV4] {
        var out: [String: StoredDecisionV4] = [:]

        func purposesOf(_ target: String) -> [Policy.Purpose] {
            if target.hasPrefix("purpose:"),
               let q = Policy.Purpose(rawValue: String(target.dropFirst("purpose:".count)))
            {
                return [q]
            }
            var consent = Set<Policy.Purpose>()
            for c in policy.constraints where c.operation == target && c.requirement == .consent && !c.separate {
                consent.insert(c.purpose)
            }
            if !consent.isEmpty {
                return consent.sorted { PolicyDigest.compareUTF16($0.rawValue, $1.rawValue) }
            }
            if let op = policy.operations.first(where: { $0.key == target }), let first = op.purposes.first {
                return [first]
            }
            return []
        }

        func put(key: String, value: Bool, at: String, requestId: String, legacy: Bool) {
            let status: StoredDecisionV4.Status
            if legacy {
                status = .legacy
            } else if pending.contains(requestId) {
                status = .pending
            } else {
                status = .effective
            }
            var entry = StoredDecisionV4(value: value, at: at, requestId: requestId, status: status)
            if let prev = previous[key], prev.requestId == requestId, let receipt = prev.receipt {
                entry.receipt = receipt
            }
            out[key] = entry
        }

        for g in state.grants {
            let purposes: [Policy.Purpose] = (g.activity != nil && g.purpose != nil)
                ? [g.purpose!]
                : purposesOf(g.target)
            for q in purposes {
                put(
                    key: decisionKey(target: g.target, purpose: q, activity: g.activity, actor: g.by, scope: g.scope),
                    value: true,
                    at: g.at,
                    requestId: g.requestId,
                    legacy: g.legacy == true
                )
            }
        }
        for r in state.refusals {
            let purposes: [Policy.Purpose] = (r.activity != nil && r.purpose != nil)
                ? [r.purpose!]
                : purposesOf(r.target)
            for q in purposes {
                put(
                    key: decisionKey(target: r.target, purpose: q, activity: r.activity, actor: .subject, scope: r.scope),
                    value: false,
                    at: r.at,
                    requestId: r.requestId,
                    legacy: false
                )
            }
        }
        return out
    }

    private static func normalizeLegacyOperation(_ value: String) -> String {
        value == "purpose:measurement" ? "purpose:analytics" : value
    }

    private static func normalizeLegacyPurpose(_ value: String) -> String {
        value == "measurement" ? "analytics" : value
    }

    private static func normalizeLegacyDecisionKey(_ key: String) -> String {
        let parts = key.split(separator: "|", omittingEmptySubsequences: false).map(String.init)
        guard parts.count >= 2 else { return key }
        let target = normalizeLegacyOperation(parts[0])
        let purpose = normalizeLegacyPurpose(parts[1])
        if target == parts[0] && purpose == parts[1] { return key }
        return ([target, purpose] + parts.dropFirst(2)).joined(separator: "|")
    }

    private static func normalizeLegacyDecisions(_ raw: [String: Any]) -> [String: Any] {
        var out: [String: Any] = [:]
        for (key, value) in raw {
            let normalized = normalizeLegacyDecisionKey(key)
            if normalized == key || out[normalized] == nil {
                out[normalized] = value
            }
        }
        return out
    }

    private static func normalizeLegacyServer(_ server: [String: Any]) -> [String: Any] {
        var out = server
        for listKey in ["grants", "refusals"] {
            if let rows = server[listKey] as? [[String: Any]] {
                out[listKey] = rows.map { row -> [String: Any] in
                    var next = row
                    if let op = row["operation"] as? String {
                        next["operation"] = normalizeLegacyOperation(op)
                    }
                    if let purpose = row["purpose"] as? String {
                        next["purpose"] = normalizeLegacyPurpose(purpose)
                    }
                    return next
                }
            }
        }
        if let rows = server["objections"] as? [[String: Any]] {
            out["objections"] = rows.map { row -> [String: Any] in
                var next = row
                if let target = row["target"] as? String {
                    next["target"] = normalizeLegacyOperation(target)
                }
                return next
            }
        }
        if out["pendingOptBackIns"] == nil {
            if let legacyPending = server["pendingLifts"] as? [[String: Any]] {
                out["pendingOptBackIns"] = legacyPending
            } else {
                out["pendingOptBackIns"] = []
            }
        }
        out.removeValue(forKey: "pendingLifts")
        if let rows = server["signals"] as? [[String: Any]] {
            out["signals"] = rows.map { row -> [String: Any] in
                var next = row
                if next["optedBackInAt"] == nil, let legacyAt = row["liftedAt"] {
                    next["optedBackInAt"] = legacyAt
                }
                next.removeValue(forKey: "liftedAt")
                if next["optedBackInRevision"] == nil, let legacyRev = row["liftedRevision"] {
                    next["optedBackInRevision"] = legacyRev
                }
                next.removeValue(forKey: "liftedRevision")
                if let status = row["status"] as? String, status == "lifted" {
                    next["status"] = "opted-back-in"
                }
                return next
            }
        }
        return out
    }

    private static func normalizeLegacyImported(_ imported: [[String: Any]]) -> [[String: Any]] {
        imported.map { act -> [String: Any] in
            var next = act
            if let action = act["action"] as? String, action == "lift" {
                next["action"] = "opt-back-in"
            }
            if let targetStr = act["target"] as? String {
                next["target"] = normalizeLegacyOperation(targetStr)
            } else if var targetObj = act["target"] as? [String: Any] {
                if let op = targetObj["operation"] as? String {
                    targetObj["operation"] = normalizeLegacyOperation(op)
                }
                if let purpose = targetObj["purpose"] as? String {
                    targetObj["purpose"] = normalizeLegacyPurpose(purpose)
                }
                if let purposes = targetObj["purposes"] as? [String] {
                    var seen = Set<String>()
                    targetObj["purposes"] = purposes.compactMap { entry -> String? in
                        let mapped = normalizeLegacyPurpose(entry)
                        return seen.insert(mapped).inserted ? mapped : nil
                    }
                }
                next["target"] = targetObj
            }
            if let purpose = act["purpose"] as? String {
                next["purpose"] = normalizeLegacyPurpose(purpose)
            }
            if let op = act["operation"] as? String {
                next["operation"] = normalizeLegacyOperation(op)
            }
            return next
        }
    }

    /// Decodes record v4 safely, discarding incompatible pre-schema-3 server state and stripping
    /// adapter data from imported migration acts (`decodeRecordV4` in record-v4.model.ts).
    public static func decode(_ data: Data) -> (record: StoredStateV4, discardedServer: Bool)? {
        guard let rawObject = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              (rawObject["v"] as? Int) == 4,
              rawObject["revision"] is String,
              let decisionsObj = rawObject["decisions"] as? [String: Any]
        else {
            return nil
        }
        var discardedServer = false
        var patched = rawObject
        patched["decisions"] = normalizeLegacyDecisions(decisionsObj)
        if let serverObj = rawObject["server"], !(serverObj is NSNull) {
            if !isValidStoredServer(serverObj) {
                patched["server"] = NSNull()
                patched["stateGen"] = 0
                discardedServer = true
            } else if let serverDict = serverObj as? [String: Any] {
                patched["server"] = normalizeLegacyServer(serverDict)
            }
        }
        if let importedArr = rawObject["imported"] as? [[String: Any]] {
            patched["imported"] = normalizeLegacyImported(importedArr)
        }
        guard let cleanData = try? JSONSerialization.data(withJSONObject: patched),
              var decoded = try? JSONDecoder().decode(StoredStateV4.self, from: cleanData),
              decoded.v == 4
        else {
            return nil
        }
        if let imported = decoded.imported {
            decoded.imported = imported.map { act in
                Policy.Act(
                    requestId: act.requestId,
                    idempotencyKey: act.idempotencyKey,
                    action: act.action,
                    target: act.target,
                    scope: act.scope,
                    expectedRevision: act.expectedRevision,
                    observed: act.observed,
                    actor: act.actor,
                    verification: act.verification,
                    source: act.source,
                    step: act.step,
                    occurredAt: act.occurredAt,
                    observedSignals: act.observedSignals,
                    adapters: nil
                )
            }
        }
        return (decoded, discardedServer)
    }

    private static func isValidStoredServer(_ raw: Any) -> Bool {
        guard let s = raw as? [String: Any],
              let revisions = s["revisions"] as? [String: Any],
              revisions["device"] is String,
              revisions["known-person"] is String
        else {
            return false
        }
        for key in ["grants", "objections", "refusals", "rights", "signals"] {
            guard let rows = s[key] as? [[String: Any]] else { return false }
            for row in rows {
                guard let reqId = row["requestId"] as? String, !reqId.isEmpty,
                      let seq = row["seq"] as? Int, seq >= 0
                else {
                    return false
                }
            }
        }
        if let rawAdapters = s["adapters"], !(rawAdapters is NSNull) {
            guard isValidStoredAdapters(rawAdapters) else { return false }
        }
        return true
    }

    private static func isValidStoredAdapters(_ raw: Any) -> Bool {
        guard let buckets = raw as? [String: Any] else { return false }
        for scopeKey in ["device", "known-person"] {
            guard let entry = buckets[scopeKey] else { continue }
            guard let rows = entry as? [[String: Any]] else { return false }
            for row in rows {
                guard let kindStr = row["kind"] as? String,
                      Policy.AdapterKind(rawValue: kindStr) != nil,
                      let version = row["version"] as? String,
                      SessionWire.isValidAdapterVersion(version),
                      let output = row["output"] as? String,
                      output.utf16.count <= SessionWire.adapterRecordMaxChars
                else {
                    return false
                }
                if let nativeInput = row["nativeInput"], !(nativeInput is NSNull) {
                    guard let nativeStr = nativeInput as? String,
                          nativeStr.utf16.count <= SessionWire.adapterRecordMaxChars
                    else {
                        return false
                    }
                }
            }
        }
        return true
    }
}
