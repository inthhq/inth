#if canImport(InthCore)
@_spi(InthInternal) import InthCore
#endif
import Foundation

// MARK: - Native Policies Session -> ConsentEnvelopeSession Adapter

/// Connects a native ``ConsentSession`` to ``ConsentEnvelopeSession`` so the stock
/// `InthConsentUI` views render directly from the native session's policy envelope,
/// wording slots, rights, and pending lifts using the exact same screens React Native uses.
@MainActor
final class NativeConsentEnvelopeController {
    /// Every named wording slot rendered by the stock envelope views (matching `SURFACE_SLOTS`).
    public static let surfaceSlots: [String] = [
        "firstLayer.title",
        "firstLayer.body",
        "noticeAtCollection.title",
        "settingsLink.label",
        "control.accept-all",
        "control.reject-all",
        "control.settings-link",
        "control.acknowledge",
        "control.close",
        "control.save",
        "control.signal-status",
        "status.exercised",
        "control.opt-back-in",
        "confirm.opt-back-in",
        "confirm.opt-back-in.yes",
        "control.cancel",
        "note.needs-guardian",
        "note.stale-view",
        "note.signal-active",
        "note.right-exercised",
        "note.prohibited",
        "links.label",
        "link.privacy-policy",
        "link.cookie-policy",
        "link.privacy-choices",
        "trigger.label",
        "dialog.title",
        "dialog.intro",
        "dialog.close",
        "dialog.done",
        "dialog.saved-cue",
        "dialog.heading.rights",
        "dialog.heading.choices",
        "announce.saved",
        "announce.rejected",
        "announce.expanded",
        "necessary.title",
        "necessary.description",
        "status.always-on",
    ]

    private let session: ConsentSession
    private let privacyPolicyURL: String?
    private weak var presenter: ConsentPresenter?
    private var unsubscribe: (@Sendable () -> Void)?
    private var envelopeSession: ConsentEnvelopeSession?
    private var staged: [String: Bool] = [:]
    private var stagedViews: [String: SessionCapture] = [:]
    private var keptViews: [String: SessionCapture] = [:]
    private var keptViewOrder: [String] = []
    private var viewCounter = 0
    private var settingsRequested = false
    /// The notice layer on screen, kept once seeing it delivered the notice and the session owes
    /// no first layer any more, until the person acts on it. A notice that vanished as it was
    /// read would leave nothing to acknowledge. It belongs to the policy it came with: a refresh
    /// that brings another policy puts it away.
    private var heldNotice: (envelope: Policy.Envelope, policy: String?)?
    /// The view the stock screens show now, and what it was built from without its id. A rebuild
    /// with the same content keeps the id, so the screen does not change and nothing re-renders.
    private var currentView: (id: String, content: NSDictionary)?
    /// What was reported delivered on ``currentView``, as `surface|control`. A view reports each
    /// element once.
    private var deliveredInView: Set<String> = []
    /// The presenter took ``envelopeSession``, now or once the save it was running settles.
    private var shown = false
    /// The core asks again for an IAB decision the policy session does not owe: one saved under
    /// other publisher restrictions. The first layer shows for it until the person answers or
    /// closes it here, as the web opens its banner once each time it asks again.
    var asksAgain = false {
        didSet {
            guard asksAgain != oldValue else { return }
            askAgainAnswered = false
            sync()
        }
    }
    private var askAgainAnswered = false

    public init(
        session: ConsentSession,
        presenter: ConsentPresenter? = nil,
        privacyPolicyURL: String? = nil
    ) {
        self.session = session
        self.presenter = presenter
        self.privacyPolicyURL = privacyPolicyURL
        let unsub = session.subscribe { [weak self] _ in
            Task { @MainActor [weak self] in
                self?.sync()
            }
        }
        self.unsubscribe = unsub
        sync()
    }

    deinit {
        unsubscribe?()
    }

    /// The live ``ConsentEnvelopeSession`` driven by this controller, once the session has an envelope.
    public var currentEnvelopeSession: ConsentEnvelopeSession? { envelopeSession }

    /// Hand the envelope to `presenter`, now and from here on.
    func attach(_ presenter: ConsentPresenter) {
        self.presenter = presenter
        shown = false
        sync()
    }

    /// Opens settings on the stock envelope views.
    public func openSettings() {
        settingsRequested = true
        if let envelopeSession {
            envelopeSession.openSettings()
        } else {
            sync()
        }
    }

    /// Rebuilds the ``ConsentEnvelopeScreen`` from the native session and pushes it to the presenter.
    public func sync() {
        guard let screen = buildScreen(show: settingsRequested ? .settings : .firstLayer) else {
            return
        }
        if let existing = envelopeSession {
            existing.update(screen)
            // A presenter that could not take it before, takes it now.
            if !shown { shown = presenter?.show(existing) ?? false }
        } else {
            let created = ConsentEnvelopeSession(screen: screen) { [weak self] intentJSON in
                self?.handleIntentJSON(intentJSON)
            }
            self.envelopeSession = created
            shown = presenter?.show(created) ?? false
        }
    }

    /// Builds a ``ConsentEnvelopeScreen`` snapshot for the native session right now,
    /// or `nil` while no policy envelope is available. The same content keeps the same view id,
    /// so a session change that changes nothing on screen does not make a new view.
    public func buildScreen(show: ConsentEnvelopeScreen.Show = .firstLayer) -> ConsentEnvelopeScreen? {
        guard let policyEnvelope = session.currentEnvelope else { return nil }

        let isDismissed = session.currentDismissed?.policy == session.currentPolicy?.hash
        let firstLayer = session.currentFirstLayer
        let policy = session.currentPolicy?.hash
        if isDismissed || firstLayer == .choice {
            heldNotice = nil
        } else if firstLayer == .notice {
            heldNotice = (policyEnvelope, policy)
        } else if heldNotice?.policy != policy {
            heldNotice = nil
        }
        let owed = firstLayer != .none || asksAgain && !askAgainAnswered
        let layerEnvelope: Policy.Envelope? = (owed && !isDismissed) ? policyEnvelope : heldNotice?.envelope

        let viewRevision = policyEnvelope.controls.first?.viewRevision ?? policyEnvelope.hash
        let strings = buildStrings()
        let controlTexts = buildControlTexts(envelope: policyEnvelope, layer: layerEnvelope)
        let rights = buildRights(envelope: policyEnvelope, layer: layerEnvelope)
        let lifts: [[String: Any]] = session.currentPendingLifts.compactMap { lift in
            guard let control = lift.control else { return nil }
            return [
                "requestId": lift.requestId,
                "control": control,
                "right": lift.right,
                "expiresAt": lift.expiresAt,
            ]
        }

        guard let envelopeObj = encodeJSONObject(policyEnvelope) else { return nil }
        let layerObj: Any = layerEnvelope.flatMap(encodeJSONObject) ?? NSNull()
        let privacyURL: Any = session.currentView?.legalLinks["privacyPolicy"] ?? privacyPolicyURL ?? NSNull()

        var payload: [String: Any] = [
            "v": 1,
            "show": show.rawValue,
            "viewRevision": viewRevision,
            "envelope": envelopeObj,
            "layer": layerObj,
            "wording": [
                "language": session.currentView?.wording.language ?? "",
                "controls": controlTexts,
                "strings": strings,
            ],
            "rights": rights,
            "staged": staged,
            "lifts": lifts,
            "privacyPolicyUrl": privacyURL,
        ]
        if let appearance = session.currentPolicy?.appearance, let object = encodeJSONObject(appearance) {
            payload["appearance"] = object
        }
        payload["view"] = viewID(for: payload as NSDictionary)
        guard let data = try? JSONSerialization.data(withJSONObject: payload) else { return nil }
        return ConsentEnvelopeScreen.parse(data)
    }

    /// The current view's id when `content` is what it shows, else a new view, with what the
    /// session captures of it kept for the acts pressed on it.
    private func viewID(for content: NSDictionary) -> String {
        if let currentView, currentView.content.isEqual(content) { return currentView.id }
        viewCounter += 1
        let viewId = "native-view-\(viewCounter)"
        if let capture = session.capture() {
            keptViews[viewId] = capture
            keptViewOrder.append(viewId)
            if keptViewOrder.count > 8 {
                let oldest = keptViewOrder.removeFirst()
                keptViews.removeValue(forKey: oldest)
            }
        }
        currentView = (viewId, content)
        deliveredInView = []
        return viewId
    }

    /// Drop the staged switches and the settings request: settings closed, or a decision taken in
    /// them replaced what was staged.
    private func clearStaged() {
        settingsRequested = false
        staged.removeAll()
        stagedViews.removeAll()
        session.clearDraft()
    }

    // MARK: - Intent Handling

    private func handleIntentJSON(_ raw: String) {
        guard let data = raw.data(using: .utf8),
              let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let id = obj["id"] as? String,
              let type = obj["type"] as? String
        else { return }

        let viewId = obj["view"] as? String
        let viewRevision = obj["viewRevision"] as? String
        let capture = viewId.flatMap { keptViews[$0] }

        switch type {
        case "set":
            if let control = obj["control"] as? String, let value = obj["value"] as? Bool {
                staged[control] = value
                if let capture { stagedViews[control] = capture }
                session.set(control, value: value)
                sync()
            }

        case "closed":
            clearStaged()
            sync()

        case "cancel-lift":
            if let requestId = obj["requestId"] as? String {
                session.cancel(requestId)
                sync()
            }

        case "delivered":
            // Only the view on screen now delivers, and each of its elements once: a delivery
            // changes the session, and a rebuild of the same content keeps the view, so this
            // never feeds itself.
            guard let surfaceRaw = obj["surface"] as? String, let viewId, viewId == currentView?.id else { return }
            let controlId = obj["control"] as? String
            guard deliveredInView.insert("\(surfaceRaw)|\(controlId ?? "")").inserted else { return }
            handleDelivered(surface: surfaceRaw, controlId: controlId)

        case "press":
            guard let control = obj["control"] as? String else {
                answer(id: id, result: .failed(.notInEnvelope))
                return
            }
            // Acknowledging a kept notice the session no longer offers answers ok and puts it away.
            if let held = heldNotice?.envelope, session.currentFirstLayer == .none,
               held.controls.contains(where: { $0.id == control && $0.kind == .acknowledge }) {
                heldNotice = nil
                presenter?.envelopeDeciding()
                presenter?.envelopeDecided(true)
                answer(id: id, result: .ok(acts: []))
                sync()
                return
            }
            let source = (obj["source"] as? String).flatMap(Policy.ActSource.init(rawValue:)) ?? .customUI
            let value = obj["value"] as? Bool
            let right = obj["right"] as? String
            let lift = obj["lift"] as? Bool ?? false
            // Accept all and Reject all replace whatever was staged in settings.
            let kind = session.currentEnvelope?.controls.first { $0.id == control }?.kind
            let decides = kind == .acceptAll || kind == .rejectAll
            // Opening the notice at collection records no choice, so it is not a save.
            let records = kind != .noticeAtCollectionLink
            if records { presenter?.envelopeDeciding() }
            Task { @MainActor [weak self] in
                guard let self else { return }
                let result = await self.session.press(
                    control,
                    options: SessionPressOptions(
                        source: source,
                        value: value,
                        right: right,
                        lift: lift,
                        viewRevision: viewRevision,
                        view: capture
                    )
                )
                if result.isOK, decides {
                    self.clearStaged()
                    self.answeredAskAgain()
                }
                // An acknowledgment pressed before the notice was reported seen is recorded here;
                // the notice it answered is not kept on screen after it.
                if result.isOK, kind == .acknowledge { self.heldNotice = nil }
                if records { self.presenter?.envelopeDecided(result.isOK) }
                self.answer(id: id, result: result)
                self.sync()
            }

        case "save":
            let draftPairs = staged.map { (id: $0.key, value: $0.value) }
            let views = stagedViews
            presenter?.envelopeDeciding()
            Task { @MainActor [weak self] in
                guard let self else { return }
                let result = await self.session.save(SessionSaveOptions(
                    source: .dialog,
                    viewRevision: viewRevision,
                    view: capture,
                    draft: draftPairs,
                    views: views.isEmpty ? nil : views
                ))
                if result.isOK {
                    self.clearStaged()
                    self.answeredAskAgain()
                }
                self.presenter?.envelopeDecided(result.isOK)
                self.answer(id: id, result: result)
                self.sync()
            }

        case "dismiss":
            let howRaw = obj["how"] as? String ?? "close"
            let how = SessionDismissal.How(rawValue: howRaw) ?? .close
            if how == .continue { presenter?.envelopeDeciding() }
            Task { @MainActor [weak self] in
                guard let self else { return }
                let result = await self.session.dismiss(how, source: .banner, view: capture)
                if result.isOK { self.answeredAskAgain() }
                // Continue acknowledges the notice; Close dismisses it.
                if how == .continue { self.presenter?.envelopeDecided(result.isOK) }
                self.heldNotice = nil
                self.answer(id: id, result: result)
                self.sync()
            }

        case "confirm-lift":
            let requestId = obj["requestId"] as? String ?? ""
            // The lift's second step records a change, as any other press does.
            presenter?.envelopeDeciding()
            Task { @MainActor [weak self] in
                guard let self else { return }
                let result = await self.session.confirm(requestId, source: .dialog)
                self.presenter?.envelopeDecided(result.isOK)
                self.answer(id: id, result: result)
                self.sync()
            }

        default:
            break
        }
    }

    /// The person acted on the first layer shown for ``asksAgain``: it is not shown again for it.
    private func answeredAskAgain() {
        if asksAgain { askAgainAnswered = true }
    }

    private func handleDelivered(surface: String, controlId: String?) {
        guard let env = session.currentEnvelope else { return }
        if let controlId,
           let control = env.controls.first(where: { $0.id == controlId })
        {
            if case let .objectionSwitch(op, _, _) = control.payload {
                session.markDelivered("operation:\(op)")
                return
            }
            if case let .settingsLink(notice) = control.payload, let notice {
                session.markDelivered(notice.version)
                return
            }
            if control.kind == .noticeAtCollectionLink {
                for notice in session.currentPolicy?.notices ?? [] where notice.placement == .persistentLink {
                    session.markDelivered(notice.version)
                }
                return
            }
        }
        if surface == "first-layer" {
            for notice in env.notices {
                session.markDelivered(notice)
            }
        }
    }

    private func answer(id: String, result: SessionPressResult) {
        var obj: [String: Any] = ["ok": result.isOK]
        if let failure = result.failure {
            obj["reason"] = failure.rawValue
        }
        let data = (try? JSONSerialization.data(withJSONObject: obj)) ?? Data("{\"ok\":false}".utf8)
        envelopeSession?.answer(id: id, result: data)
    }

    // MARK: - Wording & Rights Builders

    private func buildStrings() -> [String: String] {
        var out: [String: String] = [:]
        for slot in Self.surfaceSlots {
            out[slot] = session.slotText(slot)?.text ?? ""
        }
        return out
    }

    private func buildControlTexts(
        envelope: Policy.Envelope,
        layer: Policy.Envelope?
    ) -> [String: [String: Any]] {
        let allControls = envelope.controls + (layer?.controls ?? [])
        let settingsLinkSlots = (session.currentView?.wording.slots ?? []).filter {
            $0.slot.hasPrefix("settingsLink.")
        }
        var out: [String: [String: Any]] = [:]
        for control in allControls where out[control.id] == nil {
            let isNoticeSettingsLink: Bool
            if case let .settingsLink(notice) = control.payload {
                isNoticeSettingsLink = notice != nil && control.group != "primary"
            } else {
                isNoticeSettingsLink = false
            }

            let labelSlotId: String
            if control.kind == .noticeAtCollectionLink {
                labelSlotId = "noticeAtCollection.title"
            } else if control.id == "links:settings" {
                labelSlotId = "settingsLink.label"
            } else {
                labelSlotId = "control.\(control.id)"
            }
            let slotText = session.slotText(labelSlotId)
            let descText = session.slotText("control.\(control.id).description")?.text ?? ""
            let missing = control.locked && slotText == nil

            let label: String
            let lines: [String]
            if isNoticeSettingsLink {
                label = settingsLinkSlots.first(where: { $0.slot == "settingsLink.label" })?.text
                    ?? slotText?.text
                    ?? fallbackControlLabel(control)
                lines = settingsLinkSlots
                    .filter { $0.slot != "settingsLink.label" }
                    .map(\.text)
            } else {
                label = slotText?.text ?? fallbackControlLabel(control)
                lines = []
            }

            out[control.id] = [
                "label": label,
                "description": descText,
                "missing": missing,
                "lines": lines,
            ]
        }
        return out
    }

    private func fallbackControlLabel(_ control: Policy.Control) -> String {
        switch control.payload {
        case let .purposeSwitch(purposes, _, _):
            if let p = purposes.first {
                return session.slotText("purpose.\(p.rawValue).title")?.text ?? p.rawValue.capitalized
            }
        case let .operationSwitch(_, operation, _, _, _, _, _, _, _):
            return operation
        case let .separateSwitch(_, operation, _, _, activity, _, _, _, _):
            return "\(operation) (\(activity.rawValue))"
        case let .objectionSwitch(operation, _, _):
            return operation
        case let .rightLink(rights, _, titles, _, _):
            if let first = rights.first, let title = titles[first] {
                return title
            }
        default:
            break
        }
        return ""
    }

    private func buildRights(
        envelope: Policy.Envelope,
        layer: Policy.Envelope?
    ) -> [String: [String: Any]] {
        let allControls = envelope.controls + (layer?.controls ?? [])
        let policyRights = session.currentPolicy?.rights ?? []
        let activeSignalRights = Set(
            session.currentState.signals
                .filter { $0.optedBackInAt == nil }
                .map(\.right)
        )
        var out: [String: [String: Any]] = [:]
        for control in allControls {
            guard case let .rightLink(rights, _, titles, icon, _) = control.payload else { continue }
            for right in rights where out[right] == nil {
                let def = policyRights.first { $0.id == right }
                let title = session.slotText("right.\(right).title")?.text
                    ?? titles[right]
                    ?? def?.titles.values.first
                    ?? right
                let iconVal: Any = def?.icon?.rawValue ?? icon?.rawValue ?? NSNull()
                let persistent = def?.placement.contains(.persistentLink) == true
                out[right] = [
                    "title": title,
                    "icon": iconVal,
                    "persistent": persistent,
                    "held": activeSignalRights.contains(right),
                ]
            }
        }
        return out
    }

    private func encodeJSONObject<T: Encodable>(_ value: T) -> Any? {
        guard let data = try? JSONEncoder().encode(value),
              let obj = try? JSONSerialization.jsonObject(with: data)
        else { return nil }
        return obj
    }
}
