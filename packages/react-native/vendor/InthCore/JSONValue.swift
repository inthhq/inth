import Foundation

/// A lossless JSON tree.
///
/// Two parts of the core need JSON it cannot statically type: the raw
/// `policyResolution` wire value, which must be validated before any of it is
/// trusted, and opaque response fields (`translations`) that the core stores and
/// hands back untouched. Parsing into `JSONValue` instead of `Any` keeps the
/// fail-closed checks in one place and keeps the result `Sendable`.
public enum JSONValue: Sendable, Equatable {
    case null
    case bool(Bool)
    case number(Double)
    case integer(Int64)
    case string(String)
    case array([JSONValue])
    case object([String: JSONValue])

    /// The value stored under `key`, or `nil` when this is not an object or the
    /// key is absent. Absent and explicit-null are distinguishable through
    /// ``object(_:)`` because only the latter stores `.null`.
    public subscript(key: String) -> JSONValue? {
        guard case let .object(fields) = self else { return nil }
        return fields[key]
    }

    public var arrayValue: [JSONValue]? {
        if case let .array(items) = self { return items }
        return nil
    }

    public var objectValue: [String: JSONValue]? {
        if case let .object(fields) = self { return fields }
        return nil
    }

    public var stringValue: String? {
        if case let .string(value) = self { return value }
        return nil
    }

    public var boolValue: Bool? {
        if case let .bool(value) = self { return value }
        return nil
    }

    /// Integral view of a number, `nil` unless the value is a whole number that
        /// fits `Int64`. Epoch milliseconds go through this so a float or a
    /// fractional timestamp never becomes a permission decision.
    public var intValue: Int64? {
        switch self {
        case let .integer(value): return value
        case let .number(value):
            guard value.isFinite, value == value.rounded(),
                  value >= Double(Int64.min), value <= Double(Int64.max)
            else { return nil }
            return Int64(value)
        default: return nil
        }
    }

    public var isNull: Bool {
        if case .null = self { return true }
        return false
    }

}

extension JSONValue: Codable {
    public init(from decoder: any Decoder) throws {
        if let container = try? decoder.singleValueContainer(), container.decodeNil() {
            self = .null
            return
        }
        let container = try decoder.singleValueContainer()
        if let value = try? container.decode(Bool.self) {
            self = .bool(value)
        } else if let value = try? container.decode(Int64.self) {
            self = .integer(value)
        } else if let value = try? container.decode(Double.self) {
            self = .number(value)
        } else if let value = try? container.decode(String.self) {
            self = .string(value)
        } else if let value = try? container.decode([JSONValue].self) {
            self = .array(value)
        } else if let value = try? container.decode([String: JSONValue].self) {
            self = .object(value)
        } else {
            throw DecodingError.dataCorruptedError(
                in: container,
                debugDescription: "Value is not representable as JSON"
            )
        }
    }

    public func encode(to encoder: any Encoder) throws {
        var container = encoder.singleValueContainer()
        switch self {
        case .null: try container.encodeNil()
        case let .bool(value): try container.encode(value)
        case let .integer(value): try container.encode(value)
        case let .number(value): try container.encode(value)
        case let .string(value): try container.encode(value)
        case let .array(value): try container.encode(value)
        case let .object(value): try container.encode(value)
        }
    }
}

/// JSON helpers shared by the transports and the persistence layer.
enum InthJSON {
    /// Encoder used for every outbound body and stored envelope.
    ///
    /// `sortedKeys` makes the output a pure function of the value, which is what
    /// lets a queued payload be compared byte-for-byte across a relaunch.
    static let output: JSONEncoder = {
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.sortedKeys]
        return encoder
    }()

    static let input = JSONDecoder()

    static func encode(_ value: some Encodable) throws -> Data {
        try output.encode(value)
    }

    static func decode<T: Decodable>(_ type: T.Type, from data: Data) throws -> T {
        try input.decode(type, from: data)
    }

    /// Parse untrusted response bytes. Returns `nil` rather than throwing so
    /// callers treat "not JSON" as just another shape to fail closed on.
    static func parse(_ data: Data) -> JSONValue? {
        try? input.decode(JSONValue.self, from: data)
    }

    static func encode(_ value: JSONValue) -> Data? {
        try? output.encode(value)
    }
}

/// JSON text the way kotlinx.serialization prints a `JsonElement`, with every object's keys
/// sorted: the canonical form both native cores hash a vendor list's identity from.
///
/// No whitespace, keys in UTF-16 code-unit order (Kotlin's `String.compareTo`), and strings
/// escaped exactly as kotlinx's `printQuoted`: `"` and `\`, the short escapes `\b \t \n \f \r`,
/// every other control character as a lowercase `\u00xx`, and nothing else (`/` and non-ASCII
/// stay as they are). Whole numbers print as integers. A fractional number, which only an
/// unknown served field can carry, prints in Swift's shortest form; Kotlin prints the served
/// literal, so the two agree only when the server wrote that same shortest form.
enum CanonicalJSON {
    static func write(_ value: JSONValue, into out: inout String) {
        switch value {
        case .null: out += "null"
        case let .bool(flag): out += flag ? "true" : "false"
        case let .integer(number): out += String(number)
        case let .number(number):
            if number.isFinite, number == number.rounded(), abs(number) < 9_007_199_254_740_992 {
                out += String(Int64(number))
            } else {
                out += String(describing: number)
            }
        case let .string(text): quote(text, into: &out)
        case let .array(items):
            out += "["
            for (index, item) in items.enumerated() {
                if index > 0 { out += "," }
                write(item, into: &out)
            }
            out += "]"
        case let .object(fields):
            out += "{"
            let keys = fields.keys.sorted { $0.utf16.lexicographicallyPrecedes($1.utf16) }
            for (index, key) in keys.enumerated() {
                if index > 0 { out += "," }
                quote(key, into: &out)
                out += ":"
                write(fields[key]!, into: &out)
            }
            out += "}"
        }
    }

    private static let hex = Array("0123456789abcdef")

    private static func quote(_ text: String, into out: inout String) {
        out += "\""
        for scalar in text.unicodeScalars {
            switch scalar {
            case "\"": out += "\\\""
            case "\\": out += "\\\\"
            case "\u{08}": out += "\\b"
            case "\t": out += "\\t"
            case "\n": out += "\\n"
            case "\u{0C}": out += "\\f"
            case "\r": out += "\\r"
            case let control where control.value < 0x20:
                out += "\\u00"
                out.append(hex[Int(control.value >> 4)])
                out.append(hex[Int(control.value & 0xF)])
            default: out.unicodeScalars.append(scalar)
            }
        }
        out += "\""
    }
}
