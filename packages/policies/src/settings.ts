/**
 * Duty merge (spec §4). Every rule is monotone towards the stricter value,
 * so a project tighten merged with the same rules can never loosen. Period
 * settings keep every contributing period; deadlines are computed later (D7).
 */

import { compareStrings, uniqueSorted } from './internal/order';
import { compareInstants } from './period';
import type {
	Activity,
	Bcp47,
	DeadlineSetting,
	PolicySettings,
	Id,
	Period,
	Purpose,
	ResolvedSettings,
	Territory,
} from './types';

export interface SettingContribution {
	/** Qualified duty row id, or `project:tighten/<n>` for a tighten entry. */
	row: Id;
	value: PolicySettings;
	/**
	 * The contributing authority's territories that contain the place (its
	 * most specific ones). Only `languageDefault` reads them; absent for
	 * tighten entries, which never set it.
	 */
	territories?: readonly Territory[];
}

export interface MergeOptions {
	/** Territory containment: `inner` lies within `outer`. Defaults to equality. */
	contains?: (inner: Territory, outer: Territory) => boolean;
}

/**
 * Candidates for a most-specific duty (D15): those no other candidate is
 * strictly more specific than, by territory containment. A candidate is
 * strictly more specific when one of its territories lies strictly inside
 * every territory of the other. Distinct values among them conflict.
 */
export const mostSpecificCandidates = function mostSpecificCandidates<
	T extends { territories: readonly Territory[] },
>(
	candidates: readonly T[],
	contains: (inner: Territory, outer: Territory) => boolean
): T[] {
	const strictlyInside = (a: T, b: T): boolean =>
		a.territories.some((x) =>
			b.territories.every((y) => x !== y && contains(x, y))
		);
	return candidates.filter(
		(c) => !candidates.some((other) => strictlyInside(other, c))
	);
};

export interface SettingTrace {
	setting: string;
	rows: readonly Id[];
	rule: string;
}

export interface MergedSettings {
	settings: ResolvedSettings;
	trace: readonly SettingTrace[];
	/** Equally specific or incomparable, different `languageDefault` values (a build error). */
	conflicts: readonly { setting: string; rows: readonly Id[] }[];
}

const DEADLINE_SETTINGS: readonly DeadlineSetting[] = [
	'consentMax',
	'refusalMin',
	'noticeRepeat',
	'recordRetentionMin',
	'recordRetentionMax',
];

const RULES: Readonly<Record<keyof PolicySettings, string>> = {
	agentsGrant: 'needs-person wins',
	consentMax: 'keep all; earliest deadline',
	equalProminence: 'true wins',
	firstLayerFloor: 'highest',
	gpc: 'highest per activity',
	invalidateGrantsBefore: 'latest per purpose',
	languageDefault: 'most specific authority',
	languagesOffer: 'union',
	noticeAtCollection: 'true wins',
	noticeRepeat: 'keep all; earliest deadline',
	objectionPlacement: 'first-layer wins',
	onClose: 'refuse wins',
	onContinue: 'refuse wins',
	pageBlocking: 'forbidden wins',
	preselected: 'forbidden wins',
	recordFieldsForbidden: 'union',
	recordLanguage: 'required wins',
	recordRetentionMax: 'keep all; earliest deadline',
	recordRetentionMin: 'keep all; latest deadline',
	refusalMin: 'keep all; latest deadline',
	rejectOnFirstLayer: 'true wins',
	signalStatus: 'true wins',
	unknownAgeAs: 'smallest',
	vendors: 'highest',
};

const higher = function higher<T extends string>(
	order: readonly T[],
	a: T | undefined,
	b: T
): T {
	if (a === undefined) {
		return b;
	}
	return order.indexOf(b) > order.indexOf(a) ? b : a;
};

const GPC_ORDER = ['ignored', 'honored', 'required'] as const;
type GpcHandling = (typeof GPC_ORDER)[number];

interface Accumulator {
	out: Record<string, unknown>;
	periods: Record<DeadlineSetting, Period[]>;
	gpc: Map<Activity, GpcHandling>;
	languages: Set<Bcp47>;
	fields: Set<'ipAddress' | 'userAgent'>;
	invalidate: Map<Purpose, string>;
	language: { value: Bcp47; territories: readonly Territory[]; row: Id }[];
	conflicts: { setting: string; rows: Id[] }[];
}

const mergeScalars = function mergeScalars(
	acc: Accumulator,
	v: PolicySettings
): void {
	const { out } = acc;
	if (v.firstLayerFloor !== undefined) {
		out.firstLayerFloor = higher(
			['none', 'notice', 'choice'],
			out.firstLayerFloor as PolicySettings['firstLayerFloor'],
			v.firstLayerFloor
		);
	}
	for (const key of [
		'rejectOnFirstLayer',
		'equalProminence',
		'noticeAtCollection',
		'signalStatus',
	] as const) {
		if (v[key] !== undefined) {
			out[key] = out[key] === true || v[key];
		}
	}
	for (const key of ['preselected', 'pageBlocking'] as const) {
		if (v[key] !== undefined) {
			out[key] = higher(
				['allowed', 'forbidden'],
				out[key] as 'allowed' | undefined,
				v[key]
			);
		}
	}
	for (const key of ['onClose', 'onContinue'] as const) {
		if (v[key] !== undefined) {
			out[key] = higher(
				['nothing', 'refuse'],
				out[key] as 'nothing' | undefined,
				v[key]
			);
		}
	}
	if (v.objectionPlacement !== undefined) {
		out.objectionPlacement = higher(
			['settings', 'first-layer'],
			out.objectionPlacement as 'settings' | undefined,
			v.objectionPlacement
		);
	}
	if (v.vendors !== undefined) {
		out.vendors = higher(
			['none', 'named', 'choice'],
			out.vendors as 'none' | undefined,
			v.vendors
		);
	}
	if (v.agentsGrant !== undefined) {
		out.agentsGrant = higher(
			['allowed', 'needs-person'],
			out.agentsGrant as 'allowed' | undefined,
			v.agentsGrant
		);
	}
	if (v.recordLanguage !== undefined) {
		out.recordLanguage = higher(
			['optional', 'required'],
			out.recordLanguage as 'optional' | undefined,
			v.recordLanguage
		);
	}
	if (v.unknownAgeAs !== undefined) {
		const current = out.unknownAgeAs as number | undefined;
		out.unknownAgeAs =
			current === undefined
				? v.unknownAgeAs
				: Math.min(current, v.unknownAgeAs);
	}
};

const mergeCollections = function mergeCollections(
	acc: Accumulator,
	v: PolicySettings
): void {
	for (const setting of DEADLINE_SETTINGS) {
		const period = v[setting];
		if (period !== undefined) {
			acc.periods[setting].push(period);
		}
	}
	for (const lang of v.languagesOffer ?? []) {
		acc.languages.add(lang);
	}
	for (const field of v.recordFieldsForbidden ?? []) {
		acc.fields.add(field);
	}
	for (const entry of v.gpc ?? []) {
		acc.gpc.set(
			entry.activity,
			higher(GPC_ORDER, acc.gpc.get(entry.activity), entry.handling)
		);
	}
	for (const [purpose, instant] of Object.entries(
		v.invalidateGrantsBefore ?? {}
	) as [Purpose, string][]) {
		const current = acc.invalidate.get(purpose);
		if (current === undefined || compareInstants(instant, current) > 0) {
			acc.invalidate.set(purpose, instant);
		}
	}
};

const mergeLanguageDefault = function mergeLanguageDefault(
	acc: Accumulator,
	contribution: SettingContribution
): void {
	const value = contribution.value.languageDefault;
	if (value === undefined || contribution.territories === undefined) {
		// Tighten has no say over languageDefault (§4).
		return;
	}
	acc.language.push({
		row: contribution.row,
		territories: contribution.territories,
		value,
	});
};

const finish = function finish(acc: Accumulator): ResolvedSettings {
	const out: Record<string, unknown> = { ...acc.out };
	for (const setting of DEADLINE_SETTINGS) {
		if (acc.periods[setting].length > 0) {
			out[setting] = acc.periods[setting];
		}
	}
	if (acc.languages.size > 0) {
		out.languagesOffer = uniqueSorted(acc.languages);
	}
	const [language] = acc.language;
	if (language !== undefined) {
		out.languageDefault = language.value;
	}
	if (acc.fields.size > 0) {
		out.recordFieldsForbidden = uniqueSorted(acc.fields);
	}
	if (acc.gpc.size > 0) {
		out.gpc = [...acc.gpc.entries()]
			.sort(([a], [b]) => compareStrings(a, b))
			.map(([activity, handling]) => ({ activity, handling }));
	}
	if (acc.invalidate.size > 0) {
		out.invalidateGrantsBefore = Object.fromEntries(
			[...acc.invalidate.entries()].sort(([a], [b]) => compareStrings(a, b))
		);
	}
	return out as ResolvedSettings;
};

const byRow = (a: SettingContribution, b: SettingContribution): number =>
	compareStrings(a.row, b.row);

/**
 * Merges duty rows (and tighten entries) per §4. Contributions are taken
 * in canonical row order so period lists are stable.
 */
export const mergeSettings = function mergeSettings(
	contributions: readonly SettingContribution[],
	options: MergeOptions = {}
): MergedSettings {
	const contains =
		options.contains ?? ((a: Territory, b: Territory) => a === b);
	const acc: Accumulator = {
		conflicts: [],
		fields: new Set(),
		gpc: new Map(),
		invalidate: new Map(),
		language: [],
		languages: new Set(),
		out: {},
		periods: {
			consentMax: [],
			noticeRepeat: [],
			recordRetentionMax: [],
			recordRetentionMin: [],
			refusalMin: [],
		},
	};
	const sorted = [...contributions].sort(byRow);
	const traceRows = new Map<string, Id[]>();
	for (const contribution of sorted) {
		mergeScalars(acc, contribution.value);
		mergeCollections(acc, contribution.value);
		mergeLanguageDefault(acc, contribution);
		for (const [key, value] of Object.entries(contribution.value)) {
			if (value !== undefined) {
				const rows = traceRows.get(key) ?? [];
				rows.push(contribution.row);
				traceRows.set(key, rows);
			}
		}
	}
	// languageDefault: the most specific authorities by containment; distinct
	// values among equally specific or incomparable ones conflict (D15).
	acc.language = mostSpecificCandidates(acc.language, contains);
	if (new Set(acc.language.map((c) => c.value)).size > 1) {
		acc.conflicts.push({
			rows: acc.language.map((c) => c.row),
			setting: 'languageDefault',
		});
	}
	const trace = [...traceRows.entries()]
		.sort(([a], [b]) => compareStrings(a, b))
		.map(([setting, rows]) => ({
			rows,
			rule: RULES[setting as keyof PolicySettings] ?? 'unknown',
			setting,
		}));
	return { conflicts: acc.conflicts, settings: finish(acc), trace };
};

/** Lists keys a duty value sets to an explicit null (a build error). */
export const nullSettings = function nullSettings(
	value: PolicySettings
): string[] {
	return Object.entries(value)
		.filter(([, entry]) => entry === null)
		.map(([key]) => key);
};
