#if canImport(InthCore)
import InthCore
#endif
import Foundation

/// Keeps TikTok Business SDK tracking, Limited Data Use and optional advertiser
/// tracking in sync with one native category.
///
/// While the category is denied, pending or cancelled, the helper disables tracking
/// (`setTrackingEnabled(false)`), turns off advertiser tracking when provided, and
/// enables Limited Data Use (`setLimitedDataUse(true)`). When granted, it clears
/// Limited Data Use first, enables advertiser tracking when provided, and enables
/// tracking last. Marketing is the default category, as for the web's TikTok Pixel.
/// Inth does not link the TikTok Business SDK.
///
/// Configure `TikTokConfig` with `disableTracking()` (and disable automatic install,
/// launch and retention tracking) before initializing the SDK so nothing fires
/// before this helper connects. App Tracking Transparency stays separate from Inth
/// consent; this helper does not request or set ATT.
///
/// Retain this object for the SDK's lifetime. Calls run synchronously on the caller
/// or native consent notification queue.
public final class TikTokAppEventsIntegration: @unchecked Sendable {
    private let binding: ConsentStateBinding<Bool>

    /// - Parameters:
    ///   - core: The app's installed native engine.
    ///   - category: The permission controlling TikTok, defaulting to marketing.
    ///   - setTrackingEnabled: Enables or disables TikTok tracking (`TikTokBusiness.setTrackingEnabled`).
    ///   - setLimitedDataUse: Turns TikTok Limited Data Use on (`true`) or off (`false`).
    ///   - setAdvertiserTrackingEnabled: Optional callback controlling advertiser tracking / IDFA collection.
    public init(
        core: ConsentCore,
        category: OptionalConsentCategory = .marketing,
        setTrackingEnabled: @escaping @Sendable (Bool) -> Void,
        setLimitedDataUse: @escaping @Sendable (Bool) -> Void,
        setAdvertiserTrackingEnabled: (@Sendable (Bool) -> Void)? = nil
    ) {
        binding = categoryBinding(core: core, category: category.category) { allowed, stillAllowed in
            // Each enabling call checks current state first; a late grant is reapplied.
            if allowed && stillAllowed() {
                setLimitedDataUse(false)
                if stillAllowed() { setAdvertiserTrackingEnabled?(true) }
                if stillAllowed() { setTrackingEnabled(true) }
            } else {
                setTrackingEnabled(false)
                setAdvertiserTrackingEnabled?(false)
                setLimitedDataUse(true)
            }
        }
    }

    /// Disables tracking, turns on Limited Data Use and unsubscribes.
    /// Safe to call repeatedly.
    public func cancel() { binding.cancel() }

    /// Reapplies current consent after app code changes TikTok's settings.
    /// Does nothing after cancellation.
    public func sync() { binding.sync() }

    deinit { binding.cancel() }
}
