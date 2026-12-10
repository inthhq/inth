import CoreGraphics
import Foundation

// Pure layout geometry helpers shared by `consent-views.swift`. Foundation and CoreGraphics only,
// so `swift test` on macOS verifies every calculation alongside iOS builds.

/// First-layer page top spacing and headline clearance against the top-trailing close button.
enum FirstLayerLayout {
    static let closeButtonHeight: CGFloat = 44
    static let closeButtonRoom: CGFloat = 40

    /// Top inset of the first-layer scroll content. Collapses in compact vertical height
    /// (landscape on iPhone) so the headline and body stay visible above the sticky footer.
    static func topPadding(
        centered: Bool,
        compactVertical: Bool,
        spacing: ConsentTheme.Spacing
    ) -> CGFloat {
        if compactVertical { return spacing.md }
        return centered ? spacing.xl * 3 + spacing.lg : spacing.xl + spacing.sm
    }

    /// Horizontal clearance the headline reserves for the top-trailing close button.
    /// Zero when there is no close button, when a logo sits above the headline, or when
    /// `topPadding` already places the headline below the close button's 44pt hit area.
    static func headlineCloseClearance(
        hasClose: Bool,
        showsLogo: Bool,
        topPadding: CGFloat,
        spacing: ConsentTheme.Spacing
    ) -> CGFloat {
        guard hasClose, !showsLogo else { return 0 }
        let closeBottom = spacing.xs + closeButtonHeight
        return topPadding < closeBottom ? closeButtonRoom : 0
    }
}

/// Geometry for the branding pill placed above sticky footers and cards.
enum ConsentTagLayout {
    static let minPillHeight: CGFloat = 26
    static let gap: CGFloat = 8
    static let minTapHeight: CGFloat = 44

    /// Height reserved for the pill and its gap above the footer, keeping at least a 44pt tap
    /// target while growing cleanly with Dynamic Type so the pill never overlaps the footer.
    static func containerHeight(pillHeight: CGFloat) -> CGFloat {
        max(minTapHeight, max(minPillHeight, pillHeight) + gap)
    }

    /// Line limit for the pill text: single line at standard sizes, unlimited at accessibility
    /// Dynamic Type sizes so longer localized text (such as German) wraps instead of truncating.
    static func lineLimit(isAccessibilitySize: Bool) -> Int? {
        isAccessibilitySize ? nil : 1
    }

    /// Trailing inset aligning the pill with the Privacy Settings footer buttons.
    static func settingsTrailingInset(spacing: ConsentTheme.Spacing) -> CGFloat {
        spacing.md
    }

    /// Trailing inset aligning the pill with the first-layer footer buttons.
    static func firstLayerTrailingInset(spacing: ConsentTheme.Spacing) -> CGFloat {
        spacing.lg
    }
}

/// Leading indent for expanded descriptions in IAB TCF expandable rows (`DefinitionRow` and `StackRow`).
enum ExpandableRowLayout {
    static let symbolIndent: CGFloat = 42

    /// Matches the leading text edge when a row symbol is visible, and drops to zero once
    /// accessibility Dynamic Type hides the leading symbol.
    static func expandedLeadingIndent(hasSymbol: Bool, isAccessibilitySize: Bool) -> CGFloat {
        hasSymbol && !isAccessibilitySize ? symbolIndent : 0
    }
}

/// Disposition of a notice first layer's Customize text link beside its Acknowledge button.
enum NoticeActionDisposition: Equatable, Sendable {
    case row(linkWidth: CGFloat, acknowledgeWidth: CGFloat)
    case stacked
}

enum NoticeActionMetrics {
    static let minimumAcknowledgeWidth: CGFloat = 88

    /// Places Customize beside Acknowledge when both fit on one row below accessibility sizes:
    /// equal columns when both fit in half the width, otherwise giving Acknowledge its natural
    /// width (at least 88pt) and Customize the rest. Stacks full-width otherwise.
    static func resolve(
        availableWidth: CGFloat,
        spacing: CGFloat,
        linkIdealWidth: CGFloat,
        acknowledgeIdealWidth: CGFloat,
        isAccessibilitySize: Bool
    ) -> NoticeActionDisposition {
        guard !isAccessibilitySize, availableWidth > spacing else { return .stacked }
        let half = (availableWidth - spacing) / 2
        if max(linkIdealWidth, acknowledgeIdealWidth) <= half {
            return .row(linkWidth: half, acknowledgeWidth: half)
        }
        let okWidth = max(acknowledgeIdealWidth, minimumAcknowledgeWidth)
        if linkIdealWidth + spacing + okWidth <= availableWidth {
            return .row(linkWidth: availableWidth - spacing - okWidth, acknowledgeWidth: okWidth)
        }
        return .stacked
    }
}
