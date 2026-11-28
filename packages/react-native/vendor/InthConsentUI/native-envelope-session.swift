#if canImport(InthCore)
import InthCore
#endif
import Foundation

// MARK: - Native Policies Session -> ConsentEnvelopeSession Adapter

/// Connects a native ``ConsentSession`` to ``ConsentEnvelopeSession`` so the stock
/// `InthConsentUI` views render directly from the native session's policy envelope,
/// wording slots, rights, and pending lifts using the exact same screens React Native uses.
@MainActor
public final class NativeConsentEnvelopeController {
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
        "control.lift",
        "confirm.lift",
        "confirm.lift.yes",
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
        } else {
            let created = ConsentEnvelopeSession(screen: screen) { [weak self] intentJSON in
                self?.handleIntentJSON(intentJSON)
            }
            self.envelopeSession = created
            presenter?.show(created)
        }
    }

    /// Builds a ``ConsentEnvelopeScreen`` snapshot for the native session right now,
    /// or `nil` while no policy envelope is available.
    public func buildScreen(show: ConsentEnvelopeScreen.Show = .firstLayer) -> ConsentEnvelopeScreen? {
        guard let policyEnvelope = session.currentEnvelope else { return nil }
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

        let isDismissed = session.currentDismissed?.policy == session.currentPolicy?.hash
        let layerEnvelope: Policy.Envelope? = (session.currentFirstLayer != .none && !isDismissed)
            ? policyEnvelope
            : nil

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

        let payload: [String: Any] = [
            "v": 1,
            "show": show.rawValue,
            "view": viewId,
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
        guard let data = try? JSONSerialization.data(withJSONObject: payload) else { return nil }
        return ConsentEnvelopeScreen.parse(data)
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
            settingsRequested = false
            staged.removeAll()
            stagedViews.removeAll()
            session.clearDraft()
            sync()

        case "cancel-lift":
            if let requestId = obj["requestId"] as? String {
                session.cancel(requestId)
                sync()
            }

        case "delivered":
            if let surfaceRaw = obj["surface"] as? String {
                let controlId = obj["control"] as? String
                handleDelivered(surface: surfaceRaw, controlId: controlId)
            }

        case "press":
            guard let control = obj["control"] as? String else {
                answer(id: id, result: .failed(.notInEnvelope))
                return
            }
            let source = (obj["source"] as? String).flatMap(Policy.ActSource.init(rawValue:)) ?? .customUI
            let value = obj["value"] as? Bool
            let right = obj["right"] as? String
            let lift = obj["lift"] as? Bool ?? false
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
                self.answer(id: id, result: result)
                self.sync()
            }

        case "save":
            let draftPairs = staged.map { (id: $0.key, value: $0.value) }
            let views = stagedViews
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
                    self.settingsRequested = false
                    self.staged.removeAll()
                    self.stagedViews.removeAll()
                    self.session.clearDraft()
                }
                self.answer(id: id, result: result)
                self.sync()
            }

        case "dismiss":
            let howRaw = obj["how"] as? String ?? "close"
            let how = SessionDismissal.How(rawValue: howRaw) ?? .close
            Task { @MainActor [weak self] in
                guard let self else { return }
                let result = await self.session.dismiss(how, source: .banner, view: capture)
                self.answer(id: id, result: result)
                self.sync()
            }

        case "confirm-lift":
            let requestId = obj["requestId"] as? String ?? ""
            Task { @MainActor [weak self] in
                guard let self else { return }
                let result = await self.session.confirm(requestId, source: .dialog)
                self.answer(id: id, result: result)
                self.sync()
            }

        default:
            break
        }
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
                .filter { $0.liftedAt == nil }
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
