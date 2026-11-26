/**
 * Generates golden wire fixtures for schema 3 under `fixtures/v3/` by running
 * the real `@inth/policy-packs` engine (compile, resolve, stock wording,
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

import type { Artifact } from '@inth/policy-packs/artifact';
import { digest } from '@inth/policy-packs/digest';
import { envelope } from '@inth/policy-packs/envelope';
import { resolve } from '@inth/policy-packs/resolve';
import { applyCommand, initialState } from '@inth/policy-packs/state';
import type { Act, SessionState } from '@inth/policy-packs/state';
import { stockTemplateSet } from '@inth/policy-packs/templates';
import {
	artifactFor,
	AT,
	nothingDelivered,
	pack,
	rule,
	T0,
} from '@inth/policy-packs/testing';
import type {
	Purpose,
	ResolvedPolicy,
	Territory,
} from '@inth/policy-packs/types';
import { templateSetHash } from '@inth/policy-packs/wording';
import type { WordingTemplateSet } from '@inth/policy-packs/wording';

import type {
	V3CommandBatch,
	V3CommandsResponse,
	V3InitOutput,
	V3State,
	V3StateResponse,
} from '../src/api/v3';

const OPTIONAL_PURPOSES: readonly Purpose[] = [
	'functionality',
	'experience',
	'measurement',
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
			duties: [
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
			id: 'eu-opt-in',
			interpretations: [
				{
					activity: 'processing',
					id: 'optional',
					sources: ['law'],
					when: [{ fact: 'purpose', in: OPTIONAL_PURPOSES }],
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
			duties: [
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
					twoStepLift: true,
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
	const templates = stockTemplateSet({
		policy: first,
		project: artifact.config.wording,
		vendors: artifact.config.vendors,
	});
	const policy = resolve(artifact, {
		age: 'unknown',
		at: AT,
		place,
		templateSet: templates,
	});
	return { policy, templates };
};

const toV3InitOutput = function toV3InitOutput(
	artifact: Artifact,
	policy: ResolvedPolicy,
	templates: WordingTemplateSet,
	place: Territory,
	activePacks: readonly string[]
): V3InitOutput {
	const languageDefault = policy.duties.languageDefault ?? 'en';
	const offer = [...(policy.duties.languagesOffer ?? [languageDefault])];
	const slots = (templates.languages[languageDefault] ?? []).map(
		([slot, text, locked, lang]): [string, string, boolean, string] => [
			slot,
			text,
			locked,
			lang,
		]
	);
	const envelopeInputs: V3InitOutput['envelopeInputs'] = {
		adapters: (artifact.config.adapters ?? []).map((a) => ({
			kind: a.kind,
			version: a.version,
		})),
		agentOptOutRequiresSignedPermission:
			policy.agentOptOutRequiresSignedPermission,
		legalLinks: {},
		services: [],
	};
	if (policy.reaskAfter !== undefined) {
		envelopeInputs.reaskAfter = policy.reaskAfter;
	}

	const coverage: V3InitOutput['policy']['coverage'] = {
		status: policy.coverage.status,
		territory: policy.coverage.territory,
	};
	if (policy.coverage.entry !== undefined) {
		coverage.entry = { ...policy.coverage.entry };
	}

	const operations: V3InitOutput['policy']['operations'] =
		policy.operations.map((o) => {
			const op: V3InitOutput['policy']['operations'][number] = {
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

	const rights: V3InitOutput['policy']['rights'] = policy.rights.map((r) => {
		const right: V3InitOutput['policy']['rights'][number] = {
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
		if (r.twoStepLift !== undefined) {
			right.twoStepLift = r.twoStepLift;
		}
		return right;
	});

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
		policy: {
			constraints: policy.constraints.map((c) => ({
				...c,
				sources: [...c.sources],
			})),
			coverage,
			duties: policy.duties as V3InitOutput['policy']['duties'],
			hash: policy.hash,
			notices: policy.notices.map((n) => ({
				...n,
				operations: [...n.operations],
			})),
			operations,
			presentation: {
				close: policy.close,
				container: policy.container,
				edgeStyle: policy.edgeStyle,
			},
			rights,
			signals: policy.signals.map((s) => ({ ...s })),
		},
		resolution: {
			age: { input: 'unknown', source: 'none' },
			at: AT,
			packs: [...activePacks],
			place: { source: 'cdn', territory: place },
			registration: 'none',
		},
		schema: 3,
		serverTime: AT,
		wording: {
			default: languageDefault,
			language: languageDefault,
			offer,
			placeholders: {},
			slots,
			templateSet: policy.templateSet ?? templateSetHash(templates),
		},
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
): 'active' | 'lifted' | 'clear' => {
	if (signal.liftedAt === undefined) {
		return 'active';
	}
	return signal.absentAfterLift ? 'clear' : 'lifted';
};

const toV3State = function toV3State(
	state: SessionState,
	policy: ResolvedPolicy
): V3State {
	return {
		grants: state.grants.map((g) => {
			const entry: V3State['grants'][number] = {
				actor: g.by,
				at: g.at,
				eventId: `evt-${g.requestId}`,
				legacy: g.legacy === true,
				operation: g.target,
				purpose: g.purpose ?? purposeOf(policy, g.target),
				scope: g.scope,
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
			scope: o.scope,
			target: o.operation.startsWith('purpose:')
				? o.operation
				: `operation:${o.operation}`,
		})),
		pendingLifts: state.pendingLifts.map((p) => ({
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
				scope: r.scope,
			};
			if (r.activity !== undefined) {
				entry.activity = r.activity;
			}
			return entry;
		}),
		revision: state.seq === 0 ? 'root' : `r${state.seq}`,
		rights: state.rights.map((r) => ({
			eventId: `evt-${r.requestId}`,
			exercisedAt: r.at,
			right: r.right,
			scope: r.scope,
		})),
		signals: state.signals.map((s) => ({
			activity: s.activity,
			firstSeenAt: s.firstSeenAt,
			liftedAt: s.liftedAt ?? null,
			liftedRevision: s.liftedRevision ?? null,
			right: s.right,
			scope: s.scope,
			signal: 'gpc' as const,
			status: signalStatus(s),
		})),
	};
};

export interface V3FixtureSet {
	'commands.accept-all.json': V3CommandBatch;
	'commands.response.json': V3CommandsResponse;
	'init.eu-opt-in.json': V3InitOutput;
	'init.us-ca-opt-out.json': V3InitOutput;
	'state.json': V3StateResponse;
}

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
		observed: acceptBatch.shown.revisions,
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

	return {
		'commands.accept-all.json': acceptBatch,
		'commands.response.json': commandsResponse,
		'init.eu-opt-in.json': euInit,
		'init.us-ca-opt-out.json': caInit,
		'state.json': stateResponse,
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
