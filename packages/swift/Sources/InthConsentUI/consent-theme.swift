import Combine
import Foundation
#if canImport(InthCore)
import InthCore
#endif
#if canImport(SwiftUI) && canImport(UIKit)
import SwiftUI
import UIKit
#endif

/// One colour with a light and a dark value, each an sRGB `0xRRGGBB`.
public struct ConsentThemeColor: Equatable, Hashable, Sendable {
    public var light: UInt32
    public var dark: UInt32

    /// - Parameters:
    ///   - light: Colour in the light appearance.
    ///   - dark: Colour in the dark appearance. Defaults to `light`.
    public init(light: UInt32, dark: UInt32? = nil) {
        self.light = light
        self.dark = dark ?? light
    }

    /// Parse `#RRGGBB`, `RRGGBB`, or `#RRGGBB,#RRGGBB` (light, dark).
    /// - Returns: `nil` for anything that is not one or two six-digit hex colours.
    public init?(hex text: String) {
        let parts = text.split(separator: ",", omittingEmptySubsequences: false).map { ConsentThemeColor.hex($0) }
        guard parts.count == 1 || parts.count == 2, parts.allSatisfy({ $0 != nil }) else { return nil }
        self.init(light: parts[0]!, dark: parts.count == 2 ? parts[1]! : nil)
    }

    private static func hex(_ raw: Substring) -> UInt32? {
        var text = raw.trimmingCharacters(in: .whitespaces)
        if text.hasPrefix("#") { text.removeFirst() }
        guard text.count == 6, let value = UInt32(text, radix: 16) else { return nil }
        return value
    }

    /// This colour moved `fraction` of the way toward `other` in each appearance, in sRGB.
    /// - Parameters:
    ///   - other: The colour to move toward.
    ///   - fraction: `0` keeps this colour; `1` is `other`. Values outside `0...1` are clamped.
    /// - Returns: A colour whose light and dark values are each blended separately.
    public func blended(toward other: ConsentThemeColor, fraction: Double) -> ConsentThemeColor {
        ConsentThemeColor(light: Self.mix(light, other.light, fraction), dark: Self.mix(dark, other.dark, fraction))
    }

    private static func mix(_ from: UInt32, _ to: UInt32, _ fraction: Double) -> UInt32 {
        let amount = min(max(fraction, 0), 1)
        func channel(_ shift: UInt32) -> UInt32 {
            let start = Double((from >> shift) & 255), end = Double((to >> shift) & 255)
            return UInt32((start + (end - start) * amount).rounded()) << shift
        }
        return channel(16) | channel(8) | channel(0)
    }

    #if canImport(SwiftUI) && canImport(UIKit)
    /// A dynamic colour that follows the trait collection. Every read of the same pair returns the
    /// same instance, so SwiftUI sees an unchanged colour and skips the views that use it.
    public var color: Color { ConsentColorCache.shared.color(light: light, dark: dark) }

    /// The same dynamic colour for UIKit, with `alpha` applied in each appearance.
    func uiColor(alpha: CGFloat = 1) -> UIColor {
        ConsentColorCache.shared.uiColor(light: light, dark: dark, alpha: alpha)
    }
    #endif
}

#if canImport(SwiftUI) && canImport(UIKit)
/// Dynamic colours by light, dark and alpha. A theme has a handful of colours, so the cache
/// stays small; the cap only guards a host that builds colours without end.
private final class ConsentColorCache: @unchecked Sendable {
    static let shared = ConsentColorCache()
    private struct Key: Hashable { let light: UInt32, dark: UInt32, alpha: CGFloat }
    private let lock = NSLock()
    private var uiColors: [Key: UIColor] = [:]
    private var colors: [Key: Color] = [:]

    func uiColor(light: UInt32, dark: UInt32, alpha: CGFloat) -> UIColor {
        let key = Key(light: light, dark: dark, alpha: alpha)
        lock.lock(); defer { lock.unlock() }
        return uiColorLocked(key)
    }

    func color(light: UInt32, dark: UInt32) -> Color {
        let key = Key(light: light, dark: dark, alpha: 1)
        lock.lock(); defer { lock.unlock() }
        if let color = colors[key] { return color }
        if colors.count >= 256 { colors.removeAll() }
        let color = Color(uiColor: uiColorLocked(key))
        colors[key] = color
        return color
    }

    private func uiColorLocked(_ key: Key) -> UIColor {
        if let color = uiColors[key] { return color }
        if uiColors.count >= 256 { uiColors.removeAll() }
        let light = key.light, dark = key.dark, alpha = key.alpha
        let color = UIColor { traits in
            UIColor(rgb: traits.userInterfaceStyle == .dark ? dark : light).withAlphaComponent(alpha)
        }
        uiColors[key] = color
        return color
    }
}
#endif

/// Appearance of the native consent screens. Every value has a c15t default.
///
/// Pass one to `inth(presenter:privacyPolicyURL:theme:)`, set ``current``
/// once at launch, or declare the same values in `Info.plist` under the
/// ``InfoPlistKey`` names. Plist values override ``current``; an explicit theme
/// passed to the root modifier takes precedence over both.
public struct ConsentTheme: Equatable, Sendable {
    /// Semantic colours. Components never use a raw value outside this set. A name that has a web
    /// token is that token's name: `primary` is `--inth-primary`, `textMuted` is `--inth-text-muted`.
    public struct Colors: Equatable, Sendable {
        /// Page background behind every consent screen. No web token.
        public var canvas: ConsentThemeColor
        /// Cards and list rows that sit on the canvas. Web: `--inth-surface`.
        public var surface: ConsentThemeColor
        /// A quieter surface for subordinate content such as the partner purposes list. No web token.
        public var surfaceMuted: ConsentThemeColor
        /// Primary text. Web: `--inth-text`.
        public var text: ConsentThemeColor
        /// Supporting text and section labels. Web: `--inth-text-muted`.
        public var textMuted: ConsentThemeColor
        /// Links, switches, the Save button, and the brand eyebrow. Web: `--inth-primary`.
        public var primary: ConsentThemeColor
        /// Text on `primary`. Web: `--inth-text-on-primary`.
        public var textOnPrimary: ConsentThemeColor
        /// Fill of the two decision buttons. Accept all and Reject all always share it. No web token.
        public var decision: ConsentThemeColor
        /// Text on `decision`. No web token.
        public var textOnDecision: ConsentThemeColor

        public init(canvas: ConsentThemeColor, surface: ConsentThemeColor, surfaceMuted: ConsentThemeColor,
            text: ConsentThemeColor, textMuted: ConsentThemeColor, primary: ConsentThemeColor,
            textOnPrimary: ConsentThemeColor, decision: ConsentThemeColor, textOnDecision: ConsentThemeColor) {
            self.canvas = canvas
            self.surface = surface
            self.surfaceMuted = surfaceMuted
            self.text = text
            self.textMuted = textMuted
            self.primary = primary
            self.textOnPrimary = textOnPrimary
            self.decision = decision
            self.textOnDecision = textOnDecision
        }

        /// Warm paper, ink decisions, and the web's blue for links and switches. `primary` is the
        /// web's `--inth-primary` (`#2563EB`) in light. In dark it is the web's dark
        /// `--inth-primary-text` (`#8AB4FF`), not the dark `--inth-primary` fill (`#2F66DF`):
        /// native draws links in `primary`, and the fill is only about 3.3:1 on the dark surface.
        public static let `default` = Colors(
            canvas: ConsentThemeColor(light: 0xF8F4EE, dark: 0x171411),
            surface: ConsentThemeColor(light: 0xFFFFFF, dark: 0x211D18),
            surfaceMuted: ConsentThemeColor(light: 0xEFE9DF, dark: 0x2B2620),
            text: ConsentThemeColor(light: 0x1E1B17, dark: 0xF3EEE6),
            textMuted: ConsentThemeColor(light: 0x6B655D, dark: 0xA49D93),
            primary: ConsentThemeColor(light: 0x2563EB, dark: 0x8AB4FF),
            textOnPrimary: ConsentThemeColor(light: 0xFFFFFF, dark: 0x0A1033),
            decision: ConsentThemeColor(light: 0x1E1B17, dark: 0xF3EEE6),
            textOnDecision: ConsentThemeColor(light: 0xF8F4EE, dark: 0x171411))
    }

    /// Corner radii in points, named after `--inth-radius-*`.
    public struct Radius: Equatable, Sendable {
        /// Status callouts. `nil` follows `md` minus 2.
        public var sm: CGFloat?
        /// Buttons and cards. Web: `--inth-radius-md`.
        public var md: CGFloat
        /// The notice card and the discard confirmation. `nil` follows `md` plus 6.
        public var lg: CGFloat?

        public init(sm: CGFloat? = nil, md: CGFloat = 14, lg: CGFloat? = nil) {
            self.sm = sm
            self.md = md
            self.lg = lg
        }

        var resolvedSm: CGFloat { sm ?? max(0, md - 2) }
        var resolvedLg: CGFloat { lg ?? md + 6 }
    }

    /// Spacing scale in points, named after `--inth-space-*`. Page gutters, stack gaps and
    /// section padding read it; a control's own inset stays fixed so its tap target keeps its size.
    public struct Spacing: Equatable, Sendable {
        public var xs: CGFloat
        public var sm: CGFloat
        public var md: CGFloat
        public var lg: CGFloat
        public var xl: CGFloat

        public init(xs: CGFloat = 4, sm: CGFloat = 8, md: CGFloat = 16, lg: CGFloat = 24, xl: CGFloat = 32) {
            self.xs = xs
            self.sm = sm
            self.md = md
            self.lg = lg
            self.xl = xl
        }
    }

    /// Type settings, named after the web `typography` tokens.
    public struct Typography: Equatable, Sendable {
        /// Sizes in points at the default Dynamic Type size, named after `--inth-font-size-*`.
        /// `nil` keeps the platform text style. Every text role in a group scales with its token,
        /// so the hierarchy inside the group holds, and Dynamic Type still applies on top.
        public struct FontSize: Equatable, Sendable {
            /// Supporting text, footnotes and captions. The platform default is 15 (subheadline).
            public var sm: CGFloat?
            /// Body text, row titles and buttons. The platform default is 17 (body).
            public var base: CGFloat?
            /// The first-layer headline. The platform default is 34 (large title).
            public var lg: CGFloat?

            public init(sm: CGFloat? = nil, base: CGFloat? = nil, lg: CGFloat? = nil) {
                self.sm = sm
                self.base = base
                self.lg = lg
            }
        }

        /// PostScript name of a font the app bundles, for every text role except the headline.
        /// `nil` is the system face. Web: `--inth-font-family`.
        public var fontFamily: String?
        /// Typeface of the first-layer headline. No web token.
        public var headlineFont: HeadlineFont
        public var fontSize: FontSize

        public init(fontFamily: String? = nil, headlineFont: HeadlineFont = .sansSerif, fontSize: FontSize = FontSize()) {
            self.fontFamily = fontFamily
            self.headlineFont = headlineFont
            self.fontSize = fontSize
        }
    }

    /// Parts a theme can restyle one at a time, named after the web `slots`.
    public enum Slot: String, CaseIterable, Sendable {
        /// The first-layer headline.
        case consentBannerTitle
        /// The sentence under the first-layer headline.
        case consentBannerDescription
        /// Accept all and Reject all, and the other filled decisions. Both always share it.
        case buttonPrimary
        /// Outlined actions such as Customize and Privacy settings.
        case buttonSecondary
    }

    /// One part's overrides. Each field names the CSS property a web slot's `style` would set,
    /// and `nil` keeps the theme value. A field the part does not draw is ignored.
    public struct SlotStyle: Equatable, Sendable {
        /// Text colour.
        public var color: ConsentThemeColor?
        /// Fill of a button.
        public var backgroundColor: ConsentThemeColor?
        /// Corner radius of a button, in points.
        public var borderRadius: CGFloat?
        /// Text size in points at the default Dynamic Type size.
        public var fontSize: CGFloat?

        public init(color: ConsentThemeColor? = nil, backgroundColor: ConsentThemeColor? = nil,
            borderRadius: CGFloat? = nil, fontSize: CGFloat? = nil) {
            self.color = color
            self.backgroundColor = backgroundColor
            self.borderRadius = borderRadius
            self.fontSize = fontSize
        }
    }

    /// Typeface of the first-layer headline. Body text always uses the system face.
    public enum HeadlineFont: Equatable, Sendable {
        /// New York on Apple platforms.
        case serif
        /// SF Rounded.
        case rounded
        /// SF Pro.
        case sansSerif
        /// A font the app bundles, by PostScript name.
        case custom(String)

        init(name: String) {
            switch name.lowercased() {
            case "serif": self = .serif
            case "rounded": self = .rounded
            case "sans", "sans-serif", "sansserif", "system": self = .sansSerif
            default: self = .custom(name)
            }
        }
    }

    /// The identity shown above the headline. Defaults to the selected provider logo and a
    /// placeholder name. Supply app assets and a name to replace either value.
    public struct Brand: Equatable, Sendable {
        /// Short name shown as an eyebrow above the headline. `nil` shows a placeholder in the
        /// policy's language.
        public var name: String?
        /// Asset-catalogue image name for the mark. `nil` uses the selected provider logo. A missing explicit
        /// asset shows a drawn tile with the name's initial. Rendered 56pt square with the icon mask.
        public var markImageName: String?
        /// `true` shows no identity at all: the headline starts the page.
        public var isHidden: Bool

        public init(name: String? = nil, markImageName: String? = nil, isHidden: Bool = false) {
            self.name = name
            self.markImageName = markImageName
            self.isHidden = isHidden
        }

        /// No app mark or name above the headline.
        public static let hidden = Brand(isHidden: true)
    }

    /// Who the provider tag names, separate from the app's ``Brand``. The Inth backend
    /// picks it; see ``ConsentBranding``.
    public enum Branding: Equatable, Sendable {
        /// The bundled Inth mark and name. The mobile SDKs draw no other provider's mark.
        case inth

        /// The provider name displayed and announced in the provider tag.
        public var name: String {
            switch self {
            case .inth: return "Inth"
            }
        }

        /// The site the Consent-by pill opens, as the web tag links it.
        var site: URL {
            switch self {
            case .inth: return URL(string: "https://inth.com")!
            }
        }
    }

    /// How the first layer and the notice are drawn. The app chooses it; a policy's container,
    /// position and edge style do not apply on mobile. The policy still decides whether the first
    /// layer blocks the app, whichever presentation is chosen.
    public enum Presentation: String, CaseIterable, Sendable {
        /// A full page. The default. A policy that does not block gets a close button.
        case fullPage
        /// A card at the bottom of the screen, over the app. A policy that does not block leaves
        /// the app usable behind it, with no scrim, and gets a close button; one that blocks dims
        /// the app and closes only with a choice.
        case card

        /// A value from `Info.plist`: `fullPage` or `card`, any case. The retired `firstLayer`
        /// values still read: `page` as the full page, `sheet` and `prompt` as the card.
        init?(plist value: String) {
            switch value.lowercased() {
            case "fullpage", "page": self = .fullPage
            case "card", "sheet", "prompt": self = .card
            default: return nil
            }
        }
    }

    /// Where Save Settings sits in Privacy Settings. Reject All and Accept All stay together at the
    /// bottom either way. At accessibility text sizes Save is always at the bottom.
    public enum SavePlacement: String, CaseIterable, Sendable {
        /// A full-width button under Reject All and Accept All.
        case bottom
        /// A text button at the trailing end of the navigation bar. The default.
        case top
    }

    /// Where the stock colours come from. A theme whose ``colors`` a host has set keeps them.
    public enum Appearance: String, CaseIterable, Sendable {
        /// Warm paper and ink.
        case paper
        /// The platform's own backgrounds and text colours with the app's accent colour, and a
        /// centred first-layer page. The default.
        case system
    }

    /// First-layer copy a host may replace. Decision labels are not here on purpose. A `nil` field
    /// shows the stock copy from `@inth/sdk-translations` in the policy's language; a host string is
    /// shown as given in every language.
    public struct Copy: Equatable, Sendable {
        /// The headline. Keep it short: it is set in display type.
        public var headline: String?
        /// The sentence under the headline. Partner and category details stay native.
        public var introduction: String?

        public init(headline: String? = nil, introduction: String? = nil) {
            self.headline = headline
            self.introduction = introduction
        }

        /// The stock copy, translated.
        public static let `default` = Copy()
    }

    public var colors: Colors
    public var radius: Radius
    public var spacing: Spacing
    public var typography: Typography
    /// Per-part overrides on top of the tokens.
    public var slots: [Slot: SlotStyle]
    public var brand: Brand
    public var copy: Copy
    /// The provider tag, as the Inth backend's `branding` names it. An app cannot hide or
    /// rename it: the presenter sets it from the snapshot, as the web takes it from `/init` alone.
    var tag: ConsentBranding = .default
    /// The provider the tag and the stock identity mark draw: Inth, whatever the backend's
    /// `branding` says, unless it hides the tag.
    var branding: Branding { .inth }
    /// Whether the tag shows.
    var showsBranding: Bool { tag.showsTag }
    /// The provider mark the identity above the title falls back to when the app sets no mark
    /// and has no icon: the Inth mark, or none when the backend's branding hides the tag.
    var identityMark: Branding? { showsBranding ? branding : nil }
    /// How the first layer and the notice are drawn: a full page, the default, or a card. See
    /// ``Presentation``.
    public var presentation: Presentation
    /// Source of the stock colours.
    public var appearance: Appearance
    /// Position of Save Settings in Privacy Settings.
    public var savePlacement: SavePlacement
    /// The button looks a policy's `appearance` asks for. Only ``applyingPolicy(_:host:)`` sets it.
    var policyButtons: PolicyButtons?
    /// The button corners a policy's `buttonRadius` asks for, which then replace the capsule on cards.
    var policyButtonRadius: CGFloat?
    /// The appearances in which a ``FirstLayer/prompt`` card draws `colors.surface` in place of the
    /// system material: those a policy palette gave a surface, whose text colours are chosen for
    /// it. Elsewhere the prompt stays translucent. The system page's footer follows the same
    /// rule. Only ``applyingPolicy(_:host:)`` sets it.
    var promptSurface = PromptCardSurface()
    /// Policy-supplied border colour per appearance (`nil` keeps the stock tint). Only
    /// ``applyingPolicy(_:host:)`` sets it.
    var policyBorder = PolicyBorder()

    public init(colors: Colors = .default, radius: Radius = Radius(), spacing: Spacing = Spacing(),
        typography: Typography = Typography(), slots: [Slot: SlotStyle] = [:],
        brand: Brand = Brand(), copy: Copy = .default,
        presentation: Presentation = .fullPage, appearance: Appearance = .system,
        savePlacement: SavePlacement = .top) {
        self.colors = colors
        self.radius = radius
        self.spacing = spacing
        self.typography = typography
        self.slots = slots
        self.brand = brand
        self.copy = copy
        self.presentation = presentation
        self.appearance = appearance
        self.savePlacement = savePlacement
    }

    /// The overrides for `slot`, or an empty style.
    func slot(_ slot: Slot) -> SlotStyle { slots[slot] ?? SlotStyle() }

    /// The stock theme: the system appearance, with Save Settings in the navigation bar.
    public static let `default` = ConsentTheme()

    /// The theme hosts that present without passing one get. Set it once at launch.
    @MainActor public static var current = ConsentTheme.default

    /// `Info.plist` keys. Each colour is `#RRGGBB` or `#RRGGBB,#RRGGBB` (light, dark). Each
    /// size is a number of points.
    public enum InfoPlistKey {
        public static let primary = "com.inth.consent.primary"
        public static let textOnPrimary = "com.inth.consent.textOnPrimary"
        public static let canvas = "com.inth.consent.canvas"
        public static let surface = "com.inth.consent.surface"
        public static let surfaceMuted = "com.inth.consent.surfaceMuted"
        public static let text = "com.inth.consent.text"
        public static let textMuted = "com.inth.consent.textMuted"
        public static let decision = "com.inth.consent.decision"
        public static let textOnDecision = "com.inth.consent.textOnDecision"
        public static let radiusSm = "com.inth.consent.radiusSm"
        public static let radiusMd = "com.inth.consent.radiusMd"
        public static let radiusLg = "com.inth.consent.radiusLg"
        public static let spaceXs = "com.inth.consent.spaceXs"
        public static let spaceSm = "com.inth.consent.spaceSm"
        public static let spaceMd = "com.inth.consent.spaceMd"
        public static let spaceLg = "com.inth.consent.spaceLg"
        public static let spaceXl = "com.inth.consent.spaceXl"
        /// A bundled font's PostScript name.
        public static let fontFamily = "com.inth.consent.fontFamily"
        public static let fontSizeSm = "com.inth.consent.fontSizeSm"
        public static let fontSizeBase = "com.inth.consent.fontSizeBase"
        public static let fontSizeLg = "com.inth.consent.fontSizeLg"
        /// `serif`, `rounded`, `sans`, or a bundled font's PostScript name.
        public static let headlineFont = "com.inth.consent.headlineFont"
        /// One slot field, such as `com.inth.consent.buttonPrimary.backgroundColor`. `field` is
        /// `color`, `backgroundColor`, `borderRadius` or `fontSize`.
        public static func slot(_ slot: Slot, _ field: String) -> String { "com.inth.consent.\(slot.rawValue).\(field)" }
        /// A Boolean. `false` hides the app mark and name above the headline.
        public static let brand = "com.inth.consent.brand"
        public static let brandName = "com.inth.consent.brandName"
        /// An asset-catalogue image name.
        public static let brandMark = "com.inth.consent.brandMark"
        public static let headline = "com.inth.consent.headline"
        public static let introduction = "com.inth.consent.introduction"
        /// `fullPage` or `card`.
        public static let presentation = "com.inth.consent.presentation"
        /// The retired key for ``presentation``, still read when that one is absent: `page`,
        /// `sheet` or `prompt`.
        public static let firstLayer = "com.inth.consent.firstLayer"
        /// `c15t` or `system`.
        public static let appearance = "com.inth.consent.appearance"
        /// `bottom` or `top`.
        public static let savePlacement = "com.inth.consent.savePlacement"
    }

    /// Apply any ``InfoPlistKey`` values in `dictionary` over this theme.
    /// Unreadable values keep the existing value; a theme never half-applies.
    public func applying(infoDictionary dictionary: [String: Any]) -> ConsentTheme {
        var theme = self
        func color(_ key: String, _ path: WritableKeyPath<Colors, ConsentThemeColor>) {
            if let text = dictionary[key] as? String, let value = ConsentThemeColor(hex: text) { theme.colors[keyPath: path] = value }
        }
        color(InfoPlistKey.primary, \.primary)
        color(InfoPlistKey.textOnPrimary, \.textOnPrimary)
        color(InfoPlistKey.canvas, \.canvas)
        color(InfoPlistKey.surface, \.surface)
        color(InfoPlistKey.surfaceMuted, \.surfaceMuted)
        color(InfoPlistKey.text, \.text)
        color(InfoPlistKey.textMuted, \.textMuted)
        color(InfoPlistKey.decision, \.decision)
        color(InfoPlistKey.textOnDecision, \.textOnDecision)
        if let value = size(dictionary[InfoPlistKey.radiusSm]) { theme.radius.sm = value }
        if let value = size(dictionary[InfoPlistKey.radiusMd]) { theme.radius.md = value }
        if let value = size(dictionary[InfoPlistKey.radiusLg]) { theme.radius.lg = value }
        if let value = size(dictionary[InfoPlistKey.spaceXs]) { theme.spacing.xs = value }
        if let value = size(dictionary[InfoPlistKey.spaceSm]) { theme.spacing.sm = value }
        if let value = size(dictionary[InfoPlistKey.spaceMd]) { theme.spacing.md = value }
        if let value = size(dictionary[InfoPlistKey.spaceLg]) { theme.spacing.lg = value }
        if let value = size(dictionary[InfoPlistKey.spaceXl]) { theme.spacing.xl = value }
        if let name = string(dictionary[InfoPlistKey.fontFamily]) { theme.typography.fontFamily = name }
        if let value = size(dictionary[InfoPlistKey.fontSizeSm], positive: true) { theme.typography.fontSize.sm = value }
        if let value = size(dictionary[InfoPlistKey.fontSizeBase], positive: true) { theme.typography.fontSize.base = value }
        if let value = size(dictionary[InfoPlistKey.fontSizeLg], positive: true) { theme.typography.fontSize.lg = value }
        if let name = string(dictionary[InfoPlistKey.headlineFont]) { theme.typography.headlineFont = HeadlineFont(name: name) }
        for slot in Slot.allCases {
            var style = theme.slot(slot)
            if let text = dictionary[InfoPlistKey.slot(slot, "color")] as? String, let value = ConsentThemeColor(hex: text) { style.color = value }
            if let text = dictionary[InfoPlistKey.slot(slot, "backgroundColor")] as? String, let value = ConsentThemeColor(hex: text) {
                style.backgroundColor = value
            }
            if let value = size(dictionary[InfoPlistKey.slot(slot, "borderRadius")]) { style.borderRadius = value }
            if let value = size(dictionary[InfoPlistKey.slot(slot, "fontSize")], positive: true) { style.fontSize = value }
            if style != SlotStyle() { theme.slots[slot] = style }
        }
        if let name = string(dictionary[InfoPlistKey.brandName]) { theme.brand.name = name }
        if let name = string(dictionary[InfoPlistKey.brandMark]) { theme.brand.markImageName = name }
        if let flag = flag(dictionary[InfoPlistKey.brand]) { theme.brand.isHidden = !flag }
        if let text = string(dictionary[InfoPlistKey.headline]) { theme.copy.headline = text }
        if let text = string(dictionary[InfoPlistKey.introduction]) { theme.copy.introduction = text }
        if let presentation = (string(dictionary[InfoPlistKey.presentation]) ?? string(dictionary[InfoPlistKey.firstLayer]))
            .flatMap(Presentation.init(plist:)) { theme.presentation = presentation }
        if let appearance = string(dictionary[InfoPlistKey.appearance]).flatMap({ Appearance(rawValue: $0.lowercased()) }) { theme.appearance = appearance }
        if let placement = string(dictionary[InfoPlistKey.savePlacement]).flatMap({ SavePlacement(rawValue: $0.lowercased()) }) { theme.savePlacement = placement }
        return theme
    }

    /// A plist number, or a string holding one, that is finite and at least 0 (above 0 when
    /// `positive`). Anything else is unreadable.
    private func size(_ value: Any?, positive: Bool = false) -> CGFloat? {
        let number: Double?
        if let value = value as? NSNumber, CFGetTypeID(value) != CFBooleanGetTypeID() {
            number = value.doubleValue
        } else if let text = string(value) {
            number = Double(text)
        } else {
            number = nil
        }
        guard let number, number.isFinite, positive ? number > 0 : number >= 0 else { return nil }
        return CGFloat(number)
    }

    private func string(_ value: Any?) -> String? {
        guard let text = (value as? String)?.trimmingCharacters(in: .whitespacesAndNewlines), !text.isEmpty else { return nil }
        return text
    }

    /// A plist Boolean, or the spellings a hand-typed value takes. Anything else is unreadable.
    private func flag(_ value: Any?) -> Bool? {
        if let flag = value as? Bool { return flag }
        switch string(value)?.lowercased() {
        case "true", "1", "yes": return true
        case "false", "0", "no": return false
        default: return nil
        }
    }

    /// ``current`` with the bundle's `Info.plist` values applied over it, followed by any
    /// runtime overlay set via ``runtimeOverlayJSON``.
    @MainActor public static func resolved(bundle: Bundle = .main) -> ConsentTheme {
        let buildTime = current.applying(infoDictionary: bundle.infoDictionary ?? [:])
        guard let overlay = ConsentThemeRuntime.shared.object else { return buildTime }
        return buildTime.applying(runtimeTheme: overlay)
    }

    /// Live runtime theme overlay JSON applied on top of `Info.plist` (such as from React Native
    /// or NitroUI `<InthProvider theme={...}>`), so Fast Refresh updates the native consent
    /// screens immediately without rebuilding the binary. Setting `nil` restores the build-time
    /// theme.
    @MainActor public static var runtimeOverlayJSON: String? {
        get { ConsentThemeRuntime.shared.json }
        set { ConsentThemeRuntime.shared.set(newValue) }
    }

    /// Apply a runtime `ConsentThemeOptions` JSON payload over this theme.
    /// Unreadable fields keep their existing value; a theme never half-applies.
    public func applying(runtimeJSON json: String) -> ConsentTheme {
        guard let data = json.data(using: .utf8),
              let object = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { return self }
        return applying(runtimeTheme: object)
    }

    /// Apply a decoded runtime `ConsentThemeOptions` dictionary over this theme.
    func applying(runtimeTheme object: [String: Any]) -> ConsentTheme {
        var theme = self
        let lightColors = object["colors"] as? [String: Any]
        let darkColors = object["dark"] as? [String: Any]

        func singleHex(_ value: Any?) -> UInt32? {
            guard let text = value as? String, !text.contains(","),
                  let parsed = ConsentThemeColor(hex: text) else { return nil }
            return parsed.light
        }

        func applyColor(_ key: String, _ path: WritableKeyPath<Colors, ConsentThemeColor>) {
            let light = singleHex(lightColors?[key])
            let dark = singleHex(darkColors?[key])
            if let light {
                theme.colors[keyPath: path] = ConsentThemeColor(light: light, dark: dark ?? light)
            } else if let dark {
                theme.colors[keyPath: path].dark = dark
            }
        }

        applyColor("primary", \.primary)
        applyColor("textOnPrimary", \.textOnPrimary)
        applyColor("canvas", \.canvas)
        applyColor("surface", \.surface)
        applyColor("surfaceMuted", \.surfaceMuted)
        applyColor("text", \.text)
        applyColor("textMuted", \.textMuted)
        applyColor("decision", \.decision)
        applyColor("textOnDecision", \.textOnDecision)

        if let radius = object["radius"] as? [String: Any] {
            if let value = size(radius["sm"]) { theme.radius.sm = value }
            if let value = size(radius["md"]) { theme.radius.md = value }
            if let value = size(radius["lg"]) { theme.radius.lg = value }
        }

        if let spacing = object["spacing"] as? [String: Any] {
            if let value = size(spacing["xs"]) { theme.spacing.xs = value }
            if let value = size(spacing["sm"]) { theme.spacing.sm = value }
            if let value = size(spacing["md"]) { theme.spacing.md = value }
            if let value = size(spacing["lg"]) { theme.spacing.lg = value }
            if let value = size(spacing["xl"]) { theme.spacing.xl = value }
        }

        if let typography = object["typography"] as? [String: Any] {
            if let name = fontName(typography["fontFamily"]) { theme.typography.fontFamily = name }
            if let name = fontName(typography["headlineFont"]) { theme.typography.headlineFont = HeadlineFont(name: name) }
            if let fontSize = typography["fontSize"] as? [String: Any] {
                if let value = size(fontSize["sm"], positive: true) { theme.typography.fontSize.sm = value }
                if let value = size(fontSize["base"], positive: true) { theme.typography.fontSize.base = value }
                if let value = size(fontSize["lg"], positive: true) { theme.typography.fontSize.lg = value }
            }
        }

        if let slots = object["slots"] as? [String: Any] {
            for slot in Slot.allCases {
                guard let spec = slots[slot.rawValue] as? [String: Any] else { continue }
                var style = theme.slot(slot)
                if let value = slotColor(spec["color"], existing: style.color) { style.color = value }
                if let value = slotColor(spec["backgroundColor"], existing: style.backgroundColor) { style.backgroundColor = value }
                if let value = size(spec["borderRadius"]) { style.borderRadius = value }
                if let value = size(spec["fontSize"], positive: true) { style.fontSize = value }
                if style != SlotStyle() { theme.slots[slot] = style }
            }
        }

        if let brand = object["brand"] as? [String: Any] {
            if let name = string(brand["name"]) { theme.brand.name = name }
            if let mark = string(brand["mark"]) { theme.brand.markImageName = mark }
            if let rawHidden = brand["hidden"] as? NSNumber,
               CFGetTypeID(rawHidden) == CFBooleanGetTypeID() {
                theme.brand.isHidden = rawHidden.boolValue
            }
        }

        if let presentation = (string(object["presentation"]) ?? string(object["firstLayer"]))
            .flatMap(Presentation.init(plist:)) { theme.presentation = presentation }
        if let appearance = string(object["appearance"]).flatMap({ Appearance(rawValue: $0.lowercased()) }) {
            theme.appearance = appearance
        }
        if let placement = string(object["savePlacement"]).flatMap({ SavePlacement(rawValue: $0.lowercased()) }) {
            theme.savePlacement = placement
        }

        return theme
    }

    private func fontName(_ value: Any?) -> String? {
        if let name = string(value) { return name }
        if let map = value as? [String: Any] { return string(map["ios"]) }
        return nil
    }

    private func slotColor(_ value: Any?, existing: ConsentThemeColor?) -> ConsentThemeColor? {
        if let text = value as? String { return ConsentThemeColor(hex: text) }
        guard let pair = value as? [String: Any] else { return nil }
        func single(_ raw: Any?) -> UInt32? {
            guard let text = raw as? String, !text.contains(","),
                  let parsed = ConsentThemeColor(hex: text) else { return nil }
            return parsed.light
        }
        let light = single(pair["light"])
        let dark = single(pair["dark"])
        if let light { return ConsentThemeColor(light: light, dark: dark ?? light) }
        if let dark, let existing { return ConsentThemeColor(light: existing.light, dark: dark) }
        return nil
    }

    /// IAB TCF policy wants each primary first-layer action at 5:1 text contrast or more.
    static let minimumDecisionContrast = 5.0

    /// WCAG 2 contrast ratio of two sRGB `0xRRGGBB` colours, from 1 to 21.
    static func contrastRatio(_ first: UInt32, _ second: UInt32) -> Double {
        func luminance(_ rgb: UInt32) -> Double {
            func channel(_ shift: UInt32) -> Double {
                let value = Double((rgb >> shift) & 255) / 255
                return value <= 0.03928 ? value / 12.92 : pow((value + 0.055) / 1.055, 2.4)
            }
            return 0.2126 * channel(16) + 0.7152 * channel(8) + 0.0722 * channel(0)
        }
        let (a, b) = (luminance(first), luminance(second))
        return (max(a, b) + 0.05) / (min(a, b) + 0.05)
    }

    /// `colour` moved toward black, or toward white when `lighten`, until it reaches `ratio`
    /// against `surface`. A colour that already reaches it is returned unchanged.
    static func adjusted(_ colour: UInt32, against surface: UInt32, ratio: Double, lighten: Bool) -> UInt32 {
        var result = colour
        var step = 0.0
        while contrastRatio(result, surface) < ratio, step < 1 {
            step += 0.04
            func channel(_ shift: UInt32) -> UInt32 {
                let start = Double((colour >> shift) & 255)
                return UInt32((start + ((lighten ? 255 : 0) - start) * step).rounded()) << shift
            }
            result = channel(16) | channel(8) | channel(0)
        }
        return result
    }

    /// This theme with ``Appearance/system`` applied: the platform's grouped backgrounds and label
    /// colours, links and switches in `tint`, and decisions filled with `tint` darkened until
    /// white text on it reaches the 5:1 IAB TCF minimum. A theme that is not `system`, or whose
    /// colours a host has set, is returned unchanged.
    /// - Parameter tint: The app's accent colour as light and dark sRGB values.
    func withSystemAppearance(tint: ConsentThemeColor) -> ConsentTheme {
        guard appearance == .system, colors == .default else { return self }
        var theme = self
        let decision = ConsentThemeColor(
            light: Self.adjusted(tint.light, against: 0xFFFFFF, ratio: minimumDecisionContrast, lighten: false),
            dark: Self.adjusted(tint.dark, against: 0xFFFFFF, ratio: minimumDecisionContrast, lighten: false))
        theme.colors = Colors(
            canvas: ConsentThemeColor(light: 0xF2F2F7, dark: 0x000000),
            surface: ConsentThemeColor(light: 0xFFFFFF, dark: 0x1C1C1E),
            surfaceMuted: ConsentThemeColor(light: 0xFFFFFF, dark: 0x1C1C1E),
            text: ConsentThemeColor(light: 0x000000, dark: 0xFFFFFF),
            textMuted: ConsentThemeColor(light: 0x6C6C70, dark: 0xAEAEB2),
            primary: ConsentThemeColor(
                light: Self.adjusted(tint.light, against: 0xF2F2F7, ratio: 4.5, lighten: false),
                dark: Self.adjusted(tint.dark, against: 0x1C1C1E, ratio: 4.5, lighten: true)),
            textOnPrimary: ConsentThemeColor(light: 0xFFFFFF, dark: 0x000000),
            decision: decision,
            textOnDecision: ConsentThemeColor(light: 0xFFFFFF))
        return theme
    }
    private var minimumDecisionContrast: Double { Self.minimumDecisionContrast }

    /// The fill and label the decision buttons draw: the ``Slot/buttonPrimary`` colours over
    /// `decision` and `textOnDecision`.
    var decisionFill: ConsentThemeColor { slot(.buttonPrimary).backgroundColor ?? colors.decision }
    var decisionLabel: ConsentThemeColor { slot(.buttonPrimary).color ?? colors.textOnDecision }

    /// Opaque fill for an active (on / partly on) partner status chip: a 14% tint of
    /// `primary` blended over `surface`.
    var activeStatusChipFill: ConsentThemeColor {
        colors.primary.blended(toward: colors.surface, fraction: 0.86)
    }

    /// Label colour for an active partner status chip, adjusted per appearance to reach 4.5:1
    /// against ``activeStatusChipFill``.
    var activeStatusChipLabel: ConsentThemeColor {
        let fill = activeStatusChipFill
        let lightenLight = Self.contrastRatio(fill.light, 0xFFFFFF) > Self.contrastRatio(fill.light, 0x000000)
        let lightenDark = Self.contrastRatio(fill.dark, 0xFFFFFF) > Self.contrastRatio(fill.dark, 0x000000)
        return ConsentThemeColor(
            light: Self.adjusted(colors.primary.light, against: fill.light, ratio: 4.5, lighten: lightenLight),
            dark: Self.adjusted(colors.primary.dark, against: fill.dark, ratio: 4.5, lighten: lightenDark)
        )
    }

    /// The lower of the light and dark decision-label contrasts.
    var decisionContrast: Double {
        min(Self.contrastRatio(decisionLabel.light, decisionFill.light),
            Self.contrastRatio(decisionLabel.dark, decisionFill.dark))
    }

    /// This theme, or this theme with the stock decision colours when the host's fall under 5:1
    /// in either appearance. Accept all and Reject all share these colours, so both stay readable.
    /// - Parameter report: Told once per process when a fallback happens.
    func withReadableDecisions(report: (String) -> Void = DecisionContrastLog.reportOnce) -> ConsentTheme {
        let ratio = decisionContrast
        guard ratio < Self.minimumDecisionContrast else { return self }
        var theme = self
        theme.colors.decision = Colors.default.decision
        theme.colors.textOnDecision = Colors.default.textOnDecision
        theme.slots[.buttonPrimary]?.color = nil
        theme.slots[.buttonPrimary]?.backgroundColor = nil
        report(String(format: "Inth: decision colours reach %.2f:1, under the 5:1 IAB TCF minimum. Using the stock decision colours.", ratio))
        return theme
    }
}

/// How one button is drawn, as the web's button `data-mode` and `data-variant`: filled, outlined
/// or ghost, in the accent (`primary`) or the text colour (`neutral`).
struct ButtonLook: Equatable, Sendable {
    enum Mode: Equatable, Sendable { case filled, outlined, ghost }
    enum Tone: Equatable, Sendable { case primary, neutral }
    let mode: Mode
    let tone: Tone
}

/// Whether a prompt card draws its surface, in light and in dark appearance.
struct PromptCardSurface: Equatable, Sendable {
    var light = false
    var dark = false

    func draws(dark isDark: Bool) -> Bool { isDark ? dark : light }
}

/// Policy-supplied border colour per appearance. `nil` in an appearance keeps the stock tint.
struct PolicyBorder: Equatable, Sendable {
    var light: UInt32?
    var dark: UInt32?

    func value(dark isDark: Bool) -> UInt32? { isDark ? dark : light }
}

/// How the first-layer page is set: `system` centres it in the platform's own colours and type,
/// `standard` sets it in the theme's.
enum FirstLayerChrome: Equatable { case standard, system }

/// What the first layer's pinned decisions are drawn on.
enum FirstLayerFooterFill: Equatable {
    case bar, canvas
}

extension ConsentTheme {
    /// The page's footer is its canvas. The system page's footer is the bar material, except in an
    /// appearance whose policy palette sets the surface: its label colours are for that surface,
    /// which the page's canvas draws, so the footer draws it too.
    func firstLayerFooterFill(_ chrome: FirstLayerChrome, dark: Bool) -> FirstLayerFooterFill {
        switch chrome {
        case .system: promptSurface.draws(dark: dark) ? .canvas : .bar
        case .standard: .canvas
        }
    }
}

/// The looks a policy gives the first layer's buttons, as `policyConsentActions` on the web.
/// Accept, Reject and a notice's acknowledge are the strong buttons and wear the policy's
/// `buttonStyle`. Customize is the quiet one: outlined, or ghost beside ghost buttons.
/// `emphasis: accept` makes Reject quiet too. A policy that sets only `emphasis` is drawn filled.
struct PolicyButtons: Equatable, Sendable {
    let accept: ButtonLook
    let reject: ButtonLook
    let customize: ButtonLook
    let dismiss: ButtonLook

    init?(_ appearance: ConsentEnvelopeScreen.Appearance) {
        guard appearance.buttonStyle != nil || appearance.emphasis != nil else { return nil }
        let style = appearance.buttonStyle ?? .filled
        let strong = ButtonLook(mode: style == .filled ? .filled : style == .outlined ? .outlined : .ghost, tone: .primary)
        let quiet = ButtonLook(mode: style == .ghost ? .ghost : .outlined, tone: .neutral)
        accept = strong
        dismiss = strong
        customize = quiet
        reject = appearance.emphasis == .accept ? quiet : strong
    }
}

extension ConsentTheme {
    /// This theme with the tag the backend's `branding` names. `nil` is no `/init` yet: Inth.
    func withTag(_ branding: ConsentBranding?) -> ConsentTheme {
        var theme = self
        theme.tag = branding ?? .default
        return theme
    }

    /// `colour` as `#rrggbb`, or `nil`.
    private static func rgb(_ text: String) -> UInt32? {
        guard let color = ConsentThemeColor(hex: text), !text.contains(",") else { return nil }
        return color.light
    }

    /// Black or white, whichever reads better on `background`, as `getContrastColor` on the web.
    static func contrastLabel(on background: UInt32) -> UInt32 {
        contrastRatio(0x000000, background) >= contrastRatio(0xFFFFFF, background) ? 0x000000 : 0xFFFFFF
    }

    /// This theme with a policy's `appearance` under what the app set in code, field by field, as
    /// `mergePolicyAppearanceTheme` and the policy fallback variables do on the web.
    ///
    /// `self` is the theme the screens would draw (stock colours already resolved). `host` is the
    /// theme the app passed. A colour, radius or slot the app moved off its stock value wins; every
    /// other field takes the policy's. A palette only for light leaves dark mode stock, and the
    /// reverse. `border` styles outlined neutral buttons, card edges and dividers in each scheme
    /// that supplies one.
    func applyingPolicy(_ appearance: ConsentEnvelopeScreen.Appearance?, host: ConsentTheme) -> ConsentTheme {
        guard let appearance else { return self }
        var theme = self
        let stock = Colors.default
        func paint(_ path: WritableKeyPath<Colors, ConsentThemeColor>, _ value: (ConsentEnvelopeScreen.Appearance.Palette) -> UInt32?) {
            guard host.colors[keyPath: path] == stock[keyPath: path] else { return }
            if let light = appearance.light.flatMap(value) { theme.colors[keyPath: path].light = light }
            if let dark = appearance.dark.flatMap(value) { theme.colors[keyPath: path].dark = dark }
        }
        paint(\.surface) { Self.rgb($0.surface) }
        // A prompt draws the palette's surface where it set one: its text colours are for it.
        if host.colors.surface == stock.surface {
            theme.promptSurface.light = appearance.light.flatMap { Self.rgb($0.surface) } != nil
            theme.promptSurface.dark = appearance.dark.flatMap { Self.rgb($0.surface) } != nil
        }
        // The page behind a full-screen first layer is the consent surface too.
        paint(\.canvas) { Self.rgb($0.surface) }
        paint(\.text) { Self.rgb($0.text) }
        paint(\.textMuted) { Self.rgb($0.textMuted) }
        paint(\.primary) { Self.rgb($0.button) }
        paint(\.textOnPrimary) { Self.rgb($0.button).map(Self.contrastLabel(on:)) }
        paint(\.decision) { Self.rgb($0.button) }
        paint(\.textOnDecision) { Self.rgb($0.button).map(Self.contrastLabel(on:)) }
        theme.policyBorder.light = appearance.light.flatMap { Self.rgb($0.border) }
        theme.policyBorder.dark = appearance.dark.flatMap { Self.rgb($0.border) }
        if let radius = appearance.radius, host.radius.lg == nil { theme.radius.lg = CGFloat(radius) }
        if let radius = appearance.buttonRadius, host.radius.md == Radius().md {
            theme.radius.md = CGFloat(radius)
            theme.policyButtonRadius = CGFloat(radius)
        }
        theme.policyButtons = PolicyButtons(appearance)
        return theme
    }

    /// Whether Save sits in the navigation bar rather than the Privacy Settings footer.
    /// At accessibility text sizes Save always stays in the footer.
    func placesSaveInNavigationBar(isAccessibilitySize: Bool) -> Bool {
        savePlacement == .top && !isAccessibilitySize
    }

    /// The label of a button in a policy `look`, unless the app set one on its slot. A filled
    /// button's label sits on its fill; an outlined or ghost one's sits on the surface.
    /// `decision` is Accept and Reject, which keep the decision colours.
    func policyLookLabel(_ look: ButtonLook, decision: Bool) -> ConsentThemeColor {
        let fill = decision ? colors.decision : colors.primary
        if look.mode == .filled { return look.tone == .primary ? (decision ? colors.textOnDecision : colors.textOnPrimary) : colors.surface }
        // The fill colour as text straight on the surface: kept only where it reads there.
        return look.tone == .primary ? readableOnSurface(fill) : colors.text
    }

    /// `color` where it reaches `floor` on the surface, else the text colour where that does,
    /// else black or white, whichever reads better. Android's `readableOnSurface`.
    func readableOnSurface(_ color: ConsentThemeColor, floor: Double = ConsentTheme.minimumDecisionContrast) -> ConsentThemeColor {
        func pick(_ wanted: UInt32, _ text: UInt32, _ surface: UInt32) -> UInt32 {
            if Self.contrastRatio(wanted, surface) >= floor { return wanted }
            if Self.contrastRatio(text, surface) >= floor { return text }
            return Self.contrastLabel(on: surface)
        }
        return ConsentThemeColor(
            light: pick(color.light, colors.text.light, colors.surface.light),
            dark: pick(color.dark, colors.text.dark, colors.surface.dark)
        )
    }

    /// The look a first-layer button takes from the policy, or `nil` for the stock look.
    func policyLook(for kind: String) -> ButtonLook? {
        guard let buttons = policyButtons else { return nil }
        switch kind {
        case "accept-all": return buttons.accept
        case "reject-all": return buttons.reject
        case "settings-link": return buttons.customize
        case "acknowledge": return buttons.dismiss
        default: return nil
        }
    }
}

/// Live runtime theme overlay store observed by SwiftUI consent views so Fast Refresh
/// updates already-presented screens immediately without rebuilding the binary.
@MainActor
final class ConsentThemeRuntime: ObservableObject {
    static let shared = ConsentThemeRuntime()
    @Published private(set) var version: Int = 0
    private(set) var json: String?
    private(set) var object: [String: Any]?

    func set(_ next: String?) {
        guard next != json else { return }
        json = next
        if let next, let data = next.data(using: .utf8),
           let parsed = try? JSONSerialization.jsonObject(with: data) as? [String: Any] {
            object = parsed
        } else {
            object = nil
        }
        version &+= 1
    }
}

/// Logs a decision-contrast fallback once per process, not once per presentation.
enum DecisionContrastLog {
    static let reportOnce = once { NSLog("%@", $0) }

    /// Wraps `log` so only its first call gets through.
    static func once(_ log: @escaping @Sendable (String) -> Void) -> @Sendable (String) -> Void {
        let flag = OnceFlag()
        return { message in if flag.claim() { log(message) } }
    }

    private final class OnceFlag: @unchecked Sendable {
        private let lock = NSLock()
        private var done = false
        func claim() -> Bool {
            lock.lock(); defer { lock.unlock() }
            if done { return false }
            done = true
            return true
        }
    }
}

#if canImport(SwiftUI) && canImport(UIKit)
extension UIColor {
    convenience init(rgb value: UInt32) {
        self.init(red: CGFloat((value >> 16) & 255) / 255, green: CGFloat((value >> 8) & 255) / 255,
            blue: CGFloat(value & 255) / 255, alpha: 1)
    }
}

extension ConsentThemeColor {
    /// The app's accent colour: the `AccentColor` asset when the app has one, otherwise the
    /// system blue, read in the light and the dark appearance.
    @MainActor static func appAccent(bundle: Bundle = .main) -> ConsentThemeColor {
        let colour = UIColor(named: "AccentColor", in: bundle, compatibleWith: nil) ?? .systemBlue
        func rgb(_ style: UIUserInterfaceStyle) -> UInt32 {
            var r: CGFloat = 0, g: CGFloat = 0, b: CGFloat = 0, a: CGFloat = 0
            colour.resolvedColor(with: UITraitCollection(userInterfaceStyle: style)).getRed(&r, green: &g, blue: &b, alpha: &a)
            func channel(_ value: CGFloat) -> UInt32 { UInt32((min(max(value, 0), 1) * 255).rounded()) }
            return channel(r) << 16 | channel(g) << 8 | channel(b)
        }
        return ConsentThemeColor(light: rgb(.light), dark: rgb(.dark))
    }
}

extension ConsentTheme.HeadlineFont {
    /// The display font at the given text style, scaled with Dynamic Type.
    /// - Parameter size: Points at the default Dynamic Type size. `nil` keeps the text style's size.
    func font(_ style: Font.TextStyle, weight: Font.Weight, size: CGFloat? = nil) -> Font {
        let design: Font.Design
        switch self {
        case .serif: design = .serif
        case .rounded: design = .rounded
        case .sansSerif: design = .default
        case .custom(let name):
            return .custom(name, size: size ?? style.defaultSize, relativeTo: style).weight(weight)
        }
        guard let size else { return .system(style, design: design).weight(weight) }
        return .system(size: style.scaled(size), weight: weight, design: design)
    }
}

extension ConsentTheme {
    /// The font for one text role: the platform text style unless the theme sets a family, a size
    /// for the role's group, or a size on `slot`. Dynamic Type applies in every case.
    func font(_ style: Font.TextStyle, weight: Font.Weight? = nil, slot: Slot? = nil) -> Font {
        let size = slot.flatMap { self.slot($0).fontSize } ?? style.size(in: typography.fontSize)
        if let family = typography.fontFamily {
            let font = Font.custom(family, size: size ?? style.defaultSize, relativeTo: style)
            return weight.map { font.weight($0) } ?? font
        }
        guard let size else { return weight.map { Font.system(style).weight($0) } ?? .system(style) }
        return .system(size: style.scaled(size), weight: weight ?? .regular)
    }

    /// The first-layer headline in ``Typography/headlineFont``.
    var firstLayerHeadlineFont: Font {
        typography.headlineFont.font(.largeTitle, weight: .semibold,
            size: slot(.consentBannerTitle).fontSize ?? typography.fontSize.lg)
    }

    /// The policy border colour for `isDark`, or `nil` when the policy sets none for that scheme.
    func policyBorderColor(dark isDark: Bool) -> Color? {
        policyBorder.value(dark: isDark).map { ConsentThemeColor(light: $0).color }
    }

    /// Policy border colour for `isDark`, falling back to `fallback` when unset.
    func borderColor(dark isDark: Bool, fallback: Color) -> Color {
        policyBorderColor(dark: isDark) ?? fallback
    }
}

extension Font.TextStyle {
    /// The style's size in points at the default Dynamic Type size.
    var defaultSize: CGFloat {
        switch self {
        case .largeTitle: return 34
        case .title: return 28
        case .title2: return 22
        case .title3: return 20
        case .callout: return 16
        case .subheadline: return 15
        case .footnote: return 13
        case .caption: return 12
        case .caption2: return 11
        default: return 17
        }
    }

    /// The size this role takes from the theme's scale, keeping its ratio to the group's lead
    /// style: with `sm` at 14, a footnote is 14 × 13 / 15. `nil` when the group's token is unset.
    func size(in scale: ConsentTheme.Typography.FontSize) -> CGFloat? {
        switch self {
        case .largeTitle, .title, .title2, .title3:
            return scale.lg.map { $0 * defaultSize / Font.TextStyle.largeTitle.defaultSize }
        case .subheadline, .footnote, .caption, .caption2:
            return scale.sm.map { $0 * defaultSize / Font.TextStyle.subheadline.defaultSize }
        default:
            return scale.base.map { $0 * defaultSize / Font.TextStyle.body.defaultSize }
        }
    }

    /// `size` scaled for the current Dynamic Type setting the way this style scales.
    func scaled(_ size: CGFloat) -> CGFloat { UIFontMetrics(forTextStyle: uiKit).scaledValue(for: size) }
}

private extension Font.TextStyle {
    var uiKit: UIFont.TextStyle {
        switch self {
        case .largeTitle: return .largeTitle
        case .title: return .title1
        case .title2: return .title2
        case .title3: return .title3
        case .headline: return .headline
        case .subheadline: return .subheadline
        case .callout: return .callout
        case .footnote: return .footnote
        case .caption: return .caption1
        case .caption2: return .caption2
        default: return .body
        }
    }
}

/// The shared IAB copy for the views below, in the served list's language.
struct IABCopyKey: EnvironmentKey {
    static let defaultValue = IABCopy.forLanguage("en")
}

/// The category-mode copy for the views below, in the policy's language.
struct ConsentCopyKey: EnvironmentKey {
    static let defaultValue = ConsentCopy.forLanguage("en")
}

struct ConsentThemeKey: EnvironmentKey {
    static let defaultValue = ConsentTheme.default
}

extension EnvironmentValues {
    var consentTheme: ConsentTheme {
        get { self[ConsentThemeKey.self] }
        set { self[ConsentThemeKey.self] = newValue }
    }
    var iabCopy: IABCopy {
        get { self[IABCopyKey.self] }
        set { self[IABCopyKey.self] = newValue }
    }
    var consentCopy: ConsentCopy {
        get { self[ConsentCopyKey.self] }
        set { self[ConsentCopyKey.self] = newValue }
    }
}
#endif
