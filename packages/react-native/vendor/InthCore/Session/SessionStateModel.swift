import Foundation

/// Mirrors `packages/sdk/core/src/session/session-state.model.ts` and
/// `packages/sdk/core/src/session/signals/gpc.ts`.
enum SessionStateModel {
    static let twoStepWindowMs: Int64 = 15 * 60 * 1_000
    static let identityTokenRef = "identity-token"

    struct StepOneSeed: Sendable {
        let actor: Policy.ActorInfo.ActorType
        let authority: String?
        let observed: Policy.Observed?
        let resultingRevision: String?
    }

    struct SignalApplication: Equatable, Sendable {
        let right: String
        let bindings: [Policy.SignalTargetBinding]
    }

    static func signalKey(activity: Policy.Activity, right: String, scope: Policy.Scope) -> String {
        "\(activity.rawValue)|\(right)|\(scope.rawValue)"
    }

    private static func objectionKey(_ target: String) -> String {
        target.hasPrefix("operation:") ? String(target.dropFirst("operation:".count)) : target
    }

    static func serverSeqOf(_ server: SessionWireState?, requestId: String) -> Int? {
        guard let server else { return nil }
        var best: Int?
        for g in server.grants where g.requestId == requestId {
            best = max(best ?? g.seq, g.seq)
        }
        for r in server.refusals where r.requestId == requestId {
            best = max(best ?? r.seq, r.seq)
        }
        for r in server.rights where r.requestId == requestId {
            best = max(best ?? r.seq, r.seq)
        }
        for o in server.objections where o.requestId == requestId {
            best = max(best ?? o.seq, o.seq)
        }
        for s in server.signals where s.requestId == requestId {
            best = max(best ?? s.seq, s.seq)
        }
        return best
    }

    /// Seeds engine `Policy.SessionState` directly from server's `SessionWireState` without renumbering.
    static func seedFromServer(
        _ server: SessionWireState,
        stepOnes: [String: StepOneSeed] = [:]
    ) -> Policy.SessionState {
        let grants: [Policy.Grant] = server.grants.map { g in
            Policy.Grant(
                target: g.operation,
                purpose: g.activity != nil ? g.purpose : nil,
                activity: g.activity,
                by: g.actor,
                scope: g.scope,
                at: g.at,
                seq: g.seq,
                requestId: g.requestId,
                legacy: g.legacy ? true : nil
            )
        }
        let refusals: [Policy.Refusal] = server.refusals.map { r in
            Policy.Refusal(
                target: r.operation,
                purpose: r.activity != nil ? r.purpose : nil,
                activity: r.activity,
                scope: r.scope,
                at: r.at,
                seq: r.seq,
                requestId: r.requestId,
                migrated: r.migratedVendorDenial ? true : nil
            )
        }
        let rights: [Policy.RightRestriction] = server.rights.map { r in
            Policy.RightRestriction(
                kind: .optOut,
                right: r.right,
                scope: r.scope,
                at: r.exercisedAt,
                seq: r.seq,
                requestId: r.requestId
            )
        }
        let objections: [Policy.Objection] = server.objections.map { o in
            Policy.Objection(
                operation: objectionKey(o.target),
                scope: o.scope,
                at: o.at,
                seq: o.seq,
                requestId: o.requestId
            )
        }
        var seq = max(
            PolicyStateEngine.revisionSeq(server.revision) ?? 0,
            PolicyStateEngine.revisionSeq(server.revisions.device) ?? 0,
            PolicyStateEngine.revisionSeq(server.revisions.knownPerson) ?? 0
        )
        for g in grants { seq = max(seq, g.seq) }
        for r in refusals { seq = max(seq, r.seq) }
        for r in rights { seq = max(seq, r.seq) }
        for o in objections { seq = max(seq, o.seq) }
        for s in server.signals {
            seq = max(seq, s.seq)
            if let liftedRev = s.optedBackInRevision, let liftedSeq = PolicyStateEngine.revisionSeq(liftedRev) {
                seq = max(seq, liftedSeq)
            }
        }
        let revision = seq == 0 ? Policy.rootRevision : "r\(seq)"
        let signals: [Policy.SignalRestriction] = server.signals.map { s in
            let optedBackInAt: String?
            let optedBackInRevision: String?
            let absentAfterOptBackIn: Bool?
            if s.status != .active {
                optedBackInAt = s.optedBackInAt ?? s.firstSeenAt
                absentAfterOptBackIn = (s.status == .clear)
                if s.status == .optedBackIn {
                    if let lr = s.optedBackInRevision, PolicyStateEngine.revisionSeq(lr) != nil {
                        optedBackInRevision = lr
                    } else {
                        optedBackInRevision = revision
                    }
                } else {
                    optedBackInRevision = s.optedBackInRevision
                }
            } else {
                optedBackInAt = nil
                optedBackInRevision = nil
                absentAfterOptBackIn = nil
            }
            return Policy.SignalRestriction(
                signal: .gpc,
                activity: s.activity,
                right: s.right,
                scope: s.scope,
                firstSeenAt: s.firstSeenAt,
                seq: s.seq,
                requestId: s.requestId,
                optedBackInAt: optedBackInAt,
                optedBackInRevision: optedBackInRevision,
                absentAfterOptBackIn: absentAfterOptBackIn
            )
        }
        let pendingOptBackIns: [Policy.PendingOptBackIn] = server.pendingOptBackIns.map { p in
            let stepOne = stepOnes[p.requestId]
            let stepObserved = stepOne?.observed
            let atMs = (SessionClock.parseISO(p.expiresAt) ?? 0) - twoStepWindowMs
            let authority: String?
            if let stepOne {
                authority = stepOne.authority
            } else {
                authority = p.scope == .knownPerson ? "account:\(identityTokenRef)" : nil
            }
            return Policy.PendingOptBackIn(
                right: p.right,
                scope: p.scope,
                requestId: p.requestId,
                at: SessionClock.formatISO(atMs),
                resultingRevision: stepOne?.resultingRevision ?? revision,
                expectedSeq: seq,
                observedSeq: Policy.Scoped(
                    device: PolicyStateEngine.revisionSeq(stepObserved?.revisions.device ?? server.revisions.device),
                    knownPerson: PolicyStateEngine.revisionSeq(stepObserved?.revisions.knownPerson ?? server.revisions.knownPerson)
                ),
                observedPending: stepObserved?.pending ?? [],
                actor: stepOne?.actor ?? .subject,
                authority: authority
            )
        }
        var adapters = Policy.ScopedAdapters()
        for scope in [Policy.Scope.device, Policy.Scope.knownPerson] {
            let scopeSeq = PolicyStateEngine.revisionSeq(server.revisions[scope]) ?? 0
            let list = scope == .device ? server.adapters.device : server.adapters.knownPerson
            for record in list {
                adapters[scope][record.kind] = Policy.StoredAdapterRecord(
                    version: record.version,
                    nativeInput: record.nativeInput,
                    output: record.output,
                    requestId: "",
                    seq: scopeSeq
                )
            }
        }
        let acknowledgements = server.notices.map { n in
            Policy.Acknowledgement(notice: n.version, version: n.version, scope: n.scope, at: n.deliveredAt)
        }
        return Policy.SessionState(
            seq: seq,
            revisions: server.revisions,
            lastApplied: Policy.Scoped(device: nil, knownPerson: nil),
            seen: [],
            grants: grants,
            refusals: refusals,
            rights: rights,
            objections: objections,
            signals: signals,
            pendingOptBackIns: pendingOptBackIns,
            cleared: Policy.ClearedRestrictions(),
            acknowledgements: acknowledgements,
            adapters: adapters,
            log: []
        )
    }

    static func serverDeliveries(_ server: SessionWireState?) -> [String: String] {
        var out: [String: String] = [:]
        for n in server?.notices ?? [] {
            if out[n.version] == nil {
                out[n.version] = n.deliveredAt
            }
        }
        return out
    }

    /// All restriction IDs currently held by `state` (active + cleared + signals),
    /// matching `restrictionsOf` in the policy state engine.
    static func restrictionIds(of state: Policy.SessionState) -> [String] {
        var out: [String] = []
        for r in state.refusals { out.append(r.requestId) }
        for r in state.cleared.refusals { out.append(r.requestId) }
        for o in state.objections { out.append(o.requestId) }
        for o in state.cleared.objections { out.append(o.requestId) }
        for r in state.rights { out.append(r.requestId) }
        for r in state.cleared.rights { out.append(r.requestId) }
        for s in state.signals {
            out.append("signal:\(s.activity.rawValue)|\(s.right)|\(s.scope.rawValue)|\(s.firstSeenAt)")
        }
        return out
    }

    /// Signal applications GPC calls for now, grouped by right (`signalApplications` in signals/gpc.ts).
    static func signalApplications(
        state: Policy.SessionState,
        gpc: Bool,
        policy: Policy.ResolvedPolicy
    ) -> [SignalApplication] {
        guard gpc else { return [] }
        let eligible = policy.signals
            .filter { binding in
                guard let existing = state.signals.first(where: {
                    $0.activity == binding.activity && $0.right == binding.right
                }) else {
                    return true
                }
                return existing.optedBackInAt != nil && existing.absentAfterOptBackIn == true
            }
            .map { Policy.SignalTargetBinding(activity: $0.activity, right: $0.right) }
            .sorted {
                PolicyDigest.compareUTF16("\($0.activity.rawValue)\($0.right)", "\($1.activity.rawValue)\($1.right)")
            }
        var byRight: [String: [Policy.SignalTargetBinding]] = [:]
        for b in eligible {
            byRight[b.right, default: []].append(b)
        }
        return byRight.keys
            .sorted(by: PolicyDigest.compareUTF16)
            .map { SignalApplication(right: $0, bindings: byRight[$0] ?? []) }
    }

    static func signalMemory(
        state: Policy.SessionState,
        previous: [String: StoredSignalV4] = [:]
    ) -> [String: StoredSignalV4] {
        var out: [String: StoredSignalV4] = [:]
        for s in state.signals {
            let key = signalKey(activity: s.activity, right: s.right, scope: s.scope)
            let firstSeenAt = (s.firstSeenAt.hasPrefix("1970-") ? previous[key]?.firstSeenAt : nil) ?? s.firstSeenAt
            if let optedBackInAt = s.optedBackInAt {
                out[key] = StoredSignalV4(
                    firstSeenAt: firstSeenAt,
                    optedBackInAt: optedBackInAt,
                    absentSinceOptBackIn: s.absentAfterOptBackIn == true
                )
            } else {
                out[key] = StoredSignalV4(firstSeenAt: firstSeenAt)
            }
        }
        return out
    }
}
