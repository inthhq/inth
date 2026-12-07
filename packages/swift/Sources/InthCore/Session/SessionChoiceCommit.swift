import Foundation

// MARK: - Committed Choices (web's `CommittedChoiceActs` and `onChoiceStart`)

/// Optional categories one press, save or dismiss recorded. Web's `CommittedChoiceActs`.
struct SessionCommittedChoice: Sendable {
    /// The locally effective commands the action queued.
    let acts: [SessionWireCommand]
    /// The pressed control's kind (`accept-all`, `reject-all`, …), `save`, or the
    /// dismissal (`close`, `continue`).
    let controlKind: String
    /// Optional categories the action decided, sorted by name.
    let confirmed: [OptionalConsentCategory]
    /// The surface the action came from. A signal reads as `custom-ui`, as on the web.
    let source: Policy.ActSource
    /// Epoch milliseconds of the action, on the device's wall clock.
    let actionAt: Int64
    /// The session's commit count once this choice's last act was queued
    /// (``ConsentSession/currentCommitSeq``), so a listener can find the state it produced.
    let commitSeq: Int
}

/// What a choice is, captured when it starts. Web's `ChoiceCommitMeta`.
struct ChoiceCommitMeta: Sendable {
    let actionAt: Int64
    let controlKind: String
    /// A save's vendor switches the person set themselves: their decisions do not
    /// count as a category decision.
    var explicitVendors: ExplicitVendorDecisions? = nil
}

/// Operation and separate switches a save submitted. Web's `ExplicitVendorDecisions`.
struct ExplicitVendorDecisions: Sendable {
    var operations: Set<String> = []
    /// `operation|activity` keys.
    var separate: Set<String> = []

    func excludes(_ decision: SessionDecision) -> Bool {
        operations.contains(decision.operation)
            || separate.contains("\(decision.operation)|\(decision.activity?.rawValue ?? "")")
    }
}

/// The commands one submission queued, with whether each was locally effective.
final class CommittedActCollector: @unchecked Sendable {
    private let lock = Lock()
    private var entries: [(command: SessionWireCommand, locallyEffective: Bool)] = []
    private var lastCommitSeq = 0

    func append(_ command: SessionWireCommand, locallyEffective: Bool) {
        lock.withLock { entries.append((command, locallyEffective)) }
    }

    /// The submission queued acts as the session's commit `seq`.
    func noteCommit(_ seq: Int) {
        lock.withLock { lastCommitSeq = max(lastCommitSeq, seq) }
    }

    var commitSeq: Int { lock.withLock { lastCommitSeq } }

    var all: [(command: SessionWireCommand, locallyEffective: Bool)] {
        lock.withLock { entries }
    }
}

extension ConsentSession {
    /// Calls `listener` after each press, save or dismiss that recorded a decision
    /// for an optional category, once the snapshot is published. Returns the
    /// function that stops it.
    @discardableResult
    func observeChoices(_ listener: @escaping @Sendable (SessionCommittedChoice) -> Void) -> @Sendable () -> Void {
        let token = UUID()
        lock.withLock { choiceListeners[token] = listener }
        return { [weak self] in
            self?.lock.withLock { _ = self?.choiceListeners.removeValue(forKey: token) }
        }
    }

    /// The meta for a press of `control`.
    func pressChoiceMeta(_ control: Policy.Control, actionAtMs: Int64?) -> ChoiceCommitMeta {
        ChoiceCommitMeta(actionAt: actionAtMs ?? clock.wallMs(), controlKind: control.kind.rawValue)
    }

    /// The meta for a save of `submitted`, as seen in `current`. Caller holds `lock`.
    func saveChoiceMetaLocked(
        submitted: [(id: String, value: Bool)],
        current: Policy.Envelope,
        options: SessionSaveOptions
    ) -> ChoiceCommitMeta {
        var vendors = ExplicitVendorDecisions()
        for (id, _) in submitted {
            let seen = (options.views?[id] ?? options.view)?.envelope ?? current
            guard let control = seen.controls.first(where: { $0.id == id }),
                  !SessionCommands.isDisabled(control)
            else { continue }
            switch control.payload {
            case let .operationSwitch(_, operation, _, _, _, value, _, _, _):
                // A save submits every untouched switch too: only an answered one
                // was the person's own decision.
                if value != .unanswered { vendors.operations.insert(operation) }
            case let .separateSwitch(_, operation, _, _, activity, _, value, _, _):
                if value != .unanswered { vendors.separate.insert("\(operation)|\(activity.rawValue)") }
            default:
                continue
            }
        }
        return ChoiceCommitMeta(actionAt: options.actionAtMs ?? clock.wallMs(), controlKind: options.controlKind ?? "save", explicitVendors: vendors)
    }

    /// The meta for a dismissal.
    func dismissChoiceMeta(_ how: SessionDismissal.How, actionAtMs: Int64?) -> ChoiceCommitMeta {
        ChoiceCommitMeta(actionAt: actionAtMs ?? clock.wallMs(), controlKind: how.rawValue)
    }

    /// Runs `submission` with a collector when `ctx` carries a choice, and reports
    /// the choice when it succeeded with only locally effective acts.
    func reportingChoice(
        _ ctx: BuildContext,
        _ submission: (BuildContext) async -> SessionPressResult
    ) async -> SessionPressResult {
        guard let meta = ctx.choiceMeta, ctx.committed == nil else { return await submission(ctx) }
        var tracked = ctx
        let collector = CommittedActCollector()
        tracked.committed = collector
        let result = await submission(tracked)
        if result.isOK { notifyChoiceCommitted(collector, source: ctx.source, meta: meta) }
        return result
    }

    /// ``reportingChoice(_:_:)`` for the synchronous bridge.
    func reportingChoiceSync(
        _ ctx: BuildContext,
        _ submission: (BuildContext) -> SessionPressResult
    ) -> SessionPressResult {
        guard let meta = ctx.choiceMeta, ctx.committed == nil else { return submission(ctx) }
        var tracked = ctx
        let collector = CommittedActCollector()
        tracked.committed = collector
        let result = submission(tracked)
        if result.isOK { notifyChoiceCommitted(collector, source: ctx.source, meta: meta) }
        return result
    }

    private func notifyChoiceCommitted(
        _ collector: CommittedActCollector,
        source: Policy.ActSource,
        meta: ChoiceCommitMeta
    ) {
        let committed = collector.all
        guard !committed.isEmpty, committed.allSatisfy(\.locallyEffective) else { return }
        let commands = committed.map(\.command)
        let confirmed = Self.confirmedCategories(commands, controlKind: meta.controlKind, explicitVendors: meta.explicitVendors)
        guard !confirmed.isEmpty else { return }
        let callbacks: [@Sendable (SessionCommittedChoice) -> Void] = lock.withLock {
            disposed ? [] : Array(choiceListeners.values)
        }
        let choice = SessionCommittedChoice(
            acts: commands,
            controlKind: meta.controlKind,
            confirmed: confirmed,
            source: source == .signal ? .customUI : source,
            actionAt: meta.actionAt,
            commitSeq: collector.commitSeq
        )
        for callback in callbacks { callback(choice) }
    }

    /// Optional categories `commands` decided. Web's `confirmedCategoriesFromActs`.
    static func confirmedCategories(
        _ commands: [SessionWireCommand],
        controlKind: String,
        explicitVendors: ExplicitVendorDecisions?
    ) -> [OptionalConsentCategory] {
        let bulk = ["accept-all", "reject-all", "close", "continue"].contains(controlKind)
        var categories = Set<OptionalConsentCategory>()
        for command in commands where [.grant, .refuse, .withdraw].contains(command.action) {
            for decision in command.decisions ?? [] {
                if bulk {
                    if let category = OptionalConsentCategory(rawValue: decision.purpose.rawValue) {
                        categories.insert(category)
                    }
                } else if decision.operation.hasPrefix("purpose:") {
                    if let category = OptionalConsentCategory(rawValue: String(decision.operation.dropFirst("purpose:".count))) {
                        categories.insert(category)
                    }
                } else if controlKind == "save",
                          let category = OptionalConsentCategory(rawValue: decision.purpose.rawValue),
                          explicitVendors?.excludes(decision) != true
                {
                    categories.insert(category)
                }
            }
        }
        return categories.sorted { $0.rawValue < $1.rawValue }
    }
}
