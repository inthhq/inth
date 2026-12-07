/**
 * compile(release, config) -> artifact (spec §3). Errors and warnings are
 * `{ code, path, cases }` with the stable codes of §10.12.
 */

import { ancestors, contains, territoriesOverlap } from './artifact';
import type {
	Artifact,
	Catalogue,
	CatalogueEntry,
	CompiledOperation,
	CompiledPack,
	CompiledRule,
	PurposeDefaults,
	RegisteredCodeConfig,
	ReleaseBundle,
	TerritoryTable,
} from './artifact';
import { canonicalize, digest } from './digest';
import {
	cumulativeOverlays,
	evalException,
	evalInterpretation,
	layerFacts,
} from './facts';
import { compareExact, pickExact } from './internal/calendar';
import {
	canonicalCatalogue,
	canonicalCodeConfig,
	canonicalConfig,
	canonicalPurposeDefaults,
	canonicalRow,
	canonicalTerritories,
} from './internal/canonical';
import { intervalsOverlap } from './internal/interval';
import { compareStrings, sortBy, uniqueSorted } from './internal/order';
import { validateIabTcfOptions } from './internal/tcf-options';
import { atMostViolation, compareInstants } from './period';
import { attestationBasis, resolveDetailed } from './resolve';
import { nullSettings } from './settings';
import type {
	Activity,
	ActivityRule,
	AdapterConfig,
	AgeInput,
	CompileIssue,
	PolicySettings,
	Exception,
	Facts,
	FactsAttestation,
	Hash,
	Id,
	Instant,
	Pack,
	ProjectConfig,
	Purpose,
	Raise,
	Release,
	Row,
	Service,
	Territory,
	Tighten,
} from './types';
import {
	ADAPTER_KINDS,
	ENGINE_VERSION,
	isLocalId,
	PURPOSES,
	qualify,
	splitQualified,
} from './vocabulary';

export { ageCell } from './vocabulary';

export interface CompileInput {
	release: Release;
	/** Every pack the release names. */
	packs: readonly Pack[];
	territories: TerritoryTable;
	catalogue: Catalogue;
	purposeDefaults: PurposeDefaults;
	config: ProjectConfig;
	codeConfig?: RegisteredCodeConfig;
	/** Releases named by `config.holds`, by release hash. */
	heldReleases?: Readonly<Record<Hash, ReleaseBundle>>;
	/** Defaults to true. */
	preResolve?: boolean;
}

export type CompileResult =
	| { ok: true; artifact: Artifact; warnings: readonly CompileIssue[] }
	| {
			ok: false;
			errors: readonly CompileIssue[];
			warnings: readonly CompileIssue[];
	  };

/** Instants that exercise month ends and 29 February (D7 fixtures). */
export const DEADLINE_FIXTURES: readonly Instant[] = [
	'2026-01-31T00:00:00Z',
	'2026-02-28T00:00:00Z',
	'2026-03-31T00:00:00Z',
	'2026-06-30T00:00:00Z',
	'2027-12-31T00:00:00Z',
	'2028-01-31T00:00:00Z',
	'2028-02-29T00:00:00Z',
];

/**
 * The compile error codes of spec §10.12, verbatim and in its order. This
 * is their only declaration.
 */
export const COMPILE_ERROR_CODES = [
	'cycle',
	'duplicate-row',
	'replace-not-delegated',
	'replace-overlap',
	'empty-sources',
	'authority-overlap',
	'coverage-overlap',
	'term-conflict',
	'null-setting',
	'coverage-world',
	'coverage-pack-kind',
	'coverage-territory',
	'coverage-omits-authority',
	'unknown-ignore-without-counsel',
	'invalid-age',
	'site-attestation-facts',
	'attestation-conflict',
	'presentation-conflict',
	'wording-conflict',
	'not-coverable',
	'hold-overlap',
	'reask-before-refusal-min',
	'deadline-inverted',
	'gpc-without-right',
	'invalid-id',
	'adapter-conflict',
	'adapter-unrepresentable',
	'invalid-adapter-options',
	'unmapped-operation',
	'service-conflict',
	'purpose-conflict',
	'preresolve-failed',
	'attestation-basis-missing',
	'multiple-templates',
] as const;

/** Warnings never fail compile (§10.12). */
export const COMPILE_WARNING_CODES = [
	'untrusted-loosening-ignored',
	'unattested-necessary',
	'attestation-suspended',
	'adapter-no-consent-purpose',
] as const;

export type CompileErrorCode = (typeof COMPILE_ERROR_CODES)[number];
export type CompileWarningCode = (typeof COMPILE_WARNING_CODES)[number];

class Issues {
	readonly errors: CompileIssue[] = [];
	readonly warnings: CompileIssue[] = [];
	private readonly seen = new Set<string>();

	error(
		code: CompileErrorCode,
		path: string,
		cases: readonly unknown[] = []
	): void {
		this.add(this.errors, { cases, code, path });
	}

	warn(
		code: CompileWarningCode,
		path: string,
		cases: readonly unknown[] = []
	): void {
		this.add(this.warnings, { cases, code, path });
	}

	private add(list: CompileIssue[], issue: CompileIssue): void {
		const key = `${issue.code}\u0000${issue.path}`;
		if (!this.seen.has(key)) {
			this.seen.add(key);
			list.push(issue);
		}
	}
}

// ---------------------------------------------------------------------------
// Holds (§10.8)

const holdsOverlap = (a: string, b: string): boolean =>
	a === b || a.startsWith(`${b}/`) || b.startsWith(`${a}/`);

/** A pack's row id, local or already qualified, names `rowId` of that pack. */
const isRow = (packId: Id, id: Id, rowId: Id): boolean =>
	qualify(packId, id) === qualify(packId, rowId);

/** Puts a list's row `rowId` back as it was in `from`: replaced, re-added or removed. */
const restoreRow = function restoreRow<T extends Row>(
	packId: Id,
	list: readonly T[],
	from: readonly T[],
	rowId: Id
): T[] {
	const old = from.find((r) => isRow(packId, r.id, rowId));
	const index = list.findIndex((r) => isRow(packId, r.id, rowId));
	if (index === -1) {
		return old === undefined ? [...list] : [...list, old];
	}
	return old === undefined
		? list.filter((_, i) => i !== index)
		: list.map((r, i) => (i === index ? old : r));
};

/** `rule` with the header fields a national rule must share with `governing`. */
const withHeader = function withHeader(
	rule: ActivityRule,
	governing: ActivityRule | undefined
): ActivityRule {
	if (governing === undefined) {
		return rule;
	}
	const {
		default: _default,
		effective: _effective,
		grantBy: _grantBy,
		separate: _separate,
		...rest
	} = rule;
	const out: ActivityRule = { ...rest, default: governing.default };
	if (governing.effective !== undefined) {
		out.effective = governing.effective;
	}
	if (governing.grantBy !== undefined) {
		out.grantBy = governing.grantBy;
	}
	if (governing.separate !== undefined) {
		out.separate = governing.separate;
	}
	return out;
};

/** A rule a nested-row hold re-added because the new release dropped it. */
interface ReaddedRule {
	pack: Id;
	activity: Activity;
	held: ActivityRule;
}

/**
 * Restores one row (its whole subtree) of `pack` from the held release's
 * copy: a row the new release changed is put back, one it deleted is
 * re-added, and one it added is removed (§10.8, D11). A nested row whose
 * rule the new release dropped comes back under a rule with the current
 * template rule's header, which a national rule may not change (§10.12),
 * and is reported to `readded`.
 */
const replaceRowIn = function replaceRowIn(
	pack: Pack,
	rowId: Id,
	held: Pack | undefined,
	template: Pack | undefined,
	readded: (rule: ReaddedRule) => void
): Pack {
	const from = held ?? {
		...pack,
		activities: {},
		interpretations: [],
		rights: [],
		settings: [],
	};
	const activities: Pack['activities'] = {};
	const keys = uniqueSorted([
		...Object.keys(pack.activities),
		...Object.keys(from.activities),
	]) as Activity[];
	for (const activity of keys) {
		const rule = pack.activities[activity];
		const heldRule = from.activities[activity];
		const { id } = pack;
		if (heldRule !== undefined && isRow(id, heldRule.id, rowId)) {
			activities[activity] = heldRule;
		} else if (rule === undefined && heldRule !== undefined) {
			// A nested row needs its rule: one the new release dropped comes
			// back carrying only the restored row.
			const exceptions = restoreRow(id, [], heldRule.exceptions ?? [], rowId);
			const raises = restoreRow(id, [], heldRule.raises ?? [], rowId);
			if (exceptions.length > 0 || raises.length > 0) {
				activities[activity] = {
					...withHeader(heldRule, template?.activities[activity]),
					exceptions,
					raises,
				};
				readded({ activity, held: heldRule, pack: id });
			}
		} else if (rule !== undefined && !isRow(id, rule.id, rowId)) {
			activities[activity] = {
				...rule,
				exceptions: restoreRow(
					id,
					rule.exceptions ?? [],
					heldRule?.exceptions ?? [],
					rowId
				),
				raises: restoreRow(
					id,
					rule.raises ?? [],
					heldRule?.raises ?? [],
					rowId
				),
			};
		}
	}
	return {
		...pack,
		activities,
		interpretations: restoreRow(
			pack.id,
			pack.interpretations,
			from.interpretations,
			rowId
		),
		rights: restoreRow(pack.id, pack.rights, from.rights, rowId),
		settings: restoreRow(pack.id, pack.settings, from.settings, rowId),
	};
};

const localRow = (pack: Id, row: Id): Id =>
	row.startsWith(`${pack}:`) ? row.slice(pack.length + 1) : row;

/**
 * A row hold restores that row and every row that replaces it, transitively,
 * from the held release (§10.8): each implementing pack's `replaces` entry
 * for a restored row and its replacement rows come back as they were, so a
 * replacement the new release added is removed. Rows that include it are
 * copies under the same qualified id and follow the restored row. Returns
 * the restored rows and the hold paths of the `replaces` entries it put
 * back (`pack:<id>/replaces:<template row>`).
 */
const restoreRowClosure = function restoreRowClosure(
	packs: Pack[],
	bundle: ReleaseBundle,
	packId: Id,
	rowId: Id,
	readded: (rule: ReaddedRule) => void = () => undefined
): { rows: Set<string>; slots: Set<string> } {
	const heldPack = (id: Id) => bundle.packs.find((p) => p.id === id);
	const queue: [Id, Id][] = [[packId, localRow(packId, rowId)]];
	const done = new Set<string>();
	const slots = new Set<string>();
	/**
	 * Puts pack `i`'s `replaces` entries that `picked` selects (in either
	 * copy) back as the held release has them, queueing every replacement
	 * row either copy lists for them.
	 */
	const restoreEntries = (
		i: number,
		picked: (row: Id, replacements: readonly Id[]) => boolean
	) => {
		const pack = packs[i];
		if (pack?.implements === undefined) {
			return;
		}
		const { template } = pack.implements;
		const old = heldPack(pack.id)?.implements;
		const current = Object.entries(pack.implements.replaces);
		const held = Object.entries(old?.template === template ? old.replaces : {});
		const rows = new Set(
			[...current, ...held]
				.filter(([k, v]) => picked(k, v))
				.map(([k]) => qualify(template, k))
		);
		if (rows.size === 0) {
			return;
		}
		for (const row of rows) {
			slots.add(`pack:${pack.id}/replaces:${row}`);
		}
		const hit = ([k]: [Id, readonly Id[]]) => rows.has(qualify(template, k));
		const restored = held.filter(hit);
		packs[i] = {
			...pack,
			implements: {
				...pack.implements,
				replaces: Object.fromEntries([
					...current.filter((e) => !hit(e)),
					...restored,
				]),
			},
		};
		for (const value of uniqueSorted(
			[...current.filter(hit), ...restored].flatMap(([, v]) => v)
		)) {
			queue.push([pack.id, localRow(pack.id, value)]);
		}
	};
	while (queue.length > 0) {
		const [owner, row] = queue.shift() as [Id, Id];
		const key = `${owner}:${row}`;
		if (done.has(key)) {
			continue;
		}
		done.add(key);
		const index = packs.findIndex((p) => p.id === owner);
		const current = packs[index];
		const held = heldPack(owner);
		// A rule's exceptions and raises come back with it, so they and their
		// replacements are part of its closure (§10.8, D11).
		for (const copy of [current, held]) {
			for (const rule of Object.values(copy?.activities ?? {})) {
				if (rule !== undefined && isRow(owner, rule.id, row)) {
					for (const child of [
						...(rule.exceptions ?? []),
						...(rule.raises ?? []),
					]) {
						queue.push([owner, localRow(owner, child.id)]);
					}
				}
			}
		}
		if (current !== undefined) {
			const template = packs.find((p) => p.id === current.implements?.template);
			packs[index] = replaceRowIn(current, row, held, template, readded);
			// A replacement row comes back with the entry that names it.
			restoreEntries(index, (_, replacements) =>
				replacements.some((r) => isRow(owner, r, row))
			);
		}
		packs.forEach((pack, i) => {
			if (pack.implements?.template === owner) {
				restoreEntries(i, (k) => qualify(owner, k) === key);
			}
		});
	}
	return { rows: done, slots };
};

/**
 * The hold paths a hold restores: a row hold covers every row of its
 * replace closure, so two holds touching one row overlap even when their
 * paths differ (§3, §10.8). A rule fills the slot of the activity it
 * governs, whatever its id, and an exception or raise sits under its
 * rule's activity in any copy of its pack (the new release or a held
 * one), so two rule holds on one activity overlap, a hold on a rule,
 * which restores its whole subtree, overlaps a hold on a nested row of
 * that activity, and holds on two sibling rows do not unless the new
 * release has no rule for their activity: each then re-adds the rule
 * itself, so it covers both. A hold also covers each
 * `replaces` entry it puts back and, for each restored row, every
 * implementing pack's entry for it where some copy has one, so two holds
 * that would set one entry from different releases overlap.
 */
const holdFootprint = function holdFootprint(
	input: CompileInput,
	hold: { path: string; release: string }
): string[] {
	const bundle = input.heldReleases?.[hold.release];
	const groups = /^pack:(?<pack>[^/]+)\/row:(?<row>.+)$/u.exec(
		hold.path
	)?.groups;
	if (bundle === undefined || groups === undefined) {
		return [hold.path];
	}
	const { pack: packId = '', row: rowId = '' } = groups;
	const { rows, slots } = restoreRowClosure(
		[...input.packs],
		bundle,
		packId,
		rowId
	);
	const copies = [
		...input.packs,
		...Object.values(input.heldReleases ?? {}).flatMap((b) => b.packs),
	];
	const entries = [...rows].flatMap((key) => {
		const { pack: template } = splitQualified(key);
		return copies
			.filter(
				(p) =>
					p.implements?.template === template &&
					Object.keys(p.implements.replaces).some(
						(k) => qualify(template, k) === key
					)
			)
			.map((p) => `pack:${p.id}/replaces:${key}`);
	});
	const restored = [...rows].flatMap((key) => {
		const { pack, row } = splitQualified(key);
		// A rule fills its activity's slot, whatever its id, so rules and
		// their nested rows are placed by activity.
		const activitiesWhere = (match: (rule: ActivityRule) => boolean) =>
			uniqueSorted(
				copies
					.filter((p) => p.id === pack)
					.flatMap((p) => Object.entries(p.activities))
					.filter(([, rule]) => rule !== undefined && match(rule))
					.map(([activity]) => activity)
			);
		const ruleSlots = activitiesWhere((rule) => isRow(pack, rule.id, row));
		const parentSlots = activitiesWhere((rule) =>
			[...(rule.exceptions ?? []), ...(rule.raises ?? [])].some((c) =>
				isRow(pack, c.id, row)
			)
		);
		if (ruleSlots.length === 0 && parentSlots.length === 0) {
			return [`pack:${pack}/row:${row}`];
		}
		const current = input.packs.find((p) => p.id === pack);
		const kept = (activity: string) =>
			current === undefined ||
			current.activities[activity as Activity] !== undefined;
		// A hold under an activity the new release has no rule for re-adds
		// the rule itself.
		return [
			...ruleSlots.map((activity) => `pack:${pack}/activity:${activity}`),
			...parentSlots.flatMap((activity) => [
				`pack:${pack}/activity:${activity}/row:${row}`,
				...(kept(activity) ? [] : [`pack:${pack}/activity:${activity}`]),
			]),
		];
	});
	return uniqueSorted([...restored, ...slots, ...entries]);
};

/**
 * `record` with key `id` as the held release has it: replaced, or removed
 * when the held release lacks it (D11, §10.8).
 */
const withHeld = <T>(
	record: Readonly<Record<string, T>>,
	id: string,
	held: T | undefined
): Record<string, T> =>
	held === undefined
		? Object.fromEntries(Object.entries(record).filter(([k]) => k !== id))
		: { ...record, [id]: held };

interface Inputs {
	packs: Pack[];
	coverage: Record<Territory, Release['coverage'][Territory]>;
	catalogue: Catalogue;
	purposeDefaults: PurposeDefaults;
	/** Packs a `pack:` hold restored, kept even when the new release drops them. */
	heldPacks: Set<Id>;
	/** Packs a `pack:` hold removed because the held release lacks them. */
	droppedPacks: Set<Id>;
}

const restoreHolds = function restoreHolds(
	input: CompileInput,
	issues: Issues
): Inputs {
	const out: Inputs = {
		catalogue: { entries: { ...input.catalogue.entries } },
		coverage: { ...input.release.coverage },
		droppedPacks: new Set(),
		heldPacks: new Set(),
		packs: [...input.packs],
		purposeDefaults: { ...input.purposeDefaults },
	};
	const holds = input.config.holds ?? [];
	const footprints = holds.map((hold) => holdFootprint(input, hold));
	let overlapping = false;
	holds.forEach((hold, i) => {
		holds.slice(i + 1).forEach((other, k) => {
			const mine = footprints[i] ?? [];
			const theirs = footprints[i + 1 + k] ?? [];
			if (mine.some((a) => theirs.some((b) => holdsOverlap(a, b)))) {
				issues.error('hold-overlap', `holds.${i}`, [hold.path, other.path]);
				overlapping = true;
			}
		});
	});
	// Overlapping holds would restore in config order, so none is applied.
	if (overlapping) {
		return out;
	}
	const readded: ReaddedRule[] = [];
	holds.forEach((hold, i) => {
		const bundle = input.heldReleases?.[hold.release];
		if (bundle === undefined) {
			issues.error('preresolve-failed', `holds.${i}`, [
				{ missingRelease: hold.release },
			]);
			return;
		}
		const [head, rest] = hold.path.split('/', 2) as [
			string,
			string | undefined,
		];
		const colon = head.indexOf(':');
		const kind = head.slice(0, colon);
		const id = head.slice(colon + 1);
		if (kind === 'pack') {
			if (rest?.startsWith('row:')) {
				restoreRowClosure(out.packs, bundle, id, rest.slice(4), (rule) =>
					readded.push(rule)
				);
				return;
			}
			const heldPack = bundle.packs.find((p) => p.id === id);
			const index = out.packs.findIndex((p) => p.id === id);
			// A subtree absent from the held release is restored as absent;
			// the complete result is then validated (D11, §10.8).
			if (heldPack === undefined) {
				out.droppedPacks.add(id);
				out.packs = out.packs.filter((p) => p.id !== id);
				return;
			}
			out.heldPacks.add(id);
			if (index === -1) {
				out.packs.push(heldPack);
			} else {
				out.packs[index] = heldPack;
			}
		} else if (kind === 'coverage') {
			out.coverage = withHeld(out.coverage, id, bundle.release.coverage[id]);
		} else if (kind === 'catalogue') {
			out.catalogue = {
				entries: withHeld(
					out.catalogue.entries,
					id,
					bundle.catalogue.entries[id]
				),
			};
		} else if (kind === 'purpose-defaults') {
			out.purposeDefaults = withHeld(
				out.purposeDefaults,
				id,
				bundle.purposeDefaults[id as Purpose]
			) as PurposeDefaults;
		}
	});
	// A re-added rule's header is the template rule's once every hold has
	// run, so a hold on the template does not depend on its place in order.
	for (const { activity, held, pack: id } of readded) {
		const index = out.packs.findIndex((p) => p.id === id);
		const pack = out.packs[index];
		const rule = pack?.activities[activity];
		if (pack === undefined || rule === undefined) {
			continue;
		}
		const template = out.packs.find((p) => p.id === pack.implements?.template);
		out.packs[index] = {
			...pack,
			activities: {
				...pack.activities,
				[activity]: {
					...withHeader(held, template?.activities[activity]),
					exceptions: rule.exceptions,
					raises: rule.raises,
				},
			},
		};
	}
	return out;
};

// ---------------------------------------------------------------------------
// Config merge (§10.5)

const mergeById = function mergeById<T extends { id: string }>(
	code: readonly T[],
	dashboard: readonly T[],
	path: string,
	issues: Issues
): T[] {
	const out = new Map<string, T>();
	for (const item of [...code, ...dashboard]) {
		const existing = out.get(item.id);
		if (
			existing !== undefined &&
			canonicalize(existing) !== canonicalize(item)
		) {
			issues.error('service-conflict', `${path}.${item.id}`);
		}
		out.set(item.id, item);
	}
	return sortBy([...out.values()], (item) => item.id);
};

const mergeConfig = function mergeConfig(
	input: CompileInput,
	issues: Issues
): ProjectConfig {
	const { config, codeConfig: code = {} } = input;
	// Dashboard entries override code ones with the same key (§10.5); every
	// entry within one layer is kept, so duplicates there still reach the
	// presentation and adapter checks.
	const byKey = <T>(
		codeItems: readonly T[],
		dashboard: readonly T[],
		key: (item: T) => string
	): T[] => {
		const overridden = new Set(dashboard.map(key));
		return [
			...codeItems.filter((item) => !overridden.has(key(item))),
			...dashboard,
		];
	};
	const wording: Record<string, Record<string, string>> = {};
	for (const source of [code.wording ?? {}, config.wording ?? {}]) {
		for (const [lang, entries] of Object.entries(source)) {
			wording[lang] = { ...wording[lang], ...entries };
		}
	}
	const hasAdapters =
		code.adapters !== undefined || config.adapters !== undefined;
	const hasWordingOverrides =
		code.wordingOverrides !== undefined ||
		config.wordingOverrides !== undefined;
	const merged: ProjectConfig = {
		...config,
		adapters: hasAdapters
			? byKey(
					code.adapters ?? [],
					config.adapters ?? [],
					(a) =>
						`${a.kind}\u0000${canonicalize(uniqueSorted(a.where ?? ['world']))}`
				)
			: undefined,
		attestations: [...config.attestations].sort((a, b) =>
			compareStrings(canonicalize(a), canonicalize(b))
		),
		presentation: byKey(
			code.presentation ?? [],
			config.presentation ?? [],
			(p) => canonicalize(uniqueSorted(p.where ?? ['world']))
		),
		services: mergeById(
			code.services ?? [],
			config.services,
			'services',
			issues
		),
		tighten: [...config.tighten, ...(code.tighten ?? [])],
		vendors: mergeById(
			code.vendors ?? [],
			config.vendors ?? [],
			'vendors',
			issues
		),
		wording,
		wordingOverrides: hasWordingOverrides
			? byKey(code.wordingOverrides ?? [], config.wordingOverrides ?? [], (w) =>
					canonicalize(uniqueSorted(w.where ?? ['world']))
				)
			: undefined,
	};
	return canonicalConfig(merged);
};

// ---------------------------------------------------------------------------
// Pack expansion: includes and implements (D5)

type RowKind =
	| 'interpretation'
	| 'rule'
	| 'exception'
	| 'raise'
	| 'right'
	| 'setting';

interface Located {
	kind: RowKind;
	activity?: Activity;
}

const locate = function locate(pack: CompiledPack, id: Id): Located | null {
	if (pack.interpretations.some((r) => r.id === id)) {
		return { kind: 'interpretation' };
	}
	if (pack.rights.some((r) => r.id === id)) {
		return { kind: 'right' };
	}
	if (pack.settings.some((r) => r.id === id)) {
		return { kind: 'setting' };
	}
	for (const rule of pack.rules) {
		if (rule.id === id) {
			return { activity: rule.activity, kind: 'rule' };
		}
		if (rule.exceptions.some((r) => r.id === id)) {
			return { activity: rule.activity, kind: 'exception' };
		}
		if (rule.raises.some((r) => r.id === id)) {
			return { activity: rule.activity, kind: 'raise' };
		}
	}
	return null;
};

const ownRows = function ownRows(pack: Pack): CompiledPack {
	const q = <T extends Row>(row: T): T => ({
		...row,
		id: qualify(pack.id, row.id),
	});
	const rules: CompiledRule[] = [];
	for (const activity of Object.keys(pack.activities).sort(
		compareStrings
	) as Activity[]) {
		const rule = pack.activities[activity];
		if (rule) {
			rules.push({
				...q(rule),
				activity,
				exceptions: (rule.exceptions ?? []).map(q),
				raises: (rule.raises ?? []).map(q),
			});
		}
	}
	return {
		appliesTo: pack.appliesTo,
		authority: pack.authority,
		effective: pack.effective,
		id: pack.id,
		interpretations: pack.interpretations.map(q),
		kind: pack.kind,
		notCoverable: pack.notCoverable,
		rights: pack.rights.map(q),
		rules,
		settings: pack.settings.map(q),
		sources: { ...pack.sources },
		templates: [],
		terms: pack.terms,
	};
};

interface Expansion {
	compiled: Map<Id, CompiledPack>;
	/** Template row id -> national packs replacing it. */
	replacements: Map<Id, Pack[]>;
}

interface ReplacementPlan {
	/** Template rows dropped from the copy. */
	removed: Set<Id>;
	/** National exceptions and raises moved into the template copy. */
	detached: Set<Id>;
	/** Rows inserted into each copied template rule, by rule id. */
	inserted: Map<Id, { exceptions: Exception[]; raises: Raise[] }>;
}

const templateRuleOf = (template: CompiledPack, row: Id): Id =>
	template.rules.find(
		(r) =>
			r.exceptions.some((e) => e.id === row) ||
			r.raises.some((e) => e.id === row)
	)?.id ?? '';

const detachRow = function detachRow(
	plan: ReplacementPlan,
	own: CompiledPack,
	ruleId: Id,
	value: Id
): void {
	plan.detached.add(value);
	const slot = plan.inserted.get(ruleId) ?? { exceptions: [], raises: [] };
	for (const rule of own.rules) {
		slot.exceptions.push(...rule.exceptions.filter((e) => e.id === value));
		slot.raises.push(...rule.raises.filter((e) => e.id === value));
	}
	plan.inserted.set(ruleId, slot);
};

/** Checks `replaces` (D5) and plans which rows move where. */
const planReplacements = function planReplacements(
	pack: Pack,
	own: CompiledPack,
	template: CompiledPack,
	templatePack: Pack,
	issues: Issues
): ReplacementPlan {
	const path = `packs.${pack.id}.implements.replaces`;
	const delegated = new Set(
		(templatePack.delegates ?? []).map((d) => qualify(template.id, d))
	);
	const plan: ReplacementPlan = {
		detached: new Set(),
		inserted: new Map(),
		removed: new Set(),
	};
	for (const [rawKey, rawValues] of Object.entries(
		pack.implements?.replaces ?? {}
	)) {
		const key = qualify(template.id, rawKey);
		const at = locate(template, key);
		if (!delegated.has(key) || at === null) {
			issues.error('replace-not-delegated', `${path}.${rawKey}`);
			continue;
		}
		const values = rawValues.map((v) => qualify(pack.id, v));
		if (at.kind === 'rule' && values.length > 1) {
			issues.error('replace-not-delegated', `${path}.${rawKey}`, [
				{ reason: 'a rule is replaced by at most one rule' },
			]);
		}
		plan.removed.add(key);
		for (const value of values) {
			const found = locate(own, value);
			if (found?.kind !== at.kind || found.activity !== at.activity) {
				issues.error('replace-not-delegated', `${path}.${rawKey}`, [
					{ reason: 'replacement of another kind', row: value },
				]);
			} else if (at.kind === 'exception' || at.kind === 'raise') {
				detachRow(plan, own, templateRuleOf(template, key), value);
			}
		}
	}
	// A template rule the pack also replaces is not copied, so its nested
	// replacements stay on the national rule that replaces it.
	for (const [ruleId, slot] of plan.inserted) {
		if (plan.removed.has(ruleId)) {
			for (const row of [...slot.exceptions, ...slot.raises]) {
				plan.detached.delete(row.id);
			}
			plan.inserted.delete(ruleId);
		}
	}
	return plan;
};

const applyImplements = function applyImplements(
	pack: Pack,
	own: CompiledPack,
	template: CompiledPack,
	templatePack: Pack,
	issues: Issues
): CompiledPack {
	const plan = planReplacements(pack, own, template, templatePack, issues);
	const keep = <T extends Row>(rows: readonly T[]) =>
		rows.filter((r) => !plan.removed.has(r.id));
	const ownRules = own.rules.map((rule) => ({
		...rule,
		exceptions: rule.exceptions.filter((e) => !plan.detached.has(e.id)),
		raises: rule.raises.filter((r) => !plan.detached.has(r.id)),
	}));
	const copiedRules: CompiledRule[] = [];
	const mergedOwn = new Set<Id>();
	for (const rule of keep(template.rules)) {
		const slot = plan.inserted.get(rule.id);
		const national = ownRules.find((r) => r.activity === rule.activity);
		if (national) {
			// A national rule for an activity the template still governs only
			// carries replacement rows and extra raises (protective reading).
			mergedOwn.add(national.id);
			const same = (key: 'default' | 'grantBy' | 'separate' | 'effective') =>
				canonicalize(national[key] ?? null) === canonicalize(rule[key] ?? null);
			if (
				!same('default') ||
				!same('grantBy') ||
				!same('separate') ||
				!same('effective') ||
				national.exceptions.length > 0
			) {
				issues.error(
					'replace-not-delegated',
					`packs.${pack.id}.activities.${rule.activity}`,
					[
						{
							reason:
								'a national rule may not change an undelegated template rule',
						},
					]
				);
			}
		}
		copiedRules.push({
			...rule,
			exceptions: [...keep(rule.exceptions), ...(slot?.exceptions ?? [])],
			raises: [
				...keep(rule.raises),
				...(slot?.raises ?? []),
				...(national?.raises ?? []),
			],
		});
	}
	return {
		...own,
		interpretations: [
			...keep(template.interpretations),
			...own.interpretations,
		],
		rights: [...keep(template.rights), ...own.rights],
		rules: [...copiedRules, ...ownRules.filter((r) => !mergedOwn.has(r.id))],
		settings: [...keep(template.settings), ...own.settings],
		sources: { ...template.sources, ...own.sources },
		templates: uniqueSorted([
			...own.templates,
			template.id,
			...template.templates,
		]),
	};
};

/** Adds an included pack's rows; they keep their qualified ids. */
const withInclude = function withInclude(
	result: CompiledPack,
	inc: CompiledPack
): CompiledPack {
	const templates = [...result.templates, ...inc.templates];
	if (inc.kind === 'template') {
		templates.push(inc.id);
	}
	return {
		...result,
		interpretations: [...result.interpretations, ...inc.interpretations],
		rights: [...result.rights, ...inc.rights],
		rules: [...result.rules, ...inc.rules],
		settings: [...result.settings, ...inc.settings],
		sources: { ...inc.sources, ...result.sources },
		templates: uniqueSorted(templates),
	};
};

/** Rows in canonical order, so the artifact digest ignores authoring order. */
const canonicalPack = function canonicalPack(pack: CompiledPack): CompiledPack {
	const byId = <T extends Row>(rows: readonly T[]): T[] =>
		sortBy(rows.map(canonicalRow), (r) => r.id);
	return {
		...pack,
		appliesTo: uniqueSorted(pack.appliesTo),
		interpretations: byId(pack.interpretations),
		rights: byId(pack.rights),
		rules: sortBy(
			pack.rules.map((rule) => ({
				...canonicalRow(rule),
				exceptions: byId(rule.exceptions),
				raises: byId(rule.raises),
			})),
			(r) => `${r.activity}\u0000${r.id}`
		),
		settings: byId(pack.settings),
	};
};

const expandPacks = function expandPacks(
	packs: readonly Pack[],
	issues: Issues
): Expansion {
	const index = new Map<Id, Pack>();
	for (const pack of packs) {
		if (
			index.has(pack.id) &&
			canonicalize(index.get(pack.id)) !== canonicalize(pack)
		) {
			issues.error('duplicate-row', `packs.${pack.id}`);
		}
		index.set(pack.id, pack);
	}
	const compiled = new Map<Id, CompiledPack>();
	const replacements = new Map<Id, Pack[]>();
	const visiting = new Set<Id>();
	const expand = (id: Id, trail: readonly Id[]): CompiledPack | null => {
		const done = compiled.get(id);
		if (done) {
			return done;
		}
		const pack = index.get(id);
		if (pack === undefined) {
			issues.error('preresolve-failed', `packs.${trail.at(-1) ?? id}`, [
				{ missingPack: id },
			]);
			return null;
		}
		if (visiting.has(id)) {
			issues.error('cycle', `packs.${id}`, [[...trail, id]]);
			return null;
		}
		visiting.add(id);
		let result = ownRows(pack);
		for (const include of pack.includes ?? []) {
			const inc = expand(include, [...trail, id]);
			if (inc) {
				result = withInclude(result, inc);
			}
		}
		if (pack.implements) {
			const templatePack = index.get(pack.implements.template);
			const template = expand(pack.implements.template, [...trail, id]);
			if (template && templatePack) {
				result = applyImplements(pack, result, template, templatePack, issues);
				for (const key of Object.keys(pack.implements.replaces)) {
					const q = qualify(template.id, key);
					replacements.set(q, [...(replacements.get(q) ?? []), pack]);
				}
			}
		}
		if (result.templates.length > 1) {
			issues.error('multiple-templates', `packs.${id}`, [result.templates]);
		}
		visiting.delete(id);
		compiled.set(id, canonicalPack(result));
		return result;
	};
	for (const id of [...index.keys()].sort(compareStrings)) {
		expand(id, []);
	}
	return { compiled, replacements };
};

// ---------------------------------------------------------------------------
// Checks

const rowsOf = function rowsOf(
	pack: CompiledPack
): { row: Row; path: string; canonical: string }[] {
	const out: { row: Row; path: string; canonical: string }[] = [];
	const add = (row: Row, path: string, value: unknown = row) =>
		out.push({ canonical: canonicalize(value), path, row });
	for (const row of pack.interpretations) {
		add(row, `packs.${pack.id}.interpretations.${row.id}`);
	}
	for (const rule of pack.rules) {
		const { exceptions, raises, ...own } = rule;
		add(rule, `packs.${pack.id}.activities.${rule.activity}`, own);
		for (const row of exceptions) {
			add(
				row,
				`packs.${pack.id}.activities.${rule.activity}.exceptions.${row.id}`
			);
		}
		for (const row of raises) {
			add(row, `packs.${pack.id}.activities.${rule.activity}.raises.${row.id}`);
		}
	}
	for (const row of pack.rights) {
		add(row, `packs.${pack.id}.rights.${row.id}`);
	}
	for (const row of pack.settings) {
		add(row, `packs.${pack.id}.settings.${row.id}`);
	}
	return out;
};

const isWholeYear = (n: unknown): boolean =>
	typeof n === 'number' && Number.isInteger(n) && n >= 0;

const checkAgeRange = function checkAgeRange(
	ages: Raise['ages'],
	bounds: ReadonlySet<number>
): boolean {
	if (ages === undefined) {
		return true;
	}
	const { atLeast, below } = ages;
	if (atLeast === undefined && below === undefined) {
		return false;
	}
	if (
		atLeast !== undefined &&
		(!isWholeYear(atLeast) || !bounds.has(atLeast))
	) {
		return false;
	}
	if (
		below !== undefined &&
		(!isWholeYear(below) || below < 1 || !bounds.has(below))
	) {
		return false;
	}
	return atLeast === undefined || below === undefined || atLeast < below;
};

/**
 * A pack `unknownAgeAs` must be one of `Release.ageBounds`; a tighten one
 * (`bounds` null) need only be a whole-year integer ≥ 0 (§10.12).
 */
const checkSettingValue = function checkSettingValue(
	value: PolicySettings,
	path: string,
	bounds: ReadonlySet<number> | null,
	issues: Issues
): void {
	for (const key of nullSettings(value)) {
		issues.error('null-setting', `${path}.${key}`);
	}
	const n = value.unknownAgeAs;
	if (
		n !== undefined &&
		n !== null &&
		(!isWholeYear(n) || (bounds !== null && !bounds.has(n)))
	) {
		issues.error('invalid-age', `${path}.unknownAgeAs`, [n]);
	}
};

const checkRows = function checkRows(
	compiled: Map<Id, CompiledPack>,
	ageBounds: readonly number[],
	issues: Issues
): void {
	const bounds = new Set(ageBounds);
	const byId = new Map<Id, string>();
	for (const pack of compiled.values()) {
		for (const { row, path, canonical } of rowsOf(pack)) {
			const existing = byId.get(row.id);
			if (existing !== undefined && existing !== canonical) {
				issues.error('duplicate-row', path, [row.id]);
			}
			byId.set(row.id, canonical);
			if (row.sources.length === 0) {
				issues.error('empty-sources', path);
			}
		}
		for (const row of pack.interpretations) {
			// A copied row cites its own pack's sources, which the copying
			// pack may shadow with a source of the same id.
			const sources =
				compiled.get(splitQualified(row.id).pack)?.sources ?? pack.sources;
			if (
				row.onUnknown === 'ignore' &&
				!row.sources.some((s) => sources[s]?.force === 'counsel')
			) {
				issues.error(
					'unknown-ignore-without-counsel',
					`packs.${pack.id}.interpretations.${row.id}`
				);
			}
		}
		for (const rule of pack.rules) {
			for (const raise of rule.raises) {
				if (!checkAgeRange(raise.ages, bounds)) {
					issues.error(
						'invalid-age',
						`packs.${pack.id}.activities.${rule.activity}.raises.${raise.id}`,
						[raise.ages]
					);
				}
			}
		}
		for (const row of pack.settings) {
			checkSettingValue(
				row.value,
				`packs.${pack.id}.settings.${row.id}`,
				bounds,
				issues
			);
		}
	}
};

/**
 * A gpc duty for an activity that no active right of the same pack covers
 * fails the build (§3): a signal binds to a right. `ignored` binds nothing
 * and is not checked. A right counts when its interval overlaps the duty
 * row's.
 */
const checkGpc = function checkGpc(
	compiled: Map<Id, CompiledPack>,
	issues: Issues
): void {
	for (const pack of compiled.values()) {
		for (const row of pack.settings) {
			const rowInterval = row.effective ?? pack.effective;
			for (const { activity, handling } of row.value.gpc ?? []) {
				const covered = pack.rights.some(
					(right) =>
						right.activities.includes(activity) &&
						intervalsOverlap(right.effective ?? pack.effective, rowInterval)
				);
				if (handling !== 'ignored' && !covered) {
					issues.error(
						'gpc-without-right',
						`packs.${pack.id}.settings.${row.id}.gpc.${activity}`
					);
				}
			}
		}
	}
};

const checkReplacementOverlap = function checkReplacementOverlap(
	expansion: Expansion,
	table: TerritoryTable,
	issues: Issues
): void {
	for (const [row, packs] of expansion.replacements) {
		packs.forEach((a, i) => {
			for (const b of packs.slice(i + 1)) {
				const sharesPlace = a.appliesTo.some((x) =>
					b.appliesTo.some((y) => territoriesOverlap(table, x, y))
				);
				if (sharesPlace && intervalsOverlap(a.effective, b.effective)) {
					issues.error('replace-overlap', `replaces.${row}`, [a.id, b.id]);
				}
			}
		});
	}
};

const checkCoverage = function checkCoverage(
	coverage: Inputs['coverage'],
	releasePacks: ReadonlySet<Id>,
	compiled: Map<Id, CompiledPack>,
	table: TerritoryTable,
	issues: Issues
): void {
	const authorities = [...compiled.values()].filter(
		(p) => p.kind === 'authority' && releasePacks.has(p.id)
	);
	for (const territory of Object.keys(coverage).sort(compareStrings)) {
		const entries = coverage[territory] ?? [];
		const path = `coverage.${territory}`;
		if (territory === 'world') {
			issues.error('coverage-world', path);
		}
		entries.forEach((entry, i) => {
			for (const other of entries.slice(i + 1)) {
				if (intervalsOverlap(entry.effective, other.effective)) {
					issues.error('coverage-overlap', path, [
						entry.effective,
						other.effective,
					]);
				}
			}
			for (const id of entry.packs) {
				const pack = compiled.get(id);
				if (
					pack === undefined ||
					pack.kind !== 'authority' ||
					!releasePacks.has(id)
				) {
					issues.error('coverage-pack-kind', `${path}.${i}`, [id]);
					continue;
				}
				if (
					intervalsOverlap(pack.effective, entry.effective) &&
					!pack.appliesTo.some((t) => contains(table, t, territory))
				) {
					issues.error('coverage-territory', `${path}.${i}`, [id]);
				}
			}
			if (entry.projectOwned !== true) {
				for (const pack of authorities) {
					if (
						!entry.packs.includes(pack.id) &&
						intervalsOverlap(pack.effective, entry.effective) &&
						pack.appliesTo.some((t) => contains(table, t, territory))
					) {
						issues.error('coverage-omits-authority', `${path}.${i}`, [pack.id]);
					}
				}
			}
		});
	}
	authorities.forEach((a, i) => {
		for (const b of authorities.slice(i + 1)) {
			if (
				a.authority !== undefined &&
				a.authority === b.authority &&
				intervalsOverlap(a.effective, b.effective)
			) {
				issues.error('authority-overlap', `packs.${b.id}`, [a.id, b.id]);
			}
		}
	});
};

const isCatalogueBacked = (service: Service | undefined): boolean =>
	service?.catalogue !== undefined;

const checkAttestations = function checkAttestations(
	config: ProjectConfig,
	compiled: Map<Id, CompiledPack>,
	issues: Issues
): void {
	const services = new Map(config.services.map((s) => [s.id, s]));
	const facts: FactsAttestation[] = [];
	config.attestations.forEach((attestation, i) => {
		const path = `attestations.${i}`;
		if (attestation.kind === 'not-covered') {
			if (compiled.get(attestation.pack)?.notCoverable !== true) {
				issues.error('not-coverable', path, [attestation.pack]);
			}
			return;
		}
		facts.push(attestation);
		if (attestation.service === '*') {
			const keys = Object.keys(attestation.facts ?? {});
			if (
				attestation.purpose !== undefined ||
				keys.some((k) => k !== 'dataCategories')
			) {
				issues.error('site-attestation-facts', path);
			}
			return;
		}
		if (
			isCatalogueBacked(services.get(attestation.service)) &&
			attestation.basis === undefined
		) {
			issues.error('attestation-basis-missing', path);
		}
	});
	facts.forEach((a, i) => {
		for (const b of facts.slice(i + 1)) {
			if (
				a.service !== b.service ||
				a.operation !== b.operation ||
				!intervalsOverlap(a.effective, b.effective)
			) {
				continue;
			}
			const conflictingFact = Object.entries(a.facts ?? {}).some(
				([key, value]) => {
					const other = (b.facts as Record<string, unknown> | undefined)?.[key];
					return (
						other !== undefined && canonicalize(other) !== canonicalize(value)
					);
				}
			);
			const conflictingPurpose =
				a.purpose !== undefined &&
				b.purpose !== undefined &&
				a.purpose !== b.purpose;
			if (conflictingFact || conflictingPurpose) {
				issues.error('attestation-conflict', `attestations.${a.service}`, [
					a.note,
					b.note,
				]);
			}
		}
	});
};

/**
 * An attestation whose target is exactly the operation carries `purpose`
 * (§3 purposeAtt): its `operation` names it, or, for the base operation,
 * it names none. A service-level purpose never moves a declared operation.
 */
const attestedPurpose = (
	config: ProjectConfig,
	service: Id,
	operation: Id | null,
	purpose: Purpose
): boolean =>
	config.attestations.some(
		(a) =>
			a.kind === 'facts' &&
			a.service === service &&
			(a.operation ?? null) === operation &&
			a.purpose === purpose
	);

const checkIds = function checkIds(
	config: ProjectConfig,
	issues: Issues
): void {
	for (const vendor of config.vendors ?? []) {
		if (!isLocalId(vendor.id)) {
			issues.error('invalid-id', `vendors.${vendor.id}`);
		}
	}
	for (const service of config.services) {
		if (!isLocalId(service.id)) {
			issues.error('invalid-id', `services.${service.id}`);
		}
		const declared = new Map<Id, string>();
		for (const op of service.operations ?? []) {
			const path = `services.${service.id}.operations.${op.id}`;
			if (!isLocalId(op.id)) {
				issues.error('invalid-id', path);
			}
			// Same id with different content (§10.5), as for services.
			const seen = declared.get(op.id);
			if (seen !== undefined && seen !== canonicalize(op)) {
				issues.error('service-conflict', path);
			}
			declared.set(op.id, canonicalize(op));
		}
	}
};

/** D3: a custom service or operation declaring `necessary` needs an attestation. */
const warnNecessary = function warnNecessary(
	config: ProjectConfig,
	service: Service,
	operation: {
		id: Id | null;
		purpose: Purpose;
		alsoServes?: readonly Purpose[];
	},
	path: string,
	issues: Issues
): void {
	const purposes = [operation.purpose, ...(operation.alsoServes ?? [])];
	if (
		purposes.includes('necessary') &&
		!attestedPurpose(config, service.id, operation.id, 'necessary')
	) {
		issues.warn('unattested-necessary', path);
	}
};

/** A catalogue purpose changes only through an attestation carrying it (D3). */
const checkPurpose = function checkPurpose(
	config: ProjectConfig,
	service: Service,
	operation: Id | null,
	declared: Purpose,
	catalogued: Purpose | undefined,
	path: string,
	issues: Issues
): void {
	if (
		catalogued !== undefined &&
		declared !== catalogued &&
		!attestedPurpose(config, service.id, operation, declared)
	) {
		issues.error('purpose-conflict', `${path}.purpose`, [declared, catalogued]);
	}
};

const checkServices = function checkServices(
	config: ProjectConfig,
	catalogue: Catalogue,
	issues: Issues
): void {
	checkIds(config, issues);
	for (const service of config.services) {
		const path = `services.${service.id}`;
		const entry =
			service.catalogue === undefined
				? undefined
				: catalogue.entries[service.catalogue];
		if (service.catalogue !== undefined && entry === undefined) {
			issues.error('unmapped-operation', path, [service.catalogue]);
		}
		if (entry === undefined) {
			warnNecessary(config, service, { ...service, id: null }, path, issues);
		} else {
			checkPurpose(
				config,
				service,
				null,
				service.purpose,
				entry.purpose,
				path,
				issues
			);
		}
		for (const op of service.operations ?? []) {
			const opPath = `${path}.operations.${op.id}`;
			const known = entry?.operations?.[op.id];
			if (known === undefined) {
				warnNecessary(config, service, op, opPath, issues);
			} else {
				// A catalogue operation without its own purpose inherits the entry's.
				checkPurpose(
					config,
					service,
					op.id,
					op.purpose,
					known.purpose ?? entry?.purpose,
					opPath,
					issues
				);
			}
		}
	}
};

const checkPeriods = function checkPeriods(
	config: ProjectConfig,
	compiled: Map<Id, CompiledPack>,
	issues: Issues
): void {
	const { reaskAfter } = config;
	if (reaskAfter === undefined) {
		return;
	}
	const minima = new Set<string>();
	for (const pack of compiled.values()) {
		for (const row of pack.settings) {
			// A null minimum is already `null-duty`.
			if (typeof row.value.refusalMin === 'string') {
				minima.add(row.value.refusalMin);
			}
		}
	}
	for (const t of config.tighten) {
		if (typeof t.settings?.refusalMin === 'string') {
			minima.add(t.settings.refusalMin);
		}
	}
	// Any refusal instant t with t + reaskAfter < t + refusalMin fails (§3);
	// the calendar check covers every t, not only the fixtures (D7).
	for (const refusalMin of [...minima].sort(compareStrings)) {
		const at = atMostViolation(refusalMin, reaskAfter);
		if (at !== null) {
			issues.error('reask-before-refusal-min', 'reaskAfter', [
				{ at, reaskAfter, refusalMin },
			]);
		}
	}
};

const checkTighten = function checkTighten(
	tighten: readonly Tighten[],
	issues: Issues
): void {
	tighten.forEach((t, i) => {
		if (t.settings) {
			checkSettingValue(t.settings, `tighten.${i}.settings`, null, issues);
		}
	});
};

const canCanonicalizeOptions = (options: unknown): boolean => {
	if (
		options === null ||
		typeof options !== 'object' ||
		Array.isArray(options)
	) {
		return false;
	}
	try {
		canonicalize(options);
		return true;
	} catch {
		return false;
	}
};

const adapterMergeKey = (adapter: AdapterConfig): string | null => {
	try {
		return `${adapter.kind}\u0000${canonicalize(uniqueSorted(adapter.where ?? ['world']))}`;
	} catch {
		return null;
	}
};

/** `where` as written: a list of `'world'` or places of the territory table. */
const isAdapterWhere = (where: unknown, table: TerritoryTable): boolean =>
	Array.isArray(where) &&
	where.every(
		(place, index) =>
			index in where &&
			typeof place === 'string' &&
			(place === 'world' || Object.hasOwn(table.parents, place))
	);

const checkAdapterOptions = function checkAdapterOptions(
	adapter: AdapterConfig,
	pathPrefix: string,
	issues: Issues
): boolean {
	if (adapter.kind === 'iab-tcf') {
		const optionIssues = validateIabTcfOptions(adapter.options);
		if (optionIssues.length > 0) {
			for (const issue of optionIssues) {
				const path =
					issue.field === ''
						? `${pathPrefix}.options`
						: `${pathPrefix}.options.${issue.field}`;
				issues.error('invalid-adapter-options', path, [
					{ field: issue.field || 'options', reason: issue.reason },
				]);
			}
			return true;
		}
	}
	if (
		adapter.options !== undefined &&
		!canCanonicalizeOptions(adapter.options)
	) {
		issues.error('invalid-adapter-options', `${pathPrefix}.options`, [
			{ field: 'options', reason: 'options must be valid JSON' },
		]);
		return true;
	}
	return false;
};

const checkAdapterEntry = function checkAdapterEntry(
	adapter: AdapterConfig,
	pathPrefix: string,
	table: TerritoryTable,
	issues: Issues,
	overridden?: ReadonlySet<string>
): boolean {
	if (adapter.where !== undefined && !isAdapterWhere(adapter.where, table)) {
		issues.error('invalid-adapter-options', `${pathPrefix}.where`, [
			{
				field: 'where',
				reason: "must be a list of 'world' or places of the territory table",
			},
		]);
		return true;
	}
	const key = adapterMergeKey(adapter);
	const isOverridden =
		overridden !== undefined && key !== null && overridden.has(key);
	if (isOverridden) {
		if (
			adapter.options !== undefined &&
			!canCanonicalizeOptions(adapter.options)
		) {
			issues.error('invalid-adapter-options', `${pathPrefix}.options`, [
				{ field: 'options', reason: 'options must be valid JSON' },
			]);
			return true;
		}
		return false;
	}
	if (!ADAPTER_KINDS.includes(adapter.kind)) {
		issues.error('adapter-unrepresentable', pathPrefix, [adapter.kind]);
		return true;
	}
	if (adapter.version !== '1') {
		issues.error('adapter-unrepresentable', pathPrefix, [adapter.version]);
		return true;
	}
	if (adapter.disabled !== undefined && adapter.disabled !== true) {
		issues.error('invalid-adapter-options', `${pathPrefix}.disabled`, [
			{ field: 'disabled', reason: 'must be true when set' },
		]);
		return true;
	}
	if (adapter.disabled === true) {
		if (adapter.options !== undefined) {
			issues.error('invalid-adapter-options', `${pathPrefix}.options`, [
				{
					field: 'options',
					reason: 'disabled adapter entry must not carry options',
				},
			]);
			return true;
		}
		return false;
	}
	return checkAdapterOptions(adapter, pathPrefix, issues);
};

const checkAdapterList = function checkAdapterList(
	adapters: readonly AdapterConfig[] | undefined,
	prefix: string,
	table: TerritoryTable,
	issues: Issues,
	overridden?: ReadonlySet<string>
): boolean {
	if (adapters === undefined) {
		return false;
	}
	if (!Array.isArray(adapters)) {
		issues.error('invalid-adapter-options', prefix, [
			{ field: 'adapters', reason: 'must be a list' },
		]);
		return true;
	}
	let failed = false;
	for (let index = 0; index < adapters.length; index += 1) {
		const pathPrefix = `${prefix}.${index}`;
		const adapter = index in adapters ? adapters[index] : undefined;
		if (
			adapter === undefined ||
			adapter === null ||
			typeof adapter !== 'object'
		) {
			issues.error('invalid-adapter-options', pathPrefix, [
				{ field: 'options', reason: 'adapter entry must be an object' },
			]);
			failed = true;
			continue;
		}
		if (checkAdapterEntry(adapter, pathPrefix, table, issues, overridden)) {
			failed = true;
		}
	}
	return failed;
};

/** Validates raw adapter entries before canonicalization, using authored indices. */
const checkRawAdapters = function checkRawAdapters(
	input: CompileInput,
	issues: Issues
): boolean {
	const overridden = new Set<string>();
	const written: unknown = input.config.adapters;
	const dashboard: readonly unknown[] = Array.isArray(written) ? written : [];
	for (const entry of dashboard) {
		if (entry !== null && typeof entry === 'object') {
			const key = adapterMergeKey(entry as AdapterConfig);
			if (key !== null) {
				overridden.add(key);
			}
		}
	}
	const configFailed = checkAdapterList(
		input.config.adapters,
		'adapters',
		input.territories,
		issues
	);
	const codeFailed = checkAdapterList(
		input.codeConfig?.adapters,
		'codeConfig.adapters',
		input.territories,
		issues,
		overridden
	);
	return configFailed || codeFailed;
};

// ---------------------------------------------------------------------------
// Operations and warnings

/** Option facts split by trust: `enforced` when the helper version sets the option (D3). */
const optionLayers = function optionLayers(
	service: Service,
	entry: CatalogueEntry | undefined,
	helper: string | undefined
): { enforced: Facts; declared: Facts } {
	const enforced: Facts[] = [];
	const declared: Facts[] = [];
	for (const name of Object.keys(service.options ?? {}).sort(compareStrings)) {
		const option = entry?.options?.[name];
		const facts = option?.values[String(service.options?.[name])];
		if (option === undefined || facts === undefined) {
			continue;
		}
		const isEnforced =
			helper !== undefined && (option.enforcedBy ?? []).includes(helper);
		(isEnforced ? enforced : declared).push(facts);
	}
	return {
		declared: layerFacts(...declared),
		enforced: layerFacts(...enforced),
	};
};

const serviceOperations = function serviceOperations(
	service: Service,
	entry: CatalogueEntry | undefined,
	helper: string | undefined
): CompiledOperation[] {
	const options = optionLayers(service, entry, helper);
	const shared = {
		declaredOptions: options.declared,
		enforcedOptions: options.enforced,
		service: service.id,
		serviceFacts: service.facts ?? {},
		vendor: service.vendor,
	};
	// A catalogue operation keeps the catalogue purpose; only an active,
	// basis-valid purpose attestation moves it at resolve (D3, §3).
	const base: CompiledOperation = {
		...shared,
		alsoServes: uniqueSorted([
			...(entry?.alsoServes ?? []),
			...(service.alsoServes ?? []),
		]),
		catalogue: entry?.facts ?? {},
		custom: entry === undefined,
		key: service.id,
		operation: null,
		operationFacts: {},
		purpose: entry?.purpose ?? service.purpose,
	};
	const declared = (service.operations ?? []).map((op): CompiledOperation => {
		const known = entry?.operations?.[op.id];
		return {
			...shared,
			alsoServes: op.alsoServes ?? [],
			catalogue:
				known === undefined ? {} : layerFacts(entry?.facts, known.facts),
			custom: known === undefined,
			key: `${service.id}/${op.id}`,
			operation: op.id,
			operationFacts: op.facts ?? {},
			purpose:
				known === undefined
					? op.purpose
					: (known.purpose ?? entry?.purpose ?? op.purpose),
		};
	});
	return [base, ...declared];
};

export const compileOperations = function compileOperations(
	config: ProjectConfig,
	catalogue: Catalogue,
	code: RegisteredCodeConfig | undefined
): CompiledOperation[] {
	const out = config.services.flatMap((service) =>
		serviceOperations(
			service,
			service.catalogue === undefined
				? undefined
				: catalogue.entries[service.catalogue],
			code?.helpers?.[service.id]?.version
		)
	);
	// Identical declarations are one operation (different ones are a `service-conflict`).
	const seen = new Set<string>();
	const unique = out.filter((o) => {
		if (seen.has(o.key)) {
			return false;
		}
		seen.add(o.key);
		return true;
	});
	return sortBy(unique, (o) => o.key);
};

const declaredSource = function declaredSource(
	op: CompiledOperation,
	fact: string
): string {
	const base = `services.${op.service}`;
	if (fact in op.operationFacts) {
		return `${base}.operations.${op.operation}.facts.${fact}`;
	}
	if (fact in op.serviceFacts) {
		return `${base}.facts.${fact}`;
	}
	return `${base}.options`;
};

/** Fact names a `when` reads (purpose clauses excluded). */
const factsRead = (when: readonly { fact: string }[]): string[] =>
	when.map((clause) => clause.fact).filter((fact) => fact !== 'purpose');

/**
 * Rows whose outcome would loosen if every declared value were trusted,
 * and the facts they read (D3). Today's outcome reads the trusted layer and
 * the cumulative untrusted overlays; the promoted one moves every declared
 * value into the trusted layer and keeps only the purpose defaults.
 */
const looseningFacts = function looseningFacts(
	packs: readonly CompiledPack[],
	op: CompiledOperation,
	trusted: Facts,
	declared: Facts,
	purposeDefaults: PurposeDefaults
): Set<string> {
	const promoted = layerFacts(trusted, declared);
	const out = new Set<string>();
	for (const q of PURPOSES) {
		const defaults = purposeDefaults[q] ?? {};
		const overlays = cumulativeOverlays(
			defaults,
			op.declaredOptions,
			op.serviceFacts,
			op.operationFacts
		);
		for (const pack of packs) {
			for (const i of pack.interpretations) {
				const counted = (t: string) =>
					t === 'true' || (t === 'unknown' && i.onUnknown !== 'ignore');
				const now = evalInterpretation(i.when, trusted, overlays, q);
				const then = evalInterpretation(i.when, promoted, [defaults], q);
				if (counted(now) && !counted(then)) {
					factsRead(i.when).forEach((f) => out.add(f));
				}
			}
			for (const rule of pack.rules) {
				for (const e of rule.exceptions) {
					if (
						!evalException(e.when, trusted, q).matches &&
						evalException(e.when, promoted, q).matches
					) {
						factsRead(e.when).forEach((f) => out.add(f));
					}
				}
				const categories = declared.dataCategories;
				const stopsRaise =
					categories !== undefined &&
					trusted.dataCategories === undefined &&
					rule.raises.some(
						(r) =>
							r.dataCategories !== undefined &&
							!categories.some((c) => r.dataCategories?.includes(c))
					);
				if (stopsRaise) {
					out.add('dataCategories');
				}
			}
		}
	}
	return out;
};

/** A facts attestation whose basis differs from the current catalogue values. */
const isSuspended = function isSuspended(
	attestation: FactsAttestation,
	services: ReadonlyMap<Id, Service>,
	catalogue: Catalogue
): boolean {
	if (attestation.basis === undefined || attestation.service === '*') {
		return false;
	}
	const entry =
		catalogue.entries[services.get(attestation.service)?.catalogue ?? ''];
	return (
		entry !== undefined &&
		attestation.basis !== attestationBasis(entry, attestation)
	);
};

/**
 * D3: a declared value that would loosen if it were trusted is ignored;
 * report it. A declared value counts when it differs from the trusted one
 * or from an earlier declared layer it overrides.
 */
const warnUntrusted = function warnUntrusted(
	operations: readonly CompiledOperation[],
	compiled: Map<Id, CompiledPack>,
	config: ProjectConfig,
	purposeDefaults: PurposeDefaults,
	catalogue: Catalogue,
	issues: Issues
): void {
	const packs = [...compiled.values()];
	const services = new Map(config.services.map((s) => [s.id, s]));
	for (const op of operations) {
		const attested = config.attestations.filter(
			(a): a is FactsAttestation =>
				a.kind === 'facts' &&
				a.service === op.service &&
				(a.operation === undefined || a.operation === op.operation) &&
				!isSuspended(a, services, catalogue)
		);
		const trusted = layerFacts(
			op.catalogue,
			op.enforcedOptions,
			...attested.map((a) => a.facts)
		);
		const layers = [op.declaredOptions, op.serviceFacts, op.operationFacts];
		const all = layerFacts(...layers);
		const differing: Record<string, unknown> = {};
		for (const [fact, value] of Object.entries(all)) {
			const seen = [trusted, ...layers]
				.map((layer) => (layer as Record<string, unknown>)[fact])
				.filter((v) => v !== undefined)
				.map((v) => canonicalize(v));
			const current = (trusted as Record<string, unknown>)[fact];
			if (current === undefined || new Set(seen).size > 1) {
				differing[fact] = value;
			}
		}
		const loosening = looseningFacts(
			packs,
			op,
			trusted,
			differing as Facts,
			purposeDefaults
		);
		for (const fact of Object.keys(differing).sort(compareStrings)) {
			if (loosening.has(fact)) {
				issues.warn('untrusted-loosening-ignored', declaredSource(op, fact), [
					{ fact, operation: op.key, value: differing[fact] },
				]);
			}
		}
	}
};

const warnSuspended = function warnSuspended(
	config: ProjectConfig,
	catalogue: Catalogue,
	issues: Issues
): void {
	const services = new Map(config.services.map((s) => [s.id, s]));
	config.attestations.forEach((attestation, i) => {
		if (
			attestation.kind === 'facts' &&
			isSuspended(attestation, services, catalogue)
		) {
			issues.warn('attestation-suspended', `attestations.${i}`);
		}
	});
};

// ---------------------------------------------------------------------------
// Pre-resolution

/** Release age cells: below the first bound, between bounds, above the last. */
export const ageCells = function ageCells(
	bounds: readonly number[]
): AgeInput[] {
	const sorted = uniqueSorted(bounds.map(String))
		.map(Number)
		.sort((a, b) => a - b);
	if (sorted.length === 0) {
		return [{}, 'unknown'];
	}
	// below ≥ 1 (§2 AgeRange): a zero bound has no cell beneath it.
	const first = sorted[0] ?? 0;
	const cells: AgeInput[] = first > 0 ? [{ below: first }] : [];
	sorted.forEach((bound, i) => {
		const next = sorted[i + 1];
		cells.push(
			next === undefined ? { atLeast: bound } : { atLeast: bound, below: next }
		);
	});
	cells.push('unknown');
	return cells;
};

/**
 * Every instant an outcome can change at: interval boundaries of coverage,
 * packs, rows and attestations, plus `extra` (the release's publication).
 */
export const artifactBoundaries = function artifactBoundaries(
	artifact: Artifact,
	extra: readonly Instant[] = []
): Instant[] {
	const out = new Set<Instant>(extra);
	const add = (interval: { from: Instant; until?: Instant } | undefined) => {
		if (interval) {
			out.add(interval.from);
			if (interval.until) {
				out.add(interval.until);
			}
		}
	};
	for (const entries of Object.values(artifact.coverage)) {
		for (const entry of entries) {
			add(entry.effective);
		}
	}
	for (const pack of Object.values(artifact.packs)) {
		add(pack.effective);
		for (const { row } of rowsOf(pack)) {
			add(row.effective);
		}
	}
	for (const attestation of artifact.config.attestations) {
		add(attestation.effective);
	}
	return [...out].sort(compareInstants);
};

interface PreResolveFailure {
	code: CompileErrorCode;
	/** Identifies one failure across cases: its code and the rows or message. */
	key: string;
	place: Territory | null;
	atIndex: number;
	ageIndex: number;
	case: Record<string, unknown>;
}

/**
 * Orders failing cases so the smallest comes first: the earliest instant,
 * then the least specific place (no place first, then fewest containing
 * territories, then code-unit order), then the first age cell.
 */
const compareCases = function compareCases(
	artifact: Artifact,
	a: PreResolveFailure,
	b: PreResolveFailure
): number {
	if (a.atIndex !== b.atIndex) {
		return a.atIndex - b.atIndex;
	}
	if (a.place !== b.place) {
		if (a.place === null || b.place === null) {
			return a.place === null ? -1 : 1;
		}
		const depth = (t: Territory) => ancestors(artifact.territories, t).length;
		return depth(a.place) - depth(b.place) || compareStrings(a.place, b.place);
	}
	return a.ageIndex - b.ageIndex;
};

/**
 * One issue per code and place, carrying the smallest case of each
 * distinct failure there.
 */
const reportFailures = function reportFailures(
	artifact: Artifact,
	failures: readonly PreResolveFailure[],
	issues: Issues
): void {
	const smallest = new Map<string, PreResolveFailure>();
	for (const failure of failures) {
		const best = smallest.get(failure.key);
		if (best === undefined || compareCases(artifact, failure, best) < 0) {
			smallest.set(failure.key, failure);
		}
	}
	const grouped = new Map<string, PreResolveFailure[]>();
	for (const failure of [...smallest.values()].sort((a, b) =>
		compareCases(artifact, a, b)
	)) {
		const key = `${failure.code}\u0000${failure.place ?? 'null'}`;
		grouped.set(key, [...(grouped.get(key) ?? []), failure]);
	}
	for (const group of grouped.values()) {
		const [first] = group;
		if (first) {
			issues.error(
				first.code,
				`place.${first.place ?? 'null'}`,
				group.map((f) => f.case)
			);
		}
	}
};

/** Pure group territories: territories that have members in the table and no coverage entry of their own. */
const pureGroupTerritories = function pureGroupTerritories(
	artifact: Artifact
): Set<Territory> {
	const groups = new Set<Territory>();
	for (const [child, parents] of Object.entries(artifact.territories.parents)) {
		for (const parent of parents) {
			if (parent !== child && (artifact.coverage[parent]?.length ?? 0) === 0) {
				groups.add(parent);
			}
		}
	}
	return groups;
};

/** Whether the policy has a consent requirement on an optional purpose of an operation the site runs. */
const hasSiteConsentRequirement = function hasSiteConsentRequirement(
	policy: ReturnType<typeof resolveDetailed>['policy']
): boolean {
	const siteOps = new Set(
		policy.operations.filter((o) => !o.synthetic).map((o) => o.key)
	);
	return policy.constraints.some(
		(c) =>
			siteOps.has(c.operation) &&
			c.requirement === 'consent' &&
			c.purpose !== 'necessary'
	);
};

const recordTcfPlace = function recordTcfPlace(
	policy: ReturnType<typeof resolveDetailed>['policy'],
	place: Territory | null,
	pureGroups: ReadonlySet<Territory>,
	tcfPlaces: Set<Territory | null>,
	tcfWithConsent: Set<Territory | null>
): void {
	if (
		!policy.adapters?.some((a) => a.kind === 'iab-tcf') ||
		(place !== null && pureGroups.has(place))
	) {
		return;
	}
	tcfPlaces.add(place);
	if (hasSiteConsentRequirement(policy)) {
		tcfWithConsent.add(place);
	}
};

const reportNoConsentTcf = function reportNoConsentTcf(
	tcfPlaces: ReadonlySet<Territory | null>,
	tcfWithConsent: ReadonlySet<Territory | null>,
	issues: Issues
): void {
	const noConsent = [...tcfPlaces]
		.filter((place) => !tcfWithConsent.has(place))
		.sort((a, b) => {
			if (a === b) {
				return 0;
			}
			if (a === null) {
				return -1;
			}
			if (b === null) {
				return 1;
			}
			return compareStrings(a, b);
		});
	if (noConsent.length > 0) {
		issues.warn(
			'adapter-no-consent-purpose',
			'adapters.iab-tcf',
			noConsent.map((place) => ({ place }))
		);
	}
};

/**
 * Pre-resolves every coverage territory × date boundary × age cell ×
 * deadline fixture and reports each distinct failure once, shrunk to its
 * smallest case (§3).
 */
const preResolve = function preResolve(
	artifact: Artifact,
	release: Release,
	issues: Issues
): void {
	const adapterPlaces = (artifact.config.adapters ?? [])
		.flatMap((a) => a.where ?? [])
		.filter((t): t is Territory => t !== 'world');
	const presentationPlaces = (artifact.config.presentation ?? [])
		.flatMap((p) => p.where ?? [])
		.filter((t): t is Territory => t !== 'world');
	const wordingPlaces = (artifact.config.wordingOverrides ?? [])
		.flatMap((w) => w.where ?? [])
		.filter((t): t is Territory => t !== 'world');
	const places: (Territory | null)[] = [
		null,
		...uniqueSorted([
			...Object.keys(artifact.coverage),
			...Object.keys(artifact.territories.parents),
			...adapterPlaces,
			...presentationPlaces,
			...wordingPlaces,
		]),
	];
	const pureGroups = pureGroupTerritories(artifact);
	const cells = ageCells(artifact.ageBounds);
	const failures: PreResolveFailure[] = [];
	const tcfPlaces = new Set<Territory | null>();
	const tcfWithConsent = new Set<Territory | null>();
	const instants = artifactBoundaries(artifact, [release.publishedAt]);
	for (const [atIndex, at] of instants.entries()) {
		for (const place of places) {
			for (const [ageIndex, age] of cells.entries()) {
				const where = { age, at, place };
				const fail = (
					code: CompileErrorCode,
					key: string,
					extra: Record<string, unknown> = {}
				) =>
					failures.push({
						ageIndex,
						atIndex,
						case: { ...where, ...extra },
						code,
						key: `${code}\u0000${key}`,
						place,
					});
				try {
					const { conflicts, policy } = resolveDetailed(artifact, where);
					for (const conflict of conflicts) {
						fail(conflict.code, canonicalize(conflict.rows), {
							rows: conflict.rows,
						});
					}
					recordTcfPlace(policy, place, pureGroups, tcfPlaces, tcfWithConsent);
					const { recordRetentionMax: max, recordRetentionMin: min } =
						policy.settings;
					for (const t of max && min ? DEADLINE_FIXTURES : []) {
						const late = pickExact(t, min ?? [], 'latest');
						const early = pickExact(t, max ?? [], 'earliest');
						if (
							late !== null &&
							early !== null &&
							compareExact(late, early) > 0
						) {
							fail('deadline-inverted', canonicalize({ max, min }), {
								fixture: t,
							});
						}
					}
				} catch (error) {
					const message =
						error instanceof Error ? error.message : String(error);
					fail('preresolve-failed', message, { message });
				}
			}
		}
	}
	reportFailures(artifact, failures, issues);
	reportNoConsentTcf(tcfPlaces, tcfWithConsent, issues);
};

// ---------------------------------------------------------------------------
// Default adapters (§3 compile)

const GPP_ACTIVITIES: readonly Activity[] = [
	'sale',
	'share',
	'targeted-ads',
	'sensitive-use',
];

/**
 * With no `adapters` key in the merged config: Google Consent Mode when a
 * declared service's catalogue entry maps GCM types, and GPP when a site
 * operation resolves sale, share, targeted-ads or sensitive-use in a
 * covered US territory at any boundary instant.
 */
const defaultAdapters = function defaultAdapters(
	artifact: Artifact,
	release: Release
): AdapterConfig[] {
	const out: AdapterConfig[] = [];
	const gcm = artifact.config.services.some((service) => {
		const entry = artifact.catalogue.entries[service.catalogue ?? ''];
		return Object.keys(entry?.frameworks?.gcm ?? {}).length > 0;
	});
	if (gcm) {
		out.push({ kind: 'google-consent-mode', version: '1' });
	}
	const usPlaces = Object.keys(artifact.coverage)
		.filter((t) => contains(artifact.territories, 'US', t))
		.sort(compareStrings);
	const instants = artifactBoundaries(artifact, [release.publishedAt]);
	const gpp = usPlaces.some((place) =>
		instants.some((at) =>
			resolveDetailed(artifact, {
				age: 'unknown',
				at,
				place,
			}).policy.operations.some(
				(op) =>
					!op.synthetic &&
					Object.values(op.activitiesByPack).some((acts) =>
						acts.some((a) => GPP_ACTIVITIES.includes(a))
					)
			)
		)
	);
	if (gpp) {
		out.push({ kind: 'iab-gpp', version: '1' });
	}
	return out;
};

// ---------------------------------------------------------------------------
// Entry

export const compile = function compile(input: CompileInput): CompileResult {
	const issues = new Issues();
	const adapterFailed = checkRawAdapters(input, issues);
	const restored = restoreHolds(input, issues);
	// Unordered sets in the catalogue and purpose defaults are sorted before
	// anything reads or hashes them (§2 Hash).
	const inputs = {
		...restored,
		catalogue: canonicalCatalogue(restored.catalogue),
		purposeDefaults: canonicalPurposeDefaults(restored.purposeDefaults),
	};
	const config = mergeConfig(
		adapterFailed
			? {
					...input,
					codeConfig:
						input.codeConfig === undefined
							? undefined
							: { ...input.codeConfig, adapters: undefined },
					config: { ...input.config, adapters: undefined },
				}
			: input,
		issues
	);
	checkServices(config, inputs.catalogue, issues);
	const expansion = expandPacks(inputs.packs, issues);
	const releasePacks = new Set(
		[...input.release.packs.map((p) => p.id), ...inputs.heldPacks].filter(
			(id) => !inputs.droppedPacks.has(id)
		)
	);
	for (const id of releasePacks) {
		if (!expansion.compiled.has(id)) {
			issues.error('preresolve-failed', `release.packs.${id}`, [
				{ missingPack: id },
			]);
		}
	}
	checkRows(expansion.compiled, input.release.ageBounds, issues);
	checkGpc(expansion.compiled, issues);
	checkReplacementOverlap(expansion, input.territories, issues);
	// Validated with the packs the holds restored (D11).
	checkCoverage(
		inputs.coverage,
		releasePacks,
		expansion.compiled,
		input.territories,
		issues
	);
	checkAttestations(config, expansion.compiled, issues);
	checkPeriods(config, expansion.compiled, issues);
	checkTighten(config.tighten, issues);

	const operations = compileOperations(
		config,
		inputs.catalogue,
		input.codeConfig
	);
	warnUntrusted(
		operations,
		expansion.compiled,
		config,
		inputs.purposeDefaults,
		inputs.catalogue,
		issues
	);
	warnSuspended(config, inputs.catalogue, issues);

	if (issues.errors.length > 0) {
		return { errors: issues.errors, ok: false, warnings: issues.warnings };
	}

	const packs: Record<Id, CompiledPack> = {};
	for (const id of [...expansion.compiled.keys()].sort(compareStrings)) {
		const pack = expansion.compiled.get(id);
		if (pack && (releasePacks.has(id) || pack.kind === 'template')) {
			packs[id] = pack;
		}
	}
	const coverage = Object.fromEntries(
		Object.entries(inputs.coverage).map(([territory, entries]) => [
			territory,
			[...entries]
				.map((entry) => ({ ...entry, packs: uniqueSorted(entry.packs) }))
				.sort((a, b) => compareInstants(a.effective.from, b.effective.from)),
		])
	);
	const body: Omit<Artifact, 'digest'> = {
		ageBounds: [...input.release.ageBounds].sort((a, b) => a - b),
		catalogue: inputs.catalogue,
		codeConfig:
			input.codeConfig === undefined
				? null
				: canonicalCodeConfig(input.codeConfig),
		config,
		coverage,
		engine: ENGINE_VERSION,
		operations,
		packs,
		purposeDefaults: inputs.purposeDefaults,
		release: input.release.hash,
		territories: canonicalTerritories(input.territories),
	};
	if (config.adapters === undefined && issues.errors.length === 0) {
		body.config = {
			...config,
			adapters: defaultAdapters({ ...body, digest: '' }, input.release),
		};
	}
	const artifact: Artifact = { ...body, digest: digest('artifact', body) };
	if (issues.errors.length === 0 && input.preResolve !== false) {
		preResolve(artifact, input.release, issues);
	}
	if (issues.errors.length > 0) {
		return { errors: issues.errors, ok: false, warnings: issues.warnings };
	}
	return { artifact, ok: true, warnings: issues.warnings };
};
