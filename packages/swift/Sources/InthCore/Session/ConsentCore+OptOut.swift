import Foundation

// MARK: - Opt-out types (web's `@inth/sdk-schema` and `libs/opt-out-state.model.ts`)

/// A refused right in canonical order. Web's `OptOutRight`.
public enum OptOutRight: String, Sendable, Codable, CaseIterable {
    case sale
    case share
    case targetedAds = "targeted_ads"
}

/// How an opt-out was recorded. Web's `OptOutMethod`.
public enum OptOutMethod: String, Sendable, Codable, CaseIterable {
    case button
    case gpc
    case api
    case propagated
}

/// Who holds an opt-out: this device, the person's account, or both. Web's `OptOutHolder`.
public enum OptOutHolder: String, Sendable, Codable, CaseIterable {
    case device
    case person
    case both
}

/// A held opt-out. Web's `OptOutRecord`.
public struct OptOutRecord: Sendable, Codable, Equatable {
    /// Refused rights. Empty on a record made on this device, as on the web, until
    /// a backend answer names them.
    public let rights: [OptOutRight]
    public let method: OptOutMethod
    /// Epoch milliseconds when the opt-out was recorded.
    public let recordedAt: Int64
    public let heldBy: OptOutHolder

    public init(rights: [OptOutRight], method: OptOutMethod, recordedAt: Int64, heldBy: OptOutHolder) {
        self.rights = rights
        self.method = method
        self.recordedAt = recordedAt
        self.heldBy = heldBy
    }
}

/// How an honored opt-out was recorded or is enforced. Web's `OptOutVia`.
public enum OptOutVia: String, Sendable, Codable, CaseIterable {
    case signal
    case request
}

/// Why this device cannot lift the opt-out right now. Web's `OptOutLock`.
public enum OptOutLock: String, Sendable, Codable, CaseIterable {
    case gpcActive = "gpc-active"
    case heldByAccount = "held-by-account"
}

/// Whether a held opt-out covers this device only or the person's account too.
/// Web's `OptOutReceiptScope`, whose `browser` means this device in an app.
public enum OptOutReceiptScope: String, Sendable, Codable, CaseIterable {
    case browser
    case account
}

/// How a held opt-out reached this device. Web's `OptOutReceiptSource`.
public enum OptOutReceiptSource: String, Sendable, Codable, CaseIterable {
    /// The person asked on this device.
    case click
    /// A privacy signal holds it and no right was pressed.
    case gpc
    /// The person's account holds it.
    case account
    /// An API call recorded it.
    case api
}

/// What an opt-out surface and its receipt show. Web's `OptOutState`, as the
/// policies session derives it (`resolveSessionOptOut`).
public struct ResolvedOptOutState: Sendable, Equatable {
    /// The policy offers at least one opt-out right.
    public let available: Bool
    /// A right is exercised or a privacy signal holds one.
    public let honored: Bool
    /// `.signal` when a privacy signal holds it, `.request` when the person asked. `nil` when not honored.
    public let via: OptOutVia?
    /// Why this device cannot lift it, or `nil`.
    public let lock: OptOutLock?
    /// Optional categories the opt-out switches off, the deciding one first.
    public let categories: [OptionalConsentCategory]
    /// The category that decides an opt-out under this policy, or `nil`.
    public let decidingCategory: OptionalConsentCategory?
    /// Earliest time an opt-in prompt is allowed: 366 days after the opt-out. `nil` when not honored.
    public let optInPromptAllowedAt: Int64?
    /// A right is exercised or a signal holds one. Same as ``honored`` on the policies session.
    public let optedOut: Bool
    /// Who holds it: `.account` when the person's scope does. `nil` when not opted out.
    public let scope: OptOutReceiptScope?
    /// How it reached this device. `nil` when not opted out.
    public let source: OptOutReceiptSource?
    /// Epoch milliseconds of the latest exercise or signal, or `nil`.
    public let at: Int64?
    /// The request id of the latest opt-out this device sent, else of the latest one held, or `nil`.
    public let reference: String?
    /// Refused rights in canonical order, read from the exercised rights' activities.
    public let rights: [OptOutRight]

    init(
        available: Bool, honored: Bool, via: OptOutVia?, lock: OptOutLock?,
        categories: [OptionalConsentCategory], decidingCategory: OptionalConsentCategory?,
        optInPromptAllowedAt: Int64?, scope: OptOutReceiptScope? = nil, source: OptOutReceiptSource? = nil,
        at: Int64? = nil, reference: String? = nil, rights: [OptOutRight] = []
    ) {
        self.available = available
        self.honored = honored
        self.via = via
        self.lock = lock
        self.categories = categories
        self.decidingCategory = decidingCategory
        self.optInPromptAllowedAt = optInPromptAllowedAt
        optedOut = honored
        self.scope = scope
        self.source = source
        self.at = at
        self.reference = reference
        self.rights = rights
    }

    /// No policy, so nothing to offer or hold.
    public static let unavailable = ResolvedOptOutState(
        available: false, honored: false, via: nil, lock: nil,
        categories: [], decidingCategory: nil, optInPromptAllowedAt: nil
    )
}

/// Outcome of ``ConsentCore/optOut(uiSource:actionAtMs:)``. Web's `OptOutResult`.
public struct OptOutResult: Sendable, Equatable {
    public enum Reason: String, Sendable, Equatable {
        /// No policy is ready, or it offers no right link.
        case notAvailable = "not-available"
        /// The device could not store the opt-out, so it was not recorded.
        case queueWriteFailed = "queue-write-failed"
    }

    public let ok: Bool
    /// The opt-out now held, when `ok`.
    public let optOut: OptOutRecord?
    /// Whether this call exercised a right that was not exercised before.
    public let changed: Bool
    /// Why nothing was recorded, when not `ok`.
    public let reason: Reason?
}

/// Outcome of ``ConsentCore/optIn(uiSource:actionAtMs:)``. Web's `OptInResult`.
public struct OptInResult: Sendable, Equatable {
    public enum Reason: String, Sendable, Equatable {
        /// No right is exercised.
        case notOptedOut = "not-opted-out"
        /// A live GPC signal holds an exercised right.
        case gpcActive = "gpc-active"
        /// A right is still exercised after the lifts, such as one the person's account holds.
        case heldByAccount = "held-by-account"
    }

    public let ok: Bool
    /// Why the opt-out stays, when not `ok`.
    public let reason: Reason?
}

/// Minimum wait before asking a person who opted out to opt back in: 366 days,
/// so a leap year still gives the 12 months California requires. Web's `OPT_OUT_REPROMPT_WAIT_MS`.
let optOutRepromptWaitMs: Int64 = 366 * 86_400_000

extension ConsentCore {
    /// The opt-out state an opt-out link or a preferences screen shows. Synchronous.
    ///
    /// Answers ``ResolvedOptOutState/unavailable`` until the policies session has started.
    public func optOutState() -> ResolvedOptOutState {
        lock.withLock {
            guard let session = activeSession else { return .unavailable }
            return Self.resolveOptOutState(
                policy: session.currentView?.policy,
                state: session.currentState,
                // The session's own reading, live: on `init(session:)` it is the only source.
                gpcActive: session.options.readGpc()
            )
        }
    }

    /// Exercises every opt-out right the envelope's right links offer and the person
    /// has not exercised yet, as web's `optOut()` does on the policies session.
    ///
    /// - Parameters:
    ///   - uiSource: The surface the request came from. Default: the snapshot's `activeUI`.
    ///   - actionAtMs: Epoch milliseconds of the request. Default: now.
    /// - Returns: `ok` with the held record, `not-available` when no policy is
    ///   ready or it offers no right link, or `queue-write-failed` when the device
    ///   could not store it.
    @discardableResult
    public func optOut(uiSource: SaveUISource? = nil, actionAtMs: Int64? = nil) async -> OptOutResult {
        let notAvailable = OptOutResult(ok: false, optOut: nil, changed: false, reason: .notAvailable)
        guard let (session, source) = optOutContext(uiSource) else { return notAvailable }
        let links = Self.rightLinks(session.currentEnvelope)
        if links.isEmpty { return notAvailable }
        let options = SessionPressOptions(source: source, actionAtMs: actionAtMs)
        var changed = false
        for link in links {
            guard case let .rightLink(rights, exercised, _, _, _) = link.payload,
                  !SessionCommands.isDisabled(link)
            else { continue }
            for right in rights where !exercised.contains(right) {
                var press = options
                press.right = right
                let result = await session.press(link.id, options: press)
                if case let .ok(acts, _) = result, !acts.isEmpty { changed = true }
                // Nothing was recorded for this right: the call does not report an opt-out held.
                if case .failed(.queueWriteFailed) = result {
                    return OptOutResult(ok: false, optOut: nil, changed: changed, reason: .queueWriteFailed)
                }
            }
        }
        let rights = session.currentState.rights
        let hasPerson = rights.contains { $0.scope == .knownPerson }
        let hasDevice = rights.contains { $0.scope == .device }
        let heldBy: OptOutHolder = hasPerson && hasDevice ? .both : hasPerson ? .person : .device
        let record = OptOutRecord(
            rights: [],
            method: .button,
            recordedAt: actionAtMs ?? session.clock.wallMs(),
            heldBy: heldBy
        )
        return OptOutResult(ok: true, optOut: record, changed: changed, reason: nil)
    }

    /// Lifts every exercised opt-out right, confirming a two-step lift, as web's
    /// `optIn()` does on the policies session. Show your opt-in confirmation first:
    /// this call is its second step. It lifts all or none: a right a live GPC
    /// signal holds refuses the whole call with `gpc-active`.
    @discardableResult
    public func optIn(uiSource: SaveUISource? = nil, actionAtMs: Int64? = nil) async -> OptInResult {
        let notOptedOut = OptInResult(ok: false, reason: .notOptedOut)
        guard let (session, source) = optOutContext(uiSource) else { return notOptedOut }
        let held = Self.rightLinks(session.currentEnvelope).filter { !Self.exercised($0).isEmpty }
        if held.isEmpty { return notOptedOut }
        let (gpcActive, signals) = lock.withLock {
            (session.options.readGpc(), session.currentView?.policy.signals ?? [])
        }
        let signalHeld = held.contains { link in
            Self.exercised(link).contains { right in
                gpcActive && signals.contains { $0.signal == .gpc && $0.right == right }
            }
        }
        if signalHeld { return OptInResult(ok: false, reason: .gpcActive) }
        let options = SessionPressOptions(source: source, actionAtMs: actionAtMs, lift: true)
        for link in held {
            for right in Self.exercised(link) {
                // Two tries: a lift that moved the view once is pressed again on the new one.
                for _ in 0 ..< 2 {
                    let current = Self.rightLinks(session.currentEnvelope).first { $0.id == link.id }
                    guard let current, Self.exercised(current).contains(right) else { break }
                    var press = options
                    press.right = right
                    let result = await session.press(link.id, options: press)
                    guard case let .ok(_, confirmation) = result else { break }
                    if let confirmation {
                        let confirmed = await session.confirm(
                            confirmation.requestId,
                            source: source,
                            actionAtMs: actionAtMs
                        )
                        if !confirmed.isOK { break }
                    }
                }
            }
        }
        let stillHeld = Self.rightLinks(session.currentEnvelope).contains { !Self.exercised($0).isEmpty }
        return stillHeld ? OptInResult(ok: false, reason: .heldByAccount) : OptInResult(ok: true, reason: nil)
    }

    /// The session and act source for an opt-out command, or `nil` when the core has no session.
    private func optOutContext(_ uiSource: SaveUISource?) -> (ConsentSession, Policy.ActSource)? {
        lock.withLock {
            guard !isDisposedLocked, let session = activeSession else { return nil }
            let ui = uiSource ?? SaveUISource(rawValue: currentSnapshot.activeUI.rawValue) ?? .none
            let source: Policy.ActSource
            switch ui {
            case .banner: source = .banner
            case .dialog: source = .dialog
            case .widget: source = .widget
            case .none: source = .customUI
            }
            return (session, source)
        }
    }

    private static func rightLinks(_ envelope: Policy.Envelope?) -> [Policy.Control] {
        envelope?.controls.filter { $0.kind == .rightLink } ?? []
    }

    private static func exercised(_ link: Policy.Control) -> [String] {
        if case let .rightLink(_, exercised, _, _, _) = link.payload { return exercised }
        return []
    }

    /// Web's `resolveSessionOptOut`, display fields only.
    static func resolveOptOutState(
        policy: Policy.ResolvedPolicy?,
        state: Policy.SessionState,
        gpcActive: Bool
    ) -> ResolvedOptOutState {
        guard let policy else { return .unavailable }
        let available = !policy.rights.isEmpty
        var targeted = Set<Policy.Purpose>()
        for right in policy.rights {
            for target in right.targets { targeted.insert(target.purpose) }
        }
        for constraint in policy.constraints where constraint.requirement == .optOut {
            targeted.insert(constraint.purpose)
        }
        let categories = Array(OptionalConsentCategory.ordered.filter { targeted.contains($0.policyPurpose) }.reversed())
        let deciding = categories.first

        let rights = state.rights
        let signals = state.signals.filter { signal in
            signal.optedBackInAt == nil
                && policy.signals.contains { $0.activity == signal.activity && $0.right == signal.right }
        }
        guard !rights.isEmpty || !signals.isEmpty else {
            return ResolvedOptOutState(
                available: available, honored: false, via: nil, lock: nil,
                categories: categories, decidingCategory: deciding, optInPromptAllowedAt: nil
            )
        }
        let gpcLive = gpcActive && !policy.signals.isEmpty
        let accountHeld = rights.contains { $0.scope == .knownPerson } || signals.contains { $0.scope == .knownPerson }
        let lock: OptOutLock? = gpcLive ? .gpcActive : accountHeld ? .heldByAccount : nil
        let via: OptOutVia = !signals.isEmpty || lock == .gpcActive ? .signal : .request
        let scope: OptOutReceiptScope = accountHeld ? .account : .browser

        let localRequestIds = Set(state.log.filter(\.effective).map(\.requestId))
        let source: OptOutReceiptSource
        if rights.isEmpty {
            source = .gpc
        } else if rights.contains(where: { $0.scope == .device || localRequestIds.contains($0.requestId) }) {
            source = .click
        } else {
            source = accountHeld ? .account : .click
        }

        // The latest time held, and the reference: this device's latest request, else the latest one.
        var latestAt: Int64?
        var latestRef: String?
        var latestLocalAt: Int64?
        var latestLocalRef: String?
        func record(_ iso: String, _ requestId: String) {
            let ms = SessionClock.parseISO(iso)
            if let ms, latestAt.map({ ms >= $0 }) ?? true {
                latestAt = ms
                latestRef = requestId.isEmpty ? nil : requestId
            } else if latestRef == nil, !requestId.isEmpty {
                latestRef = requestId
            }
            let newer = ms.map { ms in latestLocalAt.map { ms >= $0 } ?? true } ?? false
            if localRequestIds.contains(requestId), !requestId.isEmpty, latestLocalRef == nil || newer {
                latestLocalAt = ms
                latestLocalRef = requestId
            }
        }
        for entry in rights { record(entry.at, entry.requestId) }
        for entry in signals { record(entry.firstSeenAt, entry.requestId) }

        var activities = Set<Policy.Activity>()
        let rightById = Dictionary(policy.rights.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
        for entry in rights { activities.formUnion(rightById[entry.right]?.activities ?? []) }
        for entry in signals {
            activities.insert(entry.activity)
            activities.formUnion(rightById[entry.right]?.activities ?? [])
        }
        let named = OptOutRight.allCases.filter { right in
            switch right {
            case .sale: activities.contains(.sale)
            case .share: activities.contains(.share)
            case .targetedAds: activities.contains(.targetedAds)
            }
        }

        return ResolvedOptOutState(
            available: available,
            honored: true,
            via: via,
            lock: lock,
            categories: categories,
            decidingCategory: deciding,
            optInPromptAllowedAt: latestAt.map { $0 + optOutRepromptWaitMs },
            scope: scope,
            source: source,
            at: latestAt,
            reference: latestLocalRef ?? latestRef,
            rights: named
        )
    }
}
