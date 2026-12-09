import Foundation

/// The last Close or Continue the session accepted while its policy is current.
@_spi(InthInternal) public struct SessionDismissal: Equatable, Sendable {
    public enum How: String, Codable, Hashable, Sendable {
        case close
        case `continue`
    }

    public let policy: String
    public let firstLayer: Policy.FirstLayer
    public let how: How

    public init(policy: String, firstLayer: Policy.FirstLayer, how: How) {
        self.policy = policy
        self.firstLayer = firstLayer
        self.how = how
    }
}

// MARK: - ActDraft & Command Builders (Port of commands.model.ts + wire-command.model.ts)

/// An act before the session stamps ids, revisions, and captures (`ActDraft`).
struct SessionActDraft: Equatable, Sendable {
    var action: Policy.Action
    var target: String
    var control: String
    var decisions: [SessionDecision]?
    var right: String?
    var step: Policy.LiftStep?
    var bindings: [Policy.SignalTargetBinding]?
    var adapters: [Policy.ActAdapterRecord]?
    /// `adapters` are the session's held records, of `heldAdapterKinds` or of every kind when
    /// that is `nil`. A draft built after a wait reads them again. Not set for adapters the
    /// caller supplied.
    var heldAdapters = false
    var heldAdapterKinds: Set<Policy.AdapterKind>?
}

struct SessionActCapture: Sendable {
    let observed: Policy.Observed
    let observedSignals: [Policy.SignalKind]
    let noticeId: String?
}

enum SessionCommands {
    private static let purposePrefix = "purpose:"
    private static let operationPrefix = "operation:"
    private static let rightPrefix = "right:"

    // MARK: - wire-command.model.ts

    static func commandKind(
        action: Policy.Action,
        target: String,
        control: String? = nil
    ) -> SessionCommandKind {
        switch action {
        case .acknowledge:
            return .noticeAcknowledged
        case .dismiss:
            return .promptDismissed
        case .optOut, .limit:
            return .optOutRecorded
        case .signal:
            return .signalApplied
        case .optBackIn:
            return target.hasPrefix(rightPrefix) ? .optOutOptedBackIn : .consentSaved
        case .refuse:
            if target == "prompt", control == "close" || control == "continue" {
                return .promptDismissed
            }
            return .consentSaved
        case .grant, .withdraw, .object, .respond:
            return .consentSaved
        }
    }

    static func operationTarget(_ key: String) -> String {
        key.hasPrefix(purposePrefix) ? key : "\(operationPrefix)\(key)"
    }

    static func decisionsTarget(_ decisions: [SessionDecision]) -> String {
        let ops = Set(decisions.map(\.operation))
        if ops.count == 1, let only = ops.first {
            return operationTarget(only)
        }
        return "prompt"
    }

    static func targetKey(_ target: String) -> String? {
        if target.hasPrefix(operationPrefix) {
            return String(target.dropFirst(operationPrefix.count))
        }
        if target.hasPrefix(purposePrefix) {
            return target
        }
        return nil
    }

    private static func decisionTargets(_ decisions: [SessionDecision]) -> [Policy.CommandTarget] {
        var purposes: [Policy.Purpose] = []
        var operations: [String] = []
        var separate: [Policy.CommandTarget] = []
        for d in decisions {
            if let activity = d.activity {
                separate.append(.separate(operation: d.operation, purpose: d.purpose, activity: activity))
            } else if d.operation.hasPrefix(purposePrefix),
                      let q = Policy.Purpose(rawValue: String(d.operation.dropFirst(purposePrefix.count)))
            {
                purposes.append(q)
            } else {
                operations.append(d.operation)
            }
        }
        var out: [Policy.CommandTarget] = []
        if !purposes.isEmpty { out.append(.purposes(purposes)) }
        if !operations.isEmpty { out.append(.operations(operations)) }
        out.append(contentsOf: separate)
        return out
    }

    private static func plainTarget(
        _ command: SessionWireCommand,
        capture: SessionActCapture
    ) -> [Policy.CommandTarget] {
        if command.action == .signal {
            return [.signal(signal: .gpc, bindings: command.bindings ?? [])]
        }
        let target = command.target
        if target.hasPrefix(rightPrefix) {
            return [.right(String(target.dropFirst(rightPrefix.count)))]
        }
        if target.hasPrefix("notice:") {
            guard let noticeVersion = command.notice else { return [.prompt] }
            return [.notice(notice: capture.noticeId ?? noticeVersion, version: noticeVersion)]
        }
        if target.hasPrefix(purposePrefix),
           let q = Policy.Purpose(rawValue: String(target.dropFirst(purposePrefix.count)))
        {
            return [.purposes([q])]
        }
        if target.hasPrefix(operationPrefix) {
            return [.operations([String(target.dropFirst(operationPrefix.count))])]
        }
        return [.prompt]
    }

    /// Expands one wire command into the engine acts the mirror applies (`localActs`).
    static func localActs(
        _ command: SessionWireCommand,
        capture: SessionActCapture,
        expected: String
    ) -> [Policy.Act] {
        let decisions = command.decisions ?? []
        let targets = decisions.isEmpty
            ? plainTarget(command, capture: capture)
            : decisionTargets(decisions)
        return targets.enumerated().map { index, target in
            let adapters: [Policy.ActAdapterRecord]?
            if index == targets.count - 1, let carried = command.adapters, !carried.isEmpty {
                adapters = carried
            } else {
                adapters = nil
            }
            return Policy.Act(
                requestId: command.requestId,
                idempotencyKey: targets.count == 1
                    ? command.idempotencyKey
                    : "\(command.idempotencyKey)#\(index)",
                action: command.action,
                target: target,
                scope: command.scope,
                expectedRevision: index == 0 ? expected : "pending:\(command.requestId)",
                observed: capture.observed,
                actor: command.actor,
                verification: .verified,
                source: command.source,
                step: command.step,
                occurredAt: command.occurredAt,
                observedSignals: capture.observedSignals,
                adapters: adapters
            )
        }
    }

    // MARK: - commands.model.ts

    private static func sourcesOf(
        _ policy: Policy.ResolvedPolicy,
        operation: String,
        purpose: Policy.Purpose,
        activity: Policy.Activity? = nil
    ) -> [String] {
        var sources = Set<String>()
        for c in policy.constraints {
            guard c.operation == operation,
                  c.purpose == purpose,
                  c.requirement == .consent
            else { continue }
            let matchesSeparate = activity == nil ? !c.separate : (c.separate && c.activity == activity)
            if matchesSeparate {
                sources.formUnion(c.sources)
            }
        }
        return sources.sorted(by: PolicyDigest.compareUTF16)
    }

    private static func makeDecision(
        _ policy: Policy.ResolvedPolicy,
        operation: String,
        purpose: Policy.Purpose,
        value: Bool,
        activity: Policy.Activity? = nil
    ) -> SessionDecision {
        SessionDecision(
            operation: operation,
            purpose: purpose,
            value: value,
            constraintSources: sourcesOf(policy, operation: operation, purpose: purpose, activity: activity),
            activity: activity
        )
    }

    private static func consentPurposes(_ policy: Policy.ResolvedPolicy, key: String) -> [Policy.Purpose] {
        var purposes = Set<Policy.Purpose>()
        for c in policy.constraints where c.operation == key && c.requirement == .consent && !c.separate {
            purposes.insert(c.purpose)
        }
        return purposes.sorted { PolicyDigest.compareUTF16($0.rawValue, $1.rawValue) }
    }

    private static func decisionKey(_ d: SessionDecision) -> String {
        "\(d.operation)|\(d.purpose.rawValue)|\(d.activity?.rawValue ?? "")"
    }

    private static func unique(_ decisions: [SessionDecision]) -> [SessionDecision] {
        var seen: [String: SessionDecision] = [:]
        for d in decisions {
            seen[decisionKey(d)] = d
        }
        return seen.values.sorted { PolicyDigest.compareUTF16(decisionKey($0), decisionKey($1)) }
    }

    private static func switchFor(_ env: Policy.Envelope, decision d: SessionDecision) -> Policy.Control? {
        env.controls.first { c in
            if let activity = d.activity {
                if case let .separateSwitch(_, op, purposes, _, act, _, _, _, _) = c.payload {
                    return op == d.operation && act == activity && purposes.first == d.purpose
                }
                return false
            }
            if d.operation.hasPrefix(purposePrefix) {
                return c.kind == .purposeSwitch && c.id == d.operation
            }
            if case let .operationSwitch(_, op, _, purposes, _, _, _, _, _) = c.payload {
                return op == d.operation && purposes.contains(d.purpose)
            }
            return false
        }
    }

    private static func controlValue(_ control: Policy.Control) -> Policy.ControlValue? {
        switch control.payload {
        case let .purposeSwitch(_, value, _),
             let .operationSwitch(_, _, _, _, _, value, _, _, _),
             let .separateSwitch(_, _, _, _, _, _, value, _, _),
             let .consentStep(_, _, _, _, _, value, _, _),
             let .objectionSwitch(_, _, value):
            return value
        default:
            return nil
        }
    }

    private static func currentValue(
        state: Policy.SessionState,
        env: Policy.Envelope,
        decision d: SessionDecision
    ) -> Policy.ControlValue {
        if let sw = switchFor(env, decision: d), let shown = controlValue(sw) {
            return shown
        }
        let scope = env.controls.first?.scope ?? .device
        var bestSeq = -1
        var bestGranted: Bool?
        for g in state.grants where g.scope == scope
            && g.target == d.operation
            && g.activity == d.activity
            && (d.activity == nil || g.purpose == d.purpose)
        {
            if g.seq > bestSeq {
                bestSeq = g.seq
                bestGranted = true
            }
        }
        for r in state.refusals where r.scope == scope
            && r.target == d.operation
            && r.activity == d.activity
            && (d.activity == nil || r.purpose == d.purpose)
        {
            if r.seq > bestSeq {
                bestSeq = r.seq
                bestGranted = false
            }
        }
        return bestGranted.map { .bool($0) } ?? .unanswered
    }

    private static func restrictiveActs(
        state: Policy.SessionState,
        env: Policy.Envelope,
        decisions: [SessionDecision],
        control: String
    ) -> [SessionActDraft] {
        let off = unique(decisions.map {
            SessionDecision(
                operation: $0.operation,
                purpose: $0.purpose,
                value: false,
                constraintSources: $0.constraintSources,
                activity: $0.activity
            )
        })
        let granted = off.filter { currentValue(state: state, env: env, decision: $0) == .bool(true) }
        let unanswered = off.filter { currentValue(state: state, env: env, decision: $0) != .bool(true) }
        var acts: [SessionActDraft] = []
        if !unanswered.isEmpty {
            acts.append(SessionActDraft(
                action: .refuse,
                target: decisionsTarget(unanswered),
                control: control,
                decisions: unanswered
            ))
        }
        if !granted.isEmpty {
            acts.append(SessionActDraft(
                action: .withdraw,
                target: decisionsTarget(granted),
                control: control,
                decisions: granted
            ))
        }
        return acts
    }

    private static func grantAct(_ decisions: [SessionDecision], control: String) -> [SessionActDraft] {
        guard !decisions.isEmpty else { return [] }
        let on = unique(decisions.map {
            SessionDecision(
                operation: $0.operation,
                purpose: $0.purpose,
                value: true,
                constraintSources: $0.constraintSources,
                activity: $0.activity
            )
        })
        return [SessionActDraft(
            action: .grant,
            target: decisionsTarget(on),
            control: control,
            decisions: on
        )]
    }

    private static func separateUnder(
        _ policy: Policy.ResolvedPolicy,
        env: Policy.Envelope,
        parent: String
    ) -> [SessionDecision] {
        env.controls.compactMap { c in
            guard case let .separateSwitch(cParent, op, purposes, _, activity, _, _, _, _) = c.payload,
                  cParent == parent
            else { return nil }
            return makeDecision(
                policy,
                operation: op,
                purpose: purposes.first ?? .functionality,
                value: false,
                activity: activity
            )
        }
    }

    static func acceptAllActs(_ policy: Policy.ResolvedPolicy, control: Policy.Control) -> [SessionActDraft] {
        guard case let .acceptAll(_, grants) = control.payload else { return [] }
        var decisions: [SessionDecision] = []
        for q in grants.purposes {
            decisions.append(makeDecision(policy, operation: "\(purposePrefix)\(q.rawValue)", purpose: q, value: true))
        }
        for key in grants.operations {
            for q in consentPurposes(policy, key: key) {
                decisions.append(makeDecision(policy, operation: key, purpose: q, value: true))
            }
        }
        return grantAct(decisions, control: control.id)
    }

    static func rejectAllActs(
        _ policy: Policy.ResolvedPolicy,
        state: Policy.SessionState,
        env: Policy.Envelope,
        control: Policy.Control
    ) -> [SessionActDraft] {
        guard case let .rejectAll(_, refuses) = control.payload else { return [] }
        var decisions: [SessionDecision] = []
        for q in refuses.purposes {
            decisions.append(makeDecision(policy, operation: "\(purposePrefix)\(q.rawValue)", purpose: q, value: false))
            decisions.append(contentsOf: separateUnder(policy, env: env, parent: "purpose:\(q.rawValue)"))
        }
        for key in refuses.operations {
            for q in consentPurposes(policy, key: key) {
                decisions.append(makeDecision(policy, operation: key, purpose: q, value: false))
            }
            decisions.append(contentsOf: separateUnder(policy, env: env, parent: "op:\(key)"))
        }
        for c in env.controls {
            if case let .separateSwitch(_, op, purposes, _, activity, _, _, _, _) = c.payload,
               refuses.operations.contains(op) || purposes.contains(where: { refuses.purposes.contains($0) })
            {
                decisions.append(makeDecision(
                    policy,
                    operation: op,
                    purpose: purposes.first ?? .functionality,
                    value: false,
                    activity: activity
                ))
            }
        }
        return restrictiveActs(state: state, env: env, decisions: decisions, control: control.id)
    }

    private static func purposeGrants(
        _ policy: Policy.ResolvedPolicy,
        state: Policy.SessionState,
        purpose q: Policy.Purpose,
        control op: Policy.Control
    ) -> Bool {
        guard case let .operationSwitch(_, key, _, _, _, _, _, disabled, _) = op.payload,
              !disabled,
              PolicyGateEngine.grantGranularity(policy, purpose: q) == .operation
        else { return false }
        guard let resolved = policy.operations.first(where: { $0.key == key }) else { return true }
        let constraints = policy.constraints.filter { $0.operation == key }
        return !PolicyGateEngine.migratedDenial(state, resolved, constraints)
    }

    private static func switchDecisions(
        _ policy: Policy.ResolvedPolicy,
        state: Policy.SessionState,
        env: Policy.Envelope,
        control: Policy.Control,
        value: Bool
    ) -> [SessionDecision] {
        switch control.payload {
        case let .purposeSwitch(purposes, _, _):
            guard let q = purposes.first else { return [] }
            var out = [makeDecision(policy, operation: "\(purposePrefix)\(q.rawValue)", purpose: q, value: value)]
            let nested = env.controls.filter { c in
                if case let .operationSwitch(parent, _, _, _, _, _, _, _, _) = c.payload {
                    return parent == control.id
                }
                return false
            }
            for op in nested {
                if case let .operationSwitch(_, opKey, _, _, _, _, _, _, _) = op.payload,
                   !value || purposeGrants(policy, state: state, purpose: q, control: op)
                {
                    out.append(makeDecision(policy, operation: opKey, purpose: q, value: value))
                }
            }
            if !value {
                out.append(contentsOf: separateUnder(policy, env: env, parent: control.id))
                for op in nested {
                    out.append(contentsOf: separateUnder(policy, env: env, parent: op.id))
                }
            }
            return out
        case let .operationSwitch(_, key, _, purposes, _, _, _, _, _):
            let list = purposes.isEmpty ? consentPurposes(policy, key: key) : purposes
            var out = list.map { makeDecision(policy, operation: key, purpose: $0, value: value) }
            if !value {
                out.append(contentsOf: separateUnder(policy, env: env, parent: control.id))
            }
            return out
        case let .separateSwitch(_, op, purposes, _, activity, _, _, _, _):
            guard let q = purposes.first else { return [] }
            return [makeDecision(policy, operation: op, purpose: q, value: value, activity: activity)]
        default:
            return []
        }
    }

    private static func hasOperationSwitches(_ env: Policy.Envelope, purposeId: String) -> Bool {
        env.controls.contains { c in
            if case let .operationSwitch(parent, _, _, _, _, _, _, _, _) = c.payload {
                return parent == purposeId
            }
            return false
        }
    }

    private static func preselectedDecisions(
        _ policy: Policy.ResolvedPolicy,
        state: Policy.SessionState,
        env: Policy.Envelope,
        excluded: Set<String>
    ) -> [SessionDecision] {
        var out: [SessionDecision] = []
        for control in env.controls {
            if excluded.contains(control.id) { continue }
            switch control.payload {
            case let .purposeSwitch(_, value, preselected):
                guard value == .unanswered, preselected == true,
                      !hasOperationSwitches(env, purposeId: control.id) else { continue }
                out.append(contentsOf: switchDecisions(policy, state: state, env: env, control: control, value: true))
            case let .operationSwitch(_, _, _, _, _, value, preselected, disabled, _):
                guard !disabled, value == .unanswered, preselected == true else { continue }
                out.append(contentsOf: switchDecisions(policy, state: state, env: env, control: control, value: true))
            default:
                continue
            }
        }
        return out
    }

    static func dropCoveredByRefusals(
        _ policy: Policy.ResolvedPolicy,
        expanding: [SessionDecision],
        off: [SessionDecision]
    ) -> [SessionDecision] {
        guard !expanding.isEmpty && !off.isEmpty else { return expanding }
        let offKeys = Set(off.map(decisionKey))
        let ordinaryOff = off.filter { $0.activity == nil }
        return expanding.filter { d in
            !offKeys.contains(decisionKey(d))
                && !ordinaryOff.contains { r in
                    PolicyStateEngine.restrictionCovers(policy, restricted: r.operation, expanding: d.operation)
                }
        }
    }

    private static func defersToOperationSwitches(
        _ policy: Policy.ResolvedPolicy,
        env: Policy.Envelope,
        control: Policy.Control
    ) -> Bool {
        guard case let .purposeSwitch(purposes, _, _) = control.payload,
              let q = purposes.first
        else { return false }
        return PolicyGateEngine.grantGranularity(policy, purpose: q) == .operation
            && hasOperationSwitches(env, purposeId: control.id)
    }

    private static func alreadyRefusedInState(
        _ policy: Policy.ResolvedPolicy,
        state: Policy.SessionState,
        control: Policy.Control,
        atExact: PolicyCalendar.ExactInstant?
    ) -> Bool {
        func standing(_ r: Policy.Refusal) -> Bool {
            guard let atExact else { return true }
            return !((try? PolicyStateEngine.canResolicit(refusedAt: r.at, policy: policy, at: atExact)) ?? false)
        }
        let scope = control.scope
        switch control.payload {
        case .purposeSwitch:
            return state.refusals.contains {
                $0.scope == scope && $0.activity == nil && $0.target == control.id && standing($0)
            }
        case let .operationSwitch(parent, operation, _, purposes, _, _, _, _, _):
            var purposeKeys = Set(purposes.map { "\(purposePrefix)\($0.rawValue)" })
            purposeKeys.insert(parent)
            return state.refusals.contains {
                $0.scope == scope
                    && $0.activity == nil
                    && ($0.target == operation || purposeKeys.contains($0.target))
                    && standing($0)
            }
        case let .separateSwitch(_, operation, purposes, _, activity, _, _, _, _):
            guard let purpose = purposes.first else { return false }
            let purposeKey = "\(purposePrefix)\(purpose.rawValue)"
            return state.refusals.contains { r in
                r.scope == scope && (
                    (r.activity == activity && r.target == operation && r.purpose == purpose)
                        || (r.activity == nil && (r.target == operation || r.target == purposeKey))
                ) && standing(r)
            }
        default:
            return false
        }
    }

    private static func isSyntheticOperation(_ policy: Policy.ResolvedPolicy, key: String) -> Bool {
        policy.operations.first(where: { $0.key == key })?.synthetic == true
    }

    private static func hasOrdinaryConsentForPurpose(
        _ policy: Policy.ResolvedPolicy,
        purpose: Policy.Purpose
    ) -> Bool {
        policy.operations.contains { op in
            !op.synthetic && policy.constraints.contains { c in
                c.operation == op.key
                    && c.purpose == purpose
                    && c.requirement == .consent
                    && !c.separate
            }
        }
    }

    private static func isUntouchedSwitchKind(_ kind: Policy.ControlKind) -> Bool {
        kind == .purposeSwitch || kind == .operationSwitch || kind == .separateSwitch
    }

    private static func isPreselected(_ control: Policy.Control) -> Bool {
        switch control.payload {
        case let .purposeSwitch(_, _, preselected):
            return preselected == true
        case let .operationSwitch(_, _, _, _, _, _, preselected, _, _):
            return preselected == true
        default:
            return false
        }
    }

    private static func excludedOperationKeys(
        _ env: Policy.Envelope,
        excluded: Set<String>
    ) -> Set<String> {
        var out = Set<String>()
        for control in env.controls {
            if case let .operationSwitch(_, operation, _, _, _, _, _, _, _) = control.payload,
               excluded.contains(control.id)
            {
                out.insert(operation)
            }
        }
        return out
    }

    private static func isUntouchedOffSwitch(
        _ policy: Policy.ResolvedPolicy,
        state: Policy.SessionState,
        env: Policy.Envelope,
        control: Policy.Control,
        excluded: Set<String>,
        excludedOperations: Set<String>,
        atExact: PolicyCalendar.ExactInstant?
    ) -> Bool {
        guard isUntouchedSwitchKind(control.kind),
              !excluded.contains(control.id),
              !isDisabled(control),
              controlValue(control) == .unanswered,
              !isPreselected(control)
        else { return false }
        if defersToOperationSwitches(policy, env: env, control: control) {
            return false
        }
        if case let .operationSwitch(parent, operation, _, _, _, _, _, _, _) = control.payload,
           excluded.contains(parent) || excludedOperations.contains(operation)
        {
            return false
        }
        return !alreadyRefusedInState(policy, state: state, control: control, atExact: atExact)
    }

    private static func refusalDecisionsForControl(
        _ policy: Policy.ResolvedPolicy,
        control: Policy.Control
    ) -> [SessionDecision] {
        switch control.payload {
        case let .purposeSwitch(purposes, _, _):
            guard let q = purposes.first, hasOrdinaryConsentForPurpose(policy, purpose: q) else {
                return []
            }
            return [makeDecision(policy, operation: "\(purposePrefix)\(q.rawValue)", purpose: q, value: false)]
        case let .operationSwitch(_, key, _, _, _, _, _, _, _):
            guard !isSyntheticOperation(policy, key: key) else { return [] }
            return consentPurposes(policy, key: key).map {
                makeDecision(policy, operation: key, purpose: $0, value: false)
            }
        case let .separateSwitch(_, op, purposes, _, activity, _, _, _, _):
            guard let q = purposes.first, !isSyntheticOperation(policy, key: op) else { return [] }
            return [makeDecision(policy, operation: op, purpose: q, value: false, activity: activity)]
        default:
            return []
        }
    }

    private static func untouchedRefusalDecisions(
        _ policy: Policy.ResolvedPolicy,
        state: Policy.SessionState,
        env: Policy.Envelope,
        excluded: Set<String>,
        at: String? = nil
    ) -> [SessionDecision] {
        let excludedOperations = excludedOperationKeys(env, excluded: excluded)
        let atExact = at.flatMap { try? PolicyCalendar.parseInstant($0) }
        var out: [SessionDecision] = []
        for control in env.controls {
            if isUntouchedOffSwitch(
                policy,
                state: state,
                env: env,
                control: control,
                excluded: excluded,
                excludedOperations: excludedOperations,
                atExact: atExact
            ) {
                out.append(contentsOf: refusalDecisionsForControl(policy, control: control))
            }
        }
        return out
    }

    static func saveActs(
        _ policy: Policy.ResolvedPolicy,
        state: Policy.SessionState,
        env: Policy.Envelope,
        draft: [(id: String, value: Bool)],
        controlId: String = "save",
        includeUntouched: Bool? = nil,
        excludedUntouched: Set<String>? = nil,
        at: String? = nil
    ) -> [SessionActDraft] {
        let shouldIncludeUntouched = includeUntouched ?? (controlId == "save")
        var off: [SessionDecision] = []
        var coveringOff: [SessionDecision] = []
        var on: [SessionDecision] = []
        var objectOff: [SessionActDraft] = []
        var objectOn: [SessionActDraft] = []
        for (id, value) in draft {
            guard let control = env.controls.first(where: { $0.id == id }) else { continue }
            if isDisabled(control) { continue }
            if let current = controlValue(control), current != .unanswered {
                let saved = (current == .bool(true))
                if value == saved {
                    if !value, control.kind != .objectionSwitch {
                        coveringOff.append(contentsOf: switchDecisions(policy, state: state, env: env, control: control, value: false))
                    }
                    continue
                }
            }
            if control.kind == .objectionSwitch {
                if value {
                    objectOn.append(contentsOf: objectionActs(control: control, value: true))
                } else {
                    objectOff.append(contentsOf: objectionActs(control: control, value: false))
                }
                continue
            }
            let decisions = switchDecisions(policy, state: state, env: env, control: control, value: value)
            if value {
                on.append(contentsOf: decisions)
            } else {
                off.append(contentsOf: decisions)
                coveringOff.append(contentsOf: decisions)
            }
        }
        let excluded = excludedUntouched ?? Set(draft.map(\.id))
        if shouldIncludeUntouched {
            let untouchedRefusals = untouchedRefusalDecisions(
                policy,
                state: state,
                env: env,
                excluded: excluded,
                at: at
            )
            off.append(contentsOf: untouchedRefusals)
            coveringOff.append(contentsOf: untouchedRefusals)
        }
        let candidates = shouldIncludeUntouched
            ? on + preselectedDecisions(policy, state: state, env: env, excluded: excluded)
            : on
        let keptOn = dropCoveredByRefusals(policy, expanding: candidates, off: coveringOff)
        return restrictiveActs(state: state, env: env, decisions: off, control: controlId)
            + objectOff
            + grantAct(keptOn, control: controlId)
            + objectOn
    }

    /// Repeat save for adapter-only changes (e.g. TCF vendor toggles when no mapped
    /// category changed): emits one act repeating the granted switches (or refused
    /// switches when none are granted) so the command carries the new adapter record.
    static func repeatSaveActs(
        _ policy: Policy.ResolvedPolicy,
        state: Policy.SessionState,
        env: Policy.Envelope,
        draft: [(id: String, value: Bool)],
        controlId: String = "save"
    ) -> [SessionActDraft] {
        var on: [SessionDecision] = []
        var off: [SessionDecision] = []
        for (id, value) in draft {
            guard let control = env.controls.first(where: { $0.id == id }), !isDisabled(control) else {
                continue
            }
            let decisions = switchDecisions(policy, state: state, env: env, control: control, value: value)
            if value {
                on.append(contentsOf: decisions)
            } else {
                off.append(contentsOf: decisions)
            }
        }
        if !on.isEmpty {
            return grantAct(on, control: controlId)
        }
        if !off.isEmpty {
            let refused = unique(off.map {
                SessionDecision(
                    operation: $0.operation,
                    purpose: $0.purpose,
                    value: false,
                    constraintSources: $0.constraintSources,
                    activity: $0.activity
                )
            })
            return [SessionActDraft(
                action: .refuse,
                target: decisionsTarget(refused),
                control: controlId,
                decisions: refused
            )]
        }
        return []
    }

    static func objectionActs(control: Policy.Control, value: Bool) -> [SessionActDraft] {
        guard case let .objectionSwitch(op, _, _) = control.payload else { return [] }
        return [SessionActDraft(
            action: value ? .optBackIn : .object,
            target: operationTarget(op),
            control: control.id
        )]
    }

    static func consentStepActs(
        _ policy: Policy.ResolvedPolicy,
        control: Policy.Control,
        value: Bool
    ) -> [SessionActDraft] {
        guard case let .consentStep(parent, op, purposes, _, _, _, _, _) = control.payload,
              let q = purposes.first
        else { return [] }
        let operation = parent.hasPrefix("op:") ? op : "\(purposePrefix)\(q.rawValue)"
        let d = makeDecision(policy, operation: operation, purpose: q, value: value)
        if value {
            return grantAct([d], control: control.id)
        }
        return [SessionActDraft(
            action: .refuse,
            target: decisionsTarget([d]),
            control: control.id,
            decisions: [d]
        )]
    }

    static func isLimitRight(_ policy: Policy.ResolvedPolicy, right: String) -> Bool {
        guard let activities = policy.rights.first(where: { $0.id == right })?.activities,
              !activities.isEmpty
        else { return false }
        return activities.allSatisfy { $0 == .sensitiveUse }
    }

    static func exerciseRightActs(
        _ policy: Policy.ResolvedPolicy,
        control: Policy.Control,
        right: String
    ) -> [SessionActDraft] {
        [SessionActDraft(
            action: isLimitRight(policy, right: right) ? .limit : .optOut,
            target: "\(rightPrefix)\(right)",
            control: control.id,
            right: right
        )]
    }

    static func liftRightActs(
        control: Policy.Control,
        right: String,
        step: Policy.LiftStep? = nil
    ) -> [SessionActDraft] {
        [SessionActDraft(
            action: .optBackIn,
            target: "\(rightPrefix)\(right)",
            control: control.id,
            right: right,
            step: step
        )]
    }

    private static func hasGrantedSiteOperation(env: Policy.Envelope, purpose: Policy.Purpose) -> Bool {
        let purposeId = "\(purposePrefix)\(purpose.rawValue)"
        return env.controls.contains { control in
            switch control.payload {
            case let .operationSwitch(parent, _, _, _, _, value, _, _, _):
                return parent == purposeId && value == .bool(true)
            case let .separateSwitch(_, _, purposes, _, _, _, value, _, _),
                 let .consentStep(_, _, purposes, _, _, value, _, _):
                return purposes.contains(purpose) && value == .bool(true)
            default:
                return false
            }
        }
    }

    static func dismissActs(
        _ policy: Policy.ResolvedPolicy,
        state: Policy.SessionState,
        env: Policy.Envelope,
        how: SessionDismissal.How
    ) -> [SessionActDraft] {
        let refuses = (how == .close ? env.onClose : env.onContinue) == .refuse
        guard refuses else {
            return [SessionActDraft(action: .dismiss, target: "prompt", control: how.rawValue)]
        }
        let reject = env.controls.first { $0.kind == .rejectAll }
        let allDecisions = reject.map {
            rejectAllActs(policy, state: state, env: env, control: $0).flatMap { $0.decisions ?? [] }
        } ?? []
        let unanswered = allDecisions.filter { d in
            guard currentValue(state: state, env: env, decision: d) == .unanswered else {
                return false
            }
            if d.activity == nil,
               d.operation.hasPrefix(purposePrefix),
               PolicyGateEngine.grantGranularity(policy, purpose: d.purpose) == .operation,
               hasGrantedSiteOperation(env: env, purpose: d.purpose)
            {
                return false
            }
            return true
        }
        guard !unanswered.isEmpty else {
            return [SessionActDraft(action: .dismiss, target: "prompt", control: how.rawValue)]
        }
        return [SessionActDraft(
            action: .refuse,
            target: "prompt",
            control: how.rawValue,
            decisions: unanswered
        )]
    }

    static func isDisabled(_ control: Policy.Control) -> Bool {
        switch control.payload {
        case let .operationSwitch(_, _, _, _, _, _, _, disabled, _),
             let .separateSwitch(_, _, _, _, _, _, _, disabled, _),
             let .consentStep(_, _, _, _, _, _, disabled, _):
            return disabled
        default:
            return false
        }
    }
}
