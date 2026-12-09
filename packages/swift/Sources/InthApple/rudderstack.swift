#if canImport(InthCore)
import InthCore
#endif
import Foundation

/// Per-destination consent state ``RudderStackIntegration`` passes to RudderStack's
/// consent filter (`RudderConsentFilter` / `consentManagement`).
public struct RudderStackConsent: Equatable, Sendable {
    /// Whether each mapped RudderStack consent ID is allowed (`true`) or denied (`false`).
    public let categories: [String: Bool]
    /// Sorted consent IDs currently allowed.
    public let allowedConsentIds: [String]
    /// Sorted consent IDs currently denied.
    public let deniedConsentIds: [String]

    public init(categories: [String: Bool]) {
        self.categories = categories
        var allowed: [String] = []
        var denied: [String] = []
        for key in categories.keys.sorted() {
            if categories[key] == true {
                allowed.append(key)
            } else {
                denied.append(key)
            }
        }
        self.allowedConsentIds = allowed
        self.deniedConsentIds = denied
    }
}

/// Keeps RudderStack mobile opt-out (`putOptOut` / `optOut`) and optional destination
/// consent mapping in sync with Inth consent.
///
/// Without `categoryMapping`, gates `putOptOut` on a single `category` (defaulting to
/// `.analytics`): pending, denied and cancelled states opt out (`true`), and a grant
/// opts in (`false`). With `categoryMapping`, maps each Inth category to one or more
/// RudderStack destination consent IDs and opts out (`putOptOut(true)`) whenever no
/// mapped ID is allowed. When `setConsent` is provided, updates the destination consent
/// map before opting in on grant, and opts out before sending all-denied IDs on full
/// withdrawal. Inth does not link RudderStack.
///
/// Retain this object for the SDK's lifetime. Calls run synchronously on the caller
/// or native consent notification queue.
public final class RudderStackIntegration: @unchecked Sendable {
    private struct State: Equatable {
        let optOut: Bool
        let consent: RudderStackConsent
    }

    private let binding: ConsentStateBinding<State>

    /// - Parameters:
    ///   - core: The app's installed native engine.
    ///   - category: Single optional category controlling opt-out when `categoryMapping` is `nil`. Defaults to `.analytics`.
    ///   - categoryMapping: Optional map from Inth categories to RudderStack consent IDs.
    ///   - putOptOut: Calls RudderStack's opt-out API (`true` stops collection, `false` resumes).
    ///   - setConsent: Optional callback applying destination consent IDs to RudderStack's consent filter.
    public init(
        core: ConsentCore,
        category: OptionalConsentCategory = .analytics,
        categoryMapping: [OptionalConsentCategory: [String]]? = nil,
        putOptOut: @escaping @Sendable (Bool) -> Void,
        setConsent: (@Sendable (RudderStackConsent) -> Void)? = nil
    ) {
        let normalized = Self.normalize(categoryMapping, fallback: category)
        let categories = normalized.categories
        let requirements = normalized.requirements
        binding = ConsentStateBinding(
            core: core,
            categories: categories,
            read: { isGranted in
                var map: [String: Bool] = [:]
                map.reserveCapacity(requirements.count)
                for (id, required) in requirements {
                    map[id] = required.allSatisfy(isGranted)
                }
                let consent = RudderStackConsent(categories: map)
                return State(optOut: consent.allowedConsentIds.isEmpty, consent: consent)
            }
        ) { previous, state, current in
            if !state.optOut {
                setConsent?(current().consent)
                let now = current()
                if !now.optOut {
                    if previous?.optOut != false { putOptOut(false) }
                } else {
                    putOptOut(true)
                    setConsent?(now.consent)
                }
            } else {
                putOptOut(true)
                setConsent?(state.consent)
            }
        }
    }

    /// Opts out, marks every mapped consent ID denied and unsubscribes.
    /// Safe to call repeatedly.
    public func cancel() { binding.cancel() }

    /// Reapplies current consent after RudderStack is reinitialized or reset.
    /// Does nothing after cancellation.
    public func sync() { binding.sync() }

    deinit { binding.cancel() }

    private static func normalize(
        _ mapping: [OptionalConsentCategory: [String]]?,
        fallback: OptionalConsentCategory
    ) -> (categories: [ConsentCategory], requirements: [(id: String, categories: [ConsentCategory])]) {
        let effective = mapping ?? [fallback: [fallback.rawValue]]
        var byId: [String: [ConsentCategory]] = [:]
        var categorySet = Set<ConsentCategory>()
        for (optional, rawIds) in effective {
            let category = optional.category
            for rawId in rawIds {
                let id = rawId.trimmingCharacters(in: .whitespacesAndNewlines)
                guard !id.isEmpty else { continue }
                categorySet.insert(category)
                var list = byId[id] ?? []
                if !list.contains(category) { list.append(category) }
                byId[id] = list
            }
        }
        if byId.isEmpty {
            return ([fallback.category], [(fallback.rawValue, [fallback.category])])
        }
        let orderedCategories = ConsentCategory.allCases.filter { categorySet.contains($0) }
        let orderedRequirements = byId.keys.sorted().map { ($0, byId[$0] ?? []) }
        return (orderedCategories, orderedRequirements)
    }
}
