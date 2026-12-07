import Foundation

// MARK: - Outbox Flush, Batching, Settlement & Error Recovery

extension ConsentSession {
    /// The send loop's turn. One pass sends at a time; a `flush()` that lands
    /// while one runs asks it to run once more and waits for it to finish.
    enum SenderState {
        case idle
        /// A pass runs. `again`: a later `flush()` asked for one more pass.
        /// `waiters`: those calls, resumed when the last pass ends.
        case sending(again: Bool, waiters: [CheckedContinuation<Void, Never>])
    }

    /// Sends every open act that can go now. A dispose() does not stop it: the
    /// person's acts still in the outbox are still sent.
    public func flush() async {
        guard options.transport != nil, !options.dryRun else { return }
        let owns: Bool = lock.withLock {
            switch sender {
            case .idle:
                sender = .sending(again: false, waiters: [])
                return true
            case let .sending(_, waiters):
                sender = .sending(again: true, waiters: waiters)
                return false
            }
        }
        if !owns {
            await withCheckedContinuation { (cont: CheckedContinuation<Void, Never>) in
                let finished: Bool = lock.withLock {
                    guard case let .sending(again, waiters) = sender else { return true }
                    sender = .sending(again: again, waiters: waiters + [cont])
                    return false
                }
                if finished { cont.resume() }
            }
            return
        }

        while true {
            await sendAll()
            let done: [CheckedContinuation<Void, Never>]? = lock.withLock {
                guard case let .sending(again, waiters) = sender else { return [] }
                if again {
                    sender = .sending(again: false, waiters: waiters)
                    return nil
                }
                sender = .idle
                armRetryLocked()
                return waiters
            }
            if let done {
                for waiter in done { waiter.resume() }
                return
            }
        }
    }

    // MARK: - Batch Validation & Construction

    func draftsFitBatchLocked(
        drafts: [SubmittedDraft],
        ctx: BuildContext,
        observed: Policy.Observed
    ) -> Bool {
        guard options.transport != nil, !drafts.isEmpty else { return true }
        var withObs = ctx
        withObs.observed = observed
        withObs.gpc = ctx.gpcSampled ?? options.readGpc()
        for item in drafts {
            let act = buildActLocked(draft: item, ctx: withObs, preview: true)
            if act.observed.pending.count > SessionWire.shownMaxPending {
                return false
            }
            var (request, _) = batchRequestLocked(batch: [act], first: act)
            let env = item.view?.env ?? ctx.env
            if request.envelopeBody == nil,
               let env,
               needsBodyLocked(env.hash) || !act.observed.pending.isEmpty
            {
                request = SessionCommandBatch(
                    subjectId: request.subjectId,
                    property: request.property,
                    shown: request.shown,
                    sdk: request.sdk,
                    identityToken: request.identityToken,
                    observedSignals: request.observedSignals,
                    envelopeBody: env,
                    commands: request.commands,
                    experiment: request.experiment
                )
            }
            if SessionOutbox.jsonBytes(request) > SessionWire.batchMaxBytes {
                return false
            }
        }
        return true
    }

    func sendAsLocked(_ act: QueuedAct) -> String? {
        guard let token = identityToken, !token.isEmpty else { return nil }
        if act.account == nil || act.account == account {
            return account
        }
        return nil
    }

    func sendableLocked(_ act: QueuedAct) -> Bool {
        guard act.localOnly != true else { return false }
        guard mirrorableLocked(act) else { return false }
        if act.command.scope == .knownPerson {
            return identityToken != nil
        }
        return true
    }

    func batchRequestLocked(
        batch: [QueuedAct],
        first: QueuedAct
    ) -> (request: SessionCommandBatch, bodyHash: String?) {
        let bodyHash = batch.compactMap(\.envelopeHash).first { needsBodyLocked($0) }
        let shown = SessionShown(
            age: first.shown.age,
            artifact: first.shown.artifact,
            language: first.shown.language,
            pending: first.observed.pending,
            policy: first.shown.policy,
            revisions: first.observed.revisions,
            territory: first.shown.territory
        )
        let token: String? = (identityToken != nil && sendAsLocked(first) != nil) ? identityToken : nil
        let body: Policy.Envelope? = bodyHash.flatMap { bodyOfLocked($0) }
        let request = SessionCommandBatch(
            subjectId: first.subjectId,
            property: first.property,
            shown: shown,
            sdk: options.sdk,
            identityToken: token,
            observedSignals: first.observedSignals,
            envelopeBody: body,
            commands: batch.map(\.command),
            experiment: first.experiment
        )
        return (request, bodyHash)
    }

    private func requestBytesLocked(_ batch: [QueuedAct]) -> Int {
        guard let first = batch.first else { return 0 }
        return SessionOutbox.jsonBytes(batchRequestLocked(batch: batch, first: first).request)
    }

    // MARK: - Send Loop

    private func sendAll() async {
        guard let transport = options.transport else { return }
        var bodyRetries: [String: Int] = [:]
        var loop = SendErrorLoop()
        var refreshedArtifacts = Set<String>()

        // A dispose() does not stop this loop: the person's acts still in the outbox are still sent.
        while true {
            let next: InFlightBatch? = lock.withLock {
                guard !policiesUnconfigured else { return nil }
                return takeBatchLocked()
            }
            guard let sent = next else { return }

            do {
                let response = try await transport.sendCommands(sent.request)
                let settled = settleBatch(sent: sent, response: response, bodyRetries: &bodyRetries)
                if !settled.continued { return }
                await refreshMovedRelease(
                    currentArtifact: response.currentArtifact,
                    refreshedArtifacts: &refreshedArtifacts
                )
                if settled.staleRefused > 0, response.currentArtifact == nil {
                    let shouldRefresh: Bool = lock.withLock {
                        !disposed
                            && isCurrentLocked(sent)
                            && loop.staleRetries < Self.maxStaleViewRetries
                    }
                    if shouldRefresh {
                        loop.staleRetries += 1
                        options.transport?.invalidate()
                        await refresh()
                    }
                }
            } catch {
                let outcome = await handleSendError(sent: sent, error: error, loop: &loop)
                if outcome != .continueLoop { return }
            }
        }
    }

    private func refreshMovedRelease(
        currentArtifact: String?,
        refreshedArtifacts: inout Set<String>
    ) async {
        guard let currentArtifact else { return }
        let shouldRefresh: Bool = lock.withLock {
            guard !disposed,
                  let view,
                  currentArtifact != view.hashes.artifact,
                  !refreshedArtifacts.contains(currentArtifact)
            else { return false }
            return true
        }
        guard shouldRefresh else { return }
        refreshedArtifacts.insert(currentArtifact)
        options.transport?.invalidate()
        await refresh()
    }

    private func takeBatchLocked() -> InFlightBatch? {
        while true {
            let planned = SessionOutbox.planBatch(
                acts: outbox.all(),
                nowMs: clock.nowMs(),
                needsBody: { [self] hash in needsBodyLocked(hash) },
                sendable: { [self] act in sendableLocked(act) },
                queued: { [self] act in belongsLocked(act) },
                sendAs: { [self] act in sendAsLocked(act) },
                requested: { _ in false },
                alone: { [self] act in alone.contains(act.command.idempotencyKey) },
                requestBytes: { [self] acts in requestBytesLocked(acts) }
            )
            guard let first = planned.acts.first else { return nil }
            let batch = planned.acts

            if first.observed.pending.count > SessionWire.shownMaxPending
                || requestBytesLocked(batch) > SessionWire.batchMaxBytes
            {
                rejectActLocked(first, code: "too_large")
                releaseBodiesLocked([first.envelopeHash])
                continue
            }

            let (request, bodyHash) = batchRequestLocked(batch: batch, first: first)
            outbox.mutate { doc, unsaved in
                let keys = Set(batch.map(\.command.idempotencyKey))
                for i in doc.acts.indices where keys.contains(doc.acts[i].command.idempotencyKey)
                    && doc.acts[i].status.canMove(to: .sent)
                {
                    doc.acts[i].status = .sent
                }
                for i in unsaved.indices where keys.contains(unsaved[i].command.idempotencyKey)
                    && unsaved[i].status.canMove(to: .sent)
                {
                    unsaved[i].status = .sent
                }
            }
            return InFlightBatch(
                batch: batch,
                bodyHash: bodyHash,
                clearGen: clearGen,
                identity: request.identityToken,
                request: request,
                resets: resets
            )
        }
    }

    // MARK: - Batch Settlement

    private func settleBatch(
        sent: InFlightBatch,
        response: SessionCommandsResponse,
        bodyRetries: inout [String: Int]
    ) -> (continued: Bool, staleRefused: Int) {
        let (shouldContinue, staleRefused, staleRefusedNonRestrictive): (Bool, Int, Int) = lock.withLock {
            if !isCurrentLocked(sent) {
                diagnostic("response-dropped", nil)
                return (false, 0, 0)
            }
            if let bodyHash = sent.bodyHash {
                sentBodies.insert(bodyHash)
            }
            let retryHashes = computeBodyRetryHashesLocked(
                batch: sent.batch,
                response: response,
                bodyRetries: &bodyRetries
            )
            for hash in retryHashes {
                sentBodies.remove(hash)
            }
            var staleRefusedCount = 0
            var staleNonRestrictiveCount = 0
            let nextGen = max(stateGen, personGen) + 1
            for result in response.results {
                if case let .refused(key, code) = result,
                   code == "stale-view",
                   let act = sent.batch.first(where: { $0.command.idempotencyKey == key })
                {
                    staleRefusedCount += 1
                    if !act.isRestrictive {
                        staleNonRestrictiveCount += 1
                    }
                }
                settleResultLocked(
                    batch: sent.batch,
                    result: result,
                    retryHashes: retryHashes,
                    gen: nextGen
                )
            }
            if staleNonRestrictiveCount > 0 {
                staleRejections += staleNonRestrictiveCount
            }
            commitStateLocked(response.state, gen: nextGen, identity: sent.identity)
            stateConfirmed = true
            awaiting.remove(.device)
            if let identity = sent.identity, identity == identityToken {
                awaiting.remove(.knownPerson)
            }
            dropSupersededRejectionsLocked()
            pruneOutboxLocked()
            releaseBodiesLocked(sent.batch.map(\.envelopeHash))
            return (true, staleRefusedCount, staleNonRestrictiveCount)
        }
        if shouldContinue {
            recompute()
            if staleRefusedNonRestrictive > 0 && !lock.withLock({ disposed }) {
                notifyListeners()
            }
        }
        return (shouldContinue, staleRefused)
    }

    private func computeBodyRetryHashesLocked(
        batch: [QueuedAct],
        response: SessionCommandsResponse,
        bodyRetries: inout [String: Int]
    ) -> Set<String> {
        var hashes = Set<String>()
        for result in response.results {
            guard case let .refused(key, code) = result,
                  code == "envelope_required",
                  let act = batch.first(where: { $0.command.idempotencyKey == key }),
                  let hash = act.envelopeHash,
                  bodyOfLocked(hash) != nil,
                  (bodyRetries[hash] ?? 0) < Self.maxBodyRetries
            else { continue }
            hashes.insert(hash)
        }
        for hash in hashes {
            bodyRetries[hash, default: 0] += 1
        }
        return hashes
    }

    private func settleResultLocked(
        batch: [QueuedAct],
        result: SessionCommandResult,
        retryHashes: Set<String>,
        gen: Int
    ) {
        guard let act = batch.first(where: { $0.command.idempotencyKey == result.idempotencyKey }) else {
            return
        }
        switch result {
        case let .refused(key, code):
            if code == "envelope_required", let hash = act.envelopeHash, retryHashes.contains(hash) {
                outbox.move(key, to: .queued)
            } else {
                rejectActLocked(act, code: code)
            }
        case let .acknowledged(_, key, eventId, effective, resultingRevision, receipt, _, _):
            // Only an act in flight takes the answer's status; one that moved on stays as it is.
            outbox.move(key, to: .acknowledged) { item in
                item.ackGen = gen
                item.effective = effective
                item.eventId = eventId
                item.receipt = receipt
                item.resultingRevision = resultingRevision
            }
            resulting[act.command.requestId] = resultingRevision
            events[eventId] = act.command.requestId
            rememberStepOneLocked(act: act, resultingRevision: resultingRevision)
            if let receipt {
                receipts[act.command.requestId] = receipt
                receipts[eventId] = receipt
                actReceipts[key] = receipt
                if let store = options.store, let data = receipt.data(using: .utf8) {
                    _ = store.set(data, for: "\(receiptPrefix)\(subjectId).\(key)")
                }
            }
        }
    }

    private func rememberStepOneLocked(act: QueuedAct, resultingRevision: String) {
        let cmd = act.command
        guard cmd.action == .optBackIn,
              cmd.step == .one,
              let right = cmd.right,
              cancelledOptBackIns[cmd.requestId] == nil
        else { return }
        let key = Self.liftKey(right: right, scope: cmd.scope)
        if var existing = lifts[key], existing.requestId == cmd.requestId {
            existing.resultingRevision = resultingRevision
            lifts[key] = existing
        }
    }

    private func rejectActLocked(_ act: QueuedAct, code: String) {
        outbox.move(act.command.idempotencyKey, to: .rejected) { item in
            item.code = code
        }
        diagnostic("act-rejected", "\(code): \(act.command.idempotencyKey)")
    }

    private static func decisionIds(_ cmd: SessionWireCommand) -> [String] {
        if let decisions = cmd.decisions, !decisions.isEmpty {
            return decisions.map { d in
                let act = d.activity?.rawValue ?? ""
                let purp = d.activity == nil ? "" : d.purpose.rawValue
                return "decision|\(d.operation)|\(act)|\(purp)|\(cmd.scope.rawValue)"
            }
        }
        let key = SessionCommands.targetKey(cmd.target) ?? cmd.target
        return ["decision|\(key)|||\(cmd.scope.rawValue)"]
    }

    private static func restrictionKeys(_ cmd: SessionWireCommand) -> [String] {
        switch cmd.action {
        case .refuse, .withdraw:
            return decisionIds(cmd)
        case .object:
            return ["object|\(cmd.target)|\(cmd.scope.rawValue)"]
        case .optOut, .limit, .signal:
            return ["right|\(cmd.target)|\(cmd.scope.rawValue)"]
        default:
            return []
        }
    }

    private static func answeredKeys(_ cmd: SessionWireCommand) -> [String] {
        switch cmd.action {
        case .grant, .refuse, .withdraw:
            return decisionIds(cmd)
        case .object:
            return ["object|\(cmd.target)|\(cmd.scope.rawValue)"]
        case .optOut, .limit, .signal:
            return ["right|\(cmd.target)|\(cmd.scope.rawValue)"]
        case .optBackIn:
            if !cmd.target.hasPrefix("right:") {
                return ["object|\(cmd.target)|\(cmd.scope.rawValue)"]
            }
            return cmd.step == .one ? [] : ["right|\(cmd.target)|\(cmd.scope.rawValue)"]
        default:
            return []
        }
    }

    private static func scopedAccountKeys(_ act: QueuedAct, _ keys: [String]) -> [String] {
        if act.command.scope == .knownPerson {
            return keys.map { "\($0)|\(act.account ?? "")" }
        }
        return keys
    }

    private func dropSupersededRejectionsLocked() {
        let all = outbox.all().filter { belongsLocked($0) }
        var supersededKeys = Set<String>()
        var updatedAnswers: [String: [String]] = [:]

        for (index, rejected) in all.enumerated() {
            guard rejected.status == .rejected, rejected.isRestrictive else { continue }
            let later = all[(index + 1)...].filter { $0.status == .acknowledged && $0.effective == true }
            let answers = Set(later.flatMap { Self.scopedAccountKeys($0, Self.answeredKeys($0.command)) })
            let stored = rejected.answered ?? []
            let keys = Self.scopedAccountKeys(rejected, Self.restrictionKeys(rejected.command))
            let heard = keys.filter { stored.contains($0) || answers.contains($0) }
            if !keys.isEmpty && heard.count == keys.count {
                supersededKeys.insert(rejected.command.idempotencyKey)
            } else if heard.count > stored.count {
                updatedAnswers[rejected.command.idempotencyKey] = heard
            }
        }

        if supersededKeys.isEmpty && updatedAnswers.isEmpty { return }
        outbox.mutate { doc, unsaved in
            doc.acts.removeAll { supersededKeys.contains($0.command.idempotencyKey) }
            unsaved.removeAll { supersededKeys.contains($0.command.idempotencyKey) }
            for i in doc.acts.indices {
                if let ans = updatedAnswers[doc.acts[i].command.idempotencyKey] {
                    doc.acts[i].answered = ans
                }
            }
            for i in unsaved.indices {
                if let ans = updatedAnswers[unsaved[i].command.idempotencyKey] {
                    unsaved[i].answered = ans
                }
            }
        }
    }

    private func pruneOutboxLocked() {
        outbox.mutate { doc, unsaved in
            doc.acts.removeAll { act in
                act.status == .acknowledged
                    || act.status == .undelivered
                    || (act.status == .rejected && !act.isRestrictive)
            }
            unsaved.removeAll { act in
                act.status == .acknowledged
                    || act.status == .undelivered
                    || (act.status == .rejected && !act.isRestrictive)
            }
        }
    }

    // MARK: - Error Recovery

    private enum SendOutcome {
        case continueLoop
        case done
    }

    private func handleSendError(
        sent: InFlightBatch,
        error: Error,
        loop: inout SendErrorLoop
    ) async -> SendOutcome {
        if let reqErr = error as? SessionRequestError {
            // 422 stale-view -> refresh init, rebuild restrictive acts, count expanding staleRejections
            if reqErr.status == 422 && reqErr.reason == "stale-view" {
                return await handleStaleViewBatch(sent: sent, error: reqErr, loop: &loop)
            }
            // 401 identity_token_invalid -> refresh once and retry, else drop identity and requeue device acts
            if let tokenErr = isIdentityTokenError(reqErr) {
                return await handleIdentityTokenBatch(sent: sent, error: tokenErr, loop: &loop)
            }
            // 404 policies unconfigured
            if reqErr.status == 404 {
                let applied: Bool = lock.withLock {
                    guard isCurrentLocked(sent) else {
                        return false
                    }
                    markPoliciesUnconfiguredLocked()
                    rejectWholeWithoutSplitLocked(sent: sent, code: reqErr.code ?? "not_found")
                    return true
                }
                if applied {
                    diagnostic("policies-unconfigured", reqErr.description)
                    recompute()
                }
                return .done
            }
            // 422 known-person-not-available
            if reqErr.status == 422 && reqErr.reason == "known-person-not-available" {
                return handleKnownPersonBatch(sent: sent, error: reqErr)
            }
            // 409 subject_conflict
            if reqErr.status == 409 && reqErr.code == "subject_conflict" {
                return await handleSubjectConflictBatch(sent: sent, error: reqErr, loop: &loop)
            }
            // 409 identity_conflict
            if reqErr.status == 409 && reqErr.code == "identity_conflict" {
                let applied: Bool = lock.withLock {
                    guard isCurrentLocked(sent) else {
                        return false
                    }
                    diagnostic("identity-conflict", reqErr.description)
                    rejectWholeWithoutSplitLocked(sent: sent, code: "identity_conflict")
                    return true
                }
                if applied {
                    recompute(persist: false)
                }
                return .done
            }
            // Terminal 4xx -> reject or split batch
            if Self.terminalBatchStatuses.contains(reqErr.status) {
                let applied: Bool = lock.withLock {
                    guard isCurrentLocked(sent) else {
                        return false
                    }
                    rejectBatchLocked(sent: sent, error: reqErr)
                    return true
                }
                guard applied else { return .done }
                recompute(persist: false)
                if reqErr.status == 409 && reqErr.code == "conflict" && sent.batch.count == 1 {
                    let scope: Policy.Scope = lock.withLock { identityToken == nil ? .device : .knownPerson }
                    await fetchState(scope: scope)
                }
                return .continueLoop
            }
        }

        // Retryable network / 5xx / 429 error -> exponential backoff
        let applied: Bool = lock.withLock {
            guard isCurrentLocked(sent) else {
                return false
            }
            retryLaterLocked(batch: sent.batch, error: error)
            return true
        }
        if applied {
            recompute(persist: false)
        }
        return .done
    }

    private func handleStaleViewBatch(
        sent: InFlightBatch,
        error: SessionRequestError,
        loop: inout SendErrorLoop
    ) async -> SendOutcome {
        let (applied, rejectedNonRestrictive, staleShown): (Bool, Int, QueuedActView?) = lock.withLock {
            guard isCurrentLocked(sent) else {
                return (false, 0, nil)
            }
            diagnostic("batch-stale-view", error.description)
            var nonRest = 0
            for act in sent.batch {
                let key = act.command.idempotencyKey
                rejectActLocked(act, code: "stale-view")
                alone.remove(key)
                if !act.isRestrictive {
                    nonRest += 1
                }
            }
            releaseBodiesLocked(sent.batch.map(\.envelopeHash))
            return (true, nonRest, sent.batch.first?.shown)
        }
        guard applied else { return .done }
        recompute(persist: false)

        guard let staleShown, !lock.withLock({ disposed }) else {
            if rejectedNonRestrictive > 0 {
                lock.withLock { staleRejections += rejectedNonRestrictive }
                if !lock.withLock({ disposed }) { notifyListeners() }
            }
            return .done
        }

        options.transport?.invalidate()
        await refresh()

        let canRetry: Bool = lock.withLock {
            guard let currentView = view,
                  !policiesUnconfigured,
                  isCurrentLocked(sent),
                  !disposed
            else { return false }
            let moved = currentView.hashes.artifact != staleShown.artifact
                || currentView.hashes.policy != staleShown.policy
            return moved && loop.staleRetries < Self.maxStaleViewRetries
        }

        var next: SendOutcome = .done
        if canRetry {
            loop.staleRetries += 1
            next = .continueLoop
        }
        if rejectedNonRestrictive > 0 {
            lock.withLock { staleRejections += rejectedNonRestrictive }
            if !lock.withLock({ disposed }) { notifyListeners() }
        }
        return next
    }

    private func handleSubjectConflictBatch(
        sent: InFlightBatch,
        error: SessionRequestError,
        loop: inout SendErrorLoop
    ) async -> SendOutcome {
        let (applied, restrictive, restrictiveBodies): (Bool, [QueuedAct], [String: Policy.Envelope]) = lock.withLock { () -> (Bool, [QueuedAct], [String: Policy.Envelope]) in
            guard isCurrentLocked(sent) else {
                return (false, [], [:])
            }
            diagnostic("subject-conflict", error.description)
            var rest = sent.batch.filter(\.isRestrictive)
            var extraBodies: [String?] = []
            if loop.subjectRotations < 1 {
                // The subject rotates, so the dead subject's acts queued behind this
                // batch would never be sent: reject them with it, and rebuild the
                // restrictive ones for the new subject.
                let batchKeys = Set(sent.batch.map(\.command.idempotencyKey))
                let backendFree = options.transport == nil || options.dryRun
                for act in outbox.all() {
                    let key = act.command.idempotencyKey
                    guard !batchKeys.contains(key),
                          act.isOpen,
                          act.subjectId == sent.request.subjectId,
                          act.property == options.property,
                          act.clearGen >= clearGen,
                          (act.localOnly == true) == backendFree
                    else { continue }
                    rejectActLocked(act, code: "subject_conflict")
                    alone.remove(key)
                    extraBodies.append(act.envelopeHash)
                    if act.isRestrictive {
                        rest.append(act)
                    }
                }
            }
            let restBodies = captureBodiesLocked(rest)
            rejectWholeWithoutSplitLocked(sent: sent, code: "subject_conflict")
            if !extraBodies.isEmpty {
                releaseBodiesLocked(extraBodies)
            }
            if loop.subjectRotations < 1 {
                subjectId = options.uuid()
                minted = true
                deviceState = nil
                personState = nil
                server = nil
                stateConfirmed = true
            }
            return (true, rest, restBodies)
        }
        guard applied else { return .done }
        recompute(persist: false)
        guard loop.subjectRotations < 1, !lock.withLock({ disposed }) else {
            return .done
        }
        loop.subjectRotations += 1
        if !restrictive.isEmpty {
            rebuildRestrictiveActs(restrictive, freshSubject: true, bodies: restrictiveBodies)
            return .continueLoop
        }
        return .done
    }

    private func handleIdentityTokenBatch(
        sent: InFlightBatch,
        error: SessionRequestError,
        loop: inout SendErrorLoop
    ) async -> SendOutcome {
        let canTryRefresh: Bool = lock.withLock {
            sent.identity != nil
                && loop.tokenRefreshes < 1
                && isCurrentLocked(sent)
                && sent.request.subjectId == subjectId
                && !disposed
        }
        if canTryRefresh {
            let fresh = await tryRefreshIdentityToken(failedToken: sent.identity)
            if fresh != nil && !lock.withLock({ disposed }) {
                loop.tokenRefreshes += 1
                let requeuedForRetry: Bool = lock.withLock {
                    guard isCurrentLocked(sent) else {
                        return false
                    }
                    for act in sent.batch {
                        outbox.move(act.command.idempotencyKey, to: .queued)
                    }
                    return true
                }
                guard requeuedForRetry else { return .done }
                recompute(persist: false)
                return .continueLoop
            }
        }

        let (applied, shouldContinue, rebuilt): (Bool, Bool, Bool) = lock.withLock {
            guard isCurrentLocked(sent) else {
                return (false, false, false)
            }
            let clearedIdentity = sent.identity != nil && sent.identity == identityToken
            let clearedAccount = clearedIdentity ? account : nil
            if clearedIdentity {
                failIdentityTokenLocked(error)
            }
            let code = error.code ?? "identity_token_invalid"
            let (didRequeue, didRebuild) = settleAccountUnavailableLocked(
                sent: sent,
                code: code,
                sweepAccount: clearedIdentity,
                clearedAccount: clearedAccount
            )
            return (true, didRequeue || didRebuild, didRebuild)
        }
        guard applied else { return .done }
        recompute(persist: rebuilt)
        return shouldContinue ? .continueLoop : .done
    }

    private func handleKnownPersonBatch(
        sent: InFlightBatch,
        error: SessionRequestError
    ) -> SendOutcome {
        let (applied, shouldContinue, rebuilt): (Bool, Bool, Bool) = lock.withLock {
            guard isCurrentLocked(sent) else {
                return (false, false, false)
            }
            let clearedAccount = account
            markKnownPersonUnavailableLocked(error)
            let (didRequeue, didRebuild) = settleAccountUnavailableLocked(
                sent: sent,
                code: "known-person-not-available",
                sweepAccount: true,
                clearedAccount: clearedAccount
            )
            return (true, didRequeue || didRebuild, didRebuild)
        }
        guard applied else { return .done }
        recompute(persist: rebuilt)
        return shouldContinue ? .continueLoop : .done
    }

    private func settleAccountUnavailableLocked(
        sent: InFlightBatch,
        code: String,
        sweepAccount: Bool,
        clearedAccount: String?
    ) -> (didRequeue: Bool, didRebuild: Bool) {
        let batchKeys = Set(sent.batch.map(\.command.idempotencyKey))
        var requeueKeys = Set<String>()
        var rejectKeys: [String] = []
        var restrictiveKnownPerson: [QueuedAct] = []
        var extraBodies: [String?] = []

        for act in sent.batch {
            let key = act.command.idempotencyKey
            if act.command.scope == .device && sent.identity != nil {
                requeueKeys.insert(key)
            } else {
                rejectKeys.append(key)
                alone.remove(key)
                if act.command.scope == .knownPerson && act.isRestrictive {
                    restrictiveKnownPerson.append(act)
                }
            }
        }
        if sweepAccount {
            for act in outbox.all() {
                let key = act.command.idempotencyKey
                guard !batchKeys.contains(key),
                      act.isOpen,
                      act.command.scope == .knownPerson,
                      act.account == clearedAccount,
                      belongsLocked(act)
                else { continue }
                rejectKeys.append(key)
                alone.remove(key)
                extraBodies.append(act.envelopeHash)
                if act.isRestrictive {
                    restrictiveKnownPerson.append(act)
                }
            }
        }

        let restrictiveBodies = captureBodiesLocked(restrictiveKnownPerson)
        let didRebuild = !restrictiveKnownPerson.isEmpty && !disposed
        var rebuiltActs: [QueuedAct] = []
        if didRebuild {
            let revisions = confirmedRevisionsLocked()
            for act in restrictiveKnownPerson {
                let rebuilt = buildRebuiltRestrictiveActLocked(
                    act,
                    revisions: revisions,
                    freshSubject: false,
                    scope: .device
                )
                if let hash = rebuilt.envelopeHash, let body = restrictiveBodies[hash] ?? bodyOfLocked(hash) {
                    bodies[hash] = body
                    persistBodiesLocked([hash])
                }
                rebuiltActs.append(rebuilt)
            }
        }

        let rejectKeySet = Set(rejectKeys)
        outbox.mutate { doc, unsaved in
            for i in doc.acts.indices {
                let key = doc.acts[i].command.idempotencyKey
                if requeueKeys.contains(key), doc.acts[i].status.canMove(to: .queued) {
                    doc.acts[i].status = .queued
                } else if rejectKeySet.contains(key), doc.acts[i].status.canMove(to: .rejected) {
                    doc.acts[i].status = .rejected
                    doc.acts[i].code = code
                }
            }
            for i in unsaved.indices {
                let key = unsaved[i].command.idempotencyKey
                if requeueKeys.contains(key), unsaved[i].status.canMove(to: .queued) {
                    unsaved[i].status = .queued
                } else if rejectKeySet.contains(key), unsaved[i].status.canMove(to: .rejected) {
                    unsaved[i].status = .rejected
                    unsaved[i].code = code
                }
            }
            for rebuilt in rebuiltActs {
                let stream = SessionOutbox.streamKey(subjectId: rebuilt.subjectId, property: rebuilt.property)
                var ledger = doc.streams[stream] ?? OutboxStreamLedger()
                var numbered = rebuilt
                numbered.seq = ledger.next
                ledger.next += 1
                doc.streams[stream] = ledger
                doc.acts.append(numbered)
            }
        }

        for key in rejectKeys {
            diagnostic("act-rejected", "\(code): \(key)")
        }
        let didRequeue = !requeueKeys.isEmpty
        if !didRequeue {
            releaseBodiesLocked(sent.batch.map(\.envelopeHash))
        }
        if !extraBodies.isEmpty {
            releaseBodiesLocked(extraBodies)
        }
        return (didRequeue, didRebuild)
    }

    private func captureBodiesLocked(_ acts: [QueuedAct]) -> [String: Policy.Envelope] {
        var captured: [String: Policy.Envelope] = [:]
        for act in acts {
            if let hash = act.envelopeHash, captured[hash] == nil, let body = bodyOfLocked(hash) {
                captured[hash] = body
            }
        }
        return captured
    }

    private func buildRebuiltRestrictiveActLocked(
        _ act: QueuedAct,
        revisions: Policy.Scoped<String>,
        freshSubject: Bool,
        scope overrideScope: Policy.Scope? = nil
    ) -> QueuedAct {
        let backendFree = options.transport == nil || options.dryRun
        let scope = overrideScope ?? act.command.scope
        let actor: Policy.ActorInfo
        if scope == .device && act.command.actor.authorization?.kind == .account {
            actor = Policy.ActorInfo(
                type: act.command.actor.type,
                preparedBy: act.command.actor.preparedBy,
                confirmedBy: act.command.actor.confirmedBy,
                authorization: nil
            )
        } else {
            actor = act.command.actor
        }
        let requestId = options.uuid()
        let idempotencyKey = options.uuid()
        let expectedRevision = freshSubject ? SessionWire.rootRevision : (server?.revision ?? SessionWire.rootRevision)
        let observed = Policy.Observed(revisions: revisions, pending: [])
        var command = act.command
        // Rebuilt at another scope, the act carries that scope's held records, not the ones it
        // was built with: a known-person TCF record must not land on the device.
        if scope != act.command.scope, command.adapters != nil {
            let held = heldAdapterRecordsLocked(scope: scope, kinds: Self.narrowableAdapterKinds)
            command.adapters = held.isEmpty ? nil : held
        }
        command.scope = scope
        command.actor = actor
        command.requestId = requestId
        command.idempotencyKey = idempotencyKey
        command.expectedRevision = expectedRevision

        let digestValue = (try? Policy.digest(type: "command", value: command)) ?? "command:error"
        return QueuedAct(
            command: command,
            digest: digestValue,
            observed: observed,
            shown: act.shown,
            observedSignals: act.observedSignals,
            envelopeHash: act.envelopeHash,
            noticeId: act.noticeId,
            localOnly: backendFree ? true : nil,
            subjectId: subjectId,
            property: options.property,
            account: account,
            clearGen: clearGen,
            createdAt: clock.nowMs(),
            attempts: 0,
            nextAt: 0,
            status: .queued,
            experiment: act.experiment
        )
    }

    private func rebuildRestrictiveActs(
        _ acts: [QueuedAct],
        freshSubject: Bool,
        scope overrideScope: Policy.Scope? = nil,
        bodies capturedBodies: [String: Policy.Envelope] = [:]
    ) {
        lock.withLock {
            rebuildRestrictiveActsLocked(
                acts,
                freshSubject: freshSubject,
                scope: overrideScope,
                bodies: capturedBodies
            )
        }
        recompute()
    }

    private func rebuildRestrictiveActsLocked(
        _ acts: [QueuedAct],
        freshSubject: Bool,
        scope overrideScope: Policy.Scope? = nil,
        bodies capturedBodies: [String: Policy.Envelope] = [:]
    ) {
        guard !acts.isEmpty else { return }
        let revisions = freshSubject
            ? Policy.Scoped(device: SessionWire.rootRevision, knownPerson: SessionWire.rootRevision)
            : confirmedRevisionsLocked()
        for act in acts {
            let rebuilt = buildRebuiltRestrictiveActLocked(
                act,
                revisions: revisions,
                freshSubject: freshSubject,
                scope: overrideScope
            )
            let body = rebuilt.envelopeHash.flatMap { capturedBodies[$0] ?? bodyOfLocked($0) }
            if let hash = rebuilt.envelopeHash, let body {
                bodies[hash] = body
            }
            outbox.append(rebuilt) { [self] in
                if let hash = rebuilt.envelopeHash, let body {
                    bodies[hash] = body
                }
                persistBodiesLocked([rebuilt.envelopeHash])
            }
        }
    }

    private func rejectWholeWithoutSplitLocked(sent: InFlightBatch, code: String) {
        for act in sent.batch {
            let key = act.command.idempotencyKey
            rejectActLocked(act, code: code)
            alone.remove(key)
        }
        releaseBodiesLocked(sent.batch.map(\.envelopeHash))
    }

    private func rejectBatchLocked(sent: InFlightBatch, error: SessionRequestError) {
        let code = error.reason ?? error.code ?? "http_\(error.status)"
        diagnostic("batch-rejected", "\(code): \(error.status)")
        let body = sent.bodyHash.flatMap { bodyOfLocked($0) }
        let oversized = error.reason == "envelope-body-too-large"
            || (body != nil && SessionOutbox.jsonBytes(body!) > SessionWire.envelopeBodyMaxBytes)
        for act in sent.batch {
            let key = act.command.idempotencyKey
            if sent.batch.count == 1 || (oversized && act.envelopeHash == sent.bodyHash) {
                rejectActLocked(act, code: code)
                alone.remove(key)
                continue
            }
            if !oversized {
                alone.insert(key)
            }
            outbox.move(key, to: .queued)
        }
        releaseBodiesLocked(sent.batch.map(\.envelopeHash))
    }

    /// Sends again once the soonest act this session sends falls due off its
    /// backoff (`retryLater` in session.ts arms the same timer). Armed when a
    /// send pass ends, so a failed send, a replay that found the act still
    /// waiting (foreground, a network gained) and a relaunch all leave one
    /// behind. One timer at a time; a dispose stops it. Caller holds `lock`.
    func armRetryLocked() {
        guard options.autoFlush, options.transport != nil, !options.dryRun, !disposed else { return }
        let now = clock.nowMs()
        let at = outbox.all()
            .filter { $0.status == .queued && $0.nextAt > now && belongsLocked($0) }
            .map(\.nextAt)
            .min()
        guard let at else { return }
        if let armed = retryTimer, armed.at <= at, armed.at > now { return }
        retryTimer?.cancel()
        let cancel = options.scheduler.schedule(after: at - now) { [weak self] in
            guard let self else { return }
            self.lock.withLock {
                guard self.retryTimer?.at == at else { return }
                self.retryTimer = nil
                guard !self.disposed else { return }
                self.retryFlushTask = Task { [weak self] in await self?.flush() }
            }
        }
        retryTimer = (at, cancel)
    }

    func cancelRetryLocked() {
        retryTimer?.cancel()
        retryTimer = nil
    }

    private func retryLaterLocked(batch: [QueuedAct], error: Error) {
        diagnostic("send-failed", String(describing: error))
        let now = clock.nowMs()
        for act in batch {
            let attempts = act.attempts + 1
            if !act.isRestrictive && now - act.createdAt > SessionOutbox.expandingRetryWindowMs {
                outbox.move(act.command.idempotencyKey, to: .undelivered) { item in
                    item.attempts = attempts
                }
                releaseBodiesLocked([act.envelopeHash])
                continue
            }
            let nextAt = now + SessionOutbox.backoffMs(attempts: attempts)
            outbox.move(act.command.idempotencyKey, to: .queued) { item in
                item.attempts = attempts
                item.nextAt = nextAt
            }
        }
    }
}
