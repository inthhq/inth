import Foundation

// MARK: - Core Vocabulary Types

extension Policy {
    /// A processing purpose defined by the policy engine.
    public enum Purpose: String, CaseIterable, Codable, Hashable, Sendable {
        case necessary
        case functionality
        case experience
        case analytics
        case marketing

        var syntheticOperationKey: String { "purpose:\(rawValue)" }
    }

    /// A non-necessary purpose that a visitor can opt in to or out of.
    public enum OptionalPurpose: String, CaseIterable, Codable, Hashable, Sendable {
        case functionality
        case experience
        case analytics
        case marketing

        var purpose: Purpose {
            switch self {
            case .functionality: return .functionality
            case .experience: return .experience
            case .analytics: return .analytics
            case .marketing: return .marketing
            }
        }
    }

    /// A regulated activity governed by policy rules.
    public enum Activity: String, CaseIterable, Codable, Hashable, Sendable {
        case deviceAccess = "device-access"
        case processing
        case sale
        case share
        case targetedAds = "targeted-ads"
        case profiling
        case sensitiveUse = "sensitive-use"
    }

    /// The legal requirement on an operation for a purpose and activity.
    public enum Requirement: String, CaseIterable, Codable, Hashable, Sendable {
        case exempt
        case notice
        case canObject = "can-object"
        case optOut = "opt-out"
        case consent
        case prohibited

        public init(from decoder: any Decoder) throws {
            let container = try decoder.singleValueContainer()
            let raw = try container.decode(String.self)
            if raw == "objectable" {
                self = .canObject
                return
            }
            guard let parsed = Self(rawValue: raw) else {
                throw DecodingError.dataCorruptedError(
                    in: container,
                    debugDescription: "Unknown requirement: \(raw)"
                )
            }
            self = parsed
        }
    }

    /// Who may satisfy a consent constraint (spec D16).
    public enum Actor: String, CaseIterable, Codable, Hashable, Sendable {
        case person
        case guardian
        case `self` = "self"
    }

    /// A supported consent adapter kind.
    public enum AdapterKind: String, CaseIterable, Codable, Hashable, Sendable {
        case googleConsentMode = "google-consent-mode"
        case iabGPP = "iab-gpp"
        case iabTCF = "iab-tcf"
    }

    /// The scope of a consent record, act, notice, or revision.
    public enum Scope: String, CaseIterable, Codable, Hashable, Sendable {
        case device
        case knownPerson = "known-person"
    }

    /// The privacy signal kind supported by the engine.
    public enum SignalKind: String, CaseIterable, Codable, Hashable, Sendable {
        case gpc
    }

    /// How a policy handles Global Privacy Control for an activity.
    public enum GPCHandling: String, CaseIterable, Codable, Hashable, Sendable {
        case ignored
        case honored
        case required
    }

    /// Position of a Card container.
    public enum CardPosition: String, CaseIterable, Codable, Hashable, Sendable {
        case start
        case end
        case center
    }

    /// Viewport edge of a Banner container.
    public enum BannerEdge: String, CaseIterable, Codable, Hashable, Sendable {
        case top
        case bottom
    }

    /// Viewport side a Drawer slides in from.
    public enum DrawerSide: String, CaseIterable, Codable, Hashable, Sendable {
        case top
        case bottom
        case start
        case end
    }

    /// Whether a Banner or Drawer floats with rounded corners or runs flush.
    public enum EdgeStyle: String, CaseIterable, Codable, Hashable, Sendable {
        case inset
        case flush
    }

    /// The prompt container chosen by the site's presentation config.
    public enum Container: Equatable, Hashable, Sendable {
        case card(position: CardPosition)
        case banner(edge: BannerEdge)
        case drawer(side: DrawerSide)
    }

    /// Half-open time interval `[from, until)`.
    public struct Interval: Codable, Equatable, Hashable, Sendable {
        public let from: String
        public let until: String?

        public init(from: String, until: String? = nil) {
            self.from = from
            self.until = until
        }

        public func encode(to encoder: any Encoder) throws {
            var container = encoder.container(keyedBy: CodingKeys.self)
            try container.encode(from, forKey: .from)
            try container.encodeIfPresent(until, forKey: .until)
        }

        private enum CodingKeys: String, CodingKey {
            case from, until
        }
    }

    /// Half-open whole-year age range `[atLeast, below)`.
    public struct AgeRange: Codable, Equatable, Hashable, Sendable {
        public let atLeast: Int?
        public let below: Int?

        public init(atLeast: Int? = nil, below: Int? = nil) {
            self.atLeast = atLeast
            self.below = below
        }

        public func encode(to encoder: any Encoder) throws {
            var container = encoder.container(keyedBy: CodingKeys.self)
            try container.encodeIfPresent(atLeast, forKey: .atLeast)
            try container.encodeIfPresent(below, forKey: .below)
        }

        private enum CodingKeys: String, CodingKey {
            case atLeast, below
        }
    }

    /// An age input passed to resolution: either `"unknown"` or a half-open range.
    public enum AgeInput: Equatable, Hashable, Sendable {
        case unknown
        case range(AgeRange)
    }

    /// Localized title and summary attached to a rule or right row.
    public struct DisplayText: Codable, Equatable, Hashable, Sendable {
        public let title: String
        public let summary: String

        public init(title: String, summary: String) {
            self.title = title
            self.summary = summary
        }
    }
}

extension Policy.Container: Codable {
    private enum CodingKeys: String, CodingKey {
        case type, position, edge, side
    }

    public init(from decoder: any Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        let type = try container.decode(String.self, forKey: .type)
        switch type {
        case "card":
            self = .card(position: try container.decode(Policy.CardPosition.self, forKey: .position))
        case "banner", "pill":
            // The native presenters draw no pill yet, so a pill reads as a banner on its edge.
            self = .banner(edge: try container.decode(Policy.BannerEdge.self, forKey: .edge))
        case "drawer":
            self = .drawer(side: try container.decode(Policy.DrawerSide.self, forKey: .side))
        default:
            throw DecodingError.dataCorruptedError(
                forKey: .type,
                in: container,
                debugDescription: "Unknown container type '\(type)'"
            )
        }
    }

    public func encode(to encoder: any Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        switch self {
        case let .card(position):
            try container.encode("card", forKey: .type)
            try container.encode(position, forKey: .position)
        case let .banner(edge):
            try container.encode("banner", forKey: .type)
            try container.encode(edge, forKey: .edge)
        case let .drawer(side):
            try container.encode("drawer", forKey: .type)
            try container.encode(side, forKey: .side)
        }
    }
}

extension Policy.AgeInput: Codable {
    public init(from decoder: any Decoder) throws {
        let single = try decoder.singleValueContainer()
        if let literal = try? single.decode(String.self) {
            guard literal == "unknown" else {
                throw DecodingError.dataCorruptedError(
                    in: single,
                    debugDescription: "Unknown age input string '\(literal)'"
                )
            }
            self = .unknown
            return
        }
        self = .range(try single.decode(Policy.AgeRange.self))
    }

    public func encode(to encoder: any Encoder) throws {
        var single = encoder.singleValueContainer()
        switch self {
        case .unknown:
            try single.encode("unknown")
        case let .range(range):
            try single.encode(range)
        }
    }
}

// MARK: - Resolved Policy Types

extension Policy {
    /// How the visitor's territory matched release coverage.
    public struct CoverageStatus: Equatable, Hashable, Sendable {
        public enum Status: String, CaseIterable, Codable, Hashable, Sendable {
            case active
            case expired
            case fallback
            case unknown
        }

        public let territory: String?
        public let status: Status
        public let entry: Interval?

        public init(territory: String?, status: Status, entry: Interval? = nil) {
            self.territory = territory
            self.status = status
            self.entry = entry
        }
    }

    /// The caller's age input alongside its release-normalized age cell.
    public struct ResolvedAge: Codable, Equatable, Hashable, Sendable {
        public let input: AgeInput
        public let normalised: AgeInput

        public init(input: AgeInput, normalised: AgeInput) {
            self.input = input
            self.normalised = normalised
        }
    }

    /// One operation present in a resolved policy.
    public struct ResolvedOperation: Equatable, Hashable, Sendable {
        public let key: String
        public let service: String?
        public let vendor: String?
        public let purposes: [Purpose]
        public let synthetic: Bool
        public let activitiesByPack: [String: [Activity]]
        public let requires: [String]?

        public init(
            key: String,
            service: String?,
            vendor: String?,
            purposes: [Purpose],
            synthetic: Bool,
            activitiesByPack: [String: [Activity]],
            requires: [String]? = nil
        ) {
            self.key = key
            self.service = service
            self.vendor = vendor
            self.purposes = purposes
            self.synthetic = synthetic
            self.activitiesByPack = activitiesByPack
            self.requires = requires
        }
    }

    /// One resolved constraint emitted for an operation, purpose, and activity.
    public struct Constraint: Codable, Equatable, Hashable, Sendable {
        public let operation: String
        public let purpose: Purpose
        public let activity: Activity
        public let requirement: Requirement
        public let grantBy: Actor
        public let separate: Bool
        public let pack: String
        public let sources: [String]

        public init(
            operation: String,
            purpose: Purpose,
            activity: Activity,
            requirement: Requirement,
            grantBy: Actor,
            separate: Bool,
            pack: String,
            sources: [String]
        ) {
            self.operation = operation
            self.purpose = purpose
            self.activity = activity
            self.requirement = requirement
            self.grantBy = grantBy
            self.separate = separate
            self.pack = pack
            self.sources = sources
        }
    }

    /// An operation, purpose, and activity targeted by a right.
    public struct RightTarget: Codable, Equatable, Hashable, Sendable {
        public let operation: String
        public let purpose: Purpose
        public let activity: Activity

        public init(operation: String, purpose: Purpose, activity: Activity) {
            self.operation = operation
            self.purpose = purpose
            self.activity = activity
        }
    }

    /// Optional statutory icon shown beside a right link.
    public enum RightIcon: String, CaseIterable, Codable, Hashable, Sendable {
        case caPrivacyOptions = "ca-privacy-options"
    }

    /// Where a right link may be placed.
    public enum RightPlacement: String, CaseIterable, Codable, Hashable, Sendable {
        case persistentLink = "persistent-link"
        case settings
        case firstLayer = "first-layer"
    }

    /// Scopes in which a right applies.
    public enum RightScope: String, CaseIterable, Codable, Hashable, Sendable {
        case device
        case knownPerson = "known-person"
        case both
    }

    /// A resolved statutory right and the operations it targets.
    public struct ResolvedRight: Equatable, Hashable, Sendable {
        public let id: String
        public let key: String
        public let pack: String
        public let activities: [Activity]
        public let titles: [String: String]
        public let icon: RightIcon?
        public let alternativeGroup: String?
        public let placement: [RightPlacement]
        public let scope: RightScope
        public let twoStepOptBackIn: Bool?
        public let agentPermissionMayBeRequired: Bool?
        public let sources: [String]
        public let effective: Interval?
        public let display: [String: DisplayText]?
        public let targets: [RightTarget]

        public init(
            id: String,
            key: String,
            pack: String,
            activities: [Activity],
            titles: [String: String],
            icon: RightIcon? = nil,
            alternativeGroup: String? = nil,
            placement: [RightPlacement],
            scope: RightScope,
            twoStepOptBackIn: Bool? = nil,
            agentPermissionMayBeRequired: Bool? = nil,
            sources: [String],
            effective: Interval? = nil,
            display: [String: DisplayText]? = nil,
            targets: [RightTarget]
        ) {
            self.id = id
            self.key = key
            self.pack = pack
            self.activities = activities
            self.titles = titles
            self.icon = icon
            self.alternativeGroup = alternativeGroup
            self.placement = placement
            self.scope = scope
            self.twoStepOptBackIn = twoStepOptBackIn
            self.agentPermissionMayBeRequired = agentPermissionMayBeRequired
            self.sources = sources
            self.effective = effective
            self.display = display
            self.targets = targets
        }
    }

    /// A GPC handling entry bound to an activity and offered right.
    public struct SignalBinding: Codable, Equatable, Hashable, Sendable {
        public enum Handling: String, CaseIterable, Codable, Hashable, Sendable {
            case honored
            case required
        }

        public let signal: SignalKind
        public let activity: Activity
        public let handling: Handling
        public let right: String

        public init(signal: SignalKind, activity: Activity, handling: Handling, right: String) {
            self.signal = signal
            self.activity = activity
            self.handling = handling
            self.right = right
        }
    }

    /// Placement of a policy notice.
    public enum NoticePlacement: String, CaseIterable, Codable, Hashable, Sendable {
        case firstLayer = "first-layer"
        case persistentLink = "persistent-link"
    }

    /// A versioned notice for one scope and set of disclosed operations.
    public struct NoticeVersion: Codable, Equatable, Hashable, Sendable {
        public let id: String
        public let version: String
        public let placement: NoticePlacement
        public let scope: Scope
        public let operations: [String]

        public init(id: String, version: String, placement: NoticePlacement, scope: Scope, operations: [String]) {
            self.id = id
            self.version = version
            self.placement = placement
            self.scope = scope
            self.operations = operations
        }
    }

    /// First-layer floor duty value.
    public enum FirstLayerFloor: String, CaseIterable, Codable, Hashable, Sendable {
        case none
        case notice
        case choice
    }

    /// Whether preselected switches or page blocking are permitted.
    public enum PermissionSetting: String, CaseIterable, Codable, Hashable, Sendable {
        case forbidden
        case allowed
    }

    /// What closing or continuing past a prompt records.
    public enum DismissBehavior: String, CaseIterable, Codable, Hashable, Sendable {
        case nothing
        case refuse
    }

    /// Where objection switches are placed.
    public enum ObjectionPlacement: String, CaseIterable, Codable, Hashable, Sendable {
        case settings
        case firstLayer = "first-layer"
    }

    /// Vendor disclosure and control granularity.
    public enum VendorsSetting: String, CaseIterable, Codable, Hashable, Sendable {
        case none
        case named
        case choice
    }

    /// Record fields forbidden by a duty.
    public enum RecordField: String, CaseIterable, Codable, Hashable, Sendable {
        case ipAddress
        case userAgent
    }

    /// Whether recording the visitor's language is required or optional.
    public enum RecordLanguage: String, CaseIterable, Codable, Hashable, Sendable {
        case required
        case optional
    }

    /// Whether automated agents may grant consent without person confirmation.
    public enum AgentsGrant: String, CaseIterable, Codable, Hashable, Sendable {
        case needsPerson = "needs-person"
        case allowed
    }

    /// A GPC duty entry on a resolved policy.
    public struct GPCEntry: Codable, Equatable, Hashable, Sendable {
        public let activity: Activity
        public let handling: GPCHandling

        public init(activity: Activity, handling: GPCHandling) {
            self.activity = activity
            self.handling = handling
        }
    }

    /// Merged settings on a resolved policy.
    public struct ResolvedSettings: Equatable, Hashable, Sendable {
        public let firstLayerFloor: FirstLayerFloor?
        public let rejectOnFirstLayer: Bool?
        public let equalProminence: Bool?
        public let preselected: PermissionSetting?
        public let pageBlocking: PermissionSetting?
        public let onClose: DismissBehavior?
        public let onContinue: DismissBehavior?
        public let objectionPlacement: ObjectionPlacement?
        public let noticeAtCollection: Bool?
        public let vendors: VendorsSetting?
        public let languagesOffer: [String]?
        public let languageDefault: String?
        public let consentMax: [String]?
        public let refusalMin: [String]?
        public let noticeRepeat: [String]?
        public let recordRetentionMin: [String]?
        public let recordRetentionMax: [String]?
        public let recordFieldsForbidden: [RecordField]?
        public let recordLanguage: RecordLanguage?
        public let gpc: [GPCEntry]?
        public let signalStatus: Bool?
        public let agentsGrant: AgentsGrant?
        public let unknownAgeAs: Int?
        public let invalidateGrantsBefore: [Purpose: String]?

        public init(
            firstLayerFloor: FirstLayerFloor? = nil,
            rejectOnFirstLayer: Bool? = nil,
            equalProminence: Bool? = nil,
            preselected: PermissionSetting? = nil,
            pageBlocking: PermissionSetting? = nil,
            onClose: DismissBehavior? = nil,
            onContinue: DismissBehavior? = nil,
            objectionPlacement: ObjectionPlacement? = nil,
            noticeAtCollection: Bool? = nil,
            vendors: VendorsSetting? = nil,
            languagesOffer: [String]? = nil,
            languageDefault: String? = nil,
            consentMax: [String]? = nil,
            refusalMin: [String]? = nil,
            noticeRepeat: [String]? = nil,
            recordRetentionMin: [String]? = nil,
            recordRetentionMax: [String]? = nil,
            recordFieldsForbidden: [RecordField]? = nil,
            recordLanguage: RecordLanguage? = nil,
            gpc: [GPCEntry]? = nil,
            signalStatus: Bool? = nil,
            agentsGrant: AgentsGrant? = nil,
            unknownAgeAs: Int? = nil,
            invalidateGrantsBefore: [Purpose: String]? = nil
        ) {
            self.firstLayerFloor = firstLayerFloor
            self.rejectOnFirstLayer = rejectOnFirstLayer
            self.equalProminence = equalProminence
            self.preselected = preselected
            self.pageBlocking = pageBlocking
            self.onClose = onClose
            self.onContinue = onContinue
            self.objectionPlacement = objectionPlacement
            self.noticeAtCollection = noticeAtCollection
            self.vendors = vendors
            self.languagesOffer = languagesOffer
            self.languageDefault = languageDefault
            self.consentMax = consentMax
            self.refusalMin = refusalMin
            self.noticeRepeat = noticeRepeat
            self.recordRetentionMin = recordRetentionMin
            self.recordRetentionMax = recordRetentionMax
            self.recordFieldsForbidden = recordFieldsForbidden
            self.recordLanguage = recordLanguage
            self.gpc = gpc
            self.signalStatus = signalStatus
            self.agentsGrant = agentsGrant
            self.unknownAgeAs = unknownAgeAs
            self.invalidateGrantsBefore = invalidateGrantsBefore
        }
    }

    /// One adapter entry resolved for a place.
    public struct ResolvedAdapter: Equatable, Hashable, Sendable {
        public let kind: AdapterKind
        public let version: String
        public let options: [String: Value]?

        public init(kind: AdapterKind, version: String, options: [String: Value]? = nil) {
            self.kind = kind
            self.version = version
            self.options = options
        }
    }

    /// A policy resolved on the server for a visitor's place, age, and instant.
    ///
    /// Decoding builds an internal index once so repeated `gate`, `envelope`,
    /// and `applyCommand` calls avoid rescanning operations and constraints.
    public struct ResolvedPolicy: Sendable {
        public let engine: String
        public let artifact: String
        public let coverage: CoverageStatus
        public let age: ResolvedAge
        public let operations: [ResolvedOperation]
        public let constraints: [Constraint]
        public let rights: [ResolvedRight]
        public let signals: [SignalBinding]
        public let settings: ResolvedSettings
        public let notices: [NoticeVersion]
        public let templateSet: String?
        public let reaskAfter: String?
        public let agentOptOutRequiresSignedPermission: Bool
        public let container: Container
        public let edgeStyle: EdgeStyle
        public let close: Bool
        public let block: Bool
        public let preselected: [OptionalPurpose]
        public let appearance: Value?
        public let terms: [String: [String: String]]?
        public let adapters: [ResolvedAdapter]?
        public let hash: String
        public let explain: Value?

        let index: Index

        enum Granularity: Equatable, Sendable {
            case purpose
            case operation
        }

        struct SignalBindingKey: Hashable, Sendable {
            let activity: Activity
            let right: String
        }

        struct Index: Sendable {
            let operationsByKey: [String: ResolvedOperation]
            let constraintsByOperation: [String: [Constraint]]
            let granularityByPurpose: [Purpose: Granularity]
            let rightsByID: [String: ResolvedRight]
            let signalBindings: Set<SignalBindingKey>
        }

        public init(
            engine: String,
            artifact: String,
            coverage: CoverageStatus,
            age: ResolvedAge,
            operations: [ResolvedOperation],
            constraints: [Constraint],
            rights: [ResolvedRight],
            signals: [SignalBinding],
            settings: ResolvedSettings,
            notices: [NoticeVersion],
            templateSet: String?,
            reaskAfter: String? = nil,
            agentOptOutRequiresSignedPermission: Bool,
            container: Container,
            edgeStyle: EdgeStyle,
            close: Bool,
            block: Bool,
            preselected: [OptionalPurpose],
            appearance: Value? = nil,
            terms: [String: [String: String]]? = nil,
            adapters: [ResolvedAdapter]? = nil,
            hash: String,
            explain: Value? = nil
        ) {
            self.engine = engine
            self.artifact = artifact
            self.coverage = coverage
            self.age = age
            self.operations = operations
            self.constraints = constraints
            self.rights = rights
            self.signals = signals
            self.settings = settings
            self.notices = notices
            self.templateSet = templateSet
            self.reaskAfter = reaskAfter
            self.agentOptOutRequiresSignedPermission = agentOptOutRequiresSignedPermission
            self.container = container
            self.edgeStyle = edgeStyle
            self.close = close
            self.block = block
            self.preselected = preselected
            self.appearance = appearance
            self.terms = terms
            self.adapters = adapters
            self.hash = hash
            self.explain = explain
            self.index = Self.buildIndex(
                operations: operations,
                constraints: constraints,
                rights: rights,
                signals: signals,
                vendors: settings.vendors
            )
        }

        static func buildIndex(
            operations: [ResolvedOperation],
            constraints: [Constraint],
            rights: [ResolvedRight],
            signals: [SignalBinding],
            vendors: VendorsSetting?
        ) -> Index {
            var opsByKey: [String: ResolvedOperation] = [:]
            opsByKey.reserveCapacity(operations.count)
            for op in operations {
                opsByKey[op.key] = op
            }
            var byOp: [String: [Constraint]] = [:]
            for c in constraints {
                byOp[c.operation, default: []].append(c)
            }
            var granularity: [Purpose: Granularity] = [:]
            for op in operations {
                for purpose in op.purposes where granularity[purpose] == nil {
                    granularity[purpose] = purposeGranularity(
                        vendors: vendors,
                        operations: operations,
                        constraintsByOperation: byOp,
                        purpose: purpose
                    )
                }
            }
            var rightsByID: [String: ResolvedRight] = [:]
            rightsByID.reserveCapacity(rights.count)
            for right in rights {
                rightsByID[right.id] = right
            }
            var bindingKeys = Set<SignalBindingKey>()
            bindingKeys.reserveCapacity(signals.count)
            for signal in signals {
                bindingKeys.insert(SignalBindingKey(activity: signal.activity, right: signal.right))
            }
            return Index(
                operationsByKey: opsByKey,
                constraintsByOperation: byOp,
                granularityByPurpose: granularity,
                rightsByID: rightsByID,
                signalBindings: bindingKeys
            )
        }

        /// Consent per operation when `vendors == .choice` or the purpose mixes
        /// requirements across its site operations; else per purpose (spec §3).
        /// A purpose with no declared services of its own has only `purpose:<q>`,
        /// which remains per purpose even when `vendors == .choice`.
        static func purposeGranularity(
            vendors: VendorsSetting?,
            operations: [ResolvedOperation],
            constraintsByOperation: [String: [Constraint]],
            purpose: Purpose
        ) -> Granularity {
            let siteOps = operations.filter {
                !$0.synthetic && !$0.key.hasPrefix("purpose:") && $0.purposes.contains(purpose)
            }
            if siteOps.isEmpty {
                return .purpose
            }
            if vendors == .choice {
                return .operation
            }
            var signatures = Set<String>()
            for op in siteOps {
                let reqs = (constraintsByOperation[op.key] ?? [])
                    .filter { $0.purpose == purpose }
                    .map(\.requirement.rawValue)
                let signature = Set(reqs).sorted(by: PolicyDigest.compareUTF16).joined(separator: ",")
                signatures.insert(signature)
            }
            return signatures.count > 1 ? .operation : .purpose
        }
    }
}

// MARK: - Explicit Codable Conformances (Exact Absent vs. Explicit Null)

struct PolicyDynamicCodingKey: CodingKey {
    let stringValue: String
    let intValue: Int?

    init(stringValue: String) {
        self.stringValue = stringValue
        self.intValue = nil
    }

    init?(intValue: Int) {
        self.stringValue = String(intValue)
        self.intValue = intValue
    }
}

extension Policy.CoverageStatus: Codable {
    private enum CodingKeys: String, CodingKey {
        case territory, status, entry
    }

    public init(from decoder: any Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        territory = try container.decode(String?.self, forKey: .territory)
        status = try container.decode(Status.self, forKey: .status)
        entry = try container.decodeIfPresent(Policy.Interval.self, forKey: .entry)
    }

    public func encode(to encoder: any Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        try container.encode(territory, forKey: .territory)
        try container.encode(status, forKey: .status)
        try container.encodeIfPresent(entry, forKey: .entry)
    }
}

extension Policy.ResolvedOperation: Codable {
    private enum CodingKeys: String, CodingKey {
        case key, service, vendor, purposes, synthetic, activitiesByPack, requires
    }

    public init(from decoder: any Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        key = try container.decode(String.self, forKey: .key)
        service = try container.decode(String?.self, forKey: .service)
        vendor = try container.decode(String?.self, forKey: .vendor)
        purposes = try container.decode([Policy.Purpose].self, forKey: .purposes)
        synthetic = try container.decode(Bool.self, forKey: .synthetic)
        activitiesByPack = try container.decode([String: [Policy.Activity]].self, forKey: .activitiesByPack)
        requires = try container.decodeIfPresent([String].self, forKey: .requires)
    }

    public func encode(to encoder: any Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        try container.encode(key, forKey: .key)
        try container.encode(service, forKey: .service)
        try container.encode(vendor, forKey: .vendor)
        try container.encode(purposes, forKey: .purposes)
        try container.encode(synthetic, forKey: .synthetic)
        try container.encode(activitiesByPack, forKey: .activitiesByPack)
        try container.encodeIfPresent(requires, forKey: .requires)
    }
}

extension Policy.ResolvedRight: Codable {
    private enum CodingKeys: String, CodingKey {
        case id, key, pack, activities, titles, icon, alternativeGroup
        case placement, scope, twoStepOptBackIn, agentPermissionMayBeRequired
        case sources, effective, display, targets
    }

    public init(from decoder: any Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        id = try container.decode(String.self, forKey: .id)
        key = try container.decode(String.self, forKey: .key)
        pack = try container.decode(String.self, forKey: .pack)
        activities = try container.decode([Policy.Activity].self, forKey: .activities)
        titles = try container.decode([String: String].self, forKey: .titles)
        icon = try container.decodeIfPresent(Policy.RightIcon.self, forKey: .icon)
        alternativeGroup = try container.decodeIfPresent(String.self, forKey: .alternativeGroup)
        placement = try container.decode([Policy.RightPlacement].self, forKey: .placement)
        scope = try container.decode(Policy.RightScope.self, forKey: .scope)
        twoStepOptBackIn = try container.decodeIfPresent(Bool.self, forKey: .twoStepOptBackIn)
        agentPermissionMayBeRequired = try container.decodeIfPresent(Bool.self, forKey: .agentPermissionMayBeRequired)
        sources = try container.decode([String].self, forKey: .sources)
        effective = try container.decodeIfPresent(Policy.Interval.self, forKey: .effective)
        display = try container.decodeIfPresent([String: Policy.DisplayText].self, forKey: .display)
        targets = try container.decode([Policy.RightTarget].self, forKey: .targets)
    }

    public func encode(to encoder: any Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        try container.encode(id, forKey: .id)
        try container.encode(key, forKey: .key)
        try container.encode(pack, forKey: .pack)
        try container.encode(activities, forKey: .activities)
        try container.encode(titles, forKey: .titles)
        try container.encodeIfPresent(icon, forKey: .icon)
        try container.encodeIfPresent(alternativeGroup, forKey: .alternativeGroup)
        try container.encode(placement, forKey: .placement)
        try container.encode(scope, forKey: .scope)
        try container.encodeIfPresent(twoStepOptBackIn, forKey: .twoStepOptBackIn)
        try container.encodeIfPresent(agentPermissionMayBeRequired, forKey: .agentPermissionMayBeRequired)
        try container.encode(sources, forKey: .sources)
        try container.encodeIfPresent(effective, forKey: .effective)
        try container.encodeIfPresent(display, forKey: .display)
        try container.encode(targets, forKey: .targets)
    }
}

extension Policy.ResolvedSettings: Codable {
    private enum CodingKeys: String, CodingKey {
        case firstLayerFloor, rejectOnFirstLayer, equalProminence
        case preselected, pageBlocking, onClose, onContinue
        case objectionPlacement, noticeAtCollection, vendors
        case languagesOffer, languageDefault
        case consentMax, refusalMin, noticeRepeat
        case recordRetentionMin, recordRetentionMax
        case recordFieldsForbidden, recordLanguage
        case gpc, signalStatus, agentsGrant, unknownAgeAs
        case invalidateGrantsBefore
    }

    public init(from decoder: any Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        firstLayerFloor = try container.decodeIfPresent(Policy.FirstLayerFloor.self, forKey: .firstLayerFloor)
        rejectOnFirstLayer = try container.decodeIfPresent(Bool.self, forKey: .rejectOnFirstLayer)
        equalProminence = try container.decodeIfPresent(Bool.self, forKey: .equalProminence)
        preselected = try container.decodeIfPresent(Policy.PermissionSetting.self, forKey: .preselected)
        pageBlocking = try container.decodeIfPresent(Policy.PermissionSetting.self, forKey: .pageBlocking)
        onClose = try container.decodeIfPresent(Policy.DismissBehavior.self, forKey: .onClose)
        onContinue = try container.decodeIfPresent(Policy.DismissBehavior.self, forKey: .onContinue)
        objectionPlacement = try container.decodeIfPresent(Policy.ObjectionPlacement.self, forKey: .objectionPlacement)
        noticeAtCollection = try container.decodeIfPresent(Bool.self, forKey: .noticeAtCollection)
        vendors = try container.decodeIfPresent(Policy.VendorsSetting.self, forKey: .vendors)
        languagesOffer = try container.decodeIfPresent([String].self, forKey: .languagesOffer)
        languageDefault = try container.decodeIfPresent(String.self, forKey: .languageDefault)
        consentMax = try container.decodeIfPresent([String].self, forKey: .consentMax)
        refusalMin = try container.decodeIfPresent([String].self, forKey: .refusalMin)
        noticeRepeat = try container.decodeIfPresent([String].self, forKey: .noticeRepeat)
        recordRetentionMin = try container.decodeIfPresent([String].self, forKey: .recordRetentionMin)
        recordRetentionMax = try container.decodeIfPresent([String].self, forKey: .recordRetentionMax)
        recordFieldsForbidden = try container.decodeIfPresent([Policy.RecordField].self, forKey: .recordFieldsForbidden)
        recordLanguage = try container.decodeIfPresent(Policy.RecordLanguage.self, forKey: .recordLanguage)
        gpc = try container.decodeIfPresent([Policy.GPCEntry].self, forKey: .gpc)
        signalStatus = try container.decodeIfPresent(Bool.self, forKey: .signalStatus)
        agentsGrant = try container.decodeIfPresent(Policy.AgentsGrant.self, forKey: .agentsGrant)
        unknownAgeAs = try container.decodeIfPresent(Int.self, forKey: .unknownAgeAs)
        if container.contains(.invalidateGrantsBefore) {
            let mapContainer = try container.nestedContainer(keyedBy: PolicyDynamicCodingKey.self, forKey: .invalidateGrantsBefore)
            var map: [Policy.Purpose: String] = [:]
            for key in mapContainer.allKeys {
                guard let purpose = Policy.Purpose(rawValue: key.stringValue) else {
                    throw DecodingError.dataCorruptedError(
                        forKey: key,
                        in: mapContainer,
                        debugDescription: "Unknown purpose '\(key.stringValue)' in invalidateGrantsBefore"
                    )
                }
                map[purpose] = try mapContainer.decode(String.self, forKey: key)
            }
            invalidateGrantsBefore = map
        } else {
            invalidateGrantsBefore = nil
        }
    }

    public func encode(to encoder: any Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        try container.encodeIfPresent(firstLayerFloor, forKey: .firstLayerFloor)
        try container.encodeIfPresent(rejectOnFirstLayer, forKey: .rejectOnFirstLayer)
        try container.encodeIfPresent(equalProminence, forKey: .equalProminence)
        try container.encodeIfPresent(preselected, forKey: .preselected)
        try container.encodeIfPresent(pageBlocking, forKey: .pageBlocking)
        try container.encodeIfPresent(onClose, forKey: .onClose)
        try container.encodeIfPresent(onContinue, forKey: .onContinue)
        try container.encodeIfPresent(objectionPlacement, forKey: .objectionPlacement)
        try container.encodeIfPresent(noticeAtCollection, forKey: .noticeAtCollection)
        try container.encodeIfPresent(vendors, forKey: .vendors)
        try container.encodeIfPresent(languagesOffer, forKey: .languagesOffer)
        try container.encodeIfPresent(languageDefault, forKey: .languageDefault)
        try container.encodeIfPresent(consentMax, forKey: .consentMax)
        try container.encodeIfPresent(refusalMin, forKey: .refusalMin)
        try container.encodeIfPresent(noticeRepeat, forKey: .noticeRepeat)
        try container.encodeIfPresent(recordRetentionMin, forKey: .recordRetentionMin)
        try container.encodeIfPresent(recordRetentionMax, forKey: .recordRetentionMax)
        try container.encodeIfPresent(recordFieldsForbidden, forKey: .recordFieldsForbidden)
        try container.encodeIfPresent(recordLanguage, forKey: .recordLanguage)
        try container.encodeIfPresent(gpc, forKey: .gpc)
        try container.encodeIfPresent(signalStatus, forKey: .signalStatus)
        try container.encodeIfPresent(agentsGrant, forKey: .agentsGrant)
        try container.encodeIfPresent(unknownAgeAs, forKey: .unknownAgeAs)
        if let invalidateGrantsBefore {
            var mapContainer = container.nestedContainer(keyedBy: PolicyDynamicCodingKey.self, forKey: .invalidateGrantsBefore)
            for (purpose, instant) in invalidateGrantsBefore {
                try mapContainer.encode(instant, forKey: PolicyDynamicCodingKey(stringValue: purpose.rawValue))
            }
        }
    }
}

extension Policy.ResolvedAdapter: Codable {
    private enum CodingKeys: String, CodingKey {
        case kind, version, options
    }

    public init(from decoder: any Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        kind = try container.decode(Policy.AdapterKind.self, forKey: .kind)
        version = try container.decode(String.self, forKey: .version)
        options = try container.decodeIfPresent([String: Policy.Value].self, forKey: .options)
    }

    public func encode(to encoder: any Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        try container.encode(kind, forKey: .kind)
        try container.encode(version, forKey: .version)
        try container.encodeIfPresent(options, forKey: .options)
    }
}

extension Policy.ResolvedPolicy: Equatable {
    public static func == (lhs: Policy.ResolvedPolicy, rhs: Policy.ResolvedPolicy) -> Bool {
        lhs.engine == rhs.engine
            && lhs.artifact == rhs.artifact
            && lhs.coverage == rhs.coverage
            && lhs.age == rhs.age
            && lhs.operations == rhs.operations
            && lhs.constraints == rhs.constraints
            && lhs.rights == rhs.rights
            && lhs.signals == rhs.signals
            && lhs.settings == rhs.settings
            && lhs.notices == rhs.notices
            && lhs.templateSet == rhs.templateSet
            && lhs.reaskAfter == rhs.reaskAfter
            && lhs.agentOptOutRequiresSignedPermission == rhs.agentOptOutRequiresSignedPermission
            && lhs.container == rhs.container
            && lhs.edgeStyle == rhs.edgeStyle
            && lhs.close == rhs.close
            && lhs.block == rhs.block
            && lhs.preselected == rhs.preselected
            && lhs.appearance == rhs.appearance
            && lhs.terms == rhs.terms
            && lhs.adapters == rhs.adapters
            && lhs.hash == rhs.hash
            && lhs.explain == rhs.explain
    }
}

extension Policy.ResolvedPolicy: Codable {
    private enum CodingKeys: String, CodingKey {
        case engine, artifact, coverage, age, operations, constraints, rights
        case signals, settings, notices, templateSet, reaskAfter
        case agentOptOutRequiresSignedPermission
        case container, edgeStyle, close, block, preselected, appearance
        case terms, adapters, hash, explain
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.init(
            engine: try c.decode(String.self, forKey: .engine),
            artifact: try c.decode(String.self, forKey: .artifact),
            coverage: try c.decode(Policy.CoverageStatus.self, forKey: .coverage),
            age: try c.decode(Policy.ResolvedAge.self, forKey: .age),
            operations: try c.decode([Policy.ResolvedOperation].self, forKey: .operations),
            constraints: try c.decode([Policy.Constraint].self, forKey: .constraints),
            rights: try c.decode([Policy.ResolvedRight].self, forKey: .rights),
            signals: try c.decode([Policy.SignalBinding].self, forKey: .signals),
            settings: try c.decode(Policy.ResolvedSettings.self, forKey: .settings),
            notices: try c.decode([Policy.NoticeVersion].self, forKey: .notices),
            templateSet: try c.decode(String?.self, forKey: .templateSet),
            reaskAfter: try c.decodeIfPresent(String.self, forKey: .reaskAfter),
            agentOptOutRequiresSignedPermission: try c.decode(Bool.self, forKey: .agentOptOutRequiresSignedPermission),
            container: try c.decode(Policy.Container.self, forKey: .container),
            edgeStyle: try c.decode(Policy.EdgeStyle.self, forKey: .edgeStyle),
            close: try c.decode(Bool.self, forKey: .close),
            block: try c.decode(Bool.self, forKey: .block),
            preselected: try c.decode([Policy.OptionalPurpose].self, forKey: .preselected),
            appearance: try c.decodeIfPresent(Policy.Value.self, forKey: .appearance),
            terms: try c.decodeIfPresent([String: [String: String]].self, forKey: .terms),
            adapters: try c.decodeIfPresent([Policy.ResolvedAdapter].self, forKey: .adapters),
            hash: try c.decode(String.self, forKey: .hash),
            explain: try c.decodeIfPresent(Policy.Value.self, forKey: .explain)
        )
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(engine, forKey: .engine)
        try c.encode(artifact, forKey: .artifact)
        try c.encode(coverage, forKey: .coverage)
        try c.encode(age, forKey: .age)
        try c.encode(operations, forKey: .operations)
        try c.encode(constraints, forKey: .constraints)
        try c.encode(rights, forKey: .rights)
        try c.encode(signals, forKey: .signals)
        try c.encode(settings, forKey: .settings)
        try c.encode(notices, forKey: .notices)
        try c.encode(templateSet, forKey: .templateSet)
        try c.encodeIfPresent(reaskAfter, forKey: .reaskAfter)
        try c.encode(agentOptOutRequiresSignedPermission, forKey: .agentOptOutRequiresSignedPermission)
        try c.encode(container, forKey: .container)
        try c.encode(edgeStyle, forKey: .edgeStyle)
        try c.encode(close, forKey: .close)
        try c.encode(block, forKey: .block)
        try c.encode(preselected, forKey: .preselected)
        try c.encodeIfPresent(appearance, forKey: .appearance)
        try c.encodeIfPresent(terms, forKey: .terms)
        try c.encodeIfPresent(adapters, forKey: .adapters)
        try c.encode(hash, forKey: .hash)
        try c.encodeIfPresent(explain, forKey: .explain)
    }
}
