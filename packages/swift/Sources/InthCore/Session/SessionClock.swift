import Foundation

/// Server-anchored session clock (`serverTime + (monotonic - t0)`), matching
/// `packages/sdk/core/src/session/clock.ts`.
@_spi(InthInternal) public final class SessionClock: @unchecked Sendable {
    private let lock = Lock()
    private let monotonic: @Sendable () -> Int64
    private let wall: @Sendable () -> Int64
    private var base: Int64
    private var t0: Int64

    public init(
        monotonic: @escaping @Sendable () -> Int64 = {
            Int64(ProcessInfo.processInfo.systemUptime * 1_000)
        },
        wallClock: @escaping @Sendable () -> Int64 = {
            Int64(Date().timeIntervalSince1970 * 1_000)
        }
    ) {
        self.monotonic = monotonic
        self.wall = wallClock
        self.base = wallClock()
        self.t0 = monotonic()
    }

    /// Re-anchors the session timeline to a server instant observed now.
    public func anchor(_ serverTime: String) {
        guard let parsed = Self.parseISO(serverTime) else { return }
        lock.withLock {
            base = parsed
            t0 = monotonic()
        }
    }

    /// Current time in epoch milliseconds on the server's timeline.
    public func nowMs() -> Int64 {
        lock.withLock {
            base + (monotonic() - t0)
        }
    }

    /// Current instant as UTC RFC 3339 with milliseconds (`YYYY-MM-DDTHH:mm:ss.sssZ`),
    /// matching JavaScript `Date.prototype.toISOString()`.
    public func now() -> String {
        Self.formatISO(nowMs())
    }

    /// The device's wall clock in epoch milliseconds.
    public func wallMs() -> Int64 {
        wall()
    }

    /// Current server-minus-device offset in milliseconds.
    public var offsetMs: Int64 {
        nowMs() - wallMs()
    }

    /// Formats epoch milliseconds as UTC RFC 3339 with exactly 3 fractional digits.
    public static func formatISO(_ ms: Int64) -> String {
        let clamped = max(-62_135_596_800_000, min(253_402_300_799_999, ms))
        let totalSeconds: Int64
        let millis: Int
        if clamped >= 0 {
            totalSeconds = clamped / 1_000
            millis = Int(clamped % 1_000)
        } else {
            let rem = clamped % 1_000
            if rem == 0 {
                totalSeconds = clamped / 1_000
                millis = 0
            } else {
                totalSeconds = (clamped / 1_000) - 1
                millis = Int(rem + 1_000)
            }
        }
        // Civil-from-days algorithm (Howard Hinnant), exact for years 0000..9999.
        let secsPerDay: Int64 = 86_400
        let days: Int64
        let daySecs: Int
        if totalSeconds >= 0 {
            days = totalSeconds / secsPerDay
            daySecs = Int(totalSeconds % secsPerDay)
        } else {
            let rem = totalSeconds % secsPerDay
            if rem == 0 {
                days = totalSeconds / secsPerDay
                daySecs = 0
            } else {
                days = (totalSeconds / secsPerDay) - 1
                daySecs = Int(rem + secsPerDay)
            }
        }
        let z = days + 719_468
        let era = (z >= 0 ? z : z - 146_096) / 146_097
        let doe = z - era * 146_097
        let yoe = (doe - doe / 1_460 + doe / 36_524 - doe / 146_096) / 365
        var y = yoe + era * 400
        let doy = doe - (365 * yoe + yoe / 4 - yoe / 100)
        let mp = (5 * doy + 2) / 153
        let d = doy - (153 * mp + 2) / 5 + 1
        let m = mp < 10 ? mp + 3 : mp - 9
        if m <= 2 { y += 1 }
        let hour = daySecs / 3_600
        let minute = (daySecs % 3_600) / 60
        let second = daySecs % 60
        // `%04lld-%02lld-%02lldT%02d:%02d:%02d.%03dZ`, written digit by digit:
        // `String(format:)` cost a tenth of a save. `y` is 1...9999 after the clamp.
        var out = [UInt8]()
        out.reserveCapacity(24)
        func put(_ value: Int64, _ width: Int, then separator: UInt8) {
            var digits = [UInt8](repeating: UInt8(ascii: "0"), count: width)
            var rest = value
            for index in stride(from: width - 1, through: 0, by: -1) {
                digits[index] = UInt8(ascii: "0") + UInt8(rest % 10)
                rest /= 10
            }
            out.append(contentsOf: digits)
            out.append(separator)
        }
        put(y, 4, then: UInt8(ascii: "-"))
        put(m, 2, then: UInt8(ascii: "-"))
        put(d, 2, then: UInt8(ascii: "T"))
        put(Int64(hour), 2, then: UInt8(ascii: ":"))
        put(Int64(minute), 2, then: UInt8(ascii: ":"))
        put(Int64(second), 2, then: UInt8(ascii: "."))
        put(Int64(millis), 3, then: UInt8(ascii: "Z"))
        return String(decoding: out, as: UTF8.self)
    }

    /// Parses a UTC RFC 3339 instant into epoch milliseconds (truncating sub-millisecond digits).
    public static func parseISO(_ instant: String) -> Int64? {
        guard let exact = try? PolicyCalendar.parseInstant(instant) else { return nil }
        // ExactInstant stores days since 0000-01-01? No, check PolicyCalendar.
        // Use civil-to-days directly from parsed fields for exact ms matching JS Date.parse.
        guard let date = parseFields(instant) else { return nil }
        _ = exact
        return date
    }

    private static func parseFields(_ instant: String) -> Int64? {
        let bytes = Array(instant.utf8)
        guard bytes.count >= 20, bytes.last == UInt8(ascii: "Z") else { return nil }
        func digits(_ start: Int, _ count: Int) -> Int64? {
            var v: Int64 = 0
            for i in start ..< (start + count) {
                let b = bytes[i]
                guard b >= 0x30 && b <= 0x39 else { return nil }
                v = v * 10 + Int64(b - 0x30)
            }
            return v
        }
        guard bytes[4] == UInt8(ascii: "-"),
              bytes[7] == UInt8(ascii: "-"),
              bytes[10] == UInt8(ascii: "T"),
              bytes[13] == UInt8(ascii: ":"),
              bytes[16] == UInt8(ascii: ":"),
              let year = digits(0, 4),
              let month = digits(5, 2),
              let day = digits(8, 2),
              let hour = digits(11, 2),
              let minute = digits(14, 2),
              let second = digits(17, 2)
        else { return nil }
        var millis: Int64 = 0
        if bytes.count > 20 {
            guard bytes[19] == UInt8(ascii: ".") else { return nil }
            let fracStart = 20
            let fracEnd = bytes.count - 1
            let fracCount = fracEnd - fracStart
            guard fracCount >= 1 && fracCount <= 9 else { return nil }
            var scale: Int64 = 100
            for i in fracStart ..< fracEnd {
                let b = bytes[i]
                guard b >= 0x30 && b <= 0x39 else { return nil }
                if scale > 0 {
                    millis += Int64(b - 0x30) * scale
                    scale /= 10
                }
            }
        }
        // Days from civil date (Howard Hinnant)
        let y = month <= 2 ? year - 1 : year
        let era = (y >= 0 ? y : y - 399) / 400
        let yoe = y - era * 400
        let mp = month > 2 ? month - 3 : month + 9
        let doy = (153 * mp + 2) / 5 + day - 1
        let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy
        let days = era * 146_097 + doe - 719_468
        let totalSecs = days * 86_400 + hour * 3_600 + minute * 60 + second
        return totalSecs * 1_000 + millis
    }
}
