import Foundation

// MARK: - Legacy Stored Choice Import (Port of legacy-import.model.ts + Old Swift StoredEnvelope Reader)

/// Records from an older SDK version to import once into the policies session.
public struct LegacyConsentImportInput: Sendable, Equatable {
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

public struct LegacyImportResult: Equatable, Sendable {
    /// Restrictive acts the mirror applies until the server state answers them.
    public let restrictions: [Policy.Act]
    /// Category grants, kept as `legacy` decisions for the server to confirm.
    public let legacyDecisions: [String: StoredDecisionV4]
    /// Whether anything was imported (so the session calls `/v1/consent/state`).
    public let imported: Bool
}

public enum SessionLegacyImport {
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
                guard let purpose = Policy.Purpose(rawValue: rawCat),
                      let entryObj = rawEntry as? [String: Any],
                      let value = entryObj["value"] as? Bool
                else { continue }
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
