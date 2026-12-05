import Foundation
import CryptoKit

/// A Google ATP disclosure from the backend's configured official provider list.
/// ATP IDs are separate from IAB vendor IDs and never imply ATT permission.
public struct AdTechProvider: Sendable, Codable, Equatable {
    public let id: Int
    public let name: String
    public let policyUrl: String
    public init(id: Int, name: String, policyUrl: String) {
        self.id = id; self.name = name; self.policyUrl = policyUrl
    }
}

/// One cached ATP disclosure. An absent list is unavailable; an empty list disables AC.
public struct AdditionalConsentList: Sendable, Codable, Equatable {
    public let providers: [AdTechProvider]
    public let fetchedAt: Int64

    var disclosureID: String? {
        guard let bytes = try? InthJSON.encode(providers) else { return nil }
        return SHA256.hash(data: bytes).map { String(format: "%02x", $0) }.joined()
    }
}

/// Native Google Additional Consent v2 authoring. See Google's AC specification:
/// https://support.google.com/admanager/answer/9681920
public enum AdditionalConsent {
    /// Validate the backend's scoped list without accepting partially read disclosures.
    static func providers(_ value: JSONValue?) -> [AdTechProvider]? {
        guard let values = value?.arrayValue else { return nil }
        var result: [AdTechProvider] = []
        var ids = Set<Int>()
        for value in values {
            guard let id = value["id"]?.intValue, id > 0, id <= 9_007_199_254_740_991,
                let name = value["name"]?.stringValue?.trimmingCharacters(in: .whitespacesAndNewlines), !name.isEmpty,
                let url = value["policyUrl"]?.stringValue, let parsed = URL(string: url),
                ["http", "https"].contains(parsed.scheme?.lowercased() ?? ""), parsed.host != nil,
                ids.insert(Int(id)).inserted else { return nil }
            result.append(AdTechProvider(id: Int(id), name: name, policyUrl: url))
        }
        return result.sorted { $0.id < $1.id }
    }

    /// Encode confirmed provider choices. Selected IDs must be disclosed and unique.
    /// Purposes 1, 3 and 4 must all be consented before an ATP can be consented.
    public static func encode(consented: [Int], disclosed: [Int], purposeConsents: [Int]) throws -> String {
        let shown = Set(disclosed)
        guard shown.count == disclosed.count, shown.allSatisfy({ $0 > 0 && $0 <= 9_007_199_254_740_991 }),
            Set(consented).count == consented.count, Set(consented).isSubset(of: shown) else {
            throw CoreErrorInfo(code: "invalid-additional-consent", message: "ATP choices must belong to the disclosed Google list.")
        }
        let grants = Set([1, 3, 4]).isSubset(of: Set(purposeConsents)) ? Set(consented) : []
        return "2~" + grants.sorted().map(String.init).joined(separator: ".")
            + "~dv." + shown.subtracting(grants).sorted().map(String.init).joined(separator: ".")
    }

    /// Decode an ACv2 string (`2~<consented>~dv.<disclosed>`). Returns `nil` for v1 or malformed input.
    public static func decode(_ value: String) -> (consented: [Int], disclosed: [Int])? {
        let parts = value.split(separator: "~", omittingEmptySubsequences: false)
        guard parts.count == 3, parts[0] == "2" else { return nil }
        func parseIds(_ raw: Substring) -> [Int]? {
            if raw.isEmpty { return [] }
            var out: [Int] = []
            for token in raw.split(separator: ".", omittingEmptySubsequences: false) {
                guard !token.isEmpty,
                      let id = Int(token),
                      id > 0,
                      id <= 9_007_199_254_740_991,
                      String(id) == token
                else { return nil }
                out.append(id)
            }
            return out
        }
        guard let consented = parseIds(parts[1]) else { return nil }
        let disclosedPart = parts[2]
        let disclosedTail: Substring
        if disclosedPart == "dv" {
            disclosedTail = ""
        } else if disclosedPart.hasPrefix("dv.") {
            disclosedTail = disclosedPart.dropFirst(3)
        } else {
            return nil
        }
        guard let disclosedOnly = parseIds(disclosedTail) else { return nil }
        let sortedConsented = Array(Set(consented)).sorted()
        let sortedDisclosed = Array(Set(consented).union(disclosedOnly)).sorted()
        return (consented: sortedConsented, disclosed: sortedDisclosed)
    }

    /// `acString` with every provider outside `listed` dropped, consented and disclosed alike, as
    /// the web's `pruneAdditionalConsent`. `nil` with no provider listed, or for a string that
    /// does not read as ACv2.
    static func prune(_ acString: String?, listed: Set<Int>) -> String? {
        guard let acString, !listed.isEmpty, let decoded = decode(acString) else { return nil }
        let consented = decoded.consented.filter(listed.contains)
        let disclosed = decoded.disclosed.filter { listed.contains($0) && !consented.contains($0) }
        return "2~" + consented.map(String.init).joined(separator: ".")
            + "~dv." + disclosed.map(String.init).joined(separator: ".")
    }

    /// Narrow an ACv2 string against narrowed TCF purpose consents (Google requires purposes 1, 3, 4).
    static func narrow(_ acString: String?, purposeConsents: Set<Int>) -> String? {
        guard let acString, let decoded = decode(acString) else { return nil }
        if GlobalVendorList.adTechProviderPurposeIds.isSubset(of: purposeConsents) {
            return acString
        }
        return try? encode(consented: [], disclosed: decoded.disclosed, purposeConsents: [])
    }
}
