#if canImport(InthCore)
@_spi(InthInternal) import InthCore
#endif
import Foundation

/// The part of a contract-2 `ClientPolicy` (`ResolvedPolicy` without `explain`) that
/// `gate` reads. Field names are the engine's, so the JSON the JavaScript session holds
/// decodes as is; everything else in it is ignored.
public struct InthGatePolicy: Decodable, Sendable {
    public struct Operation: Decodable, Sendable {
        public let key: String
        public let purposes: [String]
        public let synthetic: Bool
        public let requires: [String]?
    }

    public struct Constraint: Codable, Hashable, Sendable {
        public let operation: String
        public let purpose: String
        public let activity: String
        public let requirement: String
        public let grantBy: String
        public let separate: Bool
        public let pack: String
        public let sources: [String]
    }

    public struct RightTarget: Decodable, Sendable {
        public let operation: String
        public let purpose: String
        public let activity: String
    }

    public struct Right: Decodable, Sendable {
        public let id: String
        public let activities: [String]
        public let targets: [RightTarget]
    }

    public struct SignalBinding: Decodable, Sendable {
        public let activity: String
        public let right: String
    }

    public struct Notice: Decodable, Sendable {
        public let id: String
        public let version: String
        public let placement: String
        public let scope: String
        public let operations: [String]
    }

    public struct PolicySettings: Decodable, Sendable {
        public let vendors: String?
        public let consentMax: [String]?
        public let noticeRepeat: [String]?
        public let invalidateGrantsBefore: [String: String]?
        public let noticeAtCollection: Bool?
        public let firstLayerFloor: String?
        public let objectionPlacement: String?
    }

    public let hash: String
    public let operations: [Operation]
    public let constraints: [Constraint]
    public let rights: [Right]
    public let signals: [SignalBinding]
    public let notices: [Notice]
    public let settings: PolicySettings

    let constraintsByOperation: [String: [Constraint]]
    let granularity: [String: Granularity]
    let corePolicy: Policy.ResolvedPolicy

    enum Granularity: Sendable { case purpose, operation }

    private enum CodingKeys: String, CodingKey {
        case hash, operations, constraints, rights, signals, notices, settings
    }

    public init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        hash = try container.decode(String.self, forKey: .hash)
        operations = try container.decode([Operation].self, forKey: .operations)
        constraints = try container.decode([Constraint].self, forKey: .constraints)
        rights = try container.decode([Right].self, forKey: .rights)
        signals = try container.decode([SignalBinding].self, forKey: .signals)
        notices = try container.decode([Notice].self, forKey: .notices)
        settings = try container.decode(PolicySettings.self, forKey: .settings)

        var byOperation: [String: [Constraint]] = [:]
        for constraint in constraints {
            byOperation[constraint.operation, default: []].append(constraint)
        }
        constraintsByOperation = byOperation

        let coreOperations: [Policy.ResolvedOperation] = try operations.map { op in
            let purposes = try op.purposes.map { raw -> Policy.Purpose in
                guard let purpose = Policy.Purpose(rawValue: raw) else {
                    throw DecodingError.dataCorruptedError(
                        forKey: .operations, in: container,
                        debugDescription: "Unknown purpose '\(raw)'"
                    )
                }
                return purpose
            }
            return Policy.ResolvedOperation(
                key: op.key,
                service: nil,
                vendor: nil,
                purposes: purposes,
                synthetic: op.synthetic,
                activitiesByPack: [:],
                requires: op.requires
            )
        }
        let coreConstraints: [Policy.Constraint] = try constraints.map { c in
            guard let purpose = Policy.Purpose(rawValue: c.purpose),
                  let activity = Policy.Activity(rawValue: c.activity),
                  let requirement = Policy.Requirement(rawValue: c.requirement),
                  let grantBy = Policy.Actor(rawValue: c.grantBy)
            else {
                throw DecodingError.dataCorruptedError(
                    forKey: .constraints, in: container,
                    debugDescription: "Unknown enum value in constraint for '\(c.operation)'"
                )
            }
            return Policy.Constraint(
                operation: c.operation,
                purpose: purpose,
                activity: activity,
                requirement: requirement,
                grantBy: grantBy,
                separate: c.separate,
                pack: c.pack,
                sources: c.sources
            )
        }
        let coreRights: [Policy.ResolvedRight] = try rights.map { r in
            let activities = try r.activities.map { raw -> Policy.Activity in
                guard let activity = Policy.Activity(rawValue: raw) else {
                    throw DecodingError.dataCorruptedError(
                        forKey: .rights, in: container,
                        debugDescription: "Unknown activity '\(raw)'"
                    )
                }
                return activity
            }
            let targets = try r.targets.map { t -> Policy.RightTarget in
                guard let purpose = Policy.Purpose(rawValue: t.purpose),
                      let activity = Policy.Activity(rawValue: t.activity)
                else {
                    throw DecodingError.dataCorruptedError(
                        forKey: .rights, in: container,
                        debugDescription: "Unknown target enum in right '\(r.id)'"
                    )
                }
                return Policy.RightTarget(operation: t.operation, purpose: purpose, activity: activity)
            }
            return Policy.ResolvedRight(
                id: r.id,
                key: r.id,
                pack: "",
                activities: activities,
                titles: [:],
                placement: [],
                scope: .both,
                sources: [],
                targets: targets
            )
        }
        let coreSignals: [Policy.SignalBinding] = try signals.map { s in
            guard let activity = Policy.Activity(rawValue: s.activity) else {
                throw DecodingError.dataCorruptedError(
                    forKey: .signals, in: container,
                    debugDescription: "Unknown signal activity '\(s.activity)'"
                )
            }
            return Policy.SignalBinding(signal: .gpc, activity: activity, handling: .honored, right: s.right)
        }
        let coreNotices: [Policy.NoticeVersion] = try notices.map { n in
            guard let placement = Policy.NoticePlacement(rawValue: n.placement),
                  let scope = Policy.Scope(rawValue: n.scope)
            else {
                throw DecodingError.dataCorruptedError(
                    forKey: .notices, in: container,
                    debugDescription: "Unknown placement or scope in notice '\(n.id)'"
                )
            }
            return Policy.NoticeVersion(
                id: n.id,
                version: n.version,
                placement: placement,
                scope: scope,
                operations: n.operations
            )
        }
        let vendorsDuty: Policy.VendorsSetting?
        if let rawVendors = settings.vendors {
            guard let parsed = Policy.VendorsSetting(rawValue: rawVendors) else {
                throw DecodingError.dataCorruptedError(
                    forKey: .settings, in: container,
                    debugDescription: "Unknown vendors duty '\(rawVendors)'"
                )
            }
            vendorsDuty = parsed
        } else {
            vendorsDuty = nil
        }
        let firstLayerFloor: Policy.FirstLayerFloor?
        if let rawFloor = settings.firstLayerFloor {
            guard let parsed = Policy.FirstLayerFloor(rawValue: rawFloor) else {
                throw DecodingError.dataCorruptedError(
                    forKey: .settings, in: container,
                    debugDescription: "Unknown first layer floor '\(rawFloor)'"
                )
            }
            firstLayerFloor = parsed
        } else {
            firstLayerFloor = nil
        }
        let objectionPlacement: Policy.ObjectionPlacement?
        if let rawPlacement = settings.objectionPlacement {
            guard let parsed = Policy.ObjectionPlacement(rawValue: rawPlacement) else {
                throw DecodingError.dataCorruptedError(
                    forKey: .settings, in: container,
                    debugDescription: "Unknown objection placement '\(rawPlacement)'"
                )
            }
            objectionPlacement = parsed
        } else {
            objectionPlacement = nil
        }
        var invalidateBefore: [Policy.Purpose: String]?
        if let rawMap = settings.invalidateGrantsBefore {
            var typed: [Policy.Purpose: String] = [:]
            for (rawPurpose, instant) in rawMap {
                guard let purpose = Policy.Purpose(rawValue: rawPurpose) else {
                    throw DecodingError.dataCorruptedError(
                        forKey: .settings, in: container,
                        debugDescription: "Unknown purpose '\(rawPurpose)' in invalidateGrantsBefore"
                    )
                }
                typed[purpose] = instant
            }
            invalidateBefore = typed
        }
        let coreDuties = Policy.ResolvedSettings(
            firstLayerFloor: firstLayerFloor,
            objectionPlacement: objectionPlacement,
            noticeAtCollection: settings.noticeAtCollection,
            vendors: vendorsDuty,
            consentMax: settings.consentMax,
            noticeRepeat: settings.noticeRepeat,
            invalidateGrantsBefore: invalidateBefore
        )
        let builtPolicy = Policy.ResolvedPolicy(
            engine: "",
            artifact: "",
            coverage: Policy.CoverageStatus(territory: nil, status: .unknown),
            age: Policy.ResolvedAge(input: .unknown, normalised: .unknown),
            operations: coreOperations,
            constraints: coreConstraints,
            rights: coreRights,
            signals: coreSignals,
            settings: coreDuties,
            notices: coreNotices,
            templateSet: nil,
            agentOptOutRequiresSignedPermission: false,
            container: .card(position: .start),
            edgeStyle: .inset,
            close: false,
            block: false,
            preselected: [],
            hash: hash
        )
        corePolicy = builtPolicy

        var granularityMap: [String: Granularity] = [:]
        for op in coreOperations {
            for purpose in op.purposes where granularityMap[purpose.rawValue] == nil {
                granularityMap[purpose.rawValue] = PolicyGateEngine.isPerOperationGranularity(
                    builtPolicy, purpose: purpose
                ) ? .operation : .purpose
            }
        }
        granularity = granularityMap
    }
}

/// The part of the engine's `SessionState` that `gate` reads.
public struct InthGateState: Decodable, Sendable {
    public struct Grant: Decodable, Sendable {
        public let target: String
        public let purpose: String?
        public let activity: String?
        public let by: String
        public let at: String
        public let seq: Int
    }

    public struct Refusal: Decodable, Sendable {
        public let target: String
        public let purpose: String?
        public let activity: String?
        public let seq: Int
        public let migrated: Bool?
    }

    public struct RightRestriction: Decodable, Sendable {
        public let right: String
        public let scope: String
    }

    public struct Objection: Decodable, Sendable {
        public let operation: String
    }

    public struct Signal: Decodable, Sendable {
        public let activity: String
        public let right: String
        public let optedBackInAt: String?
    }

    public let grants: [Grant]
    public let refusals: [Refusal]
    public let rights: [RightRestriction]
    public let objections: [Objection]
    public let signals: [Signal]

    let coreState: Policy.SessionState

    private enum CodingKeys: String, CodingKey {
        case grants, refusals, rights, objections, signals
    }

    public init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        grants = try container.decode([Grant].self, forKey: .grants)
        refusals = try container.decode([Refusal].self, forKey: .refusals)
        rights = try container.decode([RightRestriction].self, forKey: .rights)
        objections = try container.decode([Objection].self, forKey: .objections)
        signals = try container.decode([Signal].self, forKey: .signals)

        let coreGrants: [Policy.Grant] = try grants.map { g in
            guard let by = Policy.GrantBy(rawValue: g.by) else {
                throw DecodingError.dataCorruptedError(
                    forKey: .grants, in: container,
                    debugDescription: "Unknown grantor '\(g.by)'"
                )
            }
            let purpose: Policy.Purpose?
            if let raw = g.purpose {
                guard let parsed = Policy.Purpose(rawValue: raw) else {
                    throw DecodingError.dataCorruptedError(
                        forKey: .grants, in: container,
                        debugDescription: "Unknown grant purpose '\(raw)'"
                    )
                }
                purpose = parsed
            } else {
                purpose = nil
            }
            let activity: Policy.Activity?
            if let raw = g.activity {
                guard let parsed = Policy.Activity(rawValue: raw) else {
                    throw DecodingError.dataCorruptedError(
                        forKey: .grants, in: container,
                        debugDescription: "Unknown grant activity '\(raw)'"
                    )
                }
                activity = parsed
            } else {
                activity = nil
            }
            return Policy.Grant(
                target: g.target,
                purpose: purpose,
                activity: activity,
                by: by,
                scope: .device,
                at: g.at,
                seq: g.seq,
                requestId: ""
            )
        }
        let coreRefusals: [Policy.Refusal] = try refusals.map { r in
            let purpose: Policy.Purpose?
            if let raw = r.purpose {
                guard let parsed = Policy.Purpose(rawValue: raw) else {
                    throw DecodingError.dataCorruptedError(
                        forKey: .refusals, in: container,
                        debugDescription: "Unknown refusal purpose '\(raw)'"
                    )
                }
                purpose = parsed
            } else {
                purpose = nil
            }
            let activity: Policy.Activity?
            if let raw = r.activity {
                guard let parsed = Policy.Activity(rawValue: raw) else {
                    throw DecodingError.dataCorruptedError(
                        forKey: .refusals, in: container,
                        debugDescription: "Unknown refusal activity '\(raw)'"
                    )
                }
                activity = parsed
            } else {
                activity = nil
            }
            return Policy.Refusal(
                target: r.target,
                purpose: purpose,
                activity: activity,
                scope: .device,
                at: "",
                seq: r.seq,
                requestId: "",
                migrated: r.migrated
            )
        }
        let coreRights: [Policy.RightRestriction] = try rights.map { r in
            guard let scope = Policy.Scope(rawValue: r.scope) else {
                throw DecodingError.dataCorruptedError(
                    forKey: .rights, in: container,
                    debugDescription: "Unknown right restriction scope '\(r.scope)'"
                )
            }
            return Policy.RightRestriction(
                kind: .optOut,
                right: r.right,
                scope: scope,
                at: "",
                seq: 0,
                requestId: ""
            )
        }
        let coreObjections = objections.map {
            Policy.Objection(operation: $0.operation, scope: .device, at: "", seq: 0, requestId: "")
        }
        let coreSignals: [Policy.SignalRestriction] = try signals.map { s in
            guard let activity = Policy.Activity(rawValue: s.activity) else {
                throw DecodingError.dataCorruptedError(
                    forKey: .signals, in: container,
                    debugDescription: "Unknown signal activity '\(s.activity)'"
                )
            }
            return Policy.SignalRestriction(
                signal: .gpc,
                activity: activity,
                right: s.right,
                scope: .device,
                firstSeenAt: "",
                seq: 0,
                requestId: "",
                optedBackInAt: s.optedBackInAt
            )
        }

        let empty = Policy.initialState()
        coreState = Policy.SessionState(
            seq: empty.seq,
            revisions: empty.revisions,
            lastApplied: empty.lastApplied,
            seen: empty.seen,
            grants: coreGrants,
            refusals: coreRefusals,
            rights: coreRights,
            objections: coreObjections,
            signals: coreSignals,
            pendingOptBackIns: empty.pendingOptBackIns,
            cleared: empty.cleared,
            acknowledgements: empty.acknowledgements,
            adapters: empty.adapters,
            log: empty.log
        )
    }
}

/// Delivery instant per notice version, and the operations whose objection route was
/// delivered. The engine's `Deliveries`.
public struct InthGateDeliveries: Decodable, Sendable {
    public let notices: [String: String]
    public let objectionRoutes: [String]

    public init(notices: [String: String], objectionRoutes: [String]) {
        self.notices = notices
        self.objectionRoutes = objectionRoutes
    }

    var coreDeliveries: Policy.Deliveries {
        Policy.Deliveries(notices: notices, objectionRoutes: objectionRoutes)
    }
}

/// Why an operation is closed. The engine's `GateReason`, one case per `kind`, plus the
/// session's `policy-pending`, which `gate` never gives.
public enum InthGateReason: Hashable, Sendable {
    case rightExercised(right: String, scope: String)
    case signalActive(activity: String, right: String)
    case noticeUndelivered(notice: String)
    case objectionRouteUndelivered(operation: String)
    case objected(operation: String)
    case migratedDenial(operation: String)
    case noGrant(purpose: String, grantBy: String, activity: String?)
    case grantExpired(purpose: String, deadline: String)
    case grantInvalidated(purpose: String, before: String)
    case prohibited(constraint: InthGatePolicy.Constraint)
    case unknownOperation(operation: String)
    case unsupportedSemantics(semantics: String)
    /// The session holds the gate closed while its policy is read again (an age change)
    /// or failed to load.
    case policyPending

    init(_ reason: Policy.GateReason) {
        switch reason {
        case let .rightExercised(right, scope):
            self = .rightExercised(right: right, scope: scope.rawValue)
        case let .signalActive(_, activity, right):
            self = .signalActive(activity: activity.rawValue, right: right)
        case let .noticeUndelivered(notice):
            self = .noticeUndelivered(notice: notice)
        case let .objectionRouteUndelivered(operation):
            self = .objectionRouteUndelivered(operation: operation)
        case let .objected(operation):
            self = .objected(operation: operation)
        case let .migratedDenial(operation):
            self = .migratedDenial(operation: operation)
        case let .noGrant(purpose, grantBy, activity):
            self = .noGrant(purpose: purpose.rawValue, grantBy: grantBy.rawValue, activity: activity?.rawValue)
        case let .grantExpired(purpose, deadline):
            self = .grantExpired(purpose: purpose.rawValue, deadline: deadline)
        case let .grantInvalidated(purpose, before):
            self = .grantInvalidated(purpose: purpose.rawValue, before: before)
        case let .prohibited(c):
            self = .prohibited(constraint: InthGatePolicy.Constraint(
                operation: c.operation,
                purpose: c.purpose.rawValue,
                activity: c.activity.rawValue,
                requirement: c.requirement.rawValue,
                grantBy: c.grantBy.rawValue,
                separate: c.separate,
                pack: c.pack,
                sources: c.sources
            ))
        case let .unknownOperation(operation):
            self = .unknownOperation(operation: operation)
        case let .unsupportedSemantics(semantics):
            self = .unsupportedSemantics(semantics: semantics)
        }
    }

    public var kind: String {
        switch self {
        case .rightExercised: return "right-exercised"
        case .signalActive: return "signal-active"
        case .noticeUndelivered: return "notice-undelivered"
        case .objectionRouteUndelivered: return "objection-route-undelivered"
        case .objected: return "objected"
        case .migratedDenial: return "migrated-denial"
        case .noGrant: return "no-grant"
        case .grantExpired: return "grant-expired"
        case .grantInvalidated: return "grant-invalidated"
        case .prohibited: return "prohibited"
        case .unknownOperation: return "unknown-operation"
        case .unsupportedSemantics: return "unsupported-semantics"
        case .policyPending: return "policy-pending"
        }
    }

    /// The reason as the engine writes it.
    public var jsonObject: [String: Any] {
        var object: [String: Any] = ["kind": kind]
        switch self {
        case let .rightExercised(right, scope):
            object["right"] = right
            object["scope"] = scope
        case let .signalActive(activity, right):
            object["signal"] = "gpc"
            object["activity"] = activity
            object["right"] = right
        case let .noticeUndelivered(notice):
            object["notice"] = notice
        case let .objectionRouteUndelivered(operation), let .objected(operation),
             let .migratedDenial(operation), let .unknownOperation(operation):
            object["operation"] = operation
        case let .noGrant(purpose, grantBy, activity):
            object["purpose"] = purpose
            object["grantBy"] = grantBy
            if let activity { object["activity"] = activity }
        case let .grantExpired(purpose, deadline):
            object["purpose"] = purpose
            object["deadline"] = deadline
        case let .grantInvalidated(purpose, before):
            object["purpose"] = purpose
            object["before"] = before
        case let .prohibited(c):
            object["constraint"] = [
                "operation": c.operation, "purpose": c.purpose, "activity": c.activity,
                "requirement": c.requirement, "grantBy": c.grantBy, "separate": c.separate,
                "pack": c.pack, "sources": c.sources,
            ] as [String: Any]
        case let .unsupportedSemantics(semantics):
            object["semantics"] = semantics
        case .policyPending:
            break
        }
        return object
    }
}

public struct InthGateResult: Sendable {
    public let open: Bool
    public let reasons: [InthGateReason]
    /// The earliest instant the outcome can change without a new act.
    public let nextChangeAt: String?
}

/// Bridge facade over `InthCore`'s ``Policy/gate(_:input:)`` so a native SDK
/// can read a permission before JavaScript starts (impl/sdk.md §4.7).
///
/// Throws ``InthGateCalendarError`` only for an instant or period the engine
/// would also reject.
public struct InthPolicyGate: Sendable {
    public let policy: InthGatePolicy
    public let state: InthGateState
    public let delivered: InthGateDeliveries
    public let at: String
    /// The scope whose notices count.
    public let scope: String
    /// Semantics flags the client supports; `nil` means every flag.
    public let semantics: [String]?

    public init(
        policy: InthGatePolicy, state: InthGateState, delivered: InthGateDeliveries,
        at: String, scope: String = "device", semantics: [String]? = nil
    ) {
        self.policy = policy
        self.state = state
        self.delivered = delivered
        self.at = at
        self.scope = scope
        self.semantics = semantics
    }

    private var gateInput: Policy.GateInput {
        Policy.GateInput(
            policy: policy.corePolicy,
            state: state.coreState,
            delivered: delivered.coreDeliveries,
            at: at,
            scope: Policy.Scope(rawValue: scope) ?? .device,
            semantics: semantics
        )
    }

    public func gate(_ key: String) throws -> InthGateResult {
        do {
            let result = try Policy.gate(key, input: gateInput)
            return InthGateResult(
                open: result.open,
                reasons: result.reasons.map(InthGateReason.init),
                nextChangeAt: result.nextChangeAt
            )
        } catch {
            throw InthGateCalendar.mapError(error)
        }
    }

    /// D12: `has(purpose)` gates the synthetic operation.
    public func has(purpose: String) throws -> Bool { try gate("purpose:\(purpose)").open }

    /// D12: a service gates its base operation, or `service/operation`.
    public func has(service: String, operation: String? = nil) throws -> Bool {
        try gate(operation.map { "\(service)/\($0)" } ?? service).open
    }

    /// Advisory (§10.7): no exercised right and no active signal binding blocks the
    /// activity. Gates stay the authority.
    public func allows(_ activity: String) -> Bool {
        guard let typed = Policy.Activity(rawValue: activity) else { return true }
        return PolicyGateEngine.allows(typed, input: gateInput)
    }
}
