import Foundation

/// Resolves IAB GPP sections and string from a policies `ConsentSession`,
/// mirroring `packages/sdk/iab/src/session/create-session-gpp.ts`.
///
/// - When the resolved policy has no `iab-gpp` adapter, returns `nil`.
/// - When both `iab-gpp` and `iab-tcf` adapters apply (and `tcf` is enabled),
///   emits the TCF EU section (ID 2) carrying the live narrowed TC string.
/// - Otherwise, resolves the US state section (or `usnat` fallback) from the
///   territory, policy rights, notices, `session.allows(...)`, and GPC state.
enum SessionGPPResolver {
    enum USApproach: String {
        case state
        case national
    }

    enum USFallback: String {
        case usnat
        case none
    }

    static func hasGppAdapter(_ adapters: [Policy.ResolvedAdapter]) -> Bool {
        adapters.contains { $0.kind == .iabGPP }
    }

    static func resolve(
        session: ConsentSession,
        tcString: String?,
        options: GPPOptions?,
        gpcActive: Bool,
        overrides: ConsentOverrides
    ) -> GPPSignal? {
        guard let view = session.currentView, session.currentStatus != .failed else {
            return nil
        }
        let adapters = view.adapters
        guard let gppAdapter = adapters.first(where: { $0.kind == .iabGPP }) else {
            return nil
        }

        let adapterOpts = gppAdapter.options ?? [:]
        let tcfEnabled = boolOption(adapterOpts["tcf"]) ?? options?.tcf ?? true
        let mspaMode = stringOption(adapterOpts["mspaMode"]).flatMap(GPPMspaMode.init(rawValue:))
            ?? options?.mspaMode
        let usApproach = stringOption(adapterOpts["usApproach"]).flatMap(USApproach.init(rawValue:))
            ?? .state
        let usFallback = stringOption(adapterOpts["usFallback"]).flatMap(USFallback.init(rawValue:))
            ?? .usnat

        if tcfEnabled, SessionTCFAdapter.find(in: adapters) != nil {
            guard let tcString, !tcString.isEmpty else { return nil }
            return GPPSignal(sections: [GPPSection(id: gppTCFEUSectionID, encoded: tcString)])
        }

        guard let definition = resolveUSSection(
            territory: view.resolution.place.territory,
            overrides: overrides,
            approach: usApproach,
            fallback: usFallback
        ) else {
            return nil
        }

        let sessionGpc = gpcActive || isSessionGpcActive(session)
        let core = usSectionValues(
            definition: definition,
            policy: view.policy,
            session: session,
            mspaMode: mspaMode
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
            let country = String(upper[..<dash])
            let region = String(upper[upper.index(after: dash)...])
            return (country.isEmpty ? nil : country, region.isEmpty ? nil : region)
        }
        return (upper, nil)
    }

    static func resolveUSSection(
        territory: String?,
        overrides: ConsentOverrides,
        approach: USApproach = .state,
        fallback: USFallback = .usnat
    ) -> GPPUSSectionDefinition? {
        let parsed = parseTerritory(territory)
        let country = (overrides.country?.uppercased()).flatMap { $0.isEmpty ? nil : $0 } ?? parsed.country
        guard country == "US" else { return nil }

        if approach == .national {
            return .usNational
        }

        let rawRegion = (overrides.region?.uppercased()).flatMap { $0.isEmpty ? nil : $0 } ?? parsed.region
        let stateCode: String?
        if let rawRegion {
            if rawRegion.hasPrefix("US-") {
                stateCode = String(rawRegion.dropFirst(3))
            } else {
                stateCode = rawRegion
            }
        } else {
            stateCode = nil
        }

        if let stateCode, let stateSection = GPPUSSectionDefinition.states[stateCode] {
            return stateSection
        }
        return fallback == .usnat ? .usNational : nil
    }

    // MARK: - Section Field Values

    static func isSessionGpcActive(_ session: ConsentSession) -> Bool {
        if let gateSignals = session.currentGateInput?.input.state.signals,
           gateSignals.contains(where: { $0.signal == .gpc && $0.liftedAt == nil })
        {
            return true
        }
        return session.currentState.signals.contains { $0.signal == .gpc && $0.liftedAt == nil }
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

        let hasNotice = policy.duties.noticeAtCollection == true || !policy.notices.isEmpty
        let covered = mspaMode != nil
        let serviceProvider = mspaMode == .serviceProvider
        let sensitiveNotice = hasRight(.sensitiveUse) ? 1 : 0

        let scalarValues: [String: Int] = [
            "MspaCoveredTransaction": yesNo(covered),
            "MspaOptOutOptionMode": covered ? yesNo(mspaMode == .optOutOption) : 0,
            "MspaServiceProviderMode": covered ? yesNo(serviceProvider) : 0,
            "ProcessingNotice": yesNo(hasNotice),
            "SaleOptOut": serviceProvider ? 0 : yesNo(!session.allows(.sale)),
            "SaleOptOutNotice": serviceProvider ? 0 : yesNo(hasRight(.sale)),
            "SensitiveDataLimitUseNotice": sensitiveNotice,
            "SensitiveDataLimitUseOptOut": hasRight(.sensitiveUse)
                ? yesNo(!session.allows(.sensitiveUse))
                : 0,
            "SensitiveDataOptOutNotice": sensitiveNotice,
            "SensitiveDataProcessingOptOutNotice": sensitiveNotice,
            "SharingNotice": yesNo(hasNotice),
            "SharingOptOut": serviceProvider ? 0 : yesNo(!session.allows(.share)),
            "SharingOptOutNotice": serviceProvider ? 0 : yesNo(hasRight(.share)),
            "TargetedAdvertisingOptOut": serviceProvider ? 0 : yesNo(!session.allows(.targetedAds)),
            "TargetedAdvertisingOptOutNotice": serviceProvider ? 0 : yesNo(hasRight(.targetedAds)),
            "Version": definition.version,
        ]

        var core: [String: [Int]] = [:]
        for field in definition.core {
            if let count = field.count {
                core[field.name] = Array(repeating: 0, count: count)
            } else {
                core[field.name] = [scalarValues[field.name] ?? 0]
            }
        }
        return core
    }

    private static func boolOption(_ value: Policy.Value?) -> Bool? {
        guard case let .bool(b)? = value else { return nil }
        return b
    }

    private static func stringOption(_ value: Policy.Value?) -> String? {
        guard case let .string(s)? = value, !s.isEmpty else { return nil }
        return s
    }
}
