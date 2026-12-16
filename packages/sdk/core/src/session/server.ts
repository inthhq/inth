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

import { envelope as buildEnvelope, firstLayer } from '@inth/policies/envelope';
import type { Control, Envelope, FirstLayer } from '@inth/policies/envelope';
import { gateFor, policyIndex } from '@inth/policies/gate';
import type { GateInput, GateResult } from '@inth/policies/gate';
import { applyCommand, initialState } from '@inth/policies/state';
import type { Grant, Refusal, SessionState } from '@inth/policies/state';
import type {
	Activity,
	AgeInput,
	OperationKey,
	Purpose,
} from '@inth/policies/types';
import { COUNTRY_HEADERS, REGION_HEADERS } from '@inth/sdk-schema/types';
import { encodeAgeParam, parseV3Manifest } from '@inth/sdk-schema/v3';
import type {
	V3InitQuery,
	V3Manifest,
	V3State,
	V3StateRequest,
	V3WireCommand,
} from '@inth/sdk-schema/v3';
import { parseV3ManifestWire } from '@inth/sdk-schema/v3-wire';

import type {
	FirstPaintPayload,
	FirstPaintRequest,
	FirstPaintResolver,
	VerifiedState as VerifiedStateBrand,
} from '../consent-kernel.model';
import type { StorageConfig } from '../libs/cookie/cookie.model';
import { readCookieValueFromHeader } from '../libs/cookie/read-cookie-value-from-header';
import type {
	ConsentExperiment,
	ExperimentArmTheme,
	ExperimentAssignment,
} from '../libs/experiment';
import { deepFreeze } from '../libs/freeze-data.model';
import { warnInDevelopment } from '../libs/is-production';
import {
	hostnameFromHostHeader,
	resolveProperty,
} from '../libs/property.model';
import { v3RecordNames } from '../libs/storage-keys';
import { acceptedSessionExperiment } from './accepted-experiment';
import {
	canonicalChoicePurposes,
	declaredConsentCategories,
} from './choice-purposes.model';
import type { DeclaredCategoriesInput } from './choice-purposes.model';
import type { ClientPolicy } from './client-policy.model';
import { SUPPORTED_SEMANTICS, toClientPolicy } from './client-policy.model';
import { acceptAllActs, rejectAllActs } from './commands.model';
import type { ActDraft } from './commands.model';
import {
	applyExperimentLayoutToPolicy,
	experimentLayoutConflict,
	experimentLayoutFor,
	experimentThemeFor,
	seedSessionExperiment,
	validateSessionExperiment,
} from './experiment';
import type { ExperimentArmLayout } from './experiment';
import {
	firstPaintPayload,
	openKeys,
	serverInitOf,
} from './first-paint-surface';
import { gateHas } from './gate-has';
import type { HasTarget } from './has';
import { parsedManifestTransport } from './manifest';
import {
	cookieRestrictions,
	decisionDeltaKey,
	decisionKey,
	readRecordV4Cookie,
	resolveRecordKey,
} from './record-v4.model';
import type {
	CookieRead,
	CookieRestriction,
	DecodedRecordV4Cookie,
} from './record-v4.model';
import { serverManifestCache, serverWordingCache } from './server-cache';
import { seedFromServer } from './session-state.model';
import { applySignalApplications, signalApplications } from './signals/gpc';
import { createV2Transport, TEST_CONTEXT_HEADER } from './transport';
import type { FetchLike, V2Transport, V2View } from './transport';
import { commandKind, localActs } from './wire-command.model';

export { firstPaintPayload, serverInitOf } from './first-paint-surface';

type HeaderSource =
	| { get: (name: string) => string | null }
	| Readonly<Record<string, string | readonly string[] | undefined>>;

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

/**
 * Resolves the request's property using the same rule as the browser session:
 * explicit `property` wins, else shared cookie domain when covering the
 * request host, else normalised host, else `null`.
 */
const resolveRequestProperty = function resolveRequestProperty(options: {
	headers?: HeaderSource;
	hostname?: string;
	property?: string | null;
	rootDomainOf?: (hostname: string) => string;
	sharedProperty?: string;
	storageConfig?: StorageConfig;
}): string | null {
	const hostname =
		options.hostname ??
		(options.headers
			? hostnameFromHostHeader(headerOf(options.headers, 'host'))
			: undefined);
	return resolveProperty({
		hostname,
		property: options.property,
		rootDomainOf: options.rootDomainOf,
		sharedProperty: options.sharedProperty,
		storageConfig: options.storageConfig,
	}).property;
};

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
	 * without a trailing dot) or the shared cookie domain when `storageConfig`
	 * sets `crossSubdomain` or `defaultDomain`; pass `null` for project-wide
	 * state. When omitted, resolved from `hostname` or `headers` (`Host`).
	 */
	property?: string | null;
	/** Page request headers (reads `Host` when `property` and `hostname` are omitted). */
	headers?: HeaderSource;
	/** Page hostname (without port), used when `property` is omitted. */
	hostname?: string;
	/**
	 * The domain `crossSubdomain` shares for a host. Without it, the last two
	 * labels, which is wrong under a multi-label public suffix (`co.uk`,
	 * `vercel.app`). Pass `registrableRootDomainOf` from `@inth/sdk/server`
	 * to match the browser there; the framework adapters pass it already.
	 */
	rootDomainOf?: (hostname: string) => string;
	/** Shared cookie domain override, matching `ConsentSessionOptions.sharedProperty`. */
	sharedProperty?: string;
	/** Cookie storage config (`crossSubdomain` / `defaultDomain`) matching the browser. */
	storageConfig?: StorageConfig;
	/** Reads known-person state too. */
	identityToken?: string;
}

/**
 * Reads a visitor's `State` from the backend with the subject's credentials,
 * for cross-domain or signed-in grants that the browser's cookie on this host
 * does not carry yet. When passed as `firstPaintInput.state`, the verified
 * state is authoritative and cookie grants do not override it (restrictions
 * and refusals from the cookie still apply).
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
		property: resolveRequestProperty(options),
		subjectId: options.subjectId,
	};
	if (options.identityToken) {
		body.identityToken = options.identityToken;
	}
	return (await transport.state(body)) as VerifiedState;
};

export interface FirstPaintOptions {
	/** @internal */
	sdkPackage?: string;
	/** The project URL; ignored when `transport` is given. */
	backendURL?: string;
	transport?: V2Transport;
	fetch?: FetchLike;
	/** The page request's headers, `Cookie` included. */
	headers: HeaderSource;
	/** Page hostname (without port); defaults to the `Host` header in `headers`. */
	hostname?: string;
	/** Explicit property override; wins over the host / shared cookie domain rule. */
	property?: string | null;
	/**
	 * The domain `crossSubdomain` shares for a host. Without it, the last two
	 * labels, which is wrong under a multi-label public suffix (`co.uk`,
	 * `vercel.app`). Pass `registrableRootDomainOf` from `@inth/sdk/server`
	 * to match the browser there; the framework adapters pass it already.
	 */
	rootDomainOf?: (hostname: string) => string;
	/** Shared cookie domain override, matching `ConsentSessionOptions.sharedProperty`. */
	sharedProperty?: string;
	/** Cookie storage config (`crossSubdomain` / `defaultDomain`) matching the browser. */
	storageConfig?: StorageConfig;
	/** Hex part of the build's `code-registration:` digest. */
	registration?: string;
	/** Configured or inferred consent categories the site uses on this render. */
	consentCategories?: readonly Purpose[];
	/** Gated scripts whose categories count on this render. */
	scripts?: DeclaredCategoriesInput['scripts'];
	/** Declared vendors whose categories count on this render. */
	vendors?: DeclaredCategoriesInput['vendors'];
	/** Network blocker rules whose categories count on this render. */
	networkBlocker?: DeclaredCategoriesInput['networkBlocker'];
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
	/**
	 * The `/init` query the render asked. Absent for a signed test context,
	 * whose answer is for the test partition only. {@link serverInitOf}
	 * pairs it with `init` for the browser session.
	 */
	initQuery?: V3InitQuery;
	policy: ClientPolicy;
	gates: ReadonlyMap<OperationKey, GateResult>;
	/**
	 * Non-authoritative operation keys claimed open by an unsigned record v4
	 * cookie beyond `gates`. Never grants consent or opens gates; used strictly
	 * for engine and script-loader preload scheduling.
	 */
	claimedOpen?: readonly OperationKey[];
	firstLayer: FirstLayer;
	envelope: Envelope;
	/** Canonical consent-choice purposes the server resolved this first paint with. */
	choicePurposes?: readonly Purpose[];
	instantOutcomes: InstantOutcomes;
	/**
	 * Whether a purpose, policy-declared service, or service operation is open
	 * on this first paint. Purposes read `site-<purpose>` when declared, else
	 * `purpose:<purpose>`. Services declared only in code (not registered in
	 * the policy) and IAB TCF vendor checks stay closed until the browser
	 * session runs, with no development warning.
	 */
	has: (target: HasTarget) => boolean;
	/** The server gate for `serverStart`: an operation key's gate is open. */
	isOpen: (key: OperationKey) => boolean;
	/** The record v4 cookie the render read. */
	cookie: { name: string; value: string | null };
	/** Whether the page request carried `Sec-GPC`. */
	gpc: boolean;
	/** The property resolved for this request (same rule as the browser session). */
	property: string | null;
	/** Server-resolved experiment arm for first paint, or `null` when none. */
	experiment?: ExperimentAssignment | null;
	/** Prompt layout overrides of the server-resolved arm, if any. */
	experimentLayout?: ExperimentArmLayout;
	/** Theme overrides of the server-resolved arm, if any. */
	experimentTheme?: ExperimentArmTheme;
}

export type FirstPaintResult = FirstPaint;

/** One cookie's raw value from a `Cookie` header. */
const cookieValue = (header: string | undefined, name: string): string | null =>
	readCookieValueFromHeader(header, name)?.trim() ?? null;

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

/**
 * Reads the record v4 cookie, unwrapping one URI-encoding layer as the
 * browser's cookie reader does. Never throws.
 */
export { readRecordV4Cookie as readCookie } from './record-v4.model';

const nextSeq = (state: SessionState): number => state.seq + 1;

const applyCookieRestriction = function applyCookieRestriction(
	state: SessionState,
	restriction: CookieRestriction,
	at: string
): SessionState {
	if (restriction.kind === 'right') {
		return {
			...state,
			rights: [
				...state.rights,
				{
					at,
					kind: 'opt-out',
					requestId: 'cookie',
					right: restriction.right,
					scope: restriction.scope,
					seq: nextSeq(state),
				},
			],
			seq: nextSeq(state),
		};
	}
	if (restriction.kind === 'object') {
		return {
			...state,
			objections: [
				...state.objections,
				{
					at,
					operation: restriction.operation,
					requestId: 'cookie',
					scope: restriction.scope,
					seq: nextSeq(state),
				},
			],
			seq: nextSeq(state),
		};
	}
	return {
		...state,
		seq: nextSeq(state),
		signals: [
			...state.signals,
			{
				activity: restriction.activity,
				firstSeenAt: at,
				requestId: 'cookie',
				right: restriction.right,
				scope: restriction.scope,
				seq: nextSeq(state),
				signal: 'gpc',
			},
		],
	};
};

type RefusalTarget = Pick<Refusal, 'target' | 'purpose' | 'activity' | 'scope'>;
type GrantTarget = Omit<Grant, 'at' | 'seq' | 'requestId'>;

const isPurposeTarget = (target: OperationKey): boolean =>
	target.startsWith('purpose:');

/** Activities of the separate consent constraints on an operation and purpose. */
const separateActivities = function separateActivities(
	policy: ClientPolicy,
	key: OperationKey,
	purpose: Purpose
): Activity[] {
	return (policyIndex(policy).constraints.get(key) ?? [])
		.filter(
			(c) => c.purpose === purpose && c.requirement === 'consent' && c.separate
		)
		.map((c) => c.activity);
};

interface DecisionTarget {
	grant: GrantTarget;
	refusal: RefusalTarget;
}

// Keep just the last policy's translation table. Only the names the policy
// declares go into it. Cookie values and visitor decisions stay on the request.
let lastDecisionTargets:
	| {
			names: string;
			targets: ReadonlyMap<string, DecisionTarget | null>;
	  }
	| undefined;

/**
 * Every decision this policy can hold, by the short hash a cookie delta
 * names it with. A hash shared by multiple decisions maps to `null`.
 */
const decisionTargets = function decisionTargets(
	policy: ClientPolicy
): ReadonlyMap<string, DecisionTarget | null> {
	const keys: [OperationKey, Purpose, Activity?][] = [];
	for (const op of policy.operations) {
		for (const purpose of op.purposes) {
			keys.push([op.key, purpose]);
			for (const activity of separateActivities(policy, op.key, purpose)) {
				keys.push([op.key, purpose, activity]);
			}
		}
	}
	// Compare all inputs to the hashes, including duplicate keys and separate
	// activities. A policy identifier alone cannot establish that they match.
	const names = JSON.stringify(keys);
	if (lastDecisionTargets?.names === names) {
		return lastDecisionTargets.targets;
	}
	const targets = new Map<string, DecisionTarget | null>();
	for (const [target, purpose, activity] of keys) {
		for (const by of ['subject', 'guardian', 'agent'] as const) {
			for (const scope of ['device', 'known-person'] as const) {
				const short = decisionDeltaKey(
					decisionKey(target, purpose, activity, by, scope)
				);
				const refusal: RefusalTarget = { scope, target };
				const grant: GrantTarget = { by, scope, target };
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
	lastDecisionTargets = { names, targets };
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

const applyGrants = (
	state: SessionState,
	grants: readonly GrantTarget[],
	at: string
): SessionState =>
	grants.length === 0
		? state
		: {
				...state,
				grants: [
					...state.grants,
					...grants.map((grant, index) => ({
						...grant,
						at,
						requestId: 'cookie',
						seq: state.seq + index + 1,
					})),
				],
				seq: state.seq + grants.length,
			};

const applyRefusals = (
	state: SessionState,
	refusals: readonly RefusalTarget[],
	at: string
): SessionState =>
	refusals.length === 0
		? state
		: {
				...state,
				refusals: [
					...state.refusals,
					...refusals.map((refusal, index) => ({
						...refusal,
						at,
						requestId: 'cookie',
						seq: state.seq + index + 1,
					})),
				],
				seq: state.seq + refusals.length,
			};

/** The policy hash's 16 hex the cookie writes as `p`. */
const shortPolicy = (hash: string): string =>
	(hash.split(':')[1] ?? '').slice(0, 16);

export interface ServerState {
	/** The state gates, the envelope and taps are computed from. */
	state: SessionState;
	/**
	 * The first layer the cookie's own answers imply: a returning visitor
	 * is not shown a choice they made. Matches `state` when no verified state
	 * was passed.
	 */
	answered: SessionState;
}

interface DeltaRead {
	target: DecisionTarget | null | undefined;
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
 * caller has one, otherwise the cookie's own grants, restrictions and refusals
 * when the cookie is readable and matches the current policy. Every
 * restriction and refusal the cookie names or could name always applies on top
 * of `verified` too.
 */
export const serverState = function serverState(
	read: CookieRead,
	policy: ClientPolicy,
	policyHash: string,
	at: string,
	verified?: VerifiedState
): ServerState {
	let baseState = verified ? seedFromServer(verified) : initialState();
	if (read.kind === 'absent') {
		return { answered: baseState, state: baseState };
	}
	const cookie = read.kind === 'read' ? read.cookie : null;
	for (const restriction of cookieRestrictions(cookie, policy)) {
		baseState = applyCookieRestriction(baseState, restriction, at);
	}
	// Purpose grants fit in the bitmask. Only deltas need a hash lookup.
	const entries = Object.entries(cookie?.deltas ?? {});
	const targets = entries.length > 0 ? decisionTargets(policy) : undefined;
	const deltas = entries.map(([short, value]): DeltaRead => ({
		target: targets?.get(short),
		value,
	}));
	const refusals = cookieRefusals(cookie, deltas, policy);
	if (
		cookie === null ||
		cookie.policy !== shortPolicy(policyHash) ||
		cookie.deltas === null ||
		deltas.some((d) => !d.value && !d.target)
	) {
		const state = applyRefusals(baseState, refusals, at);
		return { answered: state, state };
	}
	// Refusals age from the cookie's latest decision (`t`), while grants age
	// conservatively from `earliestGrantAt` (`e`, falling back to `t`) so a
	// newer decision on another category never extends an older grant past its
	// `consentMax` window.
	const answeredAt =
		cookie.lastActAt === null
			? at
			: iso(Math.min(cookie.lastActAt, Date.parse(at)));
	const grantAt =
		cookie.earliestGrantAt === undefined
			? answeredAt
			: iso(Math.min(cookie.earliestGrantAt, Date.parse(at)));
	const stateWithRefusals = applyRefusals(baseState, refusals, answeredAt);
	const claimed: GrantTarget[] = [
		...cookie.grantedPurposes.map((q): GrantTarget => ({
			by: 'subject',
			scope: 'device',
			target: `purpose:${q}`,
		})),
		...deltas.flatMap((d) => (d.value && d.target ? [d.target.grant] : [])),
	];
	if (claimed.length === 0) {
		return { answered: stateWithRefusals, state: stateWithRefusals };
	}
	// Broader purpose decisions apply before narrower operation decisions so a
	// specific service grant survives a broader purpose refusal while a specific
	// service refusal still overrides a broader purpose grant.
	const purposeGrants = claimed.filter((grant) =>
		isPurposeTarget(grant.target)
	);
	const operationGrants = claimed.filter(
		(grant) => !isPurposeTarget(grant.target)
	);
	const purposeRefusals = refusals.filter((refusal) =>
		isPurposeTarget(refusal.target)
	);
	const operationRefusals = refusals.filter(
		(refusal) => !isPurposeTarget(refusal.target)
	);
	let answered = applyGrants(baseState, purposeGrants, grantAt);
	answered = applyRefusals(answered, purposeRefusals, answeredAt);
	answered = applyGrants(answered, operationGrants, grantAt);
	answered = applyRefusals(answered, operationRefusals, answeredAt);
	return { answered, state: verified ? stateWithRefusals : answered };
};

/**
 * `state` with the page request's `Sec-GPC` applied, for this render only:
 * nothing is recorded or sent.
 */
const applyRequestGpc = (
	state: SessionState,
	policy: ClientPolicy,
	at: string
): SessionState =>
	applySignalApplications({
		applications: signalApplications(state, true, policy),
		at,
		policy,
		state,
	});

const NO_DELIVERIES: GateInput['delivered'] = {
	notices: {},
	objectionRoutes: [],
};

/** The one gate input a server render computes everything from. */
const serverGateInput = (
	policy: ClientPolicy,
	state: SessionState,
	at: string,
	choicePurposes?: readonly Purpose[]
): GateInput => ({
	at,
	...(choicePurposes !== undefined && { choicePurposes }),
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
	const evaluate = gateFor(input);
	const gates = new Map<OperationKey, GateResult>();
	for (const op of input.policy.operations) {
		gates.set(op.key, evaluate(op.key));
	}
	return gates;
};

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
	open: readonly OperationKey[],
	capture: { observedSignals: 'gpc'[] }
): InstantOutcomes {
	const outcome = (
		control: Control | undefined,
		drafts: (control: Control) => ActDraft[]
	): OperationKey[] => {
		if (!control) {
			return [...open];
		}
		const state = afterTap(input, drafts(control), capture);
		return openKeys(gatesFor({ ...input, state }));
	};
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

interface FirstPaintExperiment {
	assignment: ExperimentAssignment | null | undefined;
	layout: ExperimentArmLayout | undefined;
	theme: ExperimentArmTheme | undefined;
}

/** The visitor's arm and its layout and theme, when the page runs an experiment. */
const seedFirstPaintExperiment = function seedFirstPaintExperiment(
	experiment: FirstPaintOptions['experiment']
): FirstPaintExperiment {
	if (experiment === undefined) {
		return { assignment: undefined, layout: undefined, theme: undefined };
	}
	validateSessionExperiment(experiment);
	const assignment = seedSessionExperiment(experiment);
	if (assignment === null) {
		return { assignment: undefined, layout: undefined, theme: undefined };
	}
	return {
		assignment,
		layout: experimentLayoutFor(experiment, assignment),
		theme: experimentThemeFor(experiment, assignment),
	};
};

/** Sets the experiment fields a first paint carries, leaving out the unset ones. */
const attachExperiment = function attachExperiment(
	paint: FirstPaint,
	{ assignment, layout, theme }: FirstPaintExperiment
): void {
	if (assignment !== undefined) {
		paint.experiment = assignment;
	}
	if (layout !== undefined) {
		paint.experimentLayout = layout;
	}
	if (theme !== undefined) {
		paint.experimentTheme = theme;
	}
};

/**
 * Relays `/init` for a page request and computes its first paint. Never
 * sends the subject, the cookie or `Sec-GPC` upstream, and never throws on
 * what the cookie holds.
 */
const firstPaintChoicePurposes = (
	options: Pick<
		FirstPaintOptions,
		'consentCategories' | 'networkBlocker' | 'scripts' | 'vendors'
	>,
	scriptRegistry: FirstPaintPayload['scriptRegistry']
): readonly Purpose[] | undefined => {
	const hasDeclarations =
		options.consentCategories !== undefined ||
		options.scripts !== undefined ||
		options.vendors !== undefined ||
		options.networkBlocker !== undefined;
	if (!hasDeclarations) {
		return undefined;
	}
	return canonicalChoicePurposes(
		declaredConsentCategories({
			consentCategories: options.consentCategories,
			networkBlocker: options.networkBlocker,
			scripts: options.scripts,
			vendors: options.vendors,
		}),
		scriptRegistry
	);
};

export const resolveFirstPaint = async function resolveFirstPaint(
	options: FirstPaintOptions
): Promise<FirstPaintResult> {
	let {
		assignment: experiment,
		layout: experimentLayout,
		theme: experimentTheme,
	} = seedFirstPaintExperiment(options.experiment);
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
			sdkPackage: options.sdkPackage,
			testContext,
		});
	const query = initQuery(options);
	const init = await transport.init(query);
	const policy = toClientPolicy(init);
	const at = iso(options.now ?? Date.now());
	const cookieName = resolveRecordKey(
		options.storageConfig,
		Boolean(testContext)
	);
	const cookieHeader = headerOf(options.headers, 'cookie');
	const raw = cookieValue(cookieHeader, cookieName);
	let read = readRecordV4Cookie(raw);
	// A v3 record's restrictions reach record v4 only once the browser imports it.
	if (
		read.kind === 'absent' &&
		!testContext &&
		v3RecordNames(options.storageConfig).some((name) =>
			cookieValue(cookieHeader, name)
		)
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
	const viewRevision = state.revisions.device;
	if (gpc) {
		const sameState = answered === state;
		state = applyRequestGpc(state, policy, at);
		answered = sameState ? state : applyRequestGpc(answered, policy, at);
	}
	// Narrow on the server only when the caller passed a known category scope
	// (including `[]` for a known necessary-only config). Adapters that cannot
	// read client-only provider config omit declarations (`undefined`),
	// leaving `choicePurposes` unset so SSR does not falsely hide the banner.
	const choicePurposes = firstPaintChoicePurposes(
		options,
		init.scriptRegistry as FirstPaintPayload['scriptRegistry']
	);
	const input = serverGateInput(policy, state, at, choicePurposes);
	const gates = gatesFor(input);
	const answeredInput = serverGateInput(policy, answered, at, choicePurposes);
	if (experiment && experimentLayout !== undefined) {
		const conflict = experimentLayoutConflict(
			experimentLayout,
			policy,
			firstLayer(answeredInput)
		);
		if (conflict !== null) {
			warnInDevelopment(
				`[inth] Experiment "${experiment.id}" arm "${experiment.arm}" cannot run under this policy (${conflict}). Falling back to the default presentation and excluding this visitor from the experiment.`
			);
			experiment = null;
			experimentLayout = undefined;
			experimentTheme = undefined;
		}
	}
	const env = buildEnvelope({
		...input,
		policy: applyExperimentLayoutToPolicy(policy, experimentLayout),
		view: { scope: 'device', signalsPresent: gpc, viewRevision },
	});
	const property = resolveRequestProperty(options);
	const open = openKeys(gates);
	// The envelope already computed the layer unless the cookie supplies a
	// separate view of what the visitor has answered.
	let paintFirstLayer = env.firstLayer;
	let claimedOpen: OperationKey[] = [];
	if (answered !== state) {
		paintFirstLayer = firstLayer(answeredInput);
		claimedOpen = openKeys(gatesFor(answeredInput)).filter(
			(key) => !gates.get(key)?.open
		);
	}
	const paint: FirstPaint = {
		contract: 2,
		cookie: { name: cookieName, value: raw },
		envelope: env,
		firstLayer: paintFirstLayer,
		gates,
		gpc,
		has: (target) => {
			if (
				target === null ||
				(typeof target !== 'string' && typeof target !== 'object')
			) {
				return false;
			}
			return gateHas(
				{
					available: true,
					contract: 2,
					gates,
					registration: init.resolution.registration,
				},
				target
			);
		},
		init,
		instantOutcomes: instantOutcomesOf(input, env, open, {
			observedSignals: gpc ? ['gpc'] : [],
		}),
		isOpen: (key) => gates.get(key)?.open === true,
		policy,
		property,
	};
	if (choicePurposes !== undefined) {
		paint.choicePurposes = choicePurposes;
	}
	if (claimedOpen.length > 0) {
		paint.claimedOpen = claimedOpen;
	}
	if (!testContext) {
		paint.initQuery = query;
	}
	attachExperiment(paint, {
		assignment: experiment,
		layout: experimentLayout,
		theme: experimentTheme,
	});
	return paint;
};

// Only generated modules own and freeze the whole tree. The non-enumerable
// marker points back to that exact object, so a copy cannot inherit it.
const generatedSnapshot = Symbol.for('inth.generatedSnapshot');

// An edit produces a new object even when issuedAt and policy hashes match.
const preparedSnapshots = new WeakMap<object, V3Manifest>();

const parseInlineSnapshot = (input: unknown): V3Manifest | undefined => {
	if (input === null || typeof input !== 'object') {
		return undefined;
	}
	const prepared = preparedSnapshots.get(input);
	if (prepared) {
		return prepared;
	}
	let snapshot: V3Manifest;
	try {
		snapshot = parseV3ManifestWire(parseV3Manifest(input));
	} catch {
		return undefined;
	}
	if (
		Object.isFrozen(input) &&
		Object.getOwnPropertyDescriptor(input, generatedSnapshot)?.value === input
	) {
		// The first-paint payload exposes parts of the parsed table to callers.
		deepFreeze(snapshot);
		preparedSnapshots.set(input, snapshot);
	}
	return snapshot;
};

const assignRequestDeclarations = (
	options: FirstPaintOptions,
	request: FirstPaintRequest
): void => {
	if (request.consentCategories !== undefined) {
		options.consentCategories = request.consentCategories;
	}
	if (request.networkBlocker !== undefined) {
		options.networkBlocker =
			request.networkBlocker as DeclaredCategoriesInput['networkBlocker'];
	}
	if (request.scripts !== undefined) {
		options.scripts = request.scripts as DeclaredCategoriesInput['scripts'];
	}
	if (request.vendors !== undefined) {
		options.vendors = request.vendors as DeclaredCategoriesInput['vendors'];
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
			sdkMode: request.sdkMode,
			sdkPackage: request.sdkPackage,
			testContext,
		};
		const options: FirstPaintOptions = {
			headers: request.request,
			language: request.language,
			now: request.now,
			transport: request.manifest
				? parsedManifestTransport({
						...relay,
						// A signed test context reads its own table.
						cache: testContext ? undefined : serverManifestCache,
						manifestHeaders: request.manifest.headers,
						manifestUrl: request.manifest.manifestUrl,
						now:
							request.now === undefined
								? undefined
								: () => request.now as number,
						snapshot: testContext
							? undefined
							: parseInlineSnapshot(request.manifest.snapshot),
						territory: request.manifest.territory,
						wordingCache: testContext ? undefined : serverWordingCache,
					})
				: createV2Transport(relay),
		};
		if (request.age !== undefined) {
			options.age = request.age as AgeInput;
		}
		assignRequestDeclarations(options, request);
		if (request.hostname !== undefined) {
			options.hostname = request.hostname;
		}
		if (request.property !== undefined) {
			options.property = request.property;
		}
		if (request.registration) {
			options.registration = request.registration;
		}
		if (request.rootDomainOf !== undefined) {
			options.rootDomainOf = request.rootDomainOf;
		}
		if (request.sharedProperty !== undefined) {
			options.sharedProperty = request.sharedProperty;
		}
		if (request.state) {
			options.state = request.state as VerifiedState;
		}
		if (request.storageConfig !== undefined) {
			options.storageConfig = request.storageConfig;
		}
		if (request.experiment !== undefined) {
			const accepted = acceptedSessionExperiment(
				request.experiment,
				'@inth/sdk'
			);
			if (accepted !== undefined) {
				options.experiment = accepted;
			}
		}
		const paint = await resolveFirstPaint(options);
		const payload = firstPaintPayload(paint);
		const init = serverInitOf(paint);
		if (!init) {
			return payload;
		}
		// A visitor with no first-layer prompt renders no consent surface during
		// SSR; `init.view` already carries the policy, wording and envelope inputs
		// the browser session needs, and `privacyChoicesLink` carries the footer link.
		if (payload.firstLayer === 'none') {
			const { surface: _omittedSurface, ...compact } = payload;
			return { ...compact, init };
		}
		return { ...payload, init };
	};
