/**
 * resolve(artifact, place, age, at) (spec §3). Pure: no clock, no locale.
 * The output hash excludes `at` and `explain`.
 */

import { ancestors, containmentDistance, contains } from './artifact';
import type {
	Artifact,
	CatalogueEntry,
	CompiledOperation,
	CompiledPack,
	CompiledRule,
} from './artifact';
import { digest } from './digest';
import {
	cumulativeOverlays,
	DECLARED_LAYERS,
	evalException,
	evalInterpretation,
	layerFacts,
	raiseSelects,
} from './facts';
import type { Truth } from './facts';
import { purposeGranularity } from './gate';
import {
	canonicalAppearance,
	canonicalFacts,
	canonicalWordingMap,
} from './internal/canonical';
import { activeAt } from './internal/interval';
import { compareStrings, sortBy, uniqueSorted } from './internal/order';
import { activePacks } from './internal/packs';
import { compareInstants } from './period';
import { mergeSettings, mostSpecificCandidates } from './settings';
import type { SettingContribution } from './settings';
import type {
	Activity,
	AgeInput,
	AgeRange,
	Appearance,
	Constraint,
	Container,
	CoverageStatus,
	PolicySettings,
	EdgeStyle,
	ExplainFact,
	Explanation,
	Facts,
	FactsAttestation,
	Hash,
	Id,
	Instant,
	NoticeVersion,
	OperationKey,
	OptionalPurpose,
	Purpose,
	Raise,
	ResolvedAdapter,
	ResolvedSettings,
	ResolvedOperation,
	ResolvedPolicy,
	ResolvedRight,
	RightTarget,
	SignalBinding,
	Territory,
	Tighten,
	WordingMap,
} from './types';
import {
	ACTIVITIES,
	ADAPTER_KINDS,
	DEFAULT_CONTAINER,
	DEFAULT_EDGE_STYLE,
	isSyntheticKey,
	PURPOSES,
	syntheticKey,
} from './vocabulary';
import {
	noticeVersion,
	SETTINGS_LINK_NOTICE,
	templateSetHash,
} from './wording';
import type { WordingTemplateSet } from './wording';

export interface ResolveInput {
	place: Territory | null;
	age: AgeInput;
	at: Instant;
	explain?: boolean;
	/**
	 * The template set compiled for this artifact and place. Notice versions
	 * hash its notice slots; without one they cover the operations only.
	 */
	templateSet?: WordingTemplateSet | null;
}

export interface CoverageLookup {
	coverage: CoverageStatus;
	/** Packs before not-covered attestations and the effective filter. */
	packs: readonly Id[];
	/** The active entry is partial, so the fallback pack joins it. */
	partial?: true;
}

const packOfKind = function packOfKind(
	artifact: Artifact,
	kind: 'fallback' | 'unknown'
): Id[] {
	return Object.values(artifact.packs)
		.filter((pack) => pack.kind === kind)
		.map((pack) => pack.id);
};

/** The latest entry for a territory starting at or before `at`. */
const latestEntry = function latestEntry(
	artifact: Artifact,
	territory: Territory,
	at: Instant
) {
	const entries = (artifact.coverage[territory] ?? []).filter(
		(entry) => compareInstants(entry.effective.from, at) <= 0
	);
	let [latest] = entries;
	for (const entry of entries) {
		if (
			latest &&
			compareInstants(entry.effective.from, latest.effective.from) > 0
		) {
			latest = entry;
		}
	}
	return latest;
};

/**
 * The compiled packs of `ids` in force at `at`, deduplicated and sorted by id,
 * as `resolve` applies them: drops packs covered by an active `not-covered`
 * attestation at `at`, omits ids absent from the artifact, and drops packs
 * whose `effective` window does not include `at`.
 */
export { activePacks };

/** D6 coverage lookup. */
export const lookupCoverage = function lookupCoverage(
	artifact: Artifact,
	place: Territory | null,
	at: Instant
): CoverageLookup {
	const fallback = packOfKind(artifact, 'fallback');
	if (place === null) {
		return {
			coverage: { status: 'unknown', territory: null },
			packs: packOfKind(artifact, 'unknown'),
		};
	}
	for (const { territory } of ancestors(artifact.territories, place)) {
		const entry = latestEntry(artifact, territory, at);
		if (entry === undefined) {
			continue;
		}
		if (activeAt(entry.effective, at)) {
			const active: CoverageLookup = {
				coverage: { entry: entry.effective, status: 'active', territory },
				packs: [...entry.packs, ...(entry.partial ? fallback : [])],
			};
			if (entry.partial) {
				active.partial = true;
			}
			return active;
		}
		const ancestorPacks: Id[] = [];
		for (const parent of ancestors(artifact.territories, territory).slice(1)) {
			const parentEntry = latestEntry(artifact, parent.territory, at);
			if (parentEntry && activeAt(parentEntry.effective, at)) {
				ancestorPacks.push(...parentEntry.packs);
				break;
			}
		}
		return {
			coverage: { entry: entry.effective, status: 'expired', territory },
			packs: [...fallback, ...entry.packs, ...ancestorPacks],
		};
	}
	return { coverage: { status: 'fallback', territory: null }, packs: fallback };
};

/**
 * The pack kinds `fallback.mode: 'none'` reaches at a place (§3, D25): the
 * fallback pack where no coverage entry exists; with `unknownLocation:
 * 'same'` also the unknown pack and the fallback pack joined to a partial
 * entry; never the fallback pack joined to an expired entry.
 */
const fallbackNoneKinds = function fallbackNoneKinds(
	artifact: Artifact,
	lookup: CoverageLookup
): ReadonlySet<CompiledPack['kind']> {
	const { fallback } = artifact.config;
	if (fallback?.mode !== 'none') {
		return new Set();
	}
	const same = fallback.unknownLocation === 'same';
	const { status } = lookup.coverage;
	if (status === 'fallback') {
		return new Set(['fallback']);
	}
	if (same && status === 'unknown') {
		return new Set(['unknown']);
	}
	if (same && status === 'active' && lookup.partial === true) {
		return new Set(['fallback']);
	}
	return new Set();
};

// ---------------------------------------------------------------------------
// Age (D24)

const lower = (range: AgeRange): number => range.atLeast ?? 0;
const upper = (range: AgeRange): number =>
	range.below ?? Number.POSITIVE_INFINITY;

/** Half-open ranges share at least one whole year. */
export const agesOverlap = function agesOverlap(
	a: AgeRange,
	b: AgeRange
): boolean {
	return lower(a) < upper(b) && lower(b) < upper(a);
};

const raiseAgeHolds = function raiseAgeHolds(
	raise: Raise,
	age: AgeInput
): boolean {
	if (raise.ages === undefined) {
		return true;
	}
	if (age === 'unknown') {
		return raise.onUnknownAge === 'match';
	}
	return agesOverlap(age, raise.ages);
};

// ---------------------------------------------------------------------------
// Attestations and facts (D3)

const FACT_KEYS = (facts: Facts | undefined): string[] =>
	Object.keys(facts ?? {}).sort(compareStrings);

/**
 * The basis an attestation must carry on a catalogue-backed service (§2):
 * the catalogue values at the attested fact paths across its target (the
 * named operation, else every operation of the entry), plus, when the
 * attestation sets `purpose`, the catalogue purpose of the operation it moves
 * (the named operation, else the base operation). A path the catalogue does
 * not set reads `null`; a named operation the catalogue lacks has purpose
 * `null`.
 */
export const attestationBasis = function attestationBasis(
	entry: CatalogueEntry,
	attestation: Pick<FactsAttestation, 'facts' | 'operation' | 'purpose'>
): Hash {
	const named = attestation.operation;
	const targets: (Id | null)[] =
		named === undefined
			? [null, ...Object.keys(entry.operations ?? {}).sort(compareStrings)]
			: [named];
	const operations = targets.map((operation) => {
		const known =
			operation === null ? undefined : entry.operations?.[operation];
		let catalogued: Facts = {};
		if (operation === null) {
			catalogued = entry.facts ?? {};
		} else if (known !== undefined) {
			catalogued = layerFacts(entry.facts, known.facts);
		}
		// Set-valued facts hash in canonical order (§2 Hash).
		catalogued = canonicalFacts(catalogued) ?? {};
		const facts: Record<string, unknown> = {};
		for (const key of FACT_KEYS(attestation.facts)) {
			facts[key] = (catalogued as Record<string, unknown>)[key] ?? null;
		}
		return { facts, operation };
	});
	const known = named === undefined ? undefined : entry.operations?.[named];
	let purpose: Purpose | null = null;
	if (attestation.purpose === undefined) {
		purpose = null;
	} else if (named === undefined) {
		({ purpose } = entry);
	} else if (known !== undefined) {
		purpose = known.purpose ?? entry.purpose;
	}
	return digest('attestation-basis', { operations, purpose });
};

const byAttestationOrder = (a: FactsAttestation, b: FactsAttestation): number =>
	compareInstants(a.effective.from, b.effective.from) ||
	compareInstants(a.approvedAt, b.approvedAt) ||
	compareStrings(a.note, b.note);

interface OperationAttestations {
	site: FactsAttestation[];
	service: FactsAttestation[];
	operation: FactsAttestation[];
}

const attestationsFor = function attestationsFor(
	artifact: Artifact,
	op: CompiledOperation,
	at: Instant
): OperationAttestations {
	const out: OperationAttestations = { operation: [], service: [], site: [] };
	const entry =
		artifact.catalogue.entries[
			artifact.config.services.find((s) => s.id === op.service)?.catalogue ?? ''
		];
	for (const attestation of artifact.config.attestations) {
		if (attestation.kind !== 'facts' || !activeAt(attestation.effective, at)) {
			continue;
		}
		if (attestation.service === '*') {
			out.site.push(attestation);
			continue;
		}
		if (attestation.service !== op.service) {
			continue;
		}
		if (
			attestation.operation !== undefined &&
			attestation.operation !== op.operation
		) {
			continue;
		}
		if (
			entry !== undefined &&
			attestation.basis !== attestationBasis(entry, attestation)
		) {
			// attestation-suspended: ignored until re-approved.
			continue;
		}
		(attestation.operation === undefined ? out.service : out.operation).push(
			attestation
		);
	}
	out.site.sort(byAttestationOrder);
	out.service.sort(byAttestationOrder);
	out.operation.sort(byAttestationOrder);
	return out;
};

interface OperationContext {
	key: OperationKey;
	compiled: CompiledOperation | null;
	synthetic: boolean;
	purposes: Purpose[];
	trusted: Facts;
	/** The cumulative untrusted overlays U_1..U_k for a purpose. */
	untrusted: (purpose: Purpose) => Facts[];
	explainFacts: (purpose: Purpose) => ExplainFact[];
}

const siteCategories = (atts: readonly FactsAttestation[]): Facts =>
	layerFacts(
		...atts.map((a) =>
			a.facts?.dataCategories === undefined
				? {}
				: { dataCategories: a.facts.dataCategories }
		)
	);

const factEntries = function factEntries(
	layers: readonly { facts: Facts; layer: ExplainFact['layer'] }[],
	trusted: boolean
): ExplainFact[] {
	const last = new Map<string, ExplainFact>();
	for (const { facts, layer } of layers) {
		for (const [fact, value] of Object.entries(facts)) {
			last.set(fact, { fact, layer, trusted, value });
		}
	}
	return sortBy([...last.values()], (entry) => entry.fact);
};

const operationContext = function operationContext(
	artifact: Artifact,
	op: CompiledOperation,
	at: Instant
): OperationContext {
	const atts = attestationsFor(artifact, op, at);
	const own = [...atts.service, ...atts.operation];
	// purposeAtt(o): only an attestation whose target is exactly o moves its purpose.
	const exact = op.operation === null ? atts.service : atts.operation;
	const attested = [...exact]
		.reverse()
		.find((a) => a.purpose !== undefined)?.purpose;
	const raw = [attested ?? op.purpose, ...op.alsoServes];
	const purposes = uniqueSorted(
		raw.map((q) =>
			q === 'necessary' && op.custom && attested !== 'necessary'
				? 'functionality'
				: q
		)
	);
	const trustedLayers = [
		{ facts: siteCategories(atts.site), layer: 'attestation' as const },
		{ facts: op.catalogue, layer: 'catalogue' as const },
		{ facts: op.enforcedOptions, layer: 'option' as const },
		...own.map((a) => ({
			facts: a.facts ?? {},
			layer: 'attestation' as const,
		})),
	];
	const trusted = layerFacts(...trustedLayers.map((l) => l.facts));
	const untrustedLayers = (q: Purpose) => [
		{ facts: artifact.purposeDefaults[q] ?? {}, layer: 'default' as const },
		...DECLARED_LAYERS.map((field) => ({
			facts: op[field],
			layer:
				field === 'declaredOptions'
					? ('option' as const)
					: ('declared' as const),
		})),
	];
	return {
		compiled: op,
		explainFacts: (q) => [
			...factEntries(trustedLayers, true),
			...factEntries(untrustedLayers(q), false),
		],
		key: op.key,
		purposes,
		synthetic: false,
		trusted,
		untrusted: (q) =>
			cumulativeOverlays(...untrustedLayers(q).map((l) => l.facts)),
	};
};

const syntheticContext = function syntheticContext(
	artifact: Artifact,
	purpose: Purpose,
	synthetic: boolean
): OperationContext {
	const defaults = artifact.purposeDefaults[purpose] ?? {};
	return {
		compiled: null,
		explainFacts: () =>
			factEntries([{ facts: defaults, layer: 'default' }], false),
		key: syntheticKey(purpose),
		purposes: [purpose],
		synthetic,
		trusted: {},
		untrusted: () => [defaults],
	};
};

// ---------------------------------------------------------------------------
// Tighten

const tightenApplies = function tightenApplies(
	artifact: Artifact,
	tighten: Tighten,
	place: Territory | null
): boolean {
	return tighten.where.some(
		(where) => containmentDistance(artifact.territories, place, where) !== null
	);
};

const tightenTargets = function tightenTargets(
	tighten: Tighten,
	key: OperationKey,
	purpose: Purpose
): boolean {
	if (
		tighten.operation !== undefined &&
		key !== tighten.operation &&
		!key.startsWith(`${tighten.operation}/`)
	) {
		return false;
	}
	return tighten.purpose === undefined || tighten.purpose === purpose;
};

// ---------------------------------------------------------------------------
// Rules

type ExplainOperation = Explanation['operations'][number];

interface Emitted {
	constraint: Constraint;
	kind: 'default' | 'exception' | 'raise' | 'tighten';
	row: Id;
}

interface PurposeResult {
	actsByPack: Map<Id, Set<Activity>>;
	acts: Set<Activity>;
	emitted: Emitted[];
	explain: ExplainOperation | null;
}

interface ResolveScope {
	artifact: Artifact;
	packs: readonly CompiledPack[];
	tightens: readonly { tighten: Tighten; index: number }[];
	age: AgeInput;
	at: Instant;
	explain: boolean;
	/** Pack kinds whose consent and notice rows `fallback.mode: 'none'` exempts. */
	fallbackNone: ReadonlySet<CompiledPack['kind']>;
}

const raiseHolds = function raiseHolds(
	raise: Raise,
	scope: ResolveScope,
	trusted: Facts,
	overlays: readonly Facts[]
): boolean {
	if (!raiseAgeHolds(raise, scope.age)) {
		return false;
	}
	return (
		raise.dataCategories === undefined ||
		raiseSelects(raise.dataCategories, trusted, overlays)
	);
};

const disabledExceptions = function disabledExceptions(
	scope: ResolveScope,
	key: OperationKey,
	purpose: Purpose,
	activity: Activity
): Set<Id> {
	const out = new Set<Id>();
	for (const { tighten } of scope.tightens) {
		if (
			tighten.disableExceptions !== undefined &&
			tightenTargets(tighten, key, purpose) &&
			(tighten.activity === undefined || tighten.activity === activity)
		) {
			for (const id of tighten.disableExceptions) {
				out.add(id);
			}
		}
	}
	return out;
};

const emitRule = function emitRule(
	scope: ResolveScope,
	pack: CompiledPack,
	rule: CompiledRule,
	ctx: OperationContext,
	purpose: Purpose,
	untrusted: readonly Facts[],
	unmatched: { row: Id; failing: number[] }[]
): Emitted[] {
	const disabled = disabledExceptions(scope, ctx.key, purpose, rule.activity);
	const exceptions = rule.exceptions.filter((e) => {
		if (!activeAt(e.effective, scope.at) || disabled.has(e.id)) {
			return false;
		}
		const result = evalException(e.when, ctx.trusted, purpose);
		if (!result.matches) {
			unmatched.push({ failing: result.failing, row: e.id });
		}
		return result.matches;
	});
	const raises = rule.raises.filter(
		(r) =>
			activeAt(r.effective, scope.at) &&
			raiseHolds(r, scope, ctx.trusted, untrusted)
	);
	const rows: {
		row: CompiledRule | (typeof exceptions)[number] | Raise;
		kind: Emitted['kind'];
	}[] = [
		...(exceptions.length > 0
			? exceptions.map((row) => ({ kind: 'exception' as const, row }))
			: [{ kind: 'default' as const, row: rule }]),
		...raises.map((row) => ({ kind: 'raise' as const, row })),
	];
	const noticeOnly =
		scope.artifact.config.fallback?.mode === 'notice-only' &&
		(pack.kind === 'fallback' || pack.kind === 'unknown');
	const none = scope.fallbackNone.has(pack.kind);
	return rows.map(({ row, kind }) => {
		let requirement = 'default' in row ? row.default : row.requirement;
		if (noticeOnly && requirement === 'consent') {
			requirement = 'notice';
		}
		if (none && (requirement === 'consent' || requirement === 'notice')) {
			requirement = 'exempt';
		}
		return {
			constraint: {
				activity: rule.activity,
				grantBy: row.grantBy ?? rule.grantBy ?? 'person',
				operation: ctx.key,
				pack: pack.id,
				purpose,
				requirement,
				separate: row.separate ?? rule.separate ?? false,
				sources: [...row.sources],
			},
			kind,
			row: row.id,
		};
	});
};

const resolvePurpose = function resolvePurpose(
	scope: ResolveScope,
	ctx: OperationContext,
	purpose: Purpose
): PurposeResult {
	const untrusted = ctx.untrusted(purpose);
	const actsByPack = new Map<Id, Set<Activity>>();
	const acts = new Set<Activity>();
	const interpretations: ExplainOperation['interpretations'][number][] = [];
	for (const pack of scope.packs) {
		const own = new Set<Activity>();
		for (const interpretation of pack.interpretations) {
			if (!activeAt(interpretation.effective, scope.at)) {
				continue;
			}
			const result: Truth = evalInterpretation(
				interpretation.when,
				ctx.trusted,
				untrusted,
				purpose
			);
			const counted =
				result === 'true' ||
				(result === 'unknown' && interpretation.onUnknown !== 'ignore');
			interpretations.push({ counted, result, row: interpretation.id });
			if (counted) {
				own.add(interpretation.activity);
				acts.add(interpretation.activity);
			}
		}
		actsByPack.set(pack.id, own);
	}
	const emitted: Emitted[] = [];
	const unmatched: { row: Id; failing: number[] }[] = [];
	for (const pack of scope.packs) {
		for (const activity of ACTIVITIES) {
			if (!acts.has(activity)) {
				continue;
			}
			for (const rule of pack.rules) {
				if (rule.activity === activity && activeAt(rule.effective, scope.at)) {
					emitted.push(
						...emitRule(scope, pack, rule, ctx, purpose, untrusted, unmatched)
					);
				}
			}
		}
	}
	for (const { tighten, index } of scope.tightens) {
		if (
			tighten.requirement === undefined ||
			!tightenTargets(tighten, ctx.key, purpose)
		) {
			continue;
		}
		const activities: Activity[] = tighten.activity
			? [tighten.activity]
			: ACTIVITIES.filter((a) => acts.has(a));
		const targets: Activity[] =
			activities.length > 0 ? activities : ['processing'];
		for (const activity of targets) {
			const row = `project:tighten/${index}`;
			emitted.push({
				constraint: {
					activity,
					grantBy: 'person',
					operation: ctx.key,
					pack: 'project',
					purpose,
					requirement: tighten.requirement,
					separate: false,
					sources: [row],
				},
				kind: 'tighten',
				row,
			});
		}
	}
	const explain: ExplainOperation | null = scope.explain
		? {
				constraints: emitted.map(({ constraint, kind, row }) => ({
					activity: constraint.activity,
					grantBy: constraint.grantBy,
					kind,
					requirement: constraint.requirement,
					row,
					separate: constraint.separate,
					sources: constraint.sources,
				})),
				facts: ctx.explainFacts(purpose),
				interpretations,
				operation: ctx.key,
				purpose,
				unmatchedExceptions: unmatched,
			}
		: null;
	return { acts, actsByPack, emitted, explain };
};

// ---------------------------------------------------------------------------
// Output

const constraintKey = (c: Constraint): string =>
	[
		c.operation,
		c.purpose,
		c.activity,
		c.pack,
		c.requirement,
		c.grantBy,
		String(c.separate),
		c.sources.join(','),
	].join('\u0000');

const targetKey = (t: RightTarget): string =>
	`${t.operation}\u0000${t.purpose}\u0000${t.activity}`;

/** `world` lies outside every territory; it contains every place (§10.10). */
const LEAST_SPECIFIC: readonly Territory[] = ['world'];

/**
 * The value of the most specific candidates by territory containment
 * (D15, §10.10); equally specific or incomparable candidates with distinct
 * values conflict.
 */
const mostSpecific = function mostSpecific<T>(
	artifact: Artifact,
	candidates: readonly {
		territories: readonly Territory[];
		value: T;
		id: string;
	}[]
): { value: T | undefined; conflict: string[] | null } {
	const best = mostSpecificCandidates(candidates, (inner, outer) =>
		contains(artifact.territories, outer, inner)
	);
	const values = new Set(best.map((b) => digest('value', b.value)));
	return {
		conflict: values.size > 1 ? best.map((b) => b.id) : null,
		value: best[0]?.value,
	};
};

/** The most specific of `wheres` that contain the place (none: null). */
const containingTerritories = function containingTerritories(
	artifact: Artifact,
	wheres: readonly Territory[],
	place: Territory | null
): Territory[] | null {
	const hits = wheres.filter(
		(t) => containmentDistance(artifact.territories, place, t) !== null
	);
	if (hits.length === 0) {
		return null;
	}
	return hits.filter(
		(t) => !hits.some((u) => u !== t && contains(artifact.territories, t, u))
	);
};

/** A pack's territories for the place; fallback and unknown packs are least specific. */
const packTerritories = function packTerritories(
	artifact: Artifact,
	pack: CompiledPack,
	place: Territory | null
): readonly Territory[] {
	if (pack.kind !== 'authority') {
		return LEAST_SPECIFIC;
	}
	return (
		containingTerritories(artifact, pack.appliesTo, place) ?? LEAST_SPECIFIC
	);
};

export interface ResolveDetail {
	policy: ResolvedPolicy;
	/** Equally specific conflicts (build errors at compile time). */
	conflicts: readonly {
		code:
			| 'term-conflict'
			| 'presentation-conflict'
			| 'adapter-conflict'
			| 'wording-conflict';
		rows: readonly string[];
	}[];
}

const normaliseAge = function normaliseAge(
	age: AgeInput,
	contributions: readonly SettingContribution[]
): { age: AgeInput; from?: Id } {
	if (age !== 'unknown') {
		return { age };
	}
	let best: { n: number; row: Id } | null = null;
	for (const c of sortBy(contributions, (x) => x.row)) {
		const n = c.value.unknownAgeAs;
		if (n !== undefined && (best === null || n < best.n)) {
			best = { n, row: c.row };
		}
	}
	return best === null
		? { age }
		: { age: { atLeast: best.n, below: best.n + 1 }, from: best.row };
};

const resolveRights = function resolveRights(
	packs: readonly CompiledPack[],
	results: readonly {
		ctx: OperationContext;
		purpose: Purpose;
		result: PurposeResult;
	}[],
	at: Instant
): ResolvedRight[] {
	const rights: ResolvedRight[] = [];
	for (const pack of packs) {
		for (const right of pack.rights) {
			if (!activeAt(right.effective, at)) {
				continue;
			}
			const targets: RightTarget[] = [];
			let siteHit = false;
			let allExempt = true;
			for (const { ctx, purpose, result } of results) {
				const own = result.actsByPack.get(pack.id) ?? new Set<Activity>();
				for (const activity of right.activities) {
					if (!own.has(activity)) {
						continue;
					}
					targets.push({ activity, operation: ctx.key, purpose });
					if (ctx.synthetic) {
						continue;
					}
					siteHit = true;
					const own2 = result.emitted.filter(
						(e) =>
							e.constraint.pack === pack.id &&
							e.constraint.activity === activity
					);
					if (
						own2.length === 0 ||
						own2.some((e) => e.constraint.requirement !== 'exempt')
					) {
						allExempt = false;
					}
				}
			}
			if (siteHit && !allExempt) {
				rights.push({
					...right,
					pack: pack.id,
					targets: sortBy(targets, targetKey),
				});
			}
		}
	}
	return sortBy(rights, (r) => r.id);
};

/**
 * Each honored or required GPC duty binds to every offered right that
 * covers its activity (§3 state). A binding blocks only its right's
 * targets with its own activity (D1).
 */
const resolveSignals = function resolveSignals(
	settings: ResolvedSettings,
	rights: readonly ResolvedRight[]
): SignalBinding[] {
	const out: SignalBinding[] = [];
	for (const { activity, handling } of settings.gpc ?? []) {
		if (handling === 'ignored') {
			continue;
		}
		for (const right of rights) {
			if (right.activities.includes(activity)) {
				out.push({ activity, handling, right: right.id, signal: 'gpc' });
			}
		}
	}
	return sortBy(out, (b) => `${b.activity}\u0000${b.right}`);
};

const SCOPES = ['device', 'known-person'] as const;

const TIGHTEN_ROW = 'project:tighten/';

/**
 * The qualified row id that names the notice at collection (§10.12): the
 * first pack duty row setting it, else the first tighten entry.
 */
const collectionNoticeRow = function collectionNoticeRow(
	contributions: readonly SettingContribution[]
): Id | undefined {
	const rows = contributions
		.filter((c) => c.value.noticeAtCollection === true)
		.map((c) => c.row);
	const packRows = rows.filter((row) => !row.startsWith(TIGHTEN_ROW));
	return uniqueSorted(packRows.length > 0 ? packRows : rows)[0];
};

/**
 * The settings link carries the objectable notice when the merged
 * `firstLayerFloor` is below `notice` and `objectionPlacement` is
 * `settings` or absent (§10.4). Merged settings only, never delivery state.
 */
const canObjectOnSettingsLink = (settings: ResolvedSettings): boolean =>
	(settings.firstLayerFloor ?? 'none') === 'none' &&
	settings.objectionPlacement !== 'first-layer';

/**
 * Notice versions (§10.4): the first-layer notice discloses every operation
 * with a notice or objectable constraint, except that when the settings
 * link carries the objectable notice, an operation with an objectable
 * constraint and no notice constraint is disclosed by the settings-link
 * notice instead (synthetic ones included). The notice at collection, when
 * the duty applies, discloses every operation and is a persistent link.
 * Notice ids are qualified row ids (§10.12): the first-layer notice takes
 * the first row emitting a constraint it discloses, the notice at
 * collection the duty row that requires it; the settings-link notice has
 * the reserved id `@settings-link`.
 */
const resolveNotices = function resolveNotices(
	emitted: readonly { constraint: Constraint; row: Id }[],
	operations: readonly ResolvedOperation[],
	settings: ResolvedSettings,
	contributions: readonly SettingContribution[],
	set: WordingTemplateSet | null
): NoticeVersion[] {
	const out: NoticeVersion[] = [];
	const disclosed = emitted.filter(
		({ constraint: c }) =>
			c.requirement === 'notice' || c.requirement === 'can-object'
	);
	const withNotice = new Set(
		disclosed
			.filter((e) => e.constraint.requirement === 'notice')
			.map((e) => e.constraint.operation)
	);
	const onLink = (e: (typeof disclosed)[number]): boolean =>
		canObjectOnSettingsLink(settings) &&
		!withNotice.has(e.constraint.operation);
	const shown = disclosed.filter((e) => !onLink(e));
	const firstLayer = uniqueSorted(shown.map((e) => e.constraint.operation));
	const [firstLayerId] = uniqueSorted(shown.map((e) => e.row));
	const settingsLink = uniqueSorted(
		disclosed.filter(onLink).map((e) => e.constraint.operation)
	);
	const collectionId = collectionNoticeRow(contributions);
	const all = uniqueSorted(operations.map((o) => o.key));
	for (const scope of SCOPES) {
		if (firstLayer.length > 0 && firstLayerId !== undefined) {
			out.push({
				id: firstLayerId,
				operations: firstLayer,
				placement: 'first-layer',
				scope,
				version: noticeVersion(set, 'first-layer', firstLayer, scope),
			});
		}
		if (settings.noticeAtCollection === true && collectionId !== undefined) {
			out.push({
				id: collectionId,
				operations: all,
				placement: 'persistent-link',
				scope,
				version: noticeVersion(set, 'notice-at-collection', all, scope),
			});
		}
		if (settingsLink.length > 0) {
			out.push({
				id: SETTINGS_LINK_NOTICE,
				operations: settingsLink,
				placement: 'persistent-link',
				scope,
				version: noticeVersion(set, 'settings-link', settingsLink, scope),
			});
		}
	}
	return out;
};

const resolveContainer = function resolveContainer(
	artifact: Artifact,
	place: Territory | null
): {
	appearance?: Appearance;
	block: boolean;
	container: Container;
	edgeStyle: EdgeStyle;
	close: boolean;
	preselected: readonly OptionalPurpose[];
	conflict: string[] | null;
} {
	const candidates: {
		territories: readonly Territory[];
		value: {
			appearance?: Appearance;
			block: boolean;
			container: Container;
			edgeStyle: EdgeStyle;
			close: boolean;
			preselected: readonly OptionalPurpose[];
		};
		id: string;
	}[] = [];
	(artifact.config.presentation ?? []).forEach((entry, index) => {
		const territories = containingTerritories(
			artifact,
			entry.where ?? ['world'],
			place
		);
		if (territories !== null) {
			const appearance = canonicalAppearance(entry.appearance);
			const value: {
				appearance?: Appearance;
				block: boolean;
				container: Container;
				edgeStyle: EdgeStyle;
				close: boolean;
				preselected: readonly OptionalPurpose[];
			} = {
				block: entry.block === true,
				close: entry.close === true,
				container: entry.container,
				edgeStyle: entry.edgeStyle ?? DEFAULT_EDGE_STYLE,
				preselected: uniqueSorted(entry.preselected ?? []),
			};
			if (appearance !== undefined) {
				value.appearance = appearance;
			}
			candidates.push({
				id: `presentation/${index}`,
				territories,
				value,
			});
		}
	});
	const picked = mostSpecific(artifact, candidates);
	return {
		appearance: picked.value?.appearance,
		block: picked.value?.block ?? false,
		close: picked.value?.close ?? false,
		conflict: picked.conflict,
		container: picked.value?.container ?? DEFAULT_CONTAINER,
		edgeStyle: picked.value?.edgeStyle ?? DEFAULT_EDGE_STYLE,
		preselected: picked.value?.preselected ?? [],
	};
};

/**
 * Picks the most specific per-place wording override covering `place`
 * (D15, §10.10); equally specific or incomparable entries with distinct
 * wording maps fail `wording-conflict`.
 */
const resolveWordingOverrides = function resolveWordingOverrides(
	artifact: Artifact,
	place: Territory | null
): {
	wording: WordingMap | undefined;
	conflict: string[] | null;
} {
	const candidates: {
		territories: readonly Territory[];
		value: WordingMap;
		id: string;
	}[] = [];
	(artifact.config.wordingOverrides ?? []).forEach((entry, index) => {
		const territories = containingTerritories(
			artifact,
			entry.where ?? ['world'],
			place
		);
		if (territories !== null) {
			candidates.push({
				id: `wordingOverrides/${index}`,
				territories,
				value: canonicalWordingMap(entry.wording),
			});
		}
	});
	const picked = mostSpecific(artifact, candidates);
	return {
		conflict: picked.conflict,
		wording: picked.value,
	};
};

/**
 * The merged project wording for `place`: `artifact.config.wording`, then the
 * most specific matching entry in `artifact.config.wordingOverrides`. Any slot
 * the place override omits falls back to project wording. Returns
 * `artifact.config.wording` unchanged when no place override matches.
 */
export const effectiveWordingForPlace = function effectiveWordingForPlace(
	artifact: Artifact,
	place: Territory | null
): WordingMap | undefined {
	const { wording: override } = resolveWordingOverrides(artifact, place);
	if (override === undefined || Object.keys(override).length === 0) {
		return artifact.config.wording;
	}
	const merged: Record<string, Record<string, string>> = {};
	for (const source of [artifact.config.wording, override]) {
		if (source === undefined) {
			continue;
		}
		for (const [lang, slots] of Object.entries(source)) {
			if (!Object.hasOwn(source, lang)) {
				continue;
			}
			const next: Record<string, string> = { ...merged[lang] };
			for (const [slot, text] of Object.entries(slots)) {
				if (Object.hasOwn(slots, slot)) {
					next[slot] = text;
				}
			}
			merged[lang] = next;
		}
	}
	return Object.keys(merged).length > 0 ? merged : undefined;
};

/**
 * Picks, for each adapter kind, the most specific entry covering `place`
 * (D15, §10.10), sorted by kind; equally specific or incomparable entries
 * with distinct version or options fail `adapter-conflict`.
 */
const resolveAdapters = function resolveAdapters(
	artifact: Artifact,
	place: Territory | null
): {
	adapters: ResolvedAdapter[];
	conflicts: string[][];
} {
	const entries = artifact.config.adapters ?? [];
	const adapters: ResolvedAdapter[] = [];
	const conflicts: string[][] = [];
	for (const kind of ADAPTER_KINDS) {
		const candidates: {
			territories: readonly Territory[];
			value: ResolvedAdapter | null;
			id: string;
		}[] = [];
		entries.forEach((entry, index) => {
			if (entry.kind !== kind) {
				return;
			}
			const territories = containingTerritories(
				artifact,
				entry.where ?? ['world'],
				place
			);
			if (territories !== null) {
				if (entry.disabled === true) {
					candidates.push({
						id: `adapters/${index}`,
						territories,
						value: null,
					});
					return;
				}
				const value: ResolvedAdapter = {
					kind: entry.kind,
					version: entry.version,
				};
				if (
					entry.options !== undefined &&
					Object.keys(entry.options).length > 0
				) {
					value.options = entry.options;
				}
				candidates.push({
					id: `adapters/${index}`,
					territories,
					value,
				});
			}
		});
		if (candidates.length === 0) {
			continue;
		}
		const picked = mostSpecific(artifact, candidates);
		if (picked.conflict) {
			conflicts.push(picked.conflict);
		}
		if (picked.value !== undefined && picked.value !== null) {
			adapters.push(picked.value);
		}
	}
	return { adapters, conflicts };
};

/**
 * The semantics flags each operation needs (D11, §10.12): separate grants,
 * joint (guardian or self) consent, an objection route, the notice at
 * collection, a two-step lift on a right targeting it, and per-operation
 * switches when its consent purpose is granted per operation.
 */
const operationRequirements = function operationRequirements(
	operations: readonly ResolvedOperation[],
	constraints: readonly Constraint[],
	rights: readonly ResolvedRight[],
	settings: ResolvedSettings
): ResolvedOperation[] {
	const byOperation = new Map<OperationKey, Constraint[]>();
	for (const c of constraints) {
		byOperation.set(c.operation, [...(byOperation.get(c.operation) ?? []), c]);
	}
	const granularity = new Map<Purpose, 'purpose' | 'operation'>();
	const perOperation = (purpose: Purpose) => {
		const known = granularity.get(purpose);
		if (known !== undefined) {
			return known === 'operation';
		}
		const found = purposeGranularity(
			settings.vendors,
			operations,
			byOperation,
			purpose
		);
		granularity.set(purpose, found);
		return found === 'operation';
	};
	return operations.map((op) => {
		const own = byOperation.get(op.key) ?? [];
		const flags = new Set<string>();
		if (own.some((c) => c.separate)) {
			flags.add('separate-grants');
		}
		if (
			own.some((c) => c.requirement === 'consent' && c.grantBy !== 'person')
		) {
			flags.add('joint-consent');
		}
		if (own.some((c) => c.requirement === 'can-object')) {
			flags.add('objection-route');
		}
		if (settings.noticeAtCollection === true) {
			flags.add('notice-at-collection');
		}
		if (
			rights.some(
				(r) =>
					r.twoStepOptBackIn === true &&
					r.targets.some((t) => t.operation === op.key)
			)
		) {
			flags.add('two-step-opt-back-in');
		}
		if (
			!op.synthetic &&
			!isSyntheticKey(op.key) &&
			own.some((c) => c.requirement === 'consent' && perOperation(c.purpose))
		) {
			flags.add('per-operation-switches');
		}
		return flags.size === 0 ? op : { ...op, requires: uniqueSorted(flags) };
	});
};

/**
 * A tighten may only restrict (§4): drop `allowed` for `agentsGrant`,
 * `pageBlocking` and `preselected`, since each takes effect only when
 * allowed and a tighten cannot grant permission where the packs are silent.
 * Every other duty merges monotonically, so a looser tighten value has no
 * effect.
 */
const tightenSettings = function tightenSettings(
	settings: PolicySettings
): PolicySettings {
	const dropAgents = settings.agentsGrant === 'allowed';
	const dropBlocking = settings.pageBlocking === 'allowed';
	const dropPreselected = settings.preselected === 'allowed';
	if (!dropAgents && !dropBlocking && !dropPreselected) {
		return settings;
	}
	const out: PolicySettings = { ...settings };
	if (dropAgents) {
		delete out.agentsGrant;
	}
	if (dropBlocking) {
		delete out.pageBlocking;
	}
	if (dropPreselected) {
		delete out.preselected;
	}
	return out;
};

const applyEqualProminence = (
	appearance: Appearance | undefined,
	equalProminence: boolean | undefined
): Appearance | undefined =>
	appearance !== undefined &&
	equalProminence === true &&
	appearance.emphasis === 'accept'
		? { ...appearance, emphasis: 'equal' }
		: appearance;

const pushConflict = (
	conflicts: ResolveDetail['conflicts'][number][],
	code: ResolveDetail['conflicts'][number]['code'],
	rows: string[] | null
): void => {
	if (rows !== null) {
		conflicts.push({ code, rows });
	}
};

/**
 * The canonical policy hash over everything in a resolved policy except
 * `coverage.territory` and `explain` (and excluding `at`). Preserves
 * `coverage.status` and `coverage.entry` so active, expired, fallback, and
 * unknown coverage rows never collide, while territories sharing identical
 * rules, status, and validity window produce one `policy.hash` and deduplicate
 * into a single entry in `manifest.policies`.
 */
export const policyHash = function policyHash(
	body: Omit<ResolvedPolicy, 'explain' | 'hash'>
): Hash {
	return digest('policy', {
		...body,
		coverage: {
			...body.coverage,
			territory: null,
		},
	});
};

/** resolve with the conflicts compile reports as build errors. */
export const resolveDetailed = function resolveDetailed(
	artifact: Artifact,
	input: ResolveInput
): ResolveDetail {
	const { place, at } = input;
	const lookup = lookupCoverage(artifact, place, at);
	const packs = activePacks(artifact, lookup.packs, at);
	const tightens = artifact.config.tighten
		.map((tighten, index) => ({ index, tighten }))
		.filter(({ tighten }) => tightenApplies(artifact, tighten, place));
	const contributions: SettingContribution[] = [];
	for (const pack of packs) {
		const territories = packTerritories(artifact, pack, place);
		for (const row of pack.settings) {
			if (activeAt(row.effective, at)) {
				contributions.push({ row: row.id, territories, value: row.value });
			}
		}
	}
	for (const { tighten, index } of tightens) {
		if (tighten.settings !== undefined) {
			contributions.push({
				row: `project:tighten/${index}`,
				value: tightenSettings(tighten.settings),
			});
		}
	}
	const normalised = normaliseAge(input.age, contributions);
	const scope: ResolveScope = {
		age: normalised.age,
		artifact,
		at,
		explain: input.explain === true,
		fallbackNone: fallbackNoneKinds(artifact, lookup),
		packs,
		tightens,
	};
	const hasServices = artifact.operations.length > 0;
	const contexts = [
		...artifact.operations.map((op) => operationContext(artifact, op, at)),
		...PURPOSES.map((q) => syntheticContext(artifact, q, hasServices)),
	];
	const results = contexts.flatMap((ctx) =>
		ctx.purposes.map((purpose) => ({
			ctx,
			purpose,
			result: resolvePurpose(scope, ctx, purpose),
		}))
	);

	const constraintMap = new Map<string, Constraint>();
	for (const { result } of results) {
		for (const { constraint } of result.emitted) {
			constraintMap.set(constraintKey(constraint), constraint);
		}
	}
	const constraints = sortBy([...constraintMap.values()], constraintKey);
	const rights = resolveRights(packs, results, at);
	const merged = mergeSettings(contributions, {
		contains: (inner, outer) => contains(artifact.territories, outer, inner),
	});
	const signals = resolveSignals(merged.settings, rights);

	const resultsByContext = new Map<OperationContext, typeof results>();
	for (const entry of results) {
		resultsByContext.set(entry.ctx, [
			...(resultsByContext.get(entry.ctx) ?? []),
			entry,
		]);
	}
	const operations: ResolvedOperation[] = sortBy(
		contexts.map((ctx) => {
			const union = new Map<Id, Set<Activity>>();
			for (const { result } of resultsByContext.get(ctx) ?? []) {
				for (const [packId, acts] of result.actsByPack) {
					const set = union.get(packId) ?? new Set<Activity>();
					acts.forEach((a) => set.add(a));
					union.set(packId, set);
				}
			}
			const byPack: Record<Id, Activity[]> = {};
			for (const [packId, set] of union) {
				if (set.size > 0) {
					byPack[packId] = ACTIVITIES.filter((a) => set.has(a));
				}
			}
			return {
				activitiesByPack: byPack,
				key: ctx.key,
				purposes: ctx.purposes,
				service: ctx.compiled?.service ?? null,
				synthetic: ctx.synthetic,
				vendor: ctx.compiled?.vendor ?? null,
			};
		}),
		(o) => o.key
	);

	const withRequires = operationRequirements(
		operations,
		constraints,
		rights,
		merged.settings
	);

	const conflicts: ResolveDetail['conflicts'][number][] = merged.conflicts.map(
		(c) => ({
			code: 'term-conflict' as const,
			rows: c.rows,
		})
	);
	const terms = mostSpecific(
		artifact,
		packs
			.filter((p) => p.terms !== undefined)
			.map((p) => ({
				id: p.id,
				territories: packTerritories(artifact, p, place),
				value: p.terms,
			}))
	);
	pushConflict(conflicts, 'term-conflict', terms.conflict);
	const container = resolveContainer(artifact, place);
	pushConflict(conflicts, 'presentation-conflict', container.conflict);
	const wordingOverride = resolveWordingOverrides(artifact, place);
	pushConflict(conflicts, 'wording-conflict', wordingOverride.conflict);
	const resolvedAdapters = resolveAdapters(artifact, place);
	for (const conflict of resolvedAdapters.conflicts) {
		conflicts.push({ code: 'adapter-conflict', rows: conflict });
	}

	const templateSet = input.templateSet ?? null;
	const notices = resolveNotices(
		results.flatMap(({ result }) => result.emitted),
		withRequires,
		merged.settings,
		contributions,
		templateSet
	);
	const body: Omit<ResolvedPolicy, 'explain' | 'hash'> = {
		age: { input: input.age, normalised: normalised.age },
		agentOptOutRequiresSignedPermission:
			artifact.config.agentOptOutRequiresSignedPermission !== undefined,
		artifact: artifact.digest,
		block: container.block && merged.settings.pageBlocking === 'allowed',
		close: container.close,
		constraints,
		container: container.container,
		coverage: lookup.coverage,
		edgeStyle: container.edgeStyle,
		engine: artifact.engine,
		notices,
		operations: withRequires,
		preselected:
			merged.settings.preselected === 'allowed' ? container.preselected : [],
		reaskAfter: artifact.config.reaskAfter,
		rights,
		settings: merged.settings,
		signals,
		templateSet: templateSet === null ? null : templateSetHash(templateSet),
		terms: terms.value,
	};
	if (resolvedAdapters.adapters.length > 0) {
		body.adapters = resolvedAdapters.adapters;
	}
	const resolvedAppearance = applyEqualProminence(
		container.appearance,
		merged.settings.equalProminence
	);
	if (resolvedAppearance !== undefined) {
		body.appearance = resolvedAppearance;
	}
	const policy: ResolvedPolicy = { ...body, hash: policyHash(body) };
	if (input.explain === true) {
		const syntheticOps = new Set(
			operations.filter((o) => o.synthetic).map((o) => o.key)
		);
		policy.explain = {
			age: {
				from: normalised.from,
				input: input.age,
				normalised: normalised.age,
			},
			coverage: lookup.coverage,
			operations: results.flatMap(({ result }) =>
				result.explain ? [result.explain] : []
			),
			rights: rights.map((r) => ({
				because: r.targets
					.filter((t) => !syntheticOps.has(t.operation))
					.map((t) => ({ activity: t.activity, operation: t.operation })),
				right: r.id,
			})),
			settings: merged.trace,
			version: 1,
		};
	}
	return { conflicts, policy };
};

export const resolve = function resolve(
	artifact: Artifact,
	input: ResolveInput
): ResolvedPolicy {
	return resolveDetailed(artifact, input).policy;
};
