/**
 * Synthetic test packs and helpers. No real legal content: territories,
 * packs and rows here only exercise engine behaviour.
 */

import type {
	Artifact,
	Catalogue,
	CompiledPack,
	PurposeDefaults,
	TerritoryTable,
} from '../artifact';
import { compile } from '../compile';
import type { CompileInput, CompileResult } from '../compile';
import type { Deliveries } from '../gate';
import { addPeriod } from '../period';
import { resolve } from '../resolve';
import { initialState, reduceState } from '../state';
import type { Act, Observed, SessionState } from '../state';
import type {
	Activity,
	ActivityRule,
	AgeInput,
	Attestation,
	CoverageEntry,
	FallbackConfig,
	Pack,
	ProjectConfig,
	Release,
	ResolvedPolicy,
	Service,
	Territory,
	Tighten,
} from '../types';

export const T0 = '2026-01-01T00:00:00Z';
/** The default resolution instant. */
export const AT = '2026-06-01T00:00:00Z';

export const TERRITORIES: TerritoryTable = {
	parents: {
		DE: ['EU'],
		EU: [],
		FR: ['EU'],
		'FR-IDF': ['FR'],
		GB: [],
		IT: ['EU'],
		US: [],
		'US-CA': ['US'],
		'US-CT': ['US'],
		'US-OR': ['US'],
		'US-TX': ['US'],
		XA: [],
		XT: [],
	},
};

export const SOURCES: Pack['sources'] = {
	counsel: {
		force: 'counsel',
		locator: 'sign-off',
		uri: 'https://example.test/counsel',
	},
	law: { force: 'law', locator: 's1', uri: 'https://example.test/law' },
	product: {
		force: 'product',
		locator: 'p1',
		uri: 'https://example.test/product',
	},
};

export const PURPOSE_DEFAULTS: PurposeDefaults = {
	experience: {},
	functionality: {},
	marketing: {},
	measurement: { valueExchange: 'none' },
	necessary: {},
};

/** A pack with defaults filled in. */
export const pack = function pack(
	partial: Partial<Pack> & Pick<Pack, 'id'>
): Pack {
	return {
		activities: {},
		appliesTo: [],
		display: { en: { summary: partial.id, title: partial.id } },
		duties: [],
		effective: { from: T0 },
		interpretations: [],
		kind: 'authority',
		rights: [],
		schema: 2,
		sources: SOURCES,
		...partial,
	};
};

/** An activity rule with default sources. */
export const rule = function rule(
	id: string,
	partial: Partial<ActivityRule> & Pick<ActivityRule, 'default'>
): ActivityRule {
	return { id, sources: ['law'], ...partial };
};

export const fallbackPack = pack({
	activities: {
		'device-access': rule('device-access', {
			default: 'consent',
			sources: ['product'],
		}),
		processing: rule('processing', {
			default: 'consent',
			sources: ['product'],
		}),
	},
	id: 'fallback',
	interpretations: [
		{
			activity: 'device-access',
			id: 'device',
			sources: ['product'],
			when: [{ fact: 'accessesDevice', is: true }],
		},
		{
			activity: 'processing',
			id: 'optional',
			sources: ['product'],
			when: [
				{
					fact: 'purpose',
					in: ['functionality', 'experience', 'measurement', 'marketing'],
				},
			],
		},
	],
	kind: 'fallback',
});

export const unknownPack = pack({
	...fallbackPack,
	id: 'unknown',
	kind: 'unknown',
});

export const accessesDevice = (
	id = 'device'
): Pack['interpretations'][number] => ({
	activity: 'device-access' as Activity,
	id,
	sources: ['law'],
	when: [{ fact: 'accessesDevice', is: true }],
});

export interface Scenario {
	packs: readonly Pack[];
	coverage: Readonly<Record<Territory, readonly CoverageEntry[]>>;
	services: readonly Service[];
	attestations?: readonly Attestation[];
	tighten?: readonly Tighten[];
	catalogue?: Catalogue;
	ageBounds?: readonly number[];
	config?: Partial<ProjectConfig>;
	releasePacks?: readonly string[];
	codeConfig?: CompileInput['codeConfig'];
}

export const releaseFor = function releaseFor(s: Scenario): Release {
	const ids =
		s.releasePacks ??
		s.packs.filter((p) => p.kind !== 'template').map((p) => p.id);
	return {
		ageBounds: s.ageBounds ?? [],
		catalogue: 'catalogue:test',
		coverage: s.coverage,
		engine: 'test',
		hash: 'release:test',
		id: 'test',
		packs: ids.map((id) => ({ hash: `pack:${id}`, id })),
		publishedAt: T0,
		purposeDefaults: 'purpose-defaults:test',
		signature: '',
		territories: 'territories:test',
	};
};

/** The compile input a scenario stands for (fallback and unknown packs added). */
export const scenarioInput = function scenarioInput(s: Scenario): CompileInput {
	const release = releaseFor(s);
	return {
		catalogue: s.catalogue ?? { entries: {} },
		codeConfig: s.codeConfig,
		config: {
			attestations: s.attestations ?? [],
			release: { channel: 'stable' },
			schema: 2,
			services: s.services,
			tighten: s.tighten ?? [],
			...s.config,
		},
		packs: [...s.packs, fallbackPack, unknownPack],
		purposeDefaults: PURPOSE_DEFAULTS,
		release: {
			...release,
			packs: [
				...release.packs,
				{ hash: 'pack:fallback', id: 'fallback' },
				{ hash: 'pack:unknown', id: 'unknown' },
			],
		},
		territories: TERRITORIES,
	};
};

export const compileScenario = function compileScenario(
	s: Scenario
): CompileResult {
	return compile(scenarioInput(s));
};

/** Compiles and fails loudly with the issues when compile fails. */
export const artifactFor = function artifactFor(s: Scenario): Artifact {
	const result = compileScenario(s);
	if (!result.ok) {
		throw new Error(`compile failed: ${JSON.stringify(result.errors)}`);
	}
	return result.artifact;
};

export const policyFor = function policyFor(
	artifact: Artifact,
	place: Territory | null,
	age: AgeInput = 'unknown',
	at = AT
): ResolvedPolicy {
	return resolve(artifact, { age, at, explain: true, place });
};

/** Every notice version and objection route delivered at AT. */
export const deliveredAll = function deliveredAll(
	policy: ResolvedPolicy
): Deliveries {
	return {
		notices: Object.fromEntries(policy.notices.map((n) => [n.version, AT])),
		objectionRoutes: policy.operations.map((o) => o.key),
	};
};

/** Delivery of every notice version except those of one notice id. */
export const deliveredExcept = function deliveredExcept(
	policy: ResolvedPolicy,
	id: ResolvedPolicy['notices'][number]['id']
): Deliveries {
	return {
		...deliveredAll(policy),
		notices: Object.fromEntries(
			policy.notices.filter((n) => n.id !== id).map((n) => [n.version, AT])
		),
	};
};

/** An approved `fallback.mode: 'none'` (§10.9); absent `unknownLocation` is 'withhold'. */
export const fallbackNone = function fallbackNone(
	unknownLocation?: 'same' | 'withhold'
): FallbackConfig {
	const fallback: FallbackConfig = {
		approvedAt: T0,
		approvedBy: 'owner',
		mode: 'none',
	};
	if (unknownLocation !== undefined) {
		fallback.unknownLocation = unknownLocation;
	}
	return fallback;
};

export const nothingDelivered: Deliveries = {
	notices: {},
	objectionRoutes: [],
};

let counter = 0;
const ACT_BASE = '2026-05-01T00:00:00Z';

const actInstant = function actInstant(seconds: number): string {
	const at = addPeriod(ACT_BASE, `PT${seconds}S`);
	if (at === null) {
		throw new RangeError('Act instant past year 9999');
	}
	return at;
};

const PENDING_SENTINEL = 'pending:none';

/** A verified act by the subject. Each act is two seconds after the last. */
export const act = function act(
	partial: Partial<Act> & Pick<Act, 'action' | 'target'>
): Act {
	counter += 1;
	const scope = partial.scope ?? 'device';
	const expected = partial.expectedRevision ?? PENDING_SENTINEL;
	const observed: Observed =
		partial.observed ??
		(expected === PENDING_SENTINEL
			? {
					pending: [],
					revisions: {
						device: PENDING_SENTINEL,
						'known-person': PENDING_SENTINEL,
					},
				}
			: {
					pending: [],
					revisions: {
						device: scope === 'device' ? expected : 'root',
						'known-person': scope === 'known-person' ? expected : 'root',
					},
				});
	return {
		actor: { type: 'subject' },
		expectedRevision: expected,
		observed,
		occurredAt: actInstant(counter * 2),
		requestId: `req-${counter}`,
		scope,
		verification: 'verified',
		...partial,
	};
};

/**
 * Applies acts one by one, each expecting the revision the previous one
 * produced (as a client with an up-to-date view would).
 */
export const run = function run(
	policy: ResolvedPolicy,
	acts: readonly Act[],
	seed: SessionState = initialState()
): SessionState {
	let state = seed;
	for (const a of acts) {
		const next: Act = {
			...a,
			expectedRevision:
				a.expectedRevision === PENDING_SENTINEL
					? state.revisions[a.scope]
					: a.expectedRevision,
			observed:
				a.observed.revisions.device === PENDING_SENTINEL &&
				a.observed.revisions['known-person'] === PENDING_SENTINEL
					? {
							pending: [...a.observed.pending],
							revisions: { ...state.revisions },
						}
					: a.observed,
		};
		state = reduceState([next], { policy }, state);
	}
	return state;
};

export const findPack = (
	artifact: Artifact,
	id: string
): CompiledPack | undefined => artifact.packs[id];
