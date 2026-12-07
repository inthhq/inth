import Foundation

/// Resolves IAB GPP sections and string from a policies `ConsentSession`,
/// mirroring `packages/sdk/iab/src/session/create-session-gpp.ts` and `GppResolver.kt`.
///
/// - GPP is off while the host's ``GPPOptions`` are `nil`, and needs an `iab-gpp` adapter.
/// - A policy with an `iab-tcf` adapter that names a CMP ID gets the TCF EU section
///   (ID 2) carrying the live narrowed TC string, or no section with `tcf` off or no
///   committed string.
/// - Any other policy gets the visitor's US state section, or US National per
///   ``GPPUSApproach`` and ``GPPUSFallback``.
enum SessionGPPResolver {
    static func hasGppAdapter(_ adapters: [Policy.ResolvedAdapter]) -> Bool {
        adapters.contains { $0.kind == .iabGPP }
    }

    /// `findTcfAdapter` on web: an `iab-tcf` adapter whose `cmpId` is a number.
    static func hasTcfAdapter(_ adapters: [Policy.ResolvedAdapter]) -> Bool {
        adapters.contains { adapter in
            guard adapter.kind == .iabTCF, case .number? = adapter.options?["cmpId"] else { return false }
            return true
        }
    }

    static func resolve(
        session: ConsentSession,
        tcString: String?,
        options: GPPOptions?,
        gpcActive: Bool,
        overrides: ConsentOverrides
    ) -> GPPSignal? {
        guard let options, let view = session.currentView, session.currentStatus != .failed else {
            return nil
        }
        let adapters = view.adapters
        guard hasGppAdapter(adapters) else { return nil }

        // An IAB TCF policy's framework is TCF: with `tcf` off it gets no section.
        if hasTcfAdapter(adapters) {
            guard options.tcf, let tcString, !tcString.isEmpty else { return nil }
            return GPPSignal(sections: [GPPSection(id: gppTCFEUSectionID, encoded: tcString)])
        }

        guard let definition = resolveUSSection(
            territory: view.resolution.place.territory,
            overrides: overrides,
            approach: options.usApproach,
            fallback: options.usFallback
        ) else {
            return nil
        }

        let sessionGpc = gpcActive || isSessionGpcActive(session)
        let core = usSectionValues(
            definition: definition,
            policy: view.policy,
            session: session,
            mspaMode: options.mspaMode
        )
        guard let encoded = try? GPPEncoder.encodeUSSection(definition, core: core, gpc: sessionGpc) else {
            return nil
        }
        return GPPSignal(sections: [GPPSection(id: definition.id, encoded: encoded)])
    }

    // MARK: - Territory & Section Selection

    static func parseTerritory(_ territory: String?) -> (country: String?, region: String?) {
        guard let territory, !territory.isEmpty else { return (nil, nil) }
        let upper = territory.uppercased()
        if let dash = upper.firstIndex(of: "-") {
            return (String(upper[..<dash]), String(upper[upper.index(after: dash)...]))
        }
        return (upper, nil)
    }

    /// The US section for a territory such as `US-CA`, or `nil` outside the US. A country
    /// override wins; the territory's region applies only when the override names no other
    /// country. `resolveSessionUSSection` on web.
    static func resolveUSSection(
        territory: String?,
        overrides: ConsentOverrides,
        approach: GPPUSApproach = .state,
        fallback: GPPUSFallback = .usnat
    ) -> GPPUSSectionDefinition? {
        let parsed = parseTerritory(territory)
        let forcedCountry = overrides.country?.uppercased()
        let country = forcedCountry ?? parsed.country
        let fallbackRegion = forcedCountry == nil || forcedCountry == parsed.country ? parsed.region : nil
        var region = (overrides.region ?? fallbackRegion)?.uppercased()
        if let current = region, let country, current.hasPrefix("\(country)-") {
            region = String(current.dropFirst(country.count + 1))
        }
        guard country == "US" else { return nil }
        if approach == .national {
            return .usNational
        }
        if let region, let stateSection = GPPUSSectionDefinition.states[region] {
            return stateSection
        }
        return fallback == .usnat ? .usNational : nil
    }

    // MARK: - Section Field Values

    static func isSessionGpcActive(_ session: ConsentSession) -> Bool {
        if let gateSignals = session.currentGateInput?.input.state.signals,
           gateSignals.contains(where: { $0.signal == .gpc && $0.optedBackInAt == nil })
        {
            return true
        }
        return session.currentState.signals.contains { $0.signal == .gpc && $0.optedBackInAt == nil }
    }

    static func usSectionValues(
        definition: GPPUSSectionDefinition,
        policy: Policy.ResolvedPolicy,
        session: ConsentSession,
        mspaMode: GPPMspaMode?
    ) -> [String: [Int]] {
        func yesNo(_ value: Bool) -> Int { value ? 1 : 2 }
        func hasRight(_ activity: Policy.Activity) -> Bool {
            policy.rights.contains { $0.activities.contains(activity) }
        }

        let hasNotice = policy.settings.noticeAtCollection == true || !policy.notices.isEmpty
        let covered = mspaMode != nil
        let serviceProvider = mspaMode == .serviceProvider
        let sensitiveNotice = hasRight(.sensitiveUse) ? 1 : 0
        let gates = session.currentGates
        func optedOut(_ activity: Policy.Activity) -> Bool {
            isOptedOutOf(session: session, policy: policy, gates: gates, activity: activity)
        }

        let scalarValues: [String: () -> Int] = [
            "MspaCoveredTransaction": { yesNo(covered) },
            "MspaOptOutOptionMode": { covered ? yesNo(mspaMode == .optOutOption) : 0 },
            "MspaServiceProviderMode": { covered ? yesNo(serviceProvider) : 0 },
            "ProcessingNotice": { yesNo(hasNotice) },
            "SaleOptOut": { serviceProvider ? 0 : yesNo(optedOut(.sale)) },
            "SaleOptOutNotice": { serviceProvider ? 0 : yesNo(hasRight(.sale)) },
            "SensitiveDataLimitUseNotice": { sensitiveNotice },
            "SensitiveDataLimitUseOptOut": {
                hasRight(.sensitiveUse) ? yesNo(!session.allows(.sensitiveUse)) : 0
            },
            "SensitiveDataOptOutNotice": { sensitiveNotice },
            "SensitiveDataProcessingOptOutNotice": { sensitiveNotice },
            "SharingNotice": { yesNo(hasNotice) },
            "SharingOptOut": { serviceProvider ? 0 : yesNo(optedOut(.share)) },
            "SharingOptOutNotice": { serviceProvider ? 0 : yesNo(hasRight(.share)) },
            "TargetedAdvertisingOptOut": { serviceProvider ? 0 : yesNo(optedOut(.targetedAds)) },
            "TargetedAdvertisingOptOutNotice": { serviceProvider ? 0 : yesNo(hasRight(.targetedAds)) },
            "Version": { definition.version },
        ]

        var core: [String: [Int]] = [:]
        for field in definition.core {
            if let count = field.count {
                core[field.name] = Array(repeating: 0, count: count)
            } else {
                core[field.name] = [scalarValues[field.name]?() ?? 0]
            }
        }
        return core
    }

    // MARK: - Opt-Outs

    /// The purposes an opt-out falls back to where the policy ties the activity to none:
    /// `US_OPT_OUT_FALLBACK_PURPOSES` on web.
    private static let optOutFallbackPurposes: [Policy.Purpose] = [.analytics, .marketing]

    /// Gate reasons that mean the visitor has not permitted a purpose: `NOT_PERMITTED_REASONS` on web.
    private static let notPermittedReasons: Set<String> = [
        "no-grant",
        "grant-expired",
        "grant-invalidated",
        "objected",
        "migrated-denial",
        "right-exercised",
        "signal-active",
    ]

    /// The visitor used the right over `activity`, a GPC signal the policy honours is on,
    /// or they have not permitted a purpose the policy ties to it. `isOptedOutOf` on web.
    static func isOptedOutOf(
        session: ConsentSession,
        policy: Policy.ResolvedPolicy,
        gates: [String: SessionGateResult],
        activity: Policy.Activity
    ) -> Bool {
        !session.allows(activity)
            || purposesTiedTo(policy, activity: activity).contains { !hasPermitted(policy, gates: gates, purpose: $0) }
    }

    /// The purposes the policy ties to `activity`, else the fallback purposes it has.
    private static func purposesTiedTo(_ policy: Policy.ResolvedPolicy, activity: Policy.Activity) -> [Policy.Purpose] {
        var tied: [Policy.Purpose] = []
        func add(_ purpose: Policy.Purpose) {
            if !tied.contains(purpose) { tied.append(purpose) }
        }
        for operation in policy.operations {
            guard let purpose = operation.purposes.first else { continue }
            if operation.activitiesByPack.values.contains(where: { $0.contains(activity) }) {
                add(purpose)
            }
        }
        for right in policy.rights {
            for target in right.targets where target.activity == activity {
                add(target.purpose)
            }
        }
        if !tied.isEmpty { return tied }
        return optOutFallbackPurposes.filter { purpose in
            policy.operations.contains { $0.purposes.first == purpose }
        }
    }

    private static func withheld(_ gate: SessionGateResult?) -> Bool {
        guard let gate, !gate.open else { return false }
        return gate.reasons.contains { notPermittedReasons.contains($0.kind) }
    }

    /// The purpose's own gate is not withheld, or no operation serving it is.
    private static func hasPermitted(
        _ policy: Policy.ResolvedPolicy,
        gates: [String: SessionGateResult],
        purpose: Policy.Purpose
    ) -> Bool {
        if let own = gates["purpose:\(purpose.rawValue)"] {
            return !withheld(own)
        }
        return !policy.operations.contains { operation in
            operation.purposes.first == purpose && withheld(gates[operation.key])
        }
    }
}
