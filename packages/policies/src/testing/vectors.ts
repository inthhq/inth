/**
 * Golden vectors (impl/sdk.md §1.8): JSON inputs with expected outputs for
 * digest, period, resolve, state, gate and envelope, replayed by the
 * package tests and by the backend and other kernels. Each runner reads
 * only its JSON input.
 */

import { compile } from '../compile';
import type { CompileInput } from '../compile';
import { canonicalize, digest } from '../digest';
import { envelope } from '../envelope';
import type { Envelope, ViewContext } from '../envelope';
import { gate, noticeKind } from '../gate';
import type { Deliveries } from '../gate';
import {
	addPeriod,
	atMostHolds,
	earliestDeadline,
	latestDeadline,
} from '../period';
import { resolve } from '../resolve';
import { applyCommand, initialState, reduceState } from '../state';
import type {
	Act,
	IneffectiveReason,
	SessionState,
	TransitionContext,
} from '../state';
import type {
	Activity,
	AgeInput,
	Id,
	Instant,
	OperationKey,
	Pack,
	Period,
	Purpose,
	ResolvedPolicy,
	Territory,
} from '../types';
import { ENGINE_VERSION } from '../vocabulary';
import { buildTemplateSet } from '../wording';
import type { NoticeKind, WordingTemplateSet } from '../wording';
import {
	accessesDevice,
	deliveredAll,
	fallbackNone,
	nothingDelivered,
	pack,
	rule,
	scenarioInput,
	T0,
} from './index';
import type { Scenario } from './index';

export type VectorModule =
	| 'digest'
	| 'envelope'
	| 'gate'
	| 'period'
	| 'resolve'
	| 'state';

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
	const out: Record<string, unknown> = {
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
	if (policy.adapters !== undefined) {
		out.adapters = policy.adapters;
	}
	return out;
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

export interface StateVectorStep {
	act: Act;
	receipt?: { gpc: boolean };
	recordedAt?: Instant;
}

export interface StateVectorInput {
	policy: ResolvedPolicy;
	steps: readonly StateVectorStep[];
}

export interface StateVectorStepOutput {
	effective: boolean;
	reason?: IneffectiveReason;
	receiptBindings?: readonly { activity: Activity; right: Id }[];
	state: SessionState;
}

export interface StateVectorOutput {
	steps: readonly StateVectorStepOutput[];
}

export const runState = function runState(
	input: StateVectorInput
): StateVectorOutput {
	let state = initialState();
	const steps: StateVectorStepOutput[] = [];
	for (const step of input.steps) {
		const ctx: TransitionContext = { policy: input.policy };
		if (step.receipt !== undefined) {
			ctx.receipt = step.receipt;
		}
		if (step.recordedAt !== undefined) {
			ctx.recordedAt = step.recordedAt;
		}
		const transition = applyCommand(state, step.act, ctx);
		({ state } = transition);
		const out: StateVectorStepOutput = {
			effective: transition.effective,
			state,
		};
		if (transition.reason !== undefined) {
			out.reason = transition.reason;
		}
		if (transition.receiptBindings !== undefined) {
			out.receiptBindings = transition.receiptBindings;
		}
		steps.push(out);
	}
	return { steps };
};

export interface EnvelopeVectorInput {
	policy: ResolvedPolicy;
	state: SessionState;
	delivered: Deliveries;
	at: Instant;
	view: ViewContext;
	choicePurposes?: readonly Purpose[];
}

export const runEnvelope = function runEnvelope(
	input: EnvelopeVectorInput
): Envelope {
	return envelope(input);
};

export const RUNNERS: Readonly<
	Record<VectorModule, (input: never) => unknown>
> = {
	digest: runDigest,
	envelope: runEnvelope,
	gate: runGate,
	period: runPeriod,
	resolve: runResolve,
	state: runState,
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
			id: 'us-ca',
			interpretations: [saleInterpretation],
			rights: [optOutSale],
			settings: [
				{
					id: 'gpc',
					sources: ['law'],
					value: {
						gpc: [{ activity: 'sale', handling: 'required' }],
						noticeAtCollection: true,
					},
				},
			],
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
				purpose: 'analytics',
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
							requirement: 'can-object',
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
		{ catalogue: 'stats', id: 'stats', purpose: 'analytics', vendor: 'acme' },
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
			id: 'eu-opt-in',
			interpretations: [
				{
					activity: 'processing',
					id: 'optional',
					sources: ['law'],
					when: [
						{
							fact: 'purpose',
							in: ['functionality', 'experience', 'analytics', 'marketing'],
						},
					],
				},
			],
			settings: [
				{
					id: 'choice',
					sources: ['law'],
					value: { equalProminence: true, rejectOnFirstLayer: true },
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
			settings: [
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
							in: ['functionality', 'experience', 'analytics', 'marketing'],
						},
					],
				},
			],
		}),
	],
	services: [],
};

const noServicesNoticeCanObject: Scenario = {
	coverage: { CA: [{ effective: { from: T0 }, packs: ['ca-opt-out'] }] },
	packs: [
		pack({
			activities: {
				processing: rule('processing', { default: 'can-object' }),
			},
			appliesTo: ['CA'],
			id: 'ca-opt-out',
			interpretations: [
				{
					activity: 'processing',
					id: 'optional',
					sources: ['law'],
					when: [
						{
							fact: 'purpose',
							in: ['functionality', 'experience', 'analytics', 'marketing'],
						},
					],
				},
			],
			settings: [
				{
					id: 'floor',
					sources: ['law'],
					value: { firstLayerFloor: 'notice' },
				},
			],
		}),
	],
	services: [],
};

const adapterWhereScenario: Scenario = {
	config: {
		adapters: [
			{
				kind: 'iab-tcf',
				options: {
					cmpId: 28,
					publisherCountryCode: 'de',
					vendors: [755, 1],
				},
				version: '1',
				where: ['EU'],
			},
			{
				kind: 'iab-tcf',
				options: {
					cmpId: 29,
					publisherCountryCode: 'fr',
					vendors: [2, 1],
				},
				version: '1',
				where: ['FR'],
			},
			{
				kind: 'google-consent-mode',
				version: '1',
			},
		],
	},
	coverage: {
		DE: [{ effective: { from: T0 }, packs: ['eu-opt-in'] }],
		FR: [{ effective: { from: T0 }, packs: ['eu-opt-in'] }],
	},
	packs: noServicesEuOptIn.packs,
	services: [],
};

const adapterDisabledScenario: Scenario = {
	config: {
		adapters: [
			{
				kind: 'iab-tcf',
				options: {
					cmpId: 28,
					vendors: [755, 1],
				},
				version: '1',
				where: ['world'],
			},
			{
				disabled: true,
				kind: 'iab-tcf',
				version: '1',
				where: ['FR'],
			},
			{
				kind: 'iab-tcf',
				options: {
					cmpId: 29,
					vendors: [2, 1],
				},
				version: '1',
				where: ['FR-IDF'],
			},
		],
	},
	coverage: {
		DE: [{ effective: { from: T0 }, packs: ['eu-opt-in'] }],
		FR: [{ effective: { from: T0 }, packs: ['eu-opt-in'] }],
	},
	packs: noServicesEuOptIn.packs,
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
	const xtPolicy = resolveFrom({
		age: 'unknown',
		at: AT,
		compile: scenarioInput(xt),
		place: 'XT',
	});
	const caPolicy = resolveFrom({
		age: { atLeast: 16 },
		at: AT,
		compile: scenarioInput(ca),
		place: 'US-CA',
		templateSet,
	});
	const caSignedPermissionPolicy = resolveFrom({
		age: { atLeast: 16 },
		at: AT,
		compile: scenarioInput({
			...ca,
			config: {
				agentOptOutRequiresSignedPermission: {
					approvedAt: T0,
					approvedBy: 'counsel',
				},
			},
			packs: ca.packs.map((p) => ({
				...p,
				rights: p.rights.map((r) => ({
					...r,
					agentPermissionMayBeRequired: true,
				})),
			})),
		}),
		place: 'US-CA',
		templateSet,
	});
	const caTwoStepPolicy = resolveFrom({
		age: { atLeast: 16 },
		at: AT,
		compile: scenarioInput({
			...ca,
			packs: ca.packs.map((p) => ({
				...p,
				rights: p.rights.map((r) => ({ ...r, twoStepOptBackIn: true })),
				settings: [
					{
						id: 'gpc',
						sources: ['law'],
						value: {
							gpc: [{ activity: 'sale', handling: 'required' }],
							noticeAtCollection: true,
							signalStatus: true,
						},
					},
				],
			})),
		}),
		place: 'US-CA',
		templateSet,
	});
	const optInPolicy = resolveFrom({
		age: 'unknown',
		at: AT,
		compile: scenarioInput({
			...xt,
			packs: xt.packs.map((p) => ({
				...p,
				settings: [
					{
						id: 'choice',
						sources: ['law'],
						value: { equalProminence: true, rejectOnFirstLayer: true },
					},
				],
			})),
		}),
		place: 'XT',
	});
	const nothingOwedPolicy = resolveFrom({
		age: 'unknown',
		at: AT,
		compile: scenarioInput({ ...xt, config: { fallback: fallbackNone() } }),
		place: 'GB',
	});
	const noServicesPolicy = resolveFrom({
		age: 'unknown',
		at: AT,
		compile: scenarioInput(noServicesEuOptIn),
		place: 'FR',
	});
	const withPresentationPolicy = (
		settings: Pack['settings'][number]['value'],
		presentation: NonNullable<Scenario['config']>['presentation']
	): ResolvedPolicy =>
		resolveFrom({
			age: 'unknown',
			at: AT,
			compile: scenarioInput({
				...noServicesEuOptIn,
				config: { presentation },
				packs: noServicesEuOptIn.packs.map((p) => ({
					...p,
					settings: [{ id: 'settings', sources: ['law'], value: settings }],
				})),
			}),
			place: 'FR',
		});
	const blockingAllowedPolicy = withPresentationPolicy(
		{
			equalProminence: true,
			pageBlocking: 'allowed',
			rejectOnFirstLayer: true,
		},
		[
			{
				block: true,
				close: true,
				container: { edge: 'bottom', type: 'banner' },
				edgeStyle: 'flush',
			},
		]
	);
	const blockingForbiddenPolicy = withPresentationPolicy(
		{
			equalProminence: true,
			pageBlocking: 'forbidden',
			rejectOnFirstLayer: true,
		},
		[
			{
				block: true,
				close: true,
				container: { edge: 'bottom', type: 'banner' },
				edgeStyle: 'flush',
			},
		]
	);
	const preselectedAllowedPolicy = withPresentationPolicy(
		{ preselected: 'allowed' },
		[
			{
				container: { position: 'start', type: 'card' },
				preselected: ['experience', 'functionality', 'marketing', 'analytics'],
			},
		]
	);
	const preselectedPartialPolicy = withPresentationPolicy(
		{ preselected: 'allowed' },
		[
			{
				container: { position: 'start', type: 'card' },
				preselected: ['analytics'],
			},
		]
	);
	const preselectedForbiddenPolicy = withPresentationPolicy(
		{ preselected: 'forbidden' },
		[
			{
				container: { position: 'start', type: 'card' },
				preselected: ['experience', 'functionality', 'marketing', 'analytics'],
			},
		]
	);
	const caGpcState = reduceState(
		[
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
		{ policy: caTwoStepPolicy }
	);
	const preselectedPartialRefusalState = reduceState(
		[
			vact(1, {
				action: 'refuse',
				expectedRevision: 'root',
				target: { kind: 'purposes', purposes: ['marketing'] },
			}),
		],
		{ policy: preselectedAllowedPolicy }
	);
	const perOpPreselectedPolicy = (options: {
		preselected: ('functionality' | 'experience' | 'analytics' | 'marketing')[];
		services: Scenario['services'];
		rights?: Pack['rights'];
	}): ResolvedPolicy =>
		resolveFrom({
			age: 'unknown',
			at: AT,
			compile: scenarioInput({
				config: {
					presentation: [
						{
							container: { position: 'start', type: 'card' },
							preselected: options.preselected,
						},
					],
				},
				coverage: { XT: [{ effective: { from: T0 }, packs: ['xt'] }] },
				packs: [
					pack({
						activities: {
							'device-access': rule('device-access', { default: 'consent' }),
						},
						appliesTo: ['XT'],
						id: 'xt',
						interpretations: [accessesDevice()],
						rights: options.rights ?? [],
						settings: [
							{
								id: 'settings',
								sources: ['law'],
								value: { preselected: 'allowed', vendors: 'choice' },
							},
						],
					}),
				],
				services: options.services,
			}),
			place: 'XT',
		});
	const perOpTwoMarketingPolicy = perOpPreselectedPolicy({
		preselected: ['marketing'],
		services: [
			{
				facts: { accessesDevice: true },
				id: 'ads',
				purpose: 'marketing',
				vendor: 'acme',
			},
			{
				facts: { accessesDevice: true },
				id: 'pixel',
				purpose: 'marketing',
				vendor: 'beta',
			},
		],
	});
	const perOpOneAnsweredState = reduceState(
		[
			vact(1, {
				action: 'refuse',
				expectedRevision: 'root',
				target: { kind: 'operations', operations: ['ads'] },
			}),
		],
		{ policy: perOpTwoMarketingPolicy }
	);
	const perOpPurposeRefusedState = reduceState(
		[
			vact(1, {
				action: 'refuse',
				expectedRevision: 'root',
				target: { kind: 'purposes', purposes: ['marketing'] },
			}),
		],
		{ policy: perOpTwoMarketingPolicy }
	);
	const perOpMultiPurposePolicy = perOpPreselectedPolicy({
		preselected: ['analytics'],
		services: [
			{
				facts: { accessesDevice: true },
				id: 'stats',
				purpose: 'analytics',
				vendor: 'acme',
			},
			{
				alsoServes: ['marketing'],
				facts: { accessesDevice: true },
				id: 'combo',
				purpose: 'analytics',
				vendor: 'beta',
			},
		],
	});
	const perOpLockedPolicy = perOpPreselectedPolicy({
		preselected: ['marketing'],
		rights: [
			{
				activities: ['device-access'],
				id: 'opt-out-device',
				key: 'opt-out-device',
				placement: ['persistent-link'],
				scope: 'both',
				sources: ['law'],
				titles: { en: 'Opt out of device access' },
			},
		],
		services: [
			{
				facts: { accessesDevice: true },
				id: 'ads',
				purpose: 'marketing',
				vendor: 'acme',
			},
		],
	});
	const perOpLockedState = reduceState(
		[
			vact(1, {
				action: 'opt-out',
				expectedRevision: 'root',
				target: { kind: 'right', right: 'xt:opt-out-device' },
			}),
		],
		{ policy: perOpLockedPolicy }
	);
	const francePolicy = resolveFrom({
		age: 'unknown',
		at: AT,
		compile: scenarioInput(france),
		place: 'FR',
	});
	const caDeviceNotice = caPolicy.notices.find(
		(n) => n.scope === 'device' && n.placement === 'persistent-link'
	);
	if (caDeviceNotice === undefined) {
		throw new Error('expected CA notice at collection');
	}
	const limitPolicy = resolveFrom({
		age: 'unknown',
		at: AT,
		compile: scenarioInput({
			coverage: { XT: [{ effective: { from: T0 }, packs: ['xt-limit'] }] },
			packs: [
				pack({
					activities: {
						'sensitive-use': rule('sensitive-use', { default: 'opt-out' }),
					},
					appliesTo: ['XT'],
					id: 'xt-limit',
					interpretations: [
						{
							activity: 'sensitive-use',
							id: 'sensitive',
							sources: ['law'],
							when: [{ fact: 'dataCategories', intersects: ['health'] }],
						},
					],
					rights: [
						{
							activities: ['sensitive-use'],
							id: 'limit-sensitive',
							key: 'limit-sensitive',
							placement: ['persistent-link'],
							scope: 'both',
							sources: ['law'],
							titles: { en: 'Limit sensitive data' },
						},
					],
				}),
			],
			services: [
				{
					facts: { dataCategories: ['health'] },
					id: 'health-ads',
					purpose: 'marketing',
					vendor: 'acme',
				},
			],
		}),
		place: 'XT',
	});
	const separatePolicy = resolveFrom({
		age: 'unknown',
		at: AT,
		compile: scenarioInput({
			coverage: { XT: [{ effective: { from: T0 }, packs: ['xt-sep'] }] },
			packs: [
				pack({
					activities: {
						profiling: rule('profiling', {
							default: 'consent',
							separate: true,
						}),
					},
					appliesTo: ['XT'],
					id: 'xt-sep',
					interpretations: [
						{
							activity: 'profiling',
							id: 'profiles',
							sources: ['law'],
							when: [{ fact: 'purpose', in: ['marketing'] }],
						},
					],
				}),
			],
			services: [
				{
					id: 'ads',
					purpose: 'marketing',
					vendor: 'acme',
				},
			],
		}),
		place: 'XT',
	});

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
		envelope: [
			{
				input: {
					at: AT,
					delivered: nothingDelivered,
					policy: optInPolicy,
					state: initialState(),
					view: { scope: 'device' },
				},
				name: 'opt-in-first-layer',
			},
			{
				input: {
					at: AT,
					delivered: deliveredAll(caTwoStepPolicy),
					policy: caTwoStepPolicy,
					state: caGpcState,
					view: { scope: 'device', signalsPresent: true },
				},
				name: 'opt-out-right-link',
			},
			{
				input: {
					at: AT,
					delivered: nothingDelivered,
					policy: nothingOwedPolicy,
					state: initialState(),
					view: { scope: 'device' },
				},
				name: 'nothing-owed',
			},
			{
				input: {
					at: AT,
					delivered: nothingDelivered,
					policy: noServicesPolicy,
					state: initialState(),
					view: { scope: 'device' },
				},
				name: 'no-services-eu-opt-in',
			},
			{
				input: {
					at: AT,
					delivered: nothingDelivered,
					policy: blockingAllowedPolicy,
					state: initialState(),
					view: { scope: 'device' },
				},
				name: 'blocking-allowed',
			},
			{
				input: {
					at: AT,
					delivered: nothingDelivered,
					policy: blockingForbiddenPolicy,
					state: initialState(),
					view: { scope: 'device' },
				},
				name: 'blocking-forbidden',
			},
			{
				input: {
					at: AT,
					delivered: nothingDelivered,
					policy: preselectedAllowedPolicy,
					state: preselectedPartialRefusalState,
					view: { scope: 'device' },
				},
				name: 'preselected-allowed',
			},
			{
				input: {
					at: AT,
					delivered: nothingDelivered,
					policy: preselectedPartialPolicy,
					state: initialState(),
					view: { scope: 'device' },
				},
				name: 'preselected-partial',
			},
			{
				input: {
					at: AT,
					delivered: nothingDelivered,
					policy: preselectedForbiddenPolicy,
					state: initialState(),
					view: { scope: 'device' },
				},
				name: 'preselected-forbidden',
			},
			{
				input: {
					at: AT,
					delivered: nothingDelivered,
					policy: perOpTwoMarketingPolicy,
					state: initialState(),
					view: { scope: 'device' },
				},
				name: 'preselected-per-op-all',
			},
			{
				input: {
					at: AT,
					delivered: nothingDelivered,
					policy: perOpTwoMarketingPolicy,
					state: perOpOneAnsweredState,
					view: { scope: 'device' },
				},
				name: 'preselected-per-op-one-answered',
			},
			{
				input: {
					at: AT,
					delivered: nothingDelivered,
					policy: perOpMultiPurposePolicy,
					state: initialState(),
					view: { scope: 'device' },
				},
				name: 'preselected-per-op-multi-purpose-partial',
			},
			{
				input: {
					at: AT,
					delivered: nothingDelivered,
					policy: perOpTwoMarketingPolicy,
					state: perOpPurposeRefusedState,
					view: { scope: 'device' },
				},
				name: 'preselected-per-op-refused-purpose',
			},
			{
				input: {
					at: AT,
					delivered: nothingDelivered,
					policy: perOpLockedPolicy,
					state: perOpLockedState,
					view: { scope: 'device' },
				},
				name: 'preselected-per-op-locked',
			},
			{
				input: {
					at: AT,
					delivered: deliveredAll(caTwoStepPolicy),
					policy: caTwoStepPolicy,
					state: {
						...initialState(),
						revision: 'r1',
						revisions: { device: 'root', 'known-person': 'r1' },
						rights: [
							{
								at: AT,
								kind: 'opt-out',
								requestId: 'kp-opt-out',
								right: 'us-ca:opt-out-sale',
								scope: 'known-person',
								seq: 1,
							},
						],
					},
					view: { scope: 'device' },
				},
				name: 'known-person-right-exercised-on-device-envelope',
			},
			...(() => {
				const twoOpsPolicy = resolveFrom({
					age: 'unknown',
					at: AT,
					compile: scenarioInput({
						coverage: { XT: [{ effective: { from: T0 }, packs: ['xt'] }] },
						packs: [
							pack({
								activities: {
									'device-access': rule('device-access', {
										default: 'consent',
									}),
								},
								appliesTo: ['XT'],
								id: 'xt',
								interpretations: [accessesDevice()],
								settings: [
									{
										id: 'settings',
										sources: ['law'],
										value: { vendors: 'choice' },
									},
								],
							}),
						],
						services: [
							{
								facts: { accessesDevice: true },
								id: 'ads',
								purpose: 'marketing',
								vendor: 'acme',
							},
							{
								facts: { accessesDevice: true },
								id: 'pixel',
								purpose: 'marketing',
								vendor: 'beta',
							},
						],
					}),
					place: 'XT',
				});
				const rejectThenEnableOps = reduceState(
					[
						vact(1, {
							action: 'refuse',
							expectedRevision: 'root',
							target: { kind: 'purposes', purposes: ['marketing'] },
						}),
						vact(2, {
							action: 'refuse',
							expectedRevision: 'r1',
							target: { kind: 'operations', operations: ['ads', 'pixel'] },
						}),
						vact(3, {
							action: 'grant',
							expectedRevision: 'r2',
							target: { kind: 'operations', operations: ['ads', 'pixel'] },
						}),
					],
					{ policy: twoOpsPolicy }
				);
				const acceptThenDisableOne = reduceState(
					[
						vact(1, {
							action: 'grant',
							expectedRevision: 'root',
							target: { kind: 'purposes', purposes: ['marketing'] },
						}),
						vact(2, {
							action: 'grant',
							expectedRevision: 'r1',
							target: { kind: 'operations', operations: ['ads', 'pixel'] },
						}),
						vact(3, {
							action: 'refuse',
							expectedRevision: 'r2',
							target: { kind: 'operations', operations: ['pixel'] },
						}),
					],
					{ policy: twoOpsPolicy }
				);
				const lockedSiblingPolicy = resolveFrom({
					age: 'unknown',
					at: AT,
					compile: scenarioInput({
						coverage: { XT: [{ effective: { from: T0 }, packs: ['xt'] }] },
						packs: [
							pack({
								activities: {
									'device-access': rule('device-access', {
										default: 'consent',
									}),
									sale: rule('sale', { default: 'opt-out' }),
								},
								appliesTo: ['XT'],
								id: 'xt',
								interpretations: [
									accessesDevice(),
									{
										activity: 'sale',
										id: 'sale-exchange',
										onUnknown: 'ignore',
										sources: ['counsel'],
										when: [{ fact: 'valueExchange', in: ['monetary'] }],
									},
								],
								rights: [
									{
										activities: ['sale'],
										id: 'opt-out-sale',
										key: 'opt-out-sale',
										placement: ['persistent-link'],
										scope: 'both',
										sources: ['law'],
										titles: { en: 'Opt out of sale' },
									},
								],
								settings: [
									{
										id: 'settings',
										sources: ['law'],
										value: { vendors: 'choice' },
									},
								],
							}),
						],
						services: [
							{
								facts: { accessesDevice: true },
								id: 'stats',
								purpose: 'analytics',
								vendor: 'acme',
							},
							{
								facts: { accessesDevice: true, valueExchange: 'monetary' },
								id: 'beacon',
								purpose: 'analytics',
								vendor: 'beta',
							},
						],
					}),
					place: 'XT',
				});
				const lockedSiblingState = reduceState(
					[
						vact(1, {
							action: 'opt-out',
							expectedRevision: 'root',
							target: { kind: 'right', right: 'xt:opt-out-sale' },
						}),
					],
					{ policy: lockedSiblingPolicy }
				);
				const separateGuardianPolicy = resolveFrom({
					age: 'unknown',
					at: AT,
					compile: scenarioInput({
						catalogue: {
							entries: {
								'health-ads': {
									facts: { accessesDevice: false, dataCategories: ['health'] },
									id: 'health-ads',
									purpose: 'marketing',
									vendor: 'beta',
								},
							},
						},
						coverage: { XT: [{ effective: { from: T0 }, packs: ['xt'] }] },
						packs: [
							pack({
								activities: {
									'device-access': rule('device-access', {
										default: 'consent',
									}),
									'sensitive-use': rule('sensitive-use', {
										default: 'consent',
										grantBy: 'guardian',
										separate: true,
									}),
								},
								appliesTo: ['XT'],
								id: 'xt',
								interpretations: [
									accessesDevice(),
									{
										activity: 'sensitive-use',
										id: 'health',
										onUnknown: 'ignore',
										sources: ['counsel'],
										when: [{ fact: 'dataCategories', intersects: ['health'] }],
									},
								],
								settings: [
									{
										id: 'settings',
										sources: ['law'],
										value: { vendors: 'choice' },
									},
								],
							}),
						],
						services: [
							{
								facts: { accessesDevice: true },
								id: 'ads',
								purpose: 'marketing',
								vendor: 'acme',
							},
							{
								catalogue: 'health-ads',
								id: 'health-ads',
								purpose: 'marketing',
								vendor: 'beta',
							},
						],
					}),
					place: 'XT',
				});
				return [
					{
						input: {
							at: AT,
							delivered: nothingDelivered,
							policy: twoOpsPolicy,
							state: rejectThenEnableOps,
							view: { scope: 'device' as const },
						},
						name: 'vendors-choice-purpose-value-after-reject-then-enable-ops',
					},
					{
						input: {
							at: AT,
							delivered: nothingDelivered,
							policy: twoOpsPolicy,
							state: acceptThenDisableOne,
							view: { scope: 'device' as const },
						},
						name: 'vendors-choice-purpose-value-after-accept-then-disable-one',
					},
					{
						input: {
							at: AT,
							delivered: nothingDelivered,
							policy: lockedSiblingPolicy,
							state: lockedSiblingState,
							view: { scope: 'device' as const },
						},
						name: 'vendors-choice-locked-sibling-accept-all',
					},
					{
						input: {
							at: AT,
							delivered: nothingDelivered,
							policy: separateGuardianPolicy,
							state: initialState(),
							view: { scope: 'device' as const },
						},
						name: 'vendors-choice-separate-guardian-sibling-accept-all',
					},
				];
			})(),
			...(() => {
				const categoryEuPolicy = resolveFrom({
					age: 'unknown',
					at: AT,
					compile: scenarioInput({
						coverage: { FR: [{ effective: { from: T0 }, packs: ['eu'] }] },
						packs: [
							pack({
								activities: {
									processing: rule('processing', { default: 'consent' }),
								},
								appliesTo: ['FR'],
								id: 'eu',
								interpretations: [
									{
										activity: 'processing',
										id: 'optional',
										sources: ['law'],
										when: [
											{
												fact: 'purpose',
												in: [
													'functionality',
													'experience',
													'analytics',
													'marketing',
												],
											},
										],
									},
								],
								settings: [
									{
										id: 'settings',
										sources: ['law'],
										value: {
											equalProminence: true,
											firstLayerFloor: 'choice',
											rejectOnFirstLayer: true,
										},
									},
								],
							}),
						],
						services: [],
					}),
					place: 'FR',
				});
				const categoryCaOptInPolicy = resolveFrom({
					age: 'unknown',
					at: AT,
					compile: scenarioInput({
						coverage: {
							'US-CA': [{ effective: { from: T0 }, packs: ['ca'] }],
						},
						packs: [
							pack({
								activities: {
									processing: rule('processing', { default: 'consent' }),
									sale: rule('sale', { default: 'opt-out' }),
								},
								appliesTo: ['US-CA'],
								id: 'ca',
								interpretations: [
									{
										activity: 'processing',
										id: 'optional',
										sources: ['law'],
										when: [
											{
												fact: 'purpose',
												in: [
													'functionality',
													'experience',
													'analytics',
													'marketing',
												],
											},
										],
									},
									{
										activity: 'sale',
										id: 'sale-opt-out',
										sources: ['law'],
										when: [{ fact: 'purpose', in: ['marketing', 'analytics'] }],
									},
								],
								rights: [
									{
										activities: ['sale'],
										id: 'opt-out-sale-share',
										key: 'opt-out-sale-share',
										placement: ['persistent-link', 'settings'],
										scope: 'both',
										sources: ['law'],
										titles: {
											en: 'Do Not Sell or Share My Personal Information',
										},
									},
								],
								settings: [
									{
										id: 'settings',
										sources: ['law'],
										value: {
											equalProminence: true,
											firstLayerFloor: 'choice',
											gpc: [{ activity: 'sale', handling: 'required' }],
											noticeAtCollection: true,
											rejectOnFirstLayer: true,
											signalStatus: true,
										},
									},
								],
							}),
						],
						services: [],
					}),
					place: 'US-CA',
				});
				const rejectedMarketing = reduceState(
					[
						vact(1, {
							action: 'refuse',
							expectedRevision: 'root',
							target: { kind: 'purposes', purposes: ['marketing'] },
						}),
					],
					{ policy: categoryEuPolicy }
				);
				return [
					{
						input: {
							at: AT,
							choicePurposes: ['necessary', 'marketing'] as const,
							delivered: nothingDelivered,
							policy: categoryEuPolicy,
							state: initialState(),
							view: { scope: 'device' as const },
						},
						name: 'category-only-narrowed-marketing',
					},
					{
						input: {
							at: AT,
							choicePurposes: ['necessary'] as const,
							delivered: nothingDelivered,
							policy: categoryEuPolicy,
							state: initialState(),
							view: { scope: 'device' as const },
						},
						name: 'category-only-necessary-only-eu',
					},
					{
						input: {
							at: AT,
							choicePurposes: ['necessary'] as const,
							delivered: nothingDelivered,
							policy: categoryCaOptInPolicy,
							state: initialState(),
							view: { scope: 'device' as const, signalsPresent: true },
						},
						name: 'category-only-necessary-only-ca-opt-in-notice',
					},
					{
						input: {
							at: AT,
							choicePurposes: ['necessary', 'marketing', 'analytics'] as const,
							delivered: nothingDelivered,
							policy: categoryEuPolicy,
							state: rejectedMarketing,
							view: { scope: 'device' as const },
						},
						name: 'category-only-refusal-suppresses-added-category',
					},
				];
			})(),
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
					operations: ['shop-ads', 'purpose:marketing', 'purpose:analytics'],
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
							action: 'opt-back-in',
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
									'analytics',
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
			{
				input: {
					acts: [],
					age: 'unknown',
					at: AT,
					compile: scenarioInput(noServicesNoticeCanObject),
					delivered: { notices: ['first-layer'], objectionRoutes: [] },
					operations: [
						'purpose:analytics',
						'purpose:experience',
						'purpose:functionality',
						'purpose:marketing',
					],
					place: 'CA',
				},
				name: 'notice-floor-objection-settings-delivered',
			},
			{
				input: {
					acts: [
						vact(1, {
							action: 'grant',
							expectedRevision: 'root',
							target: { kind: 'purposes', purposes: ['marketing'] },
						}),
						vact(2, {
							action: 'opt-out',
							actor: {
								authorization: { kind: 'account', ref: 'acct-1' },
								type: 'subject',
							},
							expectedRevision: 'r1',
							observed: {
								pending: [],
								revisions: { device: 'r1', 'known-person': 'root' },
							},
							scope: 'known-person',
							target: { kind: 'right', right: 'xt:opt-out-sale' },
						}),
					],
					age: 'unknown',
					at: AT,
					compile: scenarioInput(xt),
					delivered: { notices: [], objectionRoutes: [] },
					operations: ['ads', 'purpose:marketing'],
					place: 'XT',
				},
				name: 'account-opt-out-with-device-grant',
			},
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
							actor: {
								authorization: { kind: 'account', ref: 'acct-1' },
								type: 'subject',
							},
							expectedRevision: 'r1',
							observed: {
								pending: [],
								revisions: { device: 'r1', 'known-person': 'root' },
							},
							scope: 'known-person',
							target: { kind: 'purposes', purposes: ['marketing'] },
						}),
					],
					age: 'unknown',
					at: AT,
					compile: scenarioInput(xt),
					delivered: { notices: [], objectionRoutes: [] },
					operations: ['ads', 'purpose:marketing'],
					place: 'XT',
				},
				name: 'device-opt-out-with-account-grant',
			},
			{
				input: {
					acts: [
						vact(1, {
							action: 'refuse',
							expectedRevision: 'root',
							target: { kind: 'purposes', purposes: ['marketing'] },
						}),
						vact(2, {
							action: 'grant',
							actor: {
								authorization: { kind: 'account', ref: 'acct-1' },
								type: 'subject',
							},
							expectedRevision: 'r1',
							observed: {
								pending: [],
								revisions: { device: 'r1', 'known-person': 'root' },
							},
							scope: 'known-person',
							target: { kind: 'purposes', purposes: ['marketing'] },
						}),
					],
					age: 'unknown',
					at: AT,
					compile: scenarioInput(xt),
					delivered: { notices: [], objectionRoutes: [] },
					operations: ['ads', 'purpose:marketing'],
					place: 'XT',
				},
				name: 'account-grant-over-older-device-refusal',
			},
			{
				input: {
					acts: [
						vact(1, {
							action: 'refuse',
							actor: {
								authorization: { kind: 'account', ref: 'acct-1' },
								type: 'subject',
							},
							expectedRevision: 'root',
							scope: 'known-person',
							target: { kind: 'purposes', purposes: ['marketing'] },
						}),
						vact(2, {
							action: 'grant',
							expectedRevision: 'r1',
							observed: {
								pending: [],
								revisions: { device: 'root', 'known-person': 'r1' },
							},
							scope: 'device',
							target: { kind: 'purposes', purposes: ['marketing'] },
						}),
					],
					age: 'unknown',
					at: AT,
					compile: scenarioInput(xt),
					delivered: { notices: [], objectionRoutes: [] },
					operations: ['ads', 'purpose:marketing'],
					place: 'XT',
				},
				name: 'device-grant-over-older-account-refusal',
			},
			{
				input: {
					acts: [
						vact(1, {
							action: 'grant',
							expectedRevision: 'root',
							target: { kind: 'purposes', purposes: ['marketing'] },
						}),
						vact(2, {
							action: 'opt-out',
							expectedRevision: 'r1',
							target: { kind: 'right', right: 'xt:opt-out-sale' },
						}),
						vact(3, {
							action: 'opt-out',
							actor: {
								authorization: { kind: 'account', ref: 'acct-1' },
								type: 'subject',
							},
							expectedRevision: 'r2',
							observed: {
								pending: [],
								revisions: { device: 'r2', 'known-person': 'root' },
							},
							scope: 'known-person',
							target: { kind: 'right', right: 'xt:opt-out-sale' },
						}),
						vact(4, {
							action: 'opt-back-in',
							actor: {
								authorization: { kind: 'account', ref: 'acct-1' },
								type: 'subject',
							},
							expectedRevision: 'r3',
							observed: {
								pending: [],
								revisions: { device: 'r2', 'known-person': 'r3' },
							},
							scope: 'known-person',
							target: { kind: 'right', right: 'xt:opt-out-sale' },
						}),
					],
					age: 'unknown',
					at: AT,
					compile: scenarioInput(xt),
					delivered: { notices: [], objectionRoutes: [] },
					operations: ['ads', 'purpose:marketing'],
					place: 'XT',
				},
				name: 'lifted-account-right-with-device-right-active',
			},
			...(() => {
				const choiceScenario: Scenario = {
					coverage: { XT: [{ effective: { from: T0 }, packs: ['xt'] }] },
					packs: [
						pack({
							activities: {
								'device-access': rule('device-access', { default: 'consent' }),
							},
							appliesTo: ['XT'],
							id: 'xt',
							interpretations: [accessesDevice()],
							settings: [
								{
									id: 'settings',
									sources: ['law'],
									value: { vendors: 'choice' },
								},
							],
						}),
					],
					services: [
						{
							facts: { accessesDevice: true },
							id: 'ads',
							purpose: 'marketing',
							vendor: 'acme',
						},
						{
							facts: { accessesDevice: true },
							id: 'pixel',
							purpose: 'marketing',
							vendor: 'beta',
						},
					],
				};
				const base = {
					age: 'unknown' as const,
					at: AT,
					compile: scenarioInput(choiceScenario),
					delivered: { notices: [], objectionRoutes: [] },
					operations: ['ads', 'pixel', 'purpose:marketing'],
					place: 'XT',
				};
				const guardianChoiceScenario: Scenario = {
					coverage: { XT: [{ effective: { from: T0 }, packs: ['xt'] }] },
					packs: [
						pack({
							activities: {
								'device-access': rule('device-access', { default: 'consent' }),
								'sensitive-use': rule('sensitive-use', {
									default: 'consent',
									raises: [
										{
											grantBy: 'guardian',
											id: 'guardian-only',
											requirement: 'consent',
											sources: ['law'],
										},
									],
								}),
							},
							appliesTo: ['XT'],
							id: 'xt',
							interpretations: [
								accessesDevice(),
								{
									activity: 'sensitive-use',
									id: 'health',
									onUnknown: 'ignore',
									sources: ['counsel'],
									when: [{ fact: 'dataCategories', intersects: ['health'] }],
								},
							],
							settings: [
								{
									id: 'settings',
									sources: ['law'],
									value: { vendors: 'choice' },
								},
							],
						}),
					],
					services: [
						{
							facts: { accessesDevice: true },
							id: 'ads',
							purpose: 'marketing',
							vendor: 'acme',
						},
						{
							facts: { accessesDevice: true, dataCategories: ['health'] },
							id: 'health-ads',
							purpose: 'marketing',
							vendor: 'beta',
						},
					],
				};
				return [
					{
						input: {
							...base,
							acts: [
								vact(1, {
									action: 'grant',
									expectedRevision: 'root',
									target: { kind: 'operations', operations: ['ads'] },
								}),
							],
						},
						name: 'vendors-choice-one-op-keeps-purpose-closed',
					},
					{
						input: {
							...base,
							acts: [
								vact(1, {
									action: 'grant',
									expectedRevision: 'root',
									target: { kind: 'operations', operations: ['ads', 'pixel'] },
								}),
							],
						},
						name: 'vendors-choice-all-ops-open-purpose',
					},
					{
						input: {
							...base,
							acts: [
								vact(1, {
									action: 'grant',
									expectedRevision: 'root',
									target: { kind: 'purposes', purposes: ['marketing'] },
								}),
								vact(2, {
									action: 'grant',
									expectedRevision: 'r1',
									target: { kind: 'operations', operations: ['ads', 'pixel'] },
								}),
								vact(3, {
									action: 'refuse',
									expectedRevision: 'r2',
									target: { kind: 'operations', operations: ['ads'] },
								}),
							],
						},
						name: 'vendors-choice-refusing-one-op-closes-purpose',
					},
					{
						input: {
							acts: [
								vact(1, {
									action: 'grant',
									expectedRevision: 'root',
									target: { kind: 'purposes', purposes: ['marketing'] },
								}),
								vact(2, {
									action: 'grant',
									expectedRevision: 'r1',
									target: {
										kind: 'operations',
										operations: ['ads', 'health-ads'],
									},
								}),
							],
							age: 'unknown' as const,
							at: AT,
							compile: scenarioInput(guardianChoiceScenario),
							delivered: { notices: [], objectionRoutes: [] },
							operations: ['ads', 'health-ads', 'purpose:marketing'],
							place: 'XT',
						},
						name: 'vendors-choice-guardian-sibling-keeps-purpose-closed',
					},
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
									target: { kind: 'operations', operations: ['stats'] },
								}),
							],
							age: 'unknown' as const,
							at: AT,
							compile: scenarioInput({
								coverage: {
									XT: [{ effective: { from: T0 }, packs: ['xt'] }],
								},
								packs: [
									pack({
										activities: {
											'device-access': rule('device-access', {
												default: 'consent',
											}),
											sale: rule('sale', { default: 'opt-out' }),
										},
										appliesTo: ['XT'],
										id: 'xt',
										interpretations: [
											accessesDevice(),
											{
												activity: 'sale',
												id: 'sale-exchange',
												onUnknown: 'ignore',
												sources: ['counsel'],
												when: [{ fact: 'valueExchange', in: ['monetary'] }],
											},
										],
										rights: [
											{
												activities: ['sale'],
												id: 'opt-out-sale',
												key: 'opt-out-sale',
												placement: ['persistent-link'],
												scope: 'both',
												sources: ['law'],
												titles: { en: 'Opt out of sale' },
											},
										],
										settings: [
											{
												id: 'settings',
												sources: ['law'],
												value: { vendors: 'choice' },
											},
										],
									}),
								],
								services: [
									{
										facts: { accessesDevice: true },
										id: 'stats',
										purpose: 'analytics',
										vendor: 'acme',
									},
									{
										facts: { accessesDevice: true, valueExchange: 'monetary' },
										id: 'beacon',
										purpose: 'analytics',
										vendor: 'beta',
									},
								],
							}),
							delivered: { notices: [], objectionRoutes: [] },
							operations: ['stats', 'beacon', 'purpose:analytics'],
							place: 'XT',
						},
						name: 'vendors-choice-locked-sibling-opens-purpose',
					},
					{
						input: {
							acts: [
								vact(1, {
									action: 'grant',
									expectedRevision: 'root',
									target: { kind: 'purposes', purposes: ['analytics'] },
								}),
								vact(2, {
									action: 'grant',
									expectedRevision: 'r1',
									target: { kind: 'operations', operations: ['beacon'] },
								}),
								vact(3, {
									action: 'opt-out',
									expectedRevision: 'r2',
									target: { kind: 'right', right: 'xt:opt-out-sale' },
								}),
							],
							age: 'unknown' as const,
							at: AT,
							compile: scenarioInput({
								coverage: {
									XT: [{ effective: { from: T0 }, packs: ['xt'] }],
								},
								packs: [
									pack({
										activities: {
											'device-access': rule('device-access', {
												default: 'consent',
											}),
											sale: rule('sale', { default: 'opt-out' }),
										},
										appliesTo: ['XT'],
										id: 'xt',
										interpretations: [
											accessesDevice(),
											{
												activity: 'sale',
												id: 'sale-exchange',
												onUnknown: 'ignore',
												sources: ['counsel'],
												when: [{ fact: 'valueExchange', in: ['monetary'] }],
											},
										],
										rights: [
											{
												activities: ['sale'],
												id: 'opt-out-sale',
												key: 'opt-out-sale',
												placement: ['persistent-link'],
												scope: 'both',
												sources: ['law'],
												titles: { en: 'Opt out of sale' },
											},
										],
										settings: [
											{
												id: 'settings',
												sources: ['law'],
												value: { vendors: 'choice' },
											},
										],
									}),
								],
								services: [
									{
										facts: { accessesDevice: true, valueExchange: 'monetary' },
										id: 'beacon',
										purpose: 'analytics',
										vendor: 'beta',
									},
								],
							}),
							delivered: { notices: [], objectionRoutes: [] },
							operations: ['beacon', 'purpose:analytics'],
							place: 'XT',
						},
						name: 'vendors-choice-all-locked-keeps-purpose-closed',
					},
					{
						input: {
							acts: [
								vact(1, {
									action: 'grant',
									expectedRevision: 'root',
									target: { kind: 'purposes', purposes: ['marketing'] },
								}),
								vact(2, {
									action: 'grant',
									expectedRevision: 'r1',
									target: { kind: 'operations', operations: ['ads'] },
								}),
							],
							age: 'unknown' as const,
							at: AT,
							compile: scenarioInput({
								catalogue: {
									entries: {
										'health-ads': {
											facts: {
												accessesDevice: false,
												dataCategories: ['health'],
											},
											id: 'health-ads',
											purpose: 'marketing',
											vendor: 'beta',
										},
									},
								},
								coverage: {
									XT: [{ effective: { from: T0 }, packs: ['xt'] }],
								},
								packs: [
									pack({
										activities: {
											'device-access': rule('device-access', {
												default: 'consent',
											}),
											'sensitive-use': rule('sensitive-use', {
												default: 'consent',
												grantBy: 'guardian',
												separate: true,
											}),
										},
										appliesTo: ['XT'],
										id: 'xt',
										interpretations: [
											accessesDevice(),
											{
												activity: 'sensitive-use',
												id: 'health',
												onUnknown: 'ignore',
												sources: ['counsel'],
												when: [
													{ fact: 'dataCategories', intersects: ['health'] },
												],
											},
										],
										settings: [
											{
												id: 'settings',
												sources: ['law'],
												value: { vendors: 'choice' },
											},
										],
									}),
								],
								services: [
									{
										facts: { accessesDevice: true },
										id: 'ads',
										purpose: 'marketing',
										vendor: 'acme',
									},
									{
										catalogue: 'health-ads',
										id: 'health-ads',
										purpose: 'marketing',
										vendor: 'beta',
									},
								],
							}),
							delivered: { notices: [], objectionRoutes: [] },
							operations: ['ads', 'health-ads', 'purpose:marketing'],
							place: 'XT',
						},
						name: 'vendors-choice-separate-guardian-sibling-keeps-purpose-closed',
					},
				];
			})(),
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
			...(
				[
					['adapter-where-inside', 'DE'],
					['adapter-where-outside', 'GB'],
					['adapter-where-specific-wins', 'FR'],
					['adapter-where-unknown-place', null],
				] as const
			).map(([name, place]) => ({
				input: {
					age: 'unknown' as const,
					at: AT,
					compile: scenarioInput(adapterWhereScenario),
					place,
				},
				name,
			})),
			...(
				[
					['adapter-disabled-world-keeps-unknown', null],
					['adapter-disabled-world-keeps-other', 'DE'],
					['adapter-disabled-country-off', 'FR'],
					['adapter-disabled-subdivision-re-enabled', 'FR-IDF'],
				] as const
			).map(([name, place]) => ({
				input: {
					age: 'unknown' as const,
					at: AT,
					compile: scenarioInput(adapterDisabledScenario),
					place,
				},
				name,
			})),
		],
		state: [
			{
				input: {
					policy: xtPolicy,
					steps: [
						{
							act: vact(1, {
								action: 'grant',
								expectedRevision: 'root',
								target: { kind: 'purposes', purposes: ['marketing'] },
							}),
						},
						{
							act: vact(2, {
								action: 'withdraw',
								expectedRevision: 'r1',
								target: { kind: 'purposes', purposes: ['marketing'] },
							}),
						},
						{
							act: vact(3, {
								action: 'grant',
								expectedRevision: 'r2',
								target: { kind: 'operations', operations: ['ads'] },
							}),
						},
						{
							act: vact(4, {
								action: 'refuse',
								expectedRevision: 'r3',
								target: { kind: 'operations', operations: ['ads'] },
							}),
						},
					],
				},
				name: 'grant-refuse-withdraw',
			},
			{
				input: {
					policy: xtPolicy,
					steps: [
						{
							act: vact(1, {
								action: 'opt-out',
								expectedRevision: 'root',
								target: { kind: 'right', right: 'xt:opt-out-sale' },
							}),
						},
						{
							act: vact(2, {
								action: 'opt-back-in',
								expectedRevision: 'r1',
								target: { kind: 'right', right: 'xt:opt-out-sale' },
							}),
						},
					],
				},
				name: 'opt-out-and-lift',
			},
			{
				input: {
					policy: caTwoStepPolicy,
					steps: [
						{
							act: vact(1, {
								action: 'opt-out',
								expectedRevision: 'root',
								target: { kind: 'right', right: 'us-ca:opt-out-sale' },
							}),
						},
						{
							act: vact(2, {
								action: 'opt-back-in',
								expectedRevision: 'r1',
								requestId: 'req-lift',
								step: 1,
								target: { kind: 'right', right: 'us-ca:opt-out-sale' },
							}),
							recordedAt: '2026-05-01T00:01:00Z',
						},
						{
							act: vact(3, {
								action: 'opt-back-in',
								expectedRevision: 'r2',
								observed: {
									pending: [],
									revisions: { device: 'r1', 'known-person': 'root' },
								},
								requestId: 'req-lift',
								step: 2,
								target: { kind: 'right', right: 'us-ca:opt-out-sale' },
							}),
							recordedAt: '2026-05-01T00:05:00Z',
						},
					],
				},
				name: 'two-step-opt-back-in',
			},
			{
				input: {
					policy: caPolicy,
					steps: [
						{
							act: vact(1, {
								action: 'signal',
								expectedRevision: 'root',
								source: 'signal',
								target: {
									bindings: [{ activity: 'sale', right: 'us-ca:opt-out-sale' }],
									kind: 'signal',
									signal: 'gpc',
								},
							}),
						},
						{
							act: vact(2, {
								action: 'opt-back-in',
								expectedRevision: 'r1',
								target: { kind: 'right', right: 'us-ca:opt-out-sale' },
							}),
						},
						{
							act: vact(3, {
								action: 'grant',
								expectedRevision: 'r2',
								observedSignals: [],
								target: { kind: 'purposes', purposes: ['marketing'] },
							}),
						},
						{
							act: vact(4, {
								action: 'signal',
								expectedRevision: 'r3',
								source: 'signal',
								target: {
									bindings: [{ activity: 'sale', right: 'us-ca:opt-out-sale' }],
									kind: 'signal',
									signal: 'gpc',
								},
							}),
						},
					],
				},
				name: 'gpc-signal',
			},
			{
				input: {
					policy: caPolicy,
					steps: [
						{
							act: vact(1, {
								action: 'signal',
								expectedRevision: 'root',
								source: 'signal',
								target: {
									bindings: [{ activity: 'sale', right: 'us-ca:opt-out-sale' }],
									kind: 'signal',
									signal: 'gpc',
								},
							}),
						},
						{
							act: vact(2, {
								action: 'opt-back-in',
								expectedRevision: 'r1',
								target: { kind: 'right', right: 'us-ca:opt-out-sale' },
							}),
						},
						{
							act: vact(3, {
								action: 'grant',
								expectedRevision: 'r2',
								observedSignals: [],
								target: { kind: 'purposes', purposes: ['marketing'] },
							}),
							receipt: { gpc: true },
						},
					],
				},
				name: 'receipt-time-gpc',
			},
			{
				input: {
					policy: xtPolicy,
					steps: [
						{
							act: vact(1, {
								action: 'grant',
								expectedRevision: 'root',
								target: { kind: 'purposes', purposes: ['marketing'] },
							}),
						},
						{
							act: vact(1, {
								action: 'grant',
								expectedRevision: 'root',
								target: { kind: 'purposes', purposes: ['marketing'] },
							}),
						},
						{
							act: vact(2, {
								action: 'refuse',
								expectedRevision: 'r1',
								target: { kind: 'purposes', purposes: ['marketing'] },
							}),
						},
						{
							act: vact(3, {
								action: 'grant',
								expectedRevision: 'r1',
								observed: {
									pending: [],
									revisions: { device: 'r1', 'known-person': 'root' },
								},
								target: { kind: 'purposes', purposes: ['marketing'] },
							}),
						},
					],
				},
				name: 'duplicate-and-revision-conflict',
			},
			{
				input: {
					policy: francePolicy,
					steps: [
						{
							act: vact(1, {
								action: 'object',
								expectedRevision: 'root',
								target: { kind: 'operations', operations: ['stats'] },
							}),
						},
						{
							act: vact(2, {
								action: 'opt-back-in',
								expectedRevision: 'r1',
								target: { kind: 'operations', operations: ['stats'] },
							}),
						},
					],
				},
				name: 'object-and-lift',
			},
			{
				input: {
					policy: caPolicy,
					steps: [
						{
							act: vact(1, {
								action: 'acknowledge',
								expectedRevision: 'root',
								target: {
									kind: 'notice',
									notice: caDeviceNotice.id,
									version: caDeviceNotice.version,
								},
							}),
						},
						{
							act: vact(2, {
								action: 'dismiss',
								expectedRevision: 'r1',
								target: { kind: 'prompt' },
							}),
						},
					],
				},
				name: 'acknowledge-and-dismiss',
			},
			{
				input: {
					policy: limitPolicy,
					steps: [
						{
							act: vact(1, {
								action: 'limit',
								expectedRevision: 'root',
								target: { kind: 'right', right: 'xt-limit:limit-sensitive' },
							}),
						},
						{
							act: vact(2, {
								action: 'opt-back-in',
								expectedRevision: 'r1',
								target: { kind: 'right', right: 'xt-limit:limit-sensitive' },
							}),
						},
					],
				},
				name: 'limit-and-lift',
			},
			{
				input: {
					policy: separatePolicy,
					steps: [
						{
							act: vact(1, {
								action: 'grant',
								expectedRevision: 'root',
								target: {
									activity: 'profiling',
									kind: 'separate',
									operation: 'ads',
									purpose: 'marketing',
								},
							}),
						},
						{
							act: vact(2, {
								action: 'refuse',
								expectedRevision: 'r1',
								target: {
									activity: 'profiling',
									kind: 'separate',
									operation: 'ads',
									purpose: 'marketing',
								},
							}),
						},
						{
							act: vact(3, {
								action: 'grant',
								expectedRevision: 'r2',
								target: {
									activity: 'profiling',
									kind: 'separate',
									operation: 'ads',
									purpose: 'marketing',
								},
							}),
						},
					],
				},
				name: 'separate-grant-and-refusal',
			},
			{
				input: {
					policy: caTwoStepPolicy,
					steps: [
						{
							act: vact(1, {
								action: 'opt-out',
								expectedRevision: 'root',
								target: { kind: 'right', right: 'us-ca:opt-out-sale' },
							}),
						},
						{
							act: vact(2, {
								action: 'opt-back-in',
								expectedRevision: 'r1',
								requestId: 'req-lift',
								step: 1,
								target: { kind: 'right', right: 'us-ca:opt-out-sale' },
							}),
							recordedAt: '2026-05-01T00:01:00Z',
						},
						{
							act: vact(3, {
								action: 'opt-back-in',
								expectedRevision: 'r1',
								idempotencyKey: 'req-lift#2-mismatch',
								observed: {
									pending: [],
									revisions: { device: 'r1', 'known-person': 'root' },
								},
								requestId: 'req-lift',
								step: 2,
								target: { kind: 'right', right: 'us-ca:opt-out-sale' },
							}),
							recordedAt: '2026-05-01T00:05:00Z',
						},
						{
							act: vact(4, {
								action: 'opt-back-in',
								expectedRevision: 'r2',
								idempotencyKey: 'req-lift#2-expired',
								observed: {
									pending: [],
									revisions: { device: 'r1', 'known-person': 'root' },
								},
								requestId: 'req-lift',
								step: 2,
								target: { kind: 'right', right: 'us-ca:opt-out-sale' },
							}),
							recordedAt: '2026-05-01T00:16:01Z',
						},
					],
				},
				name: 'two-step-opt-back-in-errors',
			},
			{
				input: {
					policy: xtPolicy,
					steps: [
						{
							act: vact(1, {
								action: 'grant',
								adapters: [
									{
										kind: 'iab-tcf',
										nativeInput: '2~89~dv.2577',
										output: 'CP-INITIAL-TC-STRING',
										version: '1',
									},
									{
										kind: 'google-consent-mode',
										nativeInput: null,
										output: 'ad_storage=granted',
										version: '1',
									},
								],
								expectedRevision: 'root',
								target: { kind: 'purposes', purposes: ['marketing'] },
							}),
						},
						{
							act: vact(2, {
								action: 'grant',
								adapters: [
									{
										kind: 'iab-tcf',
										nativeInput: null,
										output: 'CP-REPLACED-TC-STRING',
										version: '1',
									},
								],
								expectedRevision: 'r1',
								target: { kind: 'purposes', purposes: ['analytics'] },
							}),
						},
						{
							act: vact(3, {
								action: 'refuse',
								expectedRevision: 'r2',
								target: { kind: 'purposes', purposes: ['marketing'] },
							}),
						},
					],
				},
				name: 'adapter-record-store-replace-drop',
			},
			{
				input: {
					policy: xtPolicy,
					steps: [
						{
							act: vact(1, {
								action: 'grant',
								adapters: [
									{
										kind: 'iab-tcf',
										nativeInput: '2~89~dv.2577',
										output: 'CP-KEPT-TC-STRING',
										version: '1',
									},
								],
								expectedRevision: 'root',
								target: { kind: 'purposes', purposes: ['marketing'] },
							}),
						},
						{
							act: vact(2, {
								action: 'dismiss',
								expectedRevision: 'r1',
								target: { kind: 'prompt' },
							}),
						},
						{
							act: vact(3, {
								action: 'grant',
								adapters: [
									{
										kind: 'iab-tcf',
										nativeInput: null,
										output: 'CP-REFUSED-TC-STRING',
										version: '1',
									},
								],
								expectedRevision: 'r2',
								target: { kind: 'purposes', purposes: ['analytics'] },
								verification: 'mismatch',
							}),
						},
						{
							act: vact(1, {
								action: 'grant',
								adapters: [
									{
										kind: 'iab-tcf',
										nativeInput: null,
										output: 'CP-DUPLICATE-TC-STRING',
										version: '1',
									},
								],
								expectedRevision: 'root',
								target: { kind: 'purposes', purposes: ['marketing'] },
							}),
						},
					],
				},
				name: 'adapter-record-keep-and-refused',
			},
			{
				input: {
					policy: francePolicy,
					steps: [
						{
							act: vact(1, {
								action: 'grant',
								adapters: [
									{
										kind: 'iab-tcf',
										nativeInput: '2~89~dv.2577',
										output: 'CP-OBJ-TC-1',
										version: '1',
									},
								],
								expectedRevision: 'root',
								target: { kind: 'purposes', purposes: ['analytics'] },
							}),
						},
						{
							act: vact(2, {
								action: 'object',
								expectedRevision: 'r1',
								target: { kind: 'operations', operations: ['stats'] },
							}),
						},
						{
							act: vact(3, {
								action: 'object',
								adapters: [
									{
										kind: 'iab-tcf',
										nativeInput: null,
										output: 'CP-OBJ-TC-2',
										version: '1',
									},
								],
								expectedRevision: 'r2',
								target: { kind: 'operations', operations: ['stats'] },
							}),
						},
						{
							act: vact(4, {
								action: 'opt-back-in',
								expectedRevision: 'r3',
								target: { kind: 'operations', operations: ['stats'] },
							}),
						},
					],
				},
				name: 'adapter-record-drop-on-object-and-lift',
			},
			{
				input: {
					policy: caTwoStepPolicy,
					steps: [
						{
							act: vact(1, {
								action: 'grant',
								adapters: [
									{
										kind: 'iab-tcf',
										nativeInput: null,
										output: 'CP-RIGHT-TC-1',
										version: '1',
									},
								],
								expectedRevision: 'root',
								target: { kind: 'purposes', purposes: ['analytics'] },
							}),
						},
						{
							act: vact(2, {
								action: 'grant',
								expectedRevision: 'r1',
								target: { kind: 'purposes', purposes: ['analytics'] },
							}),
						},
						{
							act: vact(3, {
								action: 'opt-out',
								adapters: [
									{
										kind: 'iab-tcf',
										nativeInput: null,
										output: 'CP-RIGHT-TC-2',
										version: '1',
									},
								],
								expectedRevision: 'r2',
								target: { kind: 'right', right: 'us-ca:opt-out-sale' },
							}),
						},
						{
							act: vact(4, {
								action: 'opt-back-in',
								expectedRevision: 'r3',
								requestId: 'req-two-step',
								step: 1,
								target: { kind: 'right', right: 'us-ca:opt-out-sale' },
							}),
							recordedAt: '2026-05-01T00:01:00Z',
						},
						{
							act: vact(5, {
								action: 'opt-back-in',
								expectedRevision: 'r4',
								observed: {
									pending: [],
									revisions: { device: 'r3', 'known-person': 'root' },
								},
								requestId: 'req-two-step',
								step: 2,
								target: { kind: 'right', right: 'us-ca:opt-out-sale' },
							}),
							recordedAt: '2026-05-01T00:02:00Z',
						},
						{
							act: vact(6, {
								action: 'grant',
								adapters: [
									{
										kind: 'iab-tcf',
										nativeInput: null,
										output: 'CP-RIGHT-TC-3',
										version: '1',
									},
								],
								expectedRevision: 'r5',
								target: { kind: 'purposes', purposes: ['analytics'] },
							}),
						},
						{
							act: vact(7, {
								action: 'opt-out',
								expectedRevision: 'r6',
								target: { kind: 'right', right: 'us-ca:opt-out-sale' },
							}),
						},
					],
				},
				name: 'adapter-record-repeat-opt-out-and-two-step-opt-back-in',
			},
			{
				input: {
					policy: limitPolicy,
					steps: [
						{
							act: vact(1, {
								action: 'grant',
								adapters: [
									{
										kind: 'iab-tcf',
										nativeInput: null,
										output: 'CP-LIMIT-TC-1',
										version: '1',
									},
								],
								expectedRevision: 'root',
								target: { kind: 'purposes', purposes: ['analytics'] },
							}),
						},
						{
							act: vact(2, {
								action: 'limit',
								expectedRevision: 'r1',
								target: { kind: 'right', right: 'xt-limit:limit-sensitive' },
							}),
						},
						{
							act: vact(3, {
								action: 'limit',
								adapters: [
									{
										kind: 'iab-tcf',
										nativeInput: null,
										output: 'CP-LIMIT-TC-2',
										version: '1',
									},
								],
								expectedRevision: 'r2',
								target: { kind: 'right', right: 'xt-limit:limit-sensitive' },
							}),
						},
						{
							act: vact(4, {
								action: 'opt-back-in',
								expectedRevision: 'r3',
								target: { kind: 'right', right: 'xt-limit:limit-sensitive' },
							}),
						},
					],
				},
				name: 'adapter-record-drop-on-limit-and-lift',
			},
			{
				input: {
					policy: caPolicy,
					steps: [
						{
							act: vact(1, {
								action: 'grant',
								adapters: [
									{
										kind: 'iab-tcf',
										nativeInput: null,
										output: 'CP-SIG-TC-1',
										version: '1',
									},
								],
								expectedRevision: 'root',
								target: { kind: 'purposes', purposes: ['analytics'] },
							}),
						},
						{
							act: vact(2, {
								action: 'signal',
								expectedRevision: 'r1',
								source: 'signal',
								target: {
									bindings: [{ activity: 'sale', right: 'us-ca:opt-out-sale' }],
									kind: 'signal',
									signal: 'gpc',
								},
							}),
						},
						{
							act: vact(3, {
								action: 'grant',
								adapters: [
									{
										kind: 'iab-tcf',
										nativeInput: null,
										output: 'CP-SIG-TC-2',
										version: '1',
									},
								],
								expectedRevision: 'r2',
								target: { kind: 'purposes', purposes: ['analytics'] },
							}),
						},
						{
							act: vact(4, {
								action: 'signal',
								expectedRevision: 'r3',
								source: 'signal',
								target: {
									bindings: [{ activity: 'sale', right: 'us-ca:opt-out-sale' }],
									kind: 'signal',
									signal: 'gpc',
								},
							}),
						},
						{
							act: vact(5, {
								action: 'opt-back-in',
								expectedRevision: 'r3',
								target: { kind: 'right', right: 'us-ca:opt-out-sale' },
							}),
						},
					],
				},
				name: 'adapter-record-drop-on-signal-and-lift',
			},
			{
				input: {
					policy: caPolicy,
					steps: [
						{
							act: vact(1, {
								action: 'grant',
								adapters: [
									{
										kind: 'iab-tcf',
										nativeInput: '2~89~dv.2577',
										output: 'CP-KEEP-ALL-TC',
										version: '1',
									},
								],
								expectedRevision: 'root',
								target: { kind: 'purposes', purposes: ['analytics'] },
							}),
						},
						{
							act: vact(2, {
								action: 'acknowledge',
								expectedRevision: 'r1',
								target: {
									kind: 'notice',
									notice: caDeviceNotice.id,
									version: caDeviceNotice.version,
								},
							}),
						},
						{
							act: vact(3, {
								action: 'dismiss',
								expectedRevision: 'r2',
								target: { kind: 'prompt' },
							}),
						},
						{
							act: vact(4, {
								action: 'respond',
								actor: { type: 'business' },
								expectedRevision: 'r3',
								target: { kind: 'prompt' },
							}),
						},
						{
							act: vact(5, {
								action: 'grant',
								expectedRevision: 'r4',
								target: { kind: 'purposes', purposes: [] },
							}),
						},
						{
							act: vact(6, {
								action: 'refuse',
								expectedRevision: 'r5',
								target: { kind: 'operations', operations: [] },
							}),
						},
						{
							act: vact(7, {
								action: 'object',
								expectedRevision: 'r6',
								target: { kind: 'operations', operations: [] },
							}),
						},
					],
				},
				name: 'adapter-record-keep-non-decision-acts',
			},
			{
				input: {
					policy: caSignedPermissionPolicy,
					steps: [
						{
							act: vact(1, {
								action: 'grant',
								adapters: [
									{
										kind: 'iab-tcf',
										nativeInput: null,
										output: 'CP-DEV-BEFORE',
										version: '1',
									},
								],
								expectedRevision: 'root',
								scope: 'device',
								target: { kind: 'purposes', purposes: ['analytics'] },
							}),
						},
						{
							act: vact(2, {
								action: 'grant',
								actor: {
									authorization: { kind: 'account', ref: 'acct-1' },
									type: 'subject',
								},
								adapters: [
									{
										kind: 'iab-tcf',
										nativeInput: null,
										output: 'CP-KP-BEFORE',
										version: '1',
									},
								],
								expectedRevision: 'root',
								observed: {
									pending: [],
									revisions: { device: 'r1', 'known-person': 'root' },
								},
								scope: 'known-person',
								target: { kind: 'purposes', purposes: ['analytics'] },
							}),
						},
						{
							act: vact(3, {
								action: 'opt-out',
								actor: {
									authorization: { kind: 'account', ref: 'acct-1' },
									type: 'agent',
								},
								adapters: [
									{
										kind: 'iab-tcf',
										nativeInput: null,
										output: 'CP-KP-AGENT-DISCARDED',
										version: '1',
									},
								],
								expectedRevision: 'r2',
								scope: 'known-person',
								target: { kind: 'right', right: 'us-ca:opt-out-sale' },
							}),
						},
					],
				},
				name: 'adapter-record-scope-fallback-discards',
			},
			{
				// One save in three chained parts, built before another tab's
				// refusal was seen: the middle part is refused, the last takes
				// effect on its own targets, and the record it carries is not
				// stored.
				input: {
					policy: separatePolicy,
					steps: [
						{
							act: vact(1, {
								action: 'grant',
								adapters: [
									{
										kind: 'iab-tcf',
										nativeInput: null,
										output: 'CP-PARTIAL-OLD',
										version: '1',
									},
								],
								expectedRevision: 'root',
								target: { kind: 'purposes', purposes: ['analytics'] },
							}),
						},
						{
							act: vact(2, {
								action: 'refuse',
								expectedRevision: 'r1',
								target: {
									activity: 'profiling',
									kind: 'separate',
									operation: 'ads',
									purpose: 'marketing',
								},
							}),
						},
						...(
							[
								{ kind: 'purposes', purposes: ['analytics'] },
								{
									activity: 'profiling',
									kind: 'separate',
									operation: 'ads',
									purpose: 'marketing',
								},
								{
									activity: 'profiling',
									kind: 'separate',
									operation: 'purpose:marketing',
									purpose: 'marketing',
								},
							] satisfies Act['target'][]
						).map((target, index) => ({
							act: vact(3 + index, {
								action: 'grant',
								...(index === 2 && {
									adapters: [
										{
											kind: 'iab-tcf' as const,
											nativeInput: null,
											output: 'CP-PARTIAL-NEW',
											version: '1',
										},
									],
								}),
								expectedRevision: index === 0 ? 'r1' : 'pending:save',
								idempotencyKey: `save#${index}`,
								observed: {
									pending: [],
									revisions: { device: 'r1', 'known-person': 'root' },
								},
								requestId: 'save',
								target,
							}),
						})),
					],
				},
				name: 'adapter-record-partial-save-discards',
			},
			{
				// An account-scoped act built at expectedRevision 'root' whose observed
				// device revision is at or past a lifted device GPC signal marks that
				// device signal absentAfterOptBackIn: true.
				input: {
					policy: caTwoStepPolicy,
					steps: [
						{
							act: vact(1, {
								action: 'signal',
								expectedRevision: 'root',
								observedSignals: ['gpc'],
								source: 'signal',
								target: {
									bindings: [{ activity: 'sale', right: 'us-ca:opt-out-sale' }],
									kind: 'signal',
									signal: 'gpc',
								},
							}),
						},
						{
							act: vact(2, {
								action: 'opt-back-in',
								expectedRevision: 'r1',
								requestId: 'lift-dev',
								step: 1,
								target: { kind: 'right', right: 'us-ca:opt-out-sale' },
							}),
						},
						{
							act: vact(3, {
								action: 'opt-back-in',
								expectedRevision: 'r2',
								requestId: 'lift-dev',
								step: 2,
								target: { kind: 'right', right: 'us-ca:opt-out-sale' },
							}),
						},
						{
							act: vact(4, {
								action: 'opt-out',
								actor: {
									authorization: { kind: 'account', ref: 'acct-1' },
									type: 'subject',
								},
								expectedRevision: 'root',
								observed: {
									pending: [],
									revisions: { device: 'r3', 'known-person': 'root' },
								},
								observedSignals: [],
								scope: 'known-person',
								target: { kind: 'right', right: 'us-ca:opt-out-sale' },
							}),
						},
					],
				},
				name: 'signal-absence-cross-scope-observed',
			},
			{
				// An account-scoped act whose account revision is past a device lift
				// ('r4' >= 'r3') but whose observed device revision is before it
				// ('r1' < 'r3') must leave the device signal absentAfterOptBackIn: false.
				input: {
					policy: caTwoStepPolicy,
					steps: [
						{
							act: vact(1, {
								action: 'signal',
								expectedRevision: 'root',
								observedSignals: ['gpc'],
								source: 'signal',
								target: {
									bindings: [{ activity: 'sale', right: 'us-ca:opt-out-sale' }],
									kind: 'signal',
									signal: 'gpc',
								},
							}),
						},
						{
							act: vact(2, {
								action: 'opt-back-in',
								expectedRevision: 'r1',
								requestId: 'lift-dev',
								step: 1,
								target: { kind: 'right', right: 'us-ca:opt-out-sale' },
							}),
						},
						{
							act: vact(3, {
								action: 'opt-back-in',
								expectedRevision: 'r2',
								requestId: 'lift-dev',
								step: 2,
								target: { kind: 'right', right: 'us-ca:opt-out-sale' },
							}),
						},
						{
							act: vact(4, {
								action: 'opt-out',
								actor: {
									authorization: { kind: 'account', ref: 'acct-1' },
									type: 'subject',
								},
								expectedRevision: 'root',
								observed: {
									pending: [],
									revisions: { device: 'r3', 'known-person': 'root' },
								},
								observedSignals: ['gpc'],
								scope: 'known-person',
								target: { kind: 'right', right: 'us-ca:opt-out-sale' },
							}),
						},
						{
							act: vact(5, {
								action: 'opt-out',
								actor: {
									authorization: { kind: 'account', ref: 'acct-1' },
									type: 'subject',
								},
								expectedRevision: 'r4',
								observed: {
									pending: [],
									revisions: { device: 'r1', 'known-person': 'r4' },
								},
								observedSignals: [],
								scope: 'known-person',
								target: { kind: 'right', right: 'us-ca:opt-out-sale' },
							}),
						},
					],
				},
				name: 'signal-absence-cross-scope-stale-device',
			},
			{
				// A migrated legacy grant skips verification and actor checks, but a
				// newer covering restriction still blocks it with revision-conflict.
				input: {
					policy: xtPolicy,
					steps: [
						{
							act: vact(1, {
								action: 'refuse',
								expectedRevision: 'root',
								target: { kind: 'purposes', purposes: ['marketing'] },
							}),
						},
						{
							act: vact(2, {
								action: 'grant',
								expectedRevision: 'root',
								observed: {
									pending: [],
									revisions: { device: 'root', 'known-person': 'root' },
								},
								source: 'migration',
								target: { kind: 'purposes', purposes: ['marketing'] },
								verification: 'legacy',
							}),
						},
					],
				},
				name: 'legacy-migration-grant-blocked-by-newer-restriction',
			},
			{
				// markAbsence resolves the revision an act was built at through a
				// pending:<liftRequestId> expectedRevision even when observed.revisions
				// is still behind the lift.
				input: {
					policy: caTwoStepPolicy,
					steps: [
						{
							act: vact(1, {
								action: 'signal',
								expectedRevision: 'root',
								observedSignals: ['gpc'],
								source: 'signal',
								target: {
									bindings: [{ activity: 'sale', right: 'us-ca:opt-out-sale' }],
									kind: 'signal',
									signal: 'gpc',
								},
							}),
						},
						{
							act: vact(2, {
								action: 'opt-back-in',
								expectedRevision: 'r1',
								requestId: 'lift-gpc',
								step: 1,
								target: { kind: 'right', right: 'us-ca:opt-out-sale' },
							}),
						},
						{
							act: vact(3, {
								action: 'opt-back-in',
								expectedRevision: 'r2',
								requestId: 'lift-gpc',
								step: 2,
								target: { kind: 'right', right: 'us-ca:opt-out-sale' },
							}),
						},
						{
							act: vact(4, {
								action: 'grant',
								expectedRevision: 'pending:lift-gpc',
								observed: {
									pending: ['lift-gpc'],
									revisions: { device: 'r1', 'known-person': 'root' },
								},
								observedSignals: [],
								target: { kind: 'purposes', purposes: ['marketing'] },
							}),
						},
					],
				},
				name: 'signal-absence-pending-lift-expected-revision',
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
