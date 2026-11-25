/**
 * Server first paint for contract 2 (impl/sdk.md §2.1, §2.2, §3.2): relay
 * the subject-free `/init` for the page request, read the visitor's state
 * from the record v4 cookie, and compute gates, the first layer and the
 * envelope the page renders before the browser session starts.
 *
 * The cookie is a compact mirror (§3.8). Grants count only when its policy
 * hash matches the relayed policy; restrictions always apply, and a cookie
 * that gave up on its restriction list (`x=*`) closes every gate that
 * needs a choice. `Sec-GPC` on the page request applies the policy's
 * signal bindings for first paint only. Nothing here writes.
 *
 * `instantOutcomes` lists the gates accept-all and reject-all leave open,
 * for a tap made before the engine loads (§2.5 rule 2).
 */

import {
	envelope as buildEnvelope,
	firstLayer,
} from '@inth/policy-packs/envelope';
import type { Envelope, FirstLayer } from '@inth/policy-packs/envelope';
import { gate } from '@inth/policy-packs/gate';
import type { GateInput, GateResult } from '@inth/policy-packs/gate';
import { initialState, observeSignals } from '@inth/policy-packs/state';
import type { Grant, SessionState } from '@inth/policy-packs/state';
import type { AgeInput, OperationKey, Purpose } from '@inth/policy-packs/types';
import { COUNTRY_HEADERS, REGION_HEADERS } from '@inth/sdk-schema/types';
import { encodeAgeParam, V2_SEMANTICS } from '@inth/sdk-schema/v2';
import type { V2InitOutput, V2InitQuery } from '@inth/sdk-schema/v2';

import type { ClientPolicy } from './client-policy.model';
import { toClientPolicy } from './client-policy.model';
import {
	decisionDeltaKey,
	decisionKey,
	decodeRecordV4Cookie,
	RECORD_V4_KEY,
	TEST_RECORD_V4_KEY,
} from './record-v4.model';
import type { DecodedRecordV4Cookie } from './record-v4.model';
import {
	ContractOneAnswer,
	createV2Transport,
	TEST_CONTEXT_HEADER,
} from './transport';
import type { FetchLike, V2Transport } from './transport';

type HeaderSource =
	| { get: (name: string) => string | null }
	| Readonly<Record<string, string | readonly string[] | undefined>>;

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
}

export interface InstantOutcomes {
	'accept-all': OperationKey[];
	'reject-all': OperationKey[];
}

export interface FirstPaint {
	contract: 2;
	/** The relayed `/init`, for the browser session and the page payload. */
	init: V2InitOutput;
	policy: ClientPolicy;
	gates: ReadonlyMap<OperationKey, GateResult>;
	firstLayer: FirstLayer;
	envelope: Envelope;
	instantOutcomes: InstantOutcomes;
	/** The server gate for `serverStart`: an operation key's gate is open. */
	isOpen: (key: OperationKey) => boolean;
}

export type FirstPaintResult =
	| FirstPaint
	/** `/init` answered contract 1: render with today's server path. */
	| { contract: 1; body: unknown };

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

/** The policy's decision keys a cookie delta can name, by short hash. */
const deltaKeys = function deltaKeys(
	policy: ClientPolicy
): Map<string, { target: OperationKey; purpose: Purpose }> {
	const keys = new Map<string, { target: OperationKey; purpose: Purpose }>();
	for (const op of policy.operations) {
		for (const purpose of op.purposes) {
			const key = decisionKey(op.key, purpose, undefined, 'subject', 'device');
			keys.set(decisionDeltaKey(key), { purpose, target: op.key });
		}
	}
	return keys;
};

/** The restriction codes a policy's rights, objections and signals can write. */
const restrictionCodes = function restrictionCodes(
	policy: ClientPolicy
): Map<string, (state: SessionState, at: string) => SessionState> {
	const codes = new Map<
		string,
		(state: SessionState, at: string) => SessionState
	>();
	for (const scope of ['device', 'known-person'] as const) {
		for (const right of policy.rights) {
			codes.set(
				decisionDeltaKey(`right:${right.id}|${scope}`),
				(state, at) => ({
					...state,
					rights: [
						...state.rights,
						{
							at,
							kind: 'opt-out',
							requestId: 'cookie',
							right: right.id,
							scope,
							seq: 0,
						},
					],
				})
			);
		}
		for (const op of policy.operations) {
			codes.set(decisionDeltaKey(`object:${op.key}|${scope}`), (state, at) => ({
				...state,
				objections: [
					...state.objections,
					{ at, operation: op.key, requestId: 'cookie', scope, seq: 0 },
				],
			}));
		}
		for (const binding of policy.signals) {
			codes.set(
				decisionDeltaKey(
					`signal:${binding.activity}|${binding.right}|${scope}`
				),
				(state, at) => ({
					...state,
					signals: [
						...state.signals,
						{
							activity: binding.activity,
							firstSeenAt: at,
							right: binding.right,
							scope,
							seq: 0,
							signal: 'gpc',
						},
					],
				})
			);
		}
	}
	return codes;
};

/** The policy hash's 16 hex the cookie writes as `p`. */
const shortPolicy = (hash: string): string =>
	(hash.split(':')[1] ?? '').slice(0, 16);

/**
 * The state mirror the cookie gives for this policy: restrictions always,
 * grants only when the cookie was written under this policy.
 */
export const stateFromCookie = function stateFromCookie(
	cookie: DecodedRecordV4Cookie | null,
	policy: ClientPolicy,
	policyHash: string,
	at: string
): SessionState {
	let state = initialState();
	if (cookie === null) {
		return state;
	}
	const when = cookie.lastActAt === null ? at : iso(cookie.lastActAt);
	const codes = restrictionCodes(policy);
	for (const code of cookie.restrictions ?? []) {
		state = codes.get(code)?.(state, when) ?? state;
	}
	if (cookie.policy !== shortPolicy(policyHash)) {
		return state;
	}
	const grant = (target: OperationKey): Grant => ({
		at: when,
		by: 'subject',
		requestId: 'cookie',
		scope: 'device',
		seq: 0,
		target,
	});
	const grants = cookie.grantedPurposes.map((q) => grant(`purpose:${q}`));
	const deltas = deltaKeys(policy);
	for (const [short, value] of Object.entries(cookie.deltas ?? {})) {
		const decision = deltas.get(short);
		if (value && decision) {
			grants.push(grant(decision.target));
		}
	}
	return { ...state, grants };
};

const gatesFor = function gatesFor(
	input: GateInput,
	closeChoices: boolean,
	exempt: ReadonlyMap<OperationKey, GateResult>
): Map<OperationKey, GateResult> {
	const gates = new Map<OperationKey, GateResult>();
	for (const op of input.policy.operations) {
		const result = gate(op.key, input);
		gates.set(
			op.key,
			closeChoices && result.open && exempt.get(op.key)?.open !== true
				? { ...result, open: false }
				: result
		);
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
 * What accept-all and reject-all on the first layer would leave open, from
 * the envelope's own control scopes. `null` controls leave the gates as
 * they are.
 */
const instantOutcomesOf = function instantOutcomesOf(
	input: GateInput,
	env: Envelope,
	current: ReadonlyMap<OperationKey, GateResult>
): InstantOutcomes {
	const accept = env.controls.find((c) => c.kind === 'accept-all');
	const reject = env.controls.find((c) => c.kind === 'reject-all');
	const grants: Grant[] = accept?.grants
		? [
				...accept.grants.operations,
				...accept.grants.purposes.map((q) => `purpose:${q}`),
			].map((target) => ({
				at: input.at,
				by: 'subject',
				requestId: 'instant',
				scope: 'device',
				seq: 0,
				target,
			}))
		: [];
	const accepted = gatesFor(
		{
			...input,
			state: { ...input.state, grants: [...input.state.grants, ...grants] },
		},
		false,
		current
	);
	const refused = new Set([
		...(reject?.refuses?.operations ?? []),
		...(reject?.refuses?.purposes ?? []).map((q) => `purpose:${q}`),
	]);
	const rejected = gatesFor(
		{
			...input,
			state: {
				...input.state,
				grants: input.state.grants.filter((g) => !refused.has(g.target)),
			},
		},
		false,
		current
	);
	return { 'accept-all': openKeys(accepted), 'reject-all': openKeys(rejected) };
};

const initQuery = function initQuery(options: FirstPaintOptions): V2InitQuery {
	const query: V2InitQuery = {
		age: encodeAgeParam(options.age ?? 'unknown'),
		sem: V2_SEMANTICS,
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
 * sends the subject, the cookie or `Sec-GPC` upstream.
 */
export const resolveFirstPaint = async function resolveFirstPaint(
	options: FirstPaintOptions
): Promise<FirstPaintResult> {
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
	let init: V2InitOutput;
	try {
		init = await transport.init(initQuery(options));
	} catch (error) {
		if (error instanceof ContractOneAnswer) {
			return { body: error.body, contract: 1 };
		}
		throw error;
	}
	const policy = toClientPolicy(init);
	const at = iso(options.now ?? Date.now());
	const cookieName = testContext ? TEST_RECORD_V4_KEY : RECORD_V4_KEY;
	const raw = cookieValue(headerOf(options.headers, 'cookie'), cookieName);
	const cookie =
		raw === null ? null : decodeRecordV4Cookie(decodeURIComponent(raw));
	let state = stateFromCookie(cookie, policy, init.policy.hash, at);
	if (headerOf(options.headers, 'sec-gpc') === '1') {
		({ state } = observeSignals(state, { gpc: true }, policy));
	}
	const input: GateInput = {
		at,
		delivered: { notices: {}, objectionRoutes: [] },
		policy,
		state,
	};
	const exempt = gatesFor(
		{ ...input, state: initialState() },
		false,
		new Map()
	);
	const gates = gatesFor(input, cookie?.restrictions === null, exempt);
	const env = buildEnvelope({ ...input, view: { scope: 'device' } });
	return {
		contract: 2,
		envelope: env,
		firstLayer: firstLayer(input),
		gates,
		init,
		instantOutcomes: instantOutcomesOf(input, env, gates),
		isOpen: (key) => gates.get(key)?.open === true,
		policy,
	};
};
