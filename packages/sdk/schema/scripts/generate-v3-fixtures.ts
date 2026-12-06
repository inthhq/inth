/**
 * Generates golden wire fixtures for schema 3 under `fixtures/v3/` by running
 * the real `@inth/policies` engine (compile, resolve, stock wording,
 * envelope, state reducer) on synthetic packs with no declared services.
 *
 * No real legal content: territories, packs and rows here are synthetic test
 * fixtures that only exercise schema 3 wire shapes and engine behaviour.
 *
 * Rebuild with: `pnpm --dir packages/sdk/schema fixtures:v3:write`
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve as resolvePath } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { Artifact } from '@inth/policies/artifact';
import { digest } from '@inth/policies/digest';
import { envelope } from '@inth/policies/envelope';
import { resolve } from '@inth/policies/resolve';
import { applyCommand, initialState } from '@inth/policies/state';
import type { Act, SessionState } from '@inth/policies/state';
import { policyTemplateSet } from '@inth/policies/templates';
import {
	artifactFor,
	AT,
	nothingDelivered,
	pack,
	rule,
	T0,
} from '@inth/policies/testing';
import type { Purpose, ResolvedPolicy, Territory } from '@inth/policies/types';
import { templateSetHash } from '@inth/policies/wording';
import type { WordingTemplateSet } from '@inth/policies/wording';

import { normalizeManifestWording, V3_FALLBACK_TERRITORY } from '../src/api/v3';
import type {
	V3CommandBatch,
	V3CommandsResponse,
	V3ImpressionRequest,
	V3InitOutput,
	V3Manifest,
	V3Policy,
	V3State,
	V3StateResponse,
	V3Wording,
} from '../src/api/v3';

const OPTIONAL_PURPOSES: readonly Purpose[] = [
	'functionality',
	'experience',
	'analytics',
	'marketing',
];

const ACT_OCCURRED_AT = '2026-06-01T00:00:05.000Z';

const euOptInScenario = () => ({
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
					when: [{ fact: 'purpose', in: OPTIONAL_PURPOSES }],
				},
			],
			settings: [
				{
					id: 'choice',
					sources: ['law'],
					value: {
						equalProminence: true,
						languageDefault: 'en',
						languagesOffer: ['en'],
						rejectOnFirstLayer: true,
					},
				},
			],
		}),
	],
	services: [],
});

const usCaOptOutScenario = () => ({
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
					agentPermissionMayBeRequired: true,
					icon: 'ca-privacy-options',
					id: 'opt-out-sale-share',
					key: 'opt-out-sale-share',
					placement: ['persistent-link'],
					scope: 'both',
					sources: ['law'],
					titles: { en: 'Do Not Sell or Share My Personal Information' },
					twoStepOptBackIn: true,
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
						languageDefault: 'en',
						languagesOffer: ['en'],
						noticeAtCollection: true,
						signalStatus: true,
					},
				},
			],
		}),
	],
	services: [],
});

const resolveWithStockWording = function resolveWithStockWording(
	artifact: Artifact,
	place: Territory
): { policy: ResolvedPolicy; templates: WordingTemplateSet } {
	const first = resolve(artifact, { age: 'unknown', at: AT, place });
	const templates = policyTemplateSet({
		artifact,
		place,
		policy: first,
	});
	const policy = resolve(artifact, {
		age: 'unknown',
		at: AT,
		place,
		templateSet: templates,
	});
	return { policy, templates };
};

const toV3Adapters = (
	adapters: ResolvedPolicy['adapters']
): V3InitOutput['envelopeInputs']['adapters'] =>
	(adapters ?? []).map((a) =>
		a.options === undefined
			? { kind: a.kind, version: a.version }
			: { kind: a.kind, options: a.options, version: a.version }
	);

const toV3Policy = function toV3Policy(policy: ResolvedPolicy): V3Policy {
	const coverage: V3Policy['coverage'] = {
		status: policy.coverage.status,
		territory: policy.coverage.territory,
	};
	if (policy.coverage.entry !== undefined) {
		coverage.entry = { ...policy.coverage.entry };
	}

	const operations: V3Policy['operations'] = policy.operations.map((o) => {
		const op: V3Policy['operations'][number] = {
			id: o.key,
			purpose: o.purposes[0] ?? 'functionality',
			service: o.service,
			synthetic: o.synthetic,
			vendor: o.vendor,
		};
		if (o.purposes.length > 1) {
			op.alsoServes = o.purposes.slice(1);
		}
		if (o.requires && o.requires.length > 0) {
			op.requires = [...o.requires];
		}
		return op;
	});

	const rights: V3Policy['rights'] = policy.rights.map((r) => {
		const right: V3Policy['rights'][number] = {
			activities: [...r.activities],
			id: r.id,
			pack: r.pack,
			placement: [...r.placement],
			scope: r.scope,
			targets: r.targets.map((t) => ({ ...t })),
			titles: { ...r.titles },
		};
		if (r.agentPermissionMayBeRequired !== undefined) {
			right.agentPermissionMayBeRequired = r.agentPermissionMayBeRequired;
		}
		if (r.alternativeGroup !== undefined) {
			right.alternativeGroup = r.alternativeGroup;
		}
		if (r.icon !== undefined) {
			right.icon = r.icon;
		}
		if (r.twoStepOptBackIn !== undefined) {
			right.twoStepOptBackIn = r.twoStepOptBackIn;
		}
		return right;
	});

	const presentation: V3Policy['presentation'] = {
		block: policy.block,
		close: policy.close,
		container: policy.container,
		edgeStyle: policy.edgeStyle,
		preselected: [...policy.preselected],
	};
	if (policy.appearance !== undefined) {
		presentation.appearance = policy.appearance;
	}
	const out: V3Policy = {
		adapters: toV3Adapters(policy.adapters),
		constraints: policy.constraints.map((c) => ({
			...c,
			sources: [...c.sources],
		})),
		coverage,
		hash: policy.hash,
		notices: policy.notices.map((n) => ({
			...n,
			operations: [...n.operations],
		})),
		operations,
		presentation,
		rights,
		settings: policy.settings as V3Policy['settings'],
		signals: policy.signals.map((s) => ({ ...s })),
	};
	if (policy.templateSet !== null) {
		out.templateSet = policy.templateSet;
	}
	return out;
};

const toV3Wording = function toV3Wording(
	templates: WordingTemplateSet,
	language: string,
	languageDefault: string,
	offer: readonly string[],
	templateSet: string
): V3Wording {
	const slots = (templates.languages[language] ?? []).map(
		([slot, text, locked, lang]): [string, string, boolean, string] => [
			slot,
			text,
			locked,
			lang,
		]
	);
	return {
		default: languageDefault,
		language,
		offer: [...offer],
		placeholders: {},
		slots,
		templateSet,
	};
};

const toV3InitOutput = function toV3InitOutput(
	artifact: Artifact,
	policy: ResolvedPolicy,
	templates: WordingTemplateSet,
	place: Territory,
	activePacks: readonly string[]
): V3InitOutput {
	const languageDefault = policy.settings.languageDefault ?? 'en';
	const offer = [...(policy.settings.languagesOffer ?? [languageDefault])];
	const envelopeInputs: V3InitOutput['envelopeInputs'] = {
		adapters: toV3Adapters(policy.adapters),
		agentOptOutRequiresSignedPermission:
			policy.agentOptOutRequiresSignedPermission,
		legalLinks: {},
		services: [],
	};
	if (policy.reaskAfter !== undefined) {
		envelopeInputs.reaskAfter = policy.reaskAfter;
	}

	return {
		ageBounds: [...artifact.ageBounds],
		artifact: {
			config: digest('config', artifact.config),
			digest: artifact.digest,
			engine: artifact.engine,
			registration: null,
			release: artifact.release,
		},
		envelopeInputs,
		policy: toV3Policy(policy),
		resolution: {
			age: { input: 'unknown', source: 'none' },
			at: AT,
			packs: [...activePacks],
			place: { source: 'cdn', territory: place },
			registration: 'none',
		},
		schema: 3,
		serverTime: AT,
		wording: toV3Wording(
			templates,
			languageDefault,
			languageDefault,
			offer,
			policy.templateSet ?? templateSetHash(templates)
		),
	};
};

const purposeOf = (policy: ResolvedPolicy, key: string): Purpose => {
	if (key.startsWith('purpose:')) {
		return key.slice('purpose:'.length) as Purpose;
	}
	return (
		policy.operations.find((o) => o.key === key)?.purposes[0] ?? 'functionality'
	);
};

const signalStatus = (
	signal: SessionState['signals'][number]
): 'active' | 'opted-back-in' | 'clear' => {
	if (signal.optedBackInAt === undefined) {
		return 'active';
	}
	return signal.absentAfterOptBackIn ? 'clear' : 'opted-back-in';
};

const compareKeys = (a: string, b: string): number => {
	if (a < b) {
		return -1;
	}
	return a > b ? 1 : 0;
};

const toV3ScopeAdapters = (
	records: SessionState['adapters']['device']
): V3State['adapters']['device'] =>
	Object.entries(records)
		.sort(([a], [b]) => compareKeys(a, b))
		.flatMap(([kind, record]) =>
			record === undefined
				? []
				: [
						{
							kind: kind as V3State['adapters']['device'][number]['kind'],
							nativeInput: record.nativeInput,
							output: record.output,
							version: record.version,
						},
					]
		);

const toV3State = function toV3State(
	state: SessionState,
	policy: ResolvedPolicy
): V3State {
	return {
		adapters: {
			device: toV3ScopeAdapters(state.adapters.device),
			'known-person': toV3ScopeAdapters(state.adapters['known-person']),
		},
		grants: state.grants.map((g) => {
			const entry: V3State['grants'][number] = {
				actor: g.by,
				at: g.at,
				eventId: `evt-${g.requestId}`,
				legacy: g.legacy === true,
				operation: g.target,
				purpose: g.purpose ?? purposeOf(policy, g.target),
				requestId: g.requestId,
				scope: g.scope,
				seq: g.seq,
			};
			if (g.activity !== undefined) {
				entry.activity = g.activity;
			}
			return entry;
		}),
		notices: state.acknowledgements.map((a) => ({
			deliveredAt: a.at,
			scope: a.scope,
			version: a.version,
			via: 'acknowledged' as const,
		})),
		objections: state.objections.map((o) => ({
			at: o.at,
			eventId: `evt-${o.requestId}`,
			requestId: o.requestId,
			scope: o.scope,
			seq: o.seq,
			target: o.operation.startsWith('purpose:')
				? o.operation
				: `operation:${o.operation}`,
		})),
		pendingOptBackIns: state.pendingOptBackIns.map((p) => ({
			expiresAt: new Date(Date.parse(p.at) + 15 * 60 * 1000).toISOString(),
			requestId: p.requestId,
			right: p.right,
			scope: p.scope,
		})),
		refusals: state.refusals.map((r) => {
			const entry: V3State['refusals'][number] = {
				at: r.at,
				eventId: `evt-${r.requestId}`,
				migratedVendorDenial: r.migrated === true,
				operation: r.target,
				purpose: r.purpose ?? purposeOf(policy, r.target),
				requestId: r.requestId,
				scope: r.scope,
				seq: r.seq,
			};
			if (r.activity !== undefined) {
				entry.activity = r.activity;
			}
			return entry;
		}),
		revision: state.seq === 0 ? 'root' : `r${state.seq}`,
		revisions: {
			device: state.revisions.device,
			'known-person': state.revisions['known-person'],
		},
		rights: state.rights.map((r) => ({
			eventId: `evt-${r.requestId}`,
			exercisedAt: r.at,
			requestId: r.requestId,
			right: r.right,
			scope: r.scope,
			seq: r.seq,
		})),
		signals: state.signals.map((s) => ({
			activity: s.activity,
			firstSeenAt: s.firstSeenAt,
			optedBackInAt: s.optedBackInAt ?? null,
			optedBackInRevision: s.optedBackInRevision ?? null,
			requestId: s.requestId,
			right: s.right,
			scope: s.scope,
			seq: s.seq,
			signal: 'gpc' as const,
			status: signalStatus(s),
		})),
	};
};

export interface V3FixtureSet {
	'commands.accept-all.json': V3CommandBatch;
	'commands.response.json': V3CommandsResponse;
	'impressions.first-layer.json': V3ImpressionRequest;
	'init.eu-opt-in.json': V3InitOutput;
	'init.us-ca-opt-out.json': V3InitOutput;
	'manifest.json': V3Manifest;
	'state.json': V3StateResponse;
	'wording.en.json': V3Wording;
}

const buildManifestAndWording = function buildManifestAndWording(): {
	manifest: V3Manifest;
	wording: V3Wording;
} {
	const eu = euOptInScenario();
	const ca = usCaOptOutScenario();
	const artifact = artifactFor({
		config: {
			presentation: [
				{
					close: false,
					container: { position: 'start', type: 'card' },
					edgeStyle: 'inset',
					where: ['FR'],
				},
				{
					close: true,
					container: { edge: 'bottom', type: 'banner' },
					edgeStyle: 'flush',
					where: ['US-CA'],
				},
			],
		},
		coverage: { ...eu.coverage, ...ca.coverage },
		packs: [...eu.packs, ...ca.packs],
		services: [],
	});
	const frFirst = resolve(artifact, { age: 'unknown', at: AT, place: 'FR' });
	const caFirst = resolve(artifact, { age: 'unknown', at: AT, place: 'US-CA' });
	const fbFirst = resolve(artifact, { age: 'unknown', at: AT, place: 'GB' });
	const templates = policyTemplateSet({
		artifact,
		languageDefault: 'en',
		languages: ['en'],
		place: 'FR',
		policy: {
			...frFirst,
			constraints: [
				...frFirst.constraints,
				...caFirst.constraints,
				...fbFirst.constraints,
			],
			rights: [...frFirst.rights, ...caFirst.rights, ...fbFirst.rights],
		},
	});
	const templateSet = templateSetHash(templates);
	const frPolicy = resolve(artifact, {
		age: 'unknown',
		at: AT,
		place: 'FR',
		templateSet: templates,
	});
	const caPolicy = resolve(artifact, {
		age: 'unknown',
		at: AT,
		place: 'US-CA',
		templateSet: templates,
	});
	const fbPolicy = resolve(artifact, {
		age: 'unknown',
		at: AT,
		place: 'GB',
		templateSet: templates,
	});
	const policies: Record<string, V3Policy> = {};
	for (const p of [fbPolicy, frPolicy, caPolicy]) {
		const wire = toV3Policy(p);
		policies[p.hash] = {
			...wire,
			coverage: {
				...wire.coverage,
				territory: null,
			},
		};
	}
	const wording = toV3Wording(templates, 'en', 'en', ['en'], templateSet);
	const envelopeInputs: V3Manifest['envelopeInputs'] = {
		adapters: [],
		agentOptOutRequiresSignedPermission:
			frPolicy.agentOptOutRequiresSignedPermission,
		legalLinks: {},
		services: [],
	};
	const manifest: V3Manifest = {
		ageBounds: [...artifact.ageBounds],
		artifact: {
			config: digest('config', artifact.config),
			digest: artifact.digest,
			engine: artifact.engine,
			registration: null,
			release: artifact.release,
		},
		envelopeInputs,
		issuedAt: AT,
		policies,
		schema: 3,
		table: [
			[V3_FALLBACK_TERRITORY, 'unknown', fbPolicy.hash],
			['FR', 'unknown', frPolicy.hash],
			['US-CA', 'unknown', caPolicy.hash],
		],
		territories: {
			FR: { parent: 'EU' },
			'US-CA': { parent: 'US' },
		},
		validUntil: null,
		wording: normalizeManifestWording({
			default: 'en',
			defaultTemplateSet: templateSet,
			offer: ['en'],
			wordings: {
				[templateSet]: { en: wording },
			},
		}),
	};
	return { manifest, wording };
};

export const buildV3Fixtures = function buildV3Fixtures(): V3FixtureSet {
	const euArtifact = artifactFor(euOptInScenario());
	const eu = resolveWithStockWording(euArtifact, 'FR');
	const euInit = toV3InitOutput(euArtifact, eu.policy, eu.templates, 'FR', [
		'eu-opt-in',
	]);

	const caArtifact = artifactFor(usCaOptOutScenario());
	const ca = resolveWithStockWording(caArtifact, 'US-CA');
	const caInit = toV3InitOutput(caArtifact, ca.policy, ca.templates, 'US-CA', [
		'us-ca',
	]);

	const euEnvelope = envelope({
		at: AT,
		delivered: nothingDelivered,
		policy: eu.policy,
		state: initialState(),
		view: { scope: 'device' },
	});
	const acceptControl = euEnvelope.controls.find(
		(c) => c.kind === 'accept-all'
	);
	const grantedPurposes = acceptControl?.grants?.purposes ?? [];
	if (grantedPurposes.length === 0) {
		throw new Error('EU opt-in envelope has no purposes on accept-all');
	}

	const requestId = 'req-accept-all';
	const idempotencyKey = `${requestId}#0`;
	const command: V3CommandBatch['commands'][number] = {
		action: 'grant',
		actor: { type: 'subject' },
		control: 'accept-all',
		decisions: grantedPurposes.map((purpose) => ({
			constraintSources: [
				...new Set(
					eu.policy.constraints
						.filter(
							(c) =>
								c.operation === `purpose:${purpose}` &&
								c.purpose === purpose &&
								c.requirement === 'consent'
						)
						.flatMap((c) => c.sources)
				),
			].sort(),
			operation: `purpose:${purpose}`,
			purpose,
			value: true,
		})),
		envelope: euEnvelope.hash,
		expectedRevision: 'root',
		idempotencyKey,
		kind: 'consent.saved',
		occurredAt: ACT_OCCURRED_AT,
		requestId,
		scope: 'device',
		source: 'banner',
		target: 'prompt',
		viewRevision: 'root',
		wording: {
			codeLabels: [],
			language: euInit.wording.language,
			slots: [
				'firstLayer.title',
				'firstLayer.body',
				'control.accept-all',
				'control.reject-all',
				'control.settings-link',
			],
			templateSet: euInit.wording.templateSet,
			variables: {},
		},
	};

	const acceptBatch: V3CommandBatch = {
		commands: [command],
		envelopeBody: euEnvelope,
		observedSignals: [],
		property: 'shop.example',
		sdk: 'web@0.0.0-alpha.0',
		shown: {
			age: 'unknown',
			artifact: euInit.artifact.digest,
			language: euInit.wording.language,
			pending: [],
			policy: euInit.policy.hash,
			revisions: { device: 'root', 'known-person': 'root' },
			territory: euInit.resolution.place.territory,
		},
		subjectId: 'sub_fixture_eu_01',
	};

	const act: Act = {
		action: 'grant',
		actor: { type: 'subject' },
		expectedRevision: command.expectedRevision,
		idempotencyKey: command.idempotencyKey,
		observed: {
			pending: acceptBatch.shown.pending,
			revisions: acceptBatch.shown.revisions,
		},
		observedSignals: acceptBatch.observedSignals,
		occurredAt: command.occurredAt,
		requestId: command.requestId,
		scope: command.scope,
		source: command.source,
		target: { kind: 'purposes', purposes: grantedPurposes },
		verification: 'verified',
	};
	const transition = applyCommand(initialState(), act, { policy: eu.policy });
	if (!transition.effective) {
		throw new Error(
			`accept-all act was ineffective: ${transition.reason ?? 'unknown'}`
		);
	}
	const wireState = toV3State(transition.state, eu.policy);
	const commandsResponse: V3CommandsResponse = {
		results: [
			{
				effective: transition.effective,
				eventId: `evt-${command.requestId}`,
				idempotencyKey: command.idempotencyKey,
				receipt: null,
				resultingRevision: wireState.revision,
				status: 'recorded',
				verification: 'verified',
				verificationReason: null,
			},
		],
		state: wireState,
	};
	const stateResponse: V3StateResponse = { state: wireState };
	const impressionRequest: V3ImpressionRequest = {
		experiment: {
			arm: 'warm',
			id: 'banner-theme',
		},
		journey: {
			id: '0193e5a8-7c1e-4b7a-9d7e-2f0c9a3b4d5e',
			scope: 'page',
		},
		property: acceptBatch.property,
		sdk: acceptBatch.sdk,
		shown: {
			age: acceptBatch.shown.age,
			artifact: acceptBatch.shown.artifact,
			language: acceptBatch.shown.language,
			policy: acceptBatch.shown.policy,
			territory: acceptBatch.shown.territory,
		},
		subjectId: acceptBatch.subjectId,
	};
	const { manifest, wording } = buildManifestAndWording();

	return {
		'commands.accept-all.json': acceptBatch,
		'commands.response.json': commandsResponse,
		'impressions.first-layer.json': impressionRequest,
		'init.eu-opt-in.json': euInit,
		'init.us-ca-opt-out.json': caInit,
		'manifest.json': manifest,
		'state.json': stateResponse,
		'wording.en.json': wording,
	};
};

const scriptPath = fileURLToPath(import.meta.url);
const fixturesDir = resolvePath(dirname(scriptPath), '../fixtures/v3');

const isMain =
	process.argv[1] !== undefined &&
	resolvePath(process.argv[1]) === resolvePath(scriptPath);

if (isMain) {
	mkdirSync(fixturesDir, { recursive: true });
	const fixtures = buildV3Fixtures();
	for (const [name, value] of Object.entries(fixtures)) {
		writeFileSync(
			resolvePath(fixturesDir, name),
			`${JSON.stringify(value, null, '\t')}\n`
		);
	}
}
