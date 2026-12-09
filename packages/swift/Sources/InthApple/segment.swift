#if canImport(InthCore)
import InthCore
#endif
import Foundation

/// Keeps Segment mobile destination consent (`categoryPreferences`) and optional SDK
/// enable state in sync with Inth's per-category permissions.
///
/// Maps each optional Inth category in `categoryMapping` to one or more Segment
/// consent category IDs. By default, each optional category maps to its own name
/// (`analytics`, `marketing`, `functionality`, `experience`). While consent is
/// pending, denied or cancelled, every mapped ID is `false`. If one Segment ID
/// appears under multiple Inth categories, all of them must be granted for that ID
/// to be `true`.
///
/// When `setEnabled` is supplied, Segment is enabled only while at least one mapped
/// category is granted. On grant, `setCategoryPreferences` runs before `setEnabled(true)`
/// so denied destinations stay blocked. On withdrawal to no granted categories,
/// `setEnabled(false)` runs before `setCategoryPreferences` with all `false`. Inth
/// does not link Segment.
///
/// Retain this object for the SDK's lifetime. Calls run synchronously on the caller
/// or native consent notification queue.
public final class SegmentIntegration: @unchecked Sendable {
    /// Default 1:1 mapping from each optional Inth category to its own name.
    public static let defaultCategoryMapping: [OptionalConsentCategory: [String]] = [
        .analytics: ["analytics"],
        .marketing: ["marketing"],
        .functionality: ["functionality"],
        .experience: ["experience"],
    ]

    private struct State: Equatable {
        let preferences: [String: Bool]
        let enabled: Bool
    }

    private let binding: ConsentStateBinding<State>

    /// - Parameters:
    ///   - core: The app's installed native engine.
    ///   - categoryMapping: Maps optional Inth categories to Segment consent category IDs.
    ///   - setCategoryPreferences: Updates Segment's `ConsentCategoryProvider` / `ConsentManager` map.
    ///   - setEnabled: Optional callback setting `analytics.enabled` on the Segment client.
    public init(
        core: ConsentCore,
        categoryMapping: [OptionalConsentCategory: [String]] = SegmentIntegration.defaultCategoryMapping,
        setCategoryPreferences: @escaping @Sendable ([String: Bool]) -> Void,
        setEnabled: (@Sendable (Bool) -> Void)? = nil
    ) {
        let normalized = Self.normalize(categoryMapping)
        let categories = normalized.categories
        let requirements = normalized.requirements
        binding = ConsentStateBinding(
            core: core,
            categories: categories,
            read: { isGranted in
                var preferences: [String: Bool] = [:]
                preferences.reserveCapacity(requirements.count)
                var anyGranted = false
                for (id, required) in requirements {
                    let allowed = required.allSatisfy(isGranted)
                    preferences[id] = allowed
                    if allowed { anyGranted = true }
                }
                return State(preferences: preferences, enabled: anyGranted)
            }
        ) { previous, state, current in
            if state.enabled {
                setCategoryPreferences(current().preferences)
                let now = current()
                if now.enabled {
                    if previous?.enabled != true { setEnabled?(true) }
                } else {
                    setEnabled?(false)
                    setCategoryPreferences(now.preferences)
                }
            } else {
                setEnabled?(false)
                setCategoryPreferences(state.preferences)
            }
        }
    }

    /// Disables Segment (when `setEnabled` is set), marks every mapped category `false`
    /// and unsubscribes. Safe to call repeatedly.
    public func cancel() { binding.cancel() }

    /// Reapplies current consent after Segment is reinitialized or reset.
    /// Does nothing after cancellation.
    public func sync() { binding.sync() }

    deinit { binding.cancel() }

    private static func normalize(
        _ mapping: [OptionalConsentCategory: [String]]
    ) -> (categories: [ConsentCategory], requirements: [(id: String, categories: [ConsentCategory])]) {
        var byId: [String: [ConsentCategory]] = [:]
        var categorySet = Set<ConsentCategory>()
        for (optional, rawIds) in mapping {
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
            return normalize(defaultCategoryMapping)
        }
        let orderedCategories = ConsentCategory.allCases.filter { categorySet.contains($0) }
        let orderedRequirements = byId.keys.sorted().map { ($0, byId[$0] ?? []) }
        return (orderedCategories, orderedRequirements)
    }
}
