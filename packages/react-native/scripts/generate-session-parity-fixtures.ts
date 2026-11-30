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
import type { Pack, Period } from '../../policy-packs/src/types';
import {
	createFixtureBackend,
	fakeLocks,
	memoryStore,
	sequentialUuid,
} from '../../sdk/core/src/session/__tests__/fixture-backend';
import { createSessionClock } from '../../sdk/core/src/session/clock';
import type {
	ConsentSession,
	PressResult,
	SessionCapture,
} from '../../sdk/core/src/session/session';
import { createConsentSession } from '../../sdk/core/src/session/session';
import { ConsentRequestError } from '../../sdk/core/src/session/transport';
import type { V2Transport } from '../../sdk/core/src/session/transport';
import type {
	V3CommandBatch,
	V3CommandsResponse,
	V3InitOutput,
	V3InitQuery,
	V3State,
	V3StateRequest,
} from '../../sdk/schema/src/api/v3';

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
	route: 'init' | 'state' | 'commands' | 'impressions';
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
	subjectId: string;
	mirror: unknown;
	gates: Record<string, unknown>;
	pendingLifts: unknown[];
	experiment?: { id: string; arm: string; assignedBy: string };
}

export interface RecordedStep {
	op: string;
	args?: Record<string, unknown>;
	pressResult?: PressResult;
	http: RecordedHttpExchange[];
	after: StepSnapshot;
}

export interface ParityExperimentConfig {
	id: string;
	arms: Record<string, { theme?: Record<string, unknown> }>;
	arm?: string;
	split?: Record<string, number>;
}

export interface ParityCase {
	id: string;
	description: string;
	config: {
		property: string;
		sdk: string;
		subjectId?: string;
		startMs: number;
		autoFlush: boolean;
		age?: unknown;
		language?: string;
		identityTokenRefreshQueue?: (string | null)[];
		experiment?: ParityExperimentConfig;
		randomQueue?: number[];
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
		onClose?: 'nothing' | 'refuse';
		noticeOnly?: boolean;
		revisionTag?: string;
		reaskAfter?: Period;
		refusalMin?: Period;
	} = {}
): Scenario => {
	const scenario: Scenario = {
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
					...(extra.refusalMin
						? [
								{
									id: 'refusal-min',
									sources: ['law'],
									value: { refusalMin: extra.refusalMin },
								},
							]
						: []),
				],
				id: 'xt',
				interpretations: [accessesDevice()],
			}),
		],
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
	};
	if (extra.reaskAfter) {
		scenario.config = { reaskAfter: extra.reaskAfter };
	}
	return scenario;
};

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

const compareKeys = (a: string, b: string): number => {
	if (a < b) {
		return -1;
	}
	if (a > b) {
		return 1;
	}
	return 0;
};

const snapshotOf = (session: ConsentSession): StepSnapshot => {
	const snap: Partial<StepSnapshot> = {
		envelopeHash: session.envelope?.hash ?? null,
	};
	if (session.experiment !== null) {
		snap.experiment = {
			arm: session.experiment.arm,
			assignedBy: session.experiment.assignedBy,
			id: session.experiment.id,
		};
	}
	snap.firstLayer = session.firstLayer;
	snap.gates = Object.fromEntries(
		[...session.gates.entries()]
			.sort(([a], [b]) => compareKeys(a, b))
			.map(([key, result]) => [key, jsonClone(result)])
	);
	snap.mirror = jsonClone(session.state);
	snap.pendingLifts = jsonClone([...session.pendingLifts]);
	snap.staleRejections = session.staleRejections;
	snap.status = session.status;
	snap.subjectId = session.subjectId;
	return snap as StepSnapshot;
};

interface Runner {
	session: ConsentSession;
	backend: ReturnType<typeof createFixtureBackend>;
	clock: { ms: number };
	captures: Map<string, SessionCapture>;
	steps: RecordedStep[];
	overrideInit: ((query: V3InitQuery) => Promise<V3InitOutput>) | null;
	overrideState: ((body: V3StateRequest) => Promise<V3State>) | null;
	overrideCommands:
		| ((batch: V3CommandBatch) => Promise<V3CommandsResponse>)
		| null;
	step: (
		op: string,
		args: Record<string, unknown> | undefined,
		run:
			| (() => Promise<PressResult | undefined>)
			| (() => Promise<void>)
			| (() => PressResult | undefined)
			| (() => void)
	) => Promise<PressResult | undefined>;
	reload: (extra?: { autoFlush?: boolean }) => void;
}

const createRunner = function createRunner(
	scenario: Scenario,
	options: {
		place: string | null;
		subjectId?: string;
		autoFlush?: boolean;
		age?: { atLeast?: number; below?: number } | 'unknown';
		language?: string;
		identityTokenRefreshQueue?: (string | null)[];
		experiment?: ParityExperimentConfig;
		randomQueue?: number[];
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
	const refreshQueue = options.identityTokenRefreshQueue
		? [...options.identityTokenRefreshQueue]
		: undefined;
	const randomQueue = options.randomQueue
		? [...options.randomQueue]
		: undefined;
	let activeHttp: RecordedHttpExchange[] = [];
	const pendingImpressions: Promise<void>[] = [];
	const drainImpressions = async (): Promise<void> => {
		if (pendingImpressions.length === 0) {
			return;
		}
		await Promise.allSettled(pendingImpressions.splice(0));
		await drainImpressions();
	};
	let buildSession: (autoFlush: boolean) => ConsentSession = () => {
		throw new Error('session builder not initialized');
	};
	const runner: Runner = {
		backend,
		captures: new Map(),
		clock,
		overrideCommands: null,
		overrideInit: null,
		overrideState: null,
		reload(extra = {}) {
			runner.session = buildSession(
				extra.autoFlush ?? options.autoFlush ?? false
			);
		},
		session: null as unknown as ConsentSession,
		async step(op, args, run) {
			activeHttp = [];
			const pressResult = await run();
			await drainImpressions();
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
		impressions(body) {
			const req = jsonClone(body);
			const task = (async () => {
				try {
					await backend.impressions?.(body);
					activeHttp.push({
						request: req,
						route: 'impressions',
					});
				} catch (err) {
					if (err instanceof ConsentRequestError) {
						activeHttp.push({
							error: {
								code: err.code,
								reason: err.reason,
								status: err.status,
							},
							request: req,
							route: 'impressions',
						});
					} else {
						activeHttp.push({
							error: { network: true },
							request: req,
							route: 'impressions',
						});
					}
					throw err;
				}
			})();
			pendingImpressions.push(task);
			return task;
		},
		async init(query: V3InitQuery): Promise<V3InitOutput> {
			const req = jsonClone(query);
			try {
				const res = await (runner.overrideInit
					? runner.overrideInit(query)
					: backend.init(query));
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
				const res = await (runner.overrideState
					? runner.overrideState(body)
					: backend.state(body));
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

	buildSession = (autoFlush: boolean): ConsentSession =>
		createConsentSession({
			age: options.age,
			autoFlush,
			clock: createSessionClock({ monotonic: now, wallClock: now }),
			contract: 2,
			cookie: null,
			experiment: options.experiment as never,
			indexedDB: null,
			language: options.language,
			locks,
			onIdentityTokenExpired: refreshQueue
				? () =>
						refreshQueue.length > 0 ? (refreshQueue.shift() ?? null) : null
				: undefined,
			property: TEST_PROPERTY,
			random: randomQueue
				? () => (randomQueue.length > 0 ? (randomQueue.shift() ?? 0) : 0)
				: undefined,
			readGpc: () => false,
			sdk: TEST_SDK,
			setTimer: null,
			storage: store,
			subjectId: options.subjectId,
			transport,
			uuid,
			writeV3Projection: false,
		});

	runner.session = buildSession(options.autoFlush ?? false);
	return runner;
};

const makeCase = (
	id: string,
	description: string,
	subjectId: string | undefined,
	runner: Runner,
	extra: {
		autoFlush?: boolean;
		age?: unknown;
		language?: string;
		identityTokenRefreshQueue?: (string | null)[];
		experiment?: ParityExperimentConfig;
		randomQueue?: number[];
	} = {}
): ParityCase => {
	const config: Partial<ParityCase['config']> = {};
	if (extra.age !== undefined) {
		config.age = extra.age;
	}
	config.autoFlush = extra.autoFlush ?? false;
	if (extra.experiment !== undefined) {
		config.experiment = extra.experiment;
	}
	if (extra.identityTokenRefreshQueue !== undefined) {
		config.identityTokenRefreshQueue = extra.identityTokenRefreshQueue;
	}
	if (extra.language !== undefined) {
		config.language = extra.language;
	}
	config.property = TEST_PROPERTY;
	if (extra.randomQueue !== undefined) {
		config.randomQueue = extra.randomQueue;
	}
	config.sdk = TEST_SDK;
	config.startMs = START_MS;
	if (subjectId !== undefined) {
		config.subjectId = subjectId;
	}
	return {
		config: config as ParityCase['config'],
		description,
		id,
		steps: runner.steps,
	};
};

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
			await r.step('press', { control: 'accept-all', source: 'banner' }, () =>
				r.session.press('accept-all', { source: 'banner' })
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
			await r.step('press', { control: 'reject-all', source: 'banner' }, () =>
				r.session.press('reject-all', { source: 'banner' })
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
			await r.step(
				'set',
				{ control: 'op:stats@measurement', value: false },
				() => {
					r.session.set('op:stats@measurement', false);
				}
			);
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
			await r.step('confirm', { requestId: reqId, source: 'dialog' }, () =>
				r.session.confirm(reqId, { source: 'dialog' })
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
			await r.step('press', { control: 'reject-all', source: 'banner' }, () =>
				r.session.press('reject-all', { source: 'banner' })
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
			await r.step('press', { control: 'accept-all', source: 'dialog' }, () =>
				r.session.press('accept-all', { source: 'dialog' })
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
			await r.step('press', { control: 'reject-all', source: 'banner' }, () =>
				r.session.press('reject-all', { source: 'banner' })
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
			await r.step('press', { control: 'accept-all', source: 'banner' }, () =>
				r.session.press('accept-all', { source: 'banner' })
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
			await r.step('press', { control: 'accept-all', source: 'banner' }, () =>
				r.session.press('accept-all', { source: 'banner' })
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

		// 9. Moved release on restrictive press (accepted against old release with currentArtifact, refreshes /init without rebuilding)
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
			await r.step('press', { control: 'reject-all', source: 'banner' }, () =>
				r.session.press('reject-all', { source: 'banner' })
			);
			r.backend.publish(artifactFor(v2), { services: v2.services });
			await r.step('flush', undefined, () => r.session.flush());
			cases.push(
				makeCase(
					'moved-release',
					'Stale restrictive press is recorded against the old release with currentArtifact and refreshes /init without rebuilding.',
					subjectId,
					r,
					{ autoFlush: false }
				)
			);
		}

		// 9b. Moved release on mixed save (refusal recorded against old release, grant refused as stale-view, refreshes /init)
		{
			const subjectId = 'sub_parity_moved_mixed';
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
				'set',
				{ control: 'purpose:measurement', value: false },
				() => {
					r.session.set('purpose:measurement', false);
				}
			);
			await r.step('set', { control: 'purpose:marketing', value: true }, () => {
				r.session.set('purpose:marketing', true);
			});
			await r.step('save', { source: 'dialog' }, () =>
				r.session.save({ source: 'dialog' })
			);
			r.backend.publish(artifactFor(v2), { services: v2.services });
			await r.step('flush', undefined, () => r.session.flush());
			cases.push(
				makeCase(
					'moved-release-mixed',
					'Stale mixed batch records the refusal against the old release, refuses the grant as stale-view, increments staleRejections, and refreshes /init.',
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
			await r.step('press', { control: 'accept-all', source: 'banner' }, () =>
				r.session.press('accept-all', { source: 'banner' })
			);
			await r.step('flush', undefined, () => r.session.flush());
			await r.step('identify', { identityToken: jwt }, () =>
				r.session.identify(jwt)
			);
			await r.step('press', { control: 'reject-all', source: 'dialog' }, () =>
				r.session.press('reject-all', { source: 'dialog' })
			);
			await r.step('flush', undefined, () => r.session.flush());
			// Sign out: reload session without identify -> anonymous device scope, no identityToken on batches
			await r.step('reload', { autoFlush: false }, () => {
				r.reload({ autoFlush: false });
			});
			await r.step('start', undefined, () => r.session.start());
			await r.step('press', { control: 'accept-all', source: 'dialog' }, () =>
				r.session.press('accept-all', { source: 'dialog' })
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

		// 13. Expired identity token refresh on /state and /commands, then second 401 drops signed-in state and rejects known-person act
		{
			const subjectId = 'sub_parity_token_refresh';
			const makeJwt = (jti: number) =>
				`eyJhbGciOiJub25lIn0.${Buffer.from(JSON.stringify({ iss: 'https://auth.example', jti, sub: 'user-77' })).toString('base64url')}.sig`;
			const expiredTok = makeJwt(1);
			const freshTok1 = makeJwt(2);
			const freshTok2 = makeJwt(3);
			const refreshQueue: (string | null)[] = [freshTok1, freshTok2, freshTok2];
			const r = createRunner(caScenario(), {
				age: { atLeast: 16 },
				identityTokenRefreshQueue: refreshQueue,
				place: 'US-CA',
				subjectId,
			});
			await r.step('start', undefined, () => r.session.start());
			// /state returns 401 for expiredTok -> refreshes once to freshTok1 and retries once.
			r.overrideState = (body) => {
				if (body.identityToken === expiredTok) {
					return Promise.reject(
						new ConsentRequestError(401, 'identity_token_invalid')
					);
				}
				return r.backend.state(body);
			};
			await r.step('identify', { identityToken: expiredTok }, () =>
				r.session.identify(expiredTok)
			);
			r.overrideState = null;

			// /commands returns 401 once for freshTok1 -> refreshes once to freshTok2 and retries once.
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
			let rejectOnce = true;
			r.overrideCommands = (batch) => {
				if (rejectOnce && batch.identityToken === freshTok1) {
					rejectOnce = false;
					return Promise.reject(
						new ConsentRequestError(401, 'identity_token_invalid')
					);
				}
				return r.backend.commands(batch);
			};
			await r.step('flush', undefined, () => r.session.flush());

			// Second 401 on /commands for a known-person act -> refreshes once, still 401 -> drops signed-in state, rejects known-person act, no loop.
			await r.step(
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
			r.overrideCommands = () =>
				Promise.reject(new ConsentRequestError(401, 'identity_token_invalid'));
			await r.step('flush', undefined, () => r.session.flush());

			cases.push(
				makeCase(
					'expired-identity-token-refresh-and-fallback',
					'On 401 identity_token_invalid from /state or /commands, onIdentityTokenExpired refreshes once and retries once; a second 401 drops signed-in state and rejects known-person acts without looping.',
					subjectId,
					r,
					{
						age: { atLeast: 16 },
						identityTokenRefreshQueue: refreshQueue,
					}
				)
			);
		}

		// 14. Expired identity token with no callback requeues device-scope acts without the token
		{
			const subjectId = 'sub_parity_token_requeue_device';
			const jwt =
				'eyJhbGciOiJub25lIn0.eyJpc3MiOiJodHRwczovL2F1dGguZXhhbXBsZSIsInN1YiI6InVzZXItODgifQ.sig';
			const r = createRunner(consentScenario({ rejectOnFirstLayer: true }), {
				place: 'XT',
				subjectId,
			});
			await r.step('start', undefined, () => r.session.start());
			await r.step('identify', { identityToken: jwt }, () =>
				r.session.identify(jwt)
			);
			await r.step('press', { control: 'accept-all', source: 'banner' }, () =>
				r.session.press('accept-all', { source: 'banner' })
			);
			r.overrideCommands = (batch) => {
				if (batch.identityToken !== undefined) {
					return Promise.reject(
						new ConsentRequestError(401, 'identity_token_invalid')
					);
				}
				return r.backend.commands(batch);
			};
			await r.step('flush', undefined, () => r.session.flush());
			cases.push(
				makeCase(
					'expired-identity-token-device-requeue',
					'On 401 identity_token_invalid with no refresh callback, signed-in state is dropped and device-scope acts are requeued and delivered without identityToken.',
					subjectId,
					r
				)
			);
		}

		// 15. Kept late save reports currentArtifact (refetches /init once while keeping saved choice)
		{
			const subjectId = 'sub_parity_late_save_moved';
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
			// Publish v2 while keeping v1 in the late-save window so the save is kept and response carries currentArtifact.
			r.backend.publish(artifactFor(v2), {
				keepPrevious: true,
				services: v2.services,
			});
			await r.step('press', { control: 'accept-all', source: 'banner' }, () =>
				r.session.press('accept-all', { source: 'banner' })
			);
			await r.step('flush', undefined, () => r.session.flush());
			// Second save on the new release omits currentArtifact and does not refetch /init.
			await r.step('press', { control: 'accept-all', source: 'banner' }, () =>
				r.session.press('accept-all', { source: 'banner' })
			);
			await r.step('flush', undefined, () => r.session.flush());
			cases.push(
				makeCase(
					'late-save-moved-release',
					'When a kept late save answers with currentArtifact different from the session artifact, the session refetches /init once while keeping the saved choice.',
					subjectId,
					r,
					{ autoFlush: false }
				)
			);
		}

		// 16. Experiments: assign arm, persist across relaunch, attach to batches, send one impression on first layer
		{
			const subjectId = 'sub_parity_experiment';
			const experiment: ParityExperimentConfig = {
				arms: {
					cool: {
						theme: {
							colors: { primary: '#2563eb' },
						},
					},
					warm: {
						theme: {
							colors: { primary: '#e11d48' },
							consentActions: {
								default: { mode: 'filled', variant: 'primary' },
							},
						},
					},
				},
				id: 'banner-theme',
				split: { control: 0, cool: 1, warm: 3 },
			};
			const randomQueue = [0.5, 0];
			const r = createRunner(consentScenario({ rejectOnFirstLayer: true }), {
				autoFlush: false,
				experiment,
				place: 'XT',
				randomQueue,
				subjectId,
			});
			// Launch 1: picks 'warm' (0.5 * 4 = 2.0 -> past control(0) & cool(1), lands in warm), shows first layer, posts one impression, persists arm.
			await r.step('start', undefined, () => r.session.start());
			await r.step('press', { control: 'accept-all', source: 'banner' }, () =>
				r.session.press('accept-all', { source: 'banner' })
			);
			await r.step('flush', undefined, () => r.session.flush());
			// Launch 2: reloads with random=0.0 (which would pick cool if unpersisted), keeps 'warm' from storage, no impression since first layer is none.
			await r.step('reload', { autoFlush: false }, () => {
				r.reload({ autoFlush: false });
			});
			await r.step('start', undefined, () => r.session.start());
			await r.step(
				'press',
				{ control: 'purpose:marketing', source: 'dialog', value: false },
				() =>
					r.session.press('purpose:marketing', {
						source: 'dialog',
						value: false,
					})
			);
			await r.step('flush', undefined, () => r.session.flush());
			cases.push(
				makeCase(
					'experiment-assignment-impression-and-batch',
					'Assigns an experiment arm from split, posts one first-layer impression, keeps the assigned arm across launches, and sends experiment: { id, arm } on each command batch.',
					subjectId,
					r,
					{
						autoFlush: false,
						experiment,
						randomQueue,
					}
				)
			);
		}

		// 17. Clear rotates a used subject id so a subsequent partial save never resurrects cleared grants
		{
			const r = createRunner(consentScenario({ rejectOnFirstLayer: true }), {
				autoFlush: false,
				place: 'XT',
			});
			await r.step('start', undefined, () => r.session.start());
			await r.step('press', { control: 'accept-all', source: 'banner' }, () =>
				r.session.press('accept-all', { source: 'banner' })
			);
			await r.step('flush', undefined, () => r.session.flush());
			await r.step('clear', undefined, () => r.session.clear());
			// Second clear on the never-used provisional subject keeps its rotated id.
			await r.step('clear', undefined, () => r.session.clear());
			await r.step(
				'press',
				{ control: 'purpose:marketing', source: 'dialog', value: false },
				() =>
					r.session.press('purpose:marketing', {
						source: 'dialog',
						value: false,
					})
			);
			await r.step('flush', undefined, () => r.session.flush());
			cases.push(
				makeCase(
					'clear-rotates-subject-no-resurrection',
					'clear() rotates a used subject to a fresh id, keeps an unused provisional subject id on a repeat clear, and prevents a later partial save from resurrecting cleared grants.',
					undefined,
					r,
					{ autoFlush: false }
				)
			);
		}

		// 18. Fresh start with no visitor action stores no subject id; relaunch mints a new one until the visitor acts
		{
			const r = createRunner(consentScenario({ rejectOnFirstLayer: true }), {
				autoFlush: false,
				place: 'XT',
			});
			await r.step('start', undefined, () => r.session.start());
			// Relaunch after doing nothing: no stored record/subject, so a fresh subject id is minted.
			await r.step('reload', { autoFlush: false }, () => {
				r.reload({ autoFlush: false });
			});
			await r.step('start', undefined, () => r.session.start());
			await r.step('press', { control: 'accept-all', source: 'banner' }, () =>
				r.session.press('accept-all', { source: 'banner' })
			);
			await r.step('flush', undefined, () => r.session.flush());
			// Relaunch after acting: the acted subject id and grants survive.
			await r.step('reload', { autoFlush: false }, () => {
				r.reload({ autoFlush: false });
			});
			await r.step('start', undefined, () => r.session.start());
			cases.push(
				makeCase(
					'fresh-start-relaunch-no-stored-subject',
					'A fresh visitor who starts and reloads without acting stores no subject id and starts the next launch with a new one; once they act, the subject id and grants survive relaunch.',
					undefined,
					r,
					{ autoFlush: false }
				)
			);
		}

		// 19. Save with nothing switched on refuses untouched switches and closes first layer
		{
			const subjectId = 'sub_parity_save_untouched';
			const r = createRunner(consentScenario(), {
				place: 'XT',
				subjectId,
			});
			await r.step('start', undefined, () => r.session.start());
			await r.step('save', { source: 'banner' }, () =>
				r.session.save({ source: 'banner' })
			);
			await r.step('flush', undefined, () => r.session.flush());
			await r.step('reload', { autoFlush: false }, () => {
				r.reload({ autoFlush: false });
			});
			await r.step('start', undefined, () => r.session.start());
			await r.step('save', { source: 'dialog' }, () =>
				r.session.save({ source: 'dialog' })
			);
			cases.push(
				makeCase(
					'custom-save-untouched-refuses',
					'Saving with nothing switched on refuses all untouched unanswered switches, closes the first layer across reload, and a returning no-op save sends nothing.',
					subjectId,
					r
				)
			);
		}

		// 20. After reaskAfter and refusalMin pass, aged-out refusal reads unanswered and saving with nothing switched on records a fresh refusal
		{
			const subjectId = 'sub_parity_reask_save';
			const sixMonthsMs = 185 * 24 * 60 * 60 * 1000;
			const thirtyDaysMs = 30 * 24 * 60 * 60 * 1000;
			const r = createRunner(
				consentScenario({
					reaskAfter: 'P6M',
					refusalMin: 'P6M',
					rejectOnFirstLayer: true,
				}),
				{
					place: 'XT',
					subjectId,
				}
			);
			await r.step('start', undefined, () => r.session.start());
			await r.step('press', { control: 'reject-all', source: 'banner' }, () =>
				r.session.press('reject-all', { source: 'banner' })
			);
			await r.step('flush', undefined, () => r.session.flush());
			await r.step('advance', { ms: sixMonthsMs }, () => {
				r.clock.ms += sixMonthsMs;
			});
			await r.step('reload', { autoFlush: false }, () => {
				r.reload({ autoFlush: false });
			});
			await r.step('start', undefined, () => r.session.start());
			await r.step('save', { source: 'dialog' }, () =>
				r.session.save({ source: 'dialog' })
			);
			await r.step('flush', undefined, () => r.session.flush());
			await r.step('reload', { autoFlush: false }, () => {
				r.reload({ autoFlush: false });
			});
			await r.step('start', undefined, () => r.session.start());
			await r.step('advance', { ms: thirtyDaysMs }, () => {
				r.clock.ms += thirtyDaysMs;
			});
			await r.step('save', { source: 'dialog' }, () =>
				r.session.save({ source: 'dialog' })
			);
			await r.step('flush', undefined, () => r.session.flush());
			cases.push(
				makeCase(
					'reask-after-refusal-save-refuses',
					'After refusalMin and reaskAfter pass, relaunch asks again with unanswered switches; saving with nothing switched on queues and sends a fresh refusal, closes the first layer across relaunch, and a save before the next period sends nothing.',
					subjectId,
					r
				)
			);
		}

		// Policy carrying fallback appearance tokens: Android parses and ignores appearance.
		{
			const subjectId = 'sub_parity_appearance';
			const base = consentScenario({ rejectOnFirstLayer: true });
			const r = createRunner(
				{
					...base,
					config: {
						presentation: [
							{
								appearance: {
									buttonRadius: 9999,
									buttonStyle: 'outlined',
									emphasis: 'equal',
									light: {
										border: '#e5e7eb',
										button: '#111827',
										surface: '#ffffff',
										text: '#111827',
										textMuted: '#6b7280',
									},
									radius: 12,
								},
								container: { position: 'start', type: 'card' },
								where: ['XT'],
							},
						],
					},
				},
				{
					place: 'XT',
					subjectId,
				}
			);
			await r.step('start', undefined, () => r.session.start());
			await r.step('press', { control: 'accept-all', source: 'banner' }, () =>
				r.session.press('accept-all', { source: 'banner' })
			);
			await r.step('flush', undefined, () => r.session.flush());
			cases.push(
				makeCase(
					'policy-with-appearance',
					'Policy with fallback appearance tokens parses cleanly, ignores visual tokens, and saves accept-all with identical envelope and command parity.',
					subjectId,
					r
				)
			);
		}

		// Two places with different wording: distinct template sets and stale-view on move.
		{
			const subjectId = 'sub_parity_per_place_wording';
			const r = createRunner(
				{
					config: {
						wording: {
							en: { 'firstLayer.body': 'Shared project body' },
						},
						wordingOverrides: [
							{
								where: ['DE'],
								wording: {
									en: { 'firstLayer.title': 'Germany privacy banner' },
								},
							},
							{
								where: ['US-CA'],
								wording: {
									en: { 'firstLayer.title': 'California privacy notice' },
								},
							},
						],
					},
					coverage: {
						DE: [{ effective: { from: T0 }, packs: ['de'] }],
						'US-CA': [{ effective: { from: T0 }, packs: ['us-ca'] }],
					},
					packs: [
						pack({
							activities: {
								'device-access': rule('device-access', { default: 'consent' }),
							},
							appliesTo: ['DE'],
							duties: [
								{
									id: 'reject-first',
									sources: ['law'],
									value: { rejectOnFirstLayer: true },
								},
							],
							id: 'de',
							interpretations: [accessesDevice()],
						}),
						pack({
							activities: {
								'device-access': rule('device-access', { default: 'notice' }),
							},
							appliesTo: ['US-CA'],
							id: 'us-ca',
							interpretations: [accessesDevice()],
						}),
					],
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
					],
				},
				{
					place: 'DE',
					subjectId,
				}
			);
			await r.step('start', undefined, () => r.session.start());
			await r.step('capture', { name: 'de-view' }, () => {
				const cap = r.session.capture();
				if (cap) {
					r.captures.set('de-view', cap);
				}
			});
			await r.step('press', { control: 'accept-all', source: 'banner' }, () =>
				r.session.press('accept-all', { source: 'banner' })
			);
			await r.step('flush', undefined, () => r.session.flush());
			r.backend.setPlace('US-CA');
			// A refresh asks /init again; a second start() does nothing.
			await r.step('setLanguage', { language: 'en' }, () =>
				r.session.setLanguage('en')
			);
			await r.step(
				'press',
				{
					captureName: 'de-view',
					control: 'accept-all',
					source: 'banner',
				},
				() =>
					r.session.press('accept-all', {
						source: 'banner',
						view: r.captures.get('de-view'),
					})
			);
			await r.step('acknowledge', { source: 'banner' }, () =>
				r.session.acknowledge({ source: 'banner' })
			);
			await r.step('flush', undefined, () => r.session.flush());
			cases.push(
				makeCase(
					'per-place-wording-differs',
					'Two places with different wording carry distinct template sets, reject presses against the earlier place view as stale-view, and record each place template set on commands.',
					subjectId,
					r
				)
			);
		}

		// Signed-in opt-out rebuilt at device scope on 401 identity_token_invalid (no refresh)
		{
			const subjectId = 'sub_parity_401_optout_device_fallback';
			const jwt =
				'eyJhbGciOiJub25lIn0.eyJpc3MiOiJodHRwczovL2F1dGguZXhhbXBsZSIsInN1YiI6InVzZXItNDEifQ.sig';
			const r = createRunner(caScenario(), {
				age: { atLeast: 16 },
				autoFlush: false,
				place: 'US-CA',
				subjectId,
			});
			await r.step('start', undefined, () => r.session.start());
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
			r.overrideCommands = (batch) => {
				if (batch.identityToken !== undefined) {
					return Promise.reject(
						new ConsentRequestError(401, 'identity_token_invalid')
					);
				}
				return r.backend.commands(batch);
			};
			await r.step('flush', undefined, () => r.session.flush());
			cases.push(
				makeCase(
					'expired-identity-token-opt-out-device-fallback',
					'On 401 identity_token_invalid with no refresh callback, a signed-in opt-out is rebuilt at device scope and recorded without identityToken while gates stay closed.',
					subjectId,
					r,
					{ age: { atLeast: 16 } }
				)
			);
		}

		// Signed-in opt-out rebuilt at device scope on 422 known-person-not-available
		{
			const subjectId = 'sub_parity_422_optout_device_fallback';
			const jwt =
				'eyJhbGciOiJub25lIn0.eyJpc3MiOiJodHRwczovL2F1dGguZXhhbXBsZSIsInN1YiI6InVzZXItNDIifQ.sig';
			const r = createRunner(caScenario(), {
				age: { atLeast: 16 },
				autoFlush: false,
				place: 'US-CA',
				subjectId,
			});
			await r.step('start', undefined, () => r.session.start());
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
			r.overrideCommands = (batch) => {
				if (batch.identityToken !== undefined) {
					return Promise.reject(
						new ConsentRequestError(
							422,
							'invalid_request',
							'known-person-not-available'
						)
					);
				}
				return r.backend.commands(batch);
			};
			await r.step('flush', undefined, () => r.session.flush());
			cases.push(
				makeCase(
					'known-person-unavailable-opt-out-device-fallback',
					'On 422 known-person-not-available, signed-in state is cleared and a signed-in opt-out is rebuilt at device scope and recorded without identityToken while gates stay closed.',
					subjectId,
					r,
					{ age: { atLeast: 16 } }
				)
			);
		}

		// Cold-start offline /init failure, recovery via refresh, and offline refresh failure
		// preserving the existing ready view, gates, and queued choices.
		{
			const subjectId = 'sub_parity_offline_init';
			const r = createRunner(consentScenario({ rejectOnFirstLayer: true }), {
				autoFlush: false,
				place: 'XT',
				subjectId,
			});
			r.overrideInit = () => Promise.reject(new TypeError('offline'));
			await r.step('start', undefined, () => r.session.start());
			await r.step('press', { control: 'accept-all', source: 'banner' }, () =>
				r.session.press('accept-all', { source: 'banner' })
			);
			r.overrideInit = null;
			await r.step('setLanguage', { language: 'en' }, () =>
				r.session.setLanguage('en')
			);
			await r.step(
				'press',
				{ control: 'purpose:measurement', source: 'dialog', value: true },
				() =>
					r.session.press('purpose:measurement', {
						source: 'dialog',
						value: true,
					})
			);
			await r.step('flush', undefined, () => r.session.flush());
			r.overrideInit = () => Promise.reject(new TypeError('offline'));
			await r.step('setLanguage', { language: 'fr' }, () =>
				r.session.setLanguage('fr')
			);
			await r.step(
				'press',
				{ control: 'purpose:marketing', source: 'dialog', value: true },
				() =>
					r.session.press('purpose:marketing', {
						source: 'dialog',
						value: true,
					})
			);
			await r.step('flush', undefined, () => r.session.flush());
			r.overrideInit = null;
			await r.step('setLanguage', { language: 'fr' }, () =>
				r.session.setLanguage('fr')
			);
			cases.push(
				makeCase(
					'offline-init-and-refresh-recovery',
					'Cold-start /init failure fails with gates closed and recovers on refresh; a later offline refresh failure preserves the ready view, gates, and queued choices until online recovery.',
					subjectId,
					r
				)
			);
		}

		// Signed-in opt-out queued on release A, session refreshes to release B (changed
		// wording), then 401 identity_token_invalid rebuilds at device scope keeping release A's
		// shown view, wording, envelope, and original click time.
		{
			const releaseA: Scenario = {
				...caScenario(),
				config: {
					wordingOverrides: [
						{
							where: ['US-CA'],
							wording: {
								en: { 'firstLayer.title': 'Release A privacy choices' },
							},
						},
					],
				},
			};
			const releaseB: Scenario = {
				...caScenario(),
				config: {
					wordingOverrides: [
						{
							where: ['US-CA'],
							wording: {
								en: { 'firstLayer.title': 'Release B privacy choices' },
							},
						},
					],
				},
			};
			const subjectId = 'sub_parity_401_fallback_keeps_shown_view';
			const jwt =
				'eyJhbGciOiJub25lIn0.eyJpc3MiOiJodHRwczovL2F1dGguZXhhbXBsZSIsInN1YiI6InVzZXItcjIifQ.sig';
			const r = createRunner(releaseA, {
				age: { atLeast: 16 },
				autoFlush: false,
				place: 'US-CA',
				subjectId,
			});
			await r.step('start', undefined, () => r.session.start());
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
			r.backend.publish(artifactFor(releaseB), { keepPrevious: true });
			await r.step('advance', { ms: 60_000 }, () => {
				r.clock.ms += 60_000;
			});
			await r.step('setLanguage', { language: 'en' }, () =>
				r.session.setLanguage('en')
			);
			r.overrideCommands = (batch) => {
				if (batch.identityToken !== undefined) {
					return Promise.reject(
						new ConsentRequestError(401, 'identity_token_invalid')
					);
				}
				return r.backend.commands(batch);
			};
			await r.step('flush', undefined, () => r.session.flush());
			cases.push(
				makeCase(
					'identity-fallback-keeps-original-shown-view',
					'On 401 identity_token_invalid after a refresh to release B with changed wording, the rebuilt device opt-out keeps release A shown coordinates, wording, envelope, and original click time.',
					subjectId,
					r,
					{ age: { atLeast: 16 } }
				)
			);
		}

		// Stale opt-out under release A with right r-old answers recorded with effective: false
		// and currentArtifact naming release B whose only right is r-new.
		{
			const renamedRightScenario = (rightId: string): Scenario => ({
				coverage: { 'US-CA': [{ effective: { from: T0 }, packs: ['us-ca'] }] },
				packs: [
					pack({
						activities: { sale: rule('sale', { default: 'opt-out' }) },
						appliesTo: ['US-CA'],
						id: 'us-ca',
						interpretations: [
							{
								activity: 'sale',
								id: 'sells',
								sources: ['law'],
								when: [{ fact: 'valueExchange', in: ['monetary'] }],
							},
						],
						rights: [
							{
								activities: ['sale'],
								id: rightId,
								key: 'opt-out-sale-share',
								placement: ['persistent-link'],
								scope: 'device',
								sources: ['law'],
								titles: { en: 'Do not sell' },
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
			});

			const releaseA = renamedRightScenario('r-old');
			const releaseB = renamedRightScenario('r-new');
			const subjectId = 'sub_parity_stale_optout_effective_false_renamed_right';
			const r = createRunner(releaseA, {
				age: { atLeast: 16 },
				autoFlush: false,
				place: 'US-CA',
				subjectId,
			});
			await r.step('start', undefined, () => r.session.start());
			await r.step(
				'press',
				{
					control: 'right:us-ca:r-old',
					right: 'us-ca:r-old',
					source: 'widget',
				},
				() =>
					r.session.press('right:us-ca:r-old', {
						right: 'us-ca:r-old',
						source: 'widget',
					})
			);
			r.backend.publish(artifactFor(releaseB), { services: releaseB.services });
			const liveArtifactDigest = (await r.backend.init({})).artifact.digest;
			let firstCmd = true;
			r.overrideCommands = (batch) => {
				if (firstCmd) {
					firstCmd = false;
					const [cmd] = batch.commands;
					const at = cmd?.occurredAt ?? new Date(START_MS).toISOString();
					return Promise.resolve({
						currentArtifact: liveArtifactDigest,
						results: [
							{
								effective: false,
								eventId: 'evt-old-1',
								idempotencyKey: cmd?.idempotencyKey ?? '',
								receipt: 'receipt.old-1',
								resultingRevision: 'r1',
								status: 'recorded',
								verification: 'verified',
								verificationReason: null,
							},
						],
						state: {
							adapters: { device: [], 'known-person': [] },
							grants: [],
							notices: [],
							objections: [],
							pendingLifts: [],
							refusals: [],
							revision: 'r1',
							revisions: { device: 'r1', 'known-person': 'root' },
							rights: [
								{
									eventId: 'evt-old-1',
									exercisedAt: at,
									requestId: cmd?.requestId ?? 'req-old-1',
									right: 'us-ca:r-old',
									scope: 'device',
									seq: 1,
								},
							],
							signals: [],
						},
					});
				}
				return r.backend.commands(batch);
			};
			await r.step('flush', undefined, () => r.session.flush());
			await r.step(
				'press',
				{
					control: 'right:us-ca:r-new',
					right: 'us-ca:r-new',
					source: 'widget',
				},
				() =>
					r.session.press('right:us-ca:r-new', {
						right: 'us-ca:r-new',
						source: 'widget',
					})
			);
			await r.step('flush', undefined, () => r.session.flush());
			cases.push(
				makeCase(
					'stale-opt-out-effective-false-renamed-right',
					'A stale opt-out for r-old recorded with effective false and currentArtifact naming a live release with only r-new leaves r-old in state, r-new unexercised with open gate, and lets r-new opt out cleanly.',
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
	try {
		const doc = await buildSessionParityDocument();
		mkdirSync(dirname(PARITY_PATH), { recursive: true });
		writeFileSync(PARITY_PATH, serializeSessionParityDocument(doc));
	} catch (err) {
		console.error(err);
		process.exitCode = 1;
	}
}
