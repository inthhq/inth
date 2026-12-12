#if canImport(InthCore)
import InthCore
#endif
import Foundation

// The Privacy Choices link and the opt-out confirmation on the policies session, as the web's
// `PrivacyChoicesLink`, `useOptOut` and `OptOutConfirmation` draw them. Foundation only, so
// `swift test` on macOS checks it; the views are in `consent-views.swift`.

public extension ConsentEnvelopeScreen {
    /// The Privacy Choices link's title, and which icon goes with it.
    struct PrivacyChoices: Equatable, Sendable {
        public let label: String
        /// `true` when a right asks for California's CPPA opt-out icon. Otherwise the link
        /// carries the choicemark (https://choicemark.org).
        public let icon: Bool

        /// One piece of the row, in reading order.
        public enum Part: Equatable, Sendable { case label, icon }

        /// The row in reading order: California's opt-out icon follows the title, while the
        /// choicemark leads it. Both mirror in a right-to-left layout.
        public var parts: [Part] { icon ? [.label, .icon] : [.icon, .label] }
    }

    /// The Privacy Choices link this screen offers, as web's `sessionPrivacyChoicesLink` derives
    /// it: none when settings would hold no right, switch or decision; otherwise the own label of
    /// the first right link carrying the California privacy options icon, or the settings label when there is no right. As on the web, the link carries California's opt-out icon when a
    /// right asks for it and the choicemark otherwise. None when the title is empty. The link
    /// opens settings.
    var privacyChoices: PrivacyChoices? {
        let rightLinks = settingsLinks.filter { $0.kind == "right-link" }
        if rightLinks.isEmpty, settingsRows.isEmpty, decisions.isEmpty { return nil }
        let links = persistentLinks.filter { $0.kind == "right-link" } + rightLinks
        let marked = links.first { control in
            (control.rights?.first.flatMap { rights[$0]?.icon } ?? control.icon) == "ca-privacy-options"
        }
        // The marked right's own label (web `persistentLinkLabelOf` is `labelOf`); the pack's words only without one.
        let link = PrivacyChoices(label: marked.map(label) ?? string(links.isEmpty ? "settingsLink.label" : "link.privacy-choices"), icon: marked != nil)
        // A pack without the words would leave a button with no name to see or hear; draw none.
        return link.label.isEmpty ? nil : link
    }
}

/// What the opt-out confirmation says about a held opt-out. Port of the web's
/// `OptOutConfirmation` atoms: title, status, description and the receipt's details.
public struct OptOutReceipt: Equatable, Sendable {
    /// The opt-out link title, `rights.optOut`.
    public let title: String
    /// `optOut.statusRequest`, or `optOut.statusSignal` when a privacy signal holds it.
    public let status: String
    /// Where it holds ("on this device", "and your account") and which rights, when they form
    /// one of the three standard bundles.
    public let sentence: String
    /// When it was recorded, epoch milliseconds, or `nil`.
    public let recordedAt: Int64?
    /// The request id of the opt-out this device sent, or `nil`.
    public let reference: String?

    /// The receipt for `state`, or `nil` when no opt-out is held.
    public init?(_ state: ResolvedOptOutState, copy: ConsentCopy) {
        guard state.honored else { return nil }
        title = copy.optOutTitle
        status = state.via == .signal ? copy.optOutStatusSignal : copy.optOutStatusRequest
        let account = state.scope == .account
        if let phrase = Self.rightsPhrase(state.rights, copy: copy) {
            let template = account ? copy.optOutReceiptAccountWithRights : copy.optOutReceiptDeviceWithRights
            sentence = template.replacingOccurrences(of: "{rights}", with: phrase)
        } else {
            sentence = account ? copy.optOutReceiptAccount : copy.optOutReceiptDevice
        }
        recordedAt = state.at
        reference = state.reference
    }

    /// The phrase for the three standard bundles (web's `resolveRightsBundle`), else `nil`.
    static func rightsPhrase(_ rights: [OptOutRight], copy: ConsentCopy) -> String? {
        let set = Set(rights)
        switch set {
        case [.sale, .share, .targetedAds]: return copy.optOutRightsAll
        case [.sale, .share]: return copy.optOutRightsSaleAndShare
        case [.sale, .targetedAds]: return copy.optOutRightsSaleAndTargetedAds
        default: return nil
        }
    }

    /// `recordedAt` as a medium date and short time in `language`, as the web formats it.
    public func recorded(language: String) -> String? {
        guard let recordedAt else { return nil }
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: language)
        formatter.dateStyle = .medium
        formatter.timeStyle = .short
        return formatter.string(from: Date(timeIntervalSince1970: TimeInterval(recordedAt) / 1000))
    }
}

public extension ConsentPresenter {
    /// The Privacy Choices link the policies session offers, or `nil` when it shows nothing:
    /// without a session, or when settings would be empty. A tap opens settings
    /// (``presentPreferences()``).
    var privacyChoicesLink: ConsentEnvelopeScreen.PrivacyChoices? { envelope?.screen.privacyChoices }

    /// The held opt-out as the confirmation words it, or `nil` when none is held.
    var optOutReceipt: OptOutReceipt? { OptOutReceipt(core.optOutState(), copy: receiptCopy) }

    /// The confirmation the host draws, or `nil`: it shows only while an opt-out is held, so a
    /// lift or reset while it is open takes it down.
    internal var shownOptOutReceipt: OptOutReceipt? { optOutConfirmation ? optOutReceipt : nil }

    /// The language the receipt is worded in: the session's wording, else the draft's.
    internal var receiptLanguage: String { envelope?.screen.wording.language ?? draft.language }
    internal var receiptCopy: ConsentCopy { ConsentCopy.forLanguage(receiptLanguage) }

    /// Opt out of every right the policy offers and show the confirmation, as web's `useOptOut()`.
    ///
    /// Without a right to opt out of it opens settings instead. Open settings close first, then
    /// the confirmation shows once the policies session honors the opt-out.
    @discardableResult
    func optOut(uiSource: SaveUISource? = nil) async -> OptOutResult {
        // Recorded like a decision these screens sent, so settings closing for it report a save.
        envelopeDeciding()
        let result = await core.optOut(uiSource: uiSource)
        envelopeDecided(result.ok)
        guard result.ok else {
            optOutConfirmation = false
            presentPreferences()
            return result
        }
        if let envelope, envelope.settings { envelope.closeSettings() }
        if core.optOutState().honored { optOutConfirmation = true }
        return result
    }

    /// Close the opt-out confirmation (Done).
    func closeOptOutConfirmation() { optOutConfirmation = false }

    /// Close the opt-out confirmation and open settings, where the opt-out can be reviewed.
    func preferencesFromOptOutConfirmation() {
        closeOptOutConfirmation()
        presentPreferences()
    }
}
