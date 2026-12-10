import Combine
import Foundation

// The contract-2 screen the stock views render. Foundation and Combine only, so `swift test` on
// macOS checks it.

/// What a host running a policy-packs v2 session in another runtime (React Native) hands the
/// stock screens: the envelope, its words and the view, as `NativeSessionScreen` in
/// `packages/react-native/src/protocol/snapshot.ts`. The session in that runtime records every
/// act; the screens only render the envelope's controls by kind and send back what the person
/// did as a ``ConsentEnvelopeIntent``.
public struct ConsentEnvelopeScreen: Decodable, Equatable, Sendable {
    public enum Show: String, Decodable, Sendable { case firstLayer = "first-layer", settings }

    /// An envelope switch's initial value: `unanswered` renders unchecked.
    public enum Value: Decodable, Equatable, Sendable {
        case on, off, unanswered
        public init(from decoder: Decoder) throws {
            let container = try decoder.singleValueContainer()
            if let flag = try? container.decode(Bool.self) { self = flag ? .on : .off; return }
            let text = try container.decode(String.self)
            guard text == "unanswered" else {
                throw DecodingError.dataCorruptedError(in: container, debugDescription: "unknown switch value \(text)")
            }
            self = .unanswered
        }
    }

    public struct Notice: Decodable, Equatable, Sendable {
        public let id: String
        public let version: String
    }

    /// One envelope control. Kinds are the envelope's strings, such as `purpose-switch`.
    public struct Control: Decodable, Equatable, Sendable, Identifiable {
        public let id: String
        public let kind: String
        public let layer: String
        public let group: String
        public let required: Bool
        public let locked: Bool
        public let viewRevision: String
        public let value: Value?
        public let disabled: Bool?
        public let lockReason: String?
        public let parent: String?
        public let purposes: [String]?
        public let operation: String?
        public let vendor: String?
        public let activity: String?
        public let actor: String?
        public let rights: [String]?
        public let exercised: [String]?
        public let icon: String?
        public let alternativeGroup: String?
        public let notice: Notice?
    }

    /// The site's container from the project config: a `card` with its `position`, a `banner` with
    /// its `edge`, or a `drawer` with its `side`.
    public struct Container: Decodable, Equatable, Sendable {
        public let type: String
        public let position: String?
        public let edge: String?
        public let side: String?
    }

    public struct Envelope: Decodable, Equatable, Sendable {
        public let firstLayer: String
        public let controls: [Control]
        public let notices: [String]
        public let hash: String
        /// `nil` from a host that predates it.
        public let container: Container?
        /// The first layer must block the app: the site asks for it and the policy's
        /// `pageBlocking` duty allows it. `nil` from a host that predates it.
        public let blocking: Bool?
    }

    public struct Text: Decodable, Equatable, Sendable {
        public let label: String
        public let description: String
        /// A locked control without the pack's wording. Nothing pressable renders for it.
        public let missing: Bool
        /// The settings link carrying a notice: that notice's other `settingsLink.*` words.
        public let lines: [String]
    }

    public struct Wording: Decodable, Equatable, Sendable {
        public let language: String
        /// `strings`: every named slot the stock screens render, by slot id (`firstLayer.title`,
        /// `control.save`, `dialog.title`, …).
        public let controls: [String: Text]
        public let strings: [String: String]
    }

    public struct Right: Decodable, Equatable, Sendable {
        public let title: String
        public let icon: String?
        public let persistent: Bool
        /// A signal exercises it, so no stock screen lifts it.
        public let held: Bool
    }

    /// A two-step lift the session holds for `confirm(requestId)`. It is listed while the
    /// session's window is open; `expiresAt` is that window's end on the session clock.
    public struct OptBackIn: Decodable, Equatable, Sendable {
        public let requestId: String
        public let control: String
        public let right: String
        public let expiresAt: String
    }

    public let v: Int
    public let show: Show
    /// Names what this screen shows; every intent carries it back.
    public let view: String
    public let viewRevision: String
    public let envelope: Envelope
    /// The first layer on screen: the envelope's, or a notice kept until the person acts on it.
    /// `nil` when none shows.
    public let layer: Envelope?
    public let wording: Wording
    public let rights: [String: Right]
    public let staged: [String: Bool]
    public let lifts: [OptBackIn]
    public let privacyPolicyUrl: String?
    /// The policy's fallback look, as the web reads `policy.presentation.appearance`. `nil` when
    /// the policy has none, or from a host that predates it. A theme field set in code wins.
    public let appearance: Appearance?

    /// A policy's `appearance`: a palette per colour scheme, the corner radii, and the button
    /// style and emphasis, as `PolicyAppearance` in `packages/sdk/ui/src/theme/policy-appearance.ts`.
    /// A field this build cannot read is dropped on its own; it never costs the screen.
    public struct Appearance: Decodable, Equatable, Sendable {
        public enum ButtonStyle: String, Decodable, Sendable { case filled, outlined, ghost }
        public enum Emphasis: String, Decodable, Sendable { case equal, accept }

        /// Five `#rrggbb` colours for one colour scheme.
        public struct Palette: Decodable, Equatable, Sendable {
            public let border: String
            public let button: String
            public let surface: String
            public let text: String
            public let textMuted: String

            public init(border: String, button: String, surface: String, text: String, textMuted: String) {
                self.border = border
                self.button = button
                self.surface = surface
                self.text = text
                self.textMuted = textMuted
            }
        }

        /// Button corners in points (`--inth-radius-md`).
        public let buttonRadius: Int?
        public let buttonStyle: ButtonStyle?
        public let dark: Palette?
        public let emphasis: Emphasis?
        public let light: Palette?
        /// Card corners in points (`--inth-radius-lg`).
        public let radius: Int?

        public init(buttonRadius: Int? = nil, buttonStyle: ButtonStyle? = nil, dark: Palette? = nil,
            emphasis: Emphasis? = nil, light: Palette? = nil, radius: Int? = nil) {
            self.buttonRadius = buttonRadius
            self.buttonStyle = buttonStyle
            self.dark = dark
            self.emphasis = emphasis
            self.light = light
            self.radius = radius
        }

        private enum CodingKeys: String, CodingKey { case buttonRadius, buttonStyle, dark, emphasis, light, radius }

        public init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            self.init(
                buttonRadius: (try? c.decodeIfPresent(Int.self, forKey: .buttonRadius)) ?? nil,
                buttonStyle: (try? c.decodeIfPresent(ButtonStyle.self, forKey: .buttonStyle)) ?? nil,
                dark: (try? c.decodeIfPresent(Palette.self, forKey: .dark)) ?? nil,
                emphasis: (try? c.decodeIfPresent(Emphasis.self, forKey: .emphasis)) ?? nil,
                light: (try? c.decodeIfPresent(Palette.self, forKey: .light)) ?? nil,
                radius: (try? c.decodeIfPresent(Int.self, forKey: .radius)) ?? nil)
        }
    }

    private enum CodingKeys: String, CodingKey {
        case v, show, view, viewRevision, envelope, layer, wording, rights, staged, lifts, privacyPolicyUrl, appearance
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        v = try c.decode(Int.self, forKey: .v)
        show = try c.decode(Show.self, forKey: .show)
        view = try c.decode(String.self, forKey: .view)
        viewRevision = try c.decode(String.self, forKey: .viewRevision)
        envelope = try c.decode(Envelope.self, forKey: .envelope)
        layer = try c.decodeIfPresent(Envelope.self, forKey: .layer)
        wording = try c.decode(Wording.self, forKey: .wording)
        rights = try c.decode([String: Right].self, forKey: .rights)
        staged = try c.decode([String: Bool].self, forKey: .staged)
        lifts = try c.decode([OptBackIn].self, forKey: .lifts)
        privacyPolicyUrl = try c.decodeIfPresent(String.self, forKey: .privacyPolicyUrl)
        // A malformed look is no look: the screen still renders, in the theme's colours.
        appearance = (try? c.decodeIfPresent(Appearance.self, forKey: .appearance)) ?? nil
    }

    /// The screen `data` encodes, or `nil` when it is not one this build reads.
    public static func parse(_ data: Data) -> ConsentEnvelopeScreen? {
        guard let screen = try? JSONDecoder().decode(ConsentEnvelopeScreen.self, from: data), screen.v == 1 else { return nil }
        return screen
    }
}

/// The surfaces whose body, links and objection rows count as delivered.
public enum ConsentEnvelopeSurface: String, Sendable { case firstLayer = "first-layer", settings, persistentLinks = "persistent-links" }

/// How the first layer is dismissed: Close, or a Continue the host app wires.
public enum ConsentEnvelopeDismissal: String, Sendable { case close, `continue` }

/// Where a press came from, as the session records it.
public enum ConsentEnvelopeSource: String, Sendable { case banner, dialog, widget }

/// What the person did on a contract-2 screen, for the session to record.
public enum ConsentEnvelopeIntent: Equatable, Sendable {
    case press(control: String, source: ConsentEnvelopeSource, value: Bool? = nil, right: String? = nil, lift: Bool? = nil)
    case set(control: String, value: Bool)
    case save
    case dismiss(ConsentEnvelopeDismissal)
    case confirmOptBackIn(requestId: String)
    case cancelOptBackIn(requestId: String)
    /// A surface's body, or one of its links or objection rows, was half on screen.
    case delivered(ConsentEnvelopeSurface, control: String? = nil)
    case closed

    /// Whether the session answers it.
    public var answered: Bool {
        switch self {
        case .press, .save, .dismiss, .confirmOptBackIn: true
        default: false
        }
    }

    /// The `NativeSessionIntent` JSON for this intent on `screen`.
    public func json(id: String, screen: ConsentEnvelopeScreen) -> String {
        var body: [String: Any] = ["id": id, "viewRevision": screen.viewRevision, "view": screen.view]
        switch self {
        case let .press(control, source, value, right, lift):
            body["type"] = "press"
            body["control"] = control
            body["source"] = source.rawValue
            if let value { body["value"] = value }
            if let right { body["right"] = right }
            if let lift { body["lift"] = lift }
        case let .set(control, value):
            body["type"] = "set"
            body["control"] = control
            body["value"] = value
        case .save: body["type"] = "save"
        case let .dismiss(how):
            body["type"] = "dismiss"
            body["how"] = how.rawValue
        case let .confirmOptBackIn(requestId):
            body["type"] = "confirm-lift"
            body["requestId"] = requestId
        case let .cancelOptBackIn(requestId):
            body["type"] = "cancel-lift"
            body["requestId"] = requestId
        case let .delivered(surface, control):
            body["type"] = "delivered"
            body["surface"] = surface.rawValue
            if let control { body["control"] = control }
        case .closed: body["type"] = "closed"
        }
        let data = (try? JSONSerialization.data(withJSONObject: body, options: [.sortedKeys])) ?? Data()
        return String(decoding: data, as: UTF8.self)
    }
}

/// How the stock screens lay out an envelope: the same rows, actions and links the React Native
/// JavaScript components draw for it. A locked control without the pack's wording is left out.
public extension ConsentEnvelopeScreen {
    /// One switch row, with the rows nested under it.
    struct Row: Equatable, Identifiable, Sendable {
        public let control: Control
        public let label: String
        public let description: String
        public let value: Bool
        /// The stock screens cannot act on it: disabled, or a guardian's step.
        public let disabled: Bool
        public let children: [Row]
        public var id: String { control.id }
    }

    struct FirstLayer: Equatable, Sendable {
        public let objections: [Row]
        /// Acknowledge, or reject beside accept; then the settings link. The screens draw them in
        /// ``drawn`` order.
        public let actions: [Control]
        /// First-layer links: the links group and right links, with the signal status line.
        public let links: [Control]
        /// The site's Close, when the envelope offers it (the site's presentation asks for it).
        /// ``firstLayerClose`` decides whether the page shows it.
        public let close: Control?

        /// The settings link (Customize) leads on its own, then acknowledge, or reject beside
        /// accept, as the web banner draws them. No policy sets the order.
        var lead: [Control] { actions.filter { $0.kind == "settings-link" } }
        var decisions: [Control] { actions.filter { $0.kind != "settings-link" } }
        var drawn: [Control] { lead + decisions }
    }

    /// How the person closes the first layer. The stock first layer is a full page under every
    /// policy; one that need not block the app has a close button at its top end.
    enum FirstLayerClose: Equatable, Sendable {
        /// None: the policy blocks the app until the person chooses.
        case none
        /// The envelope's own Close control. The session records what the pack's `onClose` says.
        case control(Control)
        /// Close the page and record nothing. The choice stays owed.
        case dismiss
    }

    /// The close button the first layer shows. A blocking first layer has none, even when the site
    /// asks for a Close control. One that does not block always has one: the site's Close
    /// control when the envelope offers it, else a close that records nothing. A host that
    /// predates `blocking` keeps the site's Close control alone.
    var firstLayerClose: FirstLayerClose {
        guard let first = firstLayer else { return .none }
        switch (layer ?? envelope).blocking {
        case true?: return .none
        case false?: return first.close.map(FirstLayerClose.control) ?? .dismiss
        case nil: return first.close.map(FirstLayerClose.control) ?? .none
        }
    }

    /// Whether the first layer must block the app. A host that predates `blocking` reads as
    /// blocking, so nothing it showed as a gate turns into something the person can pass.
    var firstLayerBlocks: Bool { (layer ?? envelope).blocking != false }

    /// What is on screen when settings are closed.
    enum Surface: Equatable, Sendable { case notice, choice, persistentLinks, nothing }

    var surface: Surface {
        if let layer { return layer.firstLayer == "notice" ? .notice : .choice }
        return persistentLinks.isEmpty ? .nothing : .persistentLinks
    }

    /// Whether a control renders: a locked one without the pack's wording does not.
    func shows(_ control: Control) -> Bool { wording.controls[control.id]?.missing != true }

    /// The first layer, or `nil` when none shows.
    var firstLayer: FirstLayer? {
        guard let layer else { return nil }
        let first = layer.controls.filter { $0.layer == "first" && shows($0) }
        func primary(_ kind: String) -> Control? { first.first { $0.kind == kind && $0.group == "primary" } }
        let order = layer.firstLayer == "notice" ? ["acknowledge", "settings-link"] : ["reject-all", "accept-all", "settings-link"]
        return FirstLayer(
            objections: first.filter { $0.kind == "objection-switch" }.map { row($0, in: layer) },
            actions: order.compactMap(primary),
            links: first.filter { $0.group == "links" || $0.kind == "right-link" },
            close: primary("close"))
    }

    /// Purpose switches with their nested rows, then objection switches.
    var settingsRows: [Row] {
        envelope.controls.filter { $0.kind == "purpose-switch" && shows($0) }.map { row($0, in: envelope) }
            + envelope.controls.filter { $0.kind == "objection-switch" && shows($0) }.map { row($0, in: envelope) }
    }

    /// The read-only Strictly Necessary row shown first in Privacy Settings when the policy
    /// envelope sends no `purpose-switch` covering `necessary` (matching web's `withAlwaysOn`).
    struct AlwaysOnRow: Equatable, Sendable {
        public let title: String
        public let description: String
        public let status: String
    }

    /// Whether Privacy Settings prepends the read-only Strictly Necessary row: `true` whenever
    /// no shown `purpose-switch` in the envelope already covers `necessary`.
    var showsNecessaryRow: Bool {
        !envelope.controls.contains { control in
            control.kind == "purpose-switch" && shows(control)
                && (control.purposes?.contains("necessary") == true || control.id == "purpose:necessary")
        }
    }

    /// The read-only Strictly Necessary row to prepend in Privacy Settings, or `nil` when the
    /// envelope already offers a switch for necessary uses. Reads the pack's `necessary.title`,
    /// `necessary.description` and `status.always-on` slots first, falling back to localized
    /// package copy for `wording.language` (or `fallbackLanguage`).
    func alwaysOnNecessaryRow(fallbackLanguage: String = "en") -> AlwaysOnRow? {
        guard showsNecessaryRow else { return nil }
        let language = wording.language.isEmpty ? fallbackLanguage : wording.language
        let copy = ConsentCopy.forLanguage(language)
        let iabCopy = IABCopy.forLanguage(language)
        let packTitle = string("necessary.title")
        let packDescription = string("necessary.description")
        let packStatus = string("status.always-on")
        return AlwaysOnRow(
            title: packTitle.isEmpty ? copy.necessaryTitle : packTitle,
            description: packDescription.isEmpty ? copy.necessaryDescription : packDescription,
            status: packStatus.isEmpty ? iabCopy.appAlwaysOn : packStatus
        )
    }

    /// Right links, the notice-at-collection link and the signal status line, under the rows.
    var settingsLinks: [Control] {
        envelope.controls.filter { ["right-link", "notice-at-collection-link", "signal-status"].contains($0.kind) && shows($0) }
    }

    /// Reject all, then accept all, in the settings footer.
    var decisions: [Control] {
        ["reject-all", "accept-all"].flatMap { kind in envelope.controls.filter { $0.kind == kind } }
    }

    /// The links that stay once the first layer is gone: the settings link carrying a notice,
    /// the notice at collection and the rights placed as persistent links.
    var persistentLinks: [Control] {
        envelope.controls.filter { control in
            shows(control) && ((control.kind == "settings-link" && control.id == "links:settings") || control.kind == "notice-at-collection-link"
                || (control.kind == "right-link" && (control.rights ?? []).contains { rights[$0]?.persistent == true }))
        }
    }

    /// A control's label as the session words it.
    func label(_ control: Control) -> String { wording.controls[control.id]?.label ?? "" }

    /// A persistent link's label: a right link carrying the California privacy options icon
    /// reads `link.privacy-choices` when present and non-empty, falling back to `label(_:)`.
    func persistentLinkLabel(_ control: Control) -> String {
        let resolvedIcon = control.rights?.first.flatMap { rights[$0]?.icon } ?? control.icon
        if control.kind == "right-link", resolvedIcon == "ca-privacy-options" {
            let privacyChoices = string("link.privacy-choices")
            if !privacyChoices.isEmpty { return privacyChoices }
        }
        return label(control)
    }

    /// The words shown under a control's label: the settings link's `settingsLink.*` lines.
    func lines(_ control: Control) -> [String] { wording.controls[control.id]?.lines ?? [] }

    /// A named slot's pack wording, such as `dialog.title`; empty when the pack sent none. No
    /// package copy stands in.
    func string(_ slot: String) -> String { wording.strings[slot] ?? "" }

    /// Whether a switch shows on: the staged edit, else its envelope value.
    func shownValue(_ control: Control) -> Bool { staged[control.id] ?? (control.value == .on) }

    /// The lift of `right` on `control` the session holds for its confirmation, if any.
    func confirming(_ control: Control, right: String) -> OptBackIn? {
        lifts.first { $0.control == control.id && $0.right == right }
    }

    /// The rights showing their lift confirmation in settings, as `control|right`.
    var confirmations: [String] {
        lifts.filter { lift in
            envelope.controls.contains { control in
                control.id == lift.control && control.exercised?.contains(lift.right) == true && control.disabled != true
                    && rights[lift.right]?.held != true
            }
        }.map { "\($0.control)|\($0.right)" }
    }

    /// A right link's entries: one per right, or one for an alternative group of several.
    func groups(_ control: Control) -> Bool { control.alternativeGroup != nil && (control.rights?.count ?? 0) > 1 }

    private static let draftKinds: Set<String> = ["purpose-switch", "operation-switch", "separate-switch"]

    /// Whether a switch stages until Save, rather than recording when pressed.
    static func stages(_ control: Control) -> Bool { draftKinds.contains(control.kind) }

    private func row(_ control: Control, in envelope: Envelope) -> Row {
        let actionable = control.disabled != true && !(control.kind == "consent-step" && control.actor == "guardian")
        return Row(
            control: control, label: label(control), description: wording.controls[control.id]?.description ?? "",
            value: Self.stages(control) ? shownValue(control) : control.value == .on,
            disabled: !actionable,
            children: envelope.controls.filter { $0.parent == control.id && shows($0) }.map { row($0, in: envelope) })
    }
}

/// The answered half of a contract-2 presentation: at most one answered intent in flight, and the
/// last refusal. One value, so "waiting" and "refused" can never both hold, and an answer or a
/// timeout for any intent but the one in flight changes nothing.
enum EnvelopeExchange: Equatable, Sendable {
    /// Nothing in flight, and the last answered intent, if any, was recorded.
    case idle
    /// `pending` was sent and every control waits for its answer.
    case awaiting(Pending)
    /// The last answered intent was refused, or got no answer in time (``noAnswer``).
    case refused(reason: String?)

    /// The intent in flight, with the view it was sent from.
    struct Pending: Equatable, Sendable {
        let id: String
        /// The screen's `view`.
        let view: String
    }

    enum Event: Equatable, Sendable {
        case sent(Pending)
        case answered(id: String, ok: Bool, reason: String?)
        case timedOut(id: String)
    }

    /// The reason recorded when the host never answers.
    static let noAnswer = "no-answer"

    /// The one transition function. A send while waiting is refused, so there is never a second
    /// intent to answer.
    static func next(_ state: EnvelopeExchange, _ event: Event) -> EnvelopeExchange {
        switch (state, event) {
        case (.awaiting, .sent): return state
        case let (_, .sent(pending)): return .awaiting(pending)
        case let (.awaiting(pending), .answered(id, ok, reason)) where pending.id == id:
            return ok ? .idle : .refused(reason: reason)
        case let (.awaiting(pending), .timedOut(id)) where pending.id == id:
            return .refused(reason: noAnswer)
        default: return state
        }
    }

    var pending: Pending? { if case let .awaiting(pending) = self { return pending } else { return nil } }
}

/// One contract-2 presentation: the screen the host's session last handed over, what this side
/// shows of it, and the intents it sent and is waiting on. The stock views observe it.
@MainActor
public final class ConsentEnvelopeSession: ObservableObject {
    @Published public private(set) var screen: ConsentEnvelopeScreen { didSet { onChange?() } }
    /// Settings are open, because the host asked or the person opened them.
    @Published public private(set) var settings: Bool { didSet { onChange?() } }
    /// Called after ``screen`` or ``settings`` changed, so a presenter can follow ``shows``.
    var onChange: (() -> Void)?
    /// The answered intent in flight and the last refusal. See ``EnvelopeExchange``.
    @Published private(set) var exchange = EnvelopeExchange.idle
    /// An answered intent is in flight; every control waits for it.
    public var busy: Bool { exchange.pending != nil }
    /// The last answered intent was refused, failed, or got no answer in time.
    public var failed: Bool { if case .refused = exchange { return true } else { return false } }
    /// Why the session refused the last answered intent, such as `stale-view`; nil once one is answered ok.
    public var failureReason: String? { if case let .refused(reason) = exchange { return reason } else { return nil } }
    /// The alternative group whose rights are shown.
    @Published public var openGroup: String?
    /// How long an answered intent waits before the controls take input again. A host that drops
    /// an intent, such as a JavaScript runtime that reloaded, would otherwise leave them disabled.
    var answerTimeout: Duration = .seconds(20)
    private let send: (String) -> Void
    private var count = 0
    /// What runs once the intent in flight is answered. Only the intent in ``exchange`` has one.
    private var completion: ((_ ok: Bool) -> Void)?
    private var timeout: Task<Void, Never>?
    /// What was reported delivered on the current view, as `surface|control`.
    private var delivered: Set<String> = []

    /// - Parameters:
    ///   - screen: The first screen.
    ///   - send: Hands the host one `NativeSessionIntent` JSON.
    public init(screen: ConsentEnvelopeScreen, send: @escaping (String) -> Void) {
        self.screen = screen
        self.settings = screen.show == .settings
        self.send = send
    }

    /// Take the host's next screen.
    public func update(_ next: ConsentEnvelopeScreen) {
        if next.show == .settings, screen.show != .settings { settings = true }
        // Delivery counts per view: a new view is reported again, an old view never is.
        if next.view != screen.view { delivered = [] }
        if next != screen { screen = next }
    }

    /// The host's answer to an intent, a `NativeSessionIntentResult` JSON. An answer for an intent
    /// that is no longer in flight, because it timed out, changes nothing.
    public func answer(id: String, result: Data) {
        guard exchange.pending?.id == id else { return }
        let answer = (try? JSONSerialization.jsonObject(with: result)) as? [String: Any]
        let ok = answer?["ok"] as? Bool ?? false
        let done = completion
        completion = nil
        timeout?.cancel()
        timeout = nil
        apply(.answered(id: id, ok: ok, reason: ok ? nil : answer?["reason"] as? String))
        done?(ok)
    }

    /// The line under a refused intent: the pack's `note.stale-view` when the session refused it as
    /// `stale-view`. The pack words no other failure, so it is empty then.
    public var failureMessage: String {
        failureReason == "stale-view" ? screen.string("note.stale-view") : ""
    }

    private func apply(_ event: EnvelopeExchange.Event) {
        let next = EnvelopeExchange.next(exchange, event)
        if next != exchange { exchange = next }
    }

    private func intent(_ intent: ConsentEnvelopeIntent, then: ((Bool) -> Void)? = nil) {
        if intent.answered, busy { return }
        count += 1
        let id = "native-\(count)"
        if intent.answered {
            apply(.sent(EnvelopeExchange.Pending(id: id, view: screen.view)))
            completion = then
            let delay = answerTimeout
            timeout = Task { @MainActor [weak self] in
                try? await Task.sleep(for: delay)
                guard let self, !Task.isCancelled, self.exchange.pending?.id == id else { return }
                self.completion = nil
                self.timeout = nil
                self.apply(.timedOut(id: id))
            }
        }
        send(intent.json(id: id, screen: screen))
    }

    /// Press a control that records at once: a decision, acknowledge, an objection or consent
    /// step, the notice-at-collection link, or a right. A decision taken in settings closes them.
    public func press(_ control: ConsentEnvelopeScreen.Control, source: ConsentEnvelopeSource, value: Bool? = nil,
        right: String? = nil, lift: Bool? = nil) {
        let closes = source == .dialog && (control.kind == "accept-all" || control.kind == "reject-all")
        intent(.press(control: control.id, source: source, value: value, right: right, lift: lift)) { [weak self] ok in
            if ok, closes { self?.settings = false }
        }
    }

    /// Turn a switch: staged until Save for purpose, operation and separate switches, recorded
    /// at once for the others.
    public func toggle(_ row: ConsentEnvelopeScreen.Row, _ value: Bool) {
        guard !row.disabled else { return }
        if ConsentEnvelopeScreen.stages(row.control) {
            intent(.set(control: row.control.id, value: value))
        } else {
            press(row.control, source: settings ? .dialog : .banner, value: value)
        }
    }

    /// Save the staged switches. Settings close once the session recorded them.
    public func save() {
        intent(.save) { [weak self] ok in if ok { self?.settings = false } }
    }

    /// The site's Close: the session records the first layer closed, refusing only what is
    /// unanswered where the pack says Close refuses. The stock page sends it from its close
    /// button when the envelope offers the control (``ConsentEnvelopeScreen/firstLayerClose``).
    public func dismiss() { intent(.dismiss(.close)) }

    /// A Continue the host app wires: the session records it as a dismissal, refusing only what
    /// is unanswered where the pack says Continue refuses. The stock screens show none.
    public func continueFirstLayer() { intent(.dismiss(.continue)) }

    /// Exercise a right from its title. Inert once exercised.
    public func exercise(_ control: ConsentEnvelopeScreen.Control, right: String, source: ConsentEnvelopeSource) {
        guard control.exercised?.contains(right) != true, control.disabled != true else { return }
        press(control, source: source, right: right)
    }

    /// Lift an exercised right. A two-step right then waits for ``confirmOptBackIn(_:)``; pressing it
    /// again while it waits asks for the same request.
    public func optBackIn(_ control: ConsentEnvelopeScreen.Control, right: String) {
        press(control, source: .dialog, right: right, lift: true)
    }

    /// The second step of the lift the confirmation shows: that request and no other.
    public func confirmOptBackIn(_ lift: ConsentEnvelopeScreen.OptBackIn) {
        intent(.confirmOptBackIn(requestId: lift.requestId))
    }

    /// Put a lift's confirmation away without lifting; the session drops that request.
    public func cancelOptBackIn(_ lift: ConsentEnvelopeScreen.OptBackIn) {
        intent(.cancelOptBackIn(requestId: lift.requestId))
    }

    /// The lift of `right` on `control` waiting for its confirmation, if any.
    public func confirming(_ control: ConsentEnvelopeScreen.Control, right: String) -> ConsentEnvelopeScreen.OptBackIn? {
        screen.confirming(control, right: right)
    }

    public func openSettings() { settings = true }

    /// Close settings without saving. Records nothing; the staged switches are dropped.
    public func closeSettings() {
        guard settings, !busy else { return }
        settings = false
        intent(.closed)
    }

    /// A surface's body, or the link or objection row `control`, was at least half inside its
    /// window and scroll container. Sent once per element and view.
    /// - Parameter view: The ``ConsentEnvelopeScreen/view`` the element was drawn for. A measurement
    ///   of a view the host has since replaced reports nothing: the newer view reports for itself.
    public func visible(_ surface: ConsentEnvelopeSurface, control: String? = nil, view: String? = nil) {
        if let view, view != screen.view { return }
        guard delivered.insert("\(surface.rawValue)|\(control ?? "")").inserted else { return }
        intent(.delivered(surface, control: control))
    }

    /// What is on screen now.
    public var shows: Shows {
        if settings { return .settings }
        switch screen.surface {
        case .notice: return .notice
        case .choice: return .choice
        case .persistentLinks: return .persistentLinks
        case .nothing: return .nothing
        }
    }

    public enum Shows: Equatable, Sendable { case notice, choice, settings, persistentLinks, nothing }
}
