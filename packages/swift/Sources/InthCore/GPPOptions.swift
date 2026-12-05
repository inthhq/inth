import Foundation

/// MSPA mode for covered transactions: `GPPMspaMode` in `@c15t/iab/gpp`. Leave it unset
/// unless the publisher signed the IAB Multi-State Privacy Agreement.
public enum GPPMspaMode: String, Sendable, Codable, Equatable {
    /// The publisher offers the opt-outs itself.
    case optOutOption = "opt-out-option"
    /// The publisher neither sells nor shares personal data nor uses it for targeted
    /// advertising, so the opt-outs and their notices are reported as not applicable.
    case serviceProvider = "service-provider"
}

/// Turns GPP on, with the options web Inth's `gpp` option takes that apply on a device.
///
/// GPP is off while ``CoreConfig/gpp`` is `nil`, as it is on web until an app renders
/// `ConsentGPP` or sets `gpp: true`. The notice fields a US section reports are the app's
/// attestation that it shows those notices, so the SDK does not make that claim on its own.
public struct GPPOptions: Sendable, Equatable {
    /// MSPA mode. `nil` reports the transaction as not covered.
    public let mspaMode: GPPMspaMode?
    /// Categories whose refusal opts the visitor out of sale, sharing and targeted advertising.
    public let optOutCategories: [ConsentCategory]
    /// Include the TCF EU section, the committed TC String, under an `iab` rule.
    public let tcf: Bool

    public init(
        mspaMode: GPPMspaMode? = nil,
        optOutCategories: [ConsentCategory] = [.marketing],
        tcf: Bool = true
    ) {
        self.mspaMode = mspaMode
        self.optOutCategories = optOutCategories
        self.tcf = tcf
    }
}

/// The GPP sections that apply to a snapshot, and the string that carries them.
public struct GPPSignal: Sendable, Equatable {
    public let sections: [GPPSection]
    /// The full GPP string, header first.
    public let gppString: String
    /// Section IDs in force, ascending: `applicableSections` on web, `IABGPP_GppSID` in app.
    public var sectionIDs: [Int] { sections.map(\.id).sorted() }

    init?(sections: [GPPSection]) {
        guard let encoded = try? GPPEncoder.encodeGPPString(sections) else { return nil }
        self.sections = sections
        self.gppString = encoded
    }
}
