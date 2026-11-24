import Foundation

/// An instant or `consentMax`/`noticeRepeat` deadline, exact to the nanosecond. The
/// Swift twin of `ExactInstant` in `@inth/policy-packs` (`src/internal/calendar.ts`),
/// carrying only what `gate` needs from it.
///
/// The TypeScript engine keeps days as `bigint` so a deadline past year 9999 stays
/// exact. The gate only compares a deadline with an instant (which has a four-digit
/// year) and prints one that is not past 9999, so every deadline past 9999-12-31 is
/// the same value here, ``beyond``, which sorts after every instant and prints as
/// `nil`, as `toInstant` does.
struct InthGateInstant: Comparable, Sendable {
    /// Days since 1970-01-01.
    let day: Int64
    /// Nanoseconds into the day.
    let ns: Int64

    static let beyond = InthGateInstant(day: .max, ns: 0)

    static func < (lhs: InthGateInstant, rhs: InthGateInstant) -> Bool {
        lhs.day != rhs.day ? lhs.day < rhs.day : lhs.ns < rhs.ns
    }
}

/// An instant or a period the engine would reject with a `RangeError`.
public enum InthGateCalendarError: Error, Equatable, Sendable {
    case invalidInstant(String)
    case invalidPeriod(String)
}

/// ISO 8601 periods and RFC 3339 UTC instants without `Date` or a calendar, so every
/// device gives the TypeScript engine's answer (spec D7).
enum InthGateCalendar {
    private static let nsPerSecond: Int64 = 1_000_000_000
    private static let nsPerDay: Int64 = 86_400 * nsPerSecond
    private static let secondsPerDay: Int64 = 86_400
    /// Digits past which a period component reaches past year 9999 on its own, even in seconds.
    private static let maxComponentDigits = 15
    /// Months that take any four-digit year past 9999.
    private static let monthsPastLastYear: Int64 = 10_000 * 12

    static let lastDay = daysFromCivil(year: 9999, month: 12, day: 31)

    private struct Period {
        var years: Int64 = 0
        var months: Int64 = 0
        var weeks: Int64 = 0
        var days: Int64 = 0
        var hours: Int64 = 0
        var minutes: Int64 = 0
        var seconds: Int64 = 0
        var beyond = false
    }

    // MARK: Civil dates (Howard Hinnant's algorithms, public domain)

    private static func floorDiv(_ a: Int64, _ b: Int64) -> Int64 {
        let q = a / b
        return a % b < 0 ? q - 1 : q
    }

    static func daysFromCivil(year: Int64, month: Int64, day: Int64) -> Int64 {
        let y = month <= 2 ? year - 1 : year
        let era = floorDiv(y, 400)
        let yoe = y - era * 400
        let mp = (month + 9) % 12
        let doy = (153 * mp + 2) / 5 + day - 1
        let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy
        return era * 146_097 + doe - 719_468
    }

    private static func civilFromDays(_ days: Int64) -> (year: Int64, month: Int64, day: Int64) {
        let z = days + 719_468
        let era = floorDiv(z, 146_097)
        let doe = z - era * 146_097
        let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365
        let doy = doe - (365 * yoe + yoe / 4 - yoe / 100)
        let mp = (5 * doy + 2) / 153
        let day = doy - (153 * mp + 2) / 5 + 1
        let month = mp < 10 ? mp + 3 : mp - 9
        return (yoe + era * 400 + (month <= 2 ? 1 : 0), month, day)
    }

    private static func daysInMonth(year: Int64, month: Int64) -> Int64 {
        switch month {
        case 2:
            let leap = (year % 4 == 0 && year % 100 != 0) || year % 400 == 0
            return leap ? 29 : 28
        case 4, 6, 9, 11:
            return 30
        default:
            return 31
        }
    }

    // MARK: Parsing

    private static func isDigit(_ byte: UInt8) -> Bool { byte >= 0x30 && byte <= 0x39 }

    private static func number(_ bytes: ArraySlice<UInt8>) -> Int64 {
        bytes.reduce(0) { $0 * 10 + Int64($1 - 0x30) }
    }

    /// `^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(\.\d{1,9})?Z$`, then a calendar
    /// date and a clock time, as `parseInstant` checks them.
    static func parseInstant(_ text: String) throws -> InthGateInstant {
        let b = Array(text.utf8)
        let invalid = InthGateCalendarError.invalidInstant(text)
        guard b.count >= 20, b.last == UInt8(ascii: "Z"),
              b[4] == UInt8(ascii: "-"), b[7] == UInt8(ascii: "-"), b[10] == UInt8(ascii: "T"),
              b[13] == UInt8(ascii: ":"), b[16] == UInt8(ascii: ":") else { throw invalid }
        for index in [0, 1, 2, 3, 5, 6, 8, 9, 11, 12, 14, 15, 17, 18] where !isDigit(b[index]) {
            throw invalid
        }
        var fraction: Int64 = 0
        if b.count > 20 {
            let digits = b[20 ..< b.count - 1]
            guard b[19] == UInt8(ascii: "."), (1 ... 9).contains(digits.count), digits.allSatisfy(isDigit) else {
                throw invalid
            }
            fraction = number(digits)
            for _ in digits.count ..< 9 { fraction *= 10 }
        } else if b.count != 20 {
            throw invalid
        }
        let year = number(b[0 ..< 4]), month = number(b[5 ..< 7]), day = number(b[8 ..< 10])
        guard (1 ... 12).contains(month), day >= 1, day <= daysInMonth(year: year, month: month) else {
            throw invalid
        }
        let hours = number(b[11 ..< 13]), minutes = number(b[14 ..< 16]), seconds = number(b[17 ..< 19])
        guard hours <= 23, minutes <= 59, seconds <= 59 else { throw invalid }
        return InthGateInstant(
            day: daysFromCivil(year: year, month: month, day: day),
            ns: ((hours * 60 + minutes) * 60 + seconds) * nsPerSecond + fraction
        )
    }

    /// `^P(?!$)(\d+Y)?(\d+M)?(\d+W)?(\d+D)?(T(?=\d)(\d+H)?(\d+M)?(\d+S)?)?$`.
    private static func parsePeriod(_ text: String) throws -> Period {
        let b = Array(text.utf8)
        let invalid = InthGateCalendarError.invalidPeriod(text)
        guard b.count > 1, b[0] == UInt8(ascii: "P") else { throw invalid }
        var period = Period()
        var index = 1

        func component(_ designators: String, from next: inout Int) throws -> (Int, Int64) {
            let start = index
            while index < b.count, isDigit(b[index]) { index += 1 }
            guard index > start, index < b.count else { throw invalid }
            let designator = Array(designators.utf8)
            guard let slot = designator.indices.first(where: { $0 >= next && designator[$0] == b[index] }) else {
                throw invalid
            }
            var digits = b[start ..< index]
            while digits.count > 1, digits.first == UInt8(ascii: "0") { digits = digits.dropFirst() }
            index += 1
            next = slot + 1
            if digits.count > maxComponentDigits {
                period.beyond = true
                return (slot, 0)
            }
            return (slot, number(digits))
        }

        var next = 0
        while index < b.count, b[index] != UInt8(ascii: "T") {
            let (slot, value) = try component("YMWD", from: &next)
            switch slot {
            case 0: period.years = value
            case 1: period.months = value
            case 2: period.weeks = value
            default: period.days = value
            }
        }
        if index < b.count {
            index += 1
            guard index < b.count, isDigit(b[index]) else { throw invalid }
            next = 0
            while index < b.count {
                let (slot, value) = try component("HMS", from: &next)
                switch slot {
                case 0: period.hours = value
                case 1: period.minutes = value
                default: period.seconds = value
                }
            }
        }
        return period
    }

    // MARK: Arithmetic

    private static func addMonths(_ day: Int64, _ months: Int64) -> Int64 {
        if months == 0 { return day }
        let (year, month, dom) = civilFromDays(day)
        let index = year * 12 + (month - 1) + months
        let nextYear = floorDiv(index, 12)
        let nextMonth = index - nextYear * 12 + 1
        return daysFromCivil(year: nextYear, month: nextMonth,
                             day: min(dom, daysInMonth(year: nextYear, month: nextMonth)))
    }

    /// `at + period` with month-end clamping, then weeks and days, then the time part.
    private static func add(_ at: InthGateInstant, _ p: Period) -> InthGateInstant {
        let months = p.years * 12 + p.months
        if p.beyond || months >= monthsPastLastYear { return .beyond }
        let seconds = p.hours * 3600 + p.minutes * 60 + p.seconds
        let ns = at.ns + (seconds % secondsPerDay) * nsPerSecond
        let day = addMonths(at.day, months) + p.weeks * 7 + p.days + seconds / secondsPerDay + ns / nsPerDay
        return day > lastDay ? .beyond : InthGateInstant(day: day, ns: ns % nsPerDay)
    }

    /// The earliest of `at + p` over `periods`; `nil` when `periods` is empty
    /// (`pickExact(at, periods, 'earliest')`).
    static func earliest(_ at: String, _ periods: [String]) throws -> InthGateInstant? {
        let start = try parseInstant(at)
        var best: InthGateInstant?
        for period in periods {
            let candidate = add(start, try parsePeriod(period))
            if best.map({ candidate < $0 }) ?? true { best = candidate }
        }
        return best
    }

    /// `addPeriod`: `at + period`, or `nil` past year 9999.
    static func addPeriod(_ at: String, _ period: String) throws -> String? {
        toInstant(add(try parseInstant(at), try parsePeriod(period)))
    }

    // MARK: Printing

    private static func pad(_ value: Int64, _ width: Int) -> String {
        let digits = String(value)
        return String(repeating: "0", count: max(0, width - digits.count)) + digits
    }

    /// RFC 3339 with 3, 6 or 9 fraction digits (the fewest that stay exact), or `nil`
    /// past 9999-12-31T23:59:59.999999999Z.
    static func toInstant(_ at: InthGateInstant) -> String? {
        if at.day > lastDay { return nil }
        let (year, month, day) = civilFromDays(at.day)
        let seconds = at.ns / nsPerSecond
        let fraction = at.ns % nsPerSecond
        var text = "\(pad(year, 4))-\(pad(month, 2))-\(pad(day, 2))T"
            + "\(pad(seconds / 3600, 2)):\(pad(seconds / 60 % 60, 2)):\(pad(seconds % 60, 2))"
        if fraction != 0 {
            if fraction % 1_000_000 == 0 {
                text += "." + pad(fraction / 1_000_000, 3)
            } else if fraction % 1000 == 0 {
                text += "." + pad(fraction / 1000, 6)
            } else {
                text += "." + pad(fraction, 9)
            }
        }
        return text + "Z"
    }

    /// The device clock as an `Instant`, to the millisecond.
    static func instant(_ date: Date) -> String {
        let ms = Int64((date.timeIntervalSince1970 * 1000).rounded(.down))
        let day = floorDiv(ms, 86_400_000)
        // A device clock is never past year 9999.
        return toInstant(InthGateInstant(day: day, ns: (ms - day * 86_400_000) * 1_000_000)) ?? ""
    }
}
