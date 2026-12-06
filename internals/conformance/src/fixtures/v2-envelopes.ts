/**
 * Mocked contract-2 responses for stock UI tests and stories: `/init`
 * bodies for a few places, built from the v2 schema, and a transport that
 * answers `/init`, `/state` and `/commands` by applying each command with
 * the engine's `applyCommand`, as the backend will.
 */

import { applyCommand, initialState } from '@inth/policies/state';
import type {
	Act,
	CommandTarget,
	Observed,
	SessionState,
} from '@inth/policies/state';
import { stockTemplateSet } from '@inth/policies/templates';
import type { Activity, Purpose, Vendor } from '@inth/policies/types';
import { noticeVersion, templateSetHash } from '@inth/policies/wording';
import { ConsentRequestError, toClientPolicy } from '@inth/sdk-core/session';
import type { V2Transport } from '@inth/sdk-core/session';
import type {
	V3CommandResult,
	V3Constraint,
	V3Container,
	V3InitOutput,
	V3State,
	V3WireCommand,
} from '@inth/sdk-schema/v3';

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
	extra: Partial<V3Constraint> = {}
): V3Constraint => ({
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

const services: V3InitOutput['envelopeInputs']['services'] = [
	{
		id: 'posthog',
		operations: ['posthog'],
		purpose: 'analytics',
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

const operations: V3InitOutput['policy']['operations'] = [
	{
		id: 'posthog',
		purpose: 'analytics',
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
const purposeOperations: V3InitOutput['policy']['operations'] = (
	[
		'necessary',
		'functionality',
		'experience',
		'analytics',
		'marketing',
	] as const
).map((purpose) => ({ id: `purpose:${purpose}`, purpose, synthetic: true }));

export type V2Language = 'en' | 'es';

/**
 * The site's layout as `/init` carries it (project `presentation`).
 * `close: true` gives the first layer a Close control; absent, it has none.
 * `block` and `preselected` default to `false` and `[]`.
 */
export type V2Presentation = Omit<
	V3InitOutput['policy']['presentation'],
	'block' | 'close' | 'preselected'
> & {
	block?: boolean;
	close?: boolean;
	preselected?: V3InitOutput['policy']['presentation']['preselected'];
};

/** The rights and constraints every place below can show, for the template set. */
const ccpaRight: V3InitOutput['policy']['rights'][number] = {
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
		en: 'Do Not Sell or Share My Personal Information',
		es: 'No vender ni compartir mi información personal',
	},
	twoStepOptBackIn: true,
};

const everyConstraint: V3Constraint[] = [
	...[...operations, ...purposeOperations]
		.filter((o) => o.id !== 'purpose:necessary')
		.map((o) => consent(o.id, o.purpose)),
	consent('posthog', 'analytics', { requirement: 'can-object' }),
	consent('google-ads', 'marketing', { grantBy: 'self' }),
	consent('google-ads', 'marketing', { grantBy: 'guardian' }),
	consent('crm', 'marketing', { activity: 'sale', separate: true }),
];

/**
 * The template set the backend compiles (§5.1): the stock UI's wording for
 * every control these places can show, in English and Spanish, with this
 * project's own wording over it (source `project`) and the locked Spanish
 * notice-at-collection title as a pack term. Notice versions are real
 * `noticeVersion` hashes over it.
 */
const templates = stockTemplateSet({
	languageDefault: 'en',
	languages: ['en', 'es'],
	policy: {
		constraints: everyConstraint,
		operations: [...operations, ...purposeOperations].map((o) => ({
			key: o.id,
			purposes: [o.purpose, ...(o.alsoServes ?? [])],
			service: o.service ?? null,
			synthetic: o.synthetic,
			vendor: o.vendor ?? null,
		})),
		rights: [ccpaRight],
		settings: {},
		terms: {
			es: {
				'noticeAtCollection.title': 'Aviso en el momento de la recopilación',
			},
		},
	} as never,
	project: {
		en: {
			'control.acknowledge': 'Got it',
			'control.object:posthog': 'PostHog statistics',
			'control.purpose:analytics': 'Measurement',
			'control.sep:crm#marketing#sale': 'Acme CRM: sale of data',
			'control.step:guardian:google-ads@marketing': 'Parent or guardian agrees',
			'control.step:self:google-ads@marketing': 'I agree',
			'firstLayer.body':
				'We and our partners use cookies for measurement and advertising. Choose what you allow.',
			'firstLayer.title': 'We value your privacy',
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
	vendors: services.map((s): Vendor => ({
		id: s.vendor.id,
		legalName: s.vendor.name,
		name: s.vendor.name,
		privacyPolicyUrl: '',
	})),
});

/** The fixture's template set, for tests that format or version its wording. */
export const v2Templates = templates;

const wording = (language: V2Language): V3InitOutput['wording'] => ({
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
	Omit<
		V3InitOutput['policy'],
		'adapters' | 'hash' | 'coverage' | 'presentation'
	> & {
		territory: string;
	}
> = {
	// As the engine compiles it: every purpose gate but the exempt necessary one needs consent.
	DE: {
		constraints: [
			consent('posthog', 'analytics'),
			consent('google-ads', 'marketing'),
			consent('crm', 'marketing'),
			consent('purpose:functionality', 'functionality'),
			consent('purpose:experience', 'experience'),
			consent('purpose:analytics', 'analytics'),
			consent('purpose:marketing', 'marketing'),
		],
		notices: [],
		operations: [...operations, ...purposeOperations],
		rights: [],
		settings: {
			equalProminence: true,
			onClose: 'nothing',
			pageBlocking: 'allowed',
			rejectOnFirstLayer: true,
			vendors: 'choice',
		},
		signals: [],
		territory: 'DE',
	},
	GB: {
		constraints: [
			consent('posthog', 'analytics', {
				pack: 'gb-duaa',
				requirement: 'can-object',
				sources: ['DUAA s.112'],
			}),
			consent('google-ads', 'marketing', {
				pack: 'gb-pecr',
				sources: ['PECR 6'],
			}),
		],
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
		settings: {
			equalProminence: true,
			pageBlocking: 'allowed',
			rejectOnFirstLayer: true,
		},
		signals: [],
		territory: 'GB',
	},
	// An objectable operation whose objection switch is on the first layer.
	'GB-first-layer': {
		constraints: [
			consent('posthog', 'analytics', {
				pack: 'gb-duaa',
				requirement: 'can-object',
				sources: ['DUAA s.112'],
			}),
		],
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
		settings: { objectionPlacement: 'first-layer' },
		signals: [],
		territory: 'GB',
	},
	// Only an objectable operation: no first layer, just the settings link.
	'GB-objection': {
		constraints: [
			consent('posthog', 'analytics', {
				pack: 'gb-duaa',
				requirement: 'can-object',
				sources: ['DUAA s.112'],
			}),
		],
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
		settings: {},
		signals: [],
		territory: 'GB',
	},
	'US-CA': {
		constraints: [
			consent('posthog', 'analytics', {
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
		rights: [ccpaRight],
		settings: { noticeAtCollection: true, signalStatus: true },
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
			consent('posthog', 'analytics'),
			consent('google-ads', 'marketing', { grantBy: 'self' }),
			consent('google-ads', 'marketing', { grantBy: 'guardian' }),
			consent('crm', 'marketing', { activity: 'sale', separate: true }),
		],
		notices: [],
		operations,
		rights: [],
		settings: {
			equalProminence: true,
			pageBlocking: 'allowed',
			rejectOnFirstLayer: true,
		},
		signals: [],
		territory: 'FR',
	},
};

const card = (position: 'start' | 'end' | 'center'): V3Container => ({
	position,
	type: 'card',
});

/**
 * Each place's layout, so stories and tests see every container: a Card
 * (the default), a Banner and a Drawer, inset and flush. None asks for
 * Close: a story or test that wants it passes its own `presentation`.
 */
export const PLACE_PRESENTATION: Readonly<Record<V2Place, V2Presentation>> = {
	DE: { container: card('start'), edgeStyle: 'inset' },
	GB: { container: { side: 'end', type: 'drawer' }, edgeStyle: 'inset' },
	'GB-first-layer': {
		container: { edge: 'top', type: 'banner' },
		edgeStyle: 'inset',
	},
	'GB-objection': { container: card('end'), edgeStyle: 'inset' },
	'US-CA': {
		container: { edge: 'bottom', type: 'banner' },
		edgeStyle: 'flush',
	},
	joint: { container: { side: 'bottom', type: 'drawer' }, edgeStyle: 'flush' },
};

/** A place's layout with Close on its first layer, which the site's presentation asks for. */
export const presentationWithClose = (place: V2Place): V2Presentation => ({
	...PLACE_PRESENTATION[place],
	close: true,
});

/**
 * A `/init` v2 body for one place (`joint`: a 13–15 year old in FR).
 * `presentation` replaces the place's layout (`PLACE_PRESENTATION`).
 */
export const v2InitFor = function v2InitFor(
	place: V2Place,
	serverTime = T0,
	language: V2Language = 'en',
	presentation?: V2Presentation
): V3InitOutput {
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
		envelopeInputs: {
			adapters: [],
			agentOptOutRequiresSignedPermission: false,
			legalLinks: {},
			services: services.filter((s) =>
				policy.operations.some((o) => o.id === s.id)
			),
		},
		policy: {
			...policy,
			adapters: [],
			coverage: { status: 'active', territory },
			hash: `policy:${place.toLowerCase()}`,
			presentation: {
				block: false,
				close: false,
				preselected: [],
				...(presentation ?? PLACE_PRESENTATION[place]),
			},
		},
		resolution: {
			age: { input: age, source: age === 'unknown' ? 'none' : 'site' },
			at: serverTime,
			packs: [],
			place: { source: 'cdn', territory },
			registration: 'none',
		},
		schema: 3,
		serverTime,
		wording: wording(language),
	};
};

const purposeOf = (policy: V3InitOutput['policy'], key: string): Purpose =>
	key.startsWith('purpose:')
		? (key.slice('purpose:'.length) as Purpose)
		: (policy.operations.find((o) => o.id === key)?.purpose ?? 'functionality');

const compareKeys = (a: string, b: string): number => {
	if (a < b) {
		return -1;
	}
	return a > b ? 1 : 0;
};

const toWireScopeAdapters = (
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

/** Engine state → schema-3 wire `State`; anonymous requests get `revisions['known-person'] = 'root'`. */
const toWireState = (
	state: SessionState,
	policy: V3InitOutput['policy'],
	identified = true
): V3State => ({
	adapters: {
		device: toWireScopeAdapters(state.adapters.device),
		'known-person': identified
			? toWireScopeAdapters(state.adapters['known-person'])
			: [],
	},
	grants: state.grants.map((g) => ({
		activity: g.activity,
		actor: g.by,
		at: g.at,
		eventId: g.requestId,
		legacy: g.legacy === true,
		operation: g.target,
		purpose: g.purpose ?? purposeOf(policy, g.target),
		requestId: g.requestId,
		scope: g.scope,
		seq: g.seq,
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
	refusals: state.refusals.map((r) => ({
		activity: r.activity,
		at: r.at,
		eventId: r.requestId,
		migratedVendorDenial: r.migrated === true,
		operation: r.target,
		purpose: r.purpose ?? purposeOf(policy, r.target),
		requestId: r.requestId,
		scope: r.scope,
		seq: r.seq,
	})),
	revision: state.seq === 0 ? 'root' : `r${state.seq}`,
	revisions: {
		device: state.revisions.device,
		'known-person': identified ? state.revisions['known-person'] : 'root',
	},
	rights: state.rights.map((r) => ({
		eventId: r.requestId,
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
		status:
			s.optedBackInAt === undefined
				? ('active' as const)
				: ('opted-back-in' as const),
	})),
});

/** The engine targets a wire command names (api.md §4.2). */
const targetsOf = (
	command: V3WireCommand,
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

/** Formats a `/v1` backend error body. */
export const v1ErrorBody = (
	code: string,
	message: string,
	details?: Record<string, unknown>,
	requestId = 'req-conformance'
) => {
	const error: {
		code: string;
		details?: Record<string, unknown>;
		message: string;
	} = { code, message };
	if (details !== undefined) {
		error.details = details;
	}
	return { error, requestId };
};

export interface MockV2Transport extends V2Transport {
	calls: { route: 'init' | 'state' | 'commands'; body?: unknown }[];
	/** Advances the active release so batches naming the older artifact or policy hash get `422 stale-view`. */
	rotateRelease: () => void;
}

export interface MockV2Options {
	/** The site's layout; default the place's (`PLACE_PRESENTATION`). */
	presentation?: V2Presentation;
}

/**
 * A transport answering the three v2 routes for one place. Commands apply
 * in order with `applyCommand`.
 */
export const createMockV2Transport = function createMockV2Transport(
	place: V2Place,
	now: () => number = Date.now,
	options: MockV2Options = {}
): MockV2Transport {
	const { presentation } = options;
	let release = 0;
	const buildInit = (language: V2Language) => {
		const base = v2InitFor(
			place,
			new Date(now()).toISOString(),
			language,
			presentation
		);
		if (release === 0) {
			return base;
		}
		return {
			...base,
			artifact: {
				...base.artifact,
				digest: `${base.artifact.digest}-r${release}`,
				release: `${base.artifact.release}-r${release}`,
			},
			policy: {
				...base.policy,
				hash: `${base.policy.hash}-r${release}`,
			},
		};
	};
	let init = buildInit('en');
	let policy = toClientPolicy(init);
	let state = initialState();
	const transport: MockV2Transport = {
		calls: [],
		async commands(batch) {
			transport.calls.push({ body: batch, route: 'commands' });
			if (batch.commands.length === 0 || batch.commands.length > 20) {
				throw new ConsentRequestError(400, 'invalid_request');
			}
			if (
				batch.shown.artifact !== init.artifact.digest ||
				batch.shown.policy !== init.policy.hash
			) {
				throw new ConsentRequestError(422, 'invalid_request', 'stale-view');
			}
			const results: V3CommandResult[] = [];
			const observed: Observed = {
				pending: [...batch.shown.pending],
				revisions: {
					device: batch.shown.revisions.device,
					'known-person': batch.shown.revisions['known-person'],
				},
			};
			for (const command of batch.commands) {
				const noticeId =
					init.policy.notices.find((n) => n.version === command.notice)?.id ??
					null;
				let effective = false;
				const targets = targetsOf(command, noticeId);
				for (const [index, target] of targets.entries()) {
					const act: Act = {
						action: command.action,
						actor: command.actor,
						expectedRevision:
							index === 0
								? command.expectedRevision
								: `pending:${command.requestId}`,
						idempotencyKey: `${command.idempotencyKey}#${index}`,
						observed,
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
					if (
						index === targets.length - 1 &&
						command.adapters !== undefined &&
						command.adapters.length > 0
					) {
						act.adapters = command.adapters;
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
				results,
				state: toWireState(
					state,
					init.policy,
					batch.identityToken !== undefined
				),
			};
		},
		async init(query) {
			transport.calls.push({ body: query, route: 'init' });
			init = buildInit(query.lang === 'es' ? 'es' : 'en');
			policy = toClientPolicy(init);
			await Promise.resolve();
			return structuredClone(init);
		},
		rotateRelease() {
			release += 1;
			init = buildInit(init.wording.language === 'es' ? 'es' : 'en');
			policy = toClientPolicy(init);
		},
		async state(body) {
			transport.calls.push({ body, route: 'state' });
			await Promise.resolve();
			return toWireState(state, init.policy, body.identityToken !== undefined);
		},
	};
	return transport;
};
