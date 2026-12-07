import Foundation

/// Signed arbitrary-precision integer with a zero-allocation `Int64` fast path.
///
/// Used by ``PolicyCalendar`` so every schema-valid ISO 8601 period, even a
/// 400-digit duration, adds and compares exactly while normal dates and
/// periods stay in a single machine word.
struct PolicyExactInt: Comparable, Equatable, Hashable, Sendable {
    private static let base: UInt64 = 1_000_000_000
    private static let base32: UInt32 = 1_000_000_000

    private enum Storage: Equatable, Hashable, Sendable {
        case small(Int64)
        /// Always strictly outside `Int64.min ... Int64.max`, little-endian base 10^9 limbs.
        case big(negative: Bool, limbs: [UInt32])
    }

    private let storage: Storage

    static let zero = PolicyExactInt(0)

    init(_ value: Int64) {
        storage = .small(value)
    }

    init(_ value: Int) {
        storage = .small(Int64(value))
    }

    /// Parses a non-empty slice of ASCII decimal digits (`'0'...'9'`).
    init(asciiDigits: ArraySlice<UInt8>) {
        var digits = asciiDigits
        while digits.count > 1 && digits.first == UInt8(ascii: "0") {
            digits = digits.dropFirst()
        }
        if digits.count <= 18 {
            var value: Int64 = 0
            for byte in digits {
                value = value * 10 + Int64(byte - 0x30)
            }
            storage = .small(value)
            return
        }
        var limbs: [UInt32] = []
        limbs.reserveCapacity((digits.count + 8) / 9)
        var end = digits.endIndex
        while end > digits.startIndex {
            let start = max(digits.startIndex, end - 9)
            var chunk: UInt32 = 0
            var idx = start
            while idx < end {
                chunk = chunk * 10 + UInt32(digits[idx] - 0x30)
                idx += 1
            }
            limbs.append(chunk)
            end = start
        }
        storage = Self.canonicalStorage(negative: false, limbs: limbs)
    }

    var int64Value: Int64? {
        if case let .small(v) = storage { return v }
        return nil
    }

    var isZero: Bool {
        if case .small(0) = storage { return true }
        return false
    }

    static prefix func - (value: PolicyExactInt) -> PolicyExactInt {
        switch value.storage {
        case let .small(v):
            if v == Int64.min {
                return PolicyExactInt(storage: canonicalStorage(negative: false, limbs: limbs(of: v.magnitude)))
            }
            return PolicyExactInt(-v)
        case let .big(negative, limbs):
            return PolicyExactInt(storage: canonicalStorage(negative: !negative, limbs: limbs))
        }
    }

    static func < (lhs: PolicyExactInt, rhs: PolicyExactInt) -> Bool {
        switch (lhs.storage, rhs.storage) {
        case let (.small(a), .small(b)):
            return a < b
        case let (.small, .big(neg, _)):
            return !neg
        case let (.big(neg, _), .small):
            return neg
        case let (.big(negA, limbsA), .big(negB, limbsB)):
            if negA != negB { return negA }
            let cmp = compareMagnitudes(limbsA, limbsB)
            return negA ? cmp > 0 : cmp < 0
        }
    }

    static func + (lhs: PolicyExactInt, rhs: PolicyExactInt) -> PolicyExactInt {
        if case let (.small(a), .small(b)) = (lhs.storage, rhs.storage) {
            let (sum, overflow) = a.addingReportingOverflow(b)
            if !overflow { return PolicyExactInt(sum) }
        }
        let (negA, magA) = lhs.signedMagnitude()
        let (negB, magB) = rhs.signedMagnitude()
        if negA == negB {
            return PolicyExactInt(storage: canonicalStorage(negative: negA, limbs: addMagnitudes(magA, magB)))
        }
        let cmp = compareMagnitudes(magA, magB)
        if cmp == 0 { return .zero }
        if cmp > 0 {
            return PolicyExactInt(storage: canonicalStorage(negative: negA, limbs: subMagnitudes(magA, magB)))
        }
        return PolicyExactInt(storage: canonicalStorage(negative: negB, limbs: subMagnitudes(magB, magA)))
    }

    static func - (lhs: PolicyExactInt, rhs: PolicyExactInt) -> PolicyExactInt {
        lhs + (-rhs)
    }

    static func * (lhs: PolicyExactInt, rhs: UInt64) -> PolicyExactInt {
        if rhs == 0 || lhs.isZero { return .zero }
        if rhs == 1 { return lhs }
        if case let .small(a) = lhs.storage, rhs <= UInt64(Int64.max) {
            let (prod, overflow) = a.multipliedReportingOverflow(by: Int64(rhs))
            if !overflow { return PolicyExactInt(prod) }
        }
        let (neg, mag) = lhs.signedMagnitude()
        return PolicyExactInt(storage: canonicalStorage(negative: neg, limbs: mulMagnitude(mag, by: rhs)))
    }

    /// Floored division by a small positive `divisor` (`<= 18_000_000_000`):
    /// `self == quotient * divisor + remainder` with `0 <= remainder < divisor`.
    func floorDivMod(by divisor: UInt64) -> (quotient: PolicyExactInt, remainder: UInt64) {
        precondition(divisor > 0 && divisor <= 18_000_000_000)
        if case let .small(a) = storage {
            let d = Int64(divisor)
            let q = a / d
            let r = a % d
            if r < 0 {
                return (PolicyExactInt(q) - PolicyExactInt(1), UInt64(r + d))
            }
            return (PolicyExactInt(q), UInt64(r))
        }
        let (neg, mag) = signedMagnitude()
        let (qMag, rem) = Self.divModMagnitude(mag, by: divisor)
        if !neg {
            return (PolicyExactInt(storage: Self.canonicalStorage(negative: false, limbs: qMag)), rem)
        }
        if rem == 0 {
            return (PolicyExactInt(storage: Self.canonicalStorage(negative: true, limbs: qMag)), 0)
        }
        let nextQ = Self.addMagnitudes(qMag, [1])
        return (PolicyExactInt(storage: Self.canonicalStorage(negative: true, limbs: nextQ)), divisor - rem)
    }

    private init(storage: Storage) {
        self.storage = storage
    }

    private func signedMagnitude() -> (negative: Bool, limbs: [UInt32]) {
        switch storage {
        case let .small(v):
            return (v < 0, Self.limbs(of: v.magnitude))
        case let .big(negative, limbs):
            return (negative, limbs)
        }
    }

    private static func limbs(of magnitude: UInt64) -> [UInt32] {
        if magnitude == 0 { return [] }
        var remaining = magnitude
        var out: [UInt32] = []
        while remaining > 0 {
            out.append(UInt32(remaining % base))
            remaining /= base
        }
        return out
    }

    private static func normalize(_ limbs: [UInt32]) -> [UInt32] {
        var count = limbs.count
        while count > 0 && limbs[count - 1] == 0 {
            count -= 1
        }
        return count == limbs.count ? limbs : Array(limbs[0 ..< count])
    }

    private static func canonicalStorage(negative: Bool, limbs raw: [UInt32]) -> Storage {
        let trimmed = normalize(raw)
        if trimmed.isEmpty { return .small(0) }
        if trimmed.count <= 3 {
            // Compute UInt64 magnitude if it fits.
            var acc: UInt64 = 0
            var overflow = false
            for limb in trimmed.reversed() {
                let (m, ov1) = acc.multipliedReportingOverflow(by: base)
                let (s, ov2) = m.addingReportingOverflow(UInt64(limb))
                if ov1 || ov2 {
                    overflow = true
                    break
                }
                acc = s
            }
            if !overflow {
                if !negative && acc <= UInt64(Int64.max) {
                    return .small(Int64(acc))
                }
                if negative {
                    let minMag = Int64.min.magnitude
                    if acc < minMag {
                        return .small(-Int64(acc))
                    }
                    if acc == minMag {
                        return .small(Int64.min)
                    }
                }
            }
        }
        return .big(negative: negative, limbs: trimmed)
    }

    private static func compareMagnitudes(_ a: [UInt32], _ b: [UInt32]) -> Int {
        if a.count != b.count { return a.count < b.count ? -1 : 1 }
        var idx = a.count - 1
        while idx >= 0 {
            if a[idx] != b[idx] { return a[idx] < b[idx] ? -1 : 1 }
            idx -= 1
        }
        return 0
    }

    private static func addMagnitudes(_ a: [UInt32], _ b: [UInt32]) -> [UInt32] {
        let count = max(a.count, b.count)
        var out: [UInt32] = []
        out.reserveCapacity(count + 1)
        var carry: UInt64 = 0
        for i in 0 ..< count {
            let av: UInt64 = i < a.count ? UInt64(a[i]) : 0
            let bv: UInt64 = i < b.count ? UInt64(b[i]) : 0
            let sum = av + bv + carry
            if sum >= base {
                out.append(UInt32(sum - base))
                carry = 1
            } else {
                out.append(UInt32(sum))
                carry = 0
            }
        }
        if carry > 0 { out.append(UInt32(carry)) }
        return out
    }

    /// Requires `a >= b`.
    private static func subMagnitudes(_ a: [UInt32], _ b: [UInt32]) -> [UInt32] {
        var out: [UInt32] = []
        out.reserveCapacity(a.count)
        var borrow: Int64 = 0
        for i in 0 ..< a.count {
            let av = Int64(a[i])
            let bv: Int64 = i < b.count ? Int64(b[i]) : 0
            var diff = av - bv - borrow
            if diff < 0 {
                diff += Int64(base32)
                borrow = 1
            } else {
                borrow = 0
            }
            out.append(UInt32(diff))
        }
        return normalize(out)
    }

    private static func mulMagnitude(_ a: [UInt32], by factor: UInt64) -> [UInt32] {
        // Split factor into base-10^9 limbs so intermediate products stay in UInt64.
        let factorLimbs = limbs(of: factor)
        if factorLimbs.count == 1 {
            let f = UInt64(factorLimbs[0])
            var out: [UInt32] = []
            out.reserveCapacity(a.count + 1)
            var carry: UInt64 = 0
            for limb in a {
                let prod = UInt64(limb) * f + carry
                out.append(UInt32(prod % base))
                carry = prod / base
            }
            while carry > 0 {
                out.append(UInt32(carry % base))
                carry /= base
            }
            return out
        }
        var out = [UInt32](repeating: 0, count: a.count + factorLimbs.count)
        for i in 0 ..< a.count {
            var carry: UInt64 = 0
            let ai = UInt64(a[i])
            for j in 0 ..< factorLimbs.count {
                let cur = UInt64(out[i + j]) + ai * UInt64(factorLimbs[j]) + carry
                out[i + j] = UInt32(cur % base)
                carry = cur / base
            }
            var k = i + factorLimbs.count
            while carry > 0 {
                let cur = UInt64(out[k]) + carry
                out[k] = UInt32(cur % base)
                carry = cur / base
                k += 1
            }
        }
        return normalize(out)
    }

    private static func divModMagnitude(_ a: [UInt32], by divisor: UInt64) -> ([UInt32], UInt64) {
        var quotient = [UInt32](repeating: 0, count: a.count)
        var rem: UInt64 = 0
        var i = a.count - 1
        while i >= 0 {
            let cur = rem * base + UInt64(a[i])
            quotient[i] = UInt32(cur / divisor)
            rem = cur % divisor
            i -= 1
        }
        return (normalize(quotient), rem)
    }
}
