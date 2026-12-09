import Foundation

// MARK: - Session Status & View

public enum SessionStatus: String, Codable, Equatable, Hashable, Sendable {
    case pending
    case ready
    case refreshing
    case failed
}

public struct SessionView: Equatable, Sendable {
    public let status: SessionStatus
    public let firstLayer: Policy.FirstLayer
    public let held: Bool
    public let pending: Int
    public let policy: String?
    public let revision: String
    public let contract: Int

    public init(
        status: SessionStatus,
        firstLayer: Policy.FirstLayer,
        held: Bool,
        pending: Int,
        policy: String?,
        revision: String,
        contract: Int = 2
    ) {
        self.status = status
        self.firstLayer = firstLayer
        self.held = held
        self.pending = pending
        self.policy = policy
        self.revision = revision
        self.contract = contract
    }
}

// MARK: - Gate Results

public enum SessionGateReason: Equatable, Hashable, Sendable {
    case engine(Policy.GateReason)
    case policyPending

    public var kind: String {
        switch self {
        case let .engine(reason):
            return reason.kind
        case .policyPending:
            return "policy-pending"
        }
    }
}

public struct SessionGateResult: Equatable, Hashable, Sendable {
    public let open: Bool
    public let reasons: [SessionGateReason]
    public let nextChangeAt: String?

    public init(open: Bool, reasons: [SessionGateReason], nextChangeAt: String?) {
        self.open = open
        self.reasons = reasons
        self.nextChangeAt = nextChangeAt
    }

    public init(engineResult: Policy.GateResult) {
        self.open = engineResult.open
        self.reasons = engineResult.reasons.map { .engine($0) }
        self.nextChangeAt = engineResult.nextChangeAt
    }
}

public struct SessionGateInput: Equatable, Sendable {
    public enum Hold: String, Equatable, Sendable {
        case age
        case failed
    }

    public let input: Policy.GateInput
    public let hold: Hold?

    public init(input: Policy.GateInput, hold: Hold?) {
        self.input = input
        self.hold = hold
    }
}

public enum SessionHasTarget: Equatable, Hashable, Sendable {
    case purpose(Policy.Purpose)
    case service(String)
    case operation(service: String, operation: String)

    public var operationKey: String {
        switch self {
        case let .purpose(purpose): return "purpose:\(purpose.rawValue)"
        case let .service(service): return service
        case let .operation(service, operation): return "\(service)/\(operation)"
        }
    }
}

// MARK: - Press & Save Types

public enum SessionPressFailure: String, Error, Codable, Equatable, Hashable, Sendable {
    case staleView = "stale-view"
    case notInEnvelope = "not-in-envelope"
    case locked
    case needsPerson = "needs-person"
    case needsGuardian = "needs-guardian"
    case needsSelf = "needs-self"
    case policyPending = "policy-pending"
    case stepExpired = "step-expired"
    /// The act could not be stored, so nothing was recorded. Only a session a
    /// ``ConsentCore`` runs refuses this way (contract-1 `queue-write-failed`); a bare
    /// session keeps an act it could not store in memory, as the web does.
    case queueWriteFailed = "queue-write-failed"
}

public struct SessionPressedAct: Equatable, Hashable, Sendable {
    public enum Effective: Equatable, Hashable, Sendable {
        case bool(Bool)
        case pending
    }

    public let requestId: String
    public let action: Policy.Action
    public let effective: Effective

    public init(requestId: String, action: Policy.Action, effective: Effective) {
        self.requestId = requestId
        self.action = action
        self.effective = effective
    }
}

public struct SessionConfirmationRequired: Codable, Equatable, Hashable, Sendable {
    public let control: String
    public let step: Int
    public let requestId: String
    public let expiresAt: String

    public init(control: String, step: Int = 2, requestId: String, expiresAt: String) {
        self.control = control
        self.step = step
        self.requestId = requestId
        self.expiresAt = expiresAt
    }
}

public struct SessionPendingOptBackIn: Codable, Equatable, Hashable, Sendable {
    public let requestId: String
    public let control: String?
    public let right: String
    public let scope: Policy.Scope
    public let expiresAt: String

    public init(
        requestId: String,
        control: String?,
        right: String,
        scope: Policy.Scope,
        expiresAt: String
    ) {
        self.requestId = requestId
        self.control = control
        self.right = right
        self.scope = scope
        self.expiresAt = expiresAt
    }
}

public enum SessionPressResult: Equatable, Hashable, Sendable {
    case ok(acts: [SessionPressedAct], confirmationRequired: SessionConfirmationRequired? = nil)
    case failed(SessionPressFailure)

    public var isOK: Bool {
        if case .ok = self { return true }
        return false
    }

    public var failure: SessionPressFailure? {
        if case let .failed(reason) = self { return reason }
        return nil
    }
}

public struct SessionCapture: Equatable, Sendable {
    public let envelope: Policy.Envelope
    public let expected: String
    public let observed: Policy.Observed
    public let restrictions: [String]
    public let policy: String?
    public let templateSet: String?
    public let language: String?
    public let account: String?
    public let authority: String?
    public let subjectId: String
    public let resets: Int

    public init(
        envelope: Policy.Envelope,
        expected: String,
        observed: Policy.Observed,
        restrictions: [String],
        policy: String?,
        templateSet: String?,
        language: String?,
        account: String?,
        authority: String?,
        subjectId: String,
        resets: Int
    ) {
        self.envelope = envelope
        self.expected = expected
        self.observed = observed
        self.restrictions = restrictions
        self.policy = policy
        self.templateSet = templateSet
        self.language = language
        self.account = account
        self.authority = authority
        self.subjectId = subjectId
        self.resets = resets
    }
}

public struct SessionSlotText: Equatable, Hashable, Sendable {
    public let text: String
    public let locked: Bool
    public let lang: String

    public init(text: String, locked: Bool, lang: String) {
        self.text = text
        self.locked = locked
        self.lang = lang
    }
}

public struct SessionPressOptions: Sendable {
    public var source: Policy.ActSource
    public var actionAtMs: Int64?
    public var value: Bool?
    public var right: String?
    public var lift: Bool
    public var viewRevision: String?
    public var view: SessionCapture?
    public var adapters: [Policy.ActAdapterRecord]?

    public init(
        source: Policy.ActSource = .customUI,
        actionAtMs: Int64? = nil,
        value: Bool? = nil,
        right: String? = nil,
        lift: Bool = false,
        viewRevision: String? = nil,
        view: SessionCapture? = nil,
        adapters: [Policy.ActAdapterRecord]? = nil
    ) {
        self.source = source
        self.actionAtMs = actionAtMs
        self.value = value
        self.right = right
        self.lift = lift
        self.viewRevision = viewRevision
        self.view = view
        self.adapters = adapters
    }
}

public struct SessionSaveOptions: Sendable {
    public var source: Policy.ActSource
    public var actionAtMs: Int64?
    public var viewRevision: String?
    public var view: SessionCapture?
    public var draft: [(id: String, value: Bool)]?
    public var views: [String: SessionCapture]?
    public var adapters: [Policy.ActAdapterRecord]?
    /// The bulk control a save stands in for (`accept-all`, `reject-all`) when the envelope no
    /// longer offers it, so its choice reports that action. `nil` reports a save.
    var controlKind: String?

    public init(
        source: Policy.ActSource = .customUI,
        actionAtMs: Int64? = nil,
        viewRevision: String? = nil,
        view: SessionCapture? = nil,
        draft: [(id: String, value: Bool)]? = nil,
        views: [String: SessionCapture]? = nil,
        adapters: [Policy.ActAdapterRecord]? = nil
    ) {
        self.source = source
        self.actionAtMs = actionAtMs
        self.viewRevision = viewRevision
        self.view = view
        self.draft = draft
        self.views = views
        self.adapters = adapters
    }
}

@_spi(InthInternal) public struct SessionAcknowledgeOptions: Sendable {
    public var source: Policy.ActSource
    public var actionAtMs: Int64?
    public var viewRevision: String?
    public var view: SessionCapture?
    public var notice: String?

    public init(
        source: Policy.ActSource = .customUI,
        actionAtMs: Int64? = nil,
        viewRevision: String? = nil,
        view: SessionCapture? = nil,
        notice: String? = nil
    ) {
        self.source = source
        self.actionAtMs = actionAtMs
        self.viewRevision = viewRevision
        self.view = view
        self.notice = notice
    }
}

public struct SessionInvalidAgeError: Error, Equatable, Sendable, CustomStringConvertible {
    public init() {}
    public var description: String { "Age must be whole years with a bound" }
}

// MARK: - Session Options

@_spi(InthInternal) public struct SessionOptions: Sendable {
    public var property: String?
    public var subjectId: String?
    public var sdk: String
    public var transport: (any SessionTransport)?
    public var store: (any ConsentStore)?
    public var clock: SessionClock
    public var uuid: @Sendable () -> String
    public var autoFlush: Bool
    public var dryRun: Bool
    public var testContext: String?
    public var initialAge: Policy.AgeInput
    public var initialLanguage: String?
    /// The country and region overrides the first `/init` sends.
    public var initialCountry: String?
    public var initialRegion: String?
    public var hydrateCachedInit: Bool
    public var legacyInput: LegacyConsentImportInput?
    public var onDiagnostic: (@Sendable (String, String?) -> Void)?
    /// Called once when the backend answers HTTP 401 (`identity_token_invalid`) on
    /// `/v1/consent/state` or `/v1/consent/commands`. Return a fresh token to retry once,
    /// or `nil` / empty string to drop signed-in state and keep device scope.
    public var onIdentityTokenExpired: (@Sendable () async throws -> String?)?
    /// Optional A/B experiment on consent UI look (`theme` tokens and action styles).
    public var experiment: SessionExperiment?
    /// Random value source in `[0, 1)` used when Inth assigns an experiment arm.
    public var random: @Sendable () -> Double
    /// Optional identity token known at launch so the first `/v1/consent/state` read
    /// starts signed in (`initialIdentity` in session.ts).
    public var identityToken: String?
    /// Optional consent-choice purpose scope for category-only, non-IAB policies.
    public var choicePurposes: [Policy.Purpose]?
    /// Reads whether GPC is on now (`readGpc` in session.ts). It runs under the
    /// session's lock, so it must not call back into the session.
    public var readGpc: @Sendable () -> Bool
    /// Vendors the app declares in code, each with a switch and a gate though the
    /// policy does not list it. Web's `vendors` option.
    public var codeVendors: [CodeVendor] = []
    /// Where the session's timers run (the retries of a first `/state` read and of a failed send).
    /// Tests inject a fake clock.
    @_spi(InthInternal) public var scheduler: any StateMachineScheduler = TaskScheduler()
    /// Runs a send the session starts on its own, after a press or a signal. A core passes
    /// one it tracks, so its `waitUntilIdle()` covers that send too.
    @_spi(InthInternal) public var runInBackground: @Sendable (@escaping @Sendable () async -> Void) -> Void = { job in
        Task { await job() }
    }

    public init(
        property: String? = nil,
        subjectId: String? = nil,
        sdk: String = "inth-swift@3.0.0-alpha.1+e1",
        transport: (any SessionTransport)? = nil,
        store: (any ConsentStore)? = nil,
        clock: SessionClock = SessionClock(),
        uuid: @escaping @Sendable () -> String = { SubjectId.generate() },
        autoFlush: Bool = true,
        dryRun: Bool = false,
        testContext: String? = nil,
        initialAge: Policy.AgeInput = .unknown,
        initialLanguage: String? = nil,
        initialCountry: String? = nil,
        initialRegion: String? = nil,
        hydrateCachedInit: Bool = false,
        legacyInput: LegacyConsentImportInput? = nil,
        onDiagnostic: (@Sendable (String, String?) -> Void)? = nil,
        onIdentityTokenExpired: (@Sendable () async throws -> String?)? = nil,
        experiment: SessionExperiment? = nil,
        random: @escaping @Sendable () -> Double = { Double.random(in: 0 ..< 1) },
        identityToken: String? = nil,
        choicePurposes: [Policy.Purpose]? = nil,
        readGpc: @escaping @Sendable () -> Bool = { false }
    ) {
        self.property = property
        self.subjectId = subjectId
        self.sdk = sdk
        self.transport = transport
        self.store = store
        self.clock = clock
        self.uuid = uuid
        self.autoFlush = autoFlush
        self.dryRun = dryRun
        self.testContext = testContext
        self.initialAge = initialAge
        self.initialLanguage = initialLanguage
        self.initialCountry = initialCountry
        self.initialRegion = initialRegion
        self.hydrateCachedInit = hydrateCachedInit
        self.legacyInput = legacyInput
        self.onDiagnostic = onDiagnostic
        self.onIdentityTokenExpired = onIdentityTokenExpired
        self.experiment = experiment
        self.random = random
        self.identityToken = identityToken
        self.choicePurposes = choicePurposes
        self.readGpc = readGpc
    }
}
