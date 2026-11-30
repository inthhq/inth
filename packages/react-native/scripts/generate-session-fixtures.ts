/**
 * Generates `packages/native-protocol/session/cases.json`, scripted session
 * parity fixtures executed against the TypeScript consent session and its
 * fixture backend.
 *
 * Native SDKs (Swift, Kotlin) replay each case against the recorded transport
 * exchanges and assert canonical JSON parity on every request body sent and
 * the resulting mirror state, envelope hash, and gates after each step.
 *
 * ```bash
 * vpx packages/react-native/scripts/generate-session-fixtures.ts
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
} from '@inth/policy-packs/testing';
import type { Scenario } from '@inth/policy-packs/testing';
import type { Pack } from '@inth/policy-packs/types';
import {
	ConsentRequestError,
	createConsentSession,
	createSessionClock,
	RECORD_V4_KEY,
} from '@inth/sdk/session';
import type {
	ConsentSession,
	ConsentSessionOptions,
	PressResult,
	SessionCapture,
	V2Transport,
} from '@inth/sdk/session';

import {
	createFixtureBackend,
	fakeLocks,
	memoryStore,
	sequentialUuid,
} from '../../sdk/core/src/session/__tests__/fixture-backend';

const here = dirname(fileURLToPath(import.meta.url));
const repository = resolve(here, '../../..');

export const SESSION_CASES_PATH = resolve(
	repository,
	'packages/native-protocol/session/cases.json'
);

const START_MS = Date.parse('2026-06-01T00:00:00Z');
const FIXTURE_SDK = '@inth/sdk@test+e1';

export interface RecordedExchange {
	route: 'init' | 'state' | 'commands' | 'impressions';
	request: unknown;
	clockDeltaBeforeMs: number;
	clockDeltaAfterMs: number;
	response:
		| { ok: true; body: unknown }
		| { ok: false; kind: 'network' }
		| {
				ok: false;
				kind: 'http';
				status: number;
				code: string | null;
				reason: string | null;
		  };
}

export type ScriptAction =
	| { type: 'start' }
	| {
			type: 'press';
			control: string;
			source?: 'banner' | 'dialog' | 'widget' | 'custom-ui';
			value?: boolean;
			right?: string;
			lift?: boolean;
			viewRevision?: string;
			useCapture?: string;
	  }
	| { type: 'capture'; name: string }
	| { type: 'set'; control: string; value: boolean }
	| {
			type: 'save';
			source?: 'banner' | 'dialog' | 'widget' | 'custom-ui';
			viewRevision?: string;
			useCapture?: string;
	  }
	| {
			type: 'dismiss';
			how: 'close' | 'continue';
			source?: 'banner' | 'dialog' | 'widget' | 'custom-ui';
	  }
	| {
			type: 'acknowledge';
			source?: 'banner' | 'dialog' | 'widget' | 'custom-ui';
	  }
	| {
			type: 'confirm';
			requestIdFrom?: string;
			requestId?: string;
			source?: 'banner' | 'dialog' | 'widget' | 'custom-ui';
	  }
	| { type: 'cancel'; requestIdFrom?: string; requestId?: string }
	| { type: 'flush' }
	| { type: 'advance'; ms: number }
	| { type: 'identify'; identityToken: string }
	| { type: 'setLanguage'; language: string | null }
	| { type: 'reload'; autoFlush?: boolean }
	| { type: 'clear' };

export interface SessionParityStep {
	action: ScriptAction;
	exchanges: RecordedExchange[];
	expected: {
		pressResult?: PressResult;
		experiment?: {
			id: string;
			arm: string;
			assignedBy: 'host' | 'inth';
		} | null;
		subjectId: string;
		hasStoredRecord: boolean;
		status: string;
		firstLayer: string;
		envelopeHash: string | null;
		staleRejections: number;
		openOutboxCount: number;
		mirror: unknown;
		gates: Record<
			string,
			{ open: boolean; reasons: string[]; nextChangeAt: string | null }
		>;
	};
}

export interface SessionParityExperimentConfig {
	id: string;
	arms: Record<string, { theme?: Record<string, unknown> }>;
	arm?: string;
	split?: Record<string, number>;
}

export interface SessionParityCase {
	name: string;
	property: string | null;
	subjectId?: string;
	startTimeMs: number;
	sdk: string;
	autoFlush: boolean;
	uuidPrefix: string;
	identityTokenRefreshes?: (string | null)[];
	experiment?: SessionParityExperimentConfig;
	randomValue?: number;
	steps: SessionParityStep[];
}

// MARK: - Scenarios

const saleInterpretation = {
	activity: 'sale' as const,
	id: 'sells',
	sources: ['law'],
	when: [{ fact: 'valueExchange' as const, in: ['monetary' as const] }],
};

const consentScenario: Scenario = {
	coverage: { XT: [{ effective: { from: T0 }, packs: ['xt'] }] },
	packs: [
		pack({
			activities: {
				'device-access': rule('device-access', { default: 'consent' }),
			},
			appliesTo: ['XT'],
			duties: [
				{
					id: 'reject-first',
					sources: ['law'],
					value: { rejectOnFirstLayer: true },
				},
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
	],
};

const multiPartScenario: Scenario = {
	coverage: { XT: [{ effective: { from: T0 }, packs: ['xt'] }] },
	packs: [
		pack({
			activities: {
				'device-access': rule('device-access', { default: 'consent' }),
				profiling: rule('profiling', { default: 'consent', separate: true }),
			},
			appliesTo: ['XT'],
			duties: [
				{
					id: 'vendors-choice',
					sources: ['law'],
					value: { rejectOnFirstLayer: true, vendors: 'choice' },
				},
			],
			id: 'xt',
			interpretations: [
				accessesDevice(),
				{
					activity: 'profiling',
					id: 'profiles',
					sources: ['law'],
					when: [{ fact: 'buildsProfiles', in: [true] }],
				},
			],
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
			facts: { accessesDevice: true, buildsProfiles: true },
			id: 'ads',
			purpose: 'marketing',
			vendor: 'acme',
		},
	],
};

const twoStepRight: Pack['rights'][number] = {
	activities: ['sale'],
	icon: 'ca-privacy-options',
	id: 'opt-out-sale',
	key: 'opt-out-sale',
	placement: ['first-layer', 'persistent-link', 'settings'],
	scope: 'both',
	sources: ['law'],
	titles: { en: 'Do not sell' },
	twoStepLift: true,
};

const optOutTwoStepScenario: Scenario = {
	coverage: { 'US-CA': [{ effective: { from: T0 }, packs: ['us-ca'] }] },
	packs: [
		pack({
			activities: {
				sale: rule('sale', { default: 'opt-out' }),
			},
			appliesTo: ['US-CA'],
			id: 'us-ca',
			interpretations: [saleInterpretation],
			rights: [twoStepRight],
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

const consentScenarioV2: Scenario = {
	coverage: { XT: [{ effective: { from: T0 }, packs: ['xt'] }] },
	packs: [
		pack({
			activities: {
				'device-access': rule('device-access', { default: 'consent' }),
			},
			appliesTo: ['XT'],
			duties: [
				{
					id: 'reject-first',
					sources: ['law'],
					value: { equalProminence: true, rejectOnFirstLayer: true },
				},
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
	],
};

const reaskScenario: Scenario = {
	config: { reaskAfter: 'P6M' },
	coverage: { XT: [{ effective: { from: T0 }, packs: ['xt'] }] },
	packs: [
		pack({
			activities: {
				'device-access': rule('device-access', { default: 'consent' }),
			},
			appliesTo: ['XT'],
			duties: [
				{
					id: 'reject-first',
					sources: ['law'],
					value: { refusalMin: 'P6M', rejectOnFirstLayer: true },
				},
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
	],
};

// MARK: - Recorder

interface CaseRunner {
	readonly session: ConsentSession;
	readonly backend: ReturnType<typeof createFixtureBackend>;
	step: (
		action: ScriptAction,
		before?: () => void
	) => Promise<SessionParityStep>;
	finish: () => SessionParityCase;
}

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

const toRequestError = (error: unknown): ConsentRequestError | null => {
	if (error instanceof ConsentRequestError) {
		return error;
	}
	if (
		typeof error === 'object' &&
		error !== null &&
		typeof (error as { status?: unknown }).status === 'number'
	) {
		const e = error as {
			status: number;
			code?: string | null;
			reason?: string | null;
		};
		return new ConsentRequestError(e.status, e.code ?? null, e.reason ?? null);
	}
	return null;
};

const createCaseRunner = function createCaseRunner(
	name: string,
	scenario: Scenario,
	options: {
		place: string | null;
		autoFlush?: boolean;
		subjectId?: string;
		property?: string | null;
		uuidPrefix?: string;
		identityTokenRefreshes?: (string | null)[];
		experiment?: SessionParityExperimentConfig;
		randomValue?: number;
		onInit?: (
			query: Parameters<V2Transport['init']>[0],
			next: V2Transport['init']
		) => ReturnType<V2Transport['init']>;
		onState?: (
			body: Parameters<V2Transport['state']>[0],
			next: V2Transport['state']
		) => ReturnType<V2Transport['state']>;
		onCommands?: (
			batch: Parameters<V2Transport['commands']>[0],
			next: V2Transport['commands']
		) => ReturnType<V2Transport['commands']>;
	}
): CaseRunner {
	const clock = { ms: START_MS };
	const now = () => clock.ms;
	const property =
		options.property === undefined ? 'shop.example' : options.property;
	const { subjectId } = options;
	const autoFlush = options.autoFlush ?? true;
	const uuidPrefix = options.uuidPrefix ?? 'id';
	const backend = createFixtureBackend({
		ageBounds: scenario.ageBounds ?? [],
		artifact: artifactFor(scenario),
		now,
		place: options.place,
		services: scenario.services,
	});
	const store = memoryStore();
	const uuid = sequentialUuid(uuidPrefix);
	const locks = fakeLocks();

	let currentExchanges: RecordedExchange[] = [];

	const recordingTransport: V2Transport = {
		async commands(batch) {
			const request = clone(batch);
			const beforeMs = clock.ms;
			clock.ms += 1000;
			const deltaBefore = clock.ms - beforeMs;
			try {
				const run = backend.commands.bind(backend);
				const body = options.onCommands
					? await options.onCommands(batch, run)
					: await run(batch);
				const afterStart = clock.ms;
				clock.ms += 1000;
				const deltaAfter = clock.ms - afterStart;
				currentExchanges.push({
					clockDeltaAfterMs: deltaAfter,
					clockDeltaBeforeMs: deltaBefore,
					request,
					response: { body: clone(body), ok: true },
					route: 'commands',
				});
				return body;
			} catch (error) {
				const reqErr = toRequestError(error);
				if (reqErr !== null) {
					currentExchanges.push({
						clockDeltaAfterMs: 0,
						clockDeltaBeforeMs: deltaBefore,
						request,
						response: {
							code: reqErr.code,
							kind: 'http',
							ok: false,
							reason: reqErr.reason,
							status: reqErr.status,
						},
						route: 'commands',
					});
					throw reqErr;
				}
				currentExchanges.push({
					clockDeltaAfterMs: 0,
					clockDeltaBeforeMs: deltaBefore,
					request,
					response: { kind: 'network', ok: false },
					route: 'commands',
				});
				throw error;
			}
		},
		async impressions(body) {
			const request = clone(body);
			try {
				await backend.impressions?.(body);
				currentExchanges.push({
					clockDeltaAfterMs: 0,
					clockDeltaBeforeMs: 0,
					request,
					response: { body: null, ok: true },
					route: 'impressions',
				});
			} catch (error) {
				const reqErr = toRequestError(error);
				if (reqErr !== null) {
					currentExchanges.push({
						clockDeltaAfterMs: 0,
						clockDeltaBeforeMs: 0,
						request,
						response: {
							code: reqErr.code,
							kind: 'http',
							ok: false,
							reason: reqErr.reason,
							status: reqErr.status,
						},
						route: 'impressions',
					});
					throw reqErr;
				}
				currentExchanges.push({
					clockDeltaAfterMs: 0,
					clockDeltaBeforeMs: 0,
					request,
					response: { kind: 'network', ok: false },
					route: 'impressions',
				});
				throw error;
			}
		},
		async init(query) {
			const request = clone(query);
			try {
				const run = backend.init.bind(backend);
				const body = options.onInit
					? await options.onInit(query, run)
					: await run(query);
				currentExchanges.push({
					clockDeltaAfterMs: 0,
					clockDeltaBeforeMs: 0,
					request,
					response: { body: clone(body), ok: true },
					route: 'init',
				});
				return body;
			} catch (error) {
				const reqErr = toRequestError(error);
				if (reqErr !== null) {
					currentExchanges.push({
						clockDeltaAfterMs: 0,
						clockDeltaBeforeMs: 0,
						request,
						response: {
							code: reqErr.code,
							kind: 'http',
							ok: false,
							reason: reqErr.reason,
							status: reqErr.status,
						},
						route: 'init',
					});
					throw reqErr;
				}
				currentExchanges.push({
					clockDeltaAfterMs: 0,
					clockDeltaBeforeMs: 0,
					request,
					response: { kind: 'network', ok: false },
					route: 'init',
				});
				throw error;
			}
		},
		async state(body) {
			const request = clone(body);
			try {
				const run = backend.state.bind(backend);
				const state = options.onState
					? await options.onState(body, run)
					: await run(body);
				currentExchanges.push({
					clockDeltaAfterMs: 0,
					clockDeltaBeforeMs: 0,
					request,
					response: { body: { state: clone(state) }, ok: true },
					route: 'state',
				});
				return state;
			} catch (error) {
				const reqErr = toRequestError(error);
				if (reqErr !== null) {
					currentExchanges.push({
						clockDeltaAfterMs: 0,
						clockDeltaBeforeMs: 0,
						request,
						response: {
							code: reqErr.code,
							kind: 'http',
							ok: false,
							reason: reqErr.reason,
							status: reqErr.status,
						},
						route: 'state',
					});
					throw reqErr;
				}
				currentExchanges.push({
					clockDeltaAfterMs: 0,
					clockDeltaBeforeMs: 0,
					request,
					response: { kind: 'network', ok: false },
					route: 'state',
				});
				throw error;
			}
		},
	};

	const refreshQueue = options.identityTokenRefreshes
		? [...options.identityTokenRefreshes]
		: undefined;

	const makeSession = (extra: Partial<ConsentSessionOptions> = {}) => {
		// `session.ts` consumes one uuid() at construction for its browser tab lock owner,
		// which never appears on the wire or in storage records. Keep that separate so
		// native single-process sessions produce the exact same subjectId/requestId/idempotencyKey sequence.
		let consumedTabOwner = false;
		const sessionUuid = () => {
			if (!consumedTabOwner) {
				consumedTabOwner = true;
				return 'tab-owner';
			}
			return uuid();
		};
		const sessionConfig: Parameters<typeof createConsentSession>[0] = {
			autoFlush,
			clock: createSessionClock({ monotonic: now, wallClock: now }),
			contract: 2,
			cookie: null,
			indexedDB: null,
			locks,
			property,
			readGpc: () => false,
			sdk: FIXTURE_SDK,
			setTimer: null,
			storage: store,
			storageEvents: null,
			transport: recordingTransport,
			uuid: sessionUuid,
			writeV3Projection: false,
			...extra,
		};
		if (options.experiment !== undefined) {
			sessionConfig.experiment = options.experiment;
		}
		if (refreshQueue !== undefined) {
			sessionConfig.onIdentityTokenExpired = () =>
				Promise.resolve(
					refreshQueue.length > 0 ? (refreshQueue.shift() ?? null) : null
				);
		}
		if (options.randomValue !== undefined) {
			sessionConfig.random = () => options.randomValue as number;
		}
		if (subjectId !== undefined) {
			sessionConfig.subjectId = subjectId;
		}
		return createConsentSession(sessionConfig);
	};

	let session = makeSession();
	const captures = new Map<string, SessionCapture>();
	const liftRequests = new Map<string, string>();
	const steps: SessionParityStep[] = [];

	const compareKeys = (a: string, b: string): number => {
		if (a < b) {
			return -1;
		}
		if (a > b) {
			return 1;
		}
		return 0;
	};

	const snapshotExpected = (
		pressResult?: PressResult
	): SessionParityStep['expected'] => {
		const gates: SessionParityStep['expected']['gates'] = {};
		for (const [key, result] of [...session.gates.entries()].sort(([a], [b]) =>
			compareKeys(a, b)
		)) {
			gates[key] = {
				nextChangeAt: result.nextChangeAt,
				open: result.open,
				reasons: result.reasons.map((r) => r.kind),
			};
		}
		const expected: SessionParityStep['expected'] = {
			envelopeHash: session.envelope?.hash ?? null,
			firstLayer: session.firstLayer,
			gates,
			hasStoredRecord: store.getItem(RECORD_V4_KEY) !== null,
			mirror: clone(session.state),
			openOutboxCount: session.outbox.open().length,
			staleRejections: session.staleRejections,
			status: session.status,
			subjectId: session.subjectId,
		};
		if (pressResult !== undefined) {
			expected.pressResult = clone(pressResult);
		}
		if (options.experiment !== undefined) {
			expected.experiment = session.experiment
				? {
						arm: session.experiment.arm,
						assignedBy: session.experiment.assignedBy,
						id: session.experiment.id,
					}
				: null;
		}
		return expected;
	};

	const resolveLiftRequestId = (
		requestId: string | undefined,
		requestIdFrom: string | undefined
	): string =>
		requestId ??
		(requestIdFrom ? liftRequests.get(requestIdFrom) : undefined) ??
		'';

	const runPressOrSaveAction = async (
		action: Extract<
			SessionParityAction,
			{
				type:
					| 'press'
					| 'save'
					| 'dismiss'
					| 'acknowledge'
					| 'confirm'
					| 'cancel';
			}
		>
	): Promise<PressResult | undefined> => {
		switch (action.type) {
			case 'press': {
				const view = action.useCapture
					? captures.get(action.useCapture)
					: undefined;
				const pressResult = await session.press(action.control, {
					lift: action.lift,
					right: action.right,
					source: action.source,
					value: action.value,
					view,
					viewRevision: action.viewRevision,
				});
				if (pressResult.ok && pressResult.confirmationRequired) {
					liftRequests.set(
						action.right ?? action.control,
						pressResult.confirmationRequired.requestId
					);
				}
				return pressResult;
			}
			case 'save': {
				const view = action.useCapture
					? captures.get(action.useCapture)
					: undefined;
				return await session.save({
					source: action.source,
					view,
					viewRevision: action.viewRevision,
				});
			}
			case 'dismiss':
				return await session.dismiss(action.how, {
					source: action.source,
				});
			case 'acknowledge':
				return await session.acknowledge({ source: action.source });
			case 'confirm':
				return await session.confirm(
					resolveLiftRequestId(action.requestId, action.requestIdFrom),
					{ source: action.source }
				);
			case 'cancel':
				session.cancel(
					resolveLiftRequestId(action.requestId, action.requestIdFrom)
				);
				return undefined;
			default:
				return undefined;
		}
	};

	const runStepAction = async (
		action: SessionParityAction
	): Promise<PressResult | undefined> => {
		switch (action.type) {
			case 'start':
				await session.start();
				if (options.experiment !== undefined) {
					await new Promise<void>((_resolve) => {
						setTimeout(_resolve, 0);
					});
				}
				return undefined;
			case 'capture': {
				const cap = session.capture();
				if (cap === null) {
					throw new Error(`${name}: capture(${action.name}) was null`);
				}
				captures.set(action.name, cap);
				return undefined;
			}
			case 'press':
			case 'save':
			case 'dismiss':
			case 'acknowledge':
			case 'confirm':
			case 'cancel':
				return await runPressOrSaveAction(action);
			case 'set':
				session.set(action.control, action.value);
				return undefined;
			case 'flush':
				await session.flush();
				return undefined;
			case 'advance':
				clock.ms += action.ms;
				return undefined;
			case 'identify':
				await session.identify(action.identityToken);
				return undefined;
			case 'setLanguage':
				await session.setLanguage(action.language ?? undefined);
				return undefined;
			case 'reload':
				session.dispose();
				session = makeSession({
					autoFlush: action.autoFlush ?? autoFlush,
				});
				return undefined;
			case 'clear':
				await session.clear();
				return undefined;
			default:
				return undefined;
		}
	};

	return {
		backend,
		finish: () => {
			const out: SessionParityCase = {
				autoFlush,
				name,
				property,
				sdk: FIXTURE_SDK,
				startTimeMs: START_MS,
				steps,
				uuidPrefix,
			};
			if (subjectId !== undefined) {
				out.subjectId = subjectId;
			}
			if (options.identityTokenRefreshes !== undefined) {
				out.identityTokenRefreshes = [...options.identityTokenRefreshes];
			}
			if (options.experiment !== undefined) {
				out.experiment = clone(options.experiment);
			}
			if (options.randomValue !== undefined) {
				out.randomValue = options.randomValue;
			}
			return out;
		},
		get session() {
			return session;
		},
		async step(action, before) {
			currentExchanges = [];
			before?.();
			const pressResult = await runStepAction(action);
			const recorded: SessionParityStep = {
				action: clone(action),
				exchanges: currentExchanges,
				expected: snapshotExpected(pressResult),
			};
			steps.push(recorded);
			return recorded;
		},
	};
};

// MARK: - Cases

export const buildSessionParityCases =
	async function buildSessionParityCases(): Promise<{
		engine: string;
		cases: SessionParityCase[];
	}> {
		const cases: SessionParityCase[] = [];

		// 1. First visit and accept
		{
			const r = createCaseRunner('first-visit-accept', consentScenario, {
				autoFlush: false,
				place: 'XT',
			});
			await r.step({ type: 'start' });
			await r.step({
				control: 'accept-all',
				source: 'banner',
				type: 'press',
			});
			await r.step({ type: 'flush' });
			cases.push(r.finish());
		}

		// 2. First visit and reject
		{
			const r = createCaseRunner('first-visit-reject', consentScenario, {
				autoFlush: false,
				place: 'XT',
			});
			await r.step({ type: 'start' });
			await r.step({
				control: 'reject-all',
				source: 'banner',
				type: 'press',
			});
			await r.step({ type: 'flush' });
			cases.push(r.finish());
		}

		// 3. Custom save with several parts (restrictive + expanding + separate switch)
		{
			const r = createCaseRunner('custom-save-multi-part', multiPartScenario, {
				autoFlush: false,
				place: 'XT',
			});
			await r.step({ type: 'start' });
			await r.step({
				control: 'op:stats@measurement',
				type: 'set',
				value: true,
			});
			await r.step({ control: 'op:ads@marketing', type: 'set', value: false });
			await r.step({ source: 'dialog', type: 'save' });
			await r.step({ type: 'flush' });
			// Now turn ads on and grant its separate profiling switch while withdrawing stats
			await r.step({
				control: 'op:stats@measurement',
				type: 'set',
				value: false,
			});
			await r.step({ control: 'op:ads@marketing', type: 'set', value: true });
			await r.step({
				control: 'sep:ads#marketing#profiling',
				type: 'set',
				value: true,
			});
			await r.step({ source: 'dialog', type: 'save' });
			await r.step({ type: 'flush' });
			cases.push(r.finish());
		}

		// 4. Opt-out right and its two-step lift
		{
			const r = createCaseRunner(
				'opt-out-and-two-step-lift',
				optOutTwoStepScenario,
				{
					autoFlush: false,
					place: 'US-CA',
				}
			);
			await r.step({ type: 'start' });
			await r.step({
				control: 'right:us-ca:opt-out-sale',
				right: 'us-ca:opt-out-sale',
				source: 'banner',
				type: 'press',
			});
			await r.step({ type: 'flush' });
			await r.step({
				control: 'right:us-ca:opt-out-sale',
				lift: true,
				right: 'us-ca:opt-out-sale',
				source: 'dialog',
				type: 'press',
			});
			await r.step({ type: 'flush' });
			await r.step({
				requestIdFrom: 'us-ca:opt-out-sale',
				source: 'dialog',
				type: 'confirm',
			});
			await r.step({ type: 'flush' });
			cases.push(r.finish());
		}

		// 5. Refused part (server refuses one command in a batch with `invalid_command`)
		{
			let refuseOnce = true;
			const r = createCaseRunner('refused-part', consentScenario, {
				autoFlush: false,
				onCommands: async (batch, forward) => {
					if (refuseOnce) {
						refuseOnce = false;
						const [first, ...rest] = batch.commands;
						if (first && rest.length > 0) {
							// Apply rest normally, refuse first
							const partial = await forward({ ...batch, commands: rest });
							return {
								results: [
									{
										code: 'invalid_command',
										idempotencyKey: first.idempotencyKey,
										status: 'refused',
									},
									...partial.results,
								],
								state: partial.state,
							};
						}
					}
					return await forward(batch);
				},
				place: 'XT',
			});
			await r.step({ type: 'start' });
			// Draft with a refusal (restrictive) + grant (expanding) -> 2 commands in one batch
			await r.step({
				control: 'purpose:measurement',
				type: 'set',
				value: false,
			});
			await r.step({ control: 'purpose:marketing', type: 'set', value: true });
			await r.step({ source: 'dialog', type: 'save' });
			// First command (restrictive refusal) is refused -> stays mirrored locally; second (grant) is recorded
			await r.step({ type: 'flush' });
			cases.push(r.finish());
		}

		// 6. Stale view (overtaken capture & viewRevision mismatch)
		{
			const r = createCaseRunner('stale-view', consentScenario, {
				autoFlush: false,
				place: 'XT',
			});
			await r.step({ type: 'start' });
			await r.step({ name: 'initial', type: 'capture' });
			await r.step({
				control: 'purpose:measurement',
				source: 'dialog',
				type: 'press',
				value: false,
			});
			await r.step({ type: 'flush' });
			// Expanding press from the old capture before the refusal -> stale-view
			await r.step({
				control: 'accept-all',
				source: 'banner',
				type: 'press',
				useCapture: 'initial',
			});
			// Explicit stale viewRevision -> stale-view
			await r.step({
				control: 'purpose:marketing',
				source: 'dialog',
				type: 'press',
				value: true,
				viewRevision: 'root',
			});
			cases.push(r.finish());
		}

		// 7. Offline then online (network failure -> backoff -> resend)
		{
			const r = createCaseRunner('offline-then-online', consentScenario, {
				autoFlush: false,
				place: 'XT',
			});
			await r.step({ type: 'start' });
			await r.step(
				{ control: 'accept-all', source: 'banner', type: 'press' },
				() => {
					r.backend.failNext = 1;
				}
			);
			await r.step({ type: 'flush' });
			// Advance past 1s backoff and flush again
			await r.step({ ms: 1000, type: 'advance' });
			await r.step({ type: 'flush' });
			cases.push(r.finish());
		}

		// 8. Kill between press and send (reload from storage, resend once with same idempotencyKey)
		{
			const r = createCaseRunner(
				'kill-between-press-and-send',
				consentScenario,
				{
					autoFlush: false,
					place: 'XT',
				}
			);
			await r.step({ type: 'start' });
			await r.step({
				control: 'accept-all',
				source: 'banner',
				type: 'press',
			});
			// Process killed before flush: reload fresh session over same storage
			await r.step({ autoFlush: false, type: 'reload' });
			await r.step({ type: 'start' });
			await r.step({ type: 'flush' });
			cases.push(r.finish());
		}

		// 9. Moved release on restrictive press (accepted against old release with currentArtifact -> refreshes /init without rebuilding)
		{
			const r = createCaseRunner('moved-release', consentScenario, {
				autoFlush: false,
				place: 'XT',
			});
			await r.step({ type: 'start' });
			// Server publishes a new release before the visitor's batch arrives
			await r.step(
				{ control: 'reject-all', source: 'banner', type: 'press' },
				() => {
					r.backend.publish(artifactFor(consentScenarioV2));
				}
			);
			await r.step({ type: 'flush' });
			cases.push(r.finish());
		}

		// 9b. Moved release on expanding press (422 stale-view -> refresh -> increments staleRejections, does not rebuild)
		{
			const r = createCaseRunner('moved-release-expanding', consentScenario, {
				autoFlush: false,
				place: 'XT',
			});
			await r.step({ type: 'start' });
			await r.step(
				{ control: 'accept-all', source: 'banner', type: 'press' },
				() => {
					r.backend.publish(artifactFor(consentScenarioV2));
				}
			);
			await r.step({ type: 'flush' });
			cases.push(r.finish());
		}

		// 9c. Moved release on mixed save (refusal recorded against old release, grant refused as stale-view, staleRejections increments, /init refetched)
		{
			const r = createCaseRunner('moved-release-mixed', consentScenario, {
				autoFlush: false,
				place: 'XT',
			});
			await r.step({ type: 'start' });
			await r.step({
				control: 'purpose:measurement',
				type: 'set',
				value: false,
			});
			await r.step({
				control: 'purpose:marketing',
				type: 'set',
				value: true,
			});
			await r.step({ source: 'dialog', type: 'save' }, () => {
				r.backend.publish(artifactFor(consentScenarioV2));
			});
			await r.step({ type: 'flush' });
			cases.push(r.finish());
		}

		// 10. Identify and sign out (known-person restore + token on batch + reload anonymous)
		{
			const header = Buffer.from(JSON.stringify({ alg: 'none' })).toString(
				'base64url'
			);
			const payload = Buffer.from(
				JSON.stringify({ iss: 'https://auth.example', sub: 'user-42' })
			).toString('base64url');
			const jwt = `${header}.${payload}.sig`;

			const r = createCaseRunner('identify-and-sign-out', consentScenario, {
				autoFlush: false,
				place: 'XT',
			});
			await r.step({ type: 'start' });
			await r.step({
				control: 'purpose:measurement',
				source: 'dialog',
				type: 'press',
				value: true,
			});
			await r.step({ type: 'flush' });
			await r.step({ identityToken: jwt, type: 'identify' });
			await r.step({
				control: 'purpose:marketing',
				source: 'dialog',
				type: 'press',
				value: true,
			});
			await r.step({ type: 'flush' });
			// Sign out (reloaded anonymous session: device state stays, identityToken is not sent)
			await r.step({ autoFlush: false, type: 'reload' });
			await r.step({ type: 'start' });
			await r.step({
				control: 'purpose:marketing',
				source: 'dialog',
				type: 'press',
				value: false,
			});
			await r.step({ type: 'flush' });
			cases.push(r.finish());
		}

		// 11. Signed-in opt-outs follow the person: opt-out records at known-person scope,
		// lift targets known-person first while leaving the device opt-out alone, and
		// a second lift falls back to the device opt-out; confirm handles both scopes.
		{
			const header = Buffer.from(JSON.stringify({ alg: 'none' })).toString(
				'base64url'
			);
			const payload = Buffer.from(
				JSON.stringify({ iss: 'https://auth.example', sub: 'user-42' })
			).toString('base64url');
			const jwt = `${header}.${payload}.sig`;

			const r = createCaseRunner(
				'signed-in-opt-out-follows-person',
				optOutTwoStepScenario,
				{
					autoFlush: false,
					place: 'US-CA',
				}
			);
			await r.step({ type: 'start' });
			// Anonymous opt-out records at device scope
			await r.step({
				control: 'right:us-ca:opt-out-sale',
				right: 'us-ca:opt-out-sale',
				source: 'banner',
				type: 'press',
			});
			await r.step({ type: 'flush' });
			// Sign in and exercise the same right -> records at known-person scope
			await r.step({ identityToken: jwt, type: 'identify' });
			await r.step({
				control: 'right:us-ca:opt-out-sale',
				right: 'us-ca:opt-out-sale',
				source: 'banner',
				type: 'press',
			});
			await r.step({ type: 'flush' });
			// Lift while signed in targets known-person first and leaves device alone
			await r.step({
				control: 'right:us-ca:opt-out-sale',
				lift: true,
				right: 'us-ca:opt-out-sale',
				source: 'dialog',
				type: 'press',
			});
			await r.step({ type: 'flush' });
			await r.step({
				requestIdFrom: 'us-ca:opt-out-sale',
				source: 'dialog',
				type: 'confirm',
			});
			await r.step({ type: 'flush' });
			// Next lift while still signed in falls back to the device opt-out
			await r.step({
				control: 'right:us-ca:opt-out-sale',
				lift: true,
				right: 'us-ca:opt-out-sale',
				source: 'dialog',
				type: 'press',
			});
			await r.step({ type: 'flush' });
			await r.step({
				requestIdFrom: 'us-ca:opt-out-sale',
				source: 'dialog',
				type: 'confirm',
			});
			await r.step({ type: 'flush' });
			cases.push(r.finish());
		}

		// 12. Expired identity token: 401 identity_token_invalid on /state and /commands
		// calls onIdentityTokenExpired once and retries once with the fresh token.
		{
			const header = Buffer.from(JSON.stringify({ alg: 'none' })).toString(
				'base64url'
			);
			const payload = Buffer.from(
				JSON.stringify({ iss: 'https://auth.example', sub: 'user-42' })
			).toString('base64url');
			const expiredJwt = `${header}.${payload}.expired`;
			const freshStateJwt = `${header}.${payload}.fresh-1`;
			const freshCmdJwt = `${header}.${payload}.fresh-2`;

			let failStateOnce = true;
			let failCmdOnce = true;
			const r = createCaseRunner(
				'expired-identity-token-refresh',
				consentScenario,
				{
					autoFlush: false,
					identityTokenRefreshes: [freshStateJwt, freshCmdJwt],
					onCommands: async (batch, forward) => {
						if (failCmdOnce) {
							failCmdOnce = false;
							throw new ConsentRequestError(401, 'identity_token_invalid');
						}
						return await forward(batch);
					},
					onState: async (body, forward) => {
						if (failStateOnce) {
							failStateOnce = false;
							throw new ConsentRequestError(401, 'identity_token_invalid');
						}
						return await forward(body);
					},
					place: 'XT',
				}
			);
			await r.step({ type: 'start' });
			await r.step({ identityToken: expiredJwt, type: 'identify' });
			await r.step({
				control: 'purpose:marketing',
				source: 'dialog',
				type: 'press',
				value: true,
			});
			await r.step({ type: 'flush' });
			cases.push(r.finish());
		}

		// 13. Expired identity token without recovery on device-scope batch:
		// drops signed-in state and requeues the device-scope act without the token.
		{
			const header = Buffer.from(JSON.stringify({ alg: 'none' })).toString(
				'base64url'
			);
			const payload = Buffer.from(
				JSON.stringify({ iss: 'https://auth.example', sub: 'user-42' })
			).toString('base64url');
			const expiredJwt = `${header}.${payload}.expired`;

			const r = createCaseRunner(
				'expired-identity-token-device-requeue',
				consentScenario,
				{
					autoFlush: false,
					onCommands: async (batch, forward) => {
						if (batch.identityToken !== undefined) {
							throw new ConsentRequestError(401, 'identity_token_invalid');
						}
						return await forward(batch);
					},
					place: 'XT',
				}
			);
			await r.step({ type: 'start' });
			await r.step({ identityToken: expiredJwt, type: 'identify' });
			await r.step({
				control: 'purpose:measurement',
				source: 'dialog',
				type: 'press',
				value: true,
			});
			await r.step({ type: 'flush' });
			cases.push(r.finish());
		}

		// 14. Expired identity token without recovery on known-person opt-out:
		// drops signed-in state, rebuilds the restrictive opt-out at device scope,
		// and records it without identityToken while keeping gates closed.
		{
			const header = Buffer.from(JSON.stringify({ alg: 'none' })).toString(
				'base64url'
			);
			const payload = Buffer.from(
				JSON.stringify({ iss: 'https://auth.example', sub: 'user-42' })
			).toString('base64url');
			const expiredJwt = `${header}.${payload}.expired`;

			const r = createCaseRunner(
				'expired-identity-token-known-person-reject',
				optOutTwoStepScenario,
				{
					autoFlush: false,
					onCommands: async (batch, forward) => {
						if (batch.identityToken !== undefined) {
							throw new ConsentRequestError(401, 'identity_token_invalid');
						}
						return await forward(batch);
					},
					place: 'US-CA',
				}
			);
			await r.step({ type: 'start' });
			await r.step({ identityToken: expiredJwt, type: 'identify' });
			await r.step({
				control: 'right:us-ca:opt-out-sale',
				right: 'us-ca:opt-out-sale',
				source: 'banner',
				type: 'press',
			});
			await r.step({ type: 'flush' });
			cases.push(r.finish());
		}

		// 14b. 422 known-person-not-available on known-person opt-out:
		// clears identity, rebuilds the restrictive opt-out at device scope,
		// and records it without identityToken while keeping gates closed.
		{
			const header = Buffer.from(JSON.stringify({ alg: 'none' })).toString(
				'base64url'
			);
			const payload = Buffer.from(
				JSON.stringify({ iss: 'https://auth.example', sub: 'user-43' })
			).toString('base64url');
			const jwt = `${header}.${payload}.sig`;

			const r = createCaseRunner(
				'known-person-unavailable-opt-out-device-fallback',
				optOutTwoStepScenario,
				{
					autoFlush: false,
					onCommands: async (batch, forward) => {
						if (batch.identityToken !== undefined) {
							throw new ConsentRequestError(
								422,
								'invalid_request',
								'known-person-not-available'
							);
						}
						return await forward(batch);
					},
					place: 'US-CA',
				}
			);
			await r.step({ type: 'start' });
			await r.step({ identityToken: jwt, type: 'identify' });
			await r.step({
				control: 'right:us-ca:opt-out-sale',
				right: 'us-ca:opt-out-sale',
				source: 'banner',
				type: 'press',
			});
			await r.step({ type: 'flush' });
			cases.push(r.finish());
		}

		// 15. Late save reports a newer release (currentArtifact != held artifact):
		// server keeps the late save and advertises currentArtifact; session refetches /init
		// for the newer release while keeping the saved choice.
		{
			const r = createCaseRunner('late-save-moved-release', consentScenario, {
				autoFlush: false,
				place: 'XT',
			});
			await r.step({ type: 'start' });
			await r.step(
				{ control: 'accept-all', source: 'banner', type: 'press' },
				() => {
					r.backend.publish(artifactFor(consentScenarioV2), {
						keepPrevious: true,
					});
				}
			);
			await r.step({ type: 'flush' });
			cases.push(r.finish());
		}

		// 16. Experiment: assigns arm, persists across reload, posts one first-layer
		// impression, and sends experiment: { id, arm } on each command batch.
		{
			const r = createCaseRunner(
				'experiment-first-layer-and-batch',
				consentScenario,
				{
					autoFlush: false,
					experiment: {
						arms: {
							cool: { theme: { colors: { primary: '#2563eb' } } },
							warm: { theme: { colors: { primary: '#e11d48' } } },
						},
						id: 'banner-theme',
						split: { control: 0, cool: 0, warm: 1 },
					},
					place: 'XT',
					randomValue: 0.25,
				}
			);
			await r.step({ type: 'start' });
			await r.step({
				control: 'accept-all',
				source: 'banner',
				type: 'press',
			});
			await r.step({ type: 'flush' });
			// Reload over the same store: keeps the assigned arm and sends no second impression
			// because the first layer is no longer owed after accepting.
			await r.step({ autoFlush: false, type: 'reload' });
			await r.step({ type: 'start' });
			cases.push(r.finish());
		}

		// 17. Clear then partial save: accept-all -> flush -> clear rotates subject ->
		// partial save (marketing off) sends under the new subject and does not resurrect measurement.
		{
			const r = createCaseRunner('clear-then-partial-save', consentScenario, {
				autoFlush: false,
				place: 'XT',
			});
			await r.step({ type: 'start' });
			await r.step({
				control: 'accept-all',
				source: 'banner',
				type: 'press',
			});
			await r.step({ type: 'flush' });
			await r.step({ type: 'clear' });
			await r.step({
				control: 'purpose:marketing',
				source: 'dialog',
				type: 'press',
				value: false,
			});
			await r.step({ type: 'flush' });
			cases.push(r.finish());
		}

		// 18. Fresh start then relaunch with no action: writes no stored record on start,
		// relaunch mints a new subject id without fetching /state, clear on the unused
		// provisional subject keeps its id, and a later save uses the relaunched subject id.
		{
			const r = createCaseRunner(
				'fresh-start-relaunch-no-action',
				consentScenario,
				{
					autoFlush: false,
					place: 'XT',
				}
			);
			await r.step({ type: 'start' });
			await r.step({ autoFlush: false, type: 'reload' });
			await r.step({ type: 'start' });
			await r.step({ type: 'clear' });
			await r.step({
				control: 'purpose:marketing',
				source: 'dialog',
				type: 'press',
				value: false,
			});
			await r.step({ type: 'flush' });
			cases.push(r.finish());
		}

		// 19. Save with nothing switched on refuses all untouched unanswered switches,
		// closes the first layer across reload, and a returning no-op save sends nothing.
		{
			const r = createCaseRunner(
				'custom-save-untouched-refuses',
				consentScenario,
				{
					autoFlush: false,
					place: 'XT',
				}
			);
			await r.step({ type: 'start' });
			await r.step({ source: 'banner', type: 'save' });
			await r.step({ type: 'flush' });
			await r.step({ autoFlush: false, type: 'reload' });
			await r.step({ type: 'start' });
			await r.step({ source: 'dialog', type: 'save' });
			cases.push(r.finish());
		}

		// 20. After refusalMin and reaskAfter pass, the first layer asks again with
		// unanswered switches, saving with nothing switched on queues and sends a fresh
		// refusal that closes the first layer, and a no-op save before the next period
		// sends nothing.
		{
			const sixMonthsMs = 185 * 24 * 60 * 60 * 1000;
			const r = createCaseRunner('reask-after-refusal-save', reaskScenario, {
				autoFlush: false,
				place: 'XT',
			});
			await r.step({ type: 'start' });
			await r.step({
				control: 'reject-all',
				source: 'banner',
				type: 'press',
			});
			await r.step({ type: 'flush' });
			await r.step({ ms: sixMonthsMs, type: 'advance' });
			await r.step({ autoFlush: false, type: 'reload' });
			await r.step({ type: 'start' });
			await r.step({ source: 'dialog', type: 'save' });
			await r.step({ type: 'flush' });
			await r.step({ autoFlush: false, type: 'reload' });
			await r.step({ type: 'start' });
			await r.step({ source: 'dialog', type: 'save' });
			cases.push(r.finish());
		}

		// 21. Policy carrying fallback appearance tokens: native clients parse and
		// preserve the policy while ignoring visual appearance tokens.
		{
			const appearanceScenario: Scenario = {
				...consentScenario,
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
			};
			const r = createCaseRunner('policy-with-appearance', appearanceScenario, {
				autoFlush: false,
				place: 'XT',
			});
			await r.step({ type: 'start' });
			await r.step({
				control: 'accept-all',
				source: 'banner',
				type: 'press',
			});
			await r.step({ type: 'flush' });
			cases.push(r.finish());
		}

		// 22. Two places with different wording: saves in DE and US-CA name their
		// own template sets, and moving from DE to US-CA invalidates the DE view.
		{
			const perPlaceWordingScenario: Scenario = {
				config: {
					wording: {
						en: { 'firstLayer.body': 'Shared project body' },
					},
					wordingOverrides: [
						{
							where: ['DE'],
							wording: { en: { 'firstLayer.title': 'Germany privacy banner' } },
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
			};
			const r = createCaseRunner(
				'per-place-wording-differs',
				perPlaceWordingScenario,
				{
					autoFlush: false,
					place: 'DE',
				}
			);
			await r.step({ type: 'start' });
			await r.step({ name: 'de-view', type: 'capture' });
			await r.step({
				control: 'accept-all',
				source: 'banner',
				type: 'press',
			});
			await r.step({ type: 'flush' });
			await r.step({ type: 'start' }, () => {
				r.backend.setPlace('US-CA');
			});
			await r.step({
				control: 'accept-all',
				source: 'banner',
				type: 'press',
				useCapture: 'de-view',
			});
			await r.step({ source: 'banner', type: 'acknowledge' });
			await r.step({ type: 'flush' });
			cases.push(r.finish());
		}

		// 24. Cold-start offline /init failure, recovery via refresh, and offline refresh failure
		// preserving the existing ready view, gates, and queued choices.
		{
			let initOffline = true;
			const r = createCaseRunner(
				'offline-init-and-refresh-recovery',
				consentScenario,
				{
					autoFlush: false,
					onInit: (query, next) => {
						if (initOffline) {
							return Promise.reject(new TypeError('offline'));
						}
						return next(query);
					},
					place: 'XT',
				}
			);
			// Cold start with no cached init and failing /init -> status failed, gates closed.
			await r.step({ type: 'start' });
			await r.step({
				control: 'accept-all',
				source: 'banner',
				type: 'press',
			});
			// Network returns: setLanguage triggers refresh(), transitioning failed -> ready.
			await r.step({ language: 'en', type: 'setLanguage' }, () => {
				initOffline = false;
			});
			// Save measurement online and flush so state is confirmed.
			await r.step({
				control: 'purpose:measurement',
				source: 'dialog',
				type: 'press',
				value: true,
			});
			await r.step({ type: 'flush' });
			// Go offline again and refresh: failed /init keeps status ready, measurement open, and first layer offered.
			await r.step({ language: 'fr', type: 'setLanguage' }, () => {
				initOffline = true;
			});
			// Choice made offline is accepted, opens gate immediately, and queues in outbox.
			await r.step({
				control: 'purpose:marketing',
				source: 'dialog',
				type: 'press',
				value: true,
			});
			// Network returns: flush delivers queued act and refresh picks up the latest init.
			await r.step({ type: 'flush' });
			await r.step({ language: 'fr', type: 'setLanguage' }, () => {
				initOffline = false;
			});
			cases.push(r.finish());
		}

		// 18. Signed-in opt-out queued on release A, session refreshes to release B
		// (changed wording), then 401 identity_token_invalid rebuilds at device scope
		// keeping release A's shown coordinates, wording, envelope, and click time.
		{
			const releaseA: Scenario = {
				...optOutTwoStepScenario,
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
				...optOutTwoStepScenario,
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
			const header = Buffer.from(JSON.stringify({ alg: 'none' })).toString(
				'base64url'
			);
			const payload = Buffer.from(
				JSON.stringify({ iss: 'https://auth.example', sub: 'user-r2' })
			).toString('base64url');
			const jwt = `${header}.${payload}.sig`;

			const r = createCaseRunner(
				'identity-fallback-keeps-original-shown-view',
				releaseA,
				{
					autoFlush: false,
					onCommands: async (batch, forward) => {
						if (batch.identityToken !== undefined) {
							throw new ConsentRequestError(401, 'identity_token_invalid');
						}
						return await forward(batch);
					},
					place: 'US-CA',
				}
			);
			await r.step({ type: 'start' });
			await r.step({ identityToken: jwt, type: 'identify' });
			await r.step({
				control: 'right:us-ca:opt-out-sale',
				right: 'us-ca:opt-out-sale',
				source: 'widget',
				type: 'press',
			});
			await r.step({ ms: 60_000, type: 'advance' }, () => {
				r.backend.publish(artifactFor(releaseB), { keepPrevious: true });
			});
			await r.step({ language: 'en', type: 'setLanguage' });
			await r.step({ type: 'flush' });
			cases.push(r.finish());
		}

		// 19. Stale opt-out under release A with right r-old answers recorded with
		// effective: false and currentArtifact naming release B whose only right is r-new.
		// After refresh to B, r-old stays in state, r-new is unexercised and opt-outable,
		// and pressing r-new sends a new opt-out and closes the gate.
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
			let liveArtifactDigest = '';
			let firstCmd = true;
			const r = createCaseRunner(
				'stale-opt-out-effective-false-renamed-right',
				releaseA,
				{
					autoFlush: false,
					onCommands: async (batch, forward) => {
						if (firstCmd) {
							firstCmd = false;
							const [cmd] = batch.commands;
							const at = cmd?.occurredAt ?? new Date(START_MS).toISOString();
							return {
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
							};
						}
						return await forward(batch);
					},
					place: 'US-CA',
				}
			);
			await r.step({ type: 'start' });
			await r.step({
				control: 'right:us-ca:r-old',
				right: 'us-ca:r-old',
				source: 'widget',
				type: 'press',
			});
			r.backend.publish(artifactFor(releaseB), { services: releaseB.services });
			liveArtifactDigest = (await r.backend.init({})).artifact.digest;
			await r.step({ type: 'flush' });
			await r.step({
				control: 'right:us-ca:r-new',
				right: 'us-ca:r-new',
				source: 'widget',
				type: 'press',
			});
			await r.step({ type: 'flush' });
			cases.push(r.finish());
		}

		// 29. A known subject's cold start reads `/state` but `/init` fails; the refresh once
		// back online runs start-up again, `/state` read included, not `/init` alone.
		{
			let initOffline = true;
			const r = createCaseRunner(
				'offline-init-refresh-reruns-start-up',
				consentScenario,
				{
					autoFlush: false,
					onInit: (query, next) => {
						if (initOffline) {
							return Promise.reject(new TypeError('offline'));
						}
						return next(query);
					},
					place: 'XT',
					subjectId: 'sub_offline_init_state',
				}
			);
			await r.step({ type: 'start' });
			await r.step({ language: 'en', type: 'setLanguage' }, () => {
				initOffline = false;
			});
			cases.push(r.finish());
		}

		return { cases, engine: '0.0.0+e1' };
	};

export const serializeSessionParityCases = (
	value: Awaited<ReturnType<typeof buildSessionParityCases>>
): string => `${JSON.stringify(value, null, '\t')}\n`;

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
	const built = await buildSessionParityCases();
	mkdirSync(dirname(SESSION_CASES_PATH), { recursive: true });
	writeFileSync(SESSION_CASES_PATH, serializeSessionParityCases(built));
}
