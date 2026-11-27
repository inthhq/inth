/**
 * Server first paint for contract 2 (impl/sdk.md §2.1, §2.2, §3.2): relay
 * the subject-free `/init` for the page request, read the visitor's state
 * and compute gates, the first layer and the envelope the page renders
 * before the browser session starts.
 *
 * The record v4 cookie is unsigned, so it only ever restricts: its
 * restriction codes and refused decisions apply with their scope, and
 * anything it leaves unknown (`x=*`, `o=*`, a code or delta this policy
 * can't name, a malformed record, or a v3 or c15t cookie without a record
 * v4 one) applies every restriction or refusal it could stand for. No gate opens on a grant unless the caller hands in an
 * authenticated `State` (api.md §4.11), whose grants keep their own act
 * instants. `Sec-GPC` on the page request applies the policy's signal
 * bindings for first paint only. Nothing here writes.
 *
 * `instantOutcomes` lists the gates accept-all and reject-all leave open,
 * for a tap made before the engine loads (§2.5 rule 2), from the acts the
 * session builds for those controls and the same reducer.
 */

import {
	envelope as buildEnvelope,
	firstLayer,
} from '@inth/policy-packs/envelope';
import type {
	Control,
	Envelope,
	FirstLayer,
} from '@inth/policy-packs/envelope';
import { gate } from '@inth/policy-packs/gate';
import type { GateInput, GateResult } from '@inth/policy-packs/gate';
import {
	applyCommand,
	initialState,
	observeSignals,
} from '@inth/policy-packs/state';
import type { Grant, Refusal, SessionState } from '@inth/policy-packs/state';
import type {
	Activity,
	AgeInput,
	OperationKey,
	Purpose,
} from '@inth/policy-packs/types';
import { COUNTRY_HEADERS, REGION_HEADERS } from '@inth/sdk-schema/types';
import { encodeAgeParam, parseV3Manifest } from '@inth/sdk-schema/v3';
import type {
	V3InitQuery,
	V3Manifest,
	V3State,
	V3StateRequest,
	V3WireCommand,
	V3Wording,
} from '@inth/sdk-schema/v3';

import type {
	FirstPaintPayload,
	FirstPaintRequest,
	FirstPaintResolver,
	VerifiedState as VerifiedStateBrand,
} from '../consent-kernel.model';
import type {
	ConsentExperiment,
	ExperimentArmTheme,
	ExperimentAssignment,
} from '../libs/experiment';
import { v3RecordNames } from '../libs/storage-keys';
import type { ClientPolicy } from './client-policy.model';
import { SUPPORTED_SEMANTICS, toClientPolicy } from './client-policy.model';
import { acceptAllActs, rejectAllActs } from './commands.model';
import type { ActDraft } from './commands.model';
import {
	experimentThemeFor,
	seedSessionExperiment,
	validateSessionExperiment,
} from './experiment';
import { firstPaintSurfaceOf } from './first-paint-surface';
import { createManifestTransport } from './manifest';
import {
	decisionDeltaKey,
	decisionKey,
	decodeRecordV4Cookie,
	RECORD_V4_COOKIE_MAX_BYTES,
	RECORD_V4_KEY,
	TEST_RECORD_V4_KEY,
} from './record-v4.model';
import type { DecodedRecordV4Cookie } from './record-v4.model';
import { seedFromServer } from './session-state.model';
import { createV2Transport, TEST_CONTEXT_HEADER } from './transport';
import type { FetchLike, V2Transport, V2View } from './transport';
import { commandKind, localActs } from './wire-command.model';

type HeaderSource =
	| { get: (name: string) => string | null }
	| Readonly<Record<string, string | readonly string[] | undefined>>;

/** A `State` read from `/v1/consent/state` by {@link readVerifiedState}. */
export type VerifiedState = V3State & VerifiedStateBrand;

export interface ReadVerifiedStateOptions {
	/** The project URL; ignored when `transport` is given. */
	backendURL?: string;
	transport?: V2Transport;
	fetch?: FetchLike;
	/** Signed test context; reads the test partition (api.md §4.11). */
	testContext?: string | null;
	/** The subject whose state to read: the device's own needs only its id. */
	subjectId: string;
	/**
	 * The property to read state for. Must match the browser session's
	 * `property`, which defaults to the page's normalised host name (lower-case,
	 * without a trailing dot); pass `null` for project-wide state.
	 */
	property: string | null;
	/** Reads known-person state too. */
	identityToken?: string;
}

/**
 * Reads a visitor's `State` from the backend with the subject's
 * credentials, for a first paint that may open gates on its grants. The
 * record v4 cookie is unsigned and never grants; this is the only way to
 * make a {@link VerifiedState}.
 *
 * @throws {ConsentRequestError} When `/state` answers an error.
 */
export const readVerifiedState = async function readVerifiedState(
	options: ReadVerifiedStateOptions
): Promise<VerifiedState> {
	if (!options.transport && !options.backendURL) {
		throw new TypeError('readVerifiedState needs a backendURL or transport');
	}
	const transport =
		options.transport ??
		createV2Transport({
			backendURL: options.backendURL as string,
			fetch: options.fetch,
			testContext: options.testContext,
		});
	const body: V3StateRequest = {
		property: options.property,
		subjectId: options.subjectId,
	};
	if (options.identityToken) {
		body.identityToken = options.identityToken;
	}
	return (await transport.state(body)) as VerifiedState;
};

export interface FirstPaintOptions {
	/** The project URL; ignored when `transport` is given. */
	backendURL?: string;
	transport?: V2Transport;
	fetch?: FetchLike;
	/** The page request's headers, `Cookie` included. */
	headers: HeaderSource;
	/** Hex part of the build's `code-registration:` digest. */
	registration?: string;
	age?: AgeInput;
	language?: string;
	/** Request instant (default now). */
	now?: number;
	/**
	 * The visitor's `State` from {@link readVerifiedState}. The only source
	 * of grants: without it no gate opens on a grant, and the browser
	 * decides after hydration.
	 */
	state?: VerifiedState;
	/**
	 * Banner experiment resolved on the server (with `arm` set for first
	 * paint). Invalid arms are refused before `/init`.
	 */
	experiment?: ConsentExperiment;
}

export interface InstantOutcomes {
	'accept-all': OperationKey[];
	'reject-all': OperationKey[];
}

export interface FirstPaint {
	contract: 2;
	/** The relayed `/init`, for the browser session and the page payload. */
	init: V2View;
	policy: ClientPolicy;
	gates: ReadonlyMap<OperationKey, GateResult>;
	firstLayer: FirstLayer;
	envelope: Envelope;
	instantOutcomes: InstantOutcomes;
	/** The server gate for `serverStart`: an operation key's gate is open. */
	isOpen: (key: OperationKey) => boolean;
	/** The record v4 cookie the render read. */
	cookie: { name: string; value: string | null };
	/** Whether the page request carried `Sec-GPC`. */
	gpc: boolean;
	/** Server-resolved experiment arm for first paint, or `null` when none. */
	experiment?: ExperimentAssignment | null;
	/** Theme overrides of the server-resolved arm, if any. */
	experimentTheme?: ExperimentArmTheme;
}

export type FirstPaintResult = FirstPaint;

const headerOf = function headerOf(
	headers: HeaderSource,
	name: string
): string | undefined {
	if (typeof headers.get === 'function') {
		return (
			(headers as { get: (n: string) => string | null }).get(name) ?? undefined
		);
	}
	const record = headers as Readonly<Record<string, unknown>>;
	const value =
		record[name] ??
		Object.entries(record).find(([key]) => key.toLowerCase() === name)?.[1];
	return Array.isArray(value)
		? value.join(', ')
		: (value as string | undefined);
};

/** One cookie's raw value from a `Cookie` header. */
const cookieValue = function cookieValue(
	header: string | undefined,
	name: string
): string | null {
	for (const part of (header ?? '').split(';')) {
		const index = part.indexOf('=');
		if (index > 0 && part.slice(0, index).trim() === name) {
			return part.slice(index + 1).trim();
		}
	}
	return null;
};

/** The headers `/init` is relayed with: language and the CDN's place. */
const relayHeaders = function relayHeaders(
	headers: HeaderSource
): Record<string, string> {
	const relayed: Record<string, string> = {};
	// No signal header: `/init`'s body is shared-cached (api.md §3.7).
	for (const name of [
		'accept-language',
		...COUNTRY_HEADERS,
		...REGION_HEADERS,
	]) {
		const value = headerOf(headers, name);
		if (value) {
			relayed[name] = value;
		}
	}
	return relayed;
};

const iso = (ms: number): string => new Date(ms).toISOString();

/** What the page request's cookie says, before this policy reads it. */
type CookieRead =
	| { kind: 'absent' }
	| { kind: 'malformed' }
	| { kind: 'read'; cookie: DecodedRecordV4Cookie };

/**
 * Reads the record v4 cookie, unwrapping one URI-encoding layer as the
 * browser's cookie reader does. Never throws.
 */
export const readCookie = function readCookie(raw: string | null): CookieRead {
	if (raw === null) {
		return { kind: 'absent' };
	}
	// Each byte of the budget takes at most three once URI-encoded.
	if (raw.length > RECORD_V4_COOKIE_MAX_BYTES * 3) {
		return { kind: 'malformed' };
	}
	let value = raw;
	if (!raw.startsWith('v=') && raw.includes('%')) {
		try {
			value = decodeURIComponent(raw);
		} catch {
			return { kind: 'malformed' };
		}
	}
	const cookie = decodeRecordV4Cookie(value);
	return cookie === null ? { kind: 'malformed' } : { cookie, kind: 'read' };
};

type Restrict = (state: SessionState, at: string) => SessionState;

const nextSeq = (state: SessionState): number => state.seq + 1;

/**
 * Every restriction code a policy's rights, objections and signal bindings
 * can write, by short hash. Codes sharing a hash all apply.
 */
const restrictionCodes = function restrictionCodes(
	policy: ClientPolicy
): Map<string, Restrict[]> {
	const codes = new Map<string, Restrict[]>();
	const add = (code: string, restrict: Restrict) => {
		const short = decisionDeltaKey(code);
		codes.set(short, [...(codes.get(short) ?? []), restrict]);
	};
	for (const scope of ['device', 'known-person'] as const) {
		for (const right of policy.rights) {
			add(`right:${right.id}|${scope}`, (state, at) => ({
				...state,
				rights: [
					...state.rights,
					{
						at,
						kind: 'opt-out',
						requestId: 'cookie',
						right: right.id,
						scope,
						seq: nextSeq(state),
					},
				],
				seq: nextSeq(state),
			}));
		}
		for (const op of policy.operations) {
			add(`object:${op.key}|${scope}`, (state, at) => ({
				...state,
				objections: [
					...state.objections,
					{
						at,
						operation: op.key,
						requestId: 'cookie',
						scope,
						seq: nextSeq(state),
					},
				],
				seq: nextSeq(state),
			}));
		}
		for (const binding of policy.signals) {
			add(
				`signal:${binding.activity}|${binding.right}|${scope}`,
				(state, at) => ({
					...state,
					seq: nextSeq(state),
					signals: [
						...state.signals,
						{
							activity: binding.activity,
							firstSeenAt: at,
							requestId: 'cookie',
							right: binding.right,
							scope,
							seq: nextSeq(state),
							signal: 'gpc',
						},
					],
				})
			);
		}
	}
	return codes;
};

type RefusalTarget = Pick<Refusal, 'target' | 'purpose' | 'activity' | 'scope'>;

/** Activities of the separate consent constraints on an operation and purpose. */
const separateActivities = function separateActivities(
	policy: ClientPolicy,
	key: OperationKey,
	purpose: Purpose
): Activity[] {
	return policy.constraints
		.filter(
			(c) =>
				c.operation === key &&
				c.purpose === purpose &&
				c.requirement === 'consent' &&
				c.separate
		)
		.map((c) => c.activity);
};

/**
 * Every decision this policy can hold, by the short hash a cookie delta
 * names it with; `null` for a hash two decisions share.
 */
const decisionTargets = function decisionTargets(policy: ClientPolicy): Map<
	string,
	{
		refusal: RefusalTarget;
		grant: Omit<Grant, 'at' | 'seq' | 'requestId'>;
	} | null
> {
	const targets = new Map<
		string,
		{
			refusal: RefusalTarget;
			grant: Omit<Grant, 'at' | 'seq' | 'requestId'>;
		} | null
	>();
	for (const op of policy.operations) {
		for (const purpose of op.purposes) {
			for (const activity of [
				undefined,
				...separateActivities(policy, op.key, purpose),
			]) {
				for (const by of ['subject', 'guardian', 'agent'] as const) {
					for (const scope of ['device', 'known-person'] as const) {
						const short = decisionDeltaKey(
							decisionKey(op.key, purpose, activity, by, scope)
						);
						const refusal: RefusalTarget = { scope, target: op.key };
						const grant: Omit<Grant, 'at' | 'seq' | 'requestId'> = {
							by,
							scope,
							target: op.key,
						};
						if (activity !== undefined) {
							refusal.activity = activity;
							refusal.purpose = purpose;
							grant.activity = activity;
							grant.purpose = purpose;
						}
						targets.set(short, targets.has(short) ? null : { grant, refusal });
					}
				}
			}
		}
	}
	return targets;
};

/** Refusals of every decision the policy holds: what an unknown delta list could say. */
const everyRefusal = function everyRefusal(
	policy: ClientPolicy
): RefusalTarget[] {
	const refusals: RefusalTarget[] = [];
	for (const op of policy.operations) {
		for (const scope of ['device', 'known-person'] as const) {
			refusals.push({ scope, target: op.key });
			for (const purpose of op.purposes) {
				for (const activity of separateActivities(policy, op.key, purpose)) {
					refusals.push({ activity, purpose, scope, target: op.key });
				}
			}
		}
	}
	return refusals;
};

const refuse = (
	state: SessionState,
	refusal: RefusalTarget,
	at: string
): SessionState => ({
	...state,
	refusals: [
		...state.refusals,
		{ ...refusal, at, requestId: 'cookie', seq: nextSeq(state) },
	],
	seq: nextSeq(state),
});

/** The policy hash's 16 hex the cookie writes as `p`. */
const shortPolicy = (hash: string): string =>
	(hash.split(':')[1] ?? '').slice(0, 16);

export interface ServerState {
	/** The state gates, the envelope and taps are computed from. */
	state: SessionState;
	/**
	 * The first layer the cookie's own answers imply: a returning visitor
	 * is not shown a choice they made. Display only; it opens nothing.
	 */
	answered: SessionState;
}

/** The restrictions a cookie names, or every one it could stand for. */
const cookieRestrictions = function cookieRestrictions(
	cookie: DecodedRecordV4Cookie | null,
	policy: ClientPolicy
): Restrict[] {
	const codes = restrictionCodes(policy);
	const named = cookie?.restrictions?.map((code) => codes.get(code)) ?? null;
	return named === null || named.some((r) => r === undefined)
		? [...codes.values()].flat()
		: (named as Restrict[][]).flat();
};

interface DeltaRead {
	target: ReturnType<ReturnType<typeof decisionTargets>['get']>;
	value: boolean;
}

/** The refusals a cookie's deltas name, or every one an unknown list could. */
const cookieRefusals = function cookieRefusals(
	cookie: DecodedRecordV4Cookie | null,
	deltas: readonly DeltaRead[],
	policy: ClientPolicy
): RefusalTarget[] {
	if (
		cookie?.deltas === null ||
		cookie === null ||
		deltas.some((d) => !d.value && !d.target)
	) {
		return everyRefusal(policy);
	}
	return deltas.flatMap((d) =>
		!d.value && d.target ? [d.target.refusal] : []
	);
};

/**
 * The state a server render may act on: the authenticated `State` when the
 * caller has one, then every restriction and refusal the cookie names or
 * could name, each after everything already there.
 */
export const serverState = function serverState(
	read: CookieRead,
	policy: ClientPolicy,
	policyHash: string,
	at: string,
	verified?: VerifiedState
): ServerState {
	let state = verified ? seedFromServer(verified) : initialState();
	if (read.kind === 'absent') {
		return { answered: state, state };
	}
	const cookie = read.kind === 'read' ? read.cookie : null;
	for (const restrict of cookieRestrictions(cookie, policy)) {
		state = restrict(state, at);
	}
	const targets = decisionTargets(policy);
	const deltas = Object.entries(cookie?.deltas ?? {}).map(
		([short, value]): DeltaRead => ({ target: targets.get(short), value })
	);
	for (const refusal of cookieRefusals(cookie, deltas, policy)) {
		state = refuse(state, refusal, at);
	}
	if (
		cookie === null ||
		cookie.policy !== shortPolicy(policyHash) ||
		cookie.deltas === null
	) {
		return { answered: state, state };
	}
	const claimed = [
		...cookie.grantedPurposes.map(
			(q): Omit<Grant, 'at' | 'seq' | 'requestId'> => ({
				by: 'subject',
				scope: 'device',
				target: `purpose:${q}`,
			})
		),
		...deltas.flatMap((d) => (d.value && d.target ? [d.target.grant] : [])),
	];
	// A claimed answer ages from the cookie's last act, so the first layer
	// asks again once its period would have passed.
	const answeredAt =
		cookie.lastActAt === null
			? at
			: iso(Math.min(cookie.lastActAt, Date.parse(at)));
	const answered: SessionState = {
		...state,
		grants: [
			...state.grants,
			...claimed.map((grant, index) => ({
				...grant,
				at: answeredAt,
				requestId: 'cookie',
				seq: state.seq + index + 1,
			})),
		],
		seq: state.seq + claimed.length,
	};
	return { answered, state };
};

const NO_DELIVERIES: GateInput['delivered'] = {
	notices: {},
	objectionRoutes: [],
};

/** The one gate input a server render computes everything from. */
const serverGateInput = (
	policy: ClientPolicy,
	state: SessionState,
	at: string
): GateInput => ({
	at,
	delivered: NO_DELIVERIES,
	policy,
	scope: 'device',
	// Operations requiring a flag this SDK lacks stay closed (D11, §10.12).
	semantics: SUPPORTED_SEMANTICS,
	state,
});

const gatesFor = function gatesFor(
	input: GateInput
): Map<OperationKey, GateResult> {
	const gates = new Map<OperationKey, GateResult>();
	for (const op of input.policy.operations) {
		gates.set(op.key, gate(op.key, input));
	}
	return gates;
};

const openKeys = (
	gates: ReadonlyMap<OperationKey, GateResult>
): OperationKey[] =>
	[...gates]
		.filter(([, g]) => g.open)
		.map(([key]) => key)
		.sort();

/**
 * The state after a tap: the control's acts as the session builds them,
 * applied by the session's reducer.
 */
const afterTap = function afterTap(
	input: GateInput,
	drafts: readonly ActDraft[],
	capture: { observedSignals: 'gpc'[] }
): SessionState {
	let { state } = input;
	const observed = {
		pending: [] as readonly string[],
		revisions: { ...state.revisions },
	};
	drafts.forEach((draft, index) => {
		const command: V3WireCommand = {
			action: draft.action,
			actor: { type: 'subject' },
			control: draft.control,
			expectedRevision: state.revisions.device,
			idempotencyKey: `tap-${index}`,
			kind: commandKind(draft.action, draft.target, draft.control),
			occurredAt: input.at,
			requestId: `tap-${index}`,
			scope: 'device',
			source: 'banner',
			target: draft.target,
		};
		if (draft.decisions) {
			command.decisions = draft.decisions;
		}
		for (const act of localActs(
			command,
			{ ...capture, observed },
			command.expectedRevision
		)) {
			({ state } = applyCommand(state, act, { policy: input.policy }));
		}
	});
	return state;
};

/** What accept-all and reject-all on the first layer would leave open. */
const instantOutcomesOf = function instantOutcomesOf(
	input: GateInput,
	env: Envelope,
	capture: { observedSignals: 'gpc'[] }
): InstantOutcomes {
	const outcome = (
		control: Control | undefined,
		drafts: (control: Control) => ActDraft[]
	): OperationKey[] =>
		openKeys(
			gatesFor({
				...input,
				state: control
					? afterTap(input, drafts(control), capture)
					: input.state,
			})
		);
	return {
		'accept-all': outcome(
			env.controls.find((c) => c.kind === 'accept-all'),
			(control) => acceptAllActs(input.policy, control)
		),
		'reject-all': outcome(
			env.controls.find((c) => c.kind === 'reject-all'),
			(control) => rejectAllActs(input.policy, input.state, env, control)
		),
	};
};

const initQuery = function initQuery(options: FirstPaintOptions): V3InitQuery {
	const query: V3InitQuery = {
		age: encodeAgeParam(options.age ?? 'unknown'),
	};
	if (options.registration) {
		query.b = options.registration;
	}
	if (options.language) {
		query.lang = options.language;
	}
	return query;
};

/**
 * Relays `/init` for a page request and computes its first paint. Never
 * sends the subject, the cookie or `Sec-GPC` upstream, and never throws on
 * what the cookie holds.
 */
export const resolveFirstPaint = async function resolveFirstPaint(
	options: FirstPaintOptions
): Promise<FirstPaintResult> {
	let experiment: ExperimentAssignment | null | undefined;
	let experimentTheme: ExperimentArmTheme | undefined;
	if (options.experiment !== undefined) {
		validateSessionExperiment(options.experiment);
		experiment = seedSessionExperiment(options.experiment);
		experimentTheme = experimentThemeFor(options.experiment, experiment);
	}
	const testContext = headerOf(options.headers, TEST_CONTEXT_HEADER) ?? null;
	if (!options.transport && !options.backendURL) {
		throw new TypeError('resolveFirstPaint needs a backendURL or transport');
	}
	const transport =
		options.transport ??
		createV2Transport({
			backendURL: options.backendURL as string,
			fetch: options.fetch,
			headers: relayHeaders(options.headers),
			testContext,
		});
	const init = await transport.init(initQuery(options));
	const policy = toClientPolicy(init);
	const at = iso(options.now ?? Date.now());
	const cookieName = testContext ? TEST_RECORD_V4_KEY : RECORD_V4_KEY;
	const cookieHeader = headerOf(options.headers, 'cookie');
	const raw = cookieValue(cookieHeader, cookieName);
	let read = readCookie(raw);
	// A v3 record's restrictions reach record v4 only once the browser imports it.
	if (
		read.kind === 'absent' &&
		!testContext &&
		v3RecordNames().some((name) => cookieValue(cookieHeader, name))
	) {
		read = { kind: 'malformed' };
	}
	let { answered, state } = serverState(
		read,
		policy,
		init.policy.hash,
		at,
		options.state
	);
	const gpc = headerOf(options.headers, 'sec-gpc') === '1';
	if (gpc) {
		({ state } = observeSignals(state, { gpc: true }, policy));
		({ state: answered } = observeSignals(answered, { gpc: true }, policy));
	}
	const input = serverGateInput(policy, state, at);
	const gates = gatesFor(input);
	const env = buildEnvelope({
		...input,
		view: { scope: 'device', signalsPresent: gpc },
	});
	const paint: FirstPaint = {
		contract: 2,
		cookie: { name: cookieName, value: raw },
		envelope: env,
		firstLayer: firstLayer(serverGateInput(policy, answered, at)),
		gates,
		gpc,
		init,
		instantOutcomes: instantOutcomesOf(input, env, {
			observedSignals: gpc ? ['gpc'] : [],
		}),
		isOpen: (key) => gates.get(key)?.open === true,
		policy,
	};
	if (experiment !== undefined) {
		paint.experiment = experiment;
	}
	if (experimentTheme !== undefined) {
		paint.experimentTheme = experimentTheme;
	}
	return paint;
};

/** The first paint as the page payload carries it (`KernelConfig.initialFirstPaint`). */
export const firstPaintPayload = function firstPaintPayload(
	paint: FirstPaint
): FirstPaintPayload {
	const open = openKeys(paint.gates);
	let nextChangeAt: string | null = null;
	for (const key of open) {
		const at = paint.gates.get(key)?.nextChangeAt ?? null;
		if (
			at !== null &&
			(nextChangeAt === null || Date.parse(at) < Date.parse(nextChangeAt))
		) {
			nextChangeAt = at;
		}
	}
	const payload: {
		-readonly [Key in keyof FirstPaintPayload]: FirstPaintPayload[Key];
	} = {
		contract: 2,
		cookie: paint.cookie,
		firstLayer: paint.firstLayer,
		gpc: paint.gpc,
		instantOutcomes: paint.instantOutcomes,
		nextChangeAt,
		open,
		operations: paint.policy.operations.map((op) => op.key),
		surface: firstPaintSurfaceOf(paint),
	};
	if (paint.experiment) {
		payload.experiment = {
			arm: paint.experiment.arm,
			id: paint.experiment.id,
		};
	}
	if (paint.init.scriptRegistry) {
		payload.scriptRegistry = paint.init
			.scriptRegistry as FirstPaintPayload['scriptRegistry'];
	}
	return payload;
};

/** The schema-3 manifests and wording responses this server process read. */
const serverManifests = new Map<string, V3Manifest>();
const serverWording = new Map<string, V3Wording>();

const parseInlineSnapshot = (input: unknown): V3Manifest | undefined => {
	if (input === undefined) {
		return undefined;
	}
	try {
		return parseV3Manifest(input);
	} catch {
		return undefined;
	}
};

/**
 * {@link resolveFirstPaint} for a server render's adapter: relays `/init`
 * (or reads the manifest table in manifest mode) through the render's own
 * fetch and headers and answers the page payload.
 */
export const firstPaintForRequest: FirstPaintResolver =
	async function firstPaintForRequest(request: FirstPaintRequest) {
		const testContext = request.request.get(TEST_CONTEXT_HEADER);
		const relay = {
			backendURL: request.backendURL,
			fetch: request.fetch,
			headers: { ...request.headers },
			testContext,
		};
		const options: FirstPaintOptions = {
			headers: request.request,
			language: request.language,
			now: request.now,
			transport: request.manifest
				? createManifestTransport({
						...relay,
						// A signed test context reads its own table.
						cache: testContext ? undefined : serverManifests,
						now:
							request.now === undefined
								? undefined
								: () => request.now as number,
						snapshot: testContext
							? undefined
							: parseInlineSnapshot(request.manifest.snapshot),
						territory: request.manifest.territory,
						wordingCache: testContext ? undefined : serverWording,
					})
				: createV2Transport(relay),
		};
		if (request.age !== undefined) {
			options.age = request.age as AgeInput;
		}
		if (request.registration) {
			options.registration = request.registration;
		}
		if (request.state) {
			options.state = request.state as VerifiedState;
		}
		return firstPaintPayload(await resolveFirstPaint(options));
	};
