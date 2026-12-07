import Foundation

/// A prompt surface whose first impression the core records. Web's `PromptSurface`.
public enum PromptSurface: String, Sendable, Codable, CaseIterable {
    case banner
    case dialog
}

/// The surface an action is attributed to. Web's `SaveUISource`.
public enum SaveUISource: String, Sendable, Codable, CaseIterable {
    case none
    case banner
    case dialog
    case widget
}

/// When each prompt surface was first shown in this core's life, in epoch
/// milliseconds, or `nil` while it has not been. Web's `surfaceShownAt`.
///
/// A stamp is set once and kept: a banner closed and owed again keeps its first
/// impression, as on the web, where the stamp lasts for the page.
public struct SurfaceShownAt: Sendable, Codable, Equatable {
    public var banner: Int64?
    public var dialog: Int64?

    public init(banner: Int64? = nil, dialog: Int64? = nil) {
        self.banner = banner
        self.dialog = dialog
    }

    /// No surface shown yet.
    public static let none = SurfaceShownAt()

    public subscript(surface: PromptSurface) -> Int64? {
        get {
            switch surface {
            case .banner: return banner
            case .dialog: return dialog
            }
        }
        set {
            switch surface {
            case .banner: banner = newValue
            case .dialog: dialog = newValue
            }
        }
    }

    /// These stamps, with any surface not stamped here taken from `earlier`.
    func keeping(_ earlier: SurfaceShownAt) -> SurfaceShownAt {
        SurfaceShownAt(banner: banner ?? earlier.banner, dialog: dialog ?? earlier.dialog)
    }
}

/// Payload of ``CoreEvent/choiceRecorded(_:)``. Web's `choice:recorded`.
///
/// Sent once for an accept, a reject, a save or a close that recorded a decision
/// for at least one optional category, after the snapshot it produced is published.
public struct ChoiceRecordedEvent: Sendable, Equatable {
    /// The snapshot after the action.
    public let snapshot: ConsentSnapshot
    /// Optional categories whose decision this action recorded, sorted by name.
    public let confirmed: [OptionalConsentCategory]
    /// Epoch milliseconds of the action.
    public let actionAt: Int64
    /// The surface the action is attributed to: `.none` for a press from a custom UI.
    public let uiSource: SaveUISource
    /// `.all` for accept all, `.necessary` for reject all or a close, `.custom` otherwise.
    public let consentAction: ConsentAction
    /// Milliseconds from the attributed surface's first impression to the action.
    /// `nil` when the action came from no surface, the surface was never shown, or
    /// the clock moved backwards.
    public let timeToDecisionMs: Int64?
    /// The experiment arm the visitor saw, once the banner was shown.
    public let experiment: SessionExperimentAssignment?
}

/// Payload of ``CoreEvent/surfaceShown(_:)``. Web's `surface:shown`.
public struct SurfaceShownEvent: Sendable, Equatable {
    public let surface: PromptSurface
    /// Epoch milliseconds of this impression, the same value as `snapshot.surfaceShownAt`.
    public let shownAt: Int64
    public let snapshot: ConsentSnapshot
    /// The experiment arm the surface rendered with, once the banner was shown.
    public let experiment: SessionExperimentAssignment?
}

/// Payload of ``CoreEvent/permissionsChanged(_:)``. Web's `permissions:changed`.
public struct PermissionsChangedEvent: Sendable, Equatable {
    /// The snapshot carrying the new `effectivePermissions`.
    public let snapshot: ConsentSnapshot
    /// The permissions before the change.
    public let previous: ConsentState
}
