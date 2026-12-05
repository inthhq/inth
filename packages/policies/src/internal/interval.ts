import { compareInstants } from '../period';
import type { Instant, Interval } from '../types';

/** `[from, until)` contains `at`; an absent interval always does. */
export const activeAt = function activeAt(
	interval: Interval | undefined,
	at: Instant
): boolean {
	if (interval === undefined) {
		return true;
	}
	if (compareInstants(interval.from, at) > 0) {
		return false;
	}
	return (
		interval.until === undefined || compareInstants(at, interval.until) < 0
	);
};

const isEmpty = (i: Interval): boolean =>
	i.until !== undefined && compareInstants(i.from, i.until) >= 0;

/** Two half-open intervals share an instant; an empty one shares none. */
export const intervalsOverlap = function intervalsOverlap(
	a: Interval,
	b: Interval
): boolean {
	if (isEmpty(a) || isEmpty(b)) {
		return false;
	}
	const aEndsAfterB =
		b.until === undefined || compareInstants(a.from, b.until) < 0;
	const bEndsAfterA =
		a.until === undefined || compareInstants(b.from, a.until) < 0;
	return aEndsAfterB && bEndsAfterA;
};
