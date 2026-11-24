/**
 * Exact calendar arithmetic behind `./period`, computed without `Date` so
 * every runtime gives the same answer (spec D7).
 *
 * - Period components and day counts are exact integers (`bigint`), so any
 *   schema-valid period, however long, is added and compared exactly.
 * - A deadline is an `ExactInstant`, which may lie past year 9999. It is
 *   compared exactly and never printed as an `Instant` (RFC 3339 has
 *   four-digit years): `toInstant` gives null for one past
 *   9999-12-31T23:59:59.999999999Z.
 */

export type Instant = string;
export type Period = string;

export interface ParsedPeriod {
	readonly years: bigint;
	readonly months: bigint;
	readonly weeks: bigint;
	readonly days: bigint;
	readonly hours: bigint;
	readonly minutes: bigint;
	readonly seconds: bigint;
}

/** An instant or deadline, exact and unbounded in years. */
export interface ExactInstant {
	/** Days since 1970-01-01. */
	readonly day: bigint;
	/** Nanoseconds into the day (below 8.64e13, so exact in a double). */
	readonly ns: number;
}

const PERIOD_PATTERN =
	/^P(?!$)(?:(?<years>\d+)Y)?(?:(?<months>\d+)M)?(?:(?<weeks>\d+)W)?(?:(?<days>\d+)D)?(?:T(?=\d)(?:(?<hours>\d+)H)?(?:(?<minutes>\d+)M)?(?:(?<seconds>\d+)S)?)?$/u;
const INSTANT_PATTERN =
	/^(?<y>\d{4})-(?<mo>\d{2})-(?<d>\d{2})T(?<h>\d{2}):(?<mi>\d{2}):(?<s>\d{2})(?:\.(?<frac>\d{1,9}))?Z$/u;

const NS_PER_MS = 1_000_000;
const NS_PER_SECOND = 1_000_000_000;
const NS_PER_MINUTE = 60 * NS_PER_SECOND;
const NS_PER_HOUR = 60 * NS_PER_MINUTE;
const NS_PER_DAY = 24 * NS_PER_HOUR;
const SECONDS_PER_DAY = 86_400n;
const FRACTION_DIGITS = 9;
const DAYS_PER_WEEK = 7n;
const MONTHS_PER_YEAR = 12n;
/** Days in one 400-year Gregorian cycle; leap patterns repeat after it. */
const DAYS_PER_CYCLE = 146_097;
const YEARS_PER_CYCLE = 400n;
const MONTHS_PER_CYCLE = 4800n;
const LAST_YEAR = 9999n;

const toInt = (value: string | undefined): number =>
	value === undefined ? 0 : Number.parseInt(value, 10);

const toBig = (value: string | undefined): bigint =>
	value === undefined ? 0n : BigInt(value);

/** `a / b` rounded down, for `b > 0`. */
const floorDiv = function floorDiv(a: bigint, b: bigint): bigint {
	const q = a / b;
	return a % b < 0n ? q - 1n : q;
};

export const parsePeriod = function parsePeriod(period: Period): ParsedPeriod {
	const groups = PERIOD_PATTERN.exec(period)?.groups;
	if (!groups) {
		throw new RangeError(`Not an ISO 8601 period: ${period}`);
	}
	return {
		days: toBig(groups.days),
		hours: toBig(groups.hours),
		minutes: toBig(groups.minutes),
		months: toBig(groups.months),
		seconds: toBig(groups.seconds),
		weeks: toBig(groups.weeks),
		years: toBig(groups.years),
	};
};

export const isPeriod = function isPeriod(value: string): boolean {
	return PERIOD_PATTERN.test(value);
};

// Howard Hinnant's civil-date algorithms (public domain), on the years of
// one 400-year cycle; whole cycles are added exactly around them.
const cycleDaysFromCivil = function cycleDaysFromCivil(
	year: number,
	month: number,
	day: number
): number {
	const y = month <= 2 ? year - 1 : year;
	const era = Math.floor(y / 400);
	const yoe = y - era * 400;
	const mp = (month + 9) % 12;
	const doy = Math.floor((153 * mp + 2) / 5) + day - 1;
	const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
	return era * DAYS_PER_CYCLE + doe - 719_468;
};

const cycleCivilFromDays = function cycleCivilFromDays(days: number): {
	year: number;
	month: number;
	day: number;
} {
	const z = days + 719_468;
	const era = Math.floor(z / DAYS_PER_CYCLE);
	const doe = z - era * DAYS_PER_CYCLE;
	const yoe = Math.floor(
		(doe -
			Math.floor(doe / 1460) +
			Math.floor(doe / 36_524) -
			Math.floor(doe / 146_096)) /
			365
	);
	const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
	const mp = Math.floor((5 * doy + 2) / 153);
	const day = doy - Math.floor((153 * mp + 2) / 5) + 1;
	const month = mp < 10 ? mp + 3 : mp - 9;
	const year = yoe + era * 400 + (month <= 2 ? 1 : 0);
	return { day, month, year };
};

const daysFromCivil = function daysFromCivil(
	year: bigint,
	month: number,
	day: number
): bigint {
	const cycles = floorDiv(year, YEARS_PER_CYCLE);
	const local = Number(year - cycles * YEARS_PER_CYCLE);
	return (
		cycles * BigInt(DAYS_PER_CYCLE) +
		BigInt(cycleDaysFromCivil(local, month, day))
	);
};

const civilFromDays = function civilFromDays(days: bigint): {
	year: bigint;
	month: number;
	day: number;
} {
	const cycles = floorDiv(days, BigInt(DAYS_PER_CYCLE));
	const local = cycleCivilFromDays(
		Number(days - cycles * BigInt(DAYS_PER_CYCLE))
	);
	return { ...local, year: BigInt(local.year) + cycles * YEARS_PER_CYCLE };
};

const isLeapYear = (year: number): boolean =>
	(year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;

const monthLength = function monthLength(leap: boolean, month: number): number {
	if (month === 2) {
		return leap ? 29 : 28;
	}
	return month === 4 || month === 6 || month === 9 || month === 11 ? 30 : 31;
};

/** Days in the month; leap years repeat every 400 years. */
const daysInMonth = (year: bigint, month: number): number =>
	monthLength(
		isLeapYear(
			Number(year - floorDiv(year, YEARS_PER_CYCLE) * YEARS_PER_CYCLE)
		),
		month
	);

/** The last day an `Instant` can name: 9999-12-31. */
const LAST_DAY = daysFromCivil(LAST_YEAR, 12, 31);

export const parseInstant = function parseInstant(
	instant: Instant
): ExactInstant {
	const groups = INSTANT_PATTERN.exec(instant)?.groups;
	if (!groups) {
		throw new RangeError(`Not an RFC 3339 UTC instant: ${instant}`);
	}
	const { y, mo, d, h, mi, s, frac } = groups;
	const year = toBig(y);
	const month = toInt(mo);
	const day = toInt(d);
	if (month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) {
		throw new RangeError(`Not a calendar date: ${instant}`);
	}
	const hours = toInt(h);
	const minutes = toInt(mi);
	const seconds = toInt(s);
	if (hours > 23 || minutes > 59 || seconds > 59) {
		throw new RangeError(`Not a clock time: ${instant}`);
	}
	// Every accepted fractional digit counts (D7): up to nanoseconds.
	const fraction =
		frac === undefined ? 0 : toInt(frac.padEnd(FRACTION_DIGITS, '0'));
	return {
		day: daysFromCivil(year, month, day),
		ns:
			hours * NS_PER_HOUR +
			minutes * NS_PER_MINUTE +
			seconds * NS_PER_SECOND +
			fraction,
	};
};

const pad = (value: number, width: number): string =>
	String(value).padStart(width, '0');

/** The fraction with 3, 6 or 9 digits, the fewest that keep it exact. */
const formatFraction = function formatFraction(fraction: number): string {
	if (fraction === 0) {
		return '';
	}
	if (fraction % NS_PER_MS === 0) {
		return `.${pad(fraction / NS_PER_MS, 3)}`;
	}
	if (fraction % 1000 === 0) {
		return `.${pad(fraction / 1000, 6)}`;
	}
	return `.${pad(fraction, FRACTION_DIGITS)}`;
};

/** The instant as RFC 3339, or null past 9999-12-31T23:59:59.999999999Z. */
export const toInstant = function toInstant({
	day,
	ns,
}: ExactInstant): Instant | null {
	if (day > LAST_DAY) {
		return null;
	}
	const { year, month, day: dom } = civilFromDays(day);
	const hours = Math.floor(ns / NS_PER_HOUR);
	const minutes = Math.floor((ns % NS_PER_HOUR) / NS_PER_MINUTE);
	const seconds = Math.floor((ns % NS_PER_MINUTE) / NS_PER_SECOND);
	const base = `${pad(Number(year), 4)}-${pad(month, 2)}-${pad(dom, 2)}T${pad(hours, 2)}:${pad(minutes, 2)}:${pad(seconds, 2)}`;
	return `${base}${formatFraction(ns % NS_PER_SECOND)}Z`;
};

/** `toInstant`, throwing `RangeError` past year 9999. */
export const wireInstant = function wireInstant(at: ExactInstant): Instant {
	const instant = toInstant(at);
	if (instant === null) {
		throw new RangeError('Instant past year 9999');
	}
	return instant;
};

const addMonthsToDay = function addMonthsToDay(
	day: bigint,
	months: bigint
): bigint {
	if (months === 0n) {
		return day;
	}
	const { year, month, day: dom } = civilFromDays(day);
	const index = year * MONTHS_PER_YEAR + BigInt(month - 1) + months;
	const nextYear = floorDiv(index, MONTHS_PER_YEAR);
	const nextMonth = Number(index - nextYear * MONTHS_PER_YEAR) + 1;
	return daysFromCivil(
		nextYear,
		nextMonth,
		Math.min(dom, daysInMonth(nextYear, nextMonth))
	);
};

const addParsed = function addParsed(
	at: ExactInstant,
	p: ParsedPeriod
): ExactInstant {
	const day =
		addMonthsToDay(at.day, p.years * MONTHS_PER_YEAR + p.months) +
		p.weeks * DAYS_PER_WEEK +
		p.days;
	// Whole days come out of the time component first, so the nanosecond
	// sum stays below 2^53 and exact (D7).
	const seconds = p.hours * 3600n + p.minutes * 60n + p.seconds;
	const ns = at.ns + Number(seconds % SECONDS_PER_DAY) * NS_PER_SECOND;
	return {
		day: day + seconds / SECONDS_PER_DAY + BigInt(Math.floor(ns / NS_PER_DAY)),
		ns: ns % NS_PER_DAY,
	};
};

/** `at + period`, with month-end clamping. */
export const addExact = function addExact(
	at: Instant,
	period: Period
): ExactInstant {
	return addParsed(parseInstant(at), parsePeriod(period));
};

export const compareExact = function compareExact(
	left: ExactInstant,
	right: ExactInstant
): number {
	if (left.day !== right.day) {
		return left.day < right.day ? -1 : 1;
	}
	return Math.sign(left.ns - right.ns);
};

/** Compares an instant with an exact deadline: negative, zero or positive. */
export const compareToExact = (at: Instant, deadline: ExactInstant): number =>
	compareExact(parseInstant(at), deadline);

/**
 * The earliest (maxima: consentMax, retention max, noticeRepeat) or latest
 * (minima: refusalMin, retention min) of `at + p` over `periods`.
 */
export const pickExact = function pickExact(
	at: Instant,
	periods: readonly Period[],
	pick: 'earliest' | 'latest'
): ExactInstant | null {
	const start = parseInstant(at);
	let best: ExactInstant | null = null;
	for (const period of periods) {
		const candidate = addParsed(start, parsePeriod(period));
		const order = best === null ? 0 : compareExact(candidate, best);
		if (best === null || (pick === 'earliest' ? order < 0 : order > 0)) {
			best = candidate;
		}
	}
	return best;
};

interface Span {
	/** Months within one 400-year cycle, where clamping happens. */
	readonly months: number;
	readonly days: bigint;
	/** Seconds below one day. */
	readonly seconds: number;
}

/**
 * A period as months within one 400-year cycle (where month-end clamping
 * happens), whole days (every whole cycle of months is exactly
 * `DAYS_PER_CYCLE` days on every date, plus weeks, days and the whole days
 * of the time part) and the seconds left over.
 */
const spanOf = function spanOf(p: ParsedPeriod): Span {
	const months = p.years * MONTHS_PER_YEAR + p.months;
	const seconds = p.hours * 3600n + p.minutes * 60n + p.seconds;
	return {
		days:
			(months / MONTHS_PER_CYCLE) * BigInt(DAYS_PER_CYCLE) +
			p.weeks * DAYS_PER_WEEK +
			p.days +
			seconds / SECONDS_PER_DAY,
		months: Number(months % MONTHS_PER_CYCLE),
		seconds: Number(seconds % SECONDS_PER_DAY),
	};
};

/** Days from `day` to `day` plus `months` (below one cycle), clamped. */
const cycleMonthDays = function cycleMonthDays(
	day: number,
	months: number
): number {
	if (months === 0) {
		return 0;
	}
	const { year, month, day: dom } = cycleCivilFromDays(day);
	const index = year * 12 + (month - 1) + months;
	const nextYear = Math.floor(index / 12);
	const nextMonth = (index % 12) + 1;
	const last = monthLength(isLeapYear(nextYear), nextMonth);
	return cycleDaysFromCivil(nextYear, nextMonth, Math.min(dom, last)) - day;
};

/** Larger than any difference of two clamped month offsets below one cycle. */
const MONTH_DAYS_BOUND = 2n ** 20n;

let cycleDates: number[] | null = null;

/**
 * The dates of one 400-year cycle from 2000-01-01 that month addition can
 * tell apart, in order: days 1 to 28 of a month clamp alike, so each
 * month's first day and its days past the 28th.
 */
const datesToCheck = function datesToCheck(): readonly number[] {
	if (cycleDates === null) {
		cycleDates = [];
		for (let m = 0; m < Number(MONTHS_PER_CYCLE); m += 1) {
			const year = 2000 + Math.floor(m / 12);
			const month = (m % 12) + 1;
			const first = cycleDaysFromCivil(year, month, 1);
			const length = monthLength(isLeapYear(year), month);
			for (const dom of [1, 29, 30, 31].filter((d) => d <= length)) {
				cycleDates.push(first + dom - 1);
			}
		}
	}
	return cycleDates;
};

const violationCache = new Map<string, Instant | null>();

/**
 * The first calendar date `t` (midnight UTC, in one 400-year cycle from
 * 2000-01-01) where `t + fact > t + bound`, else null (spec D7). Month-end
 * clamping depends only on the date and leap years repeat every 400 years,
 * so checking each day of one cycle decides it for every `t`. Both sides
 * split into clamped months below one cycle plus whole days and seconds,
 * so only the difference of their whole days is a large integer.
 */
export const atMostViolation = function atMostViolation(
	fact: Period,
	bound: Period
): Instant | null {
	const key = `${fact}\u0000${bound}`;
	const cached = violationCache.get(key);
	if (cached !== undefined) {
		return cached;
	}
	const f = spanOf(parsePeriod(fact));
	const b = spanOf(parsePeriod(bound));
	const start = cycleDaysFromCivil(2000, 1, 1);
	// t + fact > t + bound iff the month offsets differ by more than `slack`
	// days, or by exactly `slack` with more seconds left over in the fact.
	const slack = b.days - f.days;
	const tie = f.seconds > b.seconds;
	let found: Instant | null = null;
	if (f.months === b.months || slack < -MONTH_DAYS_BOUND) {
		// Equal month offsets differ by nothing on any date, and past
		// `MONTH_DAYS_BOUND` the whole days decide alone.
		const always = slack < 0n || (slack === 0n && tie);
		found = always ? wireInstant({ day: BigInt(start), ns: 0 }) : null;
	} else if (slack <= MONTH_DAYS_BOUND) {
		const limit = Number(slack);
		const day = datesToCheck().find((d) => {
			const gap = cycleMonthDays(d, f.months) - cycleMonthDays(d, b.months);
			return gap > limit || (gap === limit && tie);
		});
		found = day === undefined ? null : wireInstant({ day: BigInt(day), ns: 0 });
	}
	violationCache.set(key, found);
	return found;
};

/** `t + fact <= t + bound` for every calendar date `t` (spec D7). */
export const atMostHolds = function atMostHolds(
	fact: Period,
	bound: Period
): boolean {
	return atMostViolation(fact, bound) === null;
};

/** `t + span - t` on cycle date `d`, as whole days and seconds below a day. */
const offsetOn = (
	span: Span,
	d: number
): { days: bigint; seconds: number } => ({
	days: span.days + BigInt(cycleMonthDays(d, span.months)),
	seconds: span.seconds,
});

const compareOffsets = function compareOffsets(
	a: { days: bigint; seconds: number },
	b: { days: bigint; seconds: number }
): number {
	if (a.days !== b.days) {
		return a.days < b.days ? -1 : 1;
	}
	return Math.sign(a.seconds - b.seconds);
};

const listCache = new Map<string, { earlier: boolean; later: boolean }>();

/**
 * Whether the earliest (or latest) deadline of `after` comes before, and
 * whether after, that of `before` on some calendar date (D7). As for
 * `atMostViolation`, the dates of one 400-year cycle that month addition
 * tells apart decide it for every date and time of day. Both lists are
 * non-empty.
 */
export const compareDeadlineLists = function compareDeadlineLists(
	before: readonly Period[],
	after: readonly Period[],
	pick: 'earliest' | 'latest'
): { earlier: boolean; later: boolean } {
	const key = JSON.stringify([before, after, pick]);
	const cached = listCache.get(key);
	if (cached !== undefined) {
		return cached;
	}
	const spans = (periods: readonly Period[]) =>
		periods.map((p) => spanOf(parsePeriod(p)));
	const a = spans(before);
	const b = spans(after);
	const sign = pick === 'earliest' ? 1 : -1;
	const best = (list: readonly Span[], d: number) =>
		list
			.map((s) => offsetOn(s, d))
			.reduce((x, y) => (sign * compareOffsets(y, x) < 0 ? y : x));
	const out = { earlier: false, later: false };
	for (const d of datesToCheck()) {
		const order = compareOffsets(best(b, d), best(a, d));
		out.earlier ||= order < 0;
		out.later ||= order > 0;
		if (out.earlier && out.later) {
			break;
		}
	}
	listCache.set(key, out);
	return out;
};
