/**
 * In-memory schema-3 testing transport for `@inth/sdk/testing` and
 * `inth.testing.js`. Resolves a default policies pack locally by territory
 * (`DE`/EEA/GB opt-in, `US-CA` opt-out, `JP` none, optional IAB TCF) and
 * reduces commands with `@inth/policy-packs/state`, making zero network
 * requests.
 */

import type {
	Artifact,
	PurposeDefaults,
	TerritoryTable,
} from '@inth/policy-packs/artifact';
import { compile } from '@inth/policy-packs/compile';
import { resolve } from '@inth/policy-packs/resolve';
import {
	applyCommand,
	initialState,
	observeSignals,
} from '@inth/policy-packs/state';
import type { Observed, SessionState } from '@inth/policy-packs/state';
import { policyTemplateSet } from '@inth/policy-packs/templates';
import type {
	ActivityRule,
	AgeInput,
	Pack,
	Purpose,
	ResolvedPolicy,
	Service,
} from '@inth/policy-packs/types';
import { templateSetHash } from '@inth/policy-packs/wording';
import type {
	V3Adapter,
	V3CommandBatch,
	V3CommandResult,
	V3CommandsResponse,
	V3Container,
	V3InitOutput,
	V3InitQuery,
	V3State,
	V3StateRequest,
} from '@inth/sdk-schema/v3';
import { parseAgeParam, V3_DEFAULT_CONTAINER } from '@inth/sdk-schema/v3';

import { toClientPolicy } from './session/client-policy.model';
import type { ClientPolicy } from './session/client-policy.model';
import type { V2Transport } from './session/transport';
import { localActs } from './session/wire-command.model';
import { sessionStateToWire } from './session/wire-state.model';

const T0 = '2026-01-01T00:00:00Z';
const CONFIG_HASH =
	'sha256:0000000000000000000000000000000000000000000000000000000000000002';
const RELEASE_HASH =
	'sha256:0000000000000000000000000000000000000000000000000000000000000001';

const TERRITORIES: TerritoryTable = {
	parents: {
		AT: ['EU'],
		BE: ['EU'],
		BG: ['EU'],
		CY: ['EU'],
		CZ: ['EU'],
		DE: ['EU'],
		DK: ['EU'],
		EE: ['EU'],
		ES: ['EU'],
		EU: [],
		FI: ['EU'],
		FR: ['EU'],
		GB: [],
		GR: ['EU'],
		HR: ['EU'],
		HU: ['EU'],
		IE: ['EU'],
		IS: ['EU'],
		IT: ['EU'],
		JP: [],
		LI: ['EU'],
		LT: ['EU'],
		LU: ['EU'],
		LV: ['EU'],
		MT: ['EU'],
		NL: ['EU'],
		NO: ['EU'],
		PL: ['EU'],
		PT: ['EU'],
		RO: ['EU'],
		SE: ['EU'],
		SI: ['EU'],
		SK: ['EU'],
		US: [],
		'US-CA': ['US'],
		'US-CO': ['US'],
		'US-CT': ['US'],
		'US-OR': ['US'],
		'US-TX': ['US'],
		'US-VA': ['US'],
	},
};

const PURPOSE_DEFAULTS: PurposeDefaults = {
	experience: { accessesDevice: true },
	functionality: { accessesDevice: true },
	marketing: { accessesDevice: true, valueExchange: 'monetary' },
	measurement: { accessesDevice: true },
	necessary: {},
};

const SOURCES: Pack['sources'] = {
	law: { force: 'law', locator: 'testing', uri: 'https://inth.com/testing' },
};

const actRule = (
	id: string,
	requirement: ActivityRule['default']
): ActivityRule => ({
	default: requirement,
	id,
	raises: [],
	sources: ['law'],
});

const basePack = (partial: Partial<Pack> & Pick<Pack, 'id'>): Pack => ({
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
});

const DEFAULT_SERVICES: Service[] = [
	{ id: 'necessary', purpose: 'necessary', vendor: 'site' },
	{ id: 'functionality', purpose: 'functionality', vendor: 'site' },
	{ id: 'experience', purpose: 'experience', vendor: 'site' },
	{ id: 'measurement', purpose: 'measurement', vendor: 'site' },
	{
		facts: { valueExchange: 'monetary' },
		id: 'marketing',
		purpose: 'marketing',
		vendor: 'site',
	},
];

const EU_PACK: Pack = basePack({
	activities: {
		'device-access': actRule('device-access', 'consent'),
		processing: actRule('processing', 'consent'),
	},
	appliesTo: ['EU', 'GB'],
	duties: [
		{
			id: 'first-layer',
			sources: ['law'],
			value: {
				firstLayerFloor: 'choice',
				pageBlocking: 'allowed',
				rejectOnFirstLayer: true,
			},
		},
	],
	id: 'eu-opt-in',
	interpretations: [
		{
			activity: 'device-access',
			id: 'device',
			sources: ['law'],
			when: [
				{ fact: 'accessesDevice', is: true },
				{
					fact: 'purpose',
					in: ['functionality', 'experience', 'measurement', 'marketing'],
				},
			],
		},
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
});

const US_OPT_OUT_PACK: Pack = basePack({
	activities: {
		sale: actRule('sale', 'opt-out'),
	},
	appliesTo: ['US-CA', 'US-CO', 'US-CT', 'US-OR', 'US-TX', 'US-VA'],
	duties: [
		{
			id: 'gpc-sale',
			sources: ['law'],
			value: { gpc: [{ activity: 'sale', handling: 'required' }] },
		},
	],
	id: 'us-opt-out',
	interpretations: [
		{
			activity: 'sale',
			id: 'monetary',
			sources: ['law'],
			when: [{ fact: 'valueExchange', in: ['monetary'] }],
		},
	],
	rights: [
		{
			activities: ['sale'],
			id: 'opt-out-sale',
			key: 'opt-out-sale-share',
			placement: ['persistent-link'],
			scope: 'both',
			sources: ['law'],
			titles: { en: 'Your Privacy Choices' },
		},
	],
});

const EXEMPT_PACK: Pack = basePack({
	activities: {
		processing: actRule('processing', 'exempt'),
	},
	appliesTo: ['JP'],
	id: 'jp-none',
});

const FALLBACK_PACK: Pack = basePack({
	...EU_PACK,
	appliesTo: ['*'],
	id: 'fallback',
	kind: 'fallback',
});

const UNKNOWN_PACK: Pack = basePack({
	...EU_PACK,
	appliesTo: ['?'],
	id: 'unknown',
	kind: 'unknown',
});

/** Optional policy presentation overrides for {@link createSessionTestingTransport}. */
export interface SessionTestingPresentation {
	/** Block the page until the visitor chooses, where the policy allows it. */
	block?: boolean;
	/** Show a Close control on the first layer. */
	close?: boolean;
	/** Container placement served by the policy. */
	container?: V3Container;
	/** Edge style served by the policy. */
	edgeStyle?: 'inset' | 'flush';
}

const compileTestingArtifact = function compileTestingArtifact(
	iab: boolean,
	purposes?: readonly Purpose[],
	presentation?: SessionTestingPresentation
): Artifact {
	const services =
		purposes && purposes.length > 0
			? DEFAULT_SERVICES.filter(
					(service) =>
						service.purpose === 'necessary' ||
						purposes.includes(service.purpose)
				)
			: DEFAULT_SERVICES;
	const config: Parameters<typeof compile>[0]['config'] = {
		attestations: [],
		release: { channel: 'stable' },
		schema: 2,
		services,
		tighten: [],
	};
	if (presentation) {
		config.presentation = [
			{
				block: presentation.block,
				close: presentation.close,
				container: presentation.container ?? V3_DEFAULT_CONTAINER,
				edgeStyle: presentation.edgeStyle,
			},
		];
	}
	if (iab) {
		config.adapters = [
			{
				kind: 'iab-tcf',
				options: { cmpId: 28 },
				version: '1',
				where: ['EU', 'GB'],
			},
		];
	}
	const result = compile({
		catalogue: { entries: {} },
		config,
		packs: [EU_PACK, US_OPT_OUT_PACK, EXEMPT_PACK, FALLBACK_PACK, UNKNOWN_PACK],
		purposeDefaults: PURPOSE_DEFAULTS,
		release: {
			ageBounds: [],
			catalogue: 'catalogue:testing',
			coverage: {
				EU: [{ effective: { from: T0 }, packs: ['eu-opt-in'] }],
				GB: [{ effective: { from: T0 }, packs: ['eu-opt-in'] }],
				JP: [{ effective: { from: T0 }, packs: ['jp-none'] }],
				'US-CA': [{ effective: { from: T0 }, packs: ['us-opt-out'] }],
				'US-CO': [{ effective: { from: T0 }, packs: ['us-opt-out'] }],
				'US-CT': [{ effective: { from: T0 }, packs: ['us-opt-out'] }],
				'US-OR': [{ effective: { from: T0 }, packs: ['us-opt-out'] }],
				'US-TX': [{ effective: { from: T0 }, packs: ['us-opt-out'] }],
				'US-VA': [{ effective: { from: T0 }, packs: ['us-opt-out'] }],
			},
			engine: 'e1',
			hash: RELEASE_HASH,
			id: 'testing',
			packs: [
				{ hash: 'pack:eu-opt-in', id: 'eu-opt-in' },
				{ hash: 'pack:us-opt-out', id: 'us-opt-out' },
				{ hash: 'pack:jp-none', id: 'jp-none' },
				{ hash: 'pack:fallback', id: 'fallback' },
				{ hash: 'pack:unknown', id: 'unknown' },
			],
			publishedAt: T0,
			purposeDefaults: 'purpose-defaults:testing',
			signature: '',
			territories: 'territories:testing',
		},
		territories: TERRITORIES,
	});
	if (!result.ok) {
		throw new Error(
			`@inth/sdk/testing: failed to compile testing policies: ${JSON.stringify(result.errors)}`
		);
	}
	return result.artifact;
};

let cachedDefaultArtifact: Artifact | undefined;
let cachedIabArtifact: Artifact | undefined;

const testingArtifact = (
	iab: boolean,
	purposes?: readonly Purpose[],
	presentation?: SessionTestingPresentation
): Artifact => {
	if ((purposes && purposes.length > 0) || presentation !== undefined) {
		return compileTestingArtifact(iab, purposes, presentation);
	}
	if (iab) {
		cachedIabArtifact ??= compileTestingArtifact(true);
		return cachedIabArtifact;
	}
	cachedDefaultArtifact ??= compileTestingArtifact(false);
	return cachedDefaultArtifact;
};

/** Options for {@link createSessionTestingTransport}. */
export interface SessionTestingTransportOptions {
	/** Territory code (such as `'DE'`, `'US-CA'`, `'JP'`), or `null` for default. */
	territory?: string | null;
	/** Enable the IAB TCF adapter for EU/GB territories. */
	iab?: boolean;
	/** Limit offered services to these purposes. */
	purposes?: readonly Purpose[];
	/** Optional policy presentation overrides (such as `{ block: true }`). */
	presentation?: SessionTestingPresentation;
	/** Clock for test responses. Defaults to `Date.now`. */
	now?: () => number;
}

/** Combine country and optional region into an ISO territory code. */
export const territoryOf = (
	country?: string | null,
	region?: string | null
): string | null => {
	if (!country) {
		return null;
	}
	const upper = country.toUpperCase();
	return region ? `${upper}-${region.toUpperCase()}` : upper;
};

const toV3Adapters = (adapters: ResolvedPolicy['adapters']): V3Adapter[] =>
	(adapters ?? []).map((a) => {
		const entry: V3Adapter = { kind: a.kind, version: a.version };
		if (a.options) {
			entry.options = { ...a.options };
		}
		return entry;
	});

/**
 * Builds an in-memory schema-3 `V2Transport` for tests and `inth.testing.js`.
 */
// oxlint-disable-next-line max-lines-per-function -- One cohesive in-memory transport implementing init, state, and commands.
export const createSessionTestingTransport =
	function createSessionTestingTransport(
		options: SessionTestingTransportOptions = {}
	): V2Transport {
		const artifact = testingArtifact(
			options.iab === true,
			options.purposes,
			options.presentation
		);
		const offeredServices =
			options.purposes && options.purposes.length > 0
				? DEFAULT_SERVICES.filter(
						(service) =>
							service.purpose === 'necessary' ||
							options.purposes?.includes(service.purpose)
					)
				: DEFAULT_SERVICES;
		const now = options.now ?? Date.now;
		const states = new Map<string, SessionState>();
		let lastInit: V3InitOutput | null = null;
		let lastClientPolicy: ClientPolicy | null = null;
		let territoryOverride: string | null | undefined;

		const buildInit = (query: V3InitQuery): V3InitOutput => {
			const at = new Date(now()).toISOString();
			const age: AgeInput = query.age
				? (parseAgeParam(query.age) ?? 'unknown')
				: 'unknown';
			const place =
				territoryOverride === undefined
					? (options.territory ?? 'DE')
					: (territoryOverride ?? 'DE');
			const first = resolve(artifact, { age, at, place });
			const templates = policyTemplateSet({
				artifact,
				languageDefault: 'en',
				languages: ['en'],
				place,
				policy: first,
				vendors: [
					{
						id: 'site',
						legalName: 'Site',
						name: 'Site',
						privacyPolicyUrl: '',
					},
				],
			});
			const resolved = resolve(artifact, {
				age,
				at,
				place,
				templateSet: templates,
			});
			const templateSet = resolved.templateSet ?? templateSetHash(templates);
			const language = query.lang ?? 'en';
			const slots = (
				templates.languages[language] ??
				templates.languages.en ??
				[]
			).map(
				([slot, text, locked, lang]) =>
					[slot, text, locked, lang] as [string, string, boolean, string]
			);
			const adapters = toV3Adapters(resolved.adapters);
			const presentation: V3InitOutput['policy']['presentation'] = {
				block: resolved.block,
				close: resolved.close,
				container: resolved.container ?? V3_DEFAULT_CONTAINER,
				edgeStyle: resolved.edgeStyle,
				preselected: [...resolved.preselected],
			};
			if (resolved.appearance !== undefined) {
				presentation.appearance = resolved.appearance;
			}
			const init: V3InitOutput = {
				ageBounds: [],
				artifact: {
					config: CONFIG_HASH,
					digest: artifact.digest,
					engine: artifact.engine,
					registration: null,
					release: artifact.release,
				},
				envelopeInputs: {
					adapters,
					agentOptOutRequiresSignedPermission: false,
					legalLinks: {},
					services: offeredServices.map((service) => ({
						id: service.id,
						operations: [service.id],
						purpose: service.purpose,
						vendor: { id: service.vendor, name: 'Site' },
					})),
				},
				policy: {
					adapters,
					constraints: resolved.constraints.map((c) => ({
						...c,
						sources: [...c.sources],
					})),
					coverage: { ...resolved.coverage },
					duties: { ...resolved.duties } as V3InitOutput['policy']['duties'],
					hash: resolved.hash,
					notices: resolved.notices.map((n) => ({
						...n,
						operations: [...n.operations],
					})),
					operations: resolved.operations.map((op) => ({
						alsoServes: op.purposes.slice(1),
						id: op.key,
						purpose: op.purposes[0] ?? 'necessary',
						service: op.service,
						synthetic: op.synthetic,
						vendor: op.vendor,
					})),
					presentation,
					rights: resolved.rights.map((r) => ({
						...r,
						activities: [...r.activities],
						placement: [...r.placement],
						targets: r.targets.map((t) => ({ ...t })),
						titles: { ...r.titles },
					})),
					signals: resolved.signals.map((s) => ({ ...s })),
					templateSet,
				},
				resolution: {
					age: {
						input: age,
						source: query.age ? 'site' : 'none',
					},
					at,
					packs: [],
					place: {
						source: 'test',
						territory: place,
					},
					registration: 'none',
				},
				schema: 3,
				serverTime: at,
				wording: {
					default: 'en',
					language,
					offer: ['en'],
					placeholders: {},
					slots,
					templateSet,
				},
			};
			lastInit = init;
			lastClientPolicy = toClientPolicy(init);
			return init;
		};

		return {
			commands(batch: V3CommandBatch): Promise<V3CommandsResponse> {
				const init = lastInit ?? buildInit({});
				const policy = lastClientPolicy ?? toClientPolicy(init);
				let state = states.get(batch.subjectId) ?? initialState();
				const observed: Observed = {
					pending: [...batch.shown.pending],
					revisions: {
						device: batch.shown.revisions.device,
						'known-person': batch.shown.revisions['known-person'],
					},
				};
				if (batch.observedSignals?.includes('gpc')) {
					({ state } = observeSignals(state, { gpc: true }, policy));
				}
				const results: V3CommandResult[] = [];
				for (const command of batch.commands) {
					const noticeId =
						init.policy.notices.find((n) => n.version === command.notice)?.id ??
						null;
					let effective = false;
					const acts = localActs(
						command,
						{
							noticeId,
							observed,
							observedSignals: batch.observedSignals ?? [],
						},
						command.expectedRevision
					);
					for (const act of acts) {
						const result = applyCommand(state, act, { policy });
						({ state } = result);
						effective ||= result.effective;
					}
					results.push({
						effective,
						eventId: `evt-${command.idempotencyKey}`,
						idempotencyKey: command.idempotencyKey,
						receipt: `receipt.${command.idempotencyKey}`,
						resultingRevision: state.seq === 0 ? 'root' : `r${state.seq}`,
						status: 'recorded',
						verification: 'verified',
						verificationReason: null,
					});
				}
				states.set(batch.subjectId, state);
				return Promise.resolve({
					results,
					state: sessionStateToWire(
						state,
						policy,
						batch.identityToken !== undefined
					),
				});
			},
			init(query: V3InitQuery): Promise<V3InitOutput> {
				return Promise.resolve(buildInit(query));
			},
			setTerritory(territory: string | null | undefined) {
				territoryOverride = territory;
			},
			state(request: V3StateRequest): Promise<V3State> {
				const init = lastInit ?? buildInit({});
				const policy = lastClientPolicy ?? toClientPolicy(init);
				const state = states.get(request.subjectId) ?? initialState();
				return Promise.resolve(
					sessionStateToWire(state, policy, request.identityToken !== undefined)
				);
			},
		};
	};
