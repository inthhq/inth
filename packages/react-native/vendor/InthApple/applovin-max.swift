#if canImport(InthCore)
import InthCore
#endif
import Foundation

/// Keeps AppLovin MAX privacy flags (`ALPrivacySettings.setHasUserConsent` and
/// `ALPrivacySettings.setDoNotSell`) in sync with native consent, opt-out and GPP state.
///
/// `hasUserConsent` is `true` only while `marketing` is granted. `doNotSell` is `true`
/// while `marketing` is pending or denied, whenever an opt-out right or GPC signal is
/// honored (`core.optOutState().honored`), when a GPP string is active alongside GPC,
/// or after cancellation. When allowing ads, `setDoNotSell(false)` runs before
/// `setHasUserConsent(true)`. When restricting, `setHasUserConsent(false)` runs before
/// `setDoNotSell(true)`. Inth does not link AppLovin MAX.
///
/// In the EEA, UK and Switzerland, AppLovin MAX reads `IABTCF_*` keys written by
/// Inth's native core under an IAB TCF policy; `setHasUserConsent` does not replace a
/// TC string where TCF applies. Under a US GPP policy, Inth's native core also writes
/// `IABGPP_*` keys. This helper does not request or set App Tracking Transparency.
///
/// Retain this object for the SDK's lifetime. The initial state is applied before
/// initialization returns. Calls run synchronously on the caller or native consent
/// notification queue.
public final class AppLovinMaxIntegration: @unchecked Sendable {
    private struct State: Equatable {
        let hasUserConsent: Bool
        let doNotSell: Bool
    }

    private let binding: ConsentStateBinding<State>

    /// - Parameters:
    ///   - core: The app's installed native engine.
    ///   - setHasUserConsent: Calls `ALPrivacySettings.setHasUserConsent`.
    ///   - setDoNotSell: Calls `ALPrivacySettings.setDoNotSell`.
    public init(
        core: ConsentCore,
        setHasUserConsent: @escaping @Sendable (Bool) -> Void,
        setDoNotSell: @escaping @Sendable (Bool) -> Void
    ) {
        binding = ConsentStateBinding(
            core: core,
            categories: [.marketing],
            observeSnapshot: true,
            readState: { active, recordGrant in
                guard active else {
                    return State(hasUserConsent: false, doNotSell: true)
                }
                let marketingGranted = core.decision(for: .marketing) == .granted
                if marketingGranted { recordGrant(ConsentCategory.marketing.rawValue) }
                let snapshot = core.snapshot()
                let optOut = core.optOutState()
                let gppGpcOptOut = snapshot.gppString != nil && snapshot.privacySignals.gpc.active
                let doNotSell = !marketingGranted || optOut.honored || gppGpcOptOut
                if !doNotSell { recordGrant("applovin:sell") }
                return State(hasUserConsent: marketingGranted, doNotSell: doNotSell)
            }
        ) { previous, state, current in
            if state.hasUserConsent && !state.doNotSell {
                setDoNotSell(false)
                let now = current()
                if now.hasUserConsent && !now.doNotSell {
                    setHasUserConsent(true)
                } else {
                    if !now.hasUserConsent { setHasUserConsent(false) }
                    if now.doNotSell { setDoNotSell(true) }
                }
            } else if state.hasUserConsent {
                // Marketing granted, but opt-out / GPP requires doNotSell = true.
                setDoNotSell(true)
                let now = current()
                if now.hasUserConsent {
                    if previous?.hasUserConsent != true { setHasUserConsent(true) }
                } else {
                    setHasUserConsent(false)
                }
            } else {
                setHasUserConsent(false)
                setDoNotSell(true)
            }
        }
    }

    /// Sets `hasUserConsent = false`, `doNotSell = true` and unsubscribes.
    /// Safe to call repeatedly.
    public func cancel() { binding.cancel() }

    /// Reapplies current consent after app code changes AppLovin MAX settings.
    /// Does nothing after cancellation.
    public func sync() { binding.sync() }

    deinit { binding.cancel() }
}
