#if canImport(InthCore)
@_spi(InthInternal) import InthCore
#endif
import Foundation

/// Wrapper around `InthCore`'s ``PolicyCalendar/ExactInstant`` for bridge tests.
struct InthGateInstant: Comparable, Sendable {
    let exact: PolicyCalendar.ExactInstant

    static func < (lhs: InthGateInstant, rhs: InthGateInstant) -> Bool {
        lhs.exact < rhs.exact
    }
}

/// An instant or a period the engine would reject with a `RangeError`.
public enum InthGateCalendarError: Error, Equatable, Sendable {
    case invalidInstant(String)
    case invalidPeriod(String)
}

/// Bridge facade over `InthCore`'s ``PolicyCalendar``.
enum InthGateCalendar {
    static func mapError(_ error: Error) -> Error {
        switch error {
        case let Policy.Error.invalidInstant(text):
            return InthGateCalendarError.invalidInstant(text)
        case let Policy.Error.invalidPeriod(text):
            return InthGateCalendarError.invalidPeriod(text)
        default:
            return error
        }
    }

    static func parseInstant(_ text: String) throws -> InthGateInstant {
        do {
            return InthGateInstant(exact: try PolicyCalendar.parseInstant(text))
        } catch {
            throw mapError(error)
        }
    }

    static func earliest(_ at: String, _ periods: [String]) throws -> InthGateInstant? {
        do {
            return try PolicyCalendar.pickExact(at, periods, earliest: true).map(InthGateInstant.init)
        } catch {
            throw mapError(error)
        }
    }

    static func addPeriod(_ at: String, _ period: String) throws -> String? {
        do {
            return try PolicyCalendar.addPeriod(at, period)
        } catch {
            throw mapError(error)
        }
    }

    static func toInstant(_ at: InthGateInstant) -> String? {
        PolicyCalendar.toInstant(at.exact)
    }

    static func instant(_ date: Date) -> String {
        PolicyCalendar.instant(from: date)
    }
}
