import Foundation

// MARK: - Synchronous Immediate Actions for ConsentCore Bridge

extension ConsentSession {
    /// Synchronously performs an immediate control press without awaiting a network flush.
    /// Used by `ConsentCore.save(_:expectedRevision:)` so existing synchronous callers never block a thread.
    @discardableResult
    public func pressSync(
        _ controlId: String,
        options pressOptions: SessionPressOptions = SessionPressOptions(),
        actor: Policy.ActorInfo = Policy.ActorInfo(type: .subject),
        scope: Policy.Scope = .device
    ) -> SessionPressResult {
        let prep: Result<(Policy.ResolvedPolicy, Policy.Envelope, Policy.Control, BuildContext), SessionPressFailure> = lock.withLock {
            guard let policy = view?.policy, let current = envelopeForLocked(scope: scope) else {
                return .failure(.policyPending)
            }
            let revision = server?.revision ?? SessionWire.rootRevision
            if let viewRev = pressOptions.viewRevision, viewRev != revision {
                return .failure(.staleView)
            }
            let env = pressOptions.view?.envelope ?? current
            guard let control = env.controls.first(where: { $0.id == controlId }) else {
                return .failure(.notInEnvelope)
            }
            if SessionCommands.isDisabled(control) {
                return .failure(.locked)
            }
            var base = BuildContext(
                actor: actor,
                scope: scope,
                source: pressOptions.source,
                env: env,
                pressed: control,
                surface: nil,
                notice: nil,
                actionAtMs: pressOptions.actionAtMs,
                expectedRevision: pressOptions.view?.expected,
                observed: pressOptions.view.flatMap { observedOfCaptureLocked($0) },
                requestId: nil,
                expiresAt: nil,
                stepOnePending: nil,
                views: []
            )
            base.choiceMeta = pressChoiceMeta(control, actionAtMs: pressOptions.actionAtMs)
            return .success((policy, env, control, base))
        }
        switch prep {
        case let .failure(reason):
            return .failed(reason)
        case let .success((policy, env, control, base)):
            let mirrorSnapshot = lock.withLock { mirror }
            let rawDrafts: [SessionActDraft]
            switch control.kind {
            case .acceptAll:
                rawDrafts = SessionCommands.acceptAllActs(policy, control: control)
            case .rejectAll:
                rawDrafts = SessionCommands.rejectAllActs(policy, state: mirrorSnapshot, env: env, control: control)
            case .purposeSwitch, .operationSwitch, .separateSwitch:
                let val = pressOptions.value ?? true
                rawDrafts = SessionCommands.saveActs(
                    policy,
                    state: mirrorSnapshot,
                    env: env,
                    draft: [(control.id, val)],
                    controlId: control.id,
                    includeUntouched: false
                )
            case .acknowledge:
                guard case let .acknowledge(notice) = control.payload else {
                    return .failed(.notInEnvelope)
                }
                var ackCtx = base
                ackCtx.notice = notice
                let d = SessionActDraft(action: .acknowledge, target: "notice:\(scope.rawValue)", control: control.id)
                return submitImmediateSync(drafts: [SubmittedDraft(draft: d, view: nil)], ctx: ackCtx)
            case .close:
                rawDrafts = SessionCommands.dismissActs(policy, state: mirrorSnapshot, env: env, how: .close)
            default:
                return .failed(.notInEnvelope)
            }
            var drafts = rawDrafts.map { SubmittedDraft(draft: $0, view: nil) }
            if let adapters = pressOptions.adapters, !adapters.isEmpty, !drafts.isEmpty {
                drafts[drafts.count - 1].draft.adapters = adapters
            }
            return submitImmediateSync(drafts: drafts, ctx: base)
        }
    }

    /// Synchronously saves staged or explicit switch choices into the mirror and durable outbox.
    @discardableResult
    public func saveSync(
        _ saveOptions: SessionSaveOptions = SessionSaveOptions(),
        actor: Policy.ActorInfo = Policy.ActorInfo(type: .subject),
        scope: Policy.Scope = .device
    ) -> SessionPressResult {
        let prep: Result<([(id: String, value: Bool)], [SubmittedDraft], BuildContext), SessionPressFailure> = lock.withLock {
            guard let policy = view?.policy, let current = envelopeForLocked(scope: scope) else {
                return .failure(.policyPending)
            }
            let revision = server?.revision ?? SessionWire.rootRevision
            if let viewRev = saveOptions.viewRevision, viewRev != revision {
                return .failure(.staleView)
            }
            let submitted = saveOptions.draft ?? draft
            if let wrong = wrongSaveActorLocked(
                draft: submitted,
                current: current,
                actor: actor,
                options: saveOptions
            ) {
                return .failure(wrong)
            }
            guard let plan = planSaveLocked(
                policy: policy,
                current: current,
                submitted: submitted,
                options: saveOptions
            ) else {
                return .failure(.staleView)
            }
            var drafts = plan.drafts
            if let adapters = saveOptions.adapters, !adapters.isEmpty, !drafts.isEmpty {
                drafts[drafts.count - 1].draft.adapters = adapters
            }
            let ctx = BuildContext(
                actor: actor,
                scope: scope,
                source: saveOptions.source,
                env: plan.env,
                pressed: nil,
                surface: .settings,
                notice: nil,
                actionAtMs: saveOptions.actionAtMs,
                expectedRevision: plan.expectedRevision,
                observed: plan.observed,
                requestId: nil,
                expiresAt: nil,
                stepOnePending: nil,
                explicitNotExpanding: plan.explicitNotExpanding,
                views: plan.views,
                choiceMeta: saveChoiceMetaLocked(submitted: submitted, current: current, options: saveOptions)
            )
            return .success((submitted, drafts, ctx))
        }
        switch prep {
        case let .failure(reason):
            return .failed(reason)
        case let .success((submitted, drafts, ctx)):
            let result = submitImmediateSync(drafts: drafts, ctx: ctx)
            if result.isOK, saveOptions.draft == nil {
                lock.withLock {
                    for (id, value) in submitted {
                        if let idx = draft.firstIndex(where: { $0.id == id && $0.value == value }) {
                            draft.remove(at: idx)
                        }
                    }
                }
            }
            return result
        }
    }

    /// Synchronously acknowledges a first-layer notice or dismisses the prompt.
    @discardableResult
    public func dismissNoticeSync(
        source: Policy.ActSource = .banner,
        actor: Policy.ActorInfo = Policy.ActorInfo(type: .subject),
        scope: Policy.Scope = .device
    ) -> SessionPressResult {
        let prep: Result<(Policy.Envelope, [SubmittedDraft], BuildContext, Bool, SessionEpoch), SessionPressFailure> = lock.withLock {
            guard let policy = view?.policy, let env = envelopeForLocked(scope: scope) else {
                return .failure(.policyPending)
            }
            if let ackControl = env.controls.first(where: { $0.kind == .acknowledge }),
               case let .acknowledge(notice) = ackControl.payload
            {
                let d = SessionActDraft(
                    action: .acknowledge,
                    target: "notice:\(scope.rawValue)",
                    control: ackControl.id
                )
                let ctx = BuildContext(
                    actor: actor,
                    scope: scope,
                    source: source,
                    env: env,
                    pressed: ackControl,
                    surface: .first,
                    notice: notice,
                    actionAtMs: nil,
                    expectedRevision: nil,
                    observed: nil,
                    requestId: nil,
                    expiresAt: nil,
                    stepOnePending: nil,
                    views: []
                )
                return .success((env, [SubmittedDraft(draft: d, view: nil)], ctx, false, epochLocked()))
            }
            let drafts = SessionCommands.dismissActs(policy, state: mirror, env: env, how: .close)
                .map { SubmittedDraft(draft: $0, view: nil) }
            let ctx = BuildContext(
                actor: actor,
                scope: scope,
                source: source,
                env: env,
                pressed: nil,
                surface: .first,
                notice: nil,
                actionAtMs: nil,
                expectedRevision: nil,
                observed: nil,
                requestId: nil,
                expiresAt: nil,
                stepOnePending: nil,
                views: [],
                choiceMeta: dismissChoiceMeta(.close, actionAtMs: nil)
            )
            return .success((env, drafts, ctx, true, epochLocked()))
        }
        switch prep {
        case let .failure(reason):
            return .failed(reason)
        case let .success((env, drafts, ctx, recordDismissal, epoch)):
            let result = submitImmediateSync(drafts: drafts, ctx: ctx)
            if recordDismissal {
                return applyDismissal(env: env, how: .close, result: result, epoch: epoch)
            }
            return result
        }
    }

    private func submitImmediateSync(drafts: [SubmittedDraft], ctx: BuildContext) -> SessionPressResult {
        reportingChoiceSync(ctx) { submitActsSync(drafts: drafts, ctx: $0) }
    }

    private func submitActsSync(drafts: [SubmittedDraft], ctx: BuildContext) -> SessionPressResult {
        enum SyncCheck {
            case fail(SessionPressFailure)
            case refused(SessionPressFailure, explicit: [SubmittedDraft], ctx: BuildContext)
            case ok(BuildContext)
        }
        let check: SyncCheck = lock.withLock {
            guard view != nil else { return .fail(.policyPending) }
            let observed = observedForLocked(ctx: ctx)
            var withObs = ctx
            withObs.observed = observed
            if ageHeldLocked() {
                let restrictive = drafts.filter { PolicyStateEngine.classifyAction($0.draft.action) == .restrictive }
                if restrictive.count == drafts.count {
                    return .ok(withObs)
                }
                let explicit = (ctx.explicitNotExpanding ?? restrictive).filter {
                    PolicyStateEngine.classifyAction($0.draft.action) == .restrictive
                }
                return .refused(.policyPending, explicit: explicit, ctx: withObs)
            }
            let expandingDrafts = drafts.filter { PolicyStateEngine.classifyAction($0.draft.action) == .expanding }
            if !expandingDrafts.isEmpty {
                let pressedIn = captureLocked(actor: ctx.actor, scope: ctx.scope, env: ctx.env)
                let refusal: SessionPressFailure?
                if isStaleLocked(expanding: expandingDrafts.map(\.draft), pressedIn: pressedIn, ctx: ctx) {
                    refusal = .staleView
                } else if isExpiredLocked(ctx: ctx) {
                    refusal = .stepExpired
                } else {
                    refusal = nil
                }
                if let refusal {
                    let notExpanding = ctx.explicitNotExpanding
                        ?? drafts.filter { PolicyStateEngine.classifyAction($0.draft.action) != .expanding }
                    let fit = draftsFitBatchLocked(drafts: notExpanding, ctx: withObs, observed: observed)
                    return .refused(refusal, explicit: fit ? notExpanding : [], ctx: withObs)
                }
            }
            if !draftsFitBatchLocked(drafts: drafts, ctx: withObs, observed: observed) {
                return .fail(.staleView)
            }
            return .ok(withObs)
        }
        switch check {
        case let .fail(reason):
            return .failed(reason)
        case let .refused(reason, explicit, withObs):
            if !explicit.isEmpty {
                _ = enqueue(drafts: explicit, ctx: withObs)
            }
            return .failed(reason)
        case let .ok(withObs):
            guard let acts = enqueue(drafts: drafts, ctx: withObs) else { return .failed(.queueWriteFailed) }
            return .ok(acts: acts)
        }
    }
}
