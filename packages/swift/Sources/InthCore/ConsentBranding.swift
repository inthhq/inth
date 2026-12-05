import Foundation

/// Who the "Consent by" tag names, as the Inth backend's `/init` `branding` says. Only the backend
/// hides the tag, with ``none``; nothing an app sets does. `KernelBranding` in `@inth/sdk-core`.
public enum ConsentBranding: String, Sendable, Codable, CaseIterable {
    case c15t
    case inth
    /// An older name for ``inth``.
    case consent
    case none

    /// The branding a snapshot reads as when no `/init` named one.
    public static let `default` = ConsentBranding.inth

    /// A `branding` value, or `nil` for one this build does not know.
    public init?(wire value: String) {
        self.init(rawValue: value)
    }

    /// Whether the stock screens draw the tag.
    public var showsTag: Bool { self != .none }

    /// Whether the tag shows the c15t mark; every other value shows the Inth mark, as
    /// `resolveBrandMark` on the web.
    public var isC15t: Bool { self == .c15t }
}
