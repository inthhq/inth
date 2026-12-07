import CryptoKit
import Foundation

extension Policy {
    /// Computes a typed SHA-256 digest (`"<type>:<hex>"`) over the RFC 8785
    /// canonical JSON representation of `value` with NFC-normalized strings.
    ///
    /// When `value` is a JSON object, any top-level keys listed in `exclude`
    /// are omitted from the preimage (for example `"hash"` or `"signature"`).
    public static func digest(
        type: String,
        value: Value,
        exclude: Set<String> = []
    ) throws -> String {
        let preimage: Value
        if !exclude.isEmpty, case let .object(entries) = value {
            preimage = .object(entries.filter { !exclude.contains($0.key) })
        } else {
            preimage = value
        }
        let canonical = try PolicyDigest.canonicalize(preimage)
        return "\(type):\(PolicyDigest.sha256Hex(canonical))"
    }

    /// Computes a typed SHA-256 digest (`"<type>:<hex>"`) for any `Encodable`
    /// value over its RFC 8785 canonical JSON preimage.
    ///
    /// When the encoded value is a JSON object, any top-level keys listed in
    /// `exclude` are omitted from the preimage.
    public static func digest<T: Encodable>(
        type: String,
        value: T,
        exclude: Set<String> = []
    ) throws -> String {
        let tree = try PolicyValueEncoder.encode(value)
        return try digest(type: type, value: tree, exclude: exclude)
    }
}

/// RFC 8785 canonical JSON with NFC string normalization and SHA-256 digests.
enum PolicyDigest {
    private static let hexDigits: [UInt8] = Array("0123456789abcdef".utf8)

    /// Compares two strings by UTF-16 code units, as RFC 8785 and JavaScript `<` do.
    static func compareUTF16(_ lhs: String, _ rhs: String) -> Bool {
        lhs.utf16.lexicographicallyPrecedes(rhs.utf16)
    }

    /// Returns the NFC-normalized form of `text`, skipping normalization for ASCII strings.
    static func nfc(_ text: String) -> String {
        if text.utf8.allSatisfy({ $0 < 0x80 }) {
            return text
        }
        return text.precomposedStringWithCanonicalMapping
    }

    /// Formats an IEEE-754 double according to ECMAScript `Number::toString` / RFC 8785 §3.2.2.3.
    static func formatNumber(_ value: Double) throws -> String {
        guard value.isFinite else {
            throw Policy.Error.nonFiniteNumber
        }
        if value == 0 {
            return "0"
        }
        let negative = value < 0
        let absValue = negative ? -value : value
        let raw = String(absValue)

        // Swift's `String(Double)` uses the exact shortest round-to-even decimal
        // significand and base-10 exponent. Reformat its digits with ECMA-262's
        // fixed/exponential thresholds (-6 < n <= 0, 0 < n <= 21).
        let parts = raw.split(separator: "e", maxSplits: 1)
        let mantissaPart = parts[0]
        var exp = parts.count > 1 ? Int(parts[1])! : 0

        var digits: [UInt8] = []
        digits.reserveCapacity(20)
        if let dot = mantissaPart.firstIndex(of: ".") {
            let intPart = mantissaPart[..<dot]
            let fracPart = mantissaPart[mantissaPart.index(after: dot)...]
            digits.append(contentsOf: intPart.utf8)
            digits.append(contentsOf: fracPart.utf8)
            exp -= fracPart.count
        } else {
            digits.append(contentsOf: mantissaPart.utf8)
        }

        // Drop leading zeros (e.g. from "0.001").
        var start = 0
        while start + 1 < digits.count && digits[start] == UInt8(ascii: "0") {
            start += 1
        }
        // Drop trailing zeros (e.g. from "100.0"), shifting the exponent.
        var end = digits.count
        while end - 1 > start && digits[end - 1] == UInt8(ascii: "0") {
            end -= 1
            exp += 1
        }

        let k = end - start
        let n = k + exp // value = 0.<digits> * 10^n
        var out: [UInt8] = []
        out.reserveCapacity(max(k + 8, 24))
        if negative {
            out.append(UInt8(ascii: "-"))
        }

        if k <= n && n <= 21 {
            out.append(contentsOf: digits[start ..< end])
            if n > k {
                out.append(contentsOf: repeatElement(UInt8(ascii: "0"), count: n - k))
            }
        } else if 0 < n && n <= 21 {
            out.append(contentsOf: digits[start ..< (start + n)])
            out.append(UInt8(ascii: "."))
            out.append(contentsOf: digits[(start + n) ..< end])
        } else if -6 < n && n <= 0 {
            out.append(UInt8(ascii: "0"))
            out.append(UInt8(ascii: "."))
            if n < 0 {
                out.append(contentsOf: repeatElement(UInt8(ascii: "0"), count: -n))
            }
            out.append(contentsOf: digits[start ..< end])
        } else {
            let scientificExp = n - 1
            out.append(digits[start])
            if k > 1 {
                out.append(UInt8(ascii: "."))
                out.append(contentsOf: digits[(start + 1) ..< end])
            }
            out.append(UInt8(ascii: "e"))
            out.append(scientificExp >= 0 ? UInt8(ascii: "+") : UInt8(ascii: "-"))
            out.append(contentsOf: String(abs(scientificExp)).utf8)
        }

        return String(decoding: out, as: UTF8.self)
    }

    /// Quotes and escapes `text` per RFC 8785 §3.2.2.2 after NFC normalization.
    static func escapeString(_ text: String) -> String {
        let normalized = nfc(text)
        var out: [UInt8] = []
        out.reserveCapacity(normalized.utf8.count + 2)
        out.append(UInt8(ascii: "\""))
        for byte in normalized.utf8 {
            switch byte {
            case 0x22: // "
                out.append(UInt8(ascii: "\\"))
                out.append(UInt8(ascii: "\""))
            case 0x5C: // \
                out.append(UInt8(ascii: "\\"))
                out.append(UInt8(ascii: "\\"))
            case 0x08: // \b
                out.append(UInt8(ascii: "\\"))
                out.append(UInt8(ascii: "b"))
            case 0x09: // \t
                out.append(UInt8(ascii: "\\"))
                out.append(UInt8(ascii: "t"))
            case 0x0A: // \n
                out.append(UInt8(ascii: "\\"))
                out.append(UInt8(ascii: "n"))
            case 0x0C: // \f
                out.append(UInt8(ascii: "\\"))
                out.append(UInt8(ascii: "f"))
            case 0x0D: // \r
                out.append(UInt8(ascii: "\\"))
                out.append(UInt8(ascii: "r"))
            case 0x00 ..< 0x20:
                out.append(UInt8(ascii: "\\"))
                out.append(UInt8(ascii: "u"))
                out.append(UInt8(ascii: "0"))
                out.append(UInt8(ascii: "0"))
                out.append(hexDigits[Int(byte >> 4)])
                out.append(hexDigits[Int(byte & 0x0F)])
            default:
                out.append(byte)
            }
        }
        out.append(UInt8(ascii: "\""))
        return String(decoding: out, as: UTF8.self)
    }

    static func canonicalize(_ value: Policy.Value) throws -> String {
        var out = ""
        try appendCanonical(value, to: &out)
        return out
    }

    static func canonicalize<T: Encodable>(_ value: T) throws -> String {
        try canonicalize(PolicyValueEncoder.encode(value))
    }

    static func canonicalizeSet(_ values: [Policy.Value]) throws -> String {
        var items: [String] = []
        items.reserveCapacity(values.count)
        for value in values {
            items.append(try canonicalize(value))
        }
        items.sort(by: compareUTF16)
        return "[\(items.joined(separator: ","))]"
    }

    /// Parses raw RFC 8259 JSON bytes strictly, rejecting unpaired UTF-16
    /// surrogates and duplicate object keys (including keys that collide after
    /// NFC normalization), and returns RFC 8785 canonical JSON.
    static func canonicalize(jsonData: Data) throws -> String {
        var parser = StrictJSONParser(bytes: Array(jsonData))
        let node = try parser.parseDocument()
        var out = ""
        try appendCanonical(node, to: &out)
        return out
    }

    static func sha256Hex(_ text: String) -> String {
        let digest = SHA256.hash(data: Data(text.utf8))
        var out = [UInt8]()
        out.reserveCapacity(64)
        for byte in digest {
            out.append(hexDigits[Int(byte >> 4)])
            out.append(hexDigits[Int(byte & 0x0F)])
        }
        return String(decoding: out, as: UTF8.self)
    }

    private static func appendCanonical(_ value: Policy.Value, to out: inout String) throws {
        switch value {
        case .null:
            out.append("null")
        case let .bool(flag):
            out.append(flag ? "true" : "false")
        case let .number(number):
            out.append(try formatNumber(number))
        case let .string(text):
            out.append(escapeString(text))
        case let .array(items):
            out.append("[")
            for (index, item) in items.enumerated() {
                if index > 0 { out.append(",") }
                try appendCanonical(item, to: &out)
            }
            out.append("]")
        case let .object(entries):
            var normalized: [(key: String, value: Policy.Value)] = []
            normalized.reserveCapacity(entries.count)
            for (key, entry) in entries {
                normalized.append((nfc(key), entry))
            }
            normalized.sort { compareUTF16($0.key, $1.key) }
            if normalized.count > 1 {
                for index in 1 ..< normalized.count {
                    if normalized[index - 1].key.utf8.elementsEqual(normalized[index].key.utf8) {
                        throw Policy.Error.duplicateKey(normalized[index].key)
                    }
                }
            }
            out.append("{")
            for (index, pair) in normalized.enumerated() {
                if index > 0 { out.append(",") }
                out.append(escapeString(pair.key))
                out.append(":")
                try appendCanonical(pair.value, to: &out)
            }
            out.append("}")
        }
    }

    private enum RawNode {
        case null
        case bool(Bool)
        case number(Double)
        case string(String)
        case array([RawNode])
        case object([(String, RawNode)])
    }

    private static func appendCanonical(_ node: RawNode, to out: inout String) throws {
        switch node {
        case .null:
            out.append("null")
        case let .bool(flag):
            out.append(flag ? "true" : "false")
        case let .number(number):
            out.append(try formatNumber(number))
        case let .string(text):
            out.append(escapeString(text))
        case let .array(items):
            out.append("[")
            for (index, item) in items.enumerated() {
                if index > 0 { out.append(",") }
                try appendCanonical(item, to: &out)
            }
            out.append("]")
        case let .object(entries):
            var normalized: [(key: String, value: RawNode)] = []
            normalized.reserveCapacity(entries.count)
            for (key, entry) in entries {
                normalized.append((nfc(key), entry))
            }
            normalized.sort { compareUTF16($0.key, $1.key) }
            if normalized.count > 1 {
                for index in 1 ..< normalized.count {
                    if normalized[index - 1].key.utf8.elementsEqual(normalized[index].key.utf8) {
                        throw Policy.Error.duplicateKey(normalized[index].key)
                    }
                }
            }
            out.append("{")
            for (index, pair) in normalized.enumerated() {
                if index > 0 { out.append(",") }
                out.append(escapeString(pair.key))
                out.append(":")
                try appendCanonical(pair.value, to: &out)
            }
            out.append("}")
        }
    }

    /// Minimal strict RFC 8259 JSON parser preserving raw object key pairs and
    /// validating UTF-16 surrogate pairs before Swift `String` construction.
    private struct StrictJSONParser {
        let bytes: [UInt8]
        var index: Int = 0

        mutating func parseDocument() throws -> RawNode {
            skipWhitespace()
            let value = try parseValue()
            skipWhitespace()
            guard index == bytes.count else {
                throw Policy.Error.invalidJSON("trailing bytes at offset \(index)")
            }
            return value
        }

        private mutating func skipWhitespace() {
            while index < bytes.count {
                switch bytes[index] {
                case 0x20, 0x09, 0x0A, 0x0D:
                    index += 1
                default:
                    return
                }
            }
        }

        private mutating func parseValue() throws -> RawNode {
            skipWhitespace()
            guard index < bytes.count else {
                throw Policy.Error.invalidJSON("unexpected end of input")
            }
            switch bytes[index] {
            case UInt8(ascii: "{"):
                return try parseObject()
            case UInt8(ascii: "["):
                return try parseArray()
            case UInt8(ascii: "\""):
                return .string(try parseString())
            case UInt8(ascii: "t"):
                try expectLiteral("true")
                return .bool(true)
            case UInt8(ascii: "f"):
                try expectLiteral("false")
                return .bool(false)
            case UInt8(ascii: "n"):
                try expectLiteral("null")
                return .null
            case UInt8(ascii: "-"), UInt8(ascii: "0") ... UInt8(ascii: "9"):
                return .number(try parseNumber())
            default:
                throw Policy.Error.invalidJSON("unexpected byte \(bytes[index]) at offset \(index)")
            }
        }

        private mutating func expectLiteral(_ literal: String) throws {
            let expected = Array(literal.utf8)
            guard index + expected.count <= bytes.count else {
                throw Policy.Error.invalidJSON("truncated literal \(literal)")
            }
            for offset in 0 ..< expected.count {
                guard bytes[index + offset] == expected[offset] else {
                    throw Policy.Error.invalidJSON("expected \(literal) at offset \(index)")
                }
            }
            index += expected.count
        }

        private mutating func parseObject() throws -> RawNode {
            index += 1 // '{'
            skipWhitespace()
            var entries: [(String, RawNode)] = []
            if index < bytes.count && bytes[index] == UInt8(ascii: "}") {
                index += 1
                return .object(entries)
            }
            while true {
                skipWhitespace()
                guard index < bytes.count && bytes[index] == UInt8(ascii: "\"") else {
                    throw Policy.Error.invalidJSON("expected object key at offset \(index)")
                }
                let key = try parseString()
                skipWhitespace()
                guard index < bytes.count && bytes[index] == UInt8(ascii: ":") else {
                    throw Policy.Error.invalidJSON("expected ':' at offset \(index)")
                }
                index += 1
                let value = try parseValue()
                entries.append((key, value))
                skipWhitespace()
                guard index < bytes.count else {
                    throw Policy.Error.invalidJSON("unterminated object")
                }
                if bytes[index] == UInt8(ascii: "}") {
                    index += 1
                    return .object(entries)
                }
                guard bytes[index] == UInt8(ascii: ",") else {
                    throw Policy.Error.invalidJSON("expected ',' or '}' at offset \(index)")
                }
                index += 1
            }
        }

        private mutating func parseArray() throws -> RawNode {
            index += 1 // '['
            skipWhitespace()
            var items: [RawNode] = []
            if index < bytes.count && bytes[index] == UInt8(ascii: "]") {
                index += 1
                return .array(items)
            }
            while true {
                items.append(try parseValue())
                skipWhitespace()
                guard index < bytes.count else {
                    throw Policy.Error.invalidJSON("unterminated array")
                }
                if bytes[index] == UInt8(ascii: "]") {
                    index += 1
                    return .array(items)
                }
                guard bytes[index] == UInt8(ascii: ",") else {
                    throw Policy.Error.invalidJSON("expected ',' or ']' at offset \(index)")
                }
                index += 1
            }
        }

        private mutating func parseString() throws -> String {
            index += 1 // '"'
            var utf8: [UInt8] = []
            while index < bytes.count {
                let byte = bytes[index]
                if byte == UInt8(ascii: "\"") {
                    index += 1
                    guard let string = String(bytes: utf8, encoding: .utf8) else {
                        throw Policy.Error.invalidJSON("invalid UTF-8 in string")
                    }
                    return string
                }
                if byte < 0x20 {
                    throw Policy.Error.invalidJSON("unescaped control character in string")
                }
                if byte == UInt8(ascii: "\\") {
                    index += 1
                    guard index < bytes.count else {
                        throw Policy.Error.invalidJSON("unterminated escape sequence")
                    }
                    let esc = bytes[index]
                    index += 1
                    switch esc {
                    case UInt8(ascii: "\""): utf8.append(0x22)
                    case UInt8(ascii: "\\"): utf8.append(0x5C)
                    case UInt8(ascii: "/"): utf8.append(0x2F)
                    case UInt8(ascii: "b"): utf8.append(0x08)
                    case UInt8(ascii: "f"): utf8.append(0x0C)
                    case UInt8(ascii: "n"): utf8.append(0x0A)
                    case UInt8(ascii: "r"): utf8.append(0x0D)
                    case UInt8(ascii: "t"): utf8.append(0x09)
                    case UInt8(ascii: "u"):
                        let unit = try parseHex4()
                        if (0xD800 ... 0xDBFF).contains(unit) {
                            guard index + 1 < bytes.count,
                                  bytes[index] == UInt8(ascii: "\\"),
                                  bytes[index + 1] == UInt8(ascii: "u")
                            else {
                                throw Policy.Error.loneSurrogate
                            }
                            index += 2
                            let low = try parseHex4()
                            guard (0xDC00 ... 0xDFFF).contains(low) else {
                                throw Policy.Error.loneSurrogate
                            }
                            let scalarValue = 0x10000 + ((UInt32(unit) - 0xD800) << 10) + (UInt32(low) - 0xDC00)
                            guard let scalar = Unicode.Scalar(scalarValue) else {
                                throw Policy.Error.loneSurrogate
                            }
                            utf8.append(contentsOf: scalar.utf8)
                        } else if (0xDC00 ... 0xDFFF).contains(unit) {
                            throw Policy.Error.loneSurrogate
                        } else {
                            guard let scalar = Unicode.Scalar(UInt32(unit)) else {
                                throw Policy.Error.invalidJSON("invalid Unicode scalar")
                            }
                            utf8.append(contentsOf: scalar.utf8)
                        }
                    default:
                        throw Policy.Error.invalidJSON("invalid escape character")
                    }
                } else {
                    utf8.append(byte)
                    index += 1
                }
            }
            throw Policy.Error.invalidJSON("unterminated string")
        }

        private mutating func parseHex4() throws -> UInt16 {
            guard index + 4 <= bytes.count else {
                throw Policy.Error.invalidJSON("truncated \\u escape")
            }
            var value: UInt16 = 0
            for _ in 0 ..< 4 {
                let b = bytes[index]
                index += 1
                let digit: UInt16
                switch b {
                case 0x30 ... 0x39: digit = UInt16(b - 0x30)
                case 0x41 ... 0x46: digit = UInt16(b - 0x41 + 10)
                case 0x61 ... 0x66: digit = UInt16(b - 0x61 + 10)
                default: throw Policy.Error.invalidJSON("invalid hex digit in \\u escape")
                }
                value = (value << 4) | digit
            }
            return value
        }

        private mutating func parseNumber() throws -> Double {
            let start = index
            if bytes[index] == UInt8(ascii: "-") {
                index += 1
                guard index < bytes.count else {
                    throw Policy.Error.invalidJSON("invalid number")
                }
            }
            if bytes[index] == UInt8(ascii: "0") {
                index += 1
            } else if (UInt8(ascii: "1") ... UInt8(ascii: "9")).contains(bytes[index]) {
                while index < bytes.count && (UInt8(ascii: "0") ... UInt8(ascii: "9")).contains(bytes[index]) {
                    index += 1
                }
            } else {
                throw Policy.Error.invalidJSON("invalid number at offset \(start)")
            }
            if index < bytes.count && bytes[index] == UInt8(ascii: ".") {
                index += 1
                let fracStart = index
                while index < bytes.count && (UInt8(ascii: "0") ... UInt8(ascii: "9")).contains(bytes[index]) {
                    index += 1
                }
                guard index > fracStart else {
                    throw Policy.Error.invalidJSON("missing fractional digits")
                }
            }
            if index < bytes.count && (bytes[index] == UInt8(ascii: "e") || bytes[index] == UInt8(ascii: "E")) {
                index += 1
                if index < bytes.count && (bytes[index] == UInt8(ascii: "+") || bytes[index] == UInt8(ascii: "-")) {
                    index += 1
                }
                let expStart = index
                while index < bytes.count && (UInt8(ascii: "0") ... UInt8(ascii: "9")).contains(bytes[index]) {
                    index += 1
                }
                guard index > expStart else {
                    throw Policy.Error.invalidJSON("missing exponent digits")
                }
            }
            let slice = String(decoding: bytes[start ..< index], as: UTF8.self)
            guard let number = Double(slice) else {
                throw Policy.Error.invalidJSON("unparseable number \(slice)")
            }
            return number
        }
    }
}

/// Encodes any `Encodable` directly into a ``Policy/Value`` tree without
/// serializing and re-parsing JSON bytes.
enum PolicyValueEncoder {
    static func encode<T: Encodable>(_ value: T) throws -> Policy.Value {
        if let direct = value as? Policy.Value {
            return direct
        }
        let box = Box()
        let encoder = Impl(box: box, codingPath: [])
        try value.encode(to: encoder)
        return box.value
    }

    private final class Box {
        var value: Policy.Value = .null
    }

    private final class Impl: Encoder {
        let box: Box
        let codingPath: [any CodingKey]
        let userInfo: [CodingUserInfoKey: Any] = [:]

        init(box: Box, codingPath: [any CodingKey]) {
            self.box = box
            self.codingPath = codingPath
        }

        func container<Key: CodingKey>(keyedBy type: Key.Type) -> KeyedEncodingContainer<Key> {
            let container = KeyedContainer<Key>(box: box, codingPath: codingPath)
            return KeyedEncodingContainer(container)
        }

        func unkeyedContainer() -> any UnkeyedEncodingContainer {
            UnkeyedContainer(box: box, codingPath: codingPath)
        }

        func singleValueContainer() -> any SingleValueEncodingContainer {
            SingleValueContainer(box: box, codingPath: codingPath)
        }
    }

    private final class KeyedContainer<Key: CodingKey>: KeyedEncodingContainerProtocol {
        let box: Box
        let codingPath: [any CodingKey]

        init(box: Box, codingPath: [any CodingKey]) {
            self.box = box
            self.codingPath = codingPath
            if case .object = box.value {} else {
                box.value = .object([:])
            }
        }

        private func set(_ value: Policy.Value, forKey key: Key) {
            if case var .object(dict) = box.value {
                dict[key.stringValue] = value
                box.value = .object(dict)
            } else {
                box.value = .object([key.stringValue: value])
            }
        }

        func encodeNil(forKey key: Key) throws { set(.null, forKey: key) }
        func encode(_ value: Bool, forKey key: Key) throws { set(.bool(value), forKey: key) }
        func encode(_ value: String, forKey key: Key) throws { set(.string(value), forKey: key) }
        func encode(_ value: Double, forKey key: Key) throws { set(.number(value), forKey: key) }
        func encode(_ value: Float, forKey key: Key) throws { set(.number(Double(value)), forKey: key) }
        func encode(_ value: Int, forKey key: Key) throws { set(.number(Double(value)), forKey: key) }
        func encode(_ value: Int8, forKey key: Key) throws { set(.number(Double(value)), forKey: key) }
        func encode(_ value: Int16, forKey key: Key) throws { set(.number(Double(value)), forKey: key) }
        func encode(_ value: Int32, forKey key: Key) throws { set(.number(Double(value)), forKey: key) }
        func encode(_ value: Int64, forKey key: Key) throws { set(.number(Double(value)), forKey: key) }
        func encode(_ value: UInt, forKey key: Key) throws { set(.number(Double(value)), forKey: key) }
        func encode(_ value: UInt8, forKey key: Key) throws { set(.number(Double(value)), forKey: key) }
        func encode(_ value: UInt16, forKey key: Key) throws { set(.number(Double(value)), forKey: key) }
        func encode(_ value: UInt32, forKey key: Key) throws { set(.number(Double(value)), forKey: key) }
        func encode(_ value: UInt64, forKey key: Key) throws { set(.number(Double(value)), forKey: key) }

        func encode<T: Encodable>(_ value: T, forKey key: Key) throws {
            let child = Box()
            let encoder = Impl(box: child, codingPath: codingPath + [key])
            try value.encode(to: encoder)
            set(child.value, forKey: key)
        }

        func nestedContainer<NestedKey: CodingKey>(
            keyedBy keyType: NestedKey.Type, forKey key: Key
        ) -> KeyedEncodingContainer<NestedKey> {
            let child = Box()
            let container = KeyedContainer<NestedKey>(box: child, codingPath: codingPath + [key])
            // Link via ReferenceKeyedContainer is unnecessary for simple models; handle via ProxyBox.
            return KeyedEncodingContainer(ProxyKeyedContainer<NestedKey>(
                onUpdate: { [weak self] val in self?.set(val, forKey: key) },
                inner: container
            ))
        }

        func nestedUnkeyedContainer(forKey key: Key) -> any UnkeyedEncodingContainer {
            let child = Box()
            let container = UnkeyedContainer(box: child, codingPath: codingPath + [key])
            return ProxyUnkeyedContainer(
                onUpdate: { [weak self] val in self?.set(val, forKey: key) },
                inner: container
            )
        }

        func superEncoder() -> any Encoder {
            Impl(box: box, codingPath: codingPath)
        }

        func superEncoder(forKey key: Key) -> any Encoder {
            Impl(box: box, codingPath: codingPath + [key])
        }
    }

    private final class UnkeyedContainer: UnkeyedEncodingContainer {
        let box: Box
        let codingPath: [any CodingKey]
        var count: Int {
            if case let .array(items) = box.value { return items.count }
            return 0
        }

        init(box: Box, codingPath: [any CodingKey]) {
            self.box = box
            self.codingPath = codingPath
            if case .array = box.value {} else {
                box.value = .array([])
            }
        }

        private func append(_ value: Policy.Value) {
            if case var .array(items) = box.value {
                items.append(value)
                box.value = .array(items)
            } else {
                box.value = .array([value])
            }
        }

        func encodeNil() throws { append(.null) }
        func encode(_ value: Bool) throws { append(.bool(value)) }
        func encode(_ value: String) throws { append(.string(value)) }
        func encode(_ value: Double) throws { append(.number(value)) }
        func encode(_ value: Float) throws { append(.number(Double(value))) }
        func encode(_ value: Int) throws { append(.number(Double(value))) }
        func encode(_ value: Int8) throws { append(.number(Double(value))) }
        func encode(_ value: Int16) throws { append(.number(Double(value))) }
        func encode(_ value: Int32) throws { append(.number(Double(value))) }
        func encode(_ value: Int64) throws { append(.number(Double(value))) }
        func encode(_ value: UInt) throws { append(.number(Double(value))) }
        func encode(_ value: UInt8) throws { append(.number(Double(value))) }
        func encode(_ value: UInt16) throws { append(.number(Double(value))) }
        func encode(_ value: UInt32) throws { append(.number(Double(value))) }
        func encode(_ value: UInt64) throws { append(.number(Double(value))) }

        func encode<T: Encodable>(_ value: T) throws {
            let child = Box()
            let encoder = Impl(box: child, codingPath: codingPath)
            try value.encode(to: encoder)
            append(child.value)
        }

        func nestedContainer<NestedKey: CodingKey>(
            keyedBy keyType: NestedKey.Type
        ) -> KeyedEncodingContainer<NestedKey> {
            let idx = count
            append(.object([:]))
            let child = Box()
            let container = KeyedContainer<NestedKey>(box: child, codingPath: codingPath)
            return KeyedEncodingContainer(ProxyKeyedContainer<NestedKey>(
                onUpdate: { [weak self] val in
                    if case var .array(items) = self?.box.value, idx < items.count {
                        items[idx] = val
                        self?.box.value = .array(items)
                    }
                },
                inner: container
            ))
        }

        func nestedUnkeyedContainer() -> any UnkeyedEncodingContainer {
            let idx = count
            append(.array([]))
            let child = Box()
            let container = UnkeyedContainer(box: child, codingPath: codingPath)
            return ProxyUnkeyedContainer(
                onUpdate: { [weak self] val in
                    if case var .array(items) = self?.box.value, idx < items.count {
                        items[idx] = val
                        self?.box.value = .array(items)
                    }
                },
                inner: container
            )
        }

        func superEncoder() -> any Encoder {
            Impl(box: box, codingPath: codingPath)
        }
    }

    private final class SingleValueContainer: SingleValueEncodingContainer {
        let box: Box
        let codingPath: [any CodingKey]

        init(box: Box, codingPath: [any CodingKey]) {
            self.box = box
            self.codingPath = codingPath
        }

        func encodeNil() throws { box.value = .null }
        func encode(_ value: Bool) throws { box.value = .bool(value) }
        func encode(_ value: String) throws { box.value = .string(value) }
        func encode(_ value: Double) throws { box.value = .number(value) }
        func encode(_ value: Float) throws { box.value = .number(Double(value)) }
        func encode(_ value: Int) throws { box.value = .number(Double(value)) }
        func encode(_ value: Int8) throws { box.value = .number(Double(value)) }
        func encode(_ value: Int16) throws { box.value = .number(Double(value)) }
        func encode(_ value: Int32) throws { box.value = .number(Double(value)) }
        func encode(_ value: Int64) throws { box.value = .number(Double(value)) }
        func encode(_ value: UInt) throws { box.value = .number(Double(value)) }
        func encode(_ value: UInt8) throws { box.value = .number(Double(value)) }
        func encode(_ value: UInt16) throws { box.value = .number(Double(value)) }
        func encode(_ value: UInt32) throws { box.value = .number(Double(value)) }
        func encode(_ value: UInt64) throws { box.value = .number(Double(value)) }

        func encode<T: Encodable>(_ value: T) throws {
            let encoder = Impl(box: box, codingPath: codingPath)
            try value.encode(to: encoder)
        }
    }

    private final class ProxyKeyedContainer<Key: CodingKey>: KeyedEncodingContainerProtocol {
        let onUpdate: (Policy.Value) -> Void
        let inner: KeyedContainer<Key>
        var codingPath: [any CodingKey] { inner.codingPath }

        init(onUpdate: @escaping (Policy.Value) -> Void, inner: KeyedContainer<Key>) {
            self.onUpdate = onUpdate
            self.inner = inner
            onUpdate(inner.box.value)
        }

        private func sync() { onUpdate(inner.box.value) }

        func encodeNil(forKey key: Key) throws { try inner.encodeNil(forKey: key); sync() }
        func encode(_ value: Bool, forKey key: Key) throws { try inner.encode(value, forKey: key); sync() }
        func encode(_ value: String, forKey key: Key) throws { try inner.encode(value, forKey: key); sync() }
        func encode(_ value: Double, forKey key: Key) throws { try inner.encode(value, forKey: key); sync() }
        func encode(_ value: Float, forKey key: Key) throws { try inner.encode(value, forKey: key); sync() }
        func encode(_ value: Int, forKey key: Key) throws { try inner.encode(value, forKey: key); sync() }
        func encode(_ value: Int8, forKey key: Key) throws { try inner.encode(value, forKey: key); sync() }
        func encode(_ value: Int16, forKey key: Key) throws { try inner.encode(value, forKey: key); sync() }
        func encode(_ value: Int32, forKey key: Key) throws { try inner.encode(value, forKey: key); sync() }
        func encode(_ value: Int64, forKey key: Key) throws { try inner.encode(value, forKey: key); sync() }
        func encode(_ value: UInt, forKey key: Key) throws { try inner.encode(value, forKey: key); sync() }
        func encode(_ value: UInt8, forKey key: Key) throws { try inner.encode(value, forKey: key); sync() }
        func encode(_ value: UInt16, forKey key: Key) throws { try inner.encode(value, forKey: key); sync() }
        func encode(_ value: UInt32, forKey key: Key) throws { try inner.encode(value, forKey: key); sync() }
        func encode(_ value: UInt64, forKey key: Key) throws { try inner.encode(value, forKey: key); sync() }
        func encode<T: Encodable>(_ value: T, forKey key: Key) throws { try inner.encode(value, forKey: key); sync() }

        func nestedContainer<NestedKey: CodingKey>(
            keyedBy keyType: NestedKey.Type, forKey key: Key
        ) -> KeyedEncodingContainer<NestedKey> {
            inner.nestedContainer(keyedBy: keyType, forKey: key)
        }

        func nestedUnkeyedContainer(forKey key: Key) -> any UnkeyedEncodingContainer {
            inner.nestedUnkeyedContainer(forKey: key)
        }

        func superEncoder() -> any Encoder { inner.superEncoder() }
        func superEncoder(forKey key: Key) -> any Encoder { inner.superEncoder(forKey: key) }
    }

    private final class ProxyUnkeyedContainer: UnkeyedEncodingContainer {
        let onUpdate: (Policy.Value) -> Void
        let inner: UnkeyedContainer
        var codingPath: [any CodingKey] { inner.codingPath }
        var count: Int { inner.count }

        init(onUpdate: @escaping (Policy.Value) -> Void, inner: UnkeyedContainer) {
            self.onUpdate = onUpdate
            self.inner = inner
            onUpdate(inner.box.value)
        }

        private func sync() { onUpdate(inner.box.value) }

        func encodeNil() throws { try inner.encodeNil(); sync() }
        func encode(_ value: Bool) throws { try inner.encode(value); sync() }
        func encode(_ value: String) throws { try inner.encode(value); sync() }
        func encode(_ value: Double) throws { try inner.encode(value); sync() }
        func encode(_ value: Float) throws { try inner.encode(value); sync() }
        func encode(_ value: Int) throws { try inner.encode(value); sync() }
        func encode(_ value: Int8) throws { try inner.encode(value); sync() }
        func encode(_ value: Int16) throws { try inner.encode(value); sync() }
        func encode(_ value: Int32) throws { try inner.encode(value); sync() }
        func encode(_ value: Int64) throws { try inner.encode(value); sync() }
        func encode(_ value: UInt) throws { try inner.encode(value); sync() }
        func encode(_ value: UInt8) throws { try inner.encode(value); sync() }
        func encode(_ value: UInt16) throws { try inner.encode(value); sync() }
        func encode(_ value: UInt32) throws { try inner.encode(value); sync() }
        func encode(_ value: UInt64) throws { try inner.encode(value); sync() }
        func encode<T: Encodable>(_ value: T) throws { try inner.encode(value); sync() }

        func nestedContainer<NestedKey: CodingKey>(
            keyedBy keyType: NestedKey.Type
        ) -> KeyedEncodingContainer<NestedKey> {
            inner.nestedContainer(keyedBy: keyType)
        }

        func nestedUnkeyedContainer() -> any UnkeyedEncodingContainer {
            inner.nestedUnkeyedContainer()
        }

        func superEncoder() -> any Encoder { inner.superEncoder() }
    }
}
