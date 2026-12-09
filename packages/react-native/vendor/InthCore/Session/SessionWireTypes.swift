import Foundation

// MARK: - Schema 3 Wire Constants & Semantics

/// Schema-3 wire route paths and protocol limits.
@_spi(InthInternal) public enum SessionWire {
    public static let initPath = "/v1/consent/init"
    public static let statePath = "/v1/consent/state"
    public static let commandsPath = "/v1/consent/commands"
    public static let impressionsPath = "/v1/consent/impressions"
    public static let manifestPath = "/v1/consent/manifest"
    public static let wordingPath = "/v1/consent/wording"

    public static let batchMaxCommands = 20
    public static let batchMaxBytes = 32 * 1024
    public static let envelopeBodyMaxBytes = 16 * 1024
    public static let impressionMaxBytes = 4 * 1024
    public static let experimentMaxChars = 128
    public static let shownMaxPending = 500
    public static let adapterRecordMaxChars = 16_384
    public static let commandMaxAdapters = 8
    public static let ageMax = 150
    public static let fallbackTerritory = "*fallback"
    public static let rootRevision = "root"

    /// Semantics flags implemented by this SDK (`SEMANTICS_BY_VERSION["2.0"]`).
    public static let supportedSemantics: [String] = [
        "age-range",
        "joint-consent",
        "notice-at-collection",
        "objection-route",
        "per-operation-switches",
        "separate-grants",
        "two-step-opt-back-in",
    ]

    /// Whether `version` is a valid short adapter version token (`^[A-Za-z0-9._-]{1,32}$`).
    public static func isValidAdapterVersion(_ version: String) -> Bool {
        let bytes = Array(version.utf8)
        guard (1 ... 32).contains(bytes.count) else { return false }
        return bytes.allSatisfy { b in
            (b >= 0x41 && b <= 0x5A)
                || (b >= 0x61 && b <= 0x7A)
                || (b >= 0x30 && b <= 0x39)
                || b == 0x2E
                || b == 0x5F
                || b == 0x2D
        }
    }
}

// MARK: - Age Parameter Encoding / Widening

@_spi(InthInternal) public enum SessionAge {
    /// Whether `range` is a valid schema-3 wire range: whole years 0...150, at least
    /// one bound, `atLeast < below`, and `below >= 1`.
    public static func isValidRange(_ range: Policy.AgeRange) -> Bool {
        if range.atLeast == nil && range.below == nil { return false }
        if let atLeast = range.atLeast, !(0 ... SessionWire.ageMax).contains(atLeast) {
            return false
        }
        if let below = range.below, !(1 ... SessionWire.ageMax).contains(below) {
            return false
        }
        if let atLeast = range.atLeast, let below = range.below, atLeast >= below {
            return false
        }
        return true
    }

    /// Widens `input` outward to the release's `ageBounds` cells (`ageCell` in the policy engine).
    public static func widen(_ input: Policy.AgeInput, bounds ageBounds: [Int]) -> Policy.AgeInput {
        guard case let .range(range) = input else { return .unknown }
        let lower: Int?
        if let atLeast = range.atLeast {
            lower = ageBounds.filter { $0 <= atLeast }.max()
        } else {
            lower = nil
        }
        let upper: Int?
        if let below = range.below {
            upper = ageBounds.filter { $0 >= below }.min()
        } else {
            upper = nil
        }
        return .range(Policy.AgeRange(atLeast: lower, below: upper))
    }

    /// Wire age sent on `/v1/consent/init` (`wireAge` in session.ts).
    public static func wireAge(_ input: Policy.AgeInput, bounds ageBounds: [Int]?) -> Policy.AgeInput {
        guard case .range = input, let ageBounds else { return input }
        let cell = widen(input, bounds: ageBounds)
        if case let .range(r) = cell, r.atLeast == nil && r.below == nil {
            return .range(Policy.AgeRange(atLeast: 0, below: nil))
        }
        return cell
    }

    /// Encodes an age input as a wire parameter string: `"unknown"`, `"13-16"`, `"16-"`, `"-13"`.
    public static func encodeParam(_ input: Policy.AgeInput) -> String {
        switch input {
        case .unknown:
            return "unknown"
        case let .range(range):
            if range.atLeast == nil && range.below == nil {
                return "0-"
            }
            let low = range.atLeast.map(String.init) ?? ""
            let high = range.below.map(String.init) ?? ""
            return "\(low)-\(high)"
        }
    }

    /// Parses an `age` parameter string; `nil` when malformed.
    public static func parseParam(_ value: String) -> Policy.AgeInput? {
        if value == "unknown" { return .unknown }
        let parts = value.split(separator: "-", maxSplits: 2, omittingEmptySubsequences: false)
        guard parts.count == 2 else { return nil }
        let lowStr = String(parts[0])
        let highStr = String(parts[1])
        let atLeast: Int?
        if lowStr.isEmpty {
            atLeast = nil
        } else {
            guard lowStr.count <= 3, lowStr.allSatisfy(\.isASCII), lowStr.allSatisfy(\.isNumber),
                  let n = Int(lowStr) else { return nil }
            atLeast = n
        }
        let below: Int?
        if highStr.isEmpty {
            below = nil
        } else {
            guard highStr.count <= 3, highStr.allSatisfy(\.isASCII), highStr.allSatisfy(\.isNumber),
                  let n = Int(highStr) else { return nil }
            below = n
        }
        let range = Policy.AgeRange(atLeast: atLeast, below: below)
        return isValidRange(range) ? .range(range) : nil
    }

    /// Canonical key for comparing age cells (`cellKey` in session.ts).
    static func cellKey(_ age: Policy.AgeInput) -> String {
        switch age {
        case .unknown: return "unknown"
        case let .range(r):
            return "\(r.atLeast.map(String.init) ?? "")-\(r.below.map(String.init) ?? "")"
        }
    }
}

// MARK: - /v1/consent/init (Schema 3)

/// Query parameters for `GET /v1/consent/init`.
@_spi(InthInternal) public struct SessionInitQuery: Codable, Equatable, Sendable {
    public var b: String?
    public var age: String?
    public var lang: String?
    /// The host's country override. The backend resolves the policy for it instead
    /// of the request's geo headers.
    public var country: String?
    /// The host's region override, bare (`CA`) or prefixed (`US-CA`).
    public var region: String?

    public init(
        b: String? = nil,
        age: String? = nil,
        lang: String? = nil,
        country: String? = nil,
        region: String? = nil
    ) {
        self.b = b
        self.age = age
        self.lang = lang
        self.country = country
        self.region = region
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encodeIfPresent(b, forKey: .b)
        try c.encodeIfPresent(age, forKey: .age)
        try c.encodeIfPresent(lang, forKey: .lang)
        try c.encodeIfPresent(country, forKey: .country)
        try c.encodeIfPresent(region, forKey: .region)
    }

    private enum CodingKeys: String, CodingKey {
        case b, age, lang, country, region
    }
}

@_spi(InthInternal) public struct SessionArtifactInfo: Codable, Equatable, Sendable {
    public let config: String
    public let digest: String
    public let engine: String
    public let registration: String?
    public let release: String

    public init(config: String, digest: String, engine: String, registration: String?, release: String) {
        self.config = config
        self.digest = digest
        self.engine = engine
        self.registration = registration
        self.release = release
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(config, forKey: .config)
        try c.encode(digest, forKey: .digest)
        try c.encode(engine, forKey: .engine)
        try c.encode(registration, forKey: .registration)
        try c.encode(release, forKey: .release)
    }

    private enum CodingKeys: String, CodingKey {
        case config, digest, engine, registration, release
    }
}

@_spi(InthInternal) public struct SessionVendorInfo: Codable, Equatable, Sendable {
    public let id: String
    public let legalName: String?
    public let name: String
    public let privacyPolicyUrl: String?

    public init(id: String, legalName: String? = nil, name: String, privacyPolicyUrl: String? = nil) {
        self.id = id
        self.legalName = legalName
        self.name = name
        self.privacyPolicyUrl = privacyPolicyUrl
    }
}

@_spi(InthInternal) public struct SessionServiceInput: Codable, Equatable, Sendable {
    public let id: String
    public let operations: [String]
    public let purpose: Policy.Purpose
    public let vendor: SessionVendorInfo

    public init(id: String, operations: [String], purpose: Policy.Purpose, vendor: SessionVendorInfo) {
        self.id = id
        self.operations = operations
        self.purpose = purpose
        self.vendor = vendor
    }
}

@_spi(InthInternal) public struct SessionEnvelopeInputs: Codable, Equatable, Sendable {
    public let adapters: [Policy.ResolvedAdapter]
    public let agentOptOutRequiresSignedPermission: Bool
    public let legalLinks: [String: String]
    public let reaskAfter: String?
    public let services: [SessionServiceInput]

    public init(
        adapters: [Policy.ResolvedAdapter] = [],
        agentOptOutRequiresSignedPermission: Bool = false,
        legalLinks: [String: String] = [:],
        reaskAfter: String? = nil,
        services: [SessionServiceInput] = []
    ) {
        self.adapters = adapters
        self.agentOptOutRequiresSignedPermission = agentOptOutRequiresSignedPermission
        self.legalLinks = legalLinks
        self.reaskAfter = reaskAfter
        self.services = services
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        adapters = try c.decodeIfPresent([Policy.ResolvedAdapter].self, forKey: .adapters) ?? []
        agentOptOutRequiresSignedPermission = try c.decodeIfPresent(Bool.self, forKey: .agentOptOutRequiresSignedPermission) ?? false
        legalLinks = try c.decodeIfPresent([String: String].self, forKey: .legalLinks) ?? [:]
        reaskAfter = try c.decodeIfPresent(String.self, forKey: .reaskAfter)
        services = try c.decodeIfPresent([SessionServiceInput].self, forKey: .services) ?? []
    }

    private enum CodingKeys: String, CodingKey {
        case adapters, agentOptOutRequiresSignedPermission, legalLinks, reaskAfter, services
    }
}

@_spi(InthInternal) public struct SessionWireOperation: Codable, Equatable, Sendable {
    public let alsoServes: [Policy.Purpose]?
    public let id: String
    public let purpose: Policy.Purpose
    public let requires: [String]?
    public let service: String?
    public let synthetic: Bool
    public let vendor: String?

    public init(
        alsoServes: [Policy.Purpose]? = nil,
        id: String,
        purpose: Policy.Purpose,
        requires: [String]? = nil,
        service: String? = nil,
        synthetic: Bool,
        vendor: String? = nil
    ) {
        self.alsoServes = alsoServes
        self.id = id
        self.purpose = purpose
        self.requires = requires
        self.service = service
        self.synthetic = synthetic
        self.vendor = vendor
    }
}

@_spi(InthInternal) public struct SessionWirePresentation: Codable, Equatable, Sendable {
    public let appearance: Policy.Value?
    public let block: Bool
    public let close: Bool
    public let container: Policy.Container
    public let edgeStyle: Policy.EdgeStyle
    public let preselected: [Policy.OptionalPurpose]

    public init(
        appearance: Policy.Value? = nil,
        block: Bool = false,
        close: Bool = false,
        container: Policy.Container = .card(position: .start),
        edgeStyle: Policy.EdgeStyle = .inset,
        preselected: [Policy.OptionalPurpose] = []
    ) {
        self.appearance = appearance
        self.block = block
        self.close = close
        self.container = container
        self.edgeStyle = edgeStyle
        self.preselected = preselected
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        appearance = try c.decodeIfPresent(Policy.Value.self, forKey: .appearance)
        block = try c.decodeIfPresent(Bool.self, forKey: .block) ?? false
        close = try c.decode(Bool.self, forKey: .close)
        container = try c.decode(Policy.Container.self, forKey: .container)
        edgeStyle = try c.decode(Policy.EdgeStyle.self, forKey: .edgeStyle)
        preselected = try c.decodeIfPresent([Policy.OptionalPurpose].self, forKey: .preselected) ?? []
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encodeIfPresent(appearance, forKey: .appearance)
        try c.encode(block, forKey: .block)
        try c.encode(close, forKey: .close)
        try c.encode(container, forKey: .container)
        try c.encode(edgeStyle, forKey: .edgeStyle)
        try c.encode(preselected, forKey: .preselected)
    }

    private enum CodingKeys: String, CodingKey {
        case appearance, block, close, container, edgeStyle, preselected
    }
}

@_spi(InthInternal) public struct SessionWireRight: Codable, Equatable, Sendable {
    public let activities: [Policy.Activity]
    public let agentPermissionMayBeRequired: Bool?
    public let alternativeGroup: String?
    public let icon: Policy.RightIcon?
    public let id: String
    public let pack: String
    public let placement: [Policy.RightPlacement]
    public let scope: Policy.RightScope
    public let targets: [Policy.RightTarget]
    public let titles: [String: String]
    public let twoStepOptBackIn: Bool?

    private enum LegacyCodingKeys: String, CodingKey {
        case twoStepLift
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        activities = try c.decode([Policy.Activity].self, forKey: .activities)
        agentPermissionMayBeRequired = try c.decodeIfPresent(Bool.self, forKey: .agentPermissionMayBeRequired)
        alternativeGroup = try c.decodeIfPresent(String.self, forKey: .alternativeGroup)
        icon = try c.decodeIfPresent(Policy.RightIcon.self, forKey: .icon)
        id = try c.decode(String.self, forKey: .id)
        pack = try c.decode(String.self, forKey: .pack)
        placement = try c.decode([Policy.RightPlacement].self, forKey: .placement)
        scope = try c.decode(Policy.RightScope.self, forKey: .scope)
        targets = try c.decode([Policy.RightTarget].self, forKey: .targets)
        titles = try c.decode([String: String].self, forKey: .titles)
        if let decoded = try c.decodeIfPresent(Bool.self, forKey: .twoStepOptBackIn) {
            twoStepOptBackIn = decoded
        } else {
            let legacy = try decoder.container(keyedBy: LegacyCodingKeys.self)
            twoStepOptBackIn = try legacy.decodeIfPresent(Bool.self, forKey: .twoStepLift)
        }
    }

    public init(
        activities: [Policy.Activity],
        agentPermissionMayBeRequired: Bool? = nil,
        alternativeGroup: String? = nil,
        icon: Policy.RightIcon? = nil,
        id: String,
        pack: String,
        placement: [Policy.RightPlacement],
        scope: Policy.RightScope,
        targets: [Policy.RightTarget],
        titles: [String: String],
        twoStepOptBackIn: Bool? = nil
    ) {
        self.activities = activities
        self.agentPermissionMayBeRequired = agentPermissionMayBeRequired
        self.alternativeGroup = alternativeGroup
        self.icon = icon
        self.id = id
        self.pack = pack
        self.placement = placement
        self.scope = scope
        self.targets = targets
        self.titles = titles
        self.twoStepOptBackIn = twoStepOptBackIn
    }
}

@_spi(InthInternal) public struct SessionWirePolicy: Codable, Equatable, Sendable {
    public let adapters: [Policy.ResolvedAdapter]
    public let constraints: [Policy.Constraint]
    public let coverage: Policy.CoverageStatus
    public let settings: Policy.ResolvedSettings
    public let hash: String
    public let notices: [Policy.NoticeVersion]
    public let operations: [SessionWireOperation]
    public let presentation: SessionWirePresentation
    public let rights: [SessionWireRight]
    public let signals: [Policy.SignalBinding]
    public let templateSet: String?

    private enum LegacyCodingKeys: String, CodingKey {
        case duties
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        adapters = try c.decodeIfPresent([Policy.ResolvedAdapter].self, forKey: .adapters) ?? []
        constraints = try c.decode([Policy.Constraint].self, forKey: .constraints)
        coverage = try c.decode(Policy.CoverageStatus.self, forKey: .coverage)
        if let decoded = try c.decodeIfPresent(Policy.ResolvedSettings.self, forKey: .settings) {
            settings = decoded
        } else {
            let legacy = try decoder.container(keyedBy: LegacyCodingKeys.self)
            settings = try legacy.decode(Policy.ResolvedSettings.self, forKey: .duties)
        }
        hash = try c.decode(String.self, forKey: .hash)
        notices = try c.decode([Policy.NoticeVersion].self, forKey: .notices)
        operations = try c.decode([SessionWireOperation].self, forKey: .operations)
        presentation = try c.decode(SessionWirePresentation.self, forKey: .presentation)
        rights = try c.decode([SessionWireRight].self, forKey: .rights)
        signals = try c.decode([Policy.SignalBinding].self, forKey: .signals)
        templateSet = try c.decodeIfPresent(String.self, forKey: .templateSet)
    }

    public init(
        adapters: [Policy.ResolvedAdapter] = [],
        constraints: [Policy.Constraint],
        coverage: Policy.CoverageStatus,
        settings: Policy.ResolvedSettings,
        hash: String,
        notices: [Policy.NoticeVersion],
        operations: [SessionWireOperation],
        presentation: SessionWirePresentation,
        rights: [SessionWireRight],
        signals: [Policy.SignalBinding],
        templateSet: String? = nil
    ) {
        self.adapters = adapters
        self.constraints = constraints
        self.coverage = coverage
        self.settings = settings
        self.hash = hash
        self.notices = notices
        self.operations = operations
        self.presentation = presentation
        self.rights = rights
        self.signals = signals
        self.templateSet = templateSet
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(adapters, forKey: .adapters)
        try c.encode(constraints, forKey: .constraints)
        try c.encode(coverage, forKey: .coverage)
        try c.encode(settings, forKey: .settings)
        try c.encode(hash, forKey: .hash)
        try c.encode(notices, forKey: .notices)
        try c.encode(operations, forKey: .operations)
        try c.encode(presentation, forKey: .presentation)
        try c.encode(rights, forKey: .rights)
        try c.encode(signals, forKey: .signals)
        try c.encodeIfPresent(templateSet, forKey: .templateSet)
    }

    private enum CodingKeys: String, CodingKey {
        case adapters, constraints, coverage, settings, hash, notices, operations, presentation, rights, signals, templateSet
    }
}

/// `[slot, text, locked, lang]` tuple from `/v1/consent/init` and `/v1/consent/wording`.
@_spi(InthInternal) public struct SessionWordingSlot: Equatable, Hashable, Sendable {
    public let slot: String
    public let text: String
    public let locked: Bool
    public let lang: String

    public init(slot: String, text: String, locked: Bool, lang: String) {
        self.slot = slot
        self.text = text
        self.locked = locked
        self.lang = lang
    }
}

extension SessionWordingSlot: Codable {
    public init(from decoder: any Decoder) throws {
        var c = try decoder.unkeyedContainer()
        slot = try c.decode(String.self)
        text = try c.decode(String.self)
        locked = try c.decode(Bool.self)
        lang = try c.decode(String.self)
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.unkeyedContainer()
        try c.encode(slot)
        try c.encode(text)
        try c.encode(locked)
        try c.encode(lang)
    }
}

@_spi(InthInternal) public struct SessionWording: Codable, Equatable, Sendable {
    public let `default`: String
    public let language: String
    public let offer: [String]
    public let placeholders: [String: [String]]
    public let slots: [SessionWordingSlot]
    public let templateSet: String

    public init(
        default: String,
        language: String,
        offer: [String],
        placeholders: [String: [String]] = [:],
        slots: [SessionWordingSlot],
        templateSet: String
    ) {
        self.`default` = `default`
        self.language = language
        self.offer = offer
        self.placeholders = placeholders
        self.slots = slots
        self.templateSet = templateSet
    }

    private static let legacySlotNames: [String: String] = [
        "confirm.lift": "confirm.opt-back-in",
        "confirm.lift.description": "confirm.opt-back-in.description",
        "confirm.lift.yes": "confirm.opt-back-in.yes",
        "control.lift": "control.opt-back-in",
    ]

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.`default` = try c.decode(String.self, forKey: .default)
        language = try c.decode(String.self, forKey: .language)
        offer = try c.decode([String].self, forKey: .offer)
        placeholders = try c.decodeIfPresent([String: [String]].self, forKey: .placeholders) ?? [:]
        let decodedSlots = try c.decode([SessionWordingSlot].self, forKey: .slots)
        var present = Set(decodedSlots.map(\.slot))
        slots = decodedSlots.map { entry in
            if let mapped = Self.legacySlotNames[entry.slot], !present.contains(mapped) {
                present.insert(mapped)
                return SessionWordingSlot(slot: mapped, text: entry.text, locked: entry.locked, lang: entry.lang)
            }
            return entry
        }
        templateSet = try c.decode(String.self, forKey: .templateSet)
    }

    private enum CodingKeys: String, CodingKey {
        case `default`, language, offer, placeholders, slots, templateSet
    }
}

@_spi(InthInternal) public struct SessionResolution: Codable, Equatable, Sendable {
    public struct Age: Codable, Equatable, Sendable {
        public enum Source: String, Codable, Equatable, Sendable {
            case site, none, test
        }
        public let input: Policy.AgeInput
        public let source: Source

        public init(input: Policy.AgeInput, source: Source) {
            self.input = input
            self.source = source
        }
    }

    public struct Place: Codable, Equatable, Sendable {
        public enum Source: String, Codable, Equatable, Sendable {
            case cdn, test, none
        }
        public let source: Source
        public let territory: String?

        public init(source: Source, territory: String?) {
            self.source = source
            self.territory = territory
        }

        public func encode(to encoder: any Encoder) throws {
            var c = encoder.container(keyedBy: CodingKeys.self)
            try c.encode(source, forKey: .source)
            try c.encode(territory, forKey: .territory)
        }

        private enum CodingKeys: String, CodingKey {
            case source, territory
        }
    }

    public enum Registration: String, Codable, Equatable, Sendable {
        case known, unknown, none
    }

    public let age: Age
    public let at: String
    public let packs: [String]
    public let place: Place
    public let registration: Registration

    public init(age: Age, at: String, packs: [String], place: Place, registration: Registration) {
        self.age = age
        self.at = at
        self.packs = packs
        self.place = place
        self.registration = registration
    }
}

/// Complete response body of `GET /v1/consent/init` (schema 3).
@_spi(InthInternal) public struct SessionInitOutput: Codable, Equatable, Sendable {
    public let ageBounds: [Int]
    public let artifact: SessionArtifactInfo
    public let envelopeInputs: SessionEnvelopeInputs
    public let policy: SessionWirePolicy
    public let resolution: SessionResolution
    public let schema: Int
    public let serverTime: String
    public let wording: SessionWording
    /// Optional expiry when loaded from a manifest table (`validUntil` in V2View).
    public let validUntil: String?
    /// Present when the project is an unclaimed temporary sandbox. Web's `unclaimed`.
    public let unclaimed: SessionUnclaimed?
    /// Who the "Consent by" tag names. `nil` when absent or a value this build does not know.
    public let branding: ConsentBranding?

    public init(
        ageBounds: [Int],
        artifact: SessionArtifactInfo,
        envelopeInputs: SessionEnvelopeInputs,
        policy: SessionWirePolicy,
        resolution: SessionResolution,
        schema: Int = 3,
        serverTime: String,
        wording: SessionWording,
        validUntil: String? = nil,
        unclaimed: SessionUnclaimed? = nil,
        branding: ConsentBranding? = nil
    ) {
        self.unclaimed = unclaimed
        self.ageBounds = ageBounds
        self.artifact = artifact
        self.envelopeInputs = envelopeInputs
        self.policy = policy
        self.resolution = resolution
        self.schema = schema
        self.serverTime = serverTime
        self.wording = wording
        self.validUntil = validUntil
        self.branding = branding
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        schema = try c.decode(Int.self, forKey: .schema)
        guard schema == 3 else {
            throw DecodingError.dataCorruptedError(
                forKey: .schema,
                in: c,
                debugDescription: "/v1/consent/init answered schema \(schema), expected 3"
            )
        }
        ageBounds = try c.decode([Int].self, forKey: .ageBounds)
        artifact = try c.decode(SessionArtifactInfo.self, forKey: .artifact)
        envelopeInputs = try c.decode(SessionEnvelopeInputs.self, forKey: .envelopeInputs)
        policy = try c.decode(SessionWirePolicy.self, forKey: .policy)
        resolution = try c.decode(SessionResolution.self, forKey: .resolution)
        serverTime = try c.decode(String.self, forKey: .serverTime)
        wording = try c.decode(SessionWording.self, forKey: .wording)
        validUntil = try c.decodeIfPresent(String.self, forKey: .validUntil)
        unclaimed = try c.decodeIfPresent(SessionUnclaimed.self, forKey: .unclaimed)
        branding = (try? c.decodeIfPresent(String.self, forKey: .branding))?.flatMap(ConsentBranding.init(wire:))
    }

    private enum CodingKeys: String, CodingKey {
        case ageBounds, artifact, envelopeInputs, policy, resolution, schema, serverTime, wording, validUntil, unclaimed, branding
    }
}

/// `/init`'s `unclaimed`: the project is a temporary sandbox nobody claimed yet.
public struct SessionUnclaimed: Codable, Equatable, Sendable {
    /// When the sandbox stops answering, as the backend wrote it.
    public let expiresAt: String

    public init(expiresAt: String) {
        self.expiresAt = expiresAt
    }
}

// MARK: - PolicyView (Decoded /init for Session)

/// Everything `/v1/consent/init` carries as read by the session (`PolicyView` in client-policy.model.ts).
@_spi(InthInternal) public struct SessionPolicyView: Equatable, Sendable {
    public struct Hashes: Equatable, Sendable {
        public let artifact: String
        public let release: String
        public let config: String
        public let registration: String?
        public let policy: String
        public let templateSet: String
    }

    public let policy: Policy.ResolvedPolicy
    public let ageBounds: [Int]
    public let registration: SessionResolution.Registration
    public let services: [SessionServiceInput]
    public let wording: SessionWording
    public let adapters: [Policy.ResolvedAdapter]
    public let legalLinks: [String: String]
    public let hashes: Hashes
    public let resolution: SessionResolution
    /// Present when the project is an unclaimed temporary sandbox.
    public var unclaimed: SessionUnclaimed? = nil
    /// The `/init`'s `branding`, when it sent one this build knows.
    public var branding: ConsentBranding? = nil

    /// Decodes a schema-3 `/v1/consent/init` response into the engine's `Policy.ResolvedPolicy` and view metadata.
    public static func from(_ initOutput: SessionInitOutput) -> SessionPolicyView {
        let wire = initOutput.policy
        var activitiesByOp: [String: [String: Set<Policy.Activity>]] = [:]
        for c in wire.constraints {
            activitiesByOp[c.operation, default: [:]][c.pack, default: []].insert(c.activity)
        }
        func vendorOf(key: String, service: String?) -> String? {
            initOutput.envelopeInputs.services.first { s in
                s.operations.contains(key) || (service != nil && s.id == service)
            }?.vendor.id
        }
        let operations: [Policy.ResolvedOperation] = wire.operations.map { op in
            let isPurposeKey = op.id.hasPrefix("purpose:")
            let service: String?
            if isPurposeKey || op.synthetic {
                service = nil
            } else {
                service = op.service ?? op.id.split(separator: "/", maxSplits: 1).first.map(String.init)
            }
            let byPack = activitiesByOp[op.id] ?? [:]
            var activitiesByPack: [String: [Policy.Activity]] = [:]
            for (pack, set) in byPack {
                activitiesByPack[pack] = set.sorted { PolicyDigest.compareUTF16($0.rawValue, $1.rawValue) }
            }
            var purposes = [op.purpose]
            for extra in op.alsoServes ?? [] where extra != op.purpose {
                purposes.append(extra)
            }
            let vendor: String? = (isPurposeKey || op.synthetic) ? nil : (op.vendor ?? vendorOf(key: op.id, service: service))
            let reqs: [String]? = (op.requires?.isEmpty == false)
                ? op.requires!
                    .map { $0 == "two-step-lift" ? "two-step-opt-back-in" : $0 }
                    .sorted(by: PolicyDigest.compareUTF16)
                : nil
            return Policy.ResolvedOperation(
                key: op.id,
                service: service,
                vendor: vendor,
                purposes: purposes,
                synthetic: op.synthetic,
                activitiesByPack: activitiesByPack,
                requires: reqs
            )
        }
        let rights: [Policy.ResolvedRight] = wire.rights.map { r in
            Policy.ResolvedRight(
                id: r.id,
                key: r.id,
                pack: r.pack,
                activities: r.activities,
                titles: r.titles,
                icon: r.icon,
                alternativeGroup: r.alternativeGroup,
                placement: r.placement,
                scope: r.scope,
                twoStepOptBackIn: r.twoStepOptBackIn,
                agentPermissionMayBeRequired: r.agentPermissionMayBeRequired,
                sources: [],
                effective: nil,
                display: nil,
                targets: r.targets
            )
        }
        let adapters: [Policy.ResolvedAdapter]? = wire.adapters.isEmpty ? nil : wire.adapters
        let resolvedPolicy = Policy.ResolvedPolicy(
            engine: initOutput.artifact.engine,
            artifact: initOutput.artifact.digest,
            coverage: wire.coverage,
            age: Policy.ResolvedAge(
                input: initOutput.resolution.age.input,
                normalised: initOutput.resolution.age.input
            ),
            operations: operations,
            constraints: wire.constraints,
            rights: rights,
            signals: wire.signals,
            settings: wire.settings,
            notices: wire.notices,
            templateSet: wire.templateSet ?? initOutput.wording.templateSet,
            reaskAfter: initOutput.envelopeInputs.reaskAfter,
            agentOptOutRequiresSignedPermission: initOutput.envelopeInputs.agentOptOutRequiresSignedPermission,
            container: wire.presentation.container,
            edgeStyle: wire.presentation.edgeStyle,
            close: wire.presentation.close,
            block: wire.presentation.block,
            preselected: wire.presentation.preselected,
            appearance: wire.presentation.appearance,
            terms: nil,
            adapters: adapters,
            hash: wire.hash,
            explain: nil
        )
        return SessionPolicyView(
            policy: resolvedPolicy,
            ageBounds: initOutput.ageBounds,
            registration: initOutput.resolution.registration,
            services: initOutput.envelopeInputs.services,
            wording: initOutput.wording,
            adapters: wire.adapters,
            legalLinks: initOutput.envelopeInputs.legalLinks,
            hashes: Hashes(
                artifact: initOutput.artifact.digest,
                release: initOutput.artifact.release,
                config: initOutput.artifact.config,
                registration: initOutput.artifact.registration,
                policy: wire.hash,
                templateSet: initOutput.wording.templateSet
            ),
            resolution: initOutput.resolution,
            unclaimed: initOutput.unclaimed,
            branding: initOutput.branding
        )
    }
}

// MARK: - /v1/consent/state (Schema 3)

@_spi(InthInternal) public struct SessionWireStateAdapter: Codable, Equatable, Hashable, Sendable {
    public let kind: Policy.AdapterKind
    public let nativeInput: String?
    public let output: String
    public let version: String

    public init(kind: Policy.AdapterKind, nativeInput: String?, output: String, version: String) {
        self.kind = kind
        self.nativeInput = nativeInput
        self.output = output
        self.version = version
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        kind = try c.decode(Policy.AdapterKind.self, forKey: .kind)
        nativeInput = try c.decodeIfPresent(String.self, forKey: .nativeInput)
        output = try c.decode(String.self, forKey: .output)
        let decodedVersion = try c.decode(String.self, forKey: .version)
        guard SessionWire.isValidAdapterVersion(decodedVersion) else {
            throw DecodingError.dataCorruptedError(
                forKey: .version,
                in: c,
                debugDescription: "Expected a short adapter version token (^[A-Za-z0-9._-]{1,32}$), got '\(decodedVersion)'"
            )
        }
        version = decodedVersion
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(kind, forKey: .kind)
        try c.encode(nativeInput, forKey: .nativeInput)
        try c.encode(output, forKey: .output)
        try c.encode(version, forKey: .version)
    }

    private enum CodingKeys: String, CodingKey {
        case kind, nativeInput, output, version
    }
}

@_spi(InthInternal) public struct SessionWireStateAdapters: Codable, Equatable, Hashable, Sendable {
    public var device: [SessionWireStateAdapter]
    public var knownPerson: [SessionWireStateAdapter]

    public init(device: [SessionWireStateAdapter] = [], knownPerson: [SessionWireStateAdapter] = []) {
        self.device = device
        self.knownPerson = knownPerson
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        device = try c.decodeIfPresent([SessionWireStateAdapter].self, forKey: .device) ?? []
        knownPerson = try c.decodeIfPresent([SessionWireStateAdapter].self, forKey: .knownPerson) ?? []
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(device, forKey: .device)
        try c.encode(knownPerson, forKey: .knownPerson)
    }

    private enum CodingKeys: String, CodingKey {
        case device
        case knownPerson = "known-person"
    }
}

@_spi(InthInternal) public struct SessionWireState: Codable, Equatable, Hashable, Sendable {
    public struct Grant: Codable, Equatable, Hashable, Sendable {
        public let activity: Policy.Activity?
        public let actor: Policy.GrantBy
        public let at: String
        public let eventId: String
        public let legacy: Bool
        public let operation: String
        public let purpose: Policy.Purpose
        public let requestId: String
        public let scope: Policy.Scope
        public let seq: Int

        public init(
            activity: Policy.Activity? = nil,
            actor: Policy.GrantBy,
            at: String,
            eventId: String,
            legacy: Bool,
            operation: String,
            purpose: Policy.Purpose,
            requestId: String,
            scope: Policy.Scope,
            seq: Int
        ) {
            self.activity = activity
            self.actor = actor
            self.at = at
            self.eventId = eventId
            self.legacy = legacy
            self.operation = operation
            self.purpose = purpose
            self.requestId = requestId
            self.scope = scope
            self.seq = seq
        }
    }

    public struct Notice: Codable, Equatable, Hashable, Sendable {
        public enum Via: String, Codable, Equatable, Hashable, Sendable {
            case acknowledged, envelope
        }
        public let deliveredAt: String
        public let scope: Policy.Scope
        public let version: String
        public let via: Via

        public init(deliveredAt: String, scope: Policy.Scope, version: String, via: Via) {
            self.deliveredAt = deliveredAt
            self.scope = scope
            self.version = version
            self.via = via
        }
    }

    public struct Objection: Codable, Equatable, Hashable, Sendable {
        public let at: String
        public let eventId: String
        public let requestId: String
        public let scope: Policy.Scope
        public let seq: Int
        public let target: String

        public init(at: String, eventId: String, requestId: String, scope: Policy.Scope, seq: Int, target: String) {
            self.at = at
            self.eventId = eventId
            self.requestId = requestId
            self.scope = scope
            self.seq = seq
            self.target = target
        }
    }

    public struct PendingOptBackIn: Codable, Equatable, Hashable, Sendable {
        public let expiresAt: String
        public let requestId: String
        public let right: String
        public let scope: Policy.Scope

        public init(expiresAt: String, requestId: String, right: String, scope: Policy.Scope) {
            self.expiresAt = expiresAt
            self.requestId = requestId
            self.right = right
            self.scope = scope
        }
    }

    public struct Refusal: Codable, Equatable, Hashable, Sendable {
        public let activity: Policy.Activity?
        public let at: String
        public let eventId: String
        public let migratedVendorDenial: Bool
        public let operation: String
        public let purpose: Policy.Purpose
        public let requestId: String
        public let scope: Policy.Scope
        public let seq: Int

        public init(
            activity: Policy.Activity? = nil,
            at: String,
            eventId: String,
            migratedVendorDenial: Bool,
            operation: String,
            purpose: Policy.Purpose,
            requestId: String,
            scope: Policy.Scope,
            seq: Int
        ) {
            self.activity = activity
            self.at = at
            self.eventId = eventId
            self.migratedVendorDenial = migratedVendorDenial
            self.operation = operation
            self.purpose = purpose
            self.requestId = requestId
            self.scope = scope
            self.seq = seq
        }
    }

    public struct Right: Codable, Equatable, Hashable, Sendable {
        public let eventId: String
        public let exercisedAt: String
        public let requestId: String
        public let right: String
        public let scope: Policy.Scope
        public let seq: Int

        public init(eventId: String, exercisedAt: String, requestId: String, right: String, scope: Policy.Scope, seq: Int) {
            self.eventId = eventId
            self.exercisedAt = exercisedAt
            self.requestId = requestId
            self.right = right
            self.scope = scope
            self.seq = seq
        }
    }

    public struct Signal: Codable, Equatable, Hashable, Sendable {
        public enum Status: String, Codable, Equatable, Hashable, Sendable {
            case active
            case optedBackIn = "opted-back-in"
            case clear
        }
        public let activity: Policy.Activity
        public let firstSeenAt: String
        public let optedBackInAt: String?
        public let optedBackInRevision: String?
        public let requestId: String
        public let right: String
        public let scope: Policy.Scope
        public let seq: Int
        public let signal: Policy.SignalKind
        public let status: Status

        public init(
            activity: Policy.Activity,
            firstSeenAt: String,
            optedBackInAt: String?,
            optedBackInRevision: String?,
            requestId: String,
            right: String,
            scope: Policy.Scope,
            seq: Int,
            signal: Policy.SignalKind = .gpc,
            status: Status
        ) {
            self.activity = activity
            self.firstSeenAt = firstSeenAt
            self.optedBackInAt = optedBackInAt
            self.optedBackInRevision = optedBackInRevision
            self.requestId = requestId
            self.right = right
            self.scope = scope
            self.seq = seq
            self.signal = signal
            self.status = status
        }

        public func encode(to encoder: any Encoder) throws {
            var c = encoder.container(keyedBy: CodingKeys.self)
            try c.encode(activity, forKey: .activity)
            try c.encode(firstSeenAt, forKey: .firstSeenAt)
            try c.encode(optedBackInAt, forKey: .optedBackInAt)
            try c.encode(optedBackInRevision, forKey: .optedBackInRevision)
            try c.encode(requestId, forKey: .requestId)
            try c.encode(right, forKey: .right)
            try c.encode(scope, forKey: .scope)
            try c.encode(seq, forKey: .seq)
            try c.encode(signal, forKey: .signal)
            try c.encode(status, forKey: .status)
        }

        private enum CodingKeys: String, CodingKey {
            case activity, firstSeenAt, optedBackInAt, optedBackInRevision, requestId, right, scope, seq, signal, status
        }
    }

    public let adapters: SessionWireStateAdapters
    public let grants: [Grant]
    public let notices: [Notice]
    public let objections: [Objection]
    public let pendingOptBackIns: [PendingOptBackIn]
    public let refusals: [Refusal]
    public let revision: String
    public let revisions: Policy.Scoped<String>
    public let rights: [Right]
    public let signals: [Signal]

    public init(
        adapters: SessionWireStateAdapters = SessionWireStateAdapters(),
        grants: [Grant] = [],
        notices: [Notice] = [],
        objections: [Objection] = [],
        pendingOptBackIns: [PendingOptBackIn] = [],
        refusals: [Refusal] = [],
        revision: String = SessionWire.rootRevision,
        revisions: Policy.Scoped<String> = Policy.Scoped(device: SessionWire.rootRevision, knownPerson: SessionWire.rootRevision),
        rights: [Right] = [],
        signals: [Signal] = []
    ) {
        self.adapters = adapters
        self.grants = grants
        self.notices = notices
        self.objections = objections
        self.pendingOptBackIns = pendingOptBackIns
        self.refusals = refusals
        self.revision = revision
        self.revisions = revisions
        self.rights = rights
        self.signals = signals
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        adapters = try c.decodeIfPresent(SessionWireStateAdapters.self, forKey: .adapters) ?? SessionWireStateAdapters()
        grants = try c.decode([Grant].self, forKey: .grants)
        notices = try c.decode([Notice].self, forKey: .notices)
        objections = try c.decode([Objection].self, forKey: .objections)
        pendingOptBackIns = try c.decode([PendingOptBackIn].self, forKey: .pendingOptBackIns)
        refusals = try c.decode([Refusal].self, forKey: .refusals)
        revision = try c.decode(String.self, forKey: .revision)
        revisions = try c.decode(Policy.Scoped<String>.self, forKey: .revisions)
        rights = try c.decode([Right].self, forKey: .rights)
        signals = try c.decode([Signal].self, forKey: .signals)
    }

    public static func empty() -> SessionWireState { SessionWireState() }

    public func ofScope(_ scope: Policy.Scope) -> SessionWireState {
        SessionWireState(
            adapters: SessionWireStateAdapters(
                device: scope == .device ? adapters.device : [],
                knownPerson: scope == .knownPerson ? adapters.knownPerson : []
            ),
            grants: grants.filter { $0.scope == scope },
            notices: notices.filter { $0.scope == scope },
            objections: objections.filter { $0.scope == scope },
            pendingOptBackIns: pendingOptBackIns.filter { $0.scope == scope },
            refusals: refusals.filter { $0.scope == scope },
            revision: revision,
            revisions: Policy.Scoped(
                device: scope == .device ? revisions.device : Policy.rootRevision,
                knownPerson: scope == .knownPerson ? revisions.knownPerson : Policy.rootRevision
            ),
            rights: rights.filter { $0.scope == scope },
            signals: signals.filter { $0.scope == scope }
        )
    }

    private enum CodingKeys: String, CodingKey {
        case adapters, grants, notices, objections, pendingOptBackIns, refusals, revision, revisions, rights, signals
    }
}

@_spi(InthInternal) public struct SessionStateRequest: Codable, Equatable, Sendable {
    public let subjectId: String
    public let property: String?
    public let identityToken: String?

    public init(subjectId: String, property: String?, identityToken: String? = nil) {
        self.subjectId = subjectId
        self.property = property
        self.identityToken = identityToken
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(subjectId, forKey: .subjectId)
        try c.encode(property, forKey: .property)
        try c.encodeIfPresent(identityToken, forKey: .identityToken)
    }

    private enum CodingKeys: String, CodingKey {
        case subjectId, property, identityToken
    }
}

@_spi(InthInternal) public struct SessionStateResponse: Codable, Equatable, Sendable {
    public let state: SessionWireState

    public init(state: SessionWireState) {
        self.state = state
    }
}

// MARK: - /v1/consent/commands (Schema 3)

@_spi(InthInternal) public enum SessionCommandKind: String, Codable, Equatable, Hashable, Sendable {
    case consentSaved = "consent.saved"
    case noticeAcknowledged = "notice.acknowledged"
    case promptDismissed = "prompt.dismissed"
    case optOutRecorded = "opt_out.recorded"
    case optOutOptedBackIn = "opt_out.opted_back_in"
    case signalApplied = "signal.applied"
}

@_spi(InthInternal) public struct SessionDecision: Codable, Equatable, Hashable, Sendable {
    public let activity: Policy.Activity?
    public let constraintSources: [String]
    public let operation: String
    public let purpose: Policy.Purpose
    public let value: Bool

    public init(
        operation: String,
        purpose: Policy.Purpose,
        value: Bool,
        constraintSources: [String],
        activity: Policy.Activity? = nil
    ) {
        self.activity = activity
        self.constraintSources = constraintSources
        self.operation = operation
        self.purpose = purpose
        self.value = value
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encodeIfPresent(activity, forKey: .activity)
        try c.encode(constraintSources, forKey: .constraintSources)
        try c.encode(operation, forKey: .operation)
        try c.encode(purpose, forKey: .purpose)
        try c.encode(value, forKey: .value)
    }

    private enum CodingKeys: String, CodingKey {
        case activity, constraintSources, operation, purpose, value
    }
}

@_spi(InthInternal) public enum SessionWordingVariable: Equatable, Hashable, Sendable {
    case text(value: String)
    case count(value: Double, plural: String)
    case date(value: String, formatted: String)
}

extension SessionWordingVariable: Codable {
    private enum CodingKeys: String, CodingKey {
        case kind, value, plural, formatted
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        let kind = try c.decode(String.self, forKey: .kind)
        switch kind {
        case "text":
            self = .text(value: try c.decode(String.self, forKey: .value))
        case "count":
            self = .count(
                value: try c.decode(Double.self, forKey: .value),
                plural: try c.decode(String.self, forKey: .plural)
            )
        case "date":
            self = .date(
                value: try c.decode(String.self, forKey: .value),
                formatted: try c.decode(String.self, forKey: .formatted)
            )
        default:
            throw DecodingError.dataCorruptedError(forKey: .kind, in: c, debugDescription: "Unknown wording variable kind '\(kind)'")
        }
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        switch self {
        case let .text(value):
            try c.encode("text", forKey: .kind)
            try c.encode(value, forKey: .value)
        case let .count(value, plural):
            try c.encode("count", forKey: .kind)
            try c.encode(value, forKey: .value)
            try c.encode(plural, forKey: .plural)
        case let .date(value, formatted):
            try c.encode("date", forKey: .kind)
            try c.encode(value, forKey: .value)
            try c.encode(formatted, forKey: .formatted)
        }
    }
}

@_spi(InthInternal) public struct SessionCodeLabel: Codable, Equatable, Hashable, Sendable {
    public let nfc: Bool?
    public let slot: String
    public let source: String
    public let text: String?

    public init(slot: String, text: String?, nfc: Bool? = nil) {
        self.nfc = nfc
        self.slot = slot
        self.source = "code"
        self.text = text
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encodeIfPresent(nfc, forKey: .nfc)
        try c.encode(slot, forKey: .slot)
        try c.encode(source, forKey: .source)
        try c.encode(text, forKey: .text)
    }

    private enum CodingKeys: String, CodingKey {
        case nfc, slot, source, text
    }
}

@_spi(InthInternal) public struct SessionCommandWording: Codable, Equatable, Hashable, Sendable {
    public let codeLabels: [SessionCodeLabel]
    public let language: String
    public let slots: [String]
    public let templateSet: String
    public let variables: [String: SessionWordingVariable]

    public init(
        codeLabels: [SessionCodeLabel] = [],
        language: String,
        slots: [String],
        templateSet: String,
        variables: [String: SessionWordingVariable] = [:]
    ) {
        self.codeLabels = codeLabels
        self.language = language
        self.slots = slots
        self.templateSet = templateSet
        self.variables = variables
    }
}

/// One wire command sent in `POST /v1/consent/commands` (`V3WireCommand`).
@_spi(InthInternal) public struct SessionWireCommand: Codable, Equatable, Hashable, Sendable {
    public var action: Policy.Action
    public var actor: Policy.ActorInfo
    public var adapters: [Policy.ActAdapterRecord]?
    public var bindings: [Policy.SignalTargetBinding]?
    public var control: String?
    public var decisions: [SessionDecision]?
    public var envelope: String?
    public var expectedRevision: String
    public var idempotencyKey: String
    public var kind: SessionCommandKind
    public var notice: String?
    public var occurredAt: String
    public var requestId: String
    public var right: String?
    public var scope: Policy.Scope
    public var signal: Policy.SignalKind?
    public var source: Policy.ActSource?
    public var step: Policy.LiftStep?
    public var target: String
    public var viewRevision: String?
    public var wording: SessionCommandWording?

    public init(
        kind: SessionCommandKind,
        action: Policy.Action,
        target: String,
        scope: Policy.Scope,
        idempotencyKey: String,
        requestId: String,
        expectedRevision: String,
        occurredAt: String,
        actor: Policy.ActorInfo,
        source: Policy.ActSource? = nil,
        control: String? = nil,
        envelope: String? = nil,
        viewRevision: String? = nil,
        decisions: [SessionDecision]? = nil,
        wording: SessionCommandWording? = nil,
        notice: String? = nil,
        right: String? = nil,
        step: Policy.LiftStep? = nil,
        signal: Policy.SignalKind? = nil,
        bindings: [Policy.SignalTargetBinding]? = nil,
        adapters: [Policy.ActAdapterRecord]? = nil
    ) {
        self.kind = kind
        self.action = action
        self.target = target
        self.scope = scope
        self.idempotencyKey = idempotencyKey
        self.requestId = requestId
        self.expectedRevision = expectedRevision
        self.occurredAt = occurredAt
        self.actor = actor
        self.source = source
        self.control = control
        self.envelope = envelope
        self.viewRevision = viewRevision
        self.decisions = decisions
        self.wording = wording
        self.notice = notice
        self.right = right
        self.step = step
        self.signal = signal
        self.bindings = bindings
        self.adapters = adapters
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(action, forKey: .action)
        try c.encode(actor, forKey: .actor)
        try c.encodeIfPresent(adapters, forKey: .adapters)
        try c.encodeIfPresent(bindings, forKey: .bindings)
        try c.encodeIfPresent(control, forKey: .control)
        try c.encodeIfPresent(decisions, forKey: .decisions)
        try c.encodeIfPresent(envelope, forKey: .envelope)
        try c.encode(expectedRevision, forKey: .expectedRevision)
        try c.encode(idempotencyKey, forKey: .idempotencyKey)
        try c.encode(kind, forKey: .kind)
        try c.encodeIfPresent(notice, forKey: .notice)
        try c.encode(occurredAt, forKey: .occurredAt)
        try c.encode(requestId, forKey: .requestId)
        try c.encodeIfPresent(right, forKey: .right)
        try c.encode(scope, forKey: .scope)
        try c.encodeIfPresent(signal, forKey: .signal)
        try c.encodeIfPresent(source, forKey: .source)
        try c.encodeIfPresent(step, forKey: .step)
        try c.encode(target, forKey: .target)
        try c.encodeIfPresent(viewRevision, forKey: .viewRevision)
        try c.encodeIfPresent(wording, forKey: .wording)
    }

    private enum CodingKeys: String, CodingKey {
        case action, actor, adapters, bindings, control, decisions, envelope
        case expectedRevision, idempotencyKey, kind, notice, occurredAt
        case requestId, right, scope, signal, source, step, target
        case viewRevision, wording
    }
}

@_spi(InthInternal) public struct SessionShown: Codable, Equatable, Hashable, Sendable {
    public let age: String
    public let artifact: String
    public let language: String
    public let pending: [String]
    public let policy: String
    public let revisions: Policy.Scoped<String>
    public let territory: String?

    public init(
        age: String,
        artifact: String,
        language: String,
        pending: [String],
        policy: String,
        revisions: Policy.Scoped<String>,
        territory: String?
    ) {
        self.age = age
        self.artifact = artifact
        self.language = language
        self.pending = pending
        self.policy = policy
        self.revisions = revisions
        self.territory = territory
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(age, forKey: .age)
        try c.encode(artifact, forKey: .artifact)
        try c.encode(language, forKey: .language)
        try c.encode(pending, forKey: .pending)
        try c.encode(policy, forKey: .policy)
        try c.encode(revisions, forKey: .revisions)
        try c.encode(territory, forKey: .territory)
    }

    private enum CodingKeys: String, CodingKey {
        case age, artifact, language, pending, policy, revisions, territory
    }
}

@_spi(InthInternal) public struct SessionCommandBatch: Codable, Equatable, Sendable {
    public let commands: [SessionWireCommand]
    public var envelopeBody: Policy.Envelope?
    public var experiment: SessionExperimentRef?
    public var identityToken: String?
    public let observedSignals: [Policy.SignalKind]
    public let property: String?
    public let sdk: String
    public let shown: SessionShown
    public let subjectId: String

    public init(
        subjectId: String,
        property: String?,
        shown: SessionShown,
        sdk: String,
        identityToken: String? = nil,
        observedSignals: [Policy.SignalKind] = [],
        envelopeBody: Policy.Envelope? = nil,
        commands: [SessionWireCommand],
        experiment: SessionExperimentRef? = nil
    ) {
        self.subjectId = subjectId
        self.property = property
        self.shown = shown
        self.sdk = sdk
        self.identityToken = identityToken
        self.observedSignals = observedSignals
        self.envelopeBody = envelopeBody
        self.commands = commands
        self.experiment = experiment
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(commands, forKey: .commands)
        try c.encodeIfPresent(envelopeBody, forKey: .envelopeBody)
        try c.encodeIfPresent(experiment, forKey: .experiment)
        try c.encodeIfPresent(identityToken, forKey: .identityToken)
        try c.encode(observedSignals, forKey: .observedSignals)
        try c.encode(property, forKey: .property)
        try c.encode(sdk, forKey: .sdk)
        try c.encode(shown, forKey: .shown)
        try c.encode(subjectId, forKey: .subjectId)
    }

    private enum CodingKeys: String, CodingKey {
        case commands, envelopeBody, experiment, identityToken, observedSignals, property, sdk, shown, subjectId
    }
}

@_spi(InthInternal) public enum SessionCommandResult: Equatable, Sendable {
    case acknowledged(
        status: String, // "recorded" | "replayed"
        idempotencyKey: String,
        eventId: String,
        effective: Bool,
        resultingRevision: String,
        receipt: String?,
        verification: Policy.Verification,
        verificationReason: String?
    )
    case refused(idempotencyKey: String, code: String)

    public var idempotencyKey: String {
        switch self {
        case let .acknowledged(_, key, _, _, _, _, _, _), let .refused(key, _):
            return key
        }
    }
}

extension SessionCommandResult: Codable {
    private enum CodingKeys: String, CodingKey {
        case status, idempotencyKey, eventId, effective, resultingRevision
        case receipt, verification, verificationReason, code
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        let status = try c.decode(String.self, forKey: .status)
        let idempotencyKey = try c.decode(String.self, forKey: .idempotencyKey)
        if status == "refused" {
            self = .refused(
                idempotencyKey: idempotencyKey,
                code: try c.decode(String.self, forKey: .code)
            )
        } else if status == "recorded" || status == "replayed" {
            self = .acknowledged(
                status: status,
                idempotencyKey: idempotencyKey,
                eventId: try c.decode(String.self, forKey: .eventId),
                effective: try c.decode(Bool.self, forKey: .effective),
                resultingRevision: try c.decode(String.self, forKey: .resultingRevision),
                receipt: try c.decodeIfPresent(String.self, forKey: .receipt),
                verification: try c.decode(Policy.Verification.self, forKey: .verification),
                verificationReason: try c.decodeIfPresent(String.self, forKey: .verificationReason)
            )
        } else {
            throw DecodingError.dataCorruptedError(
                forKey: .status,
                in: c,
                debugDescription: "Unknown command result status '\(status)'"
            )
        }
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        switch self {
        case let .acknowledged(status, idempotencyKey, eventId, effective, resultingRevision, receipt, verification, verificationReason):
            try c.encode(status, forKey: .status)
            try c.encode(idempotencyKey, forKey: .idempotencyKey)
            try c.encode(eventId, forKey: .eventId)
            try c.encode(effective, forKey: .effective)
            try c.encode(resultingRevision, forKey: .resultingRevision)
            try c.encode(receipt, forKey: .receipt)
            try c.encode(verification, forKey: .verification)
            try c.encode(verificationReason, forKey: .verificationReason)
        case let .refused(idempotencyKey, code):
            try c.encode("refused", forKey: .status)
            try c.encode(idempotencyKey, forKey: .idempotencyKey)
            try c.encode(code, forKey: .code)
        }
    }
}

@_spi(InthInternal) public struct SessionCommandsResponse: Codable, Equatable, Sendable {
    public let currentArtifact: String?
    public let results: [SessionCommandResult]
    public let state: SessionWireState

    public init(
        results: [SessionCommandResult],
        state: SessionWireState,
        currentArtifact: String? = nil
    ) {
        self.currentArtifact = currentArtifact
        self.results = results
        self.state = state
    }
}
