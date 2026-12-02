import Foundation

/// Pure consent-policy engine for Inth's resolved policies, session state,
/// operation gates, UI envelopes, and canonical SHA-256 digests.
///
/// Every function in this namespace is pure and synchronous: it performs no
/// network I/O, storage access, or UI work.
public enum Policy {
    static let engineVersion = "0.0.0+e1"
    static let settingsLinkNotice = "@settings-link"
    static let noticeAtCollectionID = "notice-at-collection"
    static let rootRevision = "root"

    /// Errors thrown when input data cannot be canonicalized, digested, or
    /// evaluated as a calendar instant or ISO 8601 period.
    public enum Error: Swift.Error, Equatable, Sendable {
        /// A floating-point value was `NaN` or infinite, which RFC 8785 forbids.
        case nonFiniteNumber
        /// Two object keys collided after Unicode NFC normalization.
        case duplicateKey(String)
        /// A JSON string contained an unpaired UTF-16 surrogate escape.
        case loneSurrogate
        /// Raw JSON bytes were syntactically invalid.
        case invalidJSON(String)
        /// An instant string was not a valid RFC 3339 UTC timestamp.
        case invalidInstant(String)
        /// A period string was not a valid ISO 8601 duration.
        case invalidPeriod(String)
    }

    /// A JSON value for canonicalization, typed digests, and untyped adapter
    /// options.
    public enum Value: Equatable, Hashable, Sendable {
        case null
        case bool(Bool)
        case number(Double)
        case string(String)
        case array([Value])
        case object([String: Value])
    }
}

extension Policy.Value: Codable {
    public init(from decoder: any Decoder) throws {
        let container = try decoder.singleValueContainer()
        if container.decodeNil() {
            self = .null
        } else if let bool = try? container.decode(Bool.self) {
            self = .bool(bool)
        } else if let number = try? container.decode(Double.self) {
            self = .number(number)
        } else if let string = try? container.decode(String.self) {
            self = .string(string)
        } else if let array = try? container.decode([Policy.Value].self) {
            self = .array(array)
        } else if let object = try? container.decode([String: Policy.Value].self) {
            self = .object(object)
        } else {
            throw DecodingError.dataCorruptedError(
                in: container,
                debugDescription: "Unsupported JSON value"
            )
        }
    }

    public func encode(to encoder: any Encoder) throws {
        var container = encoder.singleValueContainer()
        switch self {
        case .null:
            try container.encodeNil()
        case let .bool(value):
            try container.encode(value)
        case let .number(value):
            try container.encode(value)
        case let .string(value):
            try container.encode(value)
        case let .array(values):
            try container.encode(values)
        case let .object(entries):
            try container.encode(entries)
        }
    }
}
