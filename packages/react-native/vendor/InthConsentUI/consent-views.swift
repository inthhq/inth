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
    @Environment(\.colorScheme) private var scheme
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
        let neutralBorder = theme.borderColor(dark: scheme == .dark, fallback: theme.colors.text.color.opacity(0.18))
        configuration.label.font(theme.font(.body, weight: .semibold, slot: variant.slot))
            .multilineTextAlignment(.center).padding(EdgeInsets(top: compact ? 11 : 14, leading: 16, bottom: compact ? 11 : 14, trailing: 16))
            .frame(maxWidth: .infinity, minHeight: compact ? 46 : 52)
            .foregroundStyle(foreground)
            .background(background, in: shape)
            // One overlay: the stroke fills the bounds whatever the alignment, and the spinner sits above it.
            .overlay(alignment: .leading) {
                if let look, look.mode == .outlined {
                    shape.strokeBorder(look.tone == .primary ? theme.colors.primary.color : neutralBorder)
                } else if look == nil, variant == .quiet, !tonal || slot?.backgroundColor != nil {
                    shape.strokeBorder(neutralBorder)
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
    var fullWidth = false
    @Environment(\.consentTheme) private var theme
    @Environment(\.isEnabled) private var isEnabled
    func makeBody(configuration: Configuration) -> some View {
        configuration.label.font(theme.font(style, weight: weight)).foregroundStyle(color ?? theme.colors.primary.color)
            .multilineTextAlignment(fullWidth ? .center : .leading)
            .frame(maxWidth: fullWidth ? .infinity : nil, minHeight: 44).contentShape(Rectangle())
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
///   - onNoticeFrameChange: Optional bounds of the notice or first-layer card, for UIKit hosts that pass touches through outside it.
public extension View {
    @MainActor
    func inth(presenter: ConsentPresenter, privacyPolicyURL: URL, theme: ConsentTheme? = nil,
        onNoticeFrameChange: ((CGRect) -> Void)? = nil) -> some View {
        let host = theme ?? ConsentTheme.resolved()
        presenter.presentation = host.presentation
        return modifier(ConsentPresentationModifier(presenter: presenter, privacyPolicyURL: privacyPolicyURL,
            explicitTheme: theme, onNoticeFrameChange: onNoticeFrameChange))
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
    @ObservedObject private var runtimeTheme = ConsentThemeRuntime.shared
    let privacyPolicyURL: URL
    /// Explicit theme passed to `.inth(..., theme:)`, or `nil` to follow ``ConsentTheme/resolved(bundle:)``.
    let explicitTheme: ConsentTheme?
    let onNoticeFrameChange: ((CGRect) -> Void)?
    private var host: ConsentTheme { explicitTheme ?? ConsentTheme.resolved() }
    private var stock: ConsentTheme { host.withSystemAppearance(tint: .appAccent()).withReadableDecisions() }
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
                    Group {
                        if presenter.presentation == .card {
                            // The app stays usable behind a notice's card: a notice never blocks.
                            FirstLayerCard(presenter: presenter, privacyPolicyURL: privacyPolicyURL, onFrameChange: onNoticeFrameChange)
                        } else {
                            ZStack {
                                theme.colors.canvas.color.ignoresSafeArea()
                                FirstLayer(presenter: presenter, privacyPolicyURL: privacyPolicyURL)
                            }
                            .background(NoticeBoundsReporter(onChange: onNoticeFrameChange))
                            .accessibilityAddTraits(.isModal)
                            .accessibilityAction(.escape) { if !presenter.pending { presenter.requestClose() } }
                        }
                    }
                    .tint(theme.colors.primary.color)
                    .accessibilityIdentifier("inth.notice")
                    .environment(\.consentTheme, theme).environment(\.iabCopy, presenter.iabCopy).environment(\.consentCopy, presenter.copy)
                }
            }
            .overlay {
                // The card the app chose, over the app: not a presentation of its own, so a
                // first layer that does not block leaves the app usable around it.
                if let session = session(.card).wrappedValue {
                    FirstLayerCard(presenter: presenter, privacyPolicyURL: privacyPolicyURL, onFrameChange: onNoticeFrameChange).id(session.id)
                        .onAppear { appeared(session.id, .card) }
                        .onDisappear { dismissed(.card) }
                        .tint(theme.colors.primary.color)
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
            .onChange(of: runtimeTheme.version) { _ in
                if explicitTheme == nil { presenter.presentation = host.presentation }
            }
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
    static let image: UIImage? = Data(base64Encoded: "iVBORw0KGgoAAAANSUhEUgAAAFoAAAAqCAYAAAAzikzDAAAJOUlEQVR4nORbC1AV1xn+FjGJSKggJiZqfWFJNanxEaWokcRXnaZN2sRJ1dQUAiI1TWto6kzNgzRNO23a1MlTUdHqoMTEUcxzVAxoQHxjMlGJEQ2IL1CRRwgqnHxn1727e7nA7uXmcid+DNxz/nN22fPtOf/5H+cGo71IENHohLuh8FdgHD/74vuBoxzPFv4WsLwVS5UTaAcUeIM54iY0Ip5Xx7MWjWsDO0l6OqqwBm8r9XAIZ0TPFrfxnz3Nq2biWoVADce/jKUXka5U2r3MPtFJ4iX2/nNLzV0643CPG1ETEYJL/GzsFsJH8jNOXIDYUYI4+Ae1/E0l2el2OrdNdLzog87IZmmYexMJLZo5CtV/vBcD+0WiFzoY//gA2xdkc5/wJwSyqE4S2lInwa01IlmM5I0+Yqm7Wdw5CKWrE3H6oREYhQBC1m5uy/6Ggt8gnPtUvJiC5UpFy91aQpKIZWu+u3j6XdhGkkezeD0CC6LTHJxtErgZHQGBL9GAGKxUznlq9jyjHxNRJPkDs0hRcG5DCsp+OZRmXABifymKSfJt6CgoiMIN2MTSCE/NQfAszeTfH+hVbnQlZf9EPUm+EwGK5QU4jY7HcNVo8IDmRM8WqXw7hu4VqNuzAKJXOHojgJFdhBAEAqRllihi3MVWohOF1G8vmEVLZmH34FswEAGMK41oKL2AIQgUKFiMNGHhNsitgyS5i16NHYgdiWP9ZpeitgHILabvW+HsupxiHORHV3d5MEf31GTgyYkcqBc+MCcY0n4B3OvU91XwE5zCo5ZncZWkvawgydRWvzbJf+rim8sc0H+B3V9pBH34BDDxx/auXZ6Pi57k86cAf39AK989CHhoMWd/E2xhKEeemwrQ8cLlRqDPfOBMDeyjCc/JR9OrxozubCEZU4fgE+rlPvATfpuhkSwhyVi5w/61mw9Z7XwdfSKM8v3cxtfN4TBtWNrDOOqPr5IsIa8J6wJnkMG1ZPEzvWpWHTPM/TIT/WcqPf8e8M4+q+x2m35mTQOqztfhDk9tr+cCdQ1GnVYT1qe0TvaIHwJ5DDSEm7bWnMPAkbNwjiZM14sa0dJuhrHhde+KXfxHfpnN60hw2rtW2Xgu89RJti7Hur043FLbZ+XA5IWa7tfxc76S9x+nt+XBg7iLAd6tTwI33mDI9nKVPfAGvMV9eiHo6t97zK0zRtF79wP2cBAzl1llg24CNs4FOgXZuwdVzDettReUaLrfTPakwcBHT1jJVklOtaqITxmBnvA/67WOoCCCdrVqDenDsTgic+PQD98xGGnD1FeAhiuGLDIU2PQnZ/qw8FjbG7bU/ZLsalPYJy5aI5vOGGIHaCSHmoIKh04B9/Cai44jz25QMFR+BF2tWPb36J7fbbxA6k25pCtrDZmcXdLS6Nfd/n1OVuFE/WVE2emrkv0ydbpp/kuy5aa3eZ6V5MP0Mcf/Bzj/NXwBda/TiBYI06U0NznXDPfb12A8Ar96kzPGzWHOfAwY6TAJtrIQx5z031tKM48O8gUTgaP7AyHXGfVjldoLqaiFbyC01J4+o10a8bpOOA8HeJGhpzi+/bV77PWft1Y1x6z3oK374HA4BsOiNjW5gSLq3XH/tpKto+y8NpNPXYTvoGhxem07EAzwKa4G2w8v9djT2Vo57wiXWh3TieNb7r8oD3hlq1U2i1GBv06FV6BV4VW+spGrSnjI/8jV5o0H2SqE5mnrpLreLzcn21pSLjmzTZqymp7Y+577bqaTPHeNVSbNuKWz4BVoERwjMZFwiKgewDbayRFdm7f15cjz6QH2jYDvoKgpLxfR5iRjWP0l2DJo5IO9k0xTzDQLntkI/GGNdcZIY1+6v00mmTTj1v/enqfmCSsKcBwOMYCv5ZO/qCk4F86Rhs9PGvVe3WgSzteez0dQXR1dRxebW744g5N27yK9rawk65J7LZe2+FKNWKkLpYVRbdrtpdclzbjwdgQ21zsMi/bupnl8N4cZMmn1jKG+HveSlexb2Xf7U9qL8QFUh0q3Og6YW+i6OtrNmTvE/+OtebEsbo4PLqJr9Cpw3JTckWbce487M+M8QPCeNkNOQE+Su50zuXe4ITtTDYwlycVntMkgyS4qM9rlC5EzO7q9hq6AGlzQiA6GZYt6ey/C4RCPMIu4KsFK9oYizTMzI+NRNfzaLuQcUsOiYXb69gjVZqf5xUqSY/+lkaxDki0tDneyparxmmzBHwV5sqgR/aYibWdXWKeqHsMqauAwKkx3enTrm5uM7c7wQd58ab69tJXcrKVDEmXSt+VV2kwu8XD0Rao3SfYu03qW3mo+ye7v3QrMQ7qiGhqGKSew1tzjkWX4DF4gYQzwxozmcknwc/fBJ9hy0J61MYUxjSG3GnXp9kuSv2xlCkmyJzK+sdNEdvdQLyeIgiy9aBDdiFXmPpsOIpYPVgovkEJb+uVpRn0sneQVv4NPQPe9obJOix+0hQMnDOtH7hOS5OPn2r6OoVeV7IKjhqzI+RFHOZNdRFvN89niNf6dq1fv7I2P9z9jjew5wf5SzXy73YdnmFbvxK6ZGfYP7tzB/x1DN/utPVbLxw5kpufhkcDpai0m7RDPU22k6RV3oiOpQkoodVmadI9z6LlNQICAMy2Xg45DYOM0LqE/ViiuV2t1t+XpSAXPmkULNmDCxgPYjQBB4VHcgkCHwDwzyRLN4xrpykJ2LDSL7n8dg7Ycwj50MLiEL9RdDvDz2ALZWKJkuYtbOqkkjTQjUKig26SFGL5oW/OzeP5EZiGca0r/oow+SbynBs9EL1YYi0OzmFpKJsZMW4wcxkLq0AHI3IkrCFzI4Orkqz5JM7QeFEwWP+VSkPG4cLeLKhLH4sCr0xFDlzoUfkJwCsobmzr+HLYHlHEKTEKGUtxSh7ajrwliAJfDBpaap/QFan7UE0WJY9Q49BBmj30ZYLSAse/ywWkBSXIO08MPt3RcV4e9MPc00YVzmqlKpLTWjZnr8ogQnO0fiVqGUG2eCbKHfV/h+qOViEFg4VkaDy/Y6egsn5AshnIWS/Pv17hWIdTjDav4+TcnX4nz9utvveiyM52KJN4hoI/z+gwCjEViiRqqyFCcnMJT0f4M2Wwhdfd4PojMFsovdHbMVxt8jyMc01aOZwc3us0k13YyxBO+BQAA//9vluXsAAAABklEQVQDAF3FtP+1ymyLAAAAAElFTkSuQmCC").flatMap { UIImage(data: $0, scale: 3) }
}

/// The choicemark (https://choicemark.org), the neutral Privacy Choices icon, from the same path
/// as the web's `PRIVACY_CHOICES_ICON` on its 24 by 24 grid. It fills with the foreground style, so
/// it takes the link's text color.
struct Choicemark: Shape {
    private static let polygons: [[(x: CGFloat, y: CGFloat)]] = [
        [(8.66, 4.56), (3, 8.8), (3, 15.2), (8.66, 19.44), (11.3, 15.92), (7.4, 13), (7.4, 11), (11.3, 8.08)],
        [(15.34, 4.56), (21, 8.8), (21, 15.2), (15.34, 19.44), (12.7, 15.92), (16.6, 13), (16.6, 11), (12.7, 8.08)],
    ]

    func path(in rect: CGRect) -> Path {
        let scale = min(rect.width, rect.height) / 24
        var path = Path()
        for polygon in Self.polygons {
            path.addLines(polygon.map { CGPoint(x: rect.minX + $0.x * scale, y: rect.minY + $0.y * scale) })
            path.closeSubpath()
        }
        return path
    }
}

/// The "Your Privacy Choices" row for the app's own settings list. Port of the web
/// `PrivacyChoicesLink`. The stock screens draw no Privacy Choices link over the app: this row is
/// where it lives.
///
/// The policies session decides it: the right carrying the California privacy options icon names
/// it and shows the CPPA icon after it; a link without rights uses `settingsLink.label` and
/// the choicemark leads it. A tap opens privacy settings, where the rights are. It shows nothing without
/// a session, or when settings would hold no right, switch or decision.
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
                // A settings row: the title with its icon (the choicemark before it, California's
                // opt-out icon after it), and the whole row tappable.
                HStack(spacing: 8) {
                    ForEach(link.parts, id: \.self) { part in
                        switch part {
                        case .label: Text(link.label)
                        // Decorative beside the visible title, so VoiceOver reads the title alone.
                        // California's opt-out icon where a right asks for it; the choicemark everywhere else.
                        case .icon:
                            if !link.icon {
                                Choicemark().frame(width: 18, height: 18)
                                    .accessibilityHidden(true).accessibilityIdentifier("inth.privacy-choices-link.choicemark")
                            } else if let image = OptOutIcon.image {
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
        .overlay(shape.strokeBorder(theme.borderColor(dark: scheme == .dark, fallback: scheme == .dark ? Color.white.opacity(0.09) : Color.black.opacity(0.05))))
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
                Button(screen.string("control.opt-back-in")) { session.optBackIn(control, right: right) }
                    .buttonStyle(TextLinkStyle()).disabled(session.busy).accessibilityIdentifier("inth.prefs.right.\(right).optBackIn")
            }
            if exercised, !held, let confirming {
                status(screen.string("confirm.opt-back-in"))
                EqualDecisionLayout {
                    Button(screen.string("control.cancel")) { session.cancelOptBackIn(confirming) }
                        .buttonStyle(ConsentButtonStyle(variant: .quiet, settings: true))
                        .accessibilityIdentifier("inth.prefs.right.\(right).optBackIn.dismiss")
                    Button(screen.string("confirm.opt-back-in.yes")) { session.confirmOptBackIn(confirming) }
                        .buttonStyle(ConsentButtonStyle(variant: .accent, settings: true))
                        .accessibilityIdentifier("inth.prefs.right.\(right).optBackIn.confirm")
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
            Button(screen.label(control)) { decide(control, .banner) }
                .buttonStyle(ConsentButtonStyle(variant: .decision, settings: settings, look: theme.policyLook(for: control.kind)))
                .accessibilityIdentifier(Self.actionID(control.kind, on: surface))
        }
    }

    /// First-layer footer actions: a notice places Customize as a text link beside OK (stacking
    /// at accessibility text sizes or narrow widths), matching web, RN and NitroUI; a choice puts
    /// Reject all beside Accept all with Customize below them, as the web banner does on a phone.
    @ViewBuilder func firstLayerActions(
        _ layer: ConsentEnvelopeScreen.FirstLayer?,
        surface: ActionSurface,
        spacing: CGFloat,
        stacked: Bool
    ) -> some View {
        if surface == .notice {
            NoticeActionLayout(spacing: spacing, stacked: stacked) {
                ForEach(layer?.lead ?? []) { control in
                    Button(screen.label(control)) { session.openSettings() }
                        .buttonStyle(TextLinkStyle(
                            style: .body,
                            weight: .semibold,
                            color: theme.slot(.buttonSecondary).color?.color,
                            fullWidth: true
                        ))
                        .accessibilityIdentifier(Self.actionID(control.kind, on: surface))
                }
                ForEach(layer?.decisions ?? []) { action($0, settings: false, on: surface) }
            }
        } else {
            EqualDecisionLayout(spacing: spacing, stacked: stacked) {
                ForEach(layer?.decisions ?? []) { action($0, settings: false, on: surface) }
            }
            ForEach(layer?.lead ?? []) { action($0, settings: false, on: surface) }
        }
    }

    /// The presenter drawing these parts. Its ``ConsentPresenter/decide(_:source:)`` saves a TCF
    /// decision through the core; without one a decision goes straight to the session.
    var presenter: ConsentPresenter? = nil

    private func decide(_ control: ConsentEnvelopeScreen.Control, _ source: ConsentEnvelopeSource) {
        if let presenter { presenter.decide(control, source: source) } else { session.press(control, source: source) }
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

/// The pages settings lead to under a TCF second layer.
private enum Destination: Hashable { case vendors(Int?), vendor(Int), providers, customVendors(Int?), customVendor(String) }

private struct NavigatingConsentScreen: View {
    @ObservedObject var presenter: ConsentPresenter
    let privacyPolicyURL: URL
    @State private var path: [Destination] = []
    @Environment(\.consentTheme) private var theme
    @Environment(\.dynamicTypeSize) private var typeSize
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    var body: some View {
        NavigationStack(path: $path) {
            ZStack {
                theme.colors.canvas.color.ignoresSafeArea()
                let arrival = SettingsArrival.from(firstLayer: presenter.returnsToFirstLayer || !presenter.preferences,
                    reduceMotion: reduceMotion)
                if presenter.preferences {
                    PreferencesList(presenter: presenter, privacyPolicyURL: privacyPolicyURL, keepsTitle: arrival.keepsTitle, path: $path)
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
                    if let envelope = presenter.envelope,
                       theme.placesSaveInNavigationBar(isAccessibilitySize: typeSize.isAccessibilitySize) {
                        ToolbarItem(placement: .confirmationAction) {
                            let saveBusy = presenter.iabSettings != nil && presenter.draft.savingAction == .save
                            let screenLanguage = envelope.screen.wording.language
                            let barLabel = IABCopy.forLanguage(screenLanguage.isEmpty ? presenter.draft.language : screenLanguage).appSave
                            Button { presenter.saveSettings() } label: {
                                if saveBusy {
                                    ProgressView().accessibilityIdentifier("inth.status.progress")
                                } else {
                                    Text(barLabel).fontWeight(.semibold)
                                }
                            }
                            .disabled(presenter.pending)
                            .accessibilityIdentifier("inth.prefs.save")
                        }
                    }
                }
            }
            .toolbarBackground(theme.colors.canvas.color, for: .navigationBar)
            .toolbarBackground(.visible, for: .navigationBar)
            .navigationDestination(for: Destination.self) { destination in
                Group {
                    switch destination {
                    case let .vendors(purpose): VendorList(presenter: presenter, purpose: purpose)
                    case let .vendor(id): VendorDetails(presenter: presenter, id: id)
                    case .providers: ProviderList(presenter: presenter)
                    case let .customVendors(purpose): CustomVendorList(presenter: presenter, purpose: purpose)
                    case let .customVendor(id): CustomVendorDetails(presenter: presenter, id: id)
                    }
                }
                .background(theme.colors.canvas.color.ignoresSafeArea())
                .toolbarBackground(theme.colors.canvas.color, for: .navigationBar)
                .toolbarBackground(.visible, for: .navigationBar)
            }
        }
        // The first layer's partner count opens settings on the vendor list.
        .onAppear(perform: openRequestedPartners)
        .onChange(of: presenter.partnersRequested) { _ in openRequestedPartners() }
        .onChange(of: presenter.preferences) { open in if !open { path = [] } }
    }

    private func openRequestedPartners() {
        guard presenter.partnersRequested, presenter.preferences, presenter.iabSettings != nil else { return }
        presenter.partnersRequested = false
        path = [.vendors(nil)]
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
    /// The partner count opens the vendor list where settings can show it.
    private var partners: (() -> Void)? { presenter.iabSettings == nil ? nil : { presenter.openPartners() } }

    var body: some View {
        if let envelope = presenter.envelope { envelopeLayer(EnvelopeParts(session: envelope, theme: theme, privacyPolicyURL: privacyPolicyURL, openURL: openURL, presenter: presenter)) }
    }

    private func headlineFont(_ chrome: FirstLayerChrome) -> Font {
        chrome == .system ? theme.typography.headlineFont.font(.largeTitle, weight: .bold, size: theme.slot(.consentBannerTitle).fontSize ?? theme.typography.fontSize.lg)
            : theme.firstLayerHeadlineFont
    }

    /// A contract-2 choice on a full page: the brand, the title and text from the session's
    /// wording, the first layer's switches and links under them, and the sticky footer with
    /// Reject all beside Accept all over Customize. The close button sits at the top end when the
    /// policy does not block the app (``ConsentEnvelopeScreen/firstLayerClose``).
    @ViewBuilder private func envelopeLayer(_ parts: EnvelopeParts) -> some View {
        let session = parts.session
        let screen = session.screen
        let chrome = theme.firstLayerChrome
        // Centred under every appearance, as on Android.
        let centered = true
        let close = screen.firstLayerClose
        let identity = ResolvedIdentity.resolve(theme.brand, provider: theme.identityMark, placeholder: presenter.copy.brandPlaceholder,
            appIdentity: chrome != .standard)
        let showsLogo = !theme.brand.isHidden && identity.hasLogo
        let topPadding = FirstLayerLayout.topPadding(centered: centered, compactVertical: heightClass == .compact, spacing: theme.spacing)
        let headlineClearance = FirstLayerLayout.headlineCloseClearance(
            hasClose: close != .none,
            showsLogo: showsLogo,
            topPadding: topPadding,
            spacing: theme.spacing
        )
        ScrollView {
            VStack(alignment: centered ? .center : .leading, spacing: theme.spacing.md + theme.spacing.xs) {
                // Under branding `none` with no app mark or icon there is no logo to show.
                if showsLogo {
                    IdentityHeader(identity: identity, centered: centered)
                        .accessibilitySortPriority(4)
                }
                let headline = Text(screen.string("firstLayer.title")).font(headlineFont(chrome))
                    .foregroundStyle((theme.slot(.consentBannerTitle).color ?? theme.colors.text).color).multilineTextAlignment(centered ? .center : .leading)
                    .padding(centered ? .horizontal : .trailing, headlineClearance)
                    .accessibilityAddTraits(.isHeader).accessibilityIdentifier("inth.first-layer.title").accessibilityFocused($titleFocused)
                    .accessibilitySortPriority(3)
                if centered { headline } else { BalancedTextLayout { headline }.accessibilitySortPriority(3) }
                Text(screen.string("firstLayer.body")).font(theme.font(.body, slot: .consentBannerDescription))
                    .foregroundStyle((theme.slot(.consentBannerDescription).color ?? (centered ? theme.colors.textMuted : theme.colors.text)).color)
                    .multilineTextAlignment(centered ? .center : .leading)
                    .frame(maxWidth: .infinity, alignment: centered ? .center : .leading)
                    .modifier(EnvelopeVisibility(session: session, surface: .firstLayer))
                    .accessibilityIdentifier("inth.first-layer.body")
                    .accessibilitySortPriority(1)
                // TCF asks for its disclosure on the first layer, before any choice is saved.
                if let content = presenter.iabFirstLayer { IABDisclosure(content: content, centered: centered, openPartners: partners).accessibilitySortPriority(1) }
                if let layer = screen.firstLayer {
                    ForEach(layer.objections) { parts.row($0, surface: .firstLayer).accessibilitySortPriority(1) }
                    VStack(alignment: .leading, spacing: 0) { ForEach(layer.links) { parts.link($0, source: .banner, surface: .firstLayer, showsStatus: true) } }
                        .accessibilityIdentifier("inth.first-layer.links")
                        .accessibilitySortPriority(1)
                }
                PrivacyLink(url: parts.policyURL, label: screen.string("link.privacy-policy"))
                    .accessibilitySortPriority(1)
            }
            .padding(.horizontal, theme.spacing.lg)
            .padding(.top, topPadding)
            .padding(.bottom, theme.spacing.md)
            .frame(maxWidth: contentWidth, alignment: .leading)
            .frame(maxWidth: .infinity)
            .overlay(alignment: .topTrailing) {
                if close != .none {
                    FirstLayerCloseButton(presenter: presenter, session: session)
                        .padding(.horizontal, theme.spacing.sm).padding(.top, theme.spacing.xs)
                        .accessibilitySortPriority(2)
                }
            }
        }
        .inthScrollBounceBasedOnSize()
        .toolbar(.hidden, for: .navigationBar)
        // The text scrolls behind an opaque footer.
        .safeAreaInset(edge: .bottom, spacing: 0) {
            envelopeFooter(parts, chrome: chrome)
                .accessibilitySortPriority(0)
        }
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("inth.first-layer")
        .onAppear { titleFocused = true }
    }

    /// Reject all beside Accept all at equal weight over Customize, outlined (or Customize as a
    /// text link beside OK on a notice). The Consent-by pill sits directly above the footer.
    @ViewBuilder private func envelopeFooter(_ parts: EnvelopeParts, chrome: FirstLayerChrome) -> some View {
        let session = parts.session
        let layer = session.screen.firstLayer
        let surface: EnvelopeParts.ActionSurface = session.screen.surface == .notice ? .notice : .firstLayer
        let actionSpacing = theme.spacing.sm + theme.spacing.xs
        VStack(spacing: 0) {
            ConsentTagRow(
                id: surface == .notice ? "inth.notice.branding" : "inth.first-layer.branding",
                inset: ConsentTagLayout.firstLayerTrailingInset(spacing: theme.spacing)
            )
            VStack(spacing: actionSpacing) {
                parts.failure
                IABFailureLine(presenter: presenter)
                parts.firstLayerActions(layer, surface: surface, spacing: actionSpacing, stacked: typeSize.isAccessibilitySize)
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
            .disabled(presenter.pending)
            .accessibilityElement(children: .contain).accessibilityIdentifier("inth.footer")
        }
    }

}

/// The first layer, or the notice, as a card at the bottom of the screen: the app's choice in
/// ``ConsentTheme/Presentation/card``. Header with the logo and name, title, text, the IAB TCF
/// disclosure, the first layer's switches and links, and the privacy policy, over the same
/// footer as the page. The Consent-by pill floats above the card's top edge at its end side. A
/// policy that blocks dims the app behind the card, and the card closes only with a choice; one
/// that does not leaves the app usable and gets the close button.
private struct FirstLayerCard: View {
    @ObservedObject var presenter: ConsentPresenter
    let privacyPolicyURL: URL
    /// The card's bounds, for a UIKit root that passes touches outside the card through.
    let onFrameChange: ((CGRect) -> Void)?
    @Environment(\.consentTheme) private var theme
    @Environment(\.colorScheme) private var scheme
    @Environment(\.dynamicTypeSize) private var typeSize
    @Environment(\.openURL) private var openURL
    @AccessibilityFocusState private var titleFocused: Bool
    @State private var contentHeight: CGFloat = 0
    @State private var footerHeight: CGFloat = 0
    @State private var pillHeight: CGFloat = 0
    /// The partner count opens the vendor list, in the full-page settings the card unfolds into.
    private var partners: (() -> Void)? { presenter.iabSettings == nil ? nil : { presenter.openPartners() } }

    var body: some View {
        if let envelope = presenter.envelope {
            card(EnvelopeParts(session: envelope, theme: theme, privacyPolicyURL: privacyPolicyURL, openURL: openURL, presenter: presenter))
        }
    }

    @ViewBuilder private func card(_ parts: EnvelopeParts) -> some View {
        let session = parts.session
        let screen = session.screen
        let blocks = screen.surface == .choice && screen.firstLayerBlocks
        let close = screen.firstLayerClose
        let shape = RoundedRectangle(cornerRadius: theme.radius.lg ?? 28, style: .continuous)
        GeometryReader { geometry in
            let pillClearance: CGFloat = theme.showsBranding
                ? (pillHeight > 0 ? pillHeight : ConsentTag.height) + ConsentTag.gap
                : 0
            let layout = FirstLayerCardLayout.resolve(
                availableHeight: geometry.size.height,
                contentHeight: contentHeight,
                footerHeight: footerHeight,
                pillClearance: pillClearance,
                verticalMargins: theme.spacing.sm * 2
            )
            ZStack(alignment: .bottom) {
                // A blocking policy dims the app and takes its touches; otherwise nothing is drawn
                // around the card, so the app stays usable.
                if blocks { Color.black.opacity(0.4).ignoresSafeArea().accessibilityHidden(true) }
                cardBody(parts, close: close, layout: layout)
                    .frame(maxHeight: layout.maxCardHeight)
                    .background(theme.colors.surface.color, in: shape)
                    .clipShape(shape)
                    .overlay(shape.strokeBorder(theme.borderColor(dark: scheme == .dark, fallback: scheme == .dark ? Color.white.opacity(0.09) : Color.black.opacity(0.06))))
                    .shadow(color: .black.opacity(scheme == .dark ? 0 : 0.16), radius: 24, y: 10)
                    .modifier(ConsentTagAboveFooter(id: screen.surface == .notice ? "inth.notice.branding" : "inth.first-layer.branding", inset: 0))
                    .background(NoticeBoundsReporter(onChange: onFrameChange))
                    .frame(maxWidth: contentWidth)
                    .padding(.horizontal, theme.spacing.sm).padding(.bottom, theme.spacing.sm)
                    .accessibilityElement(children: .contain)
                    .accessibilityAddTraits(blocks ? .isModal : [])
                    .accessibilityAction(.escape) { if !presenter.pending { presenter.requestClose() } }
                    .accessibilityIdentifier("inth.first-layer.card")
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .bottom)
        }
        .onPreferenceChange(CardContentHeight.self) { contentHeight = $0 }
        .onPreferenceChange(CardFooterHeight.self) { footerHeight = $0 }
        .onPreferenceChange(CardPillHeight.self) { pillHeight = $0 }
        .onAppear { titleFocused = true }
    }

    @ViewBuilder private func cardBody(
        _ parts: EnvelopeParts,
        close: ConsentEnvelopeScreen.FirstLayerClose,
        layout: FirstLayerCardLayout
    ) -> some View {
        let measuredContent = content(parts, close: close)
            .overlay(alignment: .topTrailing) {
                if close != .none {
                    FirstLayerCloseButton(presenter: presenter, session: parts.session)
                        .padding(theme.spacing.xs)
                        .accessibilitySortPriority(2)
                }
            }
            .background(GeometryReader { Color.clear.preference(key: CardContentHeight.self, value: $0.size.height) })
        let measuredFooter = footer(parts)
            .background(GeometryReader { Color.clear.preference(key: CardFooterHeight.self, value: $0.size.height) })
            .accessibilitySortPriority(0)
        if let pinnedHeight = layout.pinnedContentHeight {
            VStack(spacing: 0) {
                ScrollView { measuredContent }
                    .frame(height: pinnedHeight)
                    .inthScrollBounceBasedOnSize()
                measuredFooter
            }
        } else {
            ScrollView {
                VStack(spacing: 0) {
                    measuredContent
                    measuredFooter
                }
            }
            .frame(height: layout.combinedScrollHeight(contentHeight: contentHeight, footerHeight: footerHeight))
            .inthScrollBounceBasedOnSize()
        }
    }

    @ViewBuilder private func content(_ parts: EnvelopeParts, close: ConsentEnvelopeScreen.FirstLayerClose) -> some View {
        let session = parts.session
        let screen = session.screen
        VStack(alignment: .leading, spacing: theme.spacing.sm + theme.spacing.xs) {
            let identity = ResolvedIdentity.resolve(theme.brand, provider: theme.identityMark, placeholder: presenter.copy.brandPlaceholder,
                appIdentity: true)
            if !theme.brand.isHidden {
                IdentityHeader(identity: identity, compact: true)
                    .accessibilitySortPriority(4)
            }
            Text(screen.string("firstLayer.title")).font(theme.font(.title3, weight: .bold))
                .foregroundStyle((theme.slot(.consentBannerTitle).color ?? theme.colors.text).color)
                .padding(.trailing, close == .none || !theme.brand.isHidden ? 0 : FirstLayerCloseButton.room)
                .accessibilityAddTraits(.isHeader).accessibilityIdentifier("inth.first-layer.title").accessibilityFocused($titleFocused)
                .accessibilitySortPriority(3)
            Text(screen.string("firstLayer.body")).font(theme.font(.subheadline, slot: .consentBannerDescription))
                .foregroundStyle((theme.slot(.consentBannerDescription).color ?? theme.colors.textMuted).color)
                .frame(maxWidth: .infinity, alignment: .leading)
                .modifier(EnvelopeVisibility(session: session, surface: .firstLayer))
                .accessibilityIdentifier("inth.first-layer.body")
                .accessibilitySortPriority(1)
            if let content = presenter.iabFirstLayer { IABDisclosure(content: content, openPartners: partners).accessibilitySortPriority(1) }
            if let layer = screen.firstLayer {
                ForEach(layer.objections) { parts.row($0, surface: .firstLayer).accessibilitySortPriority(1) }
                VStack(alignment: .leading, spacing: 0) { ForEach(layer.links) { parts.link($0, source: .banner, surface: .firstLayer, showsStatus: true) } }
                    .accessibilityIdentifier("inth.first-layer.links")
                    .accessibilitySortPriority(1)
            }
            PrivacyLink(url: parts.policyURL, style: .footnote, label: screen.string("link.privacy-policy"))
                .accessibilitySortPriority(1)
        }
        .padding(.horizontal, theme.spacing.md + theme.spacing.xs).padding(.top, theme.spacing.md + theme.spacing.xs)
        .padding(.bottom, theme.spacing.xs)
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    /// The page's footer: Reject all beside Accept all, then Customize outlined; on a notice,
    /// Customize as a text link beside OK.
    @ViewBuilder private func footer(_ parts: EnvelopeParts) -> some View {
        let session = parts.session
        let layer = session.screen.firstLayer
        let surface: EnvelopeParts.ActionSurface = session.screen.surface == .notice ? .notice : .firstLayer
        VStack(spacing: theme.spacing.sm) {
            parts.failure
            IABFailureLine(presenter: presenter)
            parts.firstLayerActions(layer, surface: surface, spacing: theme.spacing.sm, stacked: typeSize.isAccessibilitySize)
        }
        .padding(.horizontal, theme.spacing.md + theme.spacing.xs).padding(.top, theme.spacing.sm).padding(.bottom, theme.spacing.md)
        .disabled(presenter.pending)
        .accessibilityElement(children: .contain).accessibilityIdentifier("inth.footer")
    }
}

/// Places a notice's Customize text link beside its Acknowledge button when both fit,
/// and stacks them full-width at accessibility text sizes or narrow widths.
private struct NoticeActionLayout: Layout {
    var spacing: CGFloat = 12
    var stacked = false

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let width = proposal.width ?? 320
        guard subviews.count == 2 else {
            let sizes = subviews.map { $0.sizeThatFits(ProposedViewSize(width: width, height: nil)) }
            let gaps = spacing * CGFloat(max(subviews.count - 1, 0))
            return CGSize(width: width, height: sizes.reduce(0) { $0 + $1.height } + gaps)
        }
        let linkIdeal = subviews[0].sizeThatFits(.unspecified).width
        let okIdeal = subviews[1].sizeThatFits(.unspecified).width
        switch NoticeActionMetrics.resolve(
            availableWidth: width,
            spacing: spacing,
            linkIdealWidth: linkIdeal,
            acknowledgeIdealWidth: okIdeal,
            isAccessibilitySize: stacked
        ) {
        case let .row(linkWidth, okWidth):
            let linkHeight = subviews[0].sizeThatFits(ProposedViewSize(width: linkWidth, height: nil)).height
            let okHeight = subviews[1].sizeThatFits(ProposedViewSize(width: okWidth, height: nil)).height
            return CGSize(width: width, height: max(linkHeight, okHeight))
        case .stacked:
            let linkHeight = subviews[0].sizeThatFits(ProposedViewSize(width: width, height: nil)).height
            let okHeight = subviews[1].sizeThatFits(ProposedViewSize(width: width, height: nil)).height
            return CGSize(width: width, height: linkHeight + spacing + okHeight)
        }
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        guard subviews.count == 2 else {
            var y = bounds.minY
            for view in subviews {
                let height = view.sizeThatFits(ProposedViewSize(width: bounds.width, height: nil)).height
                view.place(at: CGPoint(x: bounds.minX, y: y), proposal: ProposedViewSize(width: bounds.width, height: height))
                y += height + spacing
            }
            return
        }
        let linkIdeal = subviews[0].sizeThatFits(.unspecified).width
        let okIdeal = subviews[1].sizeThatFits(.unspecified).width
        switch NoticeActionMetrics.resolve(
            availableWidth: bounds.width,
            spacing: spacing,
            linkIdealWidth: linkIdeal,
            acknowledgeIdealWidth: okIdeal,
            isAccessibilitySize: stacked
        ) {
        case let .row(linkWidth, okWidth):
            subviews[0].place(
                at: CGPoint(x: bounds.minX, y: bounds.minY),
                proposal: ProposedViewSize(width: linkWidth, height: bounds.height)
            )
            subviews[1].place(
                at: CGPoint(x: bounds.minX + linkWidth + spacing, y: bounds.minY),
                proposal: ProposedViewSize(width: okWidth, height: bounds.height)
            )
        case .stacked:
            let linkHeight = subviews[0].sizeThatFits(ProposedViewSize(width: bounds.width, height: nil)).height
            subviews[0].place(
                at: CGPoint(x: bounds.minX, y: bounds.minY),
                proposal: ProposedViewSize(width: bounds.width, height: linkHeight)
            )
            let okHeight = subviews[1].sizeThatFits(ProposedViewSize(width: bounds.width, height: nil)).height
            subviews[1].place(
                at: CGPoint(x: bounds.minX, y: bounds.minY + linkHeight + spacing),
                proposal: ProposedViewSize(width: bounds.width, height: okHeight)
            )
        }
    }
}

/// Height the card's scrolling content needs, so the card is as tall as it, up to its limit.
private struct CardContentHeight: PreferenceKey {
    static let defaultValue: CGFloat = 0
    static func reduce(value: inout CGFloat, nextValue: () -> CGFloat) { value = max(value, nextValue()) }
}

/// Height the card's footer needs, so the card caps text + footer together inside the screen.
private struct CardFooterHeight: PreferenceKey {
    static let defaultValue: CGFloat = 0
    static func reduce(value: inout CGFloat, nextValue: () -> CGFloat) { value = max(value, nextValue()) }
}

/// Visible height of the branding pill above the card, so the card reserves room even as Dynamic Type grows.
private struct CardPillHeight: PreferenceKey {
    static let defaultValue: CGFloat = 0
    static func reduce(value: inout CGFloat, nextValue: () -> CGFloat) { value = max(value, nextValue()) }
}

/// The IAB TCF disclosure, in the web prompt's order: what partners do with the partner count,
/// the purposes and stacks they use, then legitimate interest, scope and withdrawal. Its own view,
/// so a first layer outside IAB mode never builds these types.
private struct IABDisclosure: View {
    let content: IABFirstLayerContent
    var centered = false
    /// Opens the vendor list. `nil` draws the partner count as plain text.
    var openPartners: (() -> Void)? = nil
    @Environment(\.consentTheme) private var theme

    /// The description with the partner count as a link inside it, as on the web and Android.
    private var description: AttributedString {
        var link = AttributedString(content.partnersLink)
        if openPartners != nil {
            link.link = IABDisclosure.partnersURL
            link.foregroundColor = theme.colors.primary.color
            link.underlineStyle = .single
        }
        return AttributedString(content.descriptionLead) + link + AttributedString(content.descriptionTail)
    }
    private static let partnersURL = URL(string: "inth-consent:partners")!

    var body: some View {
        let alignment: HorizontalAlignment = centered ? .center : .leading
        VStack(alignment: alignment, spacing: 12) {
            Text(description).font(theme.font(.subheadline)).foregroundStyle(theme.colors.textMuted.color)
                .multilineTextAlignment(centered ? .center : .leading)
                .environment(\.openURL, OpenURLAction { url in
                    guard url == IABDisclosure.partnersURL, let openPartners else { return .systemAction }
                    openPartners()
                    return .handled
                })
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
    @Environment(\.colorScheme) private var scheme
    // The scale of the screen this view is on, not `UIScreen.main`, which iOS 26
    // deprecates and which reports the wrong screen on an external display.
    @Environment(\.displayScale) private var displayScale
    var body: some View {
        Rectangle()
            .fill(theme.borderColor(dark: scheme == .dark, fallback: theme.colors.text.color.opacity(0.1)))
            .frame(height: 1 / displayScale)
    }
}

/// The Consent-by credit: a pill of its own, as the web's `.tag`, never a line inside the
/// screen. It reads the securing provider's name to VoiceOver and opens its site. The pill keeps
/// at least a 44pt hit area, includes its own gap below the pill, and wraps at accessibility
/// Dynamic Type sizes instead of truncating.
struct ConsentTag: View {
    var id = "inth.first-layer.branding"
    /// Space the pill takes above the footer at default text size: its height and the 8pt gap under it.
    static let clearance: CGFloat = height + gap
    static let height: CGFloat = ConsentTagLayout.minPillHeight
    static let gap: CGFloat = ConsentTagLayout.gap
    /// The transparent band above and below the pill that makes its hit area 44pt tall at default text size.
    static let hitInset: CGFloat = (ConsentTagLayout.minTapHeight - height) / 2
    @Environment(\.consentTheme) private var theme
    @Environment(\.consentCopy) private var copy
    @Environment(\.colorScheme) private var scheme
    @Environment(\.dynamicTypeSize) private var typeSize
    @ScaledMetric(relativeTo: .caption2) private var markHeight: CGFloat = 15

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: 8, style: .continuous)
        let iconHeight = min(markHeight, 24)
        Link(destination: theme.branding.site) {
            HStack(spacing: 6) {
                Text(copy.securedBy)
                    .multilineTextAlignment(.leading)
                    .fixedSize(horizontal: false, vertical: true)
                ConsentProviderMark(branding: theme.branding).fill(style: FillStyle(eoFill: true))
                    .foregroundStyle(theme.colors.text.color)
                    .frame(width: iconHeight * 88 / 90, height: iconHeight)
            }
            .font(theme.font(.caption2)).foregroundStyle(theme.colors.textMuted.color)
            .lineLimit(ConsentTagLayout.lineLimit(isAccessibilitySize: typeSize.isAccessibilitySize))
            .padding(.horizontal, 10).padding(.vertical, 4).frame(minHeight: Self.height)
            .background(theme.colors.surface.color, in: shape)
            .background(GeometryReader { Color.clear.preference(key: CardPillHeight.self, value: $0.size.height) })
            .overlay(shape.strokeBorder(theme.borderColor(dark: scheme == .dark, fallback: theme.colors.text.color.opacity(scheme == .dark ? 0.24 : 0.16))))
            .shadow(color: .black.opacity(scheme == .dark ? 0 : 0.1), radius: 1, y: 1)
            .padding(.bottom, Self.gap)
            .frame(minHeight: ConsentTagLayout.minTapHeight, alignment: .bottom)
            .contentShape(Rectangle())
            // The link names itself below; its parts are not read on their own.
            .accessibilityHidden(true)
        }
        .buttonStyle(.plain)
        .accessibilityLabel("\(copy.securedBy) \(theme.branding.name)")
        .accessibilityIdentifier(id)
    }
}

/// A trailing-aligned row placing `ConsentTag` in layout flow above a sticky footer inside
/// `safeAreaInset(edge: .bottom)`, so Dynamic Type growth reserves real room and never overlaps
/// footer buttons or scroll content.
private struct ConsentTagRow: View {
    let id: String
    let inset: CGFloat
    @Environment(\.consentTheme) private var theme
    var body: some View {
        if theme.showsBranding {
            HStack {
                Spacer(minLength: 0)
                ConsentTag(id: id)
            }
            .padding(.horizontal, inset)
            .frame(maxWidth: contentWidth, alignment: .trailing)
            .frame(maxWidth: .infinity, alignment: .trailing)
        }
    }
}

/// The pill floats 8pt above the top edge of a card, at its end side (the trailing edge, which
/// mirrors in a right-to-left layout). Anchors its bottom edge to `content`'s top so Dynamic Type
/// growth extends upward instead of overlapping the card. Branding `none` hides it.
private struct ConsentTagAboveFooter: ViewModifier {
    let id: String
    /// The pill's distance from the end edge: the page's gutter, or none over a card.
    var inset: CGFloat? = nil
    @Environment(\.consentTheme) private var theme
    func body(content: Content) -> some View {
        content.overlay(alignment: .topTrailing) {
            if theme.showsBranding {
                ConsentTag(id: id)
                    .padding(.horizontal, inset ?? theme.spacing.lg)
                    .frame(maxWidth: contentWidth, alignment: .trailing)
                    .frame(maxWidth: .infinity, alignment: .trailing)
                    .alignmentGuide(.top) { $0[.bottom] }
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
    @Binding var path: [Destination]
    /// The stacks opened to show their purposes.
    @State private var openStacks: Set<Int> = []
    @Environment(\.consentTheme) private var theme
    @Environment(\.colorScheme) private var scheme
    @Environment(\.dynamicTypeSize) private var typeSize
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    private var surface: Color { theme.colors.surface.color }
    @AccessibilityFocusState private var introFocused: Bool
    @State private var arrived = false
    @Environment(\.openURL) private var openURL

    var body: some View {
        if let envelope = presenter.envelope {
            let parts = EnvelopeParts(session: envelope, theme: theme, privacyPolicyURL: privacyPolicyURL, openURL: openURL, presenter: presenter)
            // One handle per pass: its texts and its rows come from the same disclosure.
            if let iab = presenter.iabSettings { iabList(parts, iab) } else { envelopeList(parts) }
        }
    }

    /// The TCF second layer, in the web IAB dialog's order: the introduction with the partner
    /// count, the purposes with their consent switches, grouped under the vendor list's stacks,
    /// and their legitimate-interest objection switches; the special features to opt in to; the
    /// special purposes and features, which take no choice; then the partners: IAB partners,
    /// Google's ad tech providers and custom partners, each with a page of their own. The
    /// envelope's right links follow, then the policy link, how long the choice is kept and when
    /// it last changed. Reject all and Accept all sit in the footer over Save.
    @ViewBuilder private func iabList(_ parts: EnvelopeParts, _ iab: IABDraftHandle) -> some View {
        let session = parts.session
        let screen = session.screen
        let copy = presenter.iabCopy
        let content = iab.preferences
        let standalone = iab.standalonePurposes
        let stacks = iab.purposeStacks
        List {
            Section {
                VStack(alignment: .leading, spacing: 4) {
                    if keepsTitle {
                        Text(screen.string("firstLayer.title"))
                            .font(theme.firstLayerHeadlineFont).foregroundStyle((theme.slot(.consentBannerTitle).color ?? theme.colors.text).color)
                            .accessibilityAddTraits(.isHeader).accessibilityIdentifier("inth.prefs.title")
                            .padding(.bottom, 8)
                    }
                    Text(copy.appPreferencesIntro).accessibilityFocused($introFocused)
                        .font(theme.font(.subheadline)).foregroundStyle(theme.colors.textMuted.color)
                    Button(copy.format(copy.appIabPartnerCount, ["count": String(content.iabPartnerCount)])) { path.append(.vendors(nil)) }
                        .buttonStyle(TextLinkStyle(style: .subheadline, weight: .semibold)).accessibilityIdentifier("inth.iab.partner-count")
                }
            }.modifier(PreferencesUnboxedSection(top: 0, bottom: 0))
            if presenter.draft.isStale {
                Section {
                    InfoCallout {
                        VStack(alignment: .leading, spacing: 4) {
                            Text(copy.appSettingsChanged).font(theme.font(.subheadline, weight: .semibold)).accessibilityAddTraits(.isHeader)
                            Text(copy.appSettingsChangedDetail)
                        }
                    }.listRowInsets(EdgeInsets()).listRowBackground(Color.clear)
                }.accessibilityIdentifier("inth.prefs.stale")
            }
            Section {
                // Purpose 1 on its own, then the stacks, then the purposes no stack groups, as the
                // first layer lists them.
                ForEach(standalone.prefix { $0.id == 1 }) { purpose in PurposeRow(row: purpose) { path.append(.vendors(purpose.id)) } }
                ForEach(stacks) { stack in
                    StackRow(row: stack, expanded: Binding(get: { openStacks.contains(stack.id) }, set: { open in
                        if open { openStacks.insert(stack.id) } else { openStacks.remove(stack.id) }
                    }))
                    if openStacks.contains(stack.id) {
                        ForEach(stack.purposes) { purpose in
                            PurposeRow(row: purpose) { path.append(.vendors(purpose.id)) }.padding(.leading, 16)
                        }
                    }
                }
                ForEach(standalone.filter { $0.id != 1 }) { purpose in PurposeRow(row: purpose) { path.append(.vendors(purpose.id)) } }
            } header: { SectionLabel(copy.preferenceCenterVendorListPurposes) } footer: {
                // Beside the switches it explains, not at the top of the page.
                if let explanation = iab.legitimateInterestExplanation {
                    SectionNote(explanation).accessibilityIdentifier("inth.iab.legitimate-interest-explanation")
                }
            }
            .listRowBackground(surface)
            if !iab.specialFeatures.isEmpty {
                Section {
                    ForEach(iab.specialFeatures) { item in SpecialFeatureRow(row: item) }
                } header: { SectionLabel(copy.preferenceCenterVendorListSpecialFeatures) }
                    .listRowBackground(surface)
            }
            if !iab.specialPurposes.isEmpty {
                Section {
                    ForEach(iab.specialPurposes) { item in
                        ReadOnlyDefinition(item: item, id: "inth.iab.special-purpose.\(item.id)", symbol: SummarySymbols.specialPurpose(item.id))
                    }
                } header: { SectionLabel(copy.preferenceCenterVendorListSpecialPurposes) } footer: {
                    if let explanation = iab.specialPurposesExplanation, !explanation.isEmpty { SectionNote(explanation) }
                }
                    .listRowBackground(surface)
            }
            if !iab.features.isEmpty {
                Section {
                    ForEach(iab.features) { item in
                        ReadOnlyDefinition(item: item, id: "inth.iab.feature.\(item.id)", symbol: SummarySymbols.feature(item.id))
                    }
                } header: { SectionLabel(copy.preferenceCenterFeaturesTitle) } footer: {
                    SectionNote(iab.featuresExplanation).accessibilityIdentifier("inth.iab.features-standard-text")
                }
                    .listRowBackground(surface)
            }
            Section {
                NavigationLink(value: Destination.vendors(nil)) {
                    PartnerLinkRow(symbol: SummarySymbols.iabPartners, title: copy.appIabPartners, count: content.iabPartnerCount)
                }.accessibilityIdentifier("inth.iab.partners")
                if content.otherPartnerCount > 0 {
                    NavigationLink(value: Destination.providers) {
                        PartnerLinkRow(symbol: SummarySymbols.adTechProviders, title: copy.preferenceCenterVendorListAdTechProvidersHeading, count: content.otherPartnerCount)
                    }.accessibilityIdentifier("inth.iab.other-partners")
                }
                if content.customPartnerCount > 0 {
                    NavigationLink(value: Destination.customVendors(nil)) {
                        PartnerLinkRow(symbol: SummarySymbols.customPartners, title: copy.preferenceCenterVendorListCustomVendorsHeading, count: content.customPartnerCount)
                    }.accessibilityIdentifier("inth.iab.custom-partners")
                }
            } header: { SectionLabel(copy.appPartners) }
                .listRowBackground(surface)
            if !screen.settingsLinks.isEmpty {
                Section { ForEach(screen.settingsLinks) { parts.settingsLink($0) } }.listRowBackground(surface)
            }
            Section {
                PrivacyLink(url: parts.policyURL, label: screen.string("link.privacy-policy"))
                if let storage = content.consentStorage {
                    Text(storage).font(theme.font(.footnote)).foregroundStyle(theme.colors.textMuted.color)
                        .accessibilityIdentifier("inth.iab.consent-storage")
                }
                if let changed = presenter.draft.lastChanged {
                    Text(changed).font(theme.font(.footnote)).foregroundStyle(theme.colors.textMuted.color)
                        .accessibilityIdentifier("inth.prefs.last-changed")
                }
            }.listRowBackground(surface)
        }
        .modifier(EnvelopeVisibility(session: session, surface: .settings))
        .onAppear {
            guard !arrived else { return }
            arrived = true
            introFocused = true
        }
        .disabled(presenter.pending)
        .listStyle(.insetGrouped).scrollContentBackground(.hidden).modifier(SectionSpacing()).modifier(ListTopMargin())
        .listRowSeparatorTint(theme.policyBorderColor(dark: scheme == .dark))
        .foregroundStyle(theme.colors.text.color)
        .navigationTitle(keepsTitle ? "" : screen.string("dialog.title")).navigationBarTitleDisplayMode(.inline)
        .accessibilityIdentifier("inth.iab")
        .safeAreaInset(edge: .bottom, spacing: 0) { settingsFooter(parts) }
    }

    /// Reject all beside Accept all at equal weight, over Save (when placed at the bottom), with
    /// the Consent-by pill aligned with the footer's trailing inset above.
    @ViewBuilder private func settingsFooter(_ parts: EnvelopeParts) -> some View {
        let session = parts.session
        let screen = session.screen
        let saveInBar = theme.placesSaveInNavigationBar(isAccessibilitySize: typeSize.isAccessibilitySize)
        let hasFailure = (session.failed && !session.failureMessage.isEmpty) || presenter.iabFailure != nil
        let decisions = presenter.settingsDecisions
        let hasFooterContent = !decisions.isEmpty || !saveInBar || hasFailure
        VStack(spacing: 0) {
            ConsentTagRow(
                id: "inth.prefs.branding",
                inset: ConsentTagLayout.settingsTrailingInset(spacing: theme.spacing)
            )
            if hasFooterContent {
                VStack(spacing: theme.spacing.sm) {
                    parts.failure
                    if let failure = presenter.iabFailure {
                        Text(failure).font(theme.font(.subheadline)).foregroundStyle(StatusColors.error)
                            .frame(maxWidth: .infinity, alignment: .leading).accessibilityIdentifier("inth.prefs.error")
                    }
                    if !decisions.isEmpty {
                        EqualDecisionLayout(stacked: typeSize.isAccessibilitySize) {
                            ForEach(decisions, id: \.kind) { control in
                                // The same look as on the first layer, so the pair reads as the same choice.
                                Button(control.label, action: control.perform)
                                    .buttonStyle(ConsentButtonStyle(variant: .decision, busy: busy(control.kind), settings: true, look: theme.policyLook(for: control.kind)))
                                    .accessibilityIdentifier(EnvelopeParts.actionID(control.kind, on: .settings))
                            }
                        }
                    }
                    if !saveInBar {
                        Button(screen.string("control.save")) { presenter.saveSettings() }
                            .buttonStyle(ConsentButtonStyle(variant: .accent, busy: busy("save"), settings: true)).accessibilityIdentifier("inth.prefs.save")
                    }
                }
                .disabled(presenter.pending)
                .padding(.horizontal, theme.spacing.md).padding(.top, theme.spacing.sm + theme.spacing.xs).padding(.bottom, theme.spacing.sm)
                .frame(maxWidth: contentWidth).frame(maxWidth: .infinity)
                .background { theme.colors.canvas.color.ignoresSafeArea() }
                .overlay(alignment: .top) { Hairline() }
                .accessibilityElement(children: .contain).accessibilityIdentifier("inth.footer")
            }
        }
    }

    /// The TCF decision being saved shows its spinner.
    private func busy(_ kind: String) -> Bool {
        guard presenter.iabSettings != nil, let action = presenter.draft.savingAction else { return false }
        switch kind {
        case "accept-all": return action == .acceptAll
        case "reject-all": return action == .rejectAll
        default: return action == .save
        }
    }

    /// Contract-2 settings in the same list: the introduction, the Strictly Necessary row (when
    /// no switch covers necessary uses), the purpose switches with their nested operation,
    /// separate and joint-consent rows, the objection switches, the right links, the notice at
    /// collection and the signal status, then the policy link. Reject and accept sit in the footer
    /// row (over Save when placed at the bottom).
    @ViewBuilder private func envelopeList(_ parts: EnvelopeParts) -> some View {
        let session = parts.session
        let screen = session.screen
        let necessary = screen.alwaysOnNecessaryRow(fallbackLanguage: presenter.draft.language)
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
            if necessary != nil || !screen.settingsRows.isEmpty {
                Section {
                    if let necessary {
                        ReadOnlyStatusRow(
                            label: RowLabel(title: necessary.title, description: necessary.description),
                            status: Text(necessary.status)
                                .font(theme.font(.footnote, weight: .medium))
                                .foregroundStyle(theme.colors.textMuted.color)
                                .layoutPriority(1)
                        )
                        .accessibilityElement(children: .combine)
                        .accessibilityIdentifier("inth.prefs.category.necessary")
                    }
                    ForEach(screen.settingsRows) { parts.row($0, surface: .settings) }
                }.listRowBackground(surface)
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
        .listRowSeparatorTint(theme.policyBorderColor(dark: scheme == .dark))
        .foregroundStyle(theme.colors.text.color)
        .navigationTitle(keepsTitle ? "" : screen.string("dialog.title")).navigationBarTitleDisplayMode(.inline)
        .accessibilityIdentifier("inth.prefs")
        .safeAreaInset(edge: .bottom, spacing: 0) { settingsFooter(parts) }
    }

}

// MARK: - TCF second layer

/// The line above the footer when the core refused the last TCF decision.
private struct IABFailureLine: View {
    @ObservedObject var presenter: ConsentPresenter
    @Environment(\.consentTheme) private var theme
    var body: some View {
        if let failure = presenter.iabFailure {
            Text(failure).font(theme.font(.subheadline)).foregroundStyle(StatusColors.error)
                .frame(maxWidth: .infinity, alignment: .leading).accessibilityIdentifier("inth.first-layer.error")
        }
    }
}

/// The standard text under a section, in the muted colour whatever the list's own text colour is.
private struct SectionNote: View {
    let text: String
    @Environment(\.consentTheme) private var theme
    init(_ text: String) { self.text = text }
    var body: some View { Text(text).font(theme.font(.footnote)).foregroundStyle(theme.colors.textMuted.color) }
}

private struct SectionLabel: View {
    let text: String
    @Environment(\.consentTheme) private var theme
    init(_ text: String) { self.text = text }
    var body: some View {
        Text(text).font(theme.font(.footnote, weight: .semibold)).foregroundStyle(theme.colors.textMuted.color).textCase(nil)
    }
}

/// SF Symbols for the rows of the TCF second layer, by the vendor list's own ids.
enum SummarySymbols {
    private static let purposes: [Int: String] = [
        1: "internaldrive", 2: "megaphone", 3: "person.2", 4: "person.crop.rectangle", 5: "person.text.rectangle",
        6: "doc.richtext", 7: "chart.bar", 8: "chart.line.uptrend.xyaxis", 9: "chart.pie", 10: "wrench.and.screwdriver", 11: "doc.text",
    ]
    private static let specialFeatures: [Int: String] = [1: "location", 2: "iphone.radiowaves.left.and.right"]
    private static let specialPurposes: [Int: String] = [1: "lock.shield", 2: "paperplane", 3: "checkmark.seal"]
    private static let features: [Int: String] = [1: "arrow.triangle.merge", 2: "laptopcomputer.and.iphone", 3: "antenna.radiowaves.left.and.right"]
    static let stack = "square.stack.3d.up"
    static let iabPartners = "building.2"
    static let adTechProviders = "g.circle"
    static let customPartners = "person.3"

    static func purpose(_ id: Int) -> String { purposes[id] ?? stack }
    static func specialFeature(_ id: Int) -> String { specialFeatures[id] ?? stack }
    static func specialPurpose(_ id: Int) -> String { specialPurposes[id] ?? stack }
    static func feature(_ id: Int) -> String { features[id] ?? stack }
}

/// The symbol at the leading edge of a settings row, in the accent. It labels the row; the
/// standard name beside it stays the text.
private struct RowSymbol: View {
    let name: String
    @Environment(\.consentTheme) private var theme
    @Environment(\.dynamicTypeSize) private var typeSize
    init(_ name: String) { self.name = name }
    var body: some View {
        // At accessibility sizes the symbol goes, and the text takes the row's whole width.
        if !typeSize.isAccessibilitySize {
            Image(systemName: name).font(theme.font(.body)).foregroundStyle(theme.colors.primary.color)
                .frame(minWidth: 28).accessibilityHidden(true)
        }
    }
}

/// A row that leads to a partner page: symbol, name, count and the list's own chevron.
private struct PartnerLinkRow: View {
    let symbol: String
    let title: String
    let count: Int
    @Environment(\.consentTheme) private var theme
    var body: some View {
        HStack(spacing: 14) {
            RowSymbol(symbol)
            Text(title).font(theme.font(.subheadline, weight: .medium)).foregroundStyle(theme.colors.text.color)
            Spacer(minLength: 8)
            Text("\(count)").font(theme.font(.subheadline)).foregroundStyle(theme.colors.textMuted.color).monospacedDigit()
        }.frame(minHeight: 44)
    }
}

private struct RowPressStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label.contentShape(Rectangle()).opacity(configuration.isPressed ? 0.6 : 1)
    }
}

/// A label with its status at the trailing edge; the two stack at accessibility sizes.
private struct ReadOnlyStatusRow<Label: View, Status: View>: View {
    let label: Label
    let status: Status
    @Environment(\.dynamicTypeSize) private var typeSize
    var body: some View {
        let layout = typeSize.isAccessibilitySize
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: 8))
            : AnyLayout(HStackLayout(alignment: .firstTextBaseline, spacing: 12))
        layout {
            label
            if !typeSize.isAccessibilitySize { Spacer(minLength: 0) }
            status
        }.frame(minHeight: 44)
    }
}

/// The name and the counts of a row that opens in place, with its chevron after the last line.
private struct ExpandingLabel: View {
    let title: String
    let lines: [String]
    let expanded: Bool
    @Environment(\.consentTheme) private var theme
    var body: some View {
        let chevron = Image(systemName: expanded ? "chevron.up" : "chevron.down")
            .font(theme.font(.caption2, weight: .semibold)).foregroundStyle(theme.colors.textMuted.color).accessibilityHidden(true)
        VStack(alignment: .leading, spacing: 2) {
            HStack(alignment: .lastTextBaseline, spacing: 6) {
                Text(title).font(theme.font(.subheadline, weight: .medium)).foregroundStyle(theme.colors.text.color)
                if lines.isEmpty { chevron }
            }
            ForEach(Array(lines.enumerated()), id: \.offset) { index, line in
                HStack(alignment: .lastTextBaseline, spacing: 6) {
                    Text(line).font(theme.font(.caption)).foregroundStyle(theme.colors.textMuted.color).monospacedDigit()
                    if index == lines.count - 1 { chevron }
                }
            }
        }.multilineTextAlignment(.leading).fixedSize(horizontal: false, vertical: true)
    }
}

/// One line per definition: a symbol, the standard name and a note, with the control at the
/// trailing edge. Tapping the name opens the rest in place: the user-friendly text, the legal
/// text and the vendor list's standard illustrations, then whatever the row adds. This is every
/// purpose, special purpose, feature and special feature.
private struct DefinitionRow<Trailing: View, Extra: View>: View {
    let item: IABDefinitionContent
    let id: String
    let symbol: String?
    var note: String? = nil
    let trailing: Trailing
    let extra: Extra
    @State private var expanded = false
    @Environment(\.consentTheme) private var theme
    @Environment(\.iabCopy) private var copy
    @Environment(\.dynamicTypeSize) private var typeSize
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    init(item: IABDefinitionContent, id: String, symbol: String?, note: String? = nil,
        @ViewBuilder trailing: () -> Trailing, @ViewBuilder extra: () -> Extra) {
        self.item = item
        self.id = id
        self.symbol = symbol
        self.note = note
        self.trailing = trailing()
        self.extra = extra()
    }
    /// At accessibility sizes the symbol goes, and the text takes the row's whole width.
    private var showsSymbol: Bool { symbol != nil && !typeSize.isAccessibilitySize }
    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 12) {
                Button { withAnimation(reduceMotion ? nil : .easeOut(duration: 0.2)) { expanded.toggle() } } label: {
                    HStack(spacing: 14) {
                        if showsSymbol, let symbol { RowSymbol(symbol) }
                        // The partner counts sit on the collapsed row, one per line: consent, then legitimate interest.
                        ExpandingLabel(title: item.name, lines: note?.components(separatedBy: " · ") ?? [], expanded: expanded)
                        Spacer(minLength: 4)
                    }.frame(minHeight: 44)
                }
                .buttonStyle(RowPressStyle())
                // The name and the counts are the label as drawn; what a tap does is the hint.
                .accessibilityHint(expanded ? copy.appHideDetails : copy.appDetails)
                .accessibilityValue(expanded ? copy.appExpanded : copy.appCollapsed)
                .accessibilityIdentifier(id + ".details")
                trailing
            }
            if expanded {
                VStack(alignment: .leading, spacing: 8) {
                    VStack(alignment: .leading, spacing: 8) {
                        if !item.description.isEmpty { Text(item.description).foregroundStyle(theme.colors.text.color) }
                        if let legal = item.descriptionLegal, !legal.isEmpty, legal != item.description { Text(legal) }
                        ForEach(item.illustrations, id: \.self) { line in
                            HStack(alignment: .firstTextBaseline, spacing: 8) { Text("•"); Text(line) }
                        }
                    }
                    .font(theme.font(.footnote)).foregroundStyle(theme.colors.textMuted.color)
                    // Expanded text takes its full height; a list row otherwise truncates it to a line.
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityElement(children: .combine).accessibilityIdentifier(id + ".illustrations")
                    extra
                }
                .padding(.leading, ExpandableRowLayout.expandedLeadingIndent(hasSymbol: symbol != nil, isAccessibilitySize: typeSize.isAccessibilitySize))
                .padding(.top, 6).padding(.bottom, 8)
                .transition(.opacity)
            }
        }
    }
}

private struct ReadOnlyDefinition: View {
    let item: IABDefinitionContent
    let id: String
    var symbol: String? = nil
    @Environment(\.consentTheme) private var theme
    @Environment(\.iabCopy) private var copy
    var body: some View {
        DefinitionRow(item: item, id: id, symbol: symbol) {
            Text(copy.appNoChoice).font(theme.font(.caption)).foregroundStyle(theme.colors.textMuted.color).layoutPriority(1)
                .accessibilityIdentifier(id + ".status")
        } extra: { EmptyView() }
        .accessibilityElement(children: .contain).accessibilityIdentifier(id)
    }
}

/// A purpose: its consent switch, its partner counts, and behind the row its texts, the partners
/// that use it and, where a partner claims legitimate interest, the objection switch.
private struct PurposeRow: View {
    let row: IABPurposeRow
    let openPartners: () -> Void
    @Environment(\.consentTheme) private var theme
    @Environment(\.iabCopy) private var copy
    var body: some View {
        let id = row.id
        DefinitionRow(item: row.definition, id: "inth.iab.purpose.\(id)", symbol: SummarySymbols.purpose(id), note: row.partnersNote) {
            Toggle(isOn: Binding(get: { row.consent }, set: { row.setConsent($0) })) { EmptyView() }.labelsHidden()
                .tint(theme.colors.primary.color)
                .disabled(!row.isEnabled).accessibilityLabel(row.name).accessibilityIdentifier("inth.iab.purpose.\(id).consent")
        } extra: {
            Button(action: openPartners) {
                Label(copy.appViewPartners, systemImage: "chevron.forward").labelStyle(TrailingIconLabelStyle())
            }.buttonStyle(TextLinkStyle(style: .footnote)).accessibilityIdentifier("inth.iab.purpose.\(id).view-partners")
            if let interest = row.legitimateInterest {
                // The objection is a control of its own, boxed apart from the consent switch above it.
                ConsentToggle(isOn: Binding(get: { interest }, set: { row.setLegitimateInterest($0) })) {
                    RowLabel(title: copy.preferenceCenterPurposeItemLegitimateInterest, note: row.rightToObject)
                }
                // Its full height inside the box, so the title and the note never run past its edges.
                .fixedSize(horizontal: false, vertical: true)
                .padding(.horizontal, 12).padding(.vertical, 8)
                .background(theme.colors.text.color.opacity(0.06), in: RoundedRectangle(cornerRadius: theme.radius.resolvedSm, style: .continuous))
                .disabled(!row.isEnabled).accessibilityIdentifier("inth.iab.purpose.\(id).li")
            }
        }
    }
}

/// A stack: its name and partner count with one switch for the consent of all its purposes.
/// Tapping the name shows the stack's description and its purposes, each with its own switches,
/// under it in the list.
private struct StackRow: View {
    let row: IABStackRow
    @Binding var expanded: Bool
    @Environment(\.consentTheme) private var theme
    @Environment(\.iabCopy) private var copy
    @Environment(\.dynamicTypeSize) private var typeSize
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    var body: some View {
        let id = "inth.iab.stack.\(row.id)"
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 12) {
                Button { withAnimation(reduceMotion ? nil : .easeOut(duration: 0.2)) { expanded.toggle() } } label: {
                    HStack(spacing: 14) {
                        if !typeSize.isAccessibilitySize { RowSymbol(SummarySymbols.stack) }
                        ExpandingLabel(title: row.name, lines: [row.partnersNote], expanded: expanded)
                        Spacer(minLength: 4)
                    }.frame(minHeight: 44)
                }
                .buttonStyle(RowPressStyle())
                .accessibilityHint(expanded ? copy.appHideDetails : copy.appDetails)
                .accessibilityValue(expanded ? copy.appExpanded : copy.appCollapsed)
                .accessibilityIdentifier(id + ".details")
                Toggle(isOn: Binding(get: { row.consent }, set: { row.setConsent($0) })) { EmptyView() }.labelsHidden()
                    .tint(theme.colors.primary.color)
                    .disabled(!row.isEnabled).accessibilityLabel(row.name).accessibilityIdentifier(id + ".consent")
            }
            if expanded, !row.description.isEmpty {
                Text(row.description).font(theme.font(.footnote)).foregroundStyle(theme.colors.textMuted.color)
                    .fixedSize(horizontal: false, vertical: true)
                    .padding(.leading, ExpandableRowLayout.expandedLeadingIndent(hasSymbol: true, isAccessibilitySize: typeSize.isAccessibilitySize))
                    .padding(.top, 6).padding(.bottom, 8)
                    .accessibilityIdentifier(id + ".description")
            }
        }
        .accessibilityElement(children: .contain).accessibilityIdentifier(id)
    }
}

/// One opt-in per special feature, with its standard texts and illustrations behind the row.
private struct SpecialFeatureRow: View {
    let row: IABSpecialFeatureRow
    @Environment(\.consentTheme) private var theme
    @Environment(\.iabCopy) private var copy
    var body: some View {
        let id = row.id
        DefinitionRow(item: row.definition, id: "inth.iab.special-feature.\(id)", symbol: SummarySymbols.specialFeature(id), note: copy.appSpecialFeatureOptIn) {
            Toggle(isOn: Binding(get: { row.optIn }, set: { row.setOptIn($0) })) { EmptyView() }.labelsHidden()
                .tint(theme.colors.primary.color)
                .disabled(!row.isEnabled).accessibilityLabel(row.name).accessibilityIdentifier("inth.iab.special-feature.\(id).switch")
        } extra: { EmptyView() }
    }
}

private struct SearchField: View {
    let placeholder: String
    @Binding var text: String
    let id: String
    @Environment(\.consentTheme) private var theme
    var body: some View {
        HStack(spacing: 8) {
            Image(systemName: "magnifyingglass").foregroundStyle(theme.colors.textMuted.color).accessibilityHidden(true)
            TextField(placeholder, text: $text).textInputAutocapitalization(.never).autocorrectionDisabled()
                .foregroundStyle(theme.colors.text.color).accessibilityIdentifier(id)
        }.frame(minHeight: 44)
    }
}

/// On, Partly on, or Off at a glance, beside the chevron into the partner.
private struct StatusTag: View {
    let status: String
    let off: Bool
    @Environment(\.consentTheme) private var theme
    var body: some View {
        Text(status).font(theme.font(.caption, weight: .semibold))
            .foregroundStyle(off ? theme.colors.textMuted.color : theme.activeStatusChipLabel.color)
            .padding(.horizontal, 8).padding(.vertical, 4)
            .background(off ? theme.colors.text.color.opacity(0.06) : theme.activeStatusChipFill.color, in: Capsule())
    }
}

private struct TrailingIconLabelStyle: LabelStyle {
    func makeBody(configuration: Configuration) -> some View {
        HStack(spacing: 6) { configuration.title; configuration.icon }
    }
}

/// One partner in a list: its name and purpose summary, and its status.
private struct PartnerRow: View {
    let name: String
    let summary: String
    let status: String
    let off: Bool
    let statusID: String
    @Environment(\.consentTheme) private var theme
    var body: some View {
        HStack(alignment: .center, spacing: 12) {
            VStack(alignment: .leading, spacing: 4) {
                Text(name).font(theme.font(.subheadline, weight: .medium)).foregroundStyle(theme.colors.text.color)
                Text(summary).font(theme.font(.caption)).foregroundStyle(theme.colors.textMuted.color)
            }
            Spacer(minLength: 0)
            StatusTag(status: status, off: off).accessibilityIdentifier(statusID)
        }.padding(.vertical, 4)
    }
}

/// The pages a TCF second layer leads to share the list's look.
private struct PartnerPageStyle: ViewModifier {
    let title: String
    let id: String
    @Environment(\.consentTheme) private var theme
    func body(content: Content) -> some View {
        content
            .listStyle(.insetGrouped).scrollContentBackground(.hidden).modifier(SectionSpacing())
            .font(theme.font(.subheadline)).foregroundStyle(theme.colors.text.color)
            .navigationTitle(title).navigationBarTitleDisplayMode(.inline)
            .scrollDismissesKeyboard(.immediately).accessibilityIdentifier(id)
    }
}

/// Registered partners, by name, each leading to its page. Google's ad tech providers and custom
/// partners follow on pages of their own, apart from IAB partners.
private struct VendorList: View {
    @ObservedObject var presenter: ConsentPresenter
    @State var purpose: Int?
    @State private var search = ""
    @Environment(\.consentTheme) private var theme
    var body: some View {
        let copy = presenter.iabCopy
        let iab = presenter.iabSettings
        List {
            Section {
                SearchField(placeholder: copy.appSearchPartners, text: $search, id: "inth.iab.vendors.search")
                if let purpose {
                    Button {
                        self.purpose = nil
                    } label: {
                        Label(copy.format(copy.appPurposeFilter, ["purpose": iab?.disclosure.list.purposes[purpose]?.name ?? ""]), systemImage: "xmark.circle.fill")
                            .labelStyle(TrailingIconLabelStyle())
                    }.buttonStyle(TextLinkStyle()).accessibilityIdentifier("inth.iab.vendors.filter.purpose.clear")
                }
            }.listRowBackground(theme.colors.surface.color)
            let vendors = (iab?.vendors(purposeId: purpose) ?? []).filter { search.isEmpty || $0.name.localizedStandardContains(search) }
            Section {
                if vendors.isEmpty {
                    Text(copy.format(copy.appNoPartnersMatch, ["search": search])).foregroundStyle(theme.colors.textMuted.color).accessibilityIdentifier("inth.iab.vendors.empty")
                }
                ForEach(vendors) { vendor in
                    NavigationLink(value: Destination.vendor(vendor.id)) {
                        PartnerRow(name: vendor.name, summary: vendor.summary, status: vendor.statusLabel, off: vendor.status == .off,
                            statusID: "inth.iab.vendors.vendor.\(vendor.id).status")
                    }.accessibilityIdentifier("inth.iab.vendors.vendor.\(vendor.id)")
                }
            } header: { SectionLabel("\(copy.appIabPartners) (\(vendors.count))") }
                .listRowBackground(theme.colors.surface.color)
            // The first layer's partner count includes these, so the list it opens leads to them.
            if purpose.map(adTechProviderPurposeIds.contains) ?? true, search.isEmpty, let providers = iab?.disclosure.adTechProviders, !providers.isEmpty {
                Section {
                    NavigationLink(value: Destination.providers) {
                        PartnerLinkRow(symbol: SummarySymbols.adTechProviders, title: copy.preferenceCenterVendorListAdTechProvidersHeading, count: providers.count)
                    }.accessibilityIdentifier("inth.iab.vendors.other-partners")
                } footer: { SectionNote(copy.preferenceCenterVendorListAdTechProvidersNotice) }
                    .listRowBackground(theme.colors.surface.color)
            }
            let custom = (iab?.disclosure.customVendors ?? []).filter { vendor in
                purpose.map { vendor.purposes.contains($0) || vendor.legIntPurposes.contains($0) } ?? true
            }
            if search.isEmpty, !custom.isEmpty {
                Section {
                    NavigationLink(value: Destination.customVendors(purpose)) {
                        PartnerLinkRow(symbol: SummarySymbols.customPartners, title: copy.preferenceCenterVendorListCustomVendorsHeading, count: custom.count)
                    }.accessibilityIdentifier("inth.iab.vendors.custom-partners")
                } footer: { SectionNote(copy.preferenceCenterVendorListCustomVendorsNotice) }
                    .listRowBackground(theme.colors.surface.color)
            }
        }
        .modifier(PartnerPageStyle(title: copy.appIabPartners, id: "inth.iab.vendors"))
    }
}

/// One registered partner: its links, its consent and legitimate-interest switches, everything
/// it declares, how long it keeps data and what it stores on the device.
private struct VendorDetails: View {
    @ObservedObject var presenter: ConsentPresenter
    let id: Int
    @Environment(\.consentTheme) private var theme
    private var copy: IABCopy { presenter.iabCopy }
    var body: some View {
        let row = presenter.iabSettings?.vendor(id)
        List {
            if let row {
                let vendor = row.details
                links(vendor)
                selections(vendor, row)
                otherDisclosures(vendor)
                retention(vendor)
                storage(vendor)
            }
        }
        .modifier(PartnerPageStyle(title: row?.name ?? copy.appPartner, id: "inth.iab.vendor.\(id)"))
    }
    private func links(_ vendor: IABVendorContent) -> some View {
        Section {
            if let url = vendor.privacyPolicy { Link(copy.preferenceCenterVendorListPrivacyPolicy, destination: url).buttonStyle(TextLinkStyle(style: .subheadline)).accessibilityIdentifier("inth.iab.vendor.\(id).privacy-link") }
            if let url = vendor.legitimateInterestClaim { Link(copy.appLegitimateInterestStatement, destination: url).buttonStyle(TextLinkStyle(style: .subheadline)).accessibilityIdentifier("inth.iab.vendor.\(id).li-claim-link") }
        }.listRowBackground(theme.colors.surface.color)
    }
    private func selections(_ vendor: IABVendorContent, _ row: IABVendorRow) -> some View {
        Section {
            if let consent = row.consent {
                ConsentToggle(isOn: Binding(get: { consent }, set: { row.setConsent($0) })) {
                    RowLabel(title: copy.appConsent, description: vendor.consentPurposes.joined(separator: ", "))
                }.accessibilityIdentifier("inth.iab.vendor.\(id).consent")
            }
            if let interest = row.legitimateInterest {
                ConsentToggle(isOn: Binding(get: { interest }, set: { row.setLegitimateInterest($0) })) {
                    RowLabel(title: copy.preferenceCenterPurposeItemLegitimateInterest, description: vendor.legitimateInterestPurposes.joined(separator: ", "), note: copy.appTurnOffToObject)
                }.accessibilityIdentifier("inth.iab.vendor.\(id).li")
            }
            if !vendor.notAllowedPurposes.isEmpty {
                Text(copy.format(copy.appNotAllowedPurposes, ["purposes": vendor.notAllowedPurposes.joined(separator: ", ")])).foregroundStyle(theme.colors.textMuted.color)
                    .accessibilityIdentifier("inth.iab.vendor.\(id).not-allowed")
            }
        } header: { SectionLabel(copy.appYourChoices) }
            .listRowBackground(theme.colors.surface.color)
            .disabled(!row.isEnabled)
    }
    private func noChoice(_ name: String) -> some View {
        ReadOnlyStatusRow(label: Text(name),
            status: Text(copy.appNoChoice).font(theme.font(.footnote)).foregroundStyle(theme.colors.textMuted.color))
    }
    @ViewBuilder private func otherDisclosures(_ vendor: IABVendorContent) -> some View {
        if !vendor.specialPurposes.isEmpty {
            Section { ForEach(vendor.specialPurposes, id: \.self) { noChoice($0) } } header: { SectionLabel(copy.preferenceCenterVendorListSpecialPurposes) }
                .listRowBackground(theme.colors.surface.color)
        }
        if !vendor.features.isEmpty {
            Section {
                ForEach(vendor.features) { item in ReadOnlyDefinition(item: item, id: "inth.iab.vendor.\(vendor.id).feature.\(item.id)") }
            } header: { SectionLabel(copy.preferenceCenterFeaturesTitle) } footer: {
                SectionNote(vendor.featuresStandardText).accessibilityIdentifier("inth.iab.vendor.\(vendor.id).features-standard-text")
            }
                .listRowBackground(theme.colors.surface.color)
        }
        if !vendor.specialFeatureIds.isEmpty {
            let optIns = presenter.iabSettings?.choices.specialFeatureOptIns ?? []
            Section {
                ForEach(Array(zip(vendor.specialFeatureIds, vendor.specialFeatures)), id: \.0) { feature, name in
                    ReadOnlyStatusRow(label: Text(name),
                        status: Text(optIns.contains(feature) ? copy.appOn : copy.appOff).font(theme.font(.footnote)).foregroundStyle(theme.colors.textMuted.color))
                }
            } header: { SectionLabel(copy.preferenceCenterVendorListSpecialFeatures) } footer: { SectionNote(copy.appSpecialFeaturesElsewhere) }
                .listRowBackground(theme.colors.surface.color)
        }
        if !vendor.dataCategories.isEmpty {
            Section { ForEach(vendor.dataCategories, id: \.self) { Text($0) } } header: { SectionLabel(copy.appDataCollected) }
                .listRowBackground(theme.colors.surface.color)
        }
    }
    private func retention(_ vendor: IABVendorContent) -> some View {
        Section {
            if vendor.retention.isEmpty { Text(copy.appRetentionNotProvided).foregroundStyle(theme.colors.textMuted.color) }
            ForEach(Array(vendor.retention.enumerated()), id: \.offset) { _, row in LabeledContent(row.label, value: row.value) }
        } header: { SectionLabel(copy.appRetentionTitle) }
            .listRowBackground(theme.colors.surface.color)
            .accessibilityIdentifier("inth.iab.vendor.\(id).retention")
    }
    private func storage(_ vendor: IABVendorContent) -> some View {
        Section {
            if !vendor.storesOnDevice { Text(copy.appNoDeviceStorage) }
            ForEach(Array(vendor.storage.enumerated()), id: \.offset) { _, row in LabeledContent(row.label, value: row.value) }
            if let url = vendor.storageDisclosure { Link(copy.appDeviceStorageDetails, destination: url).buttonStyle(TextLinkStyle(style: .subheadline)) }
        } header: { SectionLabel(copy.appDeviceStorage) }
            .listRowBackground(theme.colors.surface.color)
            .accessibilityIdentifier("inth.iab.vendor.\(id).storage")
    }
}

/// Custom partners: not registered with IAB and not in the TC String, so on a page of their own.
private struct CustomVendorList: View {
    @ObservedObject var presenter: ConsentPresenter
    let purpose: Int?
    @State private var search = ""
    @Environment(\.consentTheme) private var theme
    var body: some View {
        let copy = presenter.iabCopy
        List {
            Section {
                SearchField(placeholder: copy.appSearchPartners, text: $search, id: "inth.iab.custom-vendors.search")
            } footer: {
                SectionNote(copy.preferenceCenterVendorListCustomVendorsNotice).accessibilityIdentifier("inth.iab.custom-vendors.intro")
            }.listRowBackground(theme.colors.surface.color)
            let vendors = (presenter.iabSettings?.customVendors ?? []).filter { row in
                (search.isEmpty || row.name.localizedStandardContains(search))
                    && (purpose.map { row.vendor.purposes.contains($0) || row.vendor.legIntPurposes.contains($0) } ?? true)
            }.sorted { $0.name.localizedStandardCompare($1.name) == .orderedAscending }
            Section {
                if vendors.isEmpty {
                    Text(copy.format(copy.appNoPartnersMatch, ["search": search])).foregroundStyle(theme.colors.textMuted.color).accessibilityIdentifier("inth.iab.custom-vendors.empty")
                }
                ForEach(vendors) { vendor in
                    NavigationLink(value: Destination.customVendor(vendor.id)) {
                        PartnerRow(name: vendor.name, summary: vendor.summary, status: vendor.statusLabel, off: vendor.status == .off,
                            statusID: "inth.iab.custom-vendors.vendor.\(vendor.id).status")
                    }.accessibilityIdentifier("inth.iab.custom-vendors.vendor.\(vendor.id)")
                }
            }.listRowBackground(theme.colors.surface.color)
        }
        .modifier(PartnerPageStyle(title: copy.preferenceCenterVendorListCustomVendorsHeading, id: "inth.iab.custom-vendors"))
    }
}

private struct CustomVendorDetails: View {
    @ObservedObject var presenter: ConsentPresenter
    let id: String
    @Environment(\.consentTheme) private var theme
    private var copy: IABCopy { presenter.iabCopy }
    var body: some View {
        let row = presenter.iabSettings?.customVendors.first { $0.id == id }
        List {
            if let row {
                let vendor = row.details
                Section {
                    Text(vendor.note).foregroundStyle(theme.colors.textMuted.color).accessibilityIdentifier("inth.iab.custom-vendor.\(id).note")
                    if let description = vendor.description { Text(description) }
                    if let url = vendor.privacyPolicy { Link(copy.preferenceCenterVendorListPrivacyPolicy, destination: url).buttonStyle(TextLinkStyle(style: .subheadline)).accessibilityIdentifier("inth.iab.custom-vendor.\(id).privacy-link") }
                }.listRowBackground(theme.colors.surface.color)
                Section {
                    if let consent = row.consent {
                        ConsentToggle(isOn: Binding(get: { consent }, set: { row.setConsent($0) })) {
                            RowLabel(title: copy.appConsent, description: vendor.consentPurposes.joined(separator: ", "))
                        }.accessibilityIdentifier("inth.iab.custom-vendor.\(id).consent")
                    }
                    if let interest = row.legitimateInterest {
                        ConsentToggle(isOn: Binding(get: { interest }, set: { row.setLegitimateInterest($0) })) {
                            RowLabel(title: copy.preferenceCenterPurposeItemLegitimateInterest, description: vendor.legitimateInterestPurposes.joined(separator: ", "), note: copy.appTurnOffToObject)
                        }.accessibilityIdentifier("inth.iab.custom-vendor.\(id).li")
                    }
                } header: { SectionLabel(copy.appYourChoices) }
                    .listRowBackground(theme.colors.surface.color)
                    .disabled(!row.isEnabled)
                if !vendor.features.isEmpty {
                    Section {
                        ForEach(vendor.features) { item in ReadOnlyDefinition(item: item, id: "inth.iab.custom-vendor.\(id).feature.\(item.id)") }
                    } header: { SectionLabel(copy.preferenceCenterFeaturesTitle) } footer: { SectionNote(vendor.featuresStandardText) }
                        .listRowBackground(theme.colors.surface.color)
                }
                if !vendor.dataCategories.isEmpty {
                    Section { ForEach(vendor.dataCategories, id: \.self) { Text($0) } } header: { SectionLabel(copy.appDataCollected) }
                        .listRowBackground(theme.colors.surface.color)
                }
                Section {
                    if vendor.retention.isEmpty { Text(copy.appRetentionNotProvided).foregroundStyle(theme.colors.textMuted.color) }
                    ForEach(Array(vendor.retention.enumerated()), id: \.offset) { _, row in LabeledContent(row.label, value: row.value) }
                } header: { SectionLabel(copy.appRetentionTitle) }
                    .listRowBackground(theme.colors.surface.color)
                Section {
                    if !vendor.storesOnDevice { Text(copy.appNoDeviceStorage) }
                    ForEach(Array(vendor.storage.enumerated()), id: \.offset) { _, row in LabeledContent(row.label, value: row.value) }
                } header: { SectionLabel(copy.appDeviceStorage) }
                    .listRowBackground(theme.colors.surface.color)
            }
        }
        .modifier(PartnerPageStyle(title: row?.name ?? copy.appPartner, id: "inth.iab.custom-vendor.\(id)"))
    }
}

/// Google's ad tech providers: a consent switch each, recorded in the AC string, and why they stay
/// off while purposes 1, 3 and 4 lack consent.
private struct ProviderList: View {
    @ObservedObject var presenter: ConsentPresenter
    @State private var search = ""
    @Environment(\.consentTheme) private var theme
    var body: some View {
        let copy = presenter.iabCopy
        let iab = presenter.iabSettings
        List {
            Section {
                SearchField(placeholder: copy.appSearchOtherPartners, text: $search, id: "inth.ac.search")
            } footer: {
                SectionNote(iab?.adTechProvidersNotice ?? copy.preferenceCenterVendorListAdTechProvidersNotice).accessibilityIdentifier("inth.ac.intro")
            }.listRowBackground(theme.colors.surface.color)
            let providers = (iab?.adTechProviders ?? []).filter { search.isEmpty || $0.name.localizedStandardContains(search) }
                .sorted { $0.name.localizedStandardCompare($1.name) == .orderedAscending }
            Section {
                if providers.isEmpty { Text(copy.format(copy.appNoPartnersMatch, ["search": search])).foregroundStyle(theme.colors.textMuted.color).accessibilityIdentifier("inth.ac.empty") }
                ForEach(providers) { provider in
                    VStack(alignment: .leading, spacing: 0) {
                        ConsentToggle(isOn: Binding(get: { provider.consent }, set: { provider.setConsent($0) })) {
                            Text(provider.name).font(theme.font(.subheadline, weight: .medium)).foregroundStyle(theme.colors.text.color)
                        }.accessibilityIdentifier("inth.ac.provider.\(provider.id).switch")
                        if let url = provider.policyURL {
                            Link(copy.preferenceCenterVendorListPrivacyPolicy, destination: url).buttonStyle(TextLinkStyle()).accessibilityIdentifier("inth.ac.provider.\(provider.id).privacy-link")
                        }
                    }.disabled(!provider.isEnabled)
                }
            } header: { SectionLabel("\(copy.preferenceCenterVendorListAdTechProvidersHeading) (\(providers.count))") }
                .listRowBackground(theme.colors.surface.color)
        }
        .modifier(PartnerPageStyle(title: copy.preferenceCenterVendorListAdTechProvidersHeading, id: "inth.ac"))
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

import CoreGraphics

/// Vertical budget for `FirstLayerCard`: caps the whole card (plus the branding pill above it) to
/// the available safe-area height, keeping the 60% text cap at normal sizes and folding the footer
/// into the scroll view when the remaining text slot would drop below a usable minimum.
struct FirstLayerCardLayout: Equatable {
    /// Maximum height the card container itself may take without overflowing the screen top.
    let maxCardHeight: CGFloat
    /// Fixed height for the scrolling text slot when the footer stays pinned below it; `nil` when
    /// the footer scrolls with the text inside a single scroll view.
    let pinnedContentHeight: CGFloat?

    var scrollsFooter: Bool { pinnedContentHeight == nil }

    static let minimumPinnedTextHeight: CGFloat = 120
    static let normalContentCapFraction: CGFloat = 0.6

    static func resolve(
        availableHeight: CGFloat,
        contentHeight: CGFloat,
        footerHeight: CGFloat,
        pillClearance: CGFloat,
        verticalMargins: CGFloat
    ) -> FirstLayerCardLayout {
        let maxCardHeight = max(0, availableHeight - pillClearance - verticalMargins)
        let remainingForText = maxCardHeight - footerHeight
        if remainingForText >= minimumPinnedTextHeight {
            let textLimit = min(availableHeight * normalContentCapFraction, remainingForText)
            let clamped = contentHeight > 0 ? min(contentHeight, textLimit) : 0
            return FirstLayerCardLayout(maxCardHeight: maxCardHeight, pinnedContentHeight: max(0, clamped))
        }
        return FirstLayerCardLayout(maxCardHeight: maxCardHeight, pinnedContentHeight: nil)
    }

    func combinedScrollHeight(contentHeight: CGFloat, footerHeight: CGFloat) -> CGFloat {
        let total = contentHeight + footerHeight
        return total > 0 ? min(total, maxCardHeight) : maxCardHeight
    }
}
