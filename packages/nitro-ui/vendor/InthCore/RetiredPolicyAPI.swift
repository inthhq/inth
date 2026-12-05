import Foundation

// Policies come from the Inth backend on every platform. The in-code policy and the
// bundled policy export were retired, as on Android. These names stay only so a build
// that still uses them fails with a message that says what to do instead.

/// Retired. Policies are resolved by the Inth backend.
@available(*, unavailable, message: "ConsentPolicy is retired: policies are resolved by the Inth backend and never compiled on the device. Remove the in-code policy and keep backendURL set.")
public struct ConsentPolicy {
    @available(*, unavailable, message: "ConsentPolicy is retired: policies are resolved by the Inth backend and never compiled on the device. Remove the in-code policy and keep backendURL set.")
    public init(rules: [PolicyRule]) throws { fatalError("unavailable") }

    @available(*, unavailable, message: "ConsentPolicy is retired: policies are resolved by the Inth backend and never compiled on the device. Remove the in-code policy and keep backendURL set.")
    public init(json: Data) throws { fatalError("unavailable") }
}

/// Retired with ``ConsentPolicy``.
@available(*, unavailable, message: "PolicyRule is retired with ConsentPolicy: policies are resolved by the Inth backend. Remove the in-code policy and keep backendURL set.")
public struct PolicyRule {
    @available(*, unavailable, message: "PolicyRule is retired with ConsentPolicy: policies are resolved by the Inth backend. Remove the in-code policy and keep backendURL set.")
    public init(
        id: String, match: PolicyMatch, model: ConsentModel, prompt: PolicyPrompt,
        categories: [OptionalConsentCategory]? = nil, preselectedCategories: [OptionalConsentCategory] = []
    ) { fatalError("unavailable") }
}

/// Retired with ``ConsentPolicy``.
@available(*, unavailable, message: "PolicyMatch is retired with ConsentPolicy: policies are resolved by the Inth backend. Remove the in-code policy and keep backendURL set.")
public struct PolicyMatch {
    @available(*, unavailable, message: "PolicyMatch is retired with ConsentPolicy: policies are resolved by the Inth backend. Remove the in-code policy and keep backendURL set.")
    public init(
        countries: [String] = [], regionFallbacks: [String] = [], fallback: Bool = false, isDefault: Bool = false
    ) { fatalError("unavailable") }
}

/// Retired. Policies are resolved by the Inth backend.
@available(*, unavailable, message: "BundledPolicyResource is retired: policies are resolved by the Inth backend. Remove the bundled policy file and keep backendURL set. A launch without network starts from the last policy the device fetched.")
public struct BundledPolicyResource {
    @available(*, unavailable, message: "BundledPolicyResource is retired: policies are resolved by the Inth backend. Remove the bundled policy file and keep backendURL set. A launch without network starts from the last policy the device fetched.")
    public init(data: Data, endpoint: String) { fatalError("unavailable") }

    @available(*, unavailable, message: "BundledPolicyResource is retired: policies are resolved by the Inth backend. Remove the bundled policy file and keep backendURL set. A launch without network starts from the last policy the device fetched.")
    public init?(url: URL, endpoint: String) { fatalError("unavailable") }
}
