import Foundation

/// The action a save records.
public enum ConsentAction: String, Sendable, Codable, Equatable {
    case all
    case necessary
    case custom
}

/// What the subject did, before it becomes a receipt.
public enum CommitIntent: Sendable, Equatable {
    /// Accept everything the policy puts in scope.
    case all
    /// Reject everything optional, keeping `necessary`.
    case necessary
    /// An explicit map from a preference form. Categories absent from the map are
    /// left exactly as they were: a partial save must not renew or clear a
    /// category the subject did not touch.
    case custom([OptionalConsentCategory: Bool])
    /// Complete native IAB draft and the categories confirmed by this action.
    case iab(IABChoices, categories: [OptionalConsentCategory: Bool])
}

/// The local outcome of ``ConsentCore/save(_:)``.
///
/// A commit is acknowledged locally and delivered asynchronously. That is what
/// lets a consent action complete inside the 50 ms budget with no network: the
/// receipts are durable before this returns, and the backend is told afterwards.
public struct CommitResult: Sendable, Equatable {
    /// What ``ConsentCore.save(_:)`` promises, and what it does not.
    ///
    /// `committed` is a statement about this device, not about the backend: the
    /// choice is applied to the snapshot, stored, and queued for delivery. It does
    /// not assert that the backend has it, which no synchronous call can know. A
    /// failed delivery is reported as ``CoreEvent/error``, and the queue depth stays
    /// readable through ``ConsentCore/pendingSaveCount()``.
    public enum Status: String, Sendable, Equatable {
        /// Receipts applied locally and durably queued for delivery. Under `dryRun`
        /// they are applied and stored, and ``CommitResult/queued`` is false.
        case committed
        /// Nothing changed, so nothing was recorded or sent.
        case noop
        /// Refused. The snapshot is untouched and still deny-all where it was.
        case rejected
    }

    public let status: Status
    public let revision: Int
    public let permissions: ConsentState
    public let consentAction: ConsentAction
    /// Categories this action confirmed, for the UI to report back.
    public let confirmed: [OptionalConsentCategory: Bool]
    /// Set when `status == .rejected`.
    public let error: CoreErrorInfo?
    /// Whether a record is queued for delivery. True for every committed save, except
    /// under `dryRun`, which stores the decision and drops the record.
    public let queued: Bool

    public init(
        status: Status,
        revision: Int,
        permissions: ConsentState,
        consentAction: ConsentAction,
        confirmed: [OptionalConsentCategory: Bool] = [:],
        error: CoreErrorInfo? = nil,
        queued: Bool? = nil
    ) {
        self.status = status
        self.revision = revision
        self.permissions = permissions
        self.consentAction = consentAction
        self.confirmed = confirmed
        self.error = error
        self.queued = queued ?? (status == .committed)
    }
}

/// The identified user attached to a record. External id only, no PII beyond what
/// the consumer opts into.
public struct KernelUser: Sendable, Codable, Equatable {
    public let externalId: String
    public let externalIdType: String?
    public let identityProvider: String?
    public let properties: [String: String]?

    public init(
        externalId: String,
        externalIdType: String? = nil,
        identityProvider: String? = nil,
        properties: [String: String]? = nil
    ) {
        self.externalId = externalId
        self.externalIdType = externalIdType
        self.identityProvider = identityProvider
        self.properties = properties
    }
}
