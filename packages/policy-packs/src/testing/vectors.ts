/**
 * Golden vectors (impl/sdk.md §1.8): JSON inputs with expected outputs for
 * digest, period, resolve and gate, replayed by the package tests and by
 * the backend and other kernels. Each runner reads only its JSON input.
 */

import { compile } from '../compile';
import type { CompileInput } from '../compile';
import { canonicalize, digest } from '../digest';
import { gate, noticeKind } from '../gate';
import type { Deliveries } from '../gate';
import {
	addPeriod,
	atMostHolds,
	earliestDeadline,
	latestDeadline,
} from '../period';
import { resolve } from '../resolve';
import { initialState, reduceState } from '../state';
import type { Act } from '../state';
import type {
	AgeInput,
	Instant,
	OperationKey,
	Pack,
	Period,
	ResolvedPolicy,
	Territory,
} from '../types';
import { ENGINE_VERSION } from '../vocabulary';
import { buildTemplateSet } from '../wording';
import type { NoticeKind, WordingTemplateSet } from '../wording';
import {
	accessesDevice,
	fallbackNone,
	pack,
	rule,
	scenarioInput,
	T0,
} from './index';
import type { Scenario } from './index';

export type VectorModule = 'digest' | 'period' | 'resolve' | 'gate';

export interface VectorCase<I = unknown, O = unknown> {
	name: string;
	input: I;
	expected: O;
}

export interface VectorFile<I = unknown, O = unknown> {
	module: VectorModule;
	engine: string;
	cases: readonly VectorCase<I, O>[];
}

// ---------------------------------------------------------------------------
// Runners

export interface DigestInput {
	type: string;
	value: unknown;
}

export const runDigest = (input: DigestInput) => ({
	canonical: canonicalize(input.value),
	hash: digest(input.type, input.value),
});

export type PeriodInput =
	| { op: 'add'; at: Instant; period: Period }
	| { op: 'at-most'; fact: Period; bound: Period }
	| { op: 'earliest' | 'latest'; at: Instant; periods: readonly Period[] };

export const runPeriod = (input: PeriodInput): Instant | boolean | null => {
	switch (input.op) {
		case 'add':
			return addPeriod(input.at, input.period);
		case 'at-most':
			return atMostHolds(input.fact, input.bound);
		case 'earliest':
			return earliestDeadline(input.at, input.periods);
		default:
			return latestDeadline(input.at, input.periods);
	}
};

export interface ResolveVectorInput {
	compile: CompileInput;
	place: Territory | null;
	age: AgeInput;
	at: Instant;
	templateSet?: WordingTemplateSet;
}

const resolveFrom = function resolveFrom(
	input: ResolveVectorInput
): ResolvedPolicy {
	const result = compile(input.compile);
	if (!result.ok) {
		throw new Error(`compile failed: ${JSON.stringify(result.errors)}`);
	}
	return resolve(result.artifact, {
		age: input.age,
		at: input.at,
		place: input.place,
		templateSet: input.templateSet ?? null,
	});
};

export const runResolve = function runResolve(input: ResolveVectorInput) {
	const policy = resolveFrom(input);
	return {
		artifact: policy.artifact,
		constraints: policy.constraints.map((c) =>
			[
				c.operation,
				c.purpose,
				c.activity,
				c.requirement,
				c.grantBy,
				c.separate,
				c.pack,
			].join(' ')
		),
		coverage: policy.coverage,
		notices: policy.notices.map((n) => `${n.id} ${n.scope} ${n.version}`),
		policy: policy.hash,
		rights: policy.rights.map((r) => ({
			id: r.id,
			targets: r.targets.map(
				(t) => `${t.operation} ${t.purpose} ${t.activity}`
			),
		})),
	};
};

export interface GateVectorInput extends ResolveVectorInput {
	acts: readonly Act[];
	/** Notice kinds delivered at `at` in the device scope, and objection routes. */
	delivered: {
		notices: readonly NoticeKind[];
		objectionRoutes: readonly OperationKey[];
	};
	operations: readonly OperationKey[];
}

export const runGate = function runGate(input: GateVectorInput) {
	const policy = resolveFrom(input);
	const state = reduceState(input.acts, { policy }, initialState());
	const delivered: Deliveries = {
		notices: Object.fromEntries(
			policy.notices
				.filter(
					(n) =>
						n.scope === 'device' &&
						input.delivered.notices.includes(noticeKind(n))
				)
				.map((n) => [n.version, input.at])
		),
		objectionRoutes: input.delivered.objectionRoutes,
	};
	return {
		acts: state.log.map((entry) =>
			[
				entry.requestId,
				entry.effective ? 'effective' : (entry.reason ?? 'ineffective'),
			].join(' ')
		),
		gates: Object.fromEntries(
			input.operations.map((key) => {
				const result = gate(key, { at: input.at, delivered, policy, state });
				return [
					key,
					{ open: result.open, reasons: result.reasons.map((r) => r.kind) },
				];
			})
		),
		policy: policy.hash,
	};
};

export const RUNNERS: Readonly<
	Record<VectorModule, (input: never) => unknown>
> = {
	digest: runDigest,
	gate: runGate,
	period: runPeriod,
	resolve: runResolve,
};

// ---------------------------------------------------------------------------
// Inputs

const AT = '2026-06-01T00:00:00Z';

const saleInterpretation: Pack['interpretations'][number] = {
	activity: 'sale',
	id: 'sells',
	sources: ['law'],
	when: [{ fact: 'valueExchange', in: ['monetary'] }],
};

const optOutSale: Pack['rights'][number] = {
	activities: ['sale'],
	id: 'opt-out-sale',
	key: 'opt-out-sale',
	placement: ['persistent-link'],
	scope: 'both',
	sources: ['law'],
	titles: { en: 'Do not sell' },
};

const xt: Scenario = {
	coverage: { XT: [{ effective: { from: T0 }, packs: ['xt'] }] },
	packs: [
		pack({
			activities: {
				'device-access': rule('device-access', { default: 'consent' }),
				sale: rule('sale', { default: 'opt-out' }),
			},
			appliesTo: ['XT'],
			id: 'xt',
			interpretations: [accessesDevice(), saleInterpretation],
			rights: [optOutSale],
		}),
	],
	services: [
		{
			facts: { accessesDevice: true, valueExchange: 'monetary' },
			id: 'ads',
			purpose: 'marketing',
			vendor: 'acme',
		},
	],
};

const ca: Scenario = {
	ageBounds: [13, 16],
	coverage: { 'US-CA': [{ effective: { from: T0 }, packs: ['us-ca'] }] },
	packs: [
		pack({
			activities: {
				sale: rule('sale', {
					default: 'opt-out',
					raises: [
						{
							ages: { below: 16 },
							id: 'minors',
							requirement: 'consent',
							sources: ['law'],
						},
						{
							ages: { below: 13 },
							grantBy: 'guardian',
							id: 'children',
							requirement: 'consent',
							sources: ['law'],
						},
					],
				}),
			},
			appliesTo: ['US-CA'],
			duties: [
				{
					id: 'gpc',
					sources: ['law'],
					value: {
						gpc: [{ activity: 'sale', handling: 'required' }],
						noticeAtCollection: true,
					},
				},
			],
			id: 'us-ca',
			interpretations: [saleInterpretation],
			rights: [optOutSale],
		}),
	],
	services: [
		{
			facts: { valueExchange: 'monetary' },
			id: 'shop-ads',
			purpose: 'marketing',
			vendor: 'acme',
		},
	],
};

const france: Scenario = {
	catalogue: {
		entries: {
			stats: {
				facts: {
					accessesDevice: true,
					aggregateOnly: true,
					trackerLifetime: 'P13M',
				},
				id: 'stats',
				purpose: 'measurement',
				vendor: 'acme',
			},
		},
	},
	coverage: { FR: [{ effective: { from: T0 }, packs: ['fr'] }] },
	packs: [
		pack({
			activities: {
				'device-access': rule('device-access', {
					default: 'consent',
					exceptions: [
						{
							id: 'audience',
							requirement: 'consent',
							sources: ['law'],
							when: [{ fact: 'aggregateOnly', is: true }],
						},
					],
				}),
			},
			appliesTo: ['EU'],
			delegates: ['audience'],
			id: 'eu-ep',
			interpretations: [accessesDevice()],
			kind: 'template',
		}),
		pack({
			activities: {
				'device-access': rule('device-access', {
					default: 'consent',
					exceptions: [
						{
							id: 'audience',
							requirement: 'objectable',
							sources: ['law'],
							when: [
								{ fact: 'aggregateOnly', is: true },
								{ atMost: 'P13M', fact: 'trackerLifetime' },
							],
						},
					],
				}),
			},
			appliesTo: ['FR'],
			id: 'fr',
			implements: {
				replaces: { 'eu-ep:audience': ['fr:audience'] },
				template: 'eu-ep',
			},
		}),
	],
	services: [
		{ catalogue: 'stats', id: 'stats', purpose: 'measurement', vendor: 'acme' },
	],
};

const noServicesEuOptIn: Scenario = {
	coverage: { FR: [{ effective: { from: T0 }, packs: ['eu-opt-in'] }] },
	packs: [
		pack({
			activities: {
				processing: rule('processing', { default: 'consent' }),
			},
			appliesTo: ['EU'],
			duties: [
				{
					id: 'choice',
					sources: ['law'],
					value: { equalProminence: true, rejectOnFirstLayer: true },
				},
			],
			id: 'eu-opt-in',
			interpretations: [
				{
					activity: 'processing',
					id: 'optional',
					sources: ['law'],
					when: [
						{
							fact: 'purpose',
							in: ['functionality', 'experience', 'measurement', 'marketing'],
						},
					],
				},
			],
		}),
	],
	services: [],
};

const noServicesCaOptOut: Scenario = {
	coverage: { 'US-CA': [{ effective: { from: T0 }, packs: ['us-ca'] }] },
	packs: [
		pack({
			activities: {
				sale: rule('sale', { default: 'opt-out' }),
				share: rule('share', { default: 'opt-out' }),
			},
			appliesTo: ['US-CA'],
			duties: [
				{
					id: 'gpc',
					sources: ['law'],
					value: {
						gpc: [
							{ activity: 'sale', handling: 'required' },
							{ activity: 'share', handling: 'required' },
						],
					},
				},
			],
			id: 'us-ca',
			interpretations: [
				{
					activity: 'sale',
					id: 'marketing-sale',
					sources: ['law'],
					when: [{ fact: 'purpose', in: ['marketing'] }],
				},
				{
					activity: 'share',
					id: 'marketing-share',
					sources: ['law'],
					when: [{ fact: 'purpose', in: ['marketing'] }],
				},
			],
			rights: [
				{
					activities: ['sale', 'share'],
					id: 'opt-out-sale-share',
					key: 'opt-out-sale-share',
					placement: ['persistent-link'],
					scope: 'both',
					sources: ['law'],
					titles: { en: 'Do Not Sell or Share My Personal Information' },
				},
			],
		}),
	],
	services: [],
};

const noServicesNotice: Scenario = {
	coverage: { XT: [{ effective: { from: T0 }, packs: ['xt-notice'] }] },
	packs: [
		pack({
			activities: {
				processing: rule('processing', { default: 'notice' }),
			},
			appliesTo: ['XT'],
			id: 'xt-notice',
			interpretations: [
				{
					activity: 'processing',
					id: 'optional',
					sources: ['law'],
					when: [
						{
							fact: 'purpose',
							in: ['functionality', 'experience', 'measurement', 'marketing'],
						},
					],
				},
			],
		}),
	],
	services: [],
};

const templateSet = buildTemplateSet({
	base: {
		en: {
			'firstLayer.body': 'We use cookies at {business}.',
			'firstLayer.title': 'Your privacy choices',
			'noticeAtCollection.title': 'Notice at Collection',
		},
		es: { 'firstLayer.title': 'Sus opciones de privacidad' },
	},
	languageDefault: 'en',
	languages: ['en', 'es'],
	slots: ['firstLayer.title', 'firstLayer.body', 'noticeAtCollection.title'],
});

/** A verified subject act at a fixed instant. */
const vact = function vact(
	n: number,
	partial: Partial<Act> & Pick<Act, 'action' | 'target' | 'expectedRevision'>
): Act {
	const seconds = String(n * 2).padStart(2, '0');
	const scope = partial.scope ?? 'device';
	return {
		actor: { type: 'subject' },
		observed: {
			pending: [],
			revisions: {
				device: scope === 'device' ? partial.expectedRevision : 'root',
				'known-person':
					scope === 'known-person' ? partial.expectedRevision : 'root',
			},
		},
		occurredAt: `2026-05-01T00:00:${seconds}Z`,
		requestId: `req-${n}`,
		scope,
		verification: 'verified',
		...partial,
	};
};

/** Every vector input, by module. Expected outputs come from the runners. */
export const vectorInputs = function vectorInputs(): Record<
	VectorModule,
	{ name: string; input: unknown }[]
> {
	return {
		digest: [
			{
				// oxlint-disable-next-line sort-keys -- the case checks key ordering
				input: { type: 'value', value: { b: 1, a: [true, null, 'x'] } },
				name: 'key-order',
			},
			{
				input: { type: 'value', value: { n: [1e21, 5e-324, -0, 0.1, 100] } },
				name: 'numbers',
			},
			{ input: { type: 'value', value: { s: 'é', t: 'é' } }, name: 'nfc' },
			{
				// U+1F600 sorts before U+FF21 by UTF-16 code units, after it by code point.
				input: {
					type: 'value',
					// oxlint-disable-next-line sort-keys -- the case checks key ordering
					value: { '€': 1, '\r': 2, ö: 3, a: 4, '\uff21': 5, '\u{1f600}': 6 },
				},
				name: 'utf16-key-order',
			},
			{
				input: { type: 'value', value: { q: '"\\\n\u0007' } },
				name: 'escapes',
			},
			{ input: { type: 'policy', value: [] }, name: 'typed-prefix' },
		],
		gate: [
			{
				input: {
					acts: [
						vact(1, {
							action: 'opt-out',
							expectedRevision: 'root',
							target: { kind: 'right', right: 'xt:opt-out-sale' },
						}),
						vact(2, {
							action: 'grant',
							expectedRevision: 'r1',
							target: { kind: 'purposes', purposes: ['marketing'] },
						}),
					],
					age: 'unknown',
					at: AT,
					compile: scenarioInput(xt),
					delivered: { notices: [], objectionRoutes: [] },
					operations: ['ads', 'purpose:marketing', 'unknown-service'],
					place: 'XT',
				},
				name: 'consent-granted-right-exercised',
			},
			{
				input: {
					acts: [
						vact(1, {
							action: 'signal',
							expectedRevision: 'root',
							source: 'signal',
							target: {
								bindings: [{ activity: 'sale', right: 'us-ca:opt-out-sale' }],
								kind: 'signal',
								signal: 'gpc',
							},
						}),
					],
					age: { atLeast: 16 },
					at: AT,
					compile: scenarioInput(ca),
					delivered: { notices: ['notice-at-collection'], objectionRoutes: [] },
					operations: ['shop-ads', 'purpose:marketing', 'purpose:measurement'],
					place: 'US-CA',
					templateSet,
				},
				name: 'gpc-signal',
			},
			{
				input: {
					acts: [
						vact(1, {
							action: 'grant',
							expectedRevision: 'root',
							target: { kind: 'purposes', purposes: ['marketing'] },
						}),
					],
					age: { below: 13 },
					at: AT,
					compile: scenarioInput(ca),
					delivered: { notices: [], objectionRoutes: [] },
					operations: ['shop-ads'],
					place: 'US-CA',
					templateSet,
				},
				name: 'guardian-raise-and-undelivered-notice',
			},
			{
				input: {
					acts: [
						vact(1, {
							action: 'object',
							expectedRevision: 'root',
							target: { kind: 'operations', operations: ['stats'] },
						}),
						vact(2, {
							action: 'lift',
							expectedRevision: 'r1',
							target: { kind: 'operations', operations: ['stats'] },
						}),
					],
					age: 'unknown',
					at: AT,
					compile: scenarioInput(france),
					delivered: { notices: ['settings-link'], objectionRoutes: [] },
					operations: ['stats'],
					place: 'FR',
				},
				name: 'objection-lifted',
			},
			{
				input: {
					acts: [],
					age: 'unknown',
					at: AT,
					compile: scenarioInput(france),
					delivered: { notices: [], objectionRoutes: ['stats'] },
					operations: ['stats'],
					place: 'FR',
				},
				name: 'settings-link-unseen',
			},
			{
				input: {
					acts: [],
					age: 'unknown',
					at: AT,
					compile: scenarioInput({
						...xt,
						config: { fallback: fallbackNone() },
					}),
					delivered: { notices: [], objectionRoutes: [] },
					operations: ['ads', 'purpose:marketing'],
					place: 'GB',
				},
				name: 'fallback-none',
			},
			{
				input: {
					acts: [
						vact(1, {
							action: 'grant',
							expectedRevision: 'root',
							target: {
								kind: 'purposes',
								purposes: [
									'experience',
									'functionality',
									'marketing',
									'measurement',
								],
							},
						}),
					],
					age: 'unknown',
					at: AT,
					compile: scenarioInput(noServicesEuOptIn),
					delivered: { notices: [], objectionRoutes: [] },
					operations: ['purpose:marketing', 'purpose:necessary'],
					place: 'FR',
				},
				name: 'no-services-eu-accept-all',
			},
			{
				input: {
					acts: [
						vact(1, {
							action: 'signal',
							expectedRevision: 'root',
							source: 'signal',
							target: {
								bindings: [
									{ activity: 'sale', right: 'us-ca:opt-out-sale-share' },
									{ activity: 'share', right: 'us-ca:opt-out-sale-share' },
								],
								kind: 'signal',
								signal: 'gpc',
							},
						}),
					],
					age: 'unknown',
					at: AT,
					compile: scenarioInput(noServicesCaOptOut),
					delivered: { notices: [], objectionRoutes: [] },
					operations: ['purpose:marketing', 'purpose:functionality'],
					place: 'US-CA',
				},
				name: 'no-services-opt-out-gpc',
			},
			{
				input: {
					acts: [],
					age: 'unknown',
					at: AT,
					compile: scenarioInput(noServicesNotice),
					delivered: { notices: ['first-layer'], objectionRoutes: [] },
					operations: ['purpose:marketing', 'purpose:necessary'],
					place: 'XT',
				},
				name: 'no-services-notice-delivered',
			},
		],
		period: [
			{
				input: { at: '2026-01-31T00:00:00Z', op: 'add', period: 'P1M' },
				name: 'month-end',
			},
			{
				input: { at: '2028-01-31T00:00:00Z', op: 'add', period: 'P1M' },
				name: 'leap-month-end',
			},
			{
				input: { at: '2028-02-29T00:00:00Z', op: 'add', period: 'P1Y' },
				name: 'leap-day-year',
			},
			{
				input: { at: '2026-03-01T10:00:00Z', op: 'add', period: 'P1DT2H30M' },
				name: 'time-part',
			},
			{
				input: { bound: 'P1M', fact: 'P30D', op: 'at-most' },
				name: 'at-most-30d-1m',
			},
			{
				input: { bound: 'P1M', fact: 'P28D', op: 'at-most' },
				name: 'at-most-28d-1m',
			},
			{
				input: { bound: 'P31D', fact: 'P1M', op: 'at-most' },
				name: 'at-most-1m-31d',
			},
			{
				input: { bound: 'P1Y', fact: 'P13M', op: 'at-most' },
				name: 'at-most-13m-1y',
			},
			{
				input: { bound: 'P1Y', fact: 'P12M', op: 'at-most' },
				name: 'at-most-12m-1y',
			},
			{
				input: {
					at: '2026-01-31T00:00:00Z',
					op: 'earliest',
					periods: ['P1M', 'P30D'],
				},
				name: 'earliest',
			},
			{
				input: {
					at: '2026-01-31T00:00:00Z',
					op: 'latest',
					periods: ['P1M', 'P30D'],
				},
				name: 'latest',
			},
			{
				input: { at: '2026-01-31T00:00:00Z', op: 'earliest', periods: [] },
				name: 'earliest-none',
			},
			{
				input: { at: '2026-01-01T00:00:00Z', op: 'add', period: 'P10000Y' },
				name: 'add-past-9999',
			},
			{
				input: {
					at: '2026-01-01T00:00:00Z',
					op: 'earliest',
					periods: ['P1D', 'P10000Y'],
				},
				name: 'earliest-past-9999-mixed',
			},
			{
				input: {
					at: '2026-01-01T00:00:00Z',
					op: 'latest',
					periods: ['P1D', 'P10000Y'],
				},
				name: 'latest-past-9999-mixed',
			},
		],
		resolve: [
			{
				input: {
					age: 'unknown',
					at: AT,
					compile: scenarioInput(xt),
					place: 'XT',
				},
				name: 'xt',
			},
			{
				input: {
					age: 'unknown',
					at: AT,
					compile: scenarioInput(xt),
					place: null,
				},
				name: 'unknown-place',
			},
			{
				input: {
					age: 'unknown',
					at: AT,
					compile: scenarioInput(xt),
					place: 'GB',
				},
				name: 'fallback',
			},
			...(
				[
					'unknown',
					{ below: 13 },
					{ atLeast: 13, below: 16 },
					{ atLeast: 16 },
				] as AgeInput[]
			).map((age) => ({
				input: {
					age,
					at: AT,
					compile: scenarioInput(ca),
					place: 'US-CA',
					templateSet,
				},
				name: `us-ca-${age === 'unknown' ? 'unknown' : `${age.atLeast ?? 0}-${age.below ?? 'up'}`}`,
			})),
			{
				input: {
					age: 'unknown',
					at: AT,
					compile: scenarioInput(france),
					place: 'FR-IDF',
				},
				name: 'fr-template',
			},
			...(
				[
					['fallback-none', 'GB', fallbackNone()],
					['unknown-place-none', null, fallbackNone()],
					['unknown-place-none-same', null, fallbackNone('same')],
				] as const
			).map(([name, place, fallback]) => ({
				input: {
					age: 'unknown',
					at: AT,
					compile: scenarioInput({ ...xt, config: { fallback } }),
					place,
				},
				name,
			})),
			{
				input: {
					age: 'unknown',
					at: AT,
					compile: scenarioInput(noServicesEuOptIn),
					place: 'FR',
				},
				name: 'no-services-eu-opt-in',
			},
			{
				input: {
					age: 'unknown',
					at: AT,
					compile: scenarioInput(noServicesCaOptOut),
					place: 'US-CA',
				},
				name: 'no-services-opt-out-gpc',
			},
			{
				input: {
					age: 'unknown',
					at: AT,
					compile: scenarioInput(noServicesNotice),
					place: 'XT',
				},
				name: 'no-services-notice',
			},
		],
	};
};

const NEGATIVE_ZERO = '\u0000inth-negative-zero\u0000';

/**
 * JSON text for a vector file. Unlike `JSON.stringify`, it writes `-0` as
 * `-0`, which `JSON.parse` reads back as negative zero.
 */
export const vectorJson = function vectorJson(
	value: unknown,
	space?: string
): string {
	return JSON.stringify(
		value,
		(_, v: unknown) => (Object.is(v, -0) ? NEGATIVE_ZERO : v),
		space
	).replaceAll(JSON.stringify(NEGATIVE_ZERO), '-0');
};

/** Builds every vector file from the inputs and the current engine. */
export const buildVectorFiles = function buildVectorFiles(): VectorFile[] {
	const inputs = vectorInputs();
	return (Object.keys(inputs) as VectorModule[]).sort().map((module) => ({
		cases: inputs[module].map(({ name, input }) => {
			// Round-trip through JSON so the expected output is what a reader gets.
			const json = JSON.parse(vectorJson(input)) as never;
			return { expected: RUNNERS[module](json), input: json, name };
		}),
		engine: ENGINE_VERSION,
		module,
	}));
};
