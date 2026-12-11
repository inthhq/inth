import Foundation

// MARK: - Policy `iab-tcf` Adapter Options

struct SessionAdditionalConsentConfig: Equatable, Sendable {
    let providers: [Int]
    let url: String?
}

/// Resolved `iab-tcf` adapter entry extracted from `Policy.ResolvedAdapter`.
struct SessionTCFAdapter: Equatable, Sendable {
    let cmpId: Int?
    let cmpVersion: Int?
    let publisherCountryCode: String?
    let consentScreen: Int?
    let consentLanguage: String?
    let numCustomPurposes: Int?
    let vendors: [Int]?
    let publisherRestrictions: [IABPublisherRestriction]?
    let additionalConsent: SessionAdditionalConsentConfig?
    let gvlUrl: String?

    /// Extracts the `iab-tcf` adapter from a resolved policy's adapters, or `nil` when absent.
    static func find(in adapters: [Policy.ResolvedAdapter]) -> SessionTCFAdapter? {
        guard let entry = adapters.first(where: { $0.kind == .iabTCF }) else {
            return nil
        }
        let opts = entry.options ?? [:]
        return SessionTCFAdapter(
            cmpId: intValue(opts["cmpId"]),
            cmpVersion: intValue(opts["cmpVersion"]),
            publisherCountryCode: twoLetterCode(opts["publisherCountryCode"]),
            consentScreen: intValue(opts["consentScreen"]),
            consentLanguage: twoLetterCode(opts["consentLanguage"]),
            numCustomPurposes: intValue(opts["numCustomPurposes"]),
            vendors: intArray(opts["vendors"]),
            publisherRestrictions: parseRestrictions(opts["publisherRestrictions"]),
            additionalConsent: parseAdditionalConsent(opts["additionalConsent"]),
            gvlUrl: stringValue(opts["gvlUrl"])
        )
    }

    /// Merges policy adapter options with fallback `CoreConfig.iab` settings.
    /// Returns `nil` when no valid CMP ID (2...4095) is available.
    func resolveConfiguration(
        fallback: IABConfiguration?,
        wordingLanguage: String?
    ) -> IABConfiguration? {
        let resolvedCmpId = cmpId ?? fallback?.cmpId
        guard let resolvedCmpId, (2 ... 4095).contains(resolvedCmpId) else {
            return nil
        }
        let resolvedCmpVersion = cmpVersion ?? fallback?.cmpVersion ?? 1
        guard (0 ... 4095).contains(resolvedCmpVersion) else {
            return nil
        }
        let resolvedCountry = publisherCountryCode ?? fallback?.publisherCountryCode ?? "US"
        let resolvedScreen = consentScreen ?? fallback?.consentScreen ?? 1
        let resolvedLanguage = consentLanguage
            ?? fallback?.consentLanguage
            ?? SessionIAB.consentLanguage(from: wordingLanguage)
        let resolvedCustomPurposes = numCustomPurposes ?? fallback?.numCustomPurposes ?? 0
        let resolvedRestrictions = publisherRestrictions ?? fallback?.publisherRestrictions ?? []
        return IABConfiguration(
            cmpId: resolvedCmpId,
            cmpVersion: resolvedCmpVersion,
            publisherCountryCode: resolvedCountry,
            consentScreen: resolvedScreen,
            consentLanguage: resolvedLanguage,
            numCustomPurposes: resolvedCustomPurposes,
            publisherRestrictions: resolvedRestrictions
        )
    }

    /// Resolves the vendor allowlist from adapter options, falling back to `CoreConfig.vendors`.
    func resolveVendors(fallback: [Int]?) -> [Int]? {
        if let vendors { return vendors }
        return fallback
    }

    // MARK: - Policy.Value Parsing Helpers

    private static func intValue(_ value: Policy.Value?) -> Int? {
        guard case let .number(d)? = value, d.isFinite, d.rounded() == d,
              d >= Double(Int.min), d <= Double(Int.max)
        else { return nil }
        return Int(d)
    }

    private static func stringValue(_ value: Policy.Value?) -> String? {
        guard case let .string(s)? = value, !s.isEmpty else { return nil }
        return s
    }

    private static func twoLetterCode(_ value: Policy.Value?) -> String? {
        guard let raw = stringValue(value) else { return nil }
        let upper = raw.uppercased()
        guard upper.utf8.count == 2, upper.utf8.allSatisfy({ (65 ... 90).contains($0) }) else {
            return nil
        }
        return upper
    }

    private static func intArray(_ value: Policy.Value?) -> [Int]? {
        guard case let .array(items)? = value else { return nil }
        var out: [Int] = []
        out.reserveCapacity(items.count)
        for item in items {
            guard let n = intValue(item) else { return nil }
            out.append(n)
        }
        return out
    }

    private static func parseRestrictions(_ value: Policy.Value?) -> [IABPublisherRestriction]? {
        guard case let .array(items)? = value else { return nil }
        var out: [IABPublisherRestriction] = []
        for item in items {
            guard case let .object(obj) = item,
                  let purposeId = intValue(obj["purposeId"]),
                  let type = intValue(obj["restrictionType"]) ?? intValue(obj["type"]),
                  let vendorIds = intArray(obj["vendorIds"])
            else { continue }
            out.append(IABPublisherRestriction(purposeId: purposeId, type: type, vendorIds: vendorIds))
        }
        return out
    }

    private static func parseAdditionalConsent(_ value: Policy.Value?) -> SessionAdditionalConsentConfig? {
        guard case let .object(obj)? = value,
              let providers = intArray(obj["providers"])
        else { return nil }
        return SessionAdditionalConsentConfig(
            providers: providers,
            url: stringValue(obj["url"])
        )
    }
}

// MARK: - Session IAB Category Mapping, Narrowing & Gate Evaluation

enum SessionIAB {
    enum Blanket {
        case accept
        case reject
    }

    /// Maps each Inth purpose to its IAB TCF purpose IDs (`TCF_PURPOSE_CATEGORIES` on web).
    static let tcfPurposeCategories: [Policy.Purpose: [Int]] = [
        .necessary: [1],
        .marketing: [2, 3, 4],
        .experience: [5, 6],
        .analytics: [7, 8, 9],
        .functionality: [10, 11],
    ]

    /// Reverse lookup from TCF purpose ID (1...11) to Inth purpose.
    static func categoryForTcfPurpose(_ purposeId: Int) -> Policy.Purpose? {
        switch purposeId {
        case 1: return .necessary
        case 2, 3, 4: return .marketing
        case 5, 6: return .experience
        case 7, 8, 9: return .analytics
        case 10, 11: return .functionality
        default: return nil
        }
    }

    /// Derives Inth category grants from TCF purpose consents alone.
    /// A category is granted only when every TCF purpose mapped to it is consented.
    /// Legitimate interest grants nothing in the engine.
    static func tcfPurposesToCategories(_ purposeConsents: Set<Int>) -> [Policy.Purpose: Bool] {
        var result: [Policy.Purpose: Bool] = [:]
        for (purpose, ids) in tcfPurposeCategories {
            result[purpose] = ids.allSatisfy { purposeConsents.contains($0) }
        }
        return result
    }

    /// Builds the `session.save(draft:)` pairs from resolved Inth category choices,
    /// matching `buildSessionDraftFromPurposes` (with operation-switch fallback).
    static func buildSessionDraft(
        envelope: Policy.Envelope?,
        categories: [Policy.Purpose: Bool]
    ) -> [(id: String, value: Bool)] {
        guard let envelope else { return [] }
        var draft: [(id: String, value: Bool)] = []
        var handledPurposes = Set<Policy.Purpose>()

        for control in envelope.controls {
            if case let .purposeSwitch(purposes, _, _) = control.payload,
               !SessionCommands.isDisabled(control),
               let purpose = purposes.first,
               let value = categories[purpose]
            {
                draft.append((control.id, value))
                handledPurposes.insert(purpose)
            }
        }

        for control in envelope.controls {
            if case let .operationSwitch(_, _, _, purposes, _, _, _, disabled, _) = control.payload,
               !disabled
            {
                let unhandled = purposes.filter { !handledPurposes.contains($0) }
                let matchedValues = unhandled.compactMap { categories[$0] }
                if !matchedValues.isEmpty {
                    draft.append((control.id, matchedValues.allSatisfy { $0 }))
                }
            }
        }

        return draft
    }

    /// Resolves the two-letter uppercase consent language from session wording language.
    static func consentLanguage(from raw: String?) -> String {
        guard let raw, raw.count >= 2 else { return "EN" }
        let two = String(raw.prefix(2)).uppercased()
        guard two.utf8.count == 2, two.utf8.allSatisfy({ (65 ... 90).contains($0) }) else {
            return "EN"
        }
        return two
    }

    /// Whether the Inth category gate backing `purposeId` is open in `gates`.
    /// Mirrors `isCategoryGateOpen` in `narrow-tc-data.model.ts`.
    static func isCategoryGateOpen(
        gates: [String: SessionGateResult],
        purposeId: Int,
        policy: Policy.ResolvedPolicy?
    ) -> Bool {
        guard let category = categoryForTcfPurpose(purposeId) else {
            return false
        }
        if let direct = gates["purpose:\(category.rawValue)"] {
            if direct.open { return true }
        } else if category == .necessary {
            // Strictly necessary is exempt and commonly omitted from `policy.operations`;
            // it stays open unless the policy explicitly puts a closed gate on it.
            return true
        }
        if let policy,
           PolicyGateEngine.grantGranularity(policy, purpose: category) == .operation
        {
            let siteOps = policy.operations.filter { !$0.synthetic && $0.purposes.contains(category) }
            if !siteOps.isEmpty && siteOps.allSatisfy({ gates[$0.key]?.open == true }) {
                return true
            }
        }
        return false
    }

    /// Reasons a normal subject consent grant cannot overcome. A save grants no separate
    /// consent (a missing grant tied to an activity) and delivers no notice at collection,
    /// which is a persistent link. An expired or invalidated grant names no activity, so the
    /// consents on `key` a save cannot give, a separate one or a guardian's, are checked in
    /// `state` at `at`: one that no longer stands keeps the gate closed.
    private static func isHardBlocked(
        _ key: String,
        _ gate: SessionGateResult?,
        policy: Policy.ResolvedPolicy?,
        state: Policy.SessionState,
        at: String
    ) -> Bool {
        guard let gate else { return false }
        return gate.reasons.contains { reason in
            switch reason {
            case .policyPending:
                return true
            case let .engine(engineReason):
                switch engineReason {
                case .prohibited, .rightExercised, .signalActive, .objected, .unsupportedSemantics:
                    return true
                case let .noGrant(_, grantBy, activity):
                    return grantBy == .guardian || activity != nil
                case let .noticeUndelivered(notice):
                    return notice == Policy.noticeAtCollectionID
                        || policy?.notices.contains { $0.id == notice && $0.placement == .persistentLink } == true
                case let .grantExpired(purpose, _), let .grantInvalidated(purpose, _):
                    return lapsedBeyondSave(key, purpose: purpose, policy: policy, state: state, at: at)
                default:
                    return false
                }
            }
        }
    }

    /// Whether a consent on `key` for `purpose` that a save cannot give, a separate consent or a
    /// guardian's, no longer stands.
    private static func lapsedBeyondSave(
        _ key: String,
        purpose: Policy.Purpose,
        policy: Policy.ResolvedPolicy?,
        state: Policy.SessionState,
        at: String
    ) -> Bool {
        guard let policy, let op = policy.operations.first(where: { $0.key == key }) else { return false }
        let input = Policy.GateInput(policy: policy, state: state, delivered: Policy.Deliveries(), at: at)
        return (policy.index.constraintsByOperation[key] ?? []).contains { constraint in
            constraint.purpose == purpose
                && constraint.requirement == .consent
                && (constraint.grantBy == .guardian || constraint.separate)
                && PolicyGateEngine.consentLapsed(input, op: op, constraint: constraint)
        }
    }

    /// Predicts post-save gates before encoding the TC string so purposes whose category
    /// gate will remain closed are narrowed out before the adapter record is sent.
    static func predictPostSaveGates(
        session: ConsentSession,
        blanket: Blanket?,
        customDraft: [(id: String, value: Bool)]
    ) -> [String: SessionGateResult] {
        var predicted = session.currentGates
        let policy = session.currentPolicy
        let env = session.currentEnvelope
        let state = session.currentState
        let at = session.clock.now()

        func mark(_ key: String, open: Bool) {
            if open, isHardBlocked(key, predicted[key], policy: policy, state: state, at: at) {
                return
            }
            predicted[key] = SessionGateResult(open: open, reasons: [], nextChangeAt: nil)
        }

        if blanket == .accept,
           let acceptControl = env?.controls.first(where: { $0.kind == .acceptAll }),
           case let .acceptAll(_, grants) = acceptControl.payload
        {
            for q in grants.purposes ?? [] { mark("purpose:\(q.rawValue)", open: true) }
            for op in grants.operations ?? [] { mark(op, open: true) }
            return predicted
        }

        if blanket == .reject,
           let rejectControl = env?.controls.first(where: { $0.kind == .rejectAll }),
           case let .rejectAll(_, refuses) = rejectControl.payload
        {
            for q in refuses.purposes ?? [] { mark("purpose:\(q.rawValue)", open: false) }
            for op in refuses.operations ?? [] { mark(op, open: false) }
            return predicted
        }

        for (id, value) in customDraft {
            if let control = env?.controls.first(where: { $0.id == id }) {
                switch control.payload {
                case let .purposeSwitch(purposes, _, _):
                    for q in purposes {
                        mark("purpose:\(q.rawValue)", open: value)
                        if let policy,
                           PolicyGateEngine.grantGranularity(policy, purpose: q) == .operation
                        {
                            for op in policy.operations where !op.synthetic && op.purposes.contains(q) {
                                mark(op.key, open: value)
                            }
                        }
                    }
                case let .operationSwitch(_, opKey, _, _, _, _, _, _, _):
                    mark(opKey, open: value)
                default:
                    mark(id, open: value)
                }
            } else {
                mark(id, open: value)
            }
        }

        return predicted
    }

    /// Removes any consented TCF purpose whose Inth category gate is closed.
    /// Also clears `adTechProviderConsents` if purposes 1, 3, 4 are no longer all consented.
    static func narrowChoices(
        _ choices: IABChoices,
        gates: [String: SessionGateResult],
        policy: Policy.ResolvedPolicy?
    ) -> (choices: IABChoices, narrowed: Bool) {
        var next = choices
        var narrowed = false
        let kept = choices.purposeConsents.filter { purposeId in
            let allowed = isCategoryGateOpen(gates: gates, purposeId: purposeId, policy: policy)
            if !allowed { narrowed = true }
            return allowed
        }
        if narrowed {
            next.purposeConsents = kept
            if !GlobalVendorList.adTechProviderPurposeIds.isSubset(of: Set(kept)),
               next.adTechProviderConsents != nil
            {
                next.adTechProviderConsents = []
            }
        }
        return (next, narrowed)
    }

    struct Objections: Codable {
        let scope: String
        let purposes: [Int]
        let vendors: [Int]
    }

    /// Restores a stored `iab-tcf` adapter record from `state.adapters`, narrows it
    /// against the session's current gates, and re-encodes the TC string if narrowed.
    static func restoreAndNarrow(
        record: Policy.StoredAdapterRecord,
        configuration: IABConfiguration,
        gvl: GlobalVendorList,
        gates: [String: SessionGateResult],
        policy: Policy.ResolvedPolicy?,
        subjectId: String,
        externalId: String?,
        fingerprint: String,
        additionalConsentList: AdditionalConsentList?,
        listedAdTechProviders: Set<Int>,
        customVendors: [IABCustomVendor],
        previous: IABCommittedConsent?,
        savedObjections: Objections? = nil
    ) -> IABCommittedConsent? {
        guard case let .decoded(tc) = TcStringWireReader.read(record.output) else {
            return nil
        }
        // Other publisher restrictions change what the person agreed to: ask again, as the web
        // resets on `restrictionsChanged`.
        guard sameListedRestrictions(tc.publisherRestrictions, configuration.publisherRestrictions, gvl: gvl) else {
            return nil
        }

        // A provider the policy or Google's list no longer names keeps no grant.
        let storedAc = AdditionalConsent.prune(record.nativeInput, listed: listedAdTechProviders)
        let decodedAc = storedAc.flatMap(AdditionalConsent.decode)
        let sameAsPrevious = previous?.tcString == record.output
            && previous?.subjectId == subjectId && previous?.externalId == externalId

        var rawChoices = IABChoices()
        rawChoices.purposeConsents = tc.purposeConsents.ids.sorted()
        rawChoices.purposeLegitimateInterests = tc.purposeLegitimateInterests.ids.sorted()
        rawChoices.vendorConsents = tc.vendorConsents.ids.sorted()
        rawChoices.vendorLegitimateInterests = tc.vendorLegitimateInterests.ids.sorted()
        rawChoices.specialFeatureOptIns = tc.specialFeatureOptIns.ids.sorted()
        rawChoices.publisherConsents = tc.publisherSection?.publisherConsents.ids.sorted() ?? []
        rawChoices.publisherLegitimateInterests = tc.publisherSection?.publisherLegitimateInterests.ids.sorted() ?? []
        rawChoices.publisherCustomConsents = tc.publisherSection?.publisherCustomConsents.ids.sorted() ?? []
        rawChoices.publisherCustomLegitimateInterests = tc.publisherSection?.publisherCustomLegitimateInterests.ids.sorted() ?? []
        if let decodedAc {
            rawChoices.adTechProviderConsents = decodedAc.consented
        } else if additionalConsentList?.providers.isEmpty == false {
            rawChoices.adTechProviderConsents = []
        }
        if sameAsPrevious, let previous {
            rawChoices.purposeObjections = previous.choices.purposeObjections
            rawChoices.vendorObjections = previous.choices.vendorObjections
            rawChoices.customVendorConsents = previous.choices.customVendorConsents
            rawChoices.customVendorLegitimateInterests = previous.choices.customVendorLegitimateInterests
            rawChoices = rawChoices.keepingCustomVendors(customVendors)
        } else if let savedObjections {
            rawChoices.purposeObjections = savedObjections.purposes
            rawChoices.vendorObjections = savedObjections.vendors
        }

        let narrowedResult = narrowChoices(rawChoices, gates: gates, policy: policy)
        let finalChoices = narrowedResult.choices
        let finalAddtl = AdditionalConsent.narrow(
            storedAc,
            purposeConsents: Set(finalChoices.purposeConsents)
        )

        let effectiveRestrictions = configuration.publisherRestrictions
        let effectiveConfig = IABConfiguration(
            cmpId: configuration.cmpId,
            cmpVersion: configuration.cmpVersion,
            publisherCountryCode: configuration.publisherCountryCode,
            consentScreen: configuration.consentScreen,
            consentLanguage: configuration.consentLanguage,
            numCustomPurposes: max(configuration.numCustomPurposes, tc.publisherSection?.numCustomPurposes ?? 0),
            publisherRestrictions: effectiveRestrictions
        )

        // CMP settings that moved since the save: the same choices, encoded under the new ones.
        let settingsChanged = tc.cmpId != effectiveConfig.cmpId
            || tc.cmpVersion != effectiveConfig.cmpVersion
            || tc.consentScreen != effectiveConfig.consentScreen
            || tc.consentLanguage.uppercased() != effectiveConfig.consentLanguage.uppercased()
            || tc.publisherCountryCode.uppercased() != effectiveConfig.publisherCountryCode.uppercased()
        let finalTcString: String
        // The versions of the list the TC string is encoded with: the saved ones, or the current
        // list's once it is encoded again.
        var vendorListVersion = tc.vendorListVersion
        var policyVersion = tc.tcfPolicyVersion
        if !narrowedResult.narrowed && !settingsChanged {
            finalTcString = record.output
        } else {
            guard let reencoded = encodeTCString(
                choices: finalChoices,
                configuration: effectiveConfig,
                gvl: gvl,
                created: tc.created,
                lastUpdated: tc.lastUpdated
            ) else {
                return nil
            }
            finalTcString = reencoded
            let list = TcVendorList(gvl: gvl)
            vendorListVersion = list.vendorListVersion
            policyVersion = list.tcfPolicyVersion
        }

        let createdAt = Int64((tc.created.timeIntervalSince1970 * 1_000).rounded())
        let actionAt = Int64((tc.lastUpdated.timeIntervalSince1970 * 1_000).rounded())
        let disclosureID = try? IABAuthority.disclosureID(gvl)

        return IABCommittedConsent(
            configuration: effectiveConfig,
            choices: finalChoices,
            subjectId: subjectId,
            externalId: externalId,
            fingerprint: fingerprint,
            vendorListVersion: vendorListVersion,
            policyVersion: policyVersion,
            consentVersion: max(1, previous?.consentVersion ?? 1),
            createdAt: createdAt,
            actionAt: actionAt,
            tcString: finalTcString,
            disclosureID: disclosureID,
            addtlConsent: finalAddtl,
            adTechProvidersID: additionalConsentList?.providers.isEmpty == false ? additionalConsentList?.disclosureID : nil
        )
    }

    /// Whether `record` was saved under publisher restrictions other than `configuration`'s, so
    /// ``restoreAndNarrow(record:configuration:gvl:gates:policy:subjectId:externalId:fingerprint:additionalConsentList:listedAdTechProviders:customVendors:previous:savedObjections:)``
    /// drops it and the person is asked again: the web's `restrictionsChanged`.
    static func restrictionsChanged(
        _ record: Policy.StoredAdapterRecord,
        configuration: IABConfiguration,
        gvl: GlobalVendorList
    ) -> Bool {
        guard case let .decoded(tc) = TcStringWireReader.read(record.output) else { return false }
        return !sameListedRestrictions(tc.publisherRestrictions, configuration.publisherRestrictions, gvl: gvl)
    }

    /// Whether `saved` and `current` restrict the vendors `gvl` lists alike, in any order: the
    /// web's `sameListedRestrictions`.
    static func sameListedRestrictions(
        _ saved: [TcPublisherRestriction],
        _ current: [IABPublisherRestriction],
        gvl: GlobalVendorList
    ) -> Bool {
        struct Entry: Hashable { let purpose: Int; let type: Int; let vendor: Int }
        let before = Set(saved.flatMap { r in
            r.vendorIds.filter { gvl.vendors[$0] != nil }
                .map { Entry(purpose: r.purposeId, type: r.restrictionType.rawValue, vendor: $0) }
        })
        let after = Set(current.flatMap { r in
            r.vendorIds.filter { gvl.vendors[$0] != nil }.map { Entry(purpose: r.purposeId, type: r.type, vendor: $0) }
        })
        return before == after
    }

    /// Re-encodes `choices` with `TcStringEncoder` preserving explicit timestamps (used for narrowing).
    static func encodeTCString(
        choices: IABChoices,
        configuration c: IABConfiguration,
        gvl: GlobalVendorList,
        created: Date,
        lastUpdated: Date
    ) -> String? {
        let activeVendorIds = Set(gvl.vendors.values.filter { !$0.isDeleted }.map(\.id))
        var model = TcConsentModel(
            created: created,
            lastUpdated: lastUpdated,
            cmpId: c.cmpId,
            cmpVersion: c.cmpVersion,
            consentScreen: c.consentScreen,
            consentLanguage: c.consentLanguage,
            publisherCountryCode: c.publisherCountryCode,
            isServiceSpecific: true
        )
        model.purposeConsents = Set(choices.purposeConsents)
        model.purposeLegitimateInterests = Set(choices.purposeLegitimateInterests)
        model.vendorConsents = Set(choices.vendorConsents)
        model.vendorLegitimateInterests = Set(choices.vendorLegitimateInterests)
        model.specialFeatureOptIns = Set(choices.specialFeatureOptIns)
        model.vendorsDisclosed = activeVendorIds
        model.publisherConsents = Set(choices.publisherConsents)
        model.publisherLegitimateInterests = Set(choices.publisherLegitimateInterests)
        model.numCustomPurposes = c.numCustomPurposes
        model.publisherCustomConsents = Set(choices.publisherCustomConsents)
        model.publisherCustomLegitimateInterests = Set(choices.publisherCustomLegitimateInterests)

        var groups: [IABPublisherRestriction] = []
        for restriction in c.publisherRestrictions {
            if let index = groups.firstIndex(where: {
                $0.purposeId == restriction.purposeId && $0.type == restriction.type
            }) {
                groups[index].vendorIds += restriction.vendorIds
            } else {
                groups.append(restriction)
            }
        }
        model.publisherRestrictions = groups.compactMap { restriction in
            guard let type = TcRestrictionType(rawValue: restriction.type) else { return nil }
            var runs: [TcIDRun] = []
            for id in Set(restriction.vendorIds).sorted() {
                if let last = runs.last, id == last.end + 1 {
                    runs[runs.count - 1] = TcIDRun(start: last.start, end: id, isRange: true)
                } else {
                    runs.append(TcIDRun(start: id, end: id, isRange: false))
                }
            }
            return TcPublisherRestriction(
                purposeId: restriction.purposeId,
                restrictionType: type,
                entries: runs
            )
        }

        let list = TcVendorList(gvl: gvl)
        guard let shaped = try? TcStringEncoder.shape(
            model,
            vendorList: TcVendorList(
                language: c.consentLanguage,
                vendorListVersion: list.vendorListVersion,
                tcfPolicyVersion: list.tcfPolicyVersion,
                vendors: list.vendors
            )
        ) else {
            return nil
        }
        guard case let .encoded(tcString) = TcStringEncoder.encode(shaped) else {
            return nil
        }
        return tcString
    }

    /// Evaluates the TCF vendor check at the gate:
    /// - The vendor must be active in `gvl` and disclosed under `basis` after publisher restrictions.
    /// - For `.consent`, the session's Inth category gate for `purposeId` must be open.
    /// - The confirmed purpose & vendor signals must be granted (and not objected to for LI).
    static func evaluateVendorAllowed(
        vendorId: Int,
        purposeId: Int,
        basis: IABLegalBasis,
        consent: IABCommittedConsent,
        gvl: GlobalVendorList,
        gates: [String: SessionGateResult],
        policy: Policy.ResolvedPolicy?
    ) -> Bool {
        if basis == .consent, !isCategoryGateOpen(gates: gates, purposeId: purposeId, policy: policy) {
            return false
        }
        return consent.allows(vendorId: vendorId, purposeId: purposeId, basis: basis, gvl: gvl)
    }

    /// Whole days rounded up from `policy.settings.consentMax`, or `nil` when unset.
    static func consentMaxDays(from policy: Policy.ResolvedPolicy?, nowMs: Int64) -> Int? {
        guard let periods = policy?.settings.consentMax, !periods.isEmpty else { return nil }
        let at = SessionClock.formatISO(nowMs)
        guard let deadlineISO = try? PolicyCalendar.earliestDeadline(at, periods),
              let deadlineMs = SessionClock.parseISO(deadlineISO),
              deadlineMs > nowMs
        else {
            return nil
        }
        return IABPresentation.days(ms: deadlineMs - nowMs)
    }
}
