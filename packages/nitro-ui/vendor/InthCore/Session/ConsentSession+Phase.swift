import Foundation

// MARK: - Lifecycle Phase (`SessionPhase`) and the Work Each Phase Owns

extension ConsentSession {
    /// Tries of a first `/state` read that failed, each after the outbox's
    /// backoff (1 s doubling), before the device's own acts count without it
    /// (`FIRST_STATE_RETRIES` in session.ts).
    static let firstStateRetries = 5

    var phase: SessionPhase { phaseMachine.state }

    /// The backend answered 404 on `/init`, `/state` or `/commands`.
    var policiesUnconfigured: Bool { phase.unconfigured }

    /// `dispose()` ran: nothing new is applied, stored or published.
    var disposed: Bool { phase.state == .disposed }

    /// The status the session reports. Caller holds `lock`.
    ///
    /// It is the TypeScript `STATUS_OF`, with one native difference: a
    /// start-up that failed without a 404 over a cached `/init` view (an
    /// offline relaunch with `hydrateCachedInit`) reports `ready`, so the
    /// cached policy keeps answering. TypeScript has no cached view. The phase
    /// is still `startFailed`, so the next refresh runs start-up again.
    var status: SessionStatus {
        let current = phase
        if current.state == .startFailed, !current.unconfigured, view != nil {
            return .ready
        }
        return current.tableStatus
    }

    /// `/init` failed, or the project has no policies: gates that are not
    /// exempt stay closed, and no first layer shows (`failedHold`). A refresh
    /// of a failed session keeps the hold until `/init` answers.
    func failedHoldLocked() -> Bool {
        let current = phase
        return status == .failed || (current.state == .refreshing && current.held)
    }

    /// Runs on every phase change, under `lock` (the machine's handlers must
    /// not take it). Starts the work the new phase owns.
    func enterPhaseLocked(_ phase: SessionPhase, scope: StateScope) {
        phaseScope = scope
        if phase.state == .ready {
            scheduleFirstStateRetryLocked(scope: scope, attempt: 1)
        }
    }

    /// Records a 404: the project has no Inth policies enabled. After
    /// start-up the session fails and its gates close; during start-up,
    /// start-up ends. Returns whether this is the first 404.
    @discardableResult
    func markPoliciesUnconfiguredLocked() -> Bool {
        let first = !phase.unconfigured
        phaseMachine.send(.unconfigured)
        return first
    }

    /// `markPoliciesUnconfiguredLocked()` and its diagnostic, which is
    /// reported outside `lock`.
    func markPoliciesUnconfigured(_ detail: String) {
        lock.withLock { markPoliciesUnconfiguredLocked() }
        diagnostic("policies-unconfigured", detail)
    }

    // MARK: - First `/state` Read Retry (owned by `ready`)

    /// While the first `/state` read failed (`device` still awaited), reads it
    /// again on a timer of the `ready` phase. Grants stay hidden until it
    /// answers. Once every try failed, the device's own acts count without it
    /// (`state-unconfirmed`). Caller holds `lock`.
    ///
    /// Returns true when the tries are used up and the caller must report
    /// that (outside `lock`).
    @discardableResult
    func scheduleFirstStateRetryLocked(scope: StateScope, attempt: Int) -> Bool {
        guard scope.isActive,
              awaiting.contains(.device),
              options.transport != nil,
              statePending == 0
        else { return false }
        if attempt > Self.firstStateRetries {
            awaiting.remove(.device)
            return true
        }
        scope.schedule(after: SessionOutbox.backoffMs(attempts: attempt)) { [weak self] in
            guard let self else { return }
            self.lock.withLock {
                self.firstStateRetryTask = Task { [weak self] in
                    await self?.retryFirstState(scope: scope, attempt: attempt)
                }
            }
        }
        return false
    }

    private func retryFirstState(scope: StateScope, attempt: Int) async {
        let readScope: Policy.Scope? = lock.withLock {
            guard scope.isActive, awaiting.contains(.device) else { return nil }
            return identityToken == nil ? .device : .knownPerson
        }
        guard let readScope else { return }
        await fetchState(scope: readScope)
        let (active, stillAwaiting, gaveUp): (Bool, Bool, Bool) = lock.withLock {
            guard scope.isActive else { return (false, false, false) }
            guard awaiting.contains(.device) else { return (true, false, false) }
            return (true, true, scheduleFirstStateRetryLocked(scope: scope, attempt: attempt + 1))
        }
        guard active else { return }
        if gaveUp {
            diagnostic("state-unconfirmed", nil)
            // The device's own acts now count without `/state`, so a deferred signal is queued.
            lock.withLock {
                if scope.isActive, awaiting.isEmpty { queueSignalsLocked() }
            }
            recompute()
            return
        }
        if stillAwaiting { return }
        lock.withLock {
            if scope.isActive { queueSignalsLocked() }
        }
        recompute()
        if options.autoFlush, !openActsForOwnStream().isEmpty {
            await flush()
        }
    }
}
