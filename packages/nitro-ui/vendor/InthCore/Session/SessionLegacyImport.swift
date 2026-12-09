import Foundation

// MARK: - Legacy Stored Choice Import (Port of legacy-import.model.ts + Old Swift StoredEnvelope Reader)

/// Records from an older SDK version to import once into the policies session.
@_spi(InthInternal) public struct LegacyConsentImportInput: Sendable, Equatable {
    public struct CategoryEntry: Sendable, Equatable {
        public let value: Bool
        public let confirmedAtMs: Int64

        public init(value: Bool, confirmedAtMs: Int64) {
            self.value = value
            self.confirmedAtMs = confirmedAtMs
        }
    }

    public struct OptOutEntry: Sendable, Equatable {
        public let rights: [String]
        public let recordedAtMs: Int64

        public init(rights: [String], recordedAtMs: Int64) {
            self.rights = rights
            self.recordedAtMs = recordedAtMs
        }
    }

    public let subjectId: String?
    public let externalId: String?
    public let categories: [Policy.Purpose: CategoryEntry]
    public let deniedVendors: [String]
    public let vendorsConfirmedAtMs: Int64
    public let optOut: OptOutEntry?

    public init(
        subjectId: String? = nil,
        externalId: String? = nil,
        categories: [Policy.Purpose: CategoryEntry] = [:],
        deniedVendors: [String] = [],
        vendorsConfirmedAtMs: Int64 = 0,
        optOut: OptOutEntry? = nil
    ) {
        self.subjectId = subjectId
        self.externalId = externalId
        self.categories = categories
        self.deniedVendors = deniedVendors
        self.vendorsConfirmedAtMs = vendorsConfirmedAtMs
        self.optOut = optOut
    }

    public var isEmpty: Bool {
        categories.isEmpty && deniedVendors.isEmpty && optOut == nil
    }
}

@_spi(InthInternal) public struct LegacyImportResult: Equatable, Sendable {
    /// Restrictive acts the mirror applies until the server state answers them.
    public let restrictions: [Policy.Act]
    /// Category grants, kept as `legacy` decisions for the server to confirm.
    public let legacyDecisions: [String: StoredDecisionV4]
    /// Whether anything was imported (so the session calls `/v1/consent/state`).
    public let imported: Bool
}

@_spi(InthInternal) public enum SessionLegacyImport {
    private static let rightActivities: [String: Policy.Activity] = [
        "limit_sensitive": .sensitiveUse,
        "sale": .sale,
        "share": .share,
        "targeted_ads": .targetedAds,
    ]

    /// The old SDK stored an opt-out locally with an empty rights list until the
    /// backend answered, treating an empty list as all three opt-out rights.
    private static let defaultOptOutRights: [String] = [
        "sale",
        "share",
        "targeted_ads",
    ]

    /// Reads the old Swift SDK's stored envelope (`StorageKey.snapshot`) and subject
    /// (`StorageKey.subject`) if present. Tolerates every historical v1 StoredEnvelope shape
    /// (with or without `policyResolution`, `iabConsent`, `noticeDismissal`, retired `optOutDirectives`,
    /// or `explicitChoice` categories). Returns `nil` when nothing readable exists.
    public static func readLegacySwiftStore(_ store: any ConsentStore) -> LegacyConsentImportInput? {
        let subjectData = store.data(for: StorageKey.subject)
        let subjectObj = subjectData.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
        let storedSubjectId = (subjectObj?["id"] as? String).flatMap { SubjectIdentity.isValid($0) ? $0 : nil }

        guard let envelopeData = store.data(for: StorageKey.snapshot),
              let envelopeObj = try? JSONSerialization.jsonObject(with: envelopeData) as? [String: Any],
              (envelopeObj["version"] as? Int) == 1,
              let snapshotObj = envelopeObj["snapshot"] as? [String: Any]
        else {
            if let storedSubjectId {
                return LegacyConsentImportInput(subjectId: storedSubjectId)
            }
            return nil
        }

        let snapshotSubject = snapshotObj["subject"] as? [String: Any]
        let snapSubjectId = (snapshotSubject?["subjectId"] as? String).flatMap { SubjectIdentity.isValid($0) ? $0 : nil }
        let subjectId = snapSubjectId ?? storedSubjectId
        let externalId = snapshotSubject?["externalId"] as? String

        var categories: [Policy.Purpose: LegacyConsentImportInput.CategoryEntry] = [:]
        if let choiceObj = snapshotObj["explicitChoice"] as? [String: Any],
           let catsObj = choiceObj["categories"] as? [String: Any]
        {
            for (rawCat, rawEntry) in catsObj {
                let normalizedCat = rawCat == "measurement" ? "analytics" : rawCat
                guard let purpose = Policy.Purpose(rawValue: normalizedCat),
                      let entryObj = rawEntry as? [String: Any],
                      let value = entryObj["value"] as? Bool
                else { continue }
                if rawCat == "measurement", categories[purpose] != nil { continue }
                let confirmedAt = int64Value(entryObj["confirmedAt"]) ?? 0
                categories[purpose] = LegacyConsentImportInput.CategoryEntry(
                    value: value,
                    confirmedAtMs: confirmedAt
                )
            }
        }

        // Also check opt-out directives / restrictions from historical envelopes if present.
        var optOut: LegacyConsentImportInput.OptOutEntry? = nil
        if let optOutObj = snapshotObj["optOut"] as? [String: Any],
           let rights = optOutObj["rights"] as? [String]
        {
            optOut = LegacyConsentImportInput.OptOutEntry(
                rights: rights,
                recordedAtMs: int64Value(optOutObj["recordedAt"]) ?? 0
            )
        }

        return LegacyConsentImportInput(
            subjectId: subjectId,
            externalId: externalId,
            categories: categories,
            deniedVendors: [],
            vendorsConfirmedAtMs: 0,
            optOut: optOut
        )
    }

    /// One save the old Swift SDK queued and never delivered, as it stored it.
    struct LegacyDelivery: Equatable {
        let actionAt: Int64
        let queuedAt: Int64
        let body: Data
        /// Kept by a reset under `StorageKey.owedLegacyWithdrawals`.
        var keptByReset = false
    }

    /// The `POST /v1/consent/records` bodies the old Swift SDK queued and never delivered,
    /// oldest action first: those in its stored envelope's `pendingSaves` and those under
    /// `StorageKey.pendingSaves`, and the withdrawals a reset kept. `nil` when no place holds a queue.
    static func readLegacyDeliveries(_ store: any ConsentStore) -> [LegacyDelivery]? {
        var found = false
        var entries: [LegacyDelivery] = []
        func collect(_ raw: Any?, keptByReset: Bool = false) {
            guard let list = raw as? [[String: Any]] else { return }
            found = true
            for entry in list {
                guard let encoded = entry["body"] as? String, let body = Data(base64Encoded: encoded) else { continue }
                entries.append(LegacyDelivery(
                    actionAt: int64Value(entry["actionAt"]) ?? 0,
                    queuedAt: int64Value(entry["queuedAt"]) ?? 0,
                    body: body,
                    keptByReset: keptByReset
                ))
            }
        }
        if let data = store.data(for: StorageKey.snapshot),
           let envelope = try? JSONSerialization.jsonObject(with: data) as? [String: Any]
        {
            collect(envelope["pendingSaves"])
        }
        if let data = store.data(for: StorageKey.pendingSaves) {
            found = true
            collect(try? JSONSerialization.jsonObject(with: data))
        }
        if let data = store.data(for: StorageKey.owedLegacyWithdrawals) {
            found = true
            collect(try? JSONSerialization.jsonObject(with: data), keptByReset: true)
        }
        guard found else { return nil }
        return entries.sorted { $0.actionAt == $1.actionAt ? $0.queuedAt < $1.queuedAt : $0.actionAt < $1.actionAt }
    }

    /// Deletes the queue ``readLegacyDeliveries(_:)`` reads and keeps the rest of the
    /// old envelope for the choice import. `kept` goes back where it was read from, for the
    /// next launch to send.
    static func removeLegacyDeliveries(_ store: any ConsentStore, keeping kept: [LegacyDelivery] = []) {
        _ = store.set(encode(kept.filter { !$0.keptByReset }), for: StorageKey.pendingSaves)
        _ = store.set(encode(kept.filter(\.keptByReset)), for: StorageKey.owedLegacyWithdrawals)
        guard let data = store.data(for: StorageKey.snapshot),
              var envelope = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              envelope.removeValue(forKey: "pendingSaves") != nil,
              let rewritten = try? JSONSerialization.data(withJSONObject: envelope)
        else { return }
        _ = store.set(rewritten, for: StorageKey.snapshot)
    }

    /// On a reset, deletes the old Swift SDK's queue with the rest of its stored consent, but
    /// keeps the withdrawals in it under `StorageKey.owedLegacyWithdrawals`: the backend still
    /// needs them, and each names its own subject. Its queued grants go with the reset.
    static func keepOwedWithdrawalsOnReset(_ store: any ConsentStore) {
        let owed = (readLegacyDeliveries(store) ?? []).filter { isLegacyWithdrawal($0.body) }
        _ = store.set(nil, for: StorageKey.pendingSaves)
        _ = store.set(encode(owed), for: StorageKey.owedLegacyWithdrawals)
    }

    private static func encode(_ deliveries: [LegacyDelivery]) -> Data? {
        deliveries.isEmpty ? nil : try? JSONSerialization.data(withJSONObject: deliveries.map {
            ["actionAt": $0.actionAt, "queuedAt": $0.queuedAt, "body": $0.body.base64EncodedString()] as [String: Any]
        })
    }

    /// Whether the backend refuses this body for good, so sending it again is refused again.
    /// The rule `readSaveFailure` in `packages/sdk/core/src/transports/v1/inth-api-save-rejected-error.ts`
    /// applies to the same route: `413`, a `400` whose body names `invalid_request`, and a `409`
    /// whose body names a code a resent save gets again. Any other status (`401`, `403`, `408`,
    /// `425`, `429`, `5xx`) may accept the same body later.
    static func refusesLegacyDeliveryForGood(_ error: SessionRequestError) -> Bool {
        switch error.status {
        case 413: true
        case 400: error.code == "invalid_request"
        case 409: error.code.map(permanentConflictCodes.contains) ?? false
        default: false
        }
    }

    private static let permanentConflictCodes: Set<String> = [
        "conflict", "policy_snapshot_expired", "policy_snapshot_invalid", "policy_snapshot_required", "subject_conflict",
    ]

    /// Whether the old Swift SDK counted this body as a withdrawal it never dropped: its
    /// complete answer grants no optional category, and it is a reject-all or confirms at
    /// least one denial; with a TC String, that string grants nothing either.
    static func isLegacyWithdrawal(_ body: Data) -> Bool {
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

    /// Ports `importV3(records, policy)` from `packages/sdk/core/src/session/legacy-import.model.ts`.
    public static func importRecords(
        _ input: LegacyConsentImportInput,
        policy: Policy.ResolvedPolicy
    ) -> LegacyImportResult {
        var restrictions: [Policy.Act] = []
        var legacyDecisions: [String: StoredDecisionV4] = [:]
        var optedOut: [String: String] = [:]

        for purpose in Policy.Purpose.allCases {
            guard let choice = input.categories[purpose] else { continue }
            let at = iso(choice.confirmedAtMs)
            let requestId = "v3:\(purpose.rawValue)"
            if choice.value {
                let key = StoredStateV4.decisionKey(
                    target: purpose.syntheticOperationKey,
                    purpose: purpose,
                    activity: nil,
                    actor: .subject,
                    scope: .device
                )
                legacyDecisions[key] = StoredDecisionV4(
                    value: true,
                    at: at,
                    requestId: requestId,
                    status: .legacy
                )
            } else {
                restrictions.append(migrationAct(
                    action: .refuse,
                    target: .purposes([purpose]),
                    occurredAt: at,
                    requestId: requestId
                ))
                for right in optOutRightsOf(policy: policy, purpose: purpose) {
                    optedOut[right] = at
                }
            }
        }

        let knownOps = Set(policy.operations.filter { !$0.synthetic }.map(\.key))
        let vendorAt = iso(input.vendorsConfirmedAtMs)
        for vendor in input.deniedVendors where knownOps.contains(vendor) {
            restrictions.append(migrationAct(
                action: .refuse,
                target: .operations([vendor]),
                occurredAt: vendorAt,
                requestId: "v3:vendor:\(vendor)"
            ))
        }

        if let optOut = input.optOut {
            let rights = optOut.rights.isEmpty ? defaultOptOutRights : optOut.rights
            let activities = Set(rights.compactMap { rightActivities[$0] })
            let at = iso(optOut.recordedAtMs)
            for right in policy.rights where right.activities.contains(where: { activities.contains($0) }) {
                optedOut[right.id] = at
            }
        }

        for right in policy.rights {
            if let at = optedOut[right.id] {
                restrictions.append(migrationAct(
                    action: .optOut,
                    target: .right(right.id),
                    occurredAt: at,
                    requestId: "v3:opt-out:\(right.id)"
                ))
            }
        }

        return LegacyImportResult(
            restrictions: restrictions,
            legacyDecisions: legacyDecisions,
            imported: !restrictions.isEmpty || !legacyDecisions.isEmpty
        )
    }

    private static func iso(_ ms: Int64) -> String {
        SessionClock.formatISO(ms)
    }

    private static func migrationAct(
        action: Policy.Action,
        target: Policy.CommandTarget,
        occurredAt: String,
        requestId: String
    ) -> Policy.Act {
        Policy.Act(
            requestId: requestId,
            action: action,
            target: target,
            scope: .device,
            expectedRevision: "pending:none",
            observed: Policy.Observed(
                revisions: Policy.Scoped(device: Policy.rootRevision, knownPerson: Policy.rootRevision),
                pending: []
            ),
            actor: Policy.ActorInfo(type: .system),
            verification: .legacy,
            source: .migration,
            occurredAt: occurredAt
        )
    }

    private static func optOutRightsOf(
        policy: Policy.ResolvedPolicy,
        purpose: Policy.Purpose
    ) -> [String] {
        let declared = Set(policy.operations.filter { !$0.synthetic }.map(\.key))
        let optOutKeys = Set(
            policy.constraints
                .filter { $0.requirement == .optOut && declared.contains($0.operation) }
                .map { "\($0.operation)|\($0.activity.rawValue)" }
        )
        return policy.rights
            .filter { right in
                right.targets.contains { t in
                    t.purpose == purpose && optOutKeys.contains("\(t.operation)|\(t.activity.rawValue)")
                }
            }
            .map(\.id)
    }

    private static func int64Value(_ raw: Any?) -> Int64? {
        if let v = raw as? Int64 { return v }
        if let v = raw as? Int { return Int64(v) }
        if let v = raw as? NSNumber, CFGetTypeID(v) != CFBooleanGetTypeID() { return v.int64Value }
        return nil
    }
}
