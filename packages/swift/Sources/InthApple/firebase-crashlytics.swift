#if canImport(InthCore)
import InthCore
#endif
import Foundation

/// Keeps Firebase Crashlytics collection in sync with one optional native category.
///
/// ``FirebaseAnalyticsIntegration`` and the `firebaseAnalytics` automatic integration
/// do not gate Crashlytics. Set `FirebaseCrashlyticsCollectionEnabled` to `false` in
/// `Info.plist` before Firebase initializes, then bind this helper with
/// `Crashlytics.crashlytics().setCrashlyticsCollectionEnabled(_:)`. While the category
/// is pending, denied or cancelled, the helper passes `false`. When it is granted, it
/// passes `true`.
///
/// Analytics (`.analytics`) is the default category. Teams that treat basic crash
/// reporting as `necessary` operational diagnostics do not need to gate Crashlytics
/// with this helper. Inth does not link Firebase Crashlytics.
///
/// Retain this object for the SDK's lifetime. Calls run synchronously on the caller
/// or native consent notification queue.
public final class FirebaseCrashlyticsIntegration: @unchecked Sendable {
    private let binding: ConsentStateBinding<Bool>

    /// - Parameters:
    ///   - core: The app's installed native engine.
    ///   - category: The permission controlling Crashlytics collection, defaulting to
    ///     analytics.
    ///   - setCrashlyticsCollectionEnabled: Calls
    ///     `Crashlytics.crashlytics().setCrashlyticsCollectionEnabled(_:)`.
    public init(
        core: ConsentCore,
        category: OptionalConsentCategory = .analytics,
        setCrashlyticsCollectionEnabled: @escaping @Sendable (Bool) -> Void
    ) {
        binding = categoryBinding(core: core, category: category.category) { allowed, stillAllowed in
            setCrashlyticsCollectionEnabled(allowed && stillAllowed())
        }
    }

    /// Disables Crashlytics collection and unsubscribes. Safe to call repeatedly.
    public func cancel() { binding.cancel() }

    /// Reapplies current consent after app code changes Crashlytics settings.
    /// Does nothing after cancellation.
    public func sync() { binding.sync() }

    deinit { binding.cancel() }
}
