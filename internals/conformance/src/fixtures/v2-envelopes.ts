/**
 * Mocked contract-2 responses for stock UI tests and stories: `/init`
 * bodies for a few places, built from the v2 schema, and a transport that
 * answers `/init`, `/state` and `/commands` by applying each command with
 * the engine's `applyCommand`, as the backend will.
 */

import { applyCommand, initialState } from '@inth/policy-packs/state';
import type {
	Act,
	CommandTarget,
	SessionState,
} from '@inth/policy-packs/state';
import type { Activity, Purpose } from '@inth/policy-packs/types';
import {
	buildTemplateSet,
	noticeVersion,
	templateSetHash,
} from '@inth/policy-packs/wording';
import { toClientPolicy } from '@inth/sdk-core/session';
import type { V2Transport } from '@inth/sdk-core/session';
import type {
	V2CommandResult,
	V2Constraint,
	V2InitOutput,
	V2State,
	V2WireCommand,
} from '@inth/sdk-schema/v2';

export type V2Place =
	| 'DE'
	| 'US-CA'
	| 'GB'
	| 'GB-objection'
	| 'GB-first-layer'
	| 'joint';

const T0 = '2026-06-01T00:00:00Z';

const consent = (
	operation: string,
	purpose: Purpose,
	extra: Partial<V2Constraint> = {}
): V2Constraint => ({
	activity: 'device-access',
	grantBy: 'person',
	operation,
	pack: 'eu-eprivacy',
	purpose,
	requirement: 'consent',
	separate: false,
	sources: ['ePD 5(3)'],
	...extra,
});

const services: V2InitOutput['envelopeInputs']['services'] = [
	{
		id: 'posthog',
		operations: ['posthog'],
		purpose: 'measurement',
		vendor: { id: 'posthog', name: 'PostHog' },
	},
	{
		id: 'google-ads',
		operations: ['google-ads'],
		purpose: 'marketing',
		vendor: { id: 'google', name: 'Google Ads' },
	},
	{
		id: 'crm',
		operations: ['crm'],
		purpose: 'marketing',
		vendor: { id: 'acme', name: 'Acme CRM' },
	},
];

const operations: V2InitOutput['policy']['operations'] = [
	{
		id: 'posthog',
		purpose: 'measurement',
		service: 'posthog',
		synthetic: false,
		vendor: 'posthog',
	},
	{
		id: 'google-ads',
		purpose: 'marketing',
		service: 'google-ads',
		synthetic: false,
		vendor: 'google',
	},
	{
		id: 'crm',
		purpose: 'marketing',
		service: 'crm',
		synthetic: false,
		vendor: 'acme',
	},
];

/** The engine resolves one synthetic operation per purpose (§10.1). */
const purposeOperations: V2InitOutput['policy']['operations'] = (
	[
		'necessary',
		'functionality',
		'experience',
		'measurement',
		'marketing',
	] as const
).map((purpose) => ({ id: `purpose:${purpose}`, purpose, synthetic: true }));

export type V2Language = 'en' | 'es';

/**
 * The template set the backend would compile (§5.1): Inth base templates,
 * locked pack text and the notice slots under the pack's prefixes, so
 * notice versions are real `noticeVersion` hashes over them.
 */
const templates = buildTemplateSet({
	base: {
		en: {
			'control.accept-all': 'Accept all',
			'control.acknowledge': 'Got it',
			'control.close': 'Close',
			'control.object:posthog': 'PostHog statistics',
			'control.purpose:marketing': 'Marketing',
			'control.purpose:measurement': 'Measurement',
			'control.reject-all': 'Reject all',
			'control.sep:crm#marketing#sale': 'Acme CRM: sale of data',
			'control.settings-link': 'Customize',
			'control.step:guardian:google-ads@marketing': 'Parent or guardian agrees',
			'control.step:self:google-ads@marketing': 'I agree',
			'firstLayer.body':
				'We and our partners use cookies for measurement and advertising. Choose what you allow.',
			'firstLayer.title': 'We value your privacy',
			'settingsLink.label': 'Privacy settings',
		},
		es: {
			'control.accept-all': 'Aceptar todo',
			'control.reject-all': 'Rechazar todo',
			'control.settings-link': 'Personalizar',
			'firstLayer.body':
				'Nosotros y nuestros socios usamos cookies para medición y publicidad.',
			'firstLayer.title': 'Valoramos su privacidad',
			'settingsLink.label': 'Configuración de privacidad',
		},
	},
	languageDefault: 'en',
	languages: ['en', 'es'],
	locked: {
		en: {
			'control.signal-status': 'Opt-Out Request Honored',
			'noticeAtCollection.title': 'Notice at Collection',
		},
		es: {
			'noticeAtCollection.title': 'Aviso en el momento de la recopilación',
		},
	},
	slots: [
		'firstLayer.title',
		'firstLayer.body',
		'control.accept-all',
		'control.reject-all',
		'control.settings-link',
		'control.acknowledge',
		'control.close',
		'settingsLink.label',
		'noticeAtCollection.title',
		'control.signal-status',
		'control.purpose:measurement',
		'control.purpose:marketing',
		'control.object:posthog',
		'control.step:guardian:google-ads@marketing',
		'control.step:self:google-ads@marketing',
		'control.sep:crm#marketing#sale',
	],
});

/** The fixture's template set, for tests that format or version its wording. */
export const v2Templates = templates;

const wording = (language: V2Language): V2InitOutput['wording'] => ({
	default: 'en',
	language,
	offer: ['en', 'es'],
	placeholders: {},
	slots: (templates.languages[language] ?? []).map(
		([slot, text, locked, lang]) =>
			[slot, text, locked, lang] as [string, string, boolean, string]
	),
	templateSet: templateSetHash(templates),
});

const version = (
	kind: 'first-layer' | 'notice-at-collection' | 'settings-link',
	disclosed: readonly string[]
) => noticeVersion(templates, kind, disclosed, 'device');

const policies: Record<
	V2Place,
	Omit<V2InitOutput['policy'], 'hash' | 'coverage'> & { territory: string }
> = {
	// As the engine compiles it: every purpose gate but the exempt necessary one needs consent.
	DE: {
		constraints: [
			consent('posthog', 'measurement'),
			consent('google-ads', 'marketing'),
			consent('crm', 'marketing'),
			consent('purpose:functionality', 'functionality'),
			consent('purpose:experience', 'experience'),
			consent('purpose:measurement', 'measurement'),
			consent('purpose:marketing', 'marketing'),
		],
		duties: {
			equalProminence: true,
			onClose: 'nothing',
			rejectOnFirstLayer: true,
			vendors: 'choice',
		},
		notices: [],
		operations: [...operations, ...purposeOperations],
		rights: [],
		signals: [],
		territory: 'DE',
	},
	GB: {
		constraints: [
			consent('posthog', 'measurement', {
				pack: 'gb-duaa',
				requirement: 'objectable',
				sources: ['DUAA s.112'],
			}),
			consent('google-ads', 'marketing', {
				pack: 'gb-pecr',
				sources: ['PECR 6'],
			}),
		],
		duties: { equalProminence: true, rejectOnFirstLayer: true },
		notices: [
			{
				id: '@settings-link',
				operations: ['posthog'],
				placement: 'persistent-link',
				scope: 'device',
				version: version('settings-link', ['posthog']),
			},
		],
		operations: operations.filter((o) => o.id !== 'crm'),
		rights: [],
		signals: [],
		territory: 'GB',
	},
	// An objectable operation whose objection switch is on the first layer.
	'GB-first-layer': {
		constraints: [
			consent('posthog', 'measurement', {
				pack: 'gb-duaa',
				requirement: 'objectable',
				sources: ['DUAA s.112'],
			}),
		],
		duties: { objectionPlacement: 'first-layer' },
		notices: [
			{
				id: 'gb-duaa:first-layer',
				operations: ['posthog'],
				placement: 'first-layer',
				scope: 'device',
				version: version('first-layer', ['posthog']),
			},
		],
		operations: operations.filter((o) => o.id === 'posthog'),
		rights: [],
		signals: [],
		territory: 'GB',
	},
	// Only an objectable operation: no first layer, just the settings link.
	'GB-objection': {
		constraints: [
			consent('posthog', 'measurement', {
				pack: 'gb-duaa',
				requirement: 'objectable',
				sources: ['DUAA s.112'],
			}),
		],
		duties: {},
		notices: [
			{
				id: '@settings-link',
				operations: ['posthog'],
				placement: 'persistent-link',
				scope: 'device',
				version: version('settings-link', ['posthog']),
			},
		],
		operations: operations.filter((o) => o.id === 'posthog'),
		rights: [],
		signals: [],
		territory: 'GB',
	},
	'US-CA': {
		constraints: [
			consent('posthog', 'measurement', {
				activity: 'processing',
				pack: 'us-ca',
				requirement: 'notice',
				sources: ['CCPA 1798.100'],
			}),
			consent('google-ads', 'marketing', {
				activity: 'share',
				pack: 'us-ca',
				requirement: 'opt-out',
				sources: ['CCPA 1798.120'],
			}),
		],
		duties: { noticeAtCollection: true, signalStatus: true },
		notices: [
			{
				id: 'us-ca:first-layer',
				operations: ['posthog', 'google-ads'],
				placement: 'first-layer',
				scope: 'device',
				version: version('first-layer', ['posthog', 'google-ads']),
			},
			{
				id: 'us-ca:notice-at-collection',
				operations: ['posthog', 'google-ads'],
				placement: 'persistent-link',
				scope: 'device',
				version: version('notice-at-collection', ['posthog', 'google-ads']),
			},
		],
		operations: operations.filter((o) => o.id !== 'crm'),
		rights: [
			{
				activities: ['sale', 'share'],
				icon: 'ca-privacy-options',
				id: 'us-ca:sale-share',
				pack: 'us-ca',
				placement: ['persistent-link', 'first-layer'],
				scope: 'device',
				targets: [
					{ activity: 'share', operation: 'google-ads', purpose: 'marketing' },
				],
				titles: {
					en: 'Your Privacy Choices',
					es: 'Sus opciones de privacidad',
				},
				twoStepLift: true,
			},
		],
		signals: [
			{
				activity: 'share',
				handling: 'honored',
				right: 'us-ca:sale-share',
				signal: 'gpc',
			},
		],
		territory: 'US-CA',
	},
	joint: {
		constraints: [
			consent('posthog', 'measurement'),
			consent('google-ads', 'marketing', { grantBy: 'self' }),
			consent('google-ads', 'marketing', { grantBy: 'guardian' }),
			consent('crm', 'marketing', { activity: 'sale', separate: true }),
		],
		duties: { equalProminence: true, rejectOnFirstLayer: true },
		notices: [],
		operations,
		rights: [],
		signals: [],
		territory: 'FR',
	},
};

const context = (at: string): V2InitOutput['context'] => ({
	expiresAt: new Date(Date.parse(at) + 30 * 60 * 1000).toISOString(),
	issuedAt: at,
	token: `ctx-${at}`,
});

/** A `/init` v2 body for one place (`joint`: a 13–15 year old in FR). */
export const v2InitFor = function v2InitFor(
	place: V2Place,
	serverTime = T0,
	language: V2Language = 'en'
): V2InitOutput {
	const { territory, ...policy } = policies[place];
	const age = place === 'joint' ? { atLeast: 13, below: 16 } : 'unknown';
	return {
		ageBounds: place === 'joint' ? [13, 16] : [],
		artifact: {
			config: 'config:fixture',
			digest: `artifact:${place.toLowerCase()}`,
			engine: 'e1',
			registration: null,
			release: 'release:fixture',
		},
		context: context(serverTime),
		envelopeInputs: {
			adapters: [],
			agentOptOutRequiresSignedPermission: false,
			legalLinks: {},
			presentation: { container: 'responsive' },
			services: services.filter((s) =>
				policy.operations.some((o) => o.id === s.id)
			),
		},
		policy: {
			...policy,
			coverage: { status: 'active', territory },
			hash: `policy:${place.toLowerCase()}`,
		},
		resolution: {
			age: { input: age, source: age === 'unknown' ? 'none' : 'site' },
			at: serverTime,
			packs: [],
			place: { source: 'cdn', territory },
			registration: 'none',
		},
		schema: 2,
		serverTime,
		wording: wording(language),
	};
};

const purposeOf = (policy: V2InitOutput['policy'], key: string): Purpose =>
	key.startsWith('purpose:')
		? (key.slice('purpose:'.length) as Purpose)
		: (policy.operations.find((o) => o.id === key)?.purpose ?? 'functionality');

/** Engine state → wire `State` (api.md §4.11). */
const toWireState = (
	state: SessionState,
	policy: V2InitOutput['policy']
): V2State => ({
	grants: state.grants.map((g) => ({
		activity: g.activity,
		actor: g.by,
		at: g.at,
		eventId: g.requestId,
		legacy: g.legacy === true,
		operation: g.target,
		purpose: g.purpose ?? purposeOf(policy, g.target),
		scope: g.scope,
	})),
	notices: state.acknowledgements.map((a) => ({
		deliveredAt: a.at,
		scope: a.scope,
		version: a.version,
		via: 'acknowledged' as const,
	})),
	objections: state.objections.map((o) => ({
		at: o.at,
		eventId: o.requestId,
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
	refusals: state.refusals.map((r) => ({
		activity: r.activity,
		at: r.at,
		eventId: r.requestId,
		migratedVendorDenial: r.migrated === true,
		operation: r.target,
		purpose: r.purpose ?? purposeOf(policy, r.target),
		scope: r.scope,
	})),
	revision: state.seq === 0 ? 'root' : `r${state.seq}`,
	rights: state.rights.map((r) => ({
		eventId: r.requestId,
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
		status:
			s.liftedAt === undefined ? ('active' as const) : ('lifted' as const),
	})),
});

/** The engine targets a wire command names (api.md §4.2). */
const targetsOf = (
	command: V2WireCommand,
	noticeId: string | null
): CommandTarget[] => {
	const decisions = command.decisions ?? [];
	if (decisions.length > 0) {
		const plain = decisions.filter((d) => d.activity === undefined);
		const purposes = plain
			.filter((d) => d.operation.startsWith('purpose:'))
			.map((d) => d.operation.slice('purpose:'.length) as Purpose);
		const ops = plain
			.filter((d) => !d.operation.startsWith('purpose:'))
			.map((d) => d.operation);
		return [
			...(purposes.length > 0 ? [{ kind: 'purposes' as const, purposes }] : []),
			...(ops.length > 0
				? [{ kind: 'operations' as const, operations: ops }]
				: []),
			...decisions
				.filter((d) => d.activity !== undefined)
				.map((d) => ({
					activity: d.activity as Activity,
					kind: 'separate' as const,
					operation: d.operation,
					purpose: d.purpose,
				})),
		];
	}
	const [prefix, ...rest] = command.target.split(':');
	const id = rest.join(':');
	if (command.action === 'signal') {
		return [
			{ bindings: command.bindings ?? [], kind: 'signal', signal: 'gpc' },
		];
	}
	switch (prefix) {
		case 'right':
			return [{ kind: 'right', right: id }];
		case 'notice':
			return command.notice === undefined
				? [{ kind: 'prompt' }]
				: [
						{
							kind: 'notice',
							notice: noticeId ?? command.notice,
							version: command.notice,
						},
					];
		case 'purpose':
			return [{ kind: 'purposes', purposes: [id as Purpose] }];
		case 'operation':
			return [{ kind: 'operations', operations: [id] }];
		default:
			return [{ kind: 'prompt' }];
	}
};

export interface MockV2Transport extends V2Transport {
	calls: { route: 'init' | 'state' | 'commands'; body?: unknown }[];
}

/**
 * A transport answering the three v2 routes for one place. Commands apply
 * in order with `applyCommand`; context tokens are always valid.
 */
export const createMockV2Transport = function createMockV2Transport(
	place: V2Place,
	now: () => number = Date.now
): MockV2Transport {
	let init = v2InitFor(place, new Date(now()).toISOString());
	const policy = toClientPolicy(init);
	let state = initialState();
	const issued = new Map<string, string>();
	const mint = (): V2InitOutput['context'] => {
		const fresh = context(new Date(now()).toISOString());
		fresh.token = `${fresh.token}-${issued.size}`;
		issued.set(fresh.token, fresh.issuedAt);
		return fresh;
	};
	const transport: MockV2Transport = {
		calls: [],
		async commands(batch) {
			transport.calls.push({ body: batch, route: 'commands' });
			const results: V2CommandResult[] = [];
			for (const command of batch.commands) {
				const noticeId =
					init.policy.notices.find((n) => n.version === command.notice)?.id ??
					null;
				let effective = false;
				for (const [index, target] of targetsOf(command, noticeId).entries()) {
					const act: Act = {
						action: command.action,
						actor: command.actor,
						contextIssuedAt:
							(batch.contextToken && issued.get(batch.contextToken)) ?? null,
						expectedRevision:
							index === 0
								? command.expectedRevision
								: `pending:${command.requestId}`,
						idempotencyKey: `${command.idempotencyKey}#${index}`,
						observedSignals: batch.observedSignals,
						occurredAt: command.occurredAt,
						requestId: command.requestId,
						scope: command.scope,
						source: command.source,
						target,
						verification: 'verified',
					};
					if (command.step !== undefined) {
						act.step = command.step;
					}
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
			await Promise.resolve();
			return {
				context: mint(),
				results,
				state: toWireState(state, init.policy),
			};
		},
		async init(query) {
			transport.calls.push({ body: query, route: 'init' });
			init = {
				...v2InitFor(
					place,
					new Date(now()).toISOString(),
					query.lang === 'es' ? 'es' : 'en'
				),
				context: mint(),
			};
			await Promise.resolve();
			return structuredClone(init);
		},
		async state(body) {
			transport.calls.push({ body, route: 'state' });
			await Promise.resolve();
			return toWireState(state, init.policy);
		},
	};
	return transport;
};
