/**
 * ISO 8601 periods and UTC instants, computed without `Date` so every
 * runtime gives the same answer (spec D7).
 *
 * - Period components and day counts are exact integers (`bigint`), so any
 *   schema-valid period, however long, is added and compared exactly.
 * - `addPeriod` adds years and months first, clamping to the month end
 *   (31 Jan + P1M = 28 or 29 Feb), then weeks and days, then the time part.
 * - Instants are RFC 3339 with four-digit years (§2). The helpers pick the
 *   winning deadline exactly, then return null when it lies past year 9999:
 *   for a minimum (refusalMin, retention min) the minimum never elapses, so
 *   the record or refusal is held; for a maximum there is no reachable
 *   deadline. `compareInstants` accepts only four-digit years.
 * - Periods are never compared to each other; callers compute deadlines and
 *   take the earliest or latest instant.
 * - `atMostHolds(fact, bound)` holds iff `t + fact <= t + bound` for every
 *   calendar date `t`.
 */

import {
	addExact,
	compareExact,
	parseInstant,
	pickExact,
	toInstant,
} from './internal/calendar';
import type { Instant, Period } from './internal/calendar';

export type { Instant, ParsedPeriod, Period } from './internal/calendar';
export {
	atMostHolds,
	atMostViolation,
	isPeriod,
	parsePeriod,
} from './internal/calendar';

/** `at + period`, with month-end clamping; null past year 9999. */
export const addPeriod = function addPeriod(
	at: Instant,
	period: Period
): Instant | null {
	return toInstant(addExact(at, period));
};

/** Same as `addPeriod`; named for deadline call sites. */
export const deadline = addPeriod;

/** Compares two instants: negative, zero or positive. */
export const compareInstants = function compareInstants(
	a: Instant,
	b: Instant
): number {
	return compareExact(parseInstant(a), parseInstant(b));
};

/**
 * The earliest of `at + p` over `periods` (maxima: consentMax, retention
 * max); null when `periods` is empty or the earliest is past year 9999.
 */
export const earliestDeadline = function earliestDeadline(
	at: Instant,
	periods: readonly Period[]
): Instant | null {
	const found = pickExact(at, periods, 'earliest');
	return found === null ? null : toInstant(found);
};

/**
 * The latest of `at + p` over `periods` (minima: refusalMin, retention min);
 * null when `periods` is empty or the latest is past year 9999, where a
 * non-empty minimum never elapses.
 */
export const latestDeadline = function latestDeadline(
	at: Instant,
	periods: readonly Period[]
): Instant | null {
	const found = pickExact(at, periods, 'latest');
	return found === null ? null : toInstant(found);
};
