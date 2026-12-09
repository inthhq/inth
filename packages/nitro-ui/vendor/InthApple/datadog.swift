#if canImport(InthCore)
import InthCore
#endif
import Foundation

/// The Datadog SDK tracking consent value ``DatadogIntegration`` sets.
/// Map each case to Datadog's `TrackingConsent` (`.granted`, `.notGranted`, `.pending`).
public enum DatadogTrackingConsent: String, Sendable, Equatable {
    /// The category is granted: Datadog sends buffered and new events.
    case granted
    /// The category is denied or the helper was cancelled: Datadog drops events.
    case notGranted
    /// The policy has not resolved yet: Datadog buffers events until a decision arrives.
    case pending

    init(_ decision: ConsentDecision) {
        switch decision {
        case .granted: self = .granted
        case .denied: self = .notGranted
        case .pending: self = .pending
        }
    }
}

/// Keeps the Datadog SDK's `TrackingConsent` in sync with one native category.
///
/// Maps ``ConsentDecision`` 1:1 to ``DatadogTrackingConsent``: `.granted` becomes
/// `.granted`, `.denied` becomes `.notGranted`, and `.pending` becomes `.pending`.
/// Initialize Datadog with `trackingConsent: .pending` (or `.notGranted` to avoid
/// buffering before a decision), then bind this helper so `Datadog.set(trackingConsent:)`
/// stays in sync. Analytics is the default category. Inth does not link Datadog.
///
/// Cancellation sets `.notGranted` so Datadog stops sending and drops buffered data.
/// Retain this object for the SDK's lifetime. Calls run synchronously on the caller
/// or native consent notification queue.
public final class DatadogIntegration: @unchecked Sendable {
    private let binding: ConsentStateBinding<DatadogTrackingConsent>

    /// - Parameters:
    ///   - core: The app's installed native engine.
    ///   - category: The permission controlling Datadog, defaulting to analytics.
    ///   - setTrackingConsent: Maps the value into `Datadog.set(trackingConsent:)`.
    public init(
        core: ConsentCore,
        category: OptionalConsentCategory = .analytics,
        setTrackingConsent: @escaping @Sendable (DatadogTrackingConsent) -> Void
    ) {
        let target = category.category
        binding = ConsentStateBinding(
            core: core,
            categories: [target],
            observeSnapshot: false,
            readState: { active, recordGrant in
                guard active else { return .notGranted }
                let decision = core.decision(for: target)
                if decision == .granted { recordGrant(target.rawValue) }
                return DatadogTrackingConsent(decision)
            }
        ) { _, _, current in
            setTrackingConsent(current())
        }
    }

    /// Sets `.notGranted` and unsubscribes. Safe to call repeatedly.
    public func cancel() { binding.cancel() }

    /// Reapplies current consent after Datadog is reinitialized or reset.
    /// Does nothing after cancellation.
    public func sync() { binding.sync() }

    deinit { binding.cancel() }
}
