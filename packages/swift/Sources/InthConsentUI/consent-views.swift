#if canImport(SwiftUI) && canImport(UIKit)
#if canImport(InthCore)
import InthCore
#endif
import SwiftUI
import UIKit

/// Status colours no theme overrides: a save failure and a stale draft look the same in every app.
private enum StatusColors {
    static let error = ConsentThemeColor(light: 0xB42318, dark: 0xFF9C8F).color
    static let info = ConsentThemeColor(light: 0x1F3A99, dark: 0xC4D0FF).color
    static let infoBackground = ConsentThemeColor(light: 0xE8ECFA, dark: 0x1E2440).color
}

/// The one button shape. `decision` is for Accept all and Reject all, which always share it;
/// `accent` is for Save; `quiet` is for everything that is not a decision.
///
/// `busy` is the one action being committed: it keeps its label and full strength and shows a
/// spinner at its leading edge, while the other, disabled actions fade. The spinner is an
/// overlay so the label never moves and the equal-width layout never reflows mid-save.
private struct ConsentButtonStyle: ButtonStyle {
    var variant: DecisionStyle = .decision
    var busy = false
    /// In the Privacy Settings footer and the notice card: the quiet buttons are tonal and
    /// everything but Save takes less height.
    var settings = false
    /// The policy's look for this button, which replaces the variant's colours and shape.
    var look: ButtonLook? = nil
    @Environment(\.consentTheme) private var theme
    @Environment(\.isEnabled) private var isEnabled
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    private var tonal: Bool { settings && variant == .quiet && look == nil }
    private var compact: Bool { settings && variant != .accent }
    private var cornerRadius: CGFloat {
        if let radius = theme.policyButtonRadius, slot?.borderRadius == nil { return radius }
        return slot?.borderRadius ?? theme.radius.md
    }
    func makeBody(configuration: Configuration) -> some View {
        let shape = RoundedRectangle(cornerRadius: cornerRadius, style: .continuous)
        configuration.label.font(theme.font(.body, weight: .semibold, slot: variant.slot))
            .multilineTextAlignment(.center).padding(EdgeInsets(top: compact ? 11 : 14, leading: 16, bottom: compact ? 11 : 14, trailing: 16))
            .frame(maxWidth: .infinity, minHeight: compact ? 46 : 52)
            .foregroundStyle(foreground)
            .background(background, in: shape)
            // One overlay: the stroke fills the bounds whatever the alignment, and the spinner sits above it.
            .overlay(alignment: .leading) {
                if let look, look.mode == .outlined {
                    shape.strokeBorder(look.tone == .primary ? theme.colors.primary.color : theme.colors.text.color.opacity(0.18))
                } else if look == nil, variant == .quiet, !tonal || slot?.backgroundColor != nil {
                    shape.strokeBorder(theme.colors.text.color.opacity(0.18))
                }
                if busy { ProgressView().tint(foreground).padding(.leading, 16).accessibilityIdentifier("inth.status.progress") }
            }
            .opacity(configuration.isPressed ? 0.85 : isEnabled || busy ? 1 : 0.5)
            .scaleEffect(configuration.isPressed && !reduceMotion ? 0.98 : 1)
            .animation(.easeOut(duration: 0.12), value: configuration.isPressed)
    }
    private var slot: ConsentTheme.SlotStyle? { variant.slot.map { theme.slot($0) } }
    private var foreground: Color { look.map(foreground(for:)) ?? variantForeground }
    private var background: Color { look.map(background(for:)) ?? variantBackground }
    /// A policy look's label. A colour the app set on the slot still wins over the policy's.
    private func foreground(for look: ButtonLook) -> Color {
        if let color = slot?.color { return color.color }
        return theme.policyLookLabel(look, decision: variant == .decision).color
    }
    private func background(for look: ButtonLook) -> Color {
        if let color = slot?.backgroundColor { return color.color }
        guard look.mode == .filled else { return .clear }
        return (look.tone == .primary ? fill : theme.colors.text).color
    }
    /// The strong fill of a policy look: Accept and Reject keep the decision colours, which an
    /// app can set apart from `primary`, and the policy paints only when the app left them stock.
    private var fill: ConsentThemeColor { variant == .decision ? theme.colors.decision : theme.colors.primary }
    private var labelOnFill: ConsentThemeColor { variant == .decision ? theme.colors.textOnDecision : theme.colors.textOnPrimary }
    private var variantForeground: Color {
        switch variant {
        case .decision: theme.decisionLabel.color
        case .accent: theme.colors.textOnPrimary.color
        case .quiet: (slot?.color ?? theme.colors.text).color
        }
    }
    private var variantBackground: Color {
        switch variant {
        case .decision: theme.decisionFill.color
        case .accent: theme.colors.primary.color
        // The settings twins are a tint of the text colour, so they hold on any canvas a host sets.
        // Customize on the first layer is outlined.
        case .quiet: slot?.backgroundColor?.color ?? (tonal ? theme.colors.text.color.opacity(0.08) : Color.clear)
        }
    }
}

extension ConsentTheme {
    /// The first layer is a full page under every policy and container: banners and floating
    /// cards work on the web, not on a phone. ``FirstLayer`` no longer changes it.
    var firstLayerChrome: FirstLayerChrome { appearance == .system ? .system : .standard }
}

private extension DecisionStyle {
    /// The theme slot that restyles this variant. Save keeps the primary colour on purpose.
    var slot: ConsentTheme.Slot? {
        switch self {
        case .decision: .buttonPrimary
        case .accent: nil
        case .quiet: .buttonSecondary
        }
    }
}

/// Text-only actions: links, retries, partner counts, detail toggles. The label itself is the
/// whole 44pt target; a frame added outside a button only pads the layout and leaves the hit
/// area the size of the text.
private struct TextLinkStyle: ButtonStyle {
    var style: Font.TextStyle = .subheadline
    var weight: Font.Weight? = .medium
    /// `nil` is the theme primary.
    var color: Color? = nil
    @Environment(\.consentTheme) private var theme
    @Environment(\.isEnabled) private var isEnabled
    func makeBody(configuration: Configuration) -> some View {
        configuration.label.font(theme.font(style, weight: weight)).foregroundStyle(color ?? theme.colors.primary.color)
            .frame(minHeight: 44).contentShape(Rectangle())
            .opacity(configuration.isPressed ? 0.6 : isEnabled ? 1 : 0.5)
    }
}

/// Widest a consent column gets; wider screens centre it.
private let contentWidth: CGFloat = 560

/// Add native automatic prompting and standing settings to a SwiftUI root.
/// - Parameters:
///   - presenter: A host-owned presenter attached to its native engine.
///   - privacyPolicyURL: The app's required privacy policy, opened in the system browser.
///   - theme: Appearance. `nil` uses ``ConsentTheme/current`` with the bundle's `Info.plist` values applied.
///   - onNoticeFrameChange: Optional notice bounds for UIKit hosts that pass touches through outside the notice.
public extension View {
    @MainActor
    func inth(presenter: ConsentPresenter, privacyPolicyURL: URL, theme: ConsentTheme? = nil,
        onNoticeFrameChange: ((CGRect) -> Void)? = nil) -> some View {
        let host = theme ?? ConsentTheme.resolved()
        return modifier(ConsentPresentationModifier(presenter: presenter, privacyPolicyURL: privacyPolicyURL,
            host: host, stock: host.withSystemAppearance(tint: .appAccent()).withReadableDecisions(),
            onNoticeFrameChange: onNoticeFrameChange))
    }
}

private struct NoticeBoundsReporter: UIViewRepresentable {
    let onChange: ((CGRect) -> Void)?
    func makeUIView(context: Context) -> NoticeBoundsView {
        let view = NoticeBoundsView()
        view.isUserInteractionEnabled = false
        return view
    }
    func updateUIView(_ view: NoticeBoundsView, context: Context) {
        view.onChange = onChange
        DispatchQueue.main.async { [weak view] in view?.reportBounds() }
    }
    /// The card is gone: a host that hit-tests against its bounds must stop doing so.
    static func dismantleUIView(_ view: NoticeBoundsView, coordinator: ()) {
        view.onChange?(.zero)
    }
}

private final class NoticeBoundsView: UIView {
    var onChange: ((CGRect) -> Void)?
    override func layoutSubviews() { super.layoutSubviews(); reportBounds() }
    override func didMoveToWindow() { super.didMoveToWindow(); reportBounds() }
    func reportBounds() {
        guard window != nil, !bounds.isEmpty else { return }
        onChange?(convert(bounds, to: nil))
    }
}

private struct PresentationSession: Identifiable { let id: UUID }

/// The first layer and anything it opens takes the whole screen: it is a gate, and a sheet that
/// cannot be swiped away promises a dismissal it does not offer. Standing preferences opened
/// later are a sheet, because then the app behind them is the user's and they can leave.
/// Which session each presentation modifier last put on screen, so its dismissal names it.
private final class PresentedCovers {
    var ids: [ConsentPresentationStyle: UUID] = [:]
}

private struct ConsentPresentationModifier: ViewModifier {
    @ObservedObject var presenter: ConsentPresenter
    let privacyPolicyURL: URL
    /// The theme the app passed, and that theme with its stock colours resolved.
    let host: ConsentTheme
    let stock: ConsentTheme
    let onNoticeFrameChange: ((CGRect) -> Void)?
    /// The policy's `appearance` under what the app set in code.
    private var theme: ConsentTheme {
        let tagged = stock.withTag(presenter.snapshot.branding)
        guard let appearance = presenter.envelope?.screen.appearance else { return tagged }
        return tagged.applyingPolicy(appearance, host: host).withReadableDecisions()
    }
    @State private var presented = PresentedCovers()

    /// The open session in `style`, while nothing else of ours is still on screen or leaving:
    /// UIKit drops a presentation that starts while another is being dismissed.
    private func session(_ style: ConsentPresentationStyle) -> Binding<PresentationSession?> {
        let current = presenter.presentationID
        let shown = current.flatMap { id in
            presenter.presentationStyle == style && presenter.mayPresent(id, style: style) ? PresentationSession(id: id) : nil
        }
        return Binding(
            get: { shown },
            set: { next in if next == nil, presenter.presentationID == current { presenter.requestClose() } })
    }

    /// Tell the presenter a presentation is starting, so one that never appears is noticed. Only
    /// while the app is active: an inactive app presents nothing yet.
    private func requestCover() {
        guard UIApplication.shared.applicationState == .active, let id = presenter.presentationID,
              let style = presenter.presentationStyle else { return }
        presenter.coverRequested(id, style: style)
    }

    private func appeared(_ id: UUID, _ style: ConsentPresentationStyle) {
        presented.ids[style] = id
        presenter.coverAppeared(id, style: style)
    }

    private func dismissed(_ style: ConsentPresentationStyle) {
        guard let id = presented.ids.removeValue(forKey: style) else { return }
        presenter.coverDismissed(id, style: style)
    }

    func body(content: Content) -> some View {
        content
            .overlay {
                // A notice is the same full page as a choice, over the app. It never blocks, so it
                // has the close button.
                if presenter.noticeVisible {
                    ZStack {
                        theme.colors.canvas.color.ignoresSafeArea()
                        FirstLayer(presenter: presenter, privacyPolicyURL: privacyPolicyURL)
                    }
                    .background(NoticeBoundsReporter(onChange: onNoticeFrameChange))
                    .tint(theme.colors.primary.color)
                    .accessibilityAddTraits(.isModal).accessibilityIdentifier("inth.notice")
                    .environment(\.consentTheme, theme).environment(\.iabCopy, presenter.iabCopy).environment(\.consentCopy, presenter.copy)
                }
            }
            .overlay {
                // Over the app, not a presentation of its own: it shows as the settings it closed leave.
                if let receipt = presenter.shownOptOutReceipt {
                    OptOutConfirmationCard(presenter: presenter, receipt: receipt)
                        .environment(\.consentTheme, theme)
                }
            }
            .fullScreenCover(item: session(.fullScreen), onDismiss: { dismissed(.fullScreen) }) { session in
                ConsentScreen(presenter: presenter, privacyPolicyURL: privacyPolicyURL).id(session.id)
                    .onAppear { appeared(session.id, .fullScreen) }
                    .environment(\.consentTheme, theme).environment(\.iabCopy, presenter.iabCopy).environment(\.consentCopy, presenter.copy)
                    // The page draws its own canvas; a sheet or prompt leaves the app visible behind it.
                    .inthClearPresentationBackground()
            }
            .sheet(item: session(.sheet), onDismiss: { dismissed(.sheet) }) { session in
                ConsentScreen(presenter: presenter, privacyPolicyURL: privacyPolicyURL).id(session.id)
                    .onAppear { appeared(session.id, .sheet) }
                    .environment(\.consentTheme, theme).environment(\.iabCopy, presenter.iabCopy).environment(\.consentCopy, presenter.copy)
                    .presentationDetents([.large]).presentationDragIndicator(.hidden)
            }
            .onAppear {
                requestCover()
            }
            .onChange(of: presenter.presentationID) { _ in requestCover() }
            .onChange(of: presenter.presentationStyle) { _ in requestCover() }
            .onReceive(NotificationCenter.default.publisher(for: UIApplication.didBecomeActiveNotification)) { _ in requestCover() }
            .onDisappear { presenter.coverHostGone() }
    }
}

private struct PrivacyLink: View {
    let url: URL
    var style: Font.TextStyle = .subheadline
    /// A contract-2 screen's pack wording (`link.privacy-policy`), in place of the package's copy.
    var label: String? = nil
    @Environment(\.consentTheme) private var theme
    @Environment(\.iabCopy) private var copy
    var body: some View {
        Link(label ?? copy.preferenceCenterVendorListPrivacyPolicy, destination: url).buttonStyle(TextLinkStyle(style: style)).accessibilityIdentifier("inth.privacy-policy")
    }
}

/// The official California opt-out icon (privacyoptions.svg) at 3x, the raster the React Native
/// components draw for a right link whose control sets `icon: ca-privacy-options`.
private enum OptOutIcon {
    static let size = CGSize(width: 30, height: 14)
    static let image: UIImage? = Data(base64Encoded: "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").flatMap { UIImage(data: $0, scale: 3) }
}

/// The "Your Privacy Choices" row for the app's own settings list. Port of the web
/// `PrivacyChoicesLink`. The stock screens draw no Privacy Choices link over the app: this row is
/// where it lives.
///
/// The policies session decides it: the right carrying the California privacy options icon names
/// it and shows the CPPA icon; otherwise the pack's `link.privacy-choices` titles it. A tap opens
/// privacy settings, where the rights are. It shows nothing without a session, or when settings
/// would hold no right, switch or decision.
///
/// ```swift
/// Section { PrivacyChoicesLink() }
/// ```
public struct PrivacyChoicesLink: View {
    private let presenter: ConsentPresenter?
    /// Made with ``init()``: follows the installed core's prompt, which `.inth(...)` can install
    /// after this view is made.
    private let followsInstalled: Bool
    @State private var installed: ConsentPresenter?

    /// The link for the installed core's prompt. Draw the app with `.inth(...)` so settings open.
    @MainActor public init() {
        presenter = nil
        followsInstalled = true
    }
    /// The link for `prompt`.
    @MainActor public init(prompt: ConsentPrompt) {
        presenter = prompt.presenter
        followsInstalled = false
    }
    /// The link for an app that holds its own presenter, drawn with `.inth(presenter:...)`.
    public init(presenter: ConsentPresenter) {
        self.presenter = presenter
        followsInstalled = false
    }

    public var body: some View {
        let resolved = presenter ?? installed ?? (followsInstalled ? ConsentPrompt.current?.presenter : nil)
        Group {
            if let resolved { PrivacyChoicesLinkBody(presenter: resolved) } else { Color.clear.frame(width: 0, height: 0) }
        }
        .onReceive(NotificationCenter.default.publisher(for: ConsentPrompt.installedPromptChanged)) { _ in
            if followsInstalled { installed = ConsentPrompt.current?.presenter }
        }
    }
}

private struct PrivacyChoicesLinkBody: View {
    @ObservedObject var presenter: ConsentPresenter
    var body: some View {
        if let link = presenter.privacyChoicesLink {
            Button { presenter.presentPreferences() } label: {
                // A settings row: the title, the CPPA icon after it, and the whole row tappable.
                HStack(spacing: 8) {
                    ForEach(link.parts, id: \.self) { part in
                        switch part {
                        case .label: Text(link.label)
                        // Decorative beside the visible title, so VoiceOver reads the title alone.
                        case .icon:
                            if let image = OptOutIcon.image {
                                Image(uiImage: image).resizable().frame(width: OptOutIcon.size.width, height: OptOutIcon.size.height)
                                    .accessibilityHidden(true).accessibilityIdentifier("inth.privacy-choices-link.icon")
                            }
                        }
                    }
                }
                .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading).contentShape(Rectangle())
            }
            .disabled(presenter.pending)
            .accessibilityIdentifier("inth.privacy-choices-link")
        }
    }
}

/// The opt-out confirmation: what was recorded, when, and its reference, with Done and Manage
/// preferences. Port of the web `OptOutConfirmation`.
struct OptOutConfirmationCard: View {
    @ObservedObject var presenter: ConsentPresenter
    let receipt: OptOutReceipt
    @Environment(\.consentTheme) private var theme
    @Environment(\.colorScheme) private var scheme

    var body: some View {
        ZStack {
            Color.black.opacity(0.32).ignoresSafeArea().accessibilityHidden(true)
            // At large text sizes or in a short landscape window the card scrolls, so Done and
            // Manage preferences stay reachable.
            ViewThatFits(in: .vertical) {
                card
                ScrollView { card.padding(.vertical, 24) }
            }
        }
        .onAppear { UIAccessibility.post(notification: .screenChanged, argument: receipt.status) }
    }

    private var card: some View {
        let copy = presenter.receiptCopy
        let shape = RoundedRectangle(cornerRadius: 28, style: .continuous)
        return VStack(alignment: .leading, spacing: 14) {
            Text(receipt.title).font(theme.font(.title3, weight: .semibold)).foregroundStyle(theme.colors.text.color)
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityAddTraits(.isHeader).accessibilityIdentifier("inth.opt-out-confirmation.title")
            InfoCallout { Text(receipt.status) }.accessibilityIdentifier("inth.opt-out-confirmation.status")
            Text(receipt.sentence).font(theme.font(.body)).foregroundStyle(theme.colors.text.color)
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityIdentifier("inth.opt-out-confirmation.description")
            if receipt.recordedAt != nil || receipt.reference != nil {
                VStack(alignment: .leading, spacing: 8) {
                    if let recorded = receipt.recorded(language: presenter.receiptLanguage) {
                        ReceiptRow(label: copy.optOutRecorded, value: Text(recorded), id: "inth.opt-out-confirmation.recorded-at")
                    }
                    if let reference = receipt.reference {
                        ReceiptRow(label: copy.optOutReference, value: Text(reference).font(.footnote.monospaced()),
                            id: "inth.opt-out-confirmation.reference")
                    }
                }
            }
            VStack(spacing: 4) {
                Button(copy.optOutDone) { presenter.closeOptOutConfirmation() }
                    .buttonStyle(ConsentButtonStyle(variant: .accent)).accessibilityIdentifier("inth.opt-out-confirmation.done")
                Button(copy.managePreferences) { presenter.preferencesFromOptOutConfirmation() }
                    .buttonStyle(TextLinkStyle()).disabled(presenter.pending)
                    .accessibilityIdentifier("inth.opt-out-confirmation.preferences")
            }
            .padding(.top, 4)
        }
        .padding(24)
        .frame(maxWidth: 400)
        .background(theme.colors.surface.color, in: shape)
        .overlay(shape.strokeBorder(scheme == .dark ? Color.white.opacity(0.09) : Color.black.opacity(0.05)))
        .shadow(color: .black.opacity(scheme == .dark ? 0 : 0.18), radius: 30, y: 14)
        .padding(.horizontal, 24)
        .accessibilityElement(children: .contain)
        .accessibilityAddTraits(.isModal)
        .accessibilityIdentifier("inth.opt-out-confirmation")
    }
}

/// One line of the receipt: the recorded label and its time, or the reference label and its id.
private struct ReceiptRow: View {
    let label: String
    let value: Text
    let id: String
    @Environment(\.consentTheme) private var theme
    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(label).font(theme.font(.footnote, weight: .semibold)).foregroundStyle(theme.colors.textMuted.color)
            value.font(theme.font(.subheadline)).foregroundStyle(theme.colors.text.color).textSelection(.enabled)
        }
        .accessibilityElement(children: .combine).accessibilityIdentifier(id)
    }
}

/// Reports a contract-2 surface body, link or objection row once at least half of it is inside
/// its window cut down to its nearest scroll view, which is when it counts as delivered
/// (impl/sdk.md §4.6). Measured after presentation, layout, scrolling and window size changes;
/// a measurement overtaken by a newer one, or by another view, counts for nothing.
private struct EnvelopeVisibility: ViewModifier {
    let session: ConsentEnvelopeSession
    let surface: ConsentEnvelopeSurface
    var control: String?
    func body(content: Content) -> some View {
        // The view this element was drawn for: a measurement that lands after the host replaced
        // it reports nothing, and the replacement reports for itself.
        let view = session.screen.view
        content.background(VisibilityReporter(key: "\(view)|\(surface.rawValue)|\(control ?? "")") {
            [session, surface, control] in session.visible(surface, control: control, view: view)
        })
    }
}

private struct VisibilityReporter: UIViewRepresentable {
    let key: String
    let onVisible: @MainActor () -> Void
    func makeUIView(context: Context) -> VisibilityView {
        let view = VisibilityView()
        view.isUserInteractionEnabled = false
        return view
    }
    func updateUIView(_ view: VisibilityView, context: Context) {
        view.key = key
        view.onVisible = onVisible
        view.check()
    }
}

private final class VisibilityView: UIView {
    var key = ""
    var onVisible: (@MainActor () -> Void)?
    private var measurement = 0
    private weak var scrollView: UIScrollView?
    private var observations: [NSKeyValueObservation] = []

    override func layoutSubviews() { super.layoutSubviews(); check() }

    override func didMoveToWindow() {
        super.didMoveToWindow()
        observe()
        check()
        // A sheet or card measured while it slides in is measured again once it is presented.
        var responder: UIResponder? = self
        while let next = responder?.next, !(next is UIViewController) { responder = next }
        _ = (responder?.next as? UIViewController)?.transitionCoordinator?.animate(alongsideTransition: nil) { [weak self] _ in self?.check() }
    }

    /// Scrolling and window size changes move the view without laying it out again.
    private func observe() {
        observations = []
        guard let window else { return }
        var ancestor = superview
        while let view = ancestor, !(view is UIScrollView) { ancestor = view.superview }
        scrollView = ancestor as? UIScrollView
        let recheck: (Any) -> Void = { [weak self] _ in MainActor.assumeIsolated { self?.check() } }
        observations.append(window.observe(\.bounds) { window, _ in recheck(window) })
        if let scrollView {
            observations.append(scrollView.observe(\.contentOffset) { view, _ in recheck(view) })
            observations.append(scrollView.observe(\.bounds) { view, _ in recheck(view) })
        }
    }

    /// Measured a frame after the change, as the JavaScript surfaces measure theirs.
    func check() {
        measurement += 1
        let token = measurement
        let key = key
        DispatchQueue.main.async { [weak self] in
            guard let self, token == self.measurement, key == self.key, let window = self.window, !self.bounds.isEmpty else { return }
            var visible = window.bounds
            if let scrollView = self.scrollView { visible = visible.intersection(scrollView.convert(scrollView.bounds, to: window)) }
            let inside = self.convert(self.bounds, to: window).intersection(visible)
            guard !inside.isNull, inside.width * inside.height / (self.bounds.width * self.bounds.height) >= 0.5 else { return }
            self.onVisible?()
        }
    }
}

/// The contract-2 envelope's controls drawn with the stock rows, buttons and links, by kind, as
/// the React Native JavaScript components draw them. Every press goes to the session.
@MainActor
private struct EnvelopeParts {
    let session: ConsentEnvelopeSession
    let theme: ConsentTheme
    let privacyPolicyURL: URL
    let openURL: OpenURLAction
    private var screen: ConsentEnvelopeScreen { session.screen }

    /// The privacy policy `/init` names, else the host's.
    var policyURL: URL { screen.privacyPolicyUrl.flatMap(URL.init(string:)) ?? privacyPolicyURL }

    /// A switch row with its nested rows: a purpose switch with its operation, separate and
    /// joint-consent rows, or an objection switch. A guardian's step shows locked with its note.
    func row(_ row: ConsentEnvelopeScreen.Row, surface: ConsentEnvelopeSurface, depth: Int = 0) -> AnyView {
        let toggle = ConsentToggle(isOn: Binding(get: { row.value }, set: { session.toggle(row, $0) })) {
            RowLabel(title: row.label, description: row.description)
        }
        .disabled(row.disabled || session.busy)
        .accessibilityIdentifier(Self.switchID(row.control))
        return AnyView(VStack(alignment: .leading, spacing: 0) {
            // An objection route counts once its own row is half on screen.
            if row.control.kind == "objection-switch" {
                toggle.modifier(EnvelopeVisibility(session: session, surface: surface, control: row.control.id))
            } else {
                toggle
            }
            ForEach(row.children) { child in self.row(child, surface: surface, depth: depth + 1) }
        }.padding(.leading, depth == 0 ? 0 : 16))
    }

    /// A purpose switch is its category's documented E2E selector, as on Android and in the React
    /// Native screens; any other switch is named by its control.
    static func switchID(_ control: ConsentEnvelopeScreen.Control) -> String {
        if control.kind == "purpose-switch", let category = control.purposes?.first {
            return "inth.prefs.category.\(category).switch"
        }
        return "inth.prefs.control.\(control.id).switch"
    }

    /// The documented E2E selector of a first-layer or notice action, or of a settings decision.
    static func actionID(_ kind: String, on surface: ActionSurface) -> String {
        switch (surface, kind) {
        case (.firstLayer, "accept-all"): "inth.first-layer.accept-all"
        case (.firstLayer, "reject-all"): "inth.first-layer.reject-all"
        case (.firstLayer, "settings-link"): "inth.first-layer.customize"
        case (.notice, "acknowledge"): "inth.notice.acknowledge"
        case (.notice, "settings-link"): "inth.notice.settings"
        case (.settings, "accept-all"): "inth.prefs.accept-all"
        case (.settings, "reject-all"): "inth.prefs.reject-all"
        case (.firstLayer, _), (.notice, _): "inth.first-layer.\(kind)"
        case (.settings, _): "inth.prefs.\(kind)"
        }
    }

    enum ActionSurface { case firstLayer, notice, settings }

    /// A label with the CPPA icon after it when the right asks for it.
    @ViewBuilder func linkLabel(_ text: String, icon: String?) -> some View {
        HStack(spacing: 6) {
            Text(text)
            if icon == "ca-privacy-options", let image = OptOutIcon.image {
                Image(uiImage: image).resizable().frame(width: OptOutIcon.size.width, height: OptOutIcon.size.height)
                    .accessibilityHidden(true)
            }
        }
    }

    private func icon(_ control: ConsentEnvelopeScreen.Control) -> String? {
        control.rights?.first.flatMap { screen.rights[$0]?.icon } ?? control.icon
    }

    private func status(_ text: String) -> some View {
        Text(text).font(theme.font(.footnote)).foregroundStyle(theme.colors.textMuted.color)
    }

    /// A first-layer or persistent link: the settings link opens settings, the notice at
    /// collection records its press and opens the privacy policy, a single right not yet
    /// exercised is exercised, and any other right opens settings, where its status and lift are.
    /// The settings link carrying a notice shows that notice's words under it. Each link counts
    /// as delivered by its own visibility.
    @ViewBuilder func link(_ control: ConsentEnvelopeScreen.Control, source: ConsentEnvelopeSource, surface: ConsentEnvelopeSurface,
        showsStatus: Bool) -> some View {
        if control.kind == "signal-status" {
            status(screen.label(control))
        } else {
            let text = screen.label(control)
            VStack(alignment: .leading, spacing: 0) {
                Button { press(control, source: source) } label: { linkLabel(text, icon: icon(control)) }
                    .buttonStyle(TextLinkStyle(style: .footnote)).accessibilityIdentifier("inth.link.\(control.id)")
                ForEach(screen.lines(control), id: \.self) { status($0) }
                if showsStatus, !(control.exercised ?? []).isEmpty { status(screen.string("status.exercised")) }
            }
            .modifier(EnvelopeVisibility(session: session, surface: surface, control: control.id))
        }
    }

    private func press(_ control: ConsentEnvelopeScreen.Control, source: ConsentEnvelopeSource) {
        switch control.kind {
        case "settings-link": session.openSettings()
        case "notice-at-collection-link":
            session.press(control, source: source)
            openURL(policyURL)
        default:
            let rights = control.rights ?? []
            if rights.count == 1, let right = rights.first, control.exercised?.contains(right) != true {
                session.exercise(control, right: right, source: source)
            } else {
                session.openSettings()
            }
        }
    }

    /// A settings link: the signal status line, the notice at collection, or a right link. An
    /// alternative group is one entry opening the choice of its rights.
    @ViewBuilder func settingsLink(_ control: ConsentEnvelopeScreen.Control) -> some View {
        switch control.kind {
        case "signal-status": status(screen.label(control))
        case "notice-at-collection-link":
            Button(screen.label(control)) {
                session.press(control, source: .dialog)
                openURL(policyURL)
            }.buttonStyle(TextLinkStyle()).accessibilityIdentifier("inth.prefs.link.\(control.id)")
                .modifier(EnvelopeVisibility(session: session, surface: .settings, control: control.id))
        default:
            if screen.groups(control) {
                let expanded = session.openGroup == control.id
                Button { session.openGroup = expanded ? nil : control.id } label: { linkLabel(screen.label(control), icon: control.icon) }
                    .buttonStyle(TextLinkStyle()).accessibilityIdentifier("inth.prefs.group.\(control.id)")
                if expanded { ForEach(control.rights ?? [], id: \.self) { right(control, $0) } }
            } else {
                ForEach(control.rights ?? [], id: \.self) { right(control, $0) }
            }
        }
    }

    /// One right: its locked title exercises it; once exercised the title shows the status, and a
    /// separate action lifts it unless a signal holds it. A two-step lift the session holds shows
    /// its confirmation, the description over Dismiss and Confirm for that request, under the right.
    @ViewBuilder func right(_ control: ConsentEnvelopeScreen.Control, _ right: String) -> some View {
        let exercised = control.exercised?.contains(right) ?? false
        let held = control.disabled == true || screen.rights[right]?.held == true
        let confirming = session.confirming(control, right: right)
        VStack(alignment: .leading, spacing: 4) {
            Button { session.exercise(control, right: right, source: .dialog) } label: {
                linkLabel(screen.rights[right]?.title ?? right, icon: screen.rights[right]?.icon ?? control.icon)
            }
            .buttonStyle(TextLinkStyle()).disabled(session.busy || exercised || control.disabled == true)
            .accessibilityIdentifier("inth.prefs.right.\(right)")
            if exercised { status(screen.string("status.exercised")) }
            if exercised, !held, confirming == nil {
                Button(screen.string("control.lift")) { session.lift(control, right: right) }
                    .buttonStyle(TextLinkStyle()).disabled(session.busy).accessibilityIdentifier("inth.prefs.right.\(right).lift")
            }
            if exercised, !held, let confirming {
                status(screen.string("confirm.lift"))
                EqualDecisionLayout {
                    Button(screen.string("control.cancel")) { session.cancelLift(confirming) }
                        .buttonStyle(ConsentButtonStyle(variant: .quiet, settings: true))
                        .accessibilityIdentifier("inth.prefs.right.\(right).lift.dismiss")
                    Button(screen.string("confirm.lift.yes")) { session.confirmLift(confirming) }
                        .buttonStyle(ConsentButtonStyle(variant: .accent, settings: true))
                        .accessibilityIdentifier("inth.prefs.right.\(right).lift.confirm")
                }.disabled(session.busy)
            }
        }
    }

    /// A first-layer action: acknowledge, reject or accept all, or the settings link.
    @ViewBuilder func action(_ control: ConsentEnvelopeScreen.Control, settings: Bool, link: DecisionStyle = .quiet,
        on surface: ActionSurface = .firstLayer) -> some View {
        if control.kind == "settings-link" {
            Button(screen.label(control)) { session.openSettings() }
                .buttonStyle(ConsentButtonStyle(variant: link, settings: settings, look: theme.policyLook(for: control.kind)))
                .accessibilityIdentifier(Self.actionID(control.kind, on: surface))
        } else {
            Button(screen.label(control)) { session.press(control, source: .banner) }
                .buttonStyle(ConsentButtonStyle(variant: .decision, settings: settings, look: theme.policyLook(for: control.kind)))
                .accessibilityIdentifier(Self.actionID(control.kind, on: surface))
        }
    }

    /// The session refused or failed the last press.
    @ViewBuilder var failure: some View {
        if session.failed, !session.failureMessage.isEmpty {
            Text(session.failureMessage).font(theme.font(.subheadline)).foregroundStyle(StatusColors.error)
                .frame(maxWidth: .infinity, alignment: .leading).accessibilityIdentifier("inth.envelope.error")
        }
    }
}

/// The first layer needs no navigation, so it is drawn on its own. The stack that preferences and
/// partner pages need is built the first time either opens and then kept for the session: from
/// then on, going back to the first layer and forward again animates inside the stack as before.
private struct ConsentScreen: View {
    @ObservedObject var presenter: ConsentPresenter
    let privacyPolicyURL: URL
    @State private var navigated = false
    @Environment(\.consentTheme) private var theme
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.dynamicTypeSize) private var typeSize
    @Environment(\.horizontalSizeClass) private var widthClass
    @Environment(\.verticalSizeClass) private var heightClass
    var body: some View {
        // The page stays in the stack once it exists.
        let navigates = navigated || presenter.preferences
        let arrival = SettingsArrival.from(firstLayer: true, reduceMotion: reduceMotion)
        ZStack {
            theme.colors.canvas.color.ignoresSafeArea()
            if navigates {
                NavigatingConsentScreen(presenter: presenter, privacyPolicyURL: privacyPolicyURL)
                    .transition(arrival == .push ? .move(edge: .trailing) : .opacity)
            } else {
                FirstLayer(presenter: presenter, privacyPolicyURL: privacyPolicyURL)
                    .transition(reduceMotion ? .opacity : .move(edge: .leading).combined(with: .opacity))
            }
        }
        // Keyed to the switch, not to `preferences`: once the stack exists this never changes again,
        // and the stack's own animation drives every later move.
        .animation(.easeOut(duration: 0.28), value: navigates)
        .onChange(of: navigates) { if $0 { navigated = true } }
        .tint(theme.colors.primary.color)
        .interactiveDismissDisabled(!presenter.allowsInteractiveDismiss)
        // The escape gesture leaves settings through the same discard check as Cancel, and closes
        // a first layer whose policy lets it close. A blocking first layer has no escape.
        .accessibilityAction(.escape) { if !presenter.pending { presenter.requestClose() } }
    }
}

private struct NavigatingConsentScreen: View {
    @ObservedObject var presenter: ConsentPresenter
    let privacyPolicyURL: URL
    @Environment(\.consentTheme) private var theme
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    var body: some View {
        NavigationStack {
            ZStack {
                theme.colors.canvas.color.ignoresSafeArea()
                let arrival = SettingsArrival.from(firstLayer: presenter.returnsToFirstLayer || !presenter.preferences,
                    reduceMotion: reduceMotion)
                if presenter.preferences {
                    PreferencesList(presenter: presenter, privacyPolicyURL: privacyPolicyURL, keepsTitle: arrival.keepsTitle)
                        .transition(Self.settingsTransition(arrival))
                } else {
                    FirstLayer(presenter: presenter, privacyPolicyURL: privacyPolicyURL)
                        .transition(Self.firstLayerTransition(arrival))
                }
            }
            .animation(.easeOut(duration: 0.28), value: presenter.preferences)
            .toolbar {
                if presenter.preferences {
                    ToolbarItem(placement: .cancellationAction) {
                        Button { presenter.requestClose() } label: {
                            // Under contract 2 the pack words it (`dialog.close`).
                            let close = presenter.envelope?.screen.string("dialog.close")
                            if presenter.returnsToFirstLayer { Label(close ?? presenter.iabCopy.appBack, systemImage: "chevron.backward").frame(minHeight: 44) }
                            else { Text(close ?? presenter.iabCopy.appCancel) }
                        }.disabled(presenter.pending).accessibilityIdentifier("inth.prefs.cancel")
                    }
                }
            }
            .toolbarBackground(theme.colors.canvas.color, for: .navigationBar)
            .toolbarBackground(.visible, for: .navigationBar)
        }
    }

    /// Folding keeps the title still: settings open downward under it, and the first layer's
    /// text fades out in place.
    static func settingsTransition(_ arrival: SettingsArrival) -> AnyTransition {
        switch arrival {
        case .fold: .asymmetric(insertion: .opacity.combined(with: .scale(scale: 0.98, anchor: .top)), removal: .opacity)
        case .push: .move(edge: .trailing)
        case .fade: .opacity
        }
    }
    static func firstLayerTransition(_ arrival: SettingsArrival) -> AnyTransition {
        switch arrival {
        case .fold, .fade: .opacity
        case .push: .move(edge: .leading).combined(with: .opacity)
        }
    }
}

/// The first choice. A page of the app, not a panel over it: brand, headline, one sentence,
/// then the two decisions at equal weight and the path to the details.
private struct FirstLayer: View {
    @ObservedObject var presenter: ConsentPresenter
    let privacyPolicyURL: URL
    @Environment(\.consentTheme) private var theme
    @Environment(\.dynamicTypeSize) private var typeSize
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.horizontalSizeClass) private var widthClass
    @Environment(\.verticalSizeClass) private var heightClass
    @Environment(\.colorScheme) private var scheme
    @AccessibilityFocusState private var titleFocused: Bool
    @Environment(\.openURL) private var openURL

    var body: some View {
        if let envelope = presenter.envelope { envelopeLayer(EnvelopeParts(session: envelope, theme: theme, privacyPolicyURL: privacyPolicyURL, openURL: openURL)) }
    }

    private func headlineFont(_ chrome: FirstLayerChrome) -> Font {
        chrome == .system ? theme.typography.headlineFont.font(.largeTitle, weight: .bold, size: theme.slot(.consentBannerTitle).fontSize ?? theme.typography.fontSize.lg)
            : theme.firstLayerHeadlineFont
    }

    /// A contract-2 choice on a full page: the brand, the title and text from the session's
    /// wording, the first layer's switches and links under them, and the sticky footer with
    /// Customize over Reject all beside Accept all. The close button sits at the top end when the
    /// policy does not block the app (``ConsentEnvelopeScreen/firstLayerClose``).
    @ViewBuilder private func envelopeLayer(_ parts: EnvelopeParts) -> some View {
        let session = parts.session
        let screen = session.screen
        let chrome = theme.firstLayerChrome
        // Centred under every appearance, as on Android.
        let centered = true
        let close = screen.firstLayerClose
        ScrollView {
            VStack(alignment: centered ? .center : .leading, spacing: theme.spacing.md + theme.spacing.xs) {
                let identity = ResolvedIdentity.resolve(theme.brand, provider: theme.identityMark, placeholder: presenter.copy.brandPlaceholder,
                    appIdentity: chrome != .standard)
                // Under branding `none` with no app mark or icon there is no logo to show.
                if !theme.brand.isHidden, identity.hasLogo { IdentityHeader(identity: identity, centered: centered) }
                let headline = Text(screen.string("firstLayer.title")).font(headlineFont(chrome))
                    .foregroundStyle((theme.slot(.consentBannerTitle).color ?? theme.colors.text).color).multilineTextAlignment(centered ? .center : .leading)
                    .padding(centered ? .horizontal : .trailing, close == .none ? 0 : FirstLayerCloseButton.room)
                    .accessibilityAddTraits(.isHeader).accessibilityIdentifier("inth.first-layer.title").accessibilityFocused($titleFocused)
                if centered { headline } else { BalancedTextLayout { headline } }
                Text(screen.string("firstLayer.body")).font(theme.font(.body, slot: .consentBannerDescription))
                    .foregroundStyle((theme.slot(.consentBannerDescription).color ?? (centered ? theme.colors.textMuted : theme.colors.text)).color)
                    .multilineTextAlignment(centered ? .center : .leading)
                    .frame(maxWidth: .infinity, alignment: centered ? .center : .leading)
                    .modifier(EnvelopeVisibility(session: session, surface: .firstLayer))
                    .accessibilityIdentifier("inth.first-layer.body")
                // TCF asks for its disclosure on the first layer, before any choice is saved.
                if let content = presenter.iabFirstLayer { IABDisclosure(content: content, centered: centered) }
                if let layer = screen.firstLayer {
                    ForEach(layer.objections) { parts.row($0, surface: .firstLayer) }
                    VStack(alignment: .leading, spacing: 0) { ForEach(layer.links) { parts.link($0, source: .banner, surface: .firstLayer, showsStatus: true) } }
                        .accessibilityIdentifier("inth.first-layer.links")
                }
                PrivacyLink(url: parts.policyURL, label: screen.string("link.privacy-policy"))
            }
            .padding(.horizontal, theme.spacing.lg)
            .padding(.top, centered ? theme.spacing.xl * 3 + theme.spacing.lg : theme.spacing.xl + theme.spacing.sm)
            // Room for the Consent-by pill, which floats over the end of the text.
            .padding(.bottom, theme.spacing.md + (theme.showsBranding ? ConsentTag.clearance : 0))
            .frame(maxWidth: contentWidth, alignment: .leading)
            .frame(maxWidth: .infinity)
        }
        .inthScrollBounceBasedOnSize()
        .toolbar(.hidden, for: .navigationBar)
        .accessibilityIdentifier("inth.first-layer")
        // The text scrolls behind an opaque footer.
        .safeAreaInset(edge: .bottom, spacing: 0) { envelopeFooter(parts, chrome: chrome) }
        .overlay(alignment: .topTrailing) {
            if close != .none { FirstLayerCloseButton(presenter: presenter, session: session).padding(.horizontal, theme.spacing.sm).padding(.top, theme.spacing.xs) }
        }
        .onAppear { titleFocused = true }
    }

    /// Customize, outlined, over Reject all beside Accept all at equal weight. The Consent-by
    /// pill floats above its top edge at the end side.
    @ViewBuilder private func envelopeFooter(_ parts: EnvelopeParts, chrome: FirstLayerChrome) -> some View {
        let session = parts.session
        let layer = session.screen.firstLayer
        VStack(spacing: theme.spacing.sm + theme.spacing.xs) {
            parts.failure
            let surface: EnvelopeParts.ActionSurface = session.screen.surface == .notice ? .notice : .firstLayer
            ForEach(layer?.lead ?? []) { parts.action($0, settings: false, on: surface) }
            EqualDecisionLayout { ForEach(layer?.decisions ?? []) { parts.action($0, settings: false, on: surface) } }
        }
        .padding(.horizontal, theme.spacing.lg)
        .padding(.top, theme.spacing.sm + theme.spacing.xs).padding(.bottom, theme.spacing.sm)
        .frame(maxWidth: contentWidth).frame(maxWidth: .infinity)
        .background {
            switch theme.firstLayerFooterFill(chrome, dark: scheme == .dark) {
            case .bar: Rectangle().fill(.bar).ignoresSafeArea()
            case .canvas: theme.colors.canvas.color.ignoresSafeArea()
            }
        }
        .disabled(session.busy)
        .accessibilityElement(children: .contain).accessibilityIdentifier("inth.footer")
        .modifier(ConsentTagAboveFooter(id: "inth.first-layer.branding"))
    }

}

/// The IAB TCF disclosure, in the web prompt's order: what partners do with the partner count,
/// the purposes and stacks they use, then legitimate interest, scope and withdrawal. Its own view,
/// so a first layer outside IAB mode never builds these types.
private struct IABDisclosure: View {
    let content: IABFirstLayerContent
    var centered = false
    @Environment(\.consentTheme) private var theme

    var body: some View {
        let alignment: HorizontalAlignment = centered ? .center : .leading
        VStack(alignment: alignment, spacing: 12) {
            Text(content.description).font(theme.font(.subheadline)).foregroundStyle(theme.colors.textMuted.color)
                .multilineTextAlignment(centered ? .center : .leading)
                .accessibilityIdentifier("inth.first-layer.description")
            VStack(alignment: .leading, spacing: 8) {
                ForEach(Array(content.summary.enumerated()), id: \.offset) { index, line in
                    HStack(alignment: .firstTextBaseline, spacing: 10) {
                        Circle().fill(theme.colors.primary.color).frame(width: 6, height: 6).accessibilityHidden(true)
                        Text(line).font(theme.font(.subheadline)).foregroundStyle(theme.colors.text.color)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    .accessibilityElement(children: .combine)
                    .accessibilityIdentifier(content.moreItems != nil && index == content.summary.count - 1
                        ? "inth.first-layer.summary.more" : "inth.first-layer.summary.item.\(index)")
                }
            }
            .padding(14).frame(maxWidth: .infinity, alignment: .leading)
            .background(theme.colors.text.color.opacity(0.05), in: RoundedRectangle(cornerRadius: theme.radius.resolvedSm, style: .continuous))
            .accessibilityIdentifier("inth.first-layer.summary")
            VStack(alignment: alignment, spacing: 8) {
                Text(content.legitimateInterestNotice).accessibilityIdentifier("inth.first-layer.legitimate-interest")
                Text(content.scope).accessibilityIdentifier("inth.first-layer.scope")
                Text(content.withdraw).accessibilityIdentifier("inth.first-layer.withdraw")
            }
            .font(theme.font(.footnote)).foregroundStyle(theme.colors.textMuted.color)
            .multilineTextAlignment(centered ? .center : .leading)
        }
        .frame(maxWidth: .infinity, alignment: centered ? .center : .leading)
        .accessibilityElement(children: .contain).accessibilityIdentifier("inth.first-layer.iab")
    }
}

/// A short status line with a tinted background, such as the opt-out confirmation's status.
private struct InfoCallout<Content: View>: View {
    @ViewBuilder let content: Content
    @Environment(\.consentTheme) private var theme
    var body: some View {
        content.font(theme.font(.subheadline)).foregroundStyle(StatusColors.info).padding(12)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(StatusColors.infoBackground, in: RoundedRectangle(cornerRadius: theme.radius.resolvedSm, style: .continuous))
    }
}

private struct Hairline: View {
    @Environment(\.consentTheme) private var theme
    // The scale of the screen this view is on, not `UIScreen.main`, which iOS 26
    // deprecates and which reports the wrong screen on an external display.
    @Environment(\.displayScale) private var displayScale
    var body: some View { Rectangle().fill(theme.colors.text.color.opacity(0.1)).frame(height: 1 / displayScale) }
}

/// The Consent-by credit: a pill of its own, as the web's `.tag`, never a line inside the
/// screen. It reads the securing provider's name to VoiceOver and opens its site. The 26pt pill
/// keeps a 44pt hit area.
struct ConsentTag: View {
    var id = "inth.first-layer.branding"
    /// Space the pill takes above the footer: its height and the 8pt gap under it.
    static let clearance: CGFloat = height + gap
    static let height: CGFloat = 26
    static let gap: CGFloat = 8
    /// The transparent band above and below the pill that makes its hit area 44pt tall.
    static let hitInset: CGFloat = (44 - height) / 2
    @Environment(\.consentTheme) private var theme
    @Environment(\.consentCopy) private var copy
    @Environment(\.colorScheme) private var scheme

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: 8, style: .continuous)
        Link(destination: theme.branding.site) {
            HStack(spacing: 6) {
                Text(copy.securedBy)
                ConsentProviderMark(branding: theme.branding).fill(style: FillStyle(eoFill: true))
                    .foregroundStyle(theme.colors.text.color)
                    .frame(width: 15 * 88 / 90, height: 15)
            }
            .font(theme.font(.caption2)).foregroundStyle(theme.colors.textMuted.color).lineLimit(1)
            .padding(.horizontal, 10).frame(minHeight: Self.height)
            .background(theme.colors.surface.color, in: shape)
            .overlay(shape.strokeBorder(theme.colors.text.color.opacity(scheme == .dark ? 0.24 : 0.16)))
            .shadow(color: .black.opacity(scheme == .dark ? 0 : 0.1), radius: 1, y: 1)
            .padding(.vertical, Self.hitInset)
            .contentShape(Rectangle())
            // The link names itself below; its parts are not read on their own.
            .accessibilityHidden(true)
        }
        .buttonStyle(.plain)
        .accessibilityLabel("\(copy.securedBy) \(theme.branding.name)")
        .accessibilityIdentifier(id)
    }
}

/// The pill floats 8pt above the top edge of a sticky footer, at its end side (the trailing edge,
/// which mirrors in a right-to-left layout). Branding `none` hides it.
private struct ConsentTagAboveFooter: ViewModifier {
    let id: String
    @Environment(\.consentTheme) private var theme
    func body(content: Content) -> some View {
        content.overlay(alignment: .topTrailing) {
            if theme.showsBranding {
                ConsentTag(id: id)
                    .padding(.horizontal, theme.spacing.lg)
                    .frame(maxWidth: contentWidth, alignment: .trailing).frame(maxWidth: .infinity, alignment: .trailing)
                    // From the footer's top edge, up by the pill, its lower hit band and the gap,
                    // so the pill's bottom edge sits `gap` above the footer. Offset moves the hit
                    // area with it.
                    .offset(y: -(ConsentTag.hitInset + ConsentTag.height + ConsentTag.gap))
            }
        }
    }
}

/// The first layer's close button: an icon-only × at the top end of the page. It sends the site's
/// Close where the envelope offers it, else closes the page and records nothing. A blocking
/// first layer never draws it.
private struct FirstLayerCloseButton: View {
    /// The room the title leaves at its trailing end for the ×.
    static let room: CGFloat = 40
    @ObservedObject var presenter: ConsentPresenter
    @ObservedObject var session: ConsentEnvelopeSession
    @Environment(\.consentTheme) private var theme
    private var label: String {
        if case let .control(control) = session.screen.firstLayerClose, !session.screen.label(control).isEmpty {
            return session.screen.label(control)
        }
        let words = session.screen.string("dialog.close")
        return words.isEmpty ? presenter.iabCopy.appClose : words
    }
    var body: some View {
        Button { presenter.requestClose() } label: {
            Image(systemName: "xmark").font(.system(size: 15, weight: .semibold)).foregroundStyle(theme.colors.textMuted.color)
                .frame(width: 32, height: 32)
                .background(theme.colors.text.color.opacity(0.06), in: Circle())
                .frame(width: 44, height: 44).contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .disabled(session.busy)
        .accessibilityLabel(label)
        .accessibilityIdentifier("inth.first-layer.close")
    }
}

/// Sections sit 24pt apart where the platform lets a list say so; iOS 16 keeps its default.
private struct SectionSpacing: ViewModifier {
    @Environment(\.consentTheme) private var theme
    func body(content: Content) -> some View {
        if #available(iOS 17, *) { content.listSectionSpacing(theme.spacing.lg) } else { content }
    }
}

/// The introduction starts close under the bar; a grouped list otherwise opens with a section's gap.
private struct ListTopMargin: ViewModifier {
    func body(content: Content) -> some View {
        if #available(iOS 17, *) { content.contentMargins(.top, 8, for: .scrollContent) } else { content }
    }
}

/// Unboxed rows meet the card grid. On iOS 26 the section must extend past the
/// text, or the inset-grouped corner mask clips the first and last lines.
private struct PreferencesUnboxedSection: ViewModifier {
    let top: CGFloat
    let bottom: CGFloat
    func body(content: Content) -> some View {
        let section = content.listRowBackground(Color.clear)
            .listRowSeparator(.hidden).listSectionSeparator(.hidden)
        if #available(iOS 26, *) {
            section.listSectionMargins(.horizontal, 0)
                .listRowInsets(EdgeInsets(top: top, leading: 16, bottom: bottom, trailing: 16))
        } else {
            section.listRowInsets(EdgeInsets(top: top, leading: 0, bottom: bottom, trailing: 0))
        }
    }
}

/// Standing settings in the platform's own voice: an inset grouped list on the canvas.
private struct PreferencesList: View {
    @ObservedObject var presenter: ConsentPresenter
    let privacyPolicyURL: URL
    /// The IAB banner folded open: the first layer's title stays at the top instead of a bar title.
    var keepsTitle = false
    @Environment(\.consentTheme) private var theme
    @Environment(\.dynamicTypeSize) private var typeSize
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    private var surface: Color { theme.colors.surface.color }
    @AccessibilityFocusState private var introFocused: Bool
    @State private var arrived = false
    @Environment(\.openURL) private var openURL

    var body: some View {
        if let envelope = presenter.envelope { envelopeList(EnvelopeParts(session: envelope, theme: theme, privacyPolicyURL: privacyPolicyURL, openURL: openURL)) }
    }

    /// Contract-2 settings in the same list: the introduction, the purpose switches with their
    /// nested operation, separate and joint-consent rows, the objection switches, the right links,
    /// the notice at collection and the signal status, then the policy link. Reject and accept
    /// sit in the footer row over Save.
    @ViewBuilder private func envelopeList(_ parts: EnvelopeParts) -> some View {
        let session = parts.session
        let screen = session.screen
        List {
            Section {
                VStack(alignment: .leading, spacing: 8) {
                    if keepsTitle {
                        Text(screen.string("firstLayer.title"))
                            .font(theme.firstLayerHeadlineFont).foregroundStyle((theme.slot(.consentBannerTitle).color ?? theme.colors.text).color)
                            .accessibilityAddTraits(.isHeader).accessibilityIdentifier("inth.prefs.title")
                            .padding(.bottom, 4)
                    }
                    Text(screen.string("dialog.intro")).accessibilityFocused($introFocused)
                        .font(theme.font(.subheadline)).foregroundStyle(theme.colors.textMuted.color)
                }
            }.modifier(PreferencesUnboxedSection(top: 0, bottom: 4))
            if !screen.settingsRows.isEmpty {
                Section { ForEach(screen.settingsRows) { parts.row($0, surface: .settings) } }.listRowBackground(surface)
            }
            if !screen.settingsLinks.isEmpty {
                Section { ForEach(screen.settingsLinks) { parts.settingsLink($0) } }.listRowBackground(surface)
            }
            Section { PrivacyLink(url: parts.policyURL, label: screen.string("link.privacy-policy")) }.listRowBackground(surface)
        }
        .modifier(EnvelopeVisibility(session: session, surface: .settings))
        .onAppear {
            guard !arrived else { return }
            arrived = true
            introFocused = true
        }
        .listStyle(.insetGrouped).scrollContentBackground(.hidden).modifier(SectionSpacing()).modifier(ListTopMargin())
        .foregroundStyle(theme.colors.text.color)
        .navigationTitle(keepsTitle ? "" : screen.string("dialog.title")).navigationBarTitleDisplayMode(.inline)
        .accessibilityIdentifier("inth.prefs")
        .safeAreaInset(edge: .bottom, spacing: 0) {
            VStack(spacing: theme.spacing.sm) {
                parts.failure
                EqualDecisionLayout {
                    ForEach(screen.decisions) { control in
                        // The same look as on the first layer, so the pair reads as the same choice.
                        Button(screen.label(control)) { session.press(control, source: .dialog) }
                            .buttonStyle(ConsentButtonStyle(variant: .decision, settings: true, look: theme.policyLook(for: control.kind)))
                            .accessibilityIdentifier(EnvelopeParts.actionID(control.kind, on: .settings))
                    }
                }
                Button(screen.string("control.save")) { session.save() }
                    .buttonStyle(ConsentButtonStyle(variant: .accent, settings: true)).accessibilityIdentifier("inth.prefs.save")
            }
            .disabled(session.busy)
            .padding(.horizontal, theme.spacing.md).padding(.top, theme.spacing.sm + theme.spacing.xs).padding(.bottom, theme.spacing.sm)
            .frame(maxWidth: contentWidth).frame(maxWidth: .infinity)
            .background { theme.colors.canvas.color.ignoresSafeArea() }
            .overlay(alignment: .top) { Hairline() }
            .accessibilityElement(children: .contain).accessibilityIdentifier("inth.footer")
            .modifier(ConsentTagAboveFooter(id: "inth.prefs.branding"))
        }
    }

}

/// A title, its one-line description, and an optional footnote; the label half of every row.
private struct RowLabel: View {
    let title: String
    var description: String? = nil
    var note: String? = nil
    @Environment(\.consentTheme) private var theme
    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(title).font(theme.font(.subheadline, weight: .medium)).foregroundStyle(theme.colors.text.color)
            if let description, !description.isEmpty { Text(description).font(theme.font(.footnote)).foregroundStyle(theme.colors.textMuted.color) }
            if let note { Text(note).font(theme.font(.caption)).foregroundStyle(theme.colors.textMuted.color) }
        }.fixedSize(horizontal: false, vertical: true)
    }
}

/// The native switch handles its thumb and accessibility action; its label shares the tap target.
private struct ConsentToggle<Label: View>: View {
    @Binding var isOn: Bool
    let label: Label
    @Environment(\.consentTheme) private var theme
    init(isOn: Binding<Bool>, @ViewBuilder label: () -> Label) {
        self._isOn = isOn
        self.label = label()
    }
    var body: some View {
        Toggle(isOn: $isOn) {
            label.frame(minHeight: 44).contentShape(Rectangle())
                .onTapGesture { isOn.toggle() }
        }.frame(minHeight: 44).tint(theme.colors.primary.color)
    }
}
private extension ConsentToggle where Label == Text {
    init(_ title: String, isOn: Binding<Bool>) {
        self.init(isOn: isOn) { Text(title) }
    }
}

private extension View {
    @ViewBuilder func inthClearPresentationBackground() -> some View {
        if #available(iOS 16.4, *) {
            presentationBackground(.clear)
        } else {
            self
        }
    }

    @ViewBuilder func inthScrollBounceBasedOnSize() -> some View {
        if #available(iOS 16.4, *) {
            scrollBounceBehavior(.basedOnSize)
        } else {
            self
        }
    }
}
#endif
