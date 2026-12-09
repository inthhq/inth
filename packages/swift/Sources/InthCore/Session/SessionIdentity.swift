import Foundation

/// Account identity derivation from an identity token, matching
/// `packages/sdk/core/src/session/identity.ts`.
///
/// Reads JWT payload claims without verifying the signature (the server
/// verifies) and never stores the token.
@_spi(InthInternal) public enum SessionIdentity {
    /// Decodes the unverified JSON claims of a three-part JWT, or `nil` for opaque tokens.
    private static func claimsOf(_ token: String) -> [String: Any]? {
        let parts = token.split(separator: ".", omittingEmptySubsequences: false)
        guard parts.count == 3, !parts[1].isEmpty else { return nil }
        var base64 = String(parts[1])
            .replacingOccurrences(of: "-", with: "+")
            .replacingOccurrences(of: "_", with: "/")
        let remainder = base64.count % 4
        if remainder != 0 {
            base64 += String(repeating: "=", count: 4 - remainder)
        }
        guard let data = Data(base64Encoded: base64),
              let object = try? JSONSerialization.jsonObject(with: data) as? [String: Any]
        else {
            return nil
        }
        return object
    }

    /// Tagged JSON tuple `["jwt", iss|null, sub]` or `["token", token]`.
    public static func accountClaim(_ token: String) -> String {
        if let claims = claimsOf(token), let sub = claims["sub"] as? String {
            let iss: Policy.Value = (claims["iss"] as? String).map { .string($0) } ?? .null
            let tuple: Policy.Value = .array([.string("jwt"), iss, .string(sub)])
            if let canonical = try? PolicyDigest.canonicalize(tuple) {
                return canonical
            }
        }
        let tuple: Policy.Value = .array([.string("token"), .string(token)])
        return (try? PolicyDigest.canonicalize(tuple)) ?? "[\"token\",\"\"]"
    }

    /// Account hash (`account:<first 32 hex of sha256(accountClaim)>`), or `nil` when anonymous.
    public static func accountOf(_ identityToken: String?) -> String? {
        guard let identityToken else { return nil }
        let hex = PolicyDigest.sha256Hex(accountClaim(identityToken))
        return "account:\(hex.prefix(32))"
    }
}
