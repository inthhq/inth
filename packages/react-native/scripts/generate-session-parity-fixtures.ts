/**
 * Generates `packages/native-protocol/session/parity.json`, the scripted
 * session parity fixtures that native SDK ports (Kotlin / Android, Swift)
 * replay against the exact same wire contract and assert canonical JSON
 * equality on every outgoing request, mirror state, envelope hash, and gate.
 *
 * ```bash
 * pnpm --dir packages/react-native generate:session-parity-fixtures
 * ```
 */

import { mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
	accessesDevice,
	artifactFor,
	pack,
	rule,
	T0,
} from '../../policy-packs/src/testing';
import type { Scenario } from '../../policy-packs/src/testing';
import type { Pack } from '../../policy-packs/src/types';
import type {
	V3CommandBatch,
	V3CommandsResponse,
	V3InitOutput,
	V3InitQuery,
	V3State,
	V3StateRequest,
} from '../../sdk/schema/src/api/v3';
import { createSessionClock } from '../../sdk/core/src/session/clock';
import type {
	ConsentSession,
	PressResult,
	SessionCapture,
} from '../../sdk/core/src/session/session';
import { createConsentSession } from '../../sdk/core/src/session/session';
import { ConsentRequestError } from '../../sdk/core/src/session/transport';
import type { V2Transport } from '../../sdk/core/src/session/transport';
import {
	createFixtureBackend,
	fakeLocks,
	memoryStore,
	sequentialUuid,
} from '../../sdk/core/src/session/__tests__/fixture-backend';

const here = dirname(fileURLToPath(import.meta.url));
const repository = resolve(here, '../../..');

export const PARITY_PATH = resolve(
	repository,
	'packages/native-protocol/session/parity.json'
);

const START_MS = Date.parse('2026-06-01T00:00:00Z');
const TEST_SDK = '@inth/sdk@parity+e1';
const TEST_PROPERTY = 'app.example';

/** Recorded HTTP exchange for one call in a scripted step. */
export interface RecordedHttpExchange {
	route: 'init' | 'state' | 'commands';
	request: unknown;
	response?: unknown;
	error?: {
		network?: true;
		status?: number;
		code?: string | null;
		reason?: string | null;
	};
}

/** Observable state captured after each scripted step. */
export interface StepSnapshot {
	status: string;
	firstLayer: string;
	envelopeHash: string | null;
	staleRejections: number;
	mirror: unknown;
	gates: Record<string, unknown>;
	pendingLifts: unknown[];
}

export interface RecordedStep {
	op: string;
	args?: Record<string, unknown>;
	pressResult?: PressResult;
	http: RecordedHttpExchange[];
	after: StepSnapshot;
}

export interface ParityCase {
	id: string;
	description: string;
	config: {
		property: string;
		sdk: string;
		subjectId: string;
		startMs: number;
		autoFlush: boolean;
		age?: unknown;
		language?: string;
	};
	steps: RecordedStep[];
}

export interface ParityDocument {
	$comment: string;
	v: 1;
	cases: ParityCase[];
}

const consentScenario = (
	extra: {
		vendors?: 'none' | 'named' | 'choice';
		rejectOnFirstLayer?: boolean;
		close?: boolean;
		onClose?: 'nothing' | 'refuse';
		noticeOnly?: boolean;
		revisionTag?: string;
	} = {}
): Scenario => ({
	coverage: { XT: [{ effective: { from: T0 }, packs: ['xt'] }] },
	packs: [
		pack({
			activities: {
				'device-access': rule('device-access', {
					default: extra.noticeOnly ? 'notice' : 'consent',
				}),
			},
			appliesTo: ['XT'],
			duties: [
				...(extra.vendors
					? [
							{
								id: 'vendors',
								sources: ['law'],
								value: { vendors: extra.vendors },
							},
						]
					: []),
				...(extra.rejectOnFirstLayer
					? [
							{
								id: 'reject-first',
								sources: ['law'],
								value: { rejectOnFirstLayer: true },
							},
						]
					: []),
				...(extra.onClose
					? [
							{
								id: 'on-close',
								sources: ['law'],
								value: { onClose: extra.onClose },
							},
						]
					: []),
			],
			id: 'xt',
			interpretations: [accessesDevice()],
		}),
	],
	presentation: extra.close
		? [{ close: true, container: { position: 'start', type: 'card' } }]
		: undefined,
	services: [
		{
			facts: { accessesDevice: true },
			id: 'stats',
			purpose: 'measurement',
			vendor: 'acme',
		},
		{
			facts: { accessesDevice: true },
			id: 'ads',
			purpose: 'marketing',
			vendor: 'acme',
		},
		...(extra.revisionTag
			? [
					{
						facts: { accessesDevice: true },
						id: extra.revisionTag,
						purpose: 'experience' as const,
						vendor: 'acme',
					},
				]
			: []),
	],
});

const saleInterpretation = {
	activity: 'sale' as const,
	id: 'sells',
	sources: ['law'],
	when: [{ fact: 'valueExchange' as const, in: ['monetary' as const] }],
};

const usCaTwoStepPack = (): Pack =>
	pack({
		activities: { sale: rule('sale', { default: 'opt-out' }) },
		appliesTo: ['US-CA'],
		duties: [
			{
				id: 'gpc',
				sources: ['law'],
				value: { gpc: [{ activity: 'sale', handling: 'required' }] },
			},
		],
		id: 'us-ca',
		interpretations: [saleInterpretation],
		rights: [
			{
				activities: ['sale'],
				id: 'opt-out-sale',
				key: 'opt-out-sale-share',
				placement: ['persistent-link'],
				scope: 'both',
				sources: ['law'],
				titles: { en: 'Your privacy choices' },
				twoStepLift: true,
			},
		],
	});

const caScenario = (): Scenario => ({
	ageBounds: [13, 16],
	coverage: { 'US-CA': [{ effective: { from: T0 }, packs: ['us-ca'] }] },
	packs: [usCaTwoStepPack()],
	services: [
		{
			facts: { valueExchange: 'monetary' },
			id: 'shop-ads',
			purpose: 'marketing',
			vendor: 'acme',
		},
	],
});

/** Canonical deep clone removing `undefined` fields the same way JSON does. */
const jsonClone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

const snapshotOf = (session: ConsentSession): StepSnapshot => ({
	envelopeHash: session.envelope?.hash ?? null,
	firstLayer: session.firstLayer,
	gates: Object.fromEntries(
		[...session.gates.entries()]
			.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
			.map(([key, result]) => [key, jsonClone(result)])
	),
	mirror: jsonClone(session.state),
	pendingLifts: jsonClone([...session.pendingLifts]),
	staleRejections: session.staleRejections,
	status: session.status,
});

interface Runner {
	session: ConsentSession;
	backend: ReturnType<typeof createFixtureBackend>;
	clock: { ms: number };
	captures: Map<string, SessionCapture>;
	steps: RecordedStep[];
	overrideCommands:
		| ((batch: V3CommandBatch) => Promise<V3CommandsResponse>)
		| null;
	step: (
		op: string,
		args: Record<string, unknown> | undefined,
		run: () => Promise<PressResult | void> | PressResult | void
	) => Promise<PressResult | undefined>;
	reload: (extra?: { autoFlush?: boolean }) => void;
}

const createRunner = function createRunner(
	scenario: Scenario,
	options: {
		place: string | null;
		subjectId: string;
		autoFlush?: boolean;
		age?: { atLeast?: number; below?: number } | 'unknown';
		language?: string;
	}
): Runner {
	const clock = { ms: START_MS };
	const now = () => clock.ms;
	const backend = createFixtureBackend({
		ageBounds: scenario.ageBounds ?? [],
		artifact: artifactFor(scenario),
		now,
		place: options.place,
		services: scenario.services,
	});
	const store = memoryStore();
	const uuid = sequentialUuid('id');
	const locks = fakeLocks();
	let activeHttp: RecordedHttpExchange[] = [];
	const runner: Runner = {
		backend,
		captures: new Map(),
		clock,
		overrideCommands: null,
		reload(extra = {}) {
			runner.session = makeSession(extra.autoFlush ?? options.autoFlush ?? false);
		},
		session: null as unknown as ConsentSession,
		async step(op, args, run) {
			activeHttp = [];
			const pressResult = await run();
			const record: RecordedStep = {
				after: snapshotOf(runner.session),
				http: activeHttp,
				op,
			};
			if (args !== undefined) {
				record.args = jsonClone(args);
			}
			if (pressResult !== undefined) {
				record.pressResult = jsonClone(pressResult);
			}
			runner.steps.push(record);
			return pressResult ?? undefined;
		},
		steps: [],
	};

	const transport: V2Transport = {
		async commands(batch: V3CommandBatch): Promise<V3CommandsResponse> {
			const req = jsonClone(batch);
			try {
				const res = await (runner.overrideCommands
					? runner.overrideCommands(batch)
					: backend.commands(batch));
				activeHttp.push({
					request: req,
					response: jsonClone(res),
					route: 'commands',
				});
				return res;
			} catch (err) {
				if (err instanceof ConsentRequestError) {
					activeHttp.push({
						error: {
							code: err.code,
							reason: err.reason,
							status: err.status,
						},
						request: req,
						route: 'commands',
					});
				} else {
					activeHttp.push({
						error: { network: true },
						request: req,
						route: 'commands',
					});
				}
				throw err;
			}
		},
		async init(query: V3InitQuery): Promise<V3InitOutput> {
			const req = jsonClone(query);
			try {
				const res = await backend.init(query);
				activeHttp.push({
					request: req,
					response: jsonClone(res),
					route: 'init',
				});
				return res;
			} catch (err) {
				if (err instanceof ConsentRequestError) {
					activeHttp.push({
						error: {
							code: err.code,
							reason: err.reason,
							status: err.status,
						},
						request: req,
						route: 'init',
					});
				} else {
					activeHttp.push({
						error: { network: true },
						request: req,
						route: 'init',
					});
				}
				throw err;
			}
		},
		async state(body: V3StateRequest): Promise<V3State> {
			const req = jsonClone(body);
			try {
				const res = await backend.state(body);
				activeHttp.push({
					request: req,
					response: jsonClone(res),
					route: 'state',
				});
				return res;
			} catch (err) {
				if (err instanceof ConsentRequestError) {
					activeHttp.push({
						error: {
							code: err.code,
							reason: err.reason,
							status: err.status,
						},
						request: req,
						route: 'state',
					});
				} else {
					activeHttp.push({
						error: { network: true },
						request: req,
						route: 'state',
					});
				}
				throw err;
			}
		},
	};

	const makeSession = (autoFlush: boolean): ConsentSession =>
		createConsentSession({
			age: options.age,
			autoFlush,
			clock: createSessionClock({ monotonic: now, wallClock: now }),
			contract: 2,
			cookie: null,
			indexedDB: null,
			language: options.language,
			locks,
			property: TEST_PROPERTY,
			readGpc: () => false,
			sdk: TEST_SDK,
			setTimer: null,
			storage: store,
			subjectId: options.subjectId,
			transport,
			uuid,
			writeV3Projection: false,
		});

	runner.session = makeSession(options.autoFlush ?? false);
	return runner;
};

const makeCase = (
	id: string,
	description: string,
	subjectId: string,
	runner: Runner,
	extra: {
		autoFlush?: boolean;
		age?: unknown;
		language?: string;
	} = {}
): ParityCase => ({
	config: {
		...(extra.age === undefined ? {} : { age: extra.age }),
		autoFlush: extra.autoFlush ?? false,
		...(extra.language === undefined ? {} : { language: extra.language }),
		property: TEST_PROPERTY,
		sdk: TEST_SDK,
		startMs: START_MS,
		subjectId,
	},
	description,
	id,
	steps: runner.steps,
});

export const buildSessionParityDocument =
	async function buildSessionParityDocument(): Promise<ParityDocument> {
		const cases: ParityCase[] = [];

		// 1. First visit and accept
		{
			const subjectId = 'sub_parity_accept';
			const r = createRunner(consentScenario({ rejectOnFirstLayer: true }), {
				place: 'XT',
				subjectId,
			});
			await r.step('start', undefined, () => r.session.start());
			await r.step(
				'press',
				{ control: 'accept-all', source: 'banner' },
				() => r.session.press('accept-all', { source: 'banner' })
			);
			await r.step('flush', undefined, () => r.session.flush());
			cases.push(
				makeCase(
					'first-visit-accept',
					'First visit resolves choice first layer, accept-all grants purposes and opens gates.',
					subjectId,
					r
				)
			);
		}

		// 2. First visit and reject
		{
			const subjectId = 'sub_parity_reject';
			const r = createRunner(consentScenario({ rejectOnFirstLayer: true }), {
				place: 'XT',
				subjectId,
			});
			await r.step('start', undefined, () => r.session.start());
			await r.step(
				'press',
				{ control: 'reject-all', source: 'banner' },
				() => r.session.press('reject-all', { source: 'banner' })
			);
			await r.step('flush', undefined, () => r.session.flush());
			cases.push(
				makeCase(
					'first-visit-reject',
					'First visit reject-all refuses purposes, remembers refusal, closes first layer.',
					subjectId,
					r
				)
			);
		}

		// 3. Custom save with several parts (restrictive first, expanding chained via pending:)
		{
			const subjectId = 'sub_parity_custom';
			const r = createRunner(consentScenario({ vendors: 'choice' }), {
				place: 'XT',
				subjectId,
			});
			await r.step('start', undefined, () => r.session.start());
			await r.step('set', { control: 'op:stats@measurement', value: false }, () => {
				r.session.set('op:stats@measurement', false);
			});
			await r.step('set', { control: 'op:ads@marketing', value: true }, () => {
				r.session.set('op:ads@marketing', true);
			});
			await r.step('save', { source: 'dialog' }, () =>
				r.session.save({ source: 'dialog' })
			);
			await r.step('flush', undefined, () => r.session.flush());
			cases.push(
				makeCase(
					'custom-save-multi-part',
					'Custom save with mixed directions emits restrictive act first and chains expanding grant.',
					subjectId,
					r
				)
			);
		}

		// 4. Opt-out right and its two-step lift
		{
			const subjectId = 'sub_parity_twostep';
			const r = createRunner(caScenario(), {
				age: { atLeast: 16 },
				place: 'US-CA',
				subjectId,
			});
			await r.step('start', undefined, () => r.session.start());
			await r.step(
				'press',
				{
					control: 'right:us-ca:opt-out-sale',
					right: 'us-ca:opt-out-sale',
					source: 'widget',
				},
				() =>
					r.session.press('right:us-ca:opt-out-sale', {
						right: 'us-ca:opt-out-sale',
						source: 'widget',
					})
			);
			await r.step('flush', undefined, () => r.session.flush());
			const step1 = await r.step(
				'press',
				{
					control: 'right:us-ca:opt-out-sale',
					lift: true,
					right: 'us-ca:opt-out-sale',
					source: 'dialog',
				},
				() =>
					r.session.press('right:us-ca:opt-out-sale', {
						lift: true,
						right: 'us-ca:opt-out-sale',
						source: 'dialog',
					})
			);
			await r.step('flush', undefined, () => r.session.flush());
			const reqId =
				step1?.ok === true ? step1.confirmationRequired?.requestId : undefined;
			if (!reqId) {
				throw new Error('Expected confirmationRequired from step 1 lift');
			}
			await r.step(
				'confirm',
				{ requestId: reqId, source: 'dialog' },
				() => r.session.confirm(reqId, { source: 'dialog' })
			);
			await r.step('flush', undefined, () => r.session.flush());
			cases.push(
				makeCase(
					'opt-out-right-two-step-lift',
					'US-CA opt-out right blocks sale operation; two-step lift requires step 1 then confirm(requestId).',
					subjectId,
					r,
					{ age: { atLeast: 16 } }
				)
			);
		}

		// 5. Refused part (envelope_required resend with body, plus terminal refused restrictive act)
		{
			const subjectId = 'sub_parity_refused';
			const r = createRunner(consentScenario({ rejectOnFirstLayer: true }), {
				autoFlush: false,
				place: 'XT',
				subjectId,
			});
			await r.step('start', undefined, () => r.session.start());
			await r.step(
				'press',
				{ control: 'reject-all', source: 'banner' },
				() => r.session.press('reject-all', { source: 'banner' })
			);
			let refusedOnce = false;
			r.overrideCommands = async (batch) => {
				if (!refusedOnce) {
					refusedOnce = true;
					const state = await r.backend.state({
						property: TEST_PROPERTY,
						subjectId,
					});
					return {
						results: batch.commands.map((c) => ({
							code: 'invalid_command',
							idempotencyKey: c.idempotencyKey,
							status: 'refused' as const,
						})),
						state,
					};
				}
				return r.backend.commands(batch);
			};
			await r.step('flush', undefined, () => r.session.flush());
			// Restrictive refusal stays mirrored even after server refused it; now accept-all supersedes it.
			r.overrideCommands = null;
			await r.step(
				'press',
				{ control: 'accept-all', source: 'dialog' },
				() => r.session.press('accept-all', { source: 'dialog' })
			);
			await r.step('flush', undefined, () => r.session.flush());
			cases.push(
				makeCase(
					'refused-part',
					'A server-refused restrictive act remains applied in the mirror until a later effective act supersedes it.',
					subjectId,
					r,
					{ autoFlush: false }
				)
			);
		}

		// 6. Stale view (local capture overtaken by later restriction)
		{
			const subjectId = 'sub_parity_stale';
			const r = createRunner(consentScenario({ rejectOnFirstLayer: true }), {
				place: 'XT',
				subjectId,
			});
			await r.step('start', undefined, () => r.session.start());
			await r.step('capture', { name: 'initial' }, () => {
				const cap = r.session.capture();
				if (cap) {
					r.captures.set('initial', cap);
				}
			});
			await r.step(
				'press',
				{ control: 'reject-all', source: 'banner' },
				() => r.session.press('reject-all', { source: 'banner' })
			);
			await r.step('flush', undefined, () => r.session.flush());
			await r.step(
				'press',
				{ captureName: 'initial', control: 'accept-all', source: 'banner' },
				() =>
					r.session.press('accept-all', {
						source: 'banner',
						view: r.captures.get('initial'),
					})
			);
			cases.push(
				makeCase(
					'stale-view',
					'An expanding press from a captured view overtaken by a later restriction fails locally with stale-view.',
					subjectId,
					r
				)
			);
		}

		// 7. Offline then online (network failure, backoff, then resend with same idempotencyKey)
		{
			const subjectId = 'sub_parity_offline';
			const r = createRunner(consentScenario({ rejectOnFirstLayer: true }), {
				autoFlush: false,
				place: 'XT',
				subjectId,
			});
			await r.step('start', undefined, () => r.session.start());
			await r.step(
				'press',
				{ control: 'accept-all', source: 'banner' },
				() => r.session.press('accept-all', { source: 'banner' })
			);
			r.backend.failNext = 1;
			await r.step('flush', undefined, () => r.session.flush());
			await r.step('advance', { ms: 1000 }, () => {
				r.clock.ms += 1000;
			});
			await r.step('flush', undefined, () => r.session.flush());
			cases.push(
				makeCase(
					'offline-then-online',
					'Network error queues retry with backoff while mirror stays applied; advancing clock delivers with same idempotencyKey.',
					subjectId,
					r,
					{ autoFlush: false }
				)
			);
		}

		// 8. Kill between press and send (persisted outbox resends once with same idempotencyKey)
		{
			const subjectId = 'sub_parity_kill';
			const r = createRunner(consentScenario({ rejectOnFirstLayer: true }), {
				autoFlush: false,
				place: 'XT',
				subjectId,
			});
			await r.step('start', undefined, () => r.session.start());
			await r.step(
				'press',
				{ control: 'accept-all', source: 'banner' },
				() => r.session.press('accept-all', { source: 'banner' })
			);
			// Simulate process kill before flush: new session over the same persistent store.
			await r.step('reload', { autoFlush: false }, () => {
				r.reload({ autoFlush: false });
			});
			await r.step('start', undefined, () => r.session.start());
			await r.step('flush', undefined, () => r.session.flush());
			cases.push(
				makeCase(
					'kill-between-press-and-send',
					'Process kill between press and send preserves the outbox and delivers once on relaunch with the exact same idempotencyKey.',
					subjectId,
					r,
					{ autoFlush: false }
				)
			);
		}

		// 9. Moved release (422 stale-view refreshes /init and rebuilds restrictive act)
		{
			const subjectId = 'sub_parity_moved';
			const v1 = consentScenario({ rejectOnFirstLayer: true });
			const v2 = consentScenario({
				rejectOnFirstLayer: true,
				revisionTag: 'chat',
			});
			const r = createRunner(v1, {
				autoFlush: false,
				place: 'XT',
				subjectId,
			});
			await r.step('start', undefined, () => r.session.start());
			await r.step(
				'press',
				{ control: 'reject-all', source: 'banner' },
				() => r.session.press('reject-all', { source: 'banner' })
			);
			r.backend.publish(artifactFor(v2), { services: v2.services });
			await r.step('flush', undefined, () => r.session.flush());
			cases.push(
				makeCase(
					'moved-release',
					'Server 422 stale-view when release moves refreshes /init, rebuilds restrictive act against new policy, and succeeds.',
					subjectId,
					r,
					{ autoFlush: false }
				)
			);
		}

		// 10. Identify and sign out (reload anonymous)
		{
			const subjectId = 'sub_parity_identify';
			const jwt =
				'eyJhbGciOiJub25lIn0.eyJpc3MiOiJodHRwczovL2F1dGguZXhhbXBsZSIsInN1YiI6InVzZXItNDIifQ.sig';
			const r = createRunner(consentScenario({ rejectOnFirstLayer: true }), {
				place: 'XT',
				subjectId,
			});
			await r.step('start', undefined, () => r.session.start());
			await r.step(
				'press',
				{ control: 'accept-all', source: 'banner' },
				() => r.session.press('accept-all', { source: 'banner' })
			);
			await r.step('flush', undefined, () => r.session.flush());
			await r.step('identify', { identityToken: jwt }, () =>
				r.session.identify(jwt)
			);
			await r.step(
				'press',
				{ control: 'reject-all', source: 'dialog' },
				() => r.session.press('reject-all', { source: 'dialog' })
			);
			await r.step('flush', undefined, () => r.session.flush());
			// Sign out: reload session without identify -> anonymous device scope, no identityToken on batches
			await r.step('reload', { autoFlush: false }, () => {
				r.reload({ autoFlush: false });
			});
			await r.step('start', undefined, () => r.session.start());
			await r.step(
				'press',
				{ control: 'accept-all', source: 'dialog' },
				() => r.session.press('accept-all', { source: 'dialog' })
			);
			await r.step('flush', undefined, () => r.session.flush());
			cases.push(
				makeCase(
					'identify-and-sign-out',
					'identify sends identityToken on /state and batches; signing out returns to device scope with no token.',
					subjectId,
					r
				)
			);
		}

		// 11. Notice acknowledge and close dismissal
		{
			const subjectId = 'sub_parity_notice';
			const r = createRunner(
				consentScenario({
					close: true,
					noticeOnly: true,
					onClose: 'nothing',
				}),
				{
					place: 'XT',
					subjectId,
				}
			);
			await r.step('start', undefined, () => r.session.start());
			await r.step('dismiss', { how: 'close', source: 'banner' }, () =>
				r.session.dismiss('close', { source: 'banner' })
			);
			await r.step('flush', undefined, () => r.session.flush());
			await r.step('acknowledge', { source: 'banner' }, () =>
				r.session.acknowledge({ source: 'banner' })
			);
			await r.step('flush', undefined, () => r.session.flush());
			cases.push(
				makeCase(
					'notice-acknowledge-and-dismiss',
					'Notice-only first layer handles close dismissal (onClose: nothing) and notice.acknowledged with notice version.',
					subjectId,
					r
				)
			);
		}

		// 12. Signed-in opt-outs follow the person (known-person scope, lift targets known-person first)
		{
			const subjectId = 'sub_parity_signed_in_optout';
			const jwt =
				'eyJhbGciOiJub25lIn0.eyJpc3MiOiJodHRwczovL2F1dGguZXhhbXBsZSIsInN1YiI6InVzZXItOTkifQ.sig';
			const r = createRunner(caScenario(), {
				age: { atLeast: 16 },
				place: 'US-CA',
				subjectId,
			});
			await r.step('start', undefined, () => r.session.start());
			// Anonymous opt-out records at device scope.
			await r.step(
				'press',
				{
					control: 'right:us-ca:opt-out-sale',
					right: 'us-ca:opt-out-sale',
					source: 'widget',
				},
				() =>
					r.session.press('right:us-ca:opt-out-sale', {
						right: 'us-ca:opt-out-sale',
						source: 'widget',
					})
			);
			await r.step('flush', undefined, () => r.session.flush());
			// Sign in and opt out again -> records at known-person scope.
			await r.step('identify', { identityToken: jwt }, () =>
				r.session.identify(jwt)
			);
			await r.step(
				'press',
				{
					control: 'right:us-ca:opt-out-sale',
					right: 'us-ca:opt-out-sale',
					source: 'widget',
				},
				() =>
					r.session.press('right:us-ca:opt-out-sale', {
						right: 'us-ca:opt-out-sale',
						source: 'widget',
					})
			);
			await r.step('flush', undefined, () => r.session.flush());
			// Signed-in lift targets known-person first and leaves device opt-out alone.
			const step1Person = await r.step(
				'press',
				{
					control: 'right:us-ca:opt-out-sale',
					lift: true,
					right: 'us-ca:opt-out-sale',
					source: 'dialog',
				},
				() =>
					r.session.press('right:us-ca:opt-out-sale', {
						lift: true,
						right: 'us-ca:opt-out-sale',
						source: 'dialog',
					})
			);
			await r.step('flush', undefined, () => r.session.flush());
			const personReqId =
				step1Person?.ok === true
					? step1Person.confirmationRequired?.requestId
					: undefined;
			if (!personReqId) {
				throw new Error(
					'Expected confirmationRequired from signed-in known-person step 1 lift'
				);
			}
			await r.step(
				'confirm',
				{ requestId: personReqId, source: 'dialog' },
				() => r.session.confirm(personReqId, { source: 'dialog' })
			);
			await r.step('flush', undefined, () => r.session.flush());
			// Second lift while still signed in now targets the remaining device opt-out.
			const step1Device = await r.step(
				'press',
				{
					control: 'right:us-ca:opt-out-sale',
					lift: true,
					right: 'us-ca:opt-out-sale',
					source: 'dialog',
				},
				() =>
					r.session.press('right:us-ca:opt-out-sale', {
						lift: true,
						right: 'us-ca:opt-out-sale',
						source: 'dialog',
					})
			);
			await r.step('flush', undefined, () => r.session.flush());
			const deviceReqId =
				step1Device?.ok === true
					? step1Device.confirmationRequired?.requestId
					: undefined;
			if (!deviceReqId) {
				throw new Error(
					'Expected confirmationRequired from signed-in device fallback step 1 lift'
				);
			}
			await r.step(
				'confirm',
				{ requestId: deviceReqId, source: 'dialog' },
				() => r.session.confirm(deviceReqId, { source: 'dialog' })
			);
			await r.step('flush', undefined, () => r.session.flush());
			cases.push(
				makeCase(
					'signed-in-opt-out-and-two-step-lift',
					'After identify, exercising a non-device-only right records at known-person scope; signed-in lifts target known-person first, leaving device opt-out alone, and pendingLifts/confirm cover both scopes.',
					subjectId,
					r,
					{ age: { atLeast: 16 } }
				)
			);
		}

		return {
			$comment:
				'Generated by packages/react-native/scripts/generate-session-parity-fixtures.ts. Do not edit by hand.',
			cases,
			v: 1,
		};
	};

export const serializeSessionParityDocument = (doc: ParityDocument): string =>
	`${JSON.stringify(doc, null, '\t')}\n`;

const invokedAsProgram = function invokedAsProgram(): boolean {
	const [, entry] = process.argv;
	if (entry === undefined) {
		return false;
	}
	try {
		return realpathSync(entry) === realpathSync(fileURLToPath(import.meta.url));
	} catch {
		return false;
	}
};

if (invokedAsProgram()) {
	buildSessionParityDocument()
		.then((doc) => {
			mkdirSync(dirname(PARITY_PATH), { recursive: true });
			writeFileSync(PARITY_PATH, serializeSessionParityDocument(doc));
		})
		.catch((err) => {
			console.error(err);
			process.exitCode = 1;
		});
}
