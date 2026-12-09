import Foundation

/// Exact ISO 8601 calendar period and RFC 3339 UTC instant arithmetic without
/// `Date` or `Calendar`, matching `@inth/policies/period` (spec D7).
@_spi(InthInternal)
@_spi(InthInternal) public enum PolicyCalendar {
    /// An instant or deadline, exact to the nanosecond and unbounded in years.
    @_spi(InthInternal)
    public struct ExactInstant: Comparable, Equatable, Hashable, Sendable {
        /// Days since 1970-01-01.
        let day: PolicyExactInt
        /// Nanoseconds into the day (`0 ..< 86_400_000_000_000`).
        let ns: Int64

        public static func < (lhs: ExactInstant, rhs: ExactInstant) -> Bool {
            lhs.day != rhs.day ? lhs.day < rhs.day : lhs.ns < rhs.ns
        }
    }

    struct ParsedPeriod: Equatable, Sendable {
        var years: PolicyExactInt = .zero
        var months: PolicyExactInt = .zero
        var weeks: PolicyExactInt = .zero
        var days: PolicyExactInt = .zero
        var hours: PolicyExactInt = .zero
        var minutes: PolicyExactInt = .zero
        var seconds: PolicyExactInt = .zero
    }

    private struct Span {
        let months: Int
        let days: PolicyExactInt
        let seconds: Int
    }

    private static let nsPerMs: Int64 = 1_000_000
    private static let nsPerSecond: Int64 = 1_000_000_000
    private static let nsPerMinute: Int64 = 60 * nsPerSecond
    private static let nsPerHour: Int64 = 60 * nsPerMinute
    private static let nsPerDay: Int64 = 24 * nsPerHour
    private static let secondsPerDay: UInt64 = 86_400
    private static let daysPerCycle: Int64 = 146_097
    private static let yearsPerCycle: UInt64 = 400
    private static let monthsPerCycle: UInt64 = 4_800
    private static let monthDaysBound = PolicyExactInt(1 << 20)

    /// The last day an RFC 3339 four-digit-year instant can name: `9999-12-31`.
    private static let lastDay = daysFromCivil(year: PolicyExactInt(9999), month: 12, day: 31)

    /// Dates in one 400-year Gregorian cycle starting `2000-01-01` that month
    /// addition can distinguish: day 1 and days past the 28th of each month.
    private static let cycleCheckDates: [Int64] = {
        var dates: [Int64] = []
        dates.reserveCapacity(18_000)
        for m in 0 ..< 4_800 {
            let year = Int64(2000 + m / 12)
            let month = (m % 12) + 1
            let first = cycleDaysFromCivil(year: year, month: month, day: 1)
            let length = monthLength(leap: isLeapYear(year), month: month)
            for dom in [1, 29, 30, 31] where dom <= length {
                dates.append(first + Int64(dom - 1))
            }
        }
        return dates
    }()

    // MARK: Civil-date conversions (Howard Hinnant's algorithms, public domain)

    private static func floorDiv(_ a: Int64, _ b: Int64) -> Int64 {
        let q = a / b
        return a % b < 0 ? q - 1 : q
    }

    private static func isLeapYear(_ year: Int64) -> Bool {
        (year % 4 == 0 && year % 100 != 0) || year % 400 == 0
    }

    private static func monthLength(leap: Bool, month: Int) -> Int {
        if month == 2 { return leap ? 29 : 28 }
        return (month == 4 || month == 6 || month == 9 || month == 11) ? 30 : 31
    }

    private static func cycleDaysFromCivil(year: Int64, month: Int, day: Int) -> Int64 {
        let y = month <= 2 ? year - 1 : year
        let era = floorDiv(y, 400)
        let yoe = y - era * 400
        let mp = Int64((month + 9) % 12)
        let doy = (153 * mp + 2) / 5 + Int64(day) - 1
        let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy
        return era * daysPerCycle + doe - 719_468
    }

    private static func cycleCivilFromDays(_ days: Int64) -> (year: Int64, month: Int, day: Int) {
        let z = days + 719_468
        let era = floorDiv(z, daysPerCycle)
        let doe = z - era * daysPerCycle
        let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365
        let doy = doe - (365 * yoe + yoe / 4 - yoe / 100)
        let mp = (5 * doy + 2) / 153
        let day = Int(doy - (153 * mp + 2) / 5 + 1)
        let month = Int(mp < 10 ? mp + 3 : mp - 9)
        let year = yoe + era * 400 + (month <= 2 ? 1 : 0)
        return (year, month, day)
    }

    private static func daysFromCivil(year: PolicyExactInt, month: Int, day: Int) -> PolicyExactInt {
        let (cycles, local) = year.floorDivMod(by: yearsPerCycle)
        return cycles * UInt64(daysPerCycle) + PolicyExactInt(cycleDaysFromCivil(year: Int64(local), month: month, day: day))
    }

    private static func civilFromDays(_ days: PolicyExactInt) -> (year: PolicyExactInt, month: Int, day: Int) {
        let (cycles, local) = days.floorDivMod(by: UInt64(daysPerCycle))
        let civil = cycleCivilFromDays(Int64(local))
        return (PolicyExactInt(civil.year) + cycles * yearsPerCycle, civil.month, civil.day)
    }

    private static func daysInMonth(year: PolicyExactInt, month: Int) -> Int {
        let (_, localYear) = year.floorDivMod(by: yearsPerCycle)
        return monthLength(leap: isLeapYear(Int64(localYear)), month: month)
    }

    // MARK: Parsing

    private static func isASCIIDigit(_ byte: UInt8) -> Bool {
        byte >= 0x30 && byte <= 0x39
    }

    private static func parseSmallInt(_ bytes: ArraySlice<UInt8>) -> Int64 {
        var value: Int64 = 0
        for byte in bytes {
            value = value * 10 + Int64(byte - 0x30)
        }
        return value
    }

    /// Parses an RFC 3339 UTC timestamp (`YYYY-MM-DDTHH:MM:SS(.f{1,9})?Z`).
    @_spi(InthInternal)
    public static func parseInstant(_ text: String) throws -> ExactInstant {
        let b = Array(text.utf8)
        let invalid = Policy.Error.invalidInstant(text)
        guard b.count >= 20, b.last == UInt8(ascii: "Z"),
              b[4] == UInt8(ascii: "-"), b[7] == UInt8(ascii: "-"), b[10] == UInt8(ascii: "T"),
              b[13] == UInt8(ascii: ":"), b[16] == UInt8(ascii: ":")
        else {
            throw invalid
        }
        for idx in [0, 1, 2, 3, 5, 6, 8, 9, 11, 12, 14, 15, 17, 18] where !isASCIIDigit(b[idx]) {
            throw invalid
        }
        var fraction: Int64 = 0
        if b.count > 20 {
            let digits = b[20 ..< (b.count - 1)]
            guard b[19] == UInt8(ascii: "."), (1 ... 9).contains(digits.count), digits.allSatisfy(isASCIIDigit) else {
                throw invalid
            }
            fraction = parseSmallInt(digits)
            for _ in digits.count ..< 9 {
                fraction *= 10
            }
        }
        let year = parseSmallInt(b[0 ..< 4])
        let month = Int(parseSmallInt(b[5 ..< 7]))
        let day = Int(parseSmallInt(b[8 ..< 10]))
        guard (1 ... 12).contains(month), day >= 1, day <= monthLength(leap: isLeapYear(year), month: month) else {
            throw invalid
        }
        let hours = parseSmallInt(b[11 ..< 13])
        let minutes = parseSmallInt(b[14 ..< 16])
        let seconds = parseSmallInt(b[17 ..< 19])
        guard hours <= 23, minutes <= 59, seconds <= 59 else {
            throw invalid
        }
        return ExactInstant(
            day: PolicyExactInt(cycleDaysFromCivil(year: year, month: month, day: day)),
            ns: hours * nsPerHour + minutes * nsPerMinute + seconds * nsPerSecond + fraction
        )
    }

    static func parsePeriod(_ text: String) throws -> ParsedPeriod {
        let b = Array(text.utf8)
        let invalid = Policy.Error.invalidPeriod(text)
        guard b.count > 1, b[0] == UInt8(ascii: "P") else {
            throw invalid
        }
        var period = ParsedPeriod()
        var index = 1

        func readComponent(_ designators: [UInt8], nextSlot: inout Int) throws -> (Int, PolicyExactInt) {
            let start = index
            while index < b.count && isASCIIDigit(b[index]) {
                index += 1
            }
            guard index > start && index < b.count else {
                throw invalid
            }
            let marker = b[index]
            var found: Int?
            for slot in nextSlot ..< designators.count where designators[slot] == marker {
                found = slot
                break
            }
            guard let slot = found else {
                throw invalid
            }
            let value = PolicyExactInt(asciiDigits: b[start ..< index])
            index += 1
            nextSlot = slot + 1
            return (slot, value)
        }

        let dateDesignators: [UInt8] = [UInt8(ascii: "Y"), UInt8(ascii: "M"), UInt8(ascii: "W"), UInt8(ascii: "D")]
        var nextSlot = 0
        while index < b.count && b[index] != UInt8(ascii: "T") {
            let (slot, value) = try readComponent(dateDesignators, nextSlot: &nextSlot)
            switch slot {
            case 0: period.years = value
            case 1: period.months = value
            case 2: period.weeks = value
            default: period.days = value
            }
        }
        if index < b.count {
            // Skip 'T'; at least one time component must follow.
            index += 1
            guard index < b.count && isASCIIDigit(b[index]) else {
                throw invalid
            }
            let timeDesignators: [UInt8] = [UInt8(ascii: "H"), UInt8(ascii: "M"), UInt8(ascii: "S")]
            nextSlot = 0
            while index < b.count {
                let (slot, value) = try readComponent(timeDesignators, nextSlot: &nextSlot)
                switch slot {
                case 0: period.hours = value
                case 1: period.minutes = value
                default: period.seconds = value
                }
            }
        }
        return period
    }

    static func isPeriod(_ value: String) -> Bool {
        (try? parsePeriod(value)) != nil
    }

    // MARK: Formatting

    private static func pad(_ value: Int64, width: Int) -> String {
        let digits = String(value)
        if digits.count >= width { return digits }
        return String(repeating: "0", count: width - digits.count) + digits
    }

    /// Formats `exact` as RFC 3339 with 3, 6, or 9 fractional digits (the
    /// fewest that preserve exactness), or `nil` past `9999-12-31T23:59:59.999999999Z`.
    @_spi(InthInternal)
    public static func toInstant(_ exact: ExactInstant) -> String? {
        if exact.day > lastDay {
            return nil
        }
        let civil = civilFromDays(exact.day)
        guard let year = civil.year.int64Value else {
            return nil
        }
        let seconds = exact.ns / nsPerSecond
        let fraction = exact.ns % nsPerSecond
        var text = "\(pad(year, width: 4))-\(pad(Int64(civil.month), width: 2))-\(pad(Int64(civil.day), width: 2))T"
            + "\(pad(seconds / 3600, width: 2)):\(pad((seconds / 60) % 60, width: 2)):\(pad(seconds % 60, width: 2))"
        if fraction != 0 {
            if fraction % nsPerMs == 0 {
                text += ".\(pad(fraction / nsPerMs, width: 3))"
            } else if fraction % 1000 == 0 {
                text += ".\(pad(fraction / 1000, width: 6))"
            } else {
                text += ".\(pad(fraction, width: 9))"
            }
        }
        return text + "Z"
    }

    static func wireInstant(_ exact: ExactInstant) throws -> String {
        guard let instant = toInstant(exact) else {
            throw Policy.Error.invalidInstant("Instant past year 9999")
        }
        return instant
    }

    /// Formats a Foundation `Date` as an RFC 3339 UTC instant to the millisecond.
    @_spi(InthInternal)
    public static func instant(from date: Date) -> String {
        let ms = Int64((date.timeIntervalSince1970 * 1000).rounded(.down))
        let day = floorDiv(ms, 86_400_000)
        let ns = (ms - day * 86_400_000) * nsPerMs
        return toInstant(ExactInstant(day: PolicyExactInt(day), ns: ns)) ?? ""
    }

    // MARK: Arithmetic

    private static func addMonthsToDay(_ day: PolicyExactInt, _ months: PolicyExactInt) -> PolicyExactInt {
        if months.isZero { return day }
        let civil = civilFromDays(day)
        let index = civil.year * 12 + PolicyExactInt(civil.month - 1) + months
        let (nextYear, monthZeroBased) = index.floorDivMod(by: 12)
        let nextMonth = Int(monthZeroBased) + 1
        let clampedDay = min(civil.day, daysInMonth(year: nextYear, month: nextMonth))
        return daysFromCivil(year: nextYear, month: nextMonth, day: clampedDay)
    }

    private static func addParsed(_ at: ExactInstant, _ period: ParsedPeriod) -> ExactInstant {
        let totalMonths = period.years * 12 + period.months
        let day = addMonthsToDay(at.day, totalMonths) + period.weeks * 7 + period.days
        let totalSeconds = period.hours * 3600 + period.minutes * 60 + period.seconds
        let (wholeDays, remSeconds) = totalSeconds.floorDivMod(by: secondsPerDay)
        let ns = at.ns + Int64(remSeconds) * nsPerSecond
        let extraDays = ns / nsPerDay
        return ExactInstant(
            day: day + wholeDays + PolicyExactInt(extraDays),
            ns: ns % nsPerDay
        )
    }

    static func addExact(_ at: String, _ period: String) throws -> ExactInstant {
        addParsed(try parseInstant(at), try parsePeriod(period))
    }

    static func addExact(_ at: ExactInstant, _ period: String) throws -> ExactInstant {
        addParsed(at, try parsePeriod(period))
    }

    @_spi(InthInternal)
    public static func addPeriod(_ at: String, _ period: String) throws -> String? {
        toInstant(try addExact(at, period))
    }

    @_spi(InthInternal)
    public static func compareInstants(_ lhs: String, _ rhs: String) throws -> Int {
        let a = try parseInstant(lhs)
        let b = try parseInstant(rhs)
        if a < b { return -1 }
        if b < a { return 1 }
        return 0
    }

    static func compareToExact(_ at: String, _ deadline: ExactInstant) throws -> Int {
        let a = try parseInstant(at)
        if a < deadline { return -1 }
        if deadline < a { return 1 }
        return 0
    }

    @_spi(InthInternal)
    public static func pickExact(
        _ at: String,
        _ periods: [String],
        earliest: Bool
    ) throws -> ExactInstant? {
        let start = try parseInstant(at)
        return try pickExact(start, periods, earliest: earliest)
    }

    static func pickExact(
        _ start: ExactInstant,
        _ periods: [String],
        earliest: Bool
    ) throws -> ExactInstant? {
        var best: ExactInstant?
        for period in periods {
            let candidate = addParsed(start, try parsePeriod(period))
            if let current = best {
                if earliest ? (candidate < current) : (candidate > current) {
                    best = candidate
                }
            } else {
                best = candidate
            }
        }
        return best
    }

    @_spi(InthInternal)
    public static func earliestDeadline(_ at: String, _ periods: [String]) throws -> String? {
        try pickExact(at, periods, earliest: true).flatMap(toInstant)
    }

    @_spi(InthInternal)
    public static func latestDeadline(_ at: String, _ periods: [String]) throws -> String? {
        try pickExact(at, periods, earliest: false).flatMap(toInstant)
    }

    // MARK: Universal period comparison (`atMost`)

    private static func spanOf(_ period: ParsedPeriod) -> Span {
        let totalMonths = period.years * 12 + period.months
        let (monthCycles, remMonths) = totalMonths.floorDivMod(by: monthsPerCycle)
        let totalSeconds = period.hours * 3600 + period.minutes * 60 + period.seconds
        let (secDays, remSeconds) = totalSeconds.floorDivMod(by: secondsPerDay)
        let days = monthCycles * UInt64(daysPerCycle) + period.weeks * 7 + period.days + secDays
        return Span(months: Int(remMonths), days: days, seconds: Int(remSeconds))
    }

    private static func cycleMonthDays(_ day: Int64, _ months: Int) -> Int64 {
        if months == 0 { return 0 }
        let civil = cycleCivilFromDays(day)
        let index = civil.year * 12 + Int64(civil.month - 1) + Int64(months)
        let nextYear = floorDiv(index, 12)
        let nextMonth = Int(index - nextYear * 12) + 1
        let last = monthLength(leap: isLeapYear(nextYear), month: nextMonth)
        return cycleDaysFromCivil(year: nextYear, month: nextMonth, day: min(civil.day, last)) - day
    }

    @_spi(InthInternal)
    public static func atMostViolation(_ fact: String, _ bound: String) throws -> String? {
        let f = spanOf(try parsePeriod(fact))
        let b = spanOf(try parsePeriod(bound))
        let slack = b.days - f.days
        let tie = f.seconds > b.seconds

        if f.months == b.months || slack < -monthDaysBound {
            let always = slack < .zero || (slack.isZero && tie)
            if always {
                let start = cycleDaysFromCivil(year: 2000, month: 1, day: 1)
                return try wireInstant(ExactInstant(day: PolicyExactInt(start), ns: 0))
            }
            return nil
        }
        if slack <= monthDaysBound, let limit = slack.int64Value {
            for day in cycleCheckDates {
                let gap = cycleMonthDays(day, f.months) - cycleMonthDays(day, b.months)
                if gap > limit || (gap == limit && tie) {
                    return try wireInstant(ExactInstant(day: PolicyExactInt(day), ns: 0))
                }
            }
        }
        return nil
    }

    @_spi(InthInternal)
    public static func atMostHolds(_ fact: String, _ bound: String) throws -> Bool {
        try atMostViolation(fact, bound) == nil
    }
}
