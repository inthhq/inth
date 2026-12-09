#if canImport(InthCore)
import InthCore
#endif
import Foundation

/// Gates RevenueCat device identifier collection and ad attribution attributes on one
/// optional native category while leaving core purchases ungated.
///
/// Configure RevenueCat and keep purchases, entitlements and restore flows running as
/// `necessary`. Call `Purchases.shared.attribution.collectDeviceIdentifiers()` (and
/// any attribution partner IDs your app forwards) inside `collectDeviceIdentifiers`,
/// and clear those subscriber attributes (such as `$idfa` and `$idfv` set to `""` via
/// `Purchases.shared.attribution.setAttributes`) inside `clearDeviceIdentifiers`.
///
/// While the category is denied or pending, the helper calls `clearDeviceIdentifiers`.
/// When it is granted, it calls `collectDeviceIdentifiers`. Marketing is the default
/// category; pass `.analytics` when device identifiers are used only for analytics.
/// After `Purchases.shared.logIn` or `logOut`, call ``sync()`` to reapply current
/// consent on the active customer. Inth does not link RevenueCat.
///
/// Retain this object for the SDK's lifetime. Calls run synchronously on the caller
/// or native consent notification queue. It does not request ATT.
public final class RevenueCatIntegration: @unchecked Sendable {
    private let binding: ConsentStateBinding<Bool>

    /// - Parameters:
    ///   - core: The app's installed native engine.
    ///   - category: The permission controlling device identifiers and attribution,
    ///     defaulting to marketing.
    ///   - collectDeviceIdentifiers: Collects device identifiers (and optional
    ///     attribution attributes) on the configured `Purchases` instance.
    ///   - clearDeviceIdentifiers: Clears device identifier and attribution subscriber
    ///     attributes on the same `Purchases` instance.
    public init(
        core: ConsentCore,
        category: OptionalConsentCategory = .marketing,
        collectDeviceIdentifiers: @escaping @Sendable () -> Void,
        clearDeviceIdentifiers: @escaping @Sendable () -> Void
    ) {
        binding = captureBinding(
            core: core,
            category: category.category,
            on: collectDeviceIdentifiers,
            off: clearDeviceIdentifiers
        )
    }

    /// Clears device identifiers and unsubscribes. Safe to call repeatedly.
    public func cancel() { binding.cancel() }

    /// Reapplies current consent, for example after `Purchases.shared.logIn` or `logOut`.
    /// Does nothing after cancellation.
    public func sync() { binding.sync() }

    deinit { binding.cancel() }
}
