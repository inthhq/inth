/**
 * Witness operations for release classification (D11). For one activity,
 * every reachable combination of the purpose and the truth of every row
 * about it in either artifact gets one fact assignment, over every layer
 * resolve reads: trusted values, each of the operation's declared layers
 * (`DECLARED_LAYERS`) and, beneath them, either artifact's purpose
 * defaults. Every completeness obligation the rows impose (an axis they
 * read) that is not enumerated, or whose values cannot be shown to reach
 * every truth of its clauses, is reported; the caller holds the activity
 * as unproven.
 */

import type { PurposeDefaults } from '../artifact';
import { canonicalize } from '../digest';
import {
	allOf,
	DECLARED_LAYERS,
	evalClause,
	evalInterpretationClause,
	raiseSelects,
} from '../facts';
import type { Truth } from '../facts';
import { atMostHolds, isPeriod, parsePeriod } from '../period';
import type { ParsedPeriod } from '../period';
import type { Clause, DataCategory, Facts, Period, Purpose } from '../types';
import { DATA_CATEGORIES, PURPOSES } from '../vocabulary';
import { ENUM_FACTS } from './domains';
import { uniqueSorted } from './order';

/** What a row's truth can depend on; each must be enumerated completely. */
export const AXES = [
	'purpose',
	'trusted',
	'declared',
	'defaults',
	'interpretation',
	'exception',
	'raise',
] as const;
export type Axis = (typeof AXES)[number];

export type Side = 'previous' | 'next';

export interface WitnessRow {
	kind: 'interpretation' | 'exception' | 'raise';
	id: string;
	side: Side;
	/** A raise's selector is its `dataCategories` clause. */
	when: readonly Clause[];
}

export interface Witness {
	purpose: Purpose;
	trusted: Facts;
	/** One fact set per `DECLARED_LAYERS` entry, in that order. */
	declared: readonly Facts[];
}

export interface WitnessSet {
	/** Null when the work budget ran out. */
	witnesses: Witness[] | null;
	/** `<axis>[:<detail>]` per obligation not discharged, sorted. */
	incomplete: string[];
}

// ---------------------------------------------------------------------------
// Periods (D7), in exact integer arithmetic

/** A value `atMost` can order: a period. */
export const isPeriodValue = (value: unknown): value is Period =>
	typeof value === 'string' && isPeriod(value);

const formatPeriod = function formatPeriod(p: ParsedPeriod): Period {
	const part = (n: bigint, unit: string) => (n > 0n ? `${n}${unit}` : '');
	const date = `${part(p.years, 'Y')}${part(p.months, 'M')}${part(p.weeks, 'W')}${part(p.days, 'D')}`;
	const time = `${part(p.hours, 'H')}${part(p.minutes, 'M')}${part(p.seconds, 'S')}`;
	const out = time === '' ? `P${date}` : `P${date}T${time}`;
	return out === 'P' ? 'P0D' : out;
};

/** The component-wise sum of `periods` plus `days` days. */
const sumPeriods = function sumPeriods(
	periods: readonly ParsedPeriod[],
	days: bigint
): ParsedPeriod {
	const sum = (unit: keyof ParsedPeriod) =>
		periods.reduce((total, p) => total + p[unit], 0n);
	return {
		days: sum('days') + days,
		hours: sum('hours'),
		minutes: sum('minutes'),
		months: sum('months'),
		seconds: sum('seconds'),
		weeks: sum('weeks'),
		years: sum('years'),
	};
};

// ---------------------------------------------------------------------------
// Legal values per fact (§2 `Facts`)

interface Candidates {
	/** At most linear in the clauses, or bounded by the vocabulary. */
	values: readonly unknown[];
	/**
	 * Every reachable truth vector of the fact's clauses has a value. It
	 * evaluates the clauses on the values, so it is paid for first.
	 */
	complete: () => boolean;
}

/** Bounds on one period fact whose sides are checked for completeness. */
const MAX_PERIOD_BOUNDS = 12;

/**
 * Period values for the `atMost` bounds on one fact (D7): the zero period
 * (within every bound), each bound, each bound plus a day (past it on
 * every date) and the sum of all plus a day (past all). The set of bounds
 * a value is within is up-closed under the calendar order, since a value
 * within one bound is within every bound at least as long; the values are
 * complete when each up-closed set is some value's. A bound that is not a
 * period has no calendar order, and the values are then incomplete.
 */
const periodWitnesses = function periodWitnesses(
	on: readonly Clause[]
): Candidates {
	const bounds = uniqueSorted(
		on.flatMap((c) => ('atMost' in c ? [c.atMost] : []))
	);
	const ordered = bounds.filter(isPeriodValue);
	const parsed = ordered.map(parsePeriod);
	const values = [
		...new Set([
			'P0D',
			...ordered,
			...[
				...parsed.map((p) => sumPeriods([p], 1n)),
				sumPeriods(parsed, 1n),
			].map(formatPeriod),
		]),
	];
	const complete = () => {
		if (ordered.length !== bounds.length || bounds.length > MAX_PERIOD_BOUNDS) {
			return false;
		}
		const within = (value: Period) =>
			bounds.map((bound) => (atMostHolds(value, bound) ? '1' : '0')).join('');
		const reached = new Set(values.map(within));
		const longer = bounds.map(within);
		for (let n = 0; n < 2 ** bounds.length; n += 1) {
			const set = n.toString(2).padStart(bounds.length, '0');
			const upClosed = longer.every(
				(up, i) =>
					set[i] === '0' || [...up].every((x, j) => x === '0' || set[j] === '1')
			);
			if (upClosed && !reached.has(set)) {
				return false;
			}
		}
		return true;
	};
	return { complete, values };
};

/** Legal mask lengths (§2: whole and non-negative): zero and each threshold rounded up. */
const maskWitnesses = (on: readonly Clause[]): number[] =>
	[
		...new Set([
			0,
			...on
				.flatMap((c) => ('gte' in c ? [Math.max(0, Math.ceil(c.gte))] : []))
				.filter(Number.isFinite),
		]),
	].sort((x, y) => x - y);

/** One category per distinct set of clauses naming it, in every combination. */
const categoryWitnesses = function categoryWitnesses(
	on: readonly Clause[]
): DataCategory[][] {
	const representatives = new Map<string, DataCategory>();
	for (const category of DATA_CATEGORIES) {
		const signature = on
			.map((c) =>
				'intersects' in c && c.intersects.includes(category) ? '1' : '0'
			)
			.join('');
		if (signature.includes('1') && !representatives.has(signature)) {
			representatives.set(signature, category);
		}
	}
	const sets: DataCategory[][] = [[]];
	for (const category of representatives.values()) {
		sets.push(...sets.map((s) => [...s, category]));
	}
	return sets;
};

const formOf = (c: Clause): string =>
	['is', 'intersects', 'gte', 'atMost'].find((form) => form in c) ?? 'in';

/**
 * A fact's legal values (§2), one clause form at a time: both booleans,
 * every combination of the categories the clauses tell apart, legal mask
 * lengths, period witnesses, every member of an enumerated fact. Clauses
 * of more than one form on one fact, or a membership fact with no listed
 * domain, cannot be shown complete.
 */
const legalValues = function legalValues(
	fact: string,
	on: readonly Clause[]
): Candidates {
	const forms = uniqueSorted(on.map(formOf));
	const always = () => true;
	const parts = forms.map((form): Candidates => {
		const clauses = on.filter((c) => formOf(c) === form);
		if (form === 'is') {
			return { complete: always, values: [true, false] };
		}
		if (form === 'intersects') {
			return { complete: always, values: categoryWitnesses(clauses) };
		}
		if (form === 'gte') {
			return { complete: always, values: maskWitnesses(clauses) };
		}
		if (form === 'atMost') {
			return periodWitnesses(clauses);
		}
		const legal = ENUM_FACTS[fact];
		return legal === undefined
			? {
					complete: () => false,
					values: clauses.flatMap((c) => ('in' in c ? [...c.in] : [])),
				}
			: { complete: always, values: legal };
	});
	return {
		complete: () => forms.length === 1 && parts.every((p) => p.complete()),
		values: parts.flatMap((p) => p.values),
	};
};

/** An unknown trusted value or an absent declared one. */
const NONE = Symbol('none');

const layer = (fact: string, value: unknown): Facts =>
	(value === NONE || value === undefined ? {} : { [fact]: value }) as Facts;

/**
 * Absent, then the first present value per distinct three-valued truth
 * vector over `on`. Absence stays its own choice even where a present
 * value makes the same clauses true: a present value overrides the
 * purpose default and earlier layers beneath it (§3), absence does not.
 */
const representatives = function representatives(
	fact: string,
	values: readonly unknown[],
	on: readonly Clause[]
): unknown[] {
	const parts = new Map<string, unknown>();
	for (const value of values) {
		const vector = on
			.map((c) => evalClause(c, layer(fact, value), 'functionality'))
			.join(',');
		if (!parts.has(vector)) {
			parts.set(vector, value);
		}
	}
	return [NONE, ...parts.values()];
};

/** Budget units per clause evaluation; a calendar `atMost` scans a 400-year cycle. */
const evaluationCost = (on: readonly Clause[]): number =>
	on.reduce((total, c) => total + ('atMost' in c ? 16 : 1), 0);

// ---------------------------------------------------------------------------
// Enumeration

const OVERLAYS = 1 + DECLARED_LAYERS.length;

interface Evaluator {
	kind: WitnessRow['kind'];
	when: readonly Clause[];
	/** The side's purpose defaults beneath the declared layers; null for exceptions (trusted only). */
	defaults: PurposeDefaults | null;
}

interface State {
	purpose: Purpose;
	trusted: ReadonlyMap<string, unknown>;
	declared: readonly ReadonlyMap<string, unknown>[];
	/** Per evaluator: one conjunction per overlay for an interpretation, else one. */
	truths: readonly (readonly Truth[])[];
}

/** One trusted value and one value per declared layer for a fact. */
type Assignment = readonly [unknown, ...unknown[]];

/** Each evaluator's truths after the clauses on `fact` at `assignment`. */
const stepTruths = function stepTruths(
	evaluators: readonly Evaluator[],
	state: State,
	fact: string,
	assignment: Assignment
): Truth[][] {
	const [value, ...declared] = assignment;
	const trusted = layer(fact, value);
	const overlaysOf = new Map<PurposeDefaults | null, Facts[]>();
	const overlays = (defaults: PurposeDefaults | null): Facts[] => {
		const cached = overlaysOf.get(defaults);
		if (cached !== undefined) {
			return cached;
		}
		let current: unknown = (
			defaults?.[state.purpose] as Record<string, unknown> | undefined
		)?.[fact];
		const out = [layer(fact, current)];
		for (const v of declared) {
			current = v === NONE ? current : v;
			out.push(layer(fact, current));
		}
		overlaysOf.set(defaults, out);
		return out;
	};
	return evaluators.map((e, i) => {
		const truths = [...(state.truths[i] ?? [])];
		const here = e.when.filter((c) => c.fact === fact);
		if (here.length === 0) {
			return truths;
		}
		const q = state.purpose;
		if (e.kind === 'exception') {
			return [
				allOf([
					truths[0] ?? 'true',
					...here.map((c) => evalClause(c, trusted, q)),
				]),
			];
		}
		const lifted = overlays(e.defaults);
		if (e.kind === 'raise') {
			return [
				allOf([
					truths[0] ?? 'true',
					...here.map((c): Truth =>
						'intersects' in c && raiseSelects(c.intersects, trusted, lifted)
							? 'true'
							: 'false'
					),
				]),
			];
		}
		return lifted.map((u, k) =>
			allOf([
				truths[k] ?? 'true',
				...here.map((c) => evalInterpretationClause(c, trusted, u, q)),
			])
		);
	});
};

const stateKey = (purpose: Purpose, truths: readonly (readonly Truth[])[]) =>
	`${purpose}|${truths.map((t) => t.join('.')).join(',')}`;

/** How many `assignments` yields, computed without building any. */
const assignmentCount = (domain: Domain): number =>
	domain.trusted.length * domain.declared.length ** DECLARED_LAYERS.length;

/**
 * Every combination of one trusted value and one value per declared layer,
 * streamed.
 *
 * @yields {Assignment} Each combination, earlier layers varying slower.
 */
const assignments = function* assignments(
	domain: Domain
): Generator<Assignment> {
	const { declared } = domain;
	const total = declared.length ** DECLARED_LAYERS.length;
	for (const t of domain.trusted) {
		for (let n = 0; n < total; n += 1) {
			const layers = DECLARED_LAYERS.map(
				(_, i) =>
					declared[
						Math.floor(
							n / declared.length ** (DECLARED_LAYERS.length - 1 - i)
						) % declared.length
					]
			);
			yield [t, ...layers];
		}
	}
};

const lifts = (r: { kind: WitnessRow['kind'] }): boolean =>
	r.kind !== 'exception';

const clausesOn = (rows: readonly WitnessRow[], fact: string): Clause[] =>
	rows.flatMap((r) => r.when.filter((c) => c.fact === fact));

/** The rows as evaluators, one per distinct row and defaults it reads. */
const evaluatorsOf = function evaluatorsOf(
	rows: readonly WitnessRow[],
	defaults: Readonly<Record<Side, PurposeDefaults>>,
	axes: ReadonlySet<Axis>
): Evaluator[] {
	const same = canonicalize(defaults.previous) === canonicalize(defaults.next);
	const out = new Map<string, Evaluator>();
	for (const r of rows.filter((row) => axes.has(row.kind))) {
		const side = lifts(r) && !same ? r.side : 'previous';
		out.set(canonicalize({ kind: r.kind, side, when: r.when }), {
			defaults: lifts(r) && axes.has('defaults') ? defaults[side] : null,
			kind: r.kind,
			when: r.when,
		});
	}
	return [...out.values()];
};

interface Domain {
	trusted: readonly unknown[];
	declared: readonly unknown[];
}

/**
 * Each fact's trusted values (one per three-valued truth vector of every
 * clause on it, and unknown) and declared values (absent, and one per
 * three-valued truth vector of the interpretation and raise clauses on
 * it), with the obligations they leave undischarged. Evaluating clauses
 * on a fact's values is paid for first; null when the budget runs out.
 */
const domainsOf = function domainsOf(
	rows: readonly WitnessRow[],
	defaults: Readonly<Record<Side, PurposeDefaults>>,
	axes: ReadonlySet<Axis>,
	gaps: Set<string>,
	take: (units: number) => boolean
): Map<string, Domain> | null {
	const need = (ok: boolean, gap: string) => {
		if (!ok) {
			gaps.add(gap);
		}
	};
	const lifted = rows.filter(lifts);
	const facts = uniqueSorted(
		rows
			.flatMap((r) => r.when.map((c) => c.fact))
			.filter((f) => f !== 'purpose')
	);
	const out = new Map<string, Domain>();
	for (const fact of facts) {
		const on = clausesOn(rows, fact);
		const liftedOn = clausesOn(lifted, fact);
		const periods = on.some((c) => 'atMost' in c);
		for (const side of liftedOn.length > 0
			? (['previous', 'next'] as const)
			: []) {
			for (const q of PURPOSES) {
				const value = (
					defaults[side][q] as Record<string, unknown> | undefined
				)?.[fact];
				need(
					value === undefined ||
						(axes.has('defaults') && (!periods || isPeriodValue(value))),
					`defaults:${q}/${fact}`
				);
			}
		}
		const legal = legalValues(fact, on);
		if (
			!take(
				legal.values.length * (evaluationCost(on) + evaluationCost(liftedOn))
			)
		) {
			return null;
		}
		const complete = legal.complete();
		need(axes.has('trusted') && complete, `trusted:${fact}`);
		if (liftedOn.length > 0) {
			need(axes.has('declared') && complete, `declared:${fact}`);
		}
		const declared =
			axes.has('declared') && liftedOn.length > 0
				? representatives(fact, legal.values, liftedOn)
				: [NONE];
		const trusted = axes.has('trusted')
			? representatives(fact, legal.values, on)
			: [NONE];
		out.set(fact, { declared, trusted });
	}
	return out;
};

/** The states after `fact`, one per purpose and set of conjunctions so far. */
const advance = function advance(
	evaluators: readonly Evaluator[],
	states: readonly State[],
	fact: string,
	domain: Domain
): State[] {
	const set = (from: ReadonlyMap<string, unknown>, v: unknown) => {
		const out = new Map(from);
		if (v !== NONE) {
			out.set(fact, v);
		}
		return out;
	};
	const next = new Map<string, State>();
	for (const state of states) {
		for (const choice of assignments(domain)) {
			const truths = stepTruths(evaluators, state, fact, choice);
			const key = stateKey(state.purpose, truths);
			if (!next.has(key)) {
				const [value, ...declared] = choice;
				next.set(key, {
					declared: state.declared.map((m, i) => set(m, declared[i])),
					purpose: state.purpose,
					trusted: set(state.trusted, value),
					truths,
				});
			}
		}
	}
	return [...next.values()];
};

/**
 * One state per purpose and every row's result: an interpretation is TRUE
 * if some overlay makes it TRUE, else UNKNOWN if some leaves it UNKNOWN
 * (§3), and states that agree on those give the same outcome.
 */
const byResult = function byResult(states: readonly State[]): State[] {
	const out = new Map<string, State>();
	for (const state of states) {
		const key = stateKey(
			state.purpose,
			state.truths.map((t) => {
				if (t.includes('true')) {
					return ['true'];
				}
				return t.includes('unknown') ? ['unknown'] : ['false'];
			})
		);
		if (!out.has(key)) {
			out.set(key, state);
		}
	}
	return [...out.values()];
};

/**
 * One witness per reachable combination of the purpose and every row's
 * result, built fact by fact (D11). States that agree on the purpose and
 * on each row's conjunctions so far are interchangeable, since the
 * remaining facts change both alike, so one is kept. Each step's size is
 * computed and paid for before anything in it is built. `axes` names what
 * is enumerated (all of them in classification); an obligation on an axis
 * left out is reported.
 */
export const activityWitnesses = function activityWitnesses(
	rows: readonly WitnessRow[],
	defaults: Readonly<Record<Side, PurposeDefaults>>,
	take: (units: number) => boolean,
	axes: ReadonlySet<Axis> = new Set(AXES)
): WitnessSet {
	const gaps = new Set<string>();
	if (!axes.has('purpose')) {
		gaps.add('purpose');
	}
	for (const r of rows.filter((row) => !axes.has(row.kind))) {
		gaps.add(`${r.kind}:${r.id}`);
	}
	const evaluators = evaluatorsOf(rows, defaults, axes);
	const domains = domainsOf(rows, defaults, axes, gaps, take);
	const incomplete = uniqueSorted([...gaps]);
	const purposes = axes.has('purpose')
		? PURPOSES
		: (['functionality'] as const);
	if (domains === null || !take(purposes.length)) {
		return { incomplete, witnesses: null };
	}
	const none: Assignment = [NONE, ...DECLARED_LAYERS.map(() => NONE)];
	let states: State[] = purposes.map((purpose) => {
		const start: State = {
			declared: DECLARED_LAYERS.map(() => new Map()),
			purpose,
			trusted: new Map(),
			truths: evaluators.map((e) =>
				Array.from(
					{ length: e.kind === 'interpretation' ? OVERLAYS : 1 },
					(): Truth => 'true'
				)
			),
		};
		return { ...start, truths: stepTruths(evaluators, start, 'purpose', none) };
	});
	for (const [fact, domain] of domains) {
		if (!take(states.length * assignmentCount(domain))) {
			return { incomplete, witnesses: null };
		}
		states = advance(evaluators, states, fact, domain);
	}
	return {
		incomplete,
		witnesses: byResult(states).map((s) => ({
			declared: s.declared.map((m) => Object.fromEntries(m) as Facts),
			purpose: s.purpose,
			trusted: Object.fromEntries(s.trusted) as Facts,
		})),
	};
};
