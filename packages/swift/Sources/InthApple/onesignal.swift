#if canImport(InthCore)
import InthCore
#endif
import Foundation

/// Keeps OneSignal's privacy consent state in sync with one optional native category.
///
/// Call `OneSignal.setConsentRequired(true)` before `OneSignal.initialize(_:withLaunchOptions:)`
/// so OneSignal holds all network requests and device registration until consent is
/// granted. Pass `OneSignal.setConsentGiven` to `setConsentGiven`. While the category
/// is pending, denied or cancelled, the helper passes `false`. When it is granted, it
/// passes `true`.
///
/// Marketing is the default category; pass `.functionality` when OneSignal delivers
/// strictly transactional or functional notifications. OS notification permission stays
/// separate from consent. Inth does not link OneSignal.
///
/// Retain this object for the SDK's lifetime. Calls run synchronously on the caller
/// or native consent notification queue.
public final class OneSignalIntegration: @unchecked Sendable {
    private let binding: ConsentStateBinding<Bool>

    /// - Parameters:
    ///   - core: The app's installed native engine.
    ///   - category: The permission controlling OneSignal consent, defaulting to marketing.
    ///   - setConsentGiven: Calls `OneSignal.setConsentGiven(_:)`.
    public init(
        core: ConsentCore,
        category: OptionalConsentCategory = .marketing,
        setConsentGiven: @escaping @Sendable (Bool) -> Void
    ) {
        binding = categoryBinding(core: core, category: category.category) { allowed, stillAllowed in
            setConsentGiven(allowed && stillAllowed())
        }
    }

    /// Revokes OneSignal consent and unsubscribes. Safe to call repeatedly.
    public func cancel() { binding.cancel() }

    /// Reapplies current consent after app code resets OneSignal or changes users.
    /// Does nothing after cancellation.
    public func sync() { binding.sync() }

    deinit { binding.cancel() }
}
