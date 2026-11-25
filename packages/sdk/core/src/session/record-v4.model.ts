/**
 * Record v4 (impl/sdk.md §3.8): current decisions plus hashes, keyed by
 * (target, purpose, separate activity, actor, scope) so nothing overwrites
 * another. localStorage holds the full JSON; the cookie a compact form SSR
 * reads, never over 1,024 bytes.
 */

import { sha256Hex, utf8Encode } from '@inth/policy-packs/digest';
import type { Act, ActorInfo, SessionState } from '@inth/policy-packs/state';
import type {
	Activity,
	OperationKey,
	Purpose,
	ResolvedPolicy,
} from '@inth/policy-packs/types';
import { PURPOSES } from '@inth/policy-packs/vocabulary';
import type { V2State } from '@inth/sdk-schema/v2';

export const RECORD_V4_KEY = 'inth-v4';
export const TEST_RECORD_V4_KEY = 'inth-test-v4';
export const RECORD_V4_COOKIE_MAX_BYTES = 1024;

export type DecisionActor = 'subject' | 'guardian' | 'agent';
export type DecisionScope = 'device' | 'known-person';

/** `${target}|${purpose}|${activity or ''}|${actor}|${scope}`. */
export type DecisionKey = string;

export interface StoredDecision {
	value: boolean;
	at: string;
	requestId: string;
	status: 'pending' | 'effective' | 'ineffective' | 'legacy';
	legacyUntil?: string;
	receipt?: string;
}

export interface StoredSignal {
	firstSeenAt: string;
	liftedAt?: string;
	absentSinceLift?: boolean;
}

export interface StoredStateV4 {
	v: 4;
	subject?: {
		subjectId?: string;
		externalId?: string;
		identityProvider?: string;
	};
	/** The property the record is for; a session for another never reads it. */
	property?: string | null;
	epoch?: number;
	revision: string;
	context: {
		artifact: string;
		policy: string;
		release: string;
		config: string;
		issuedAt: string;
		ageBounds: readonly number[];
	} | null;
	decisions: Record<DecisionKey, StoredDecision>;
	server: V2State | null;
	deliveries: Record<string, { version: string; at: string }>;
	signals: Record<string, StoredSignal>;
	hashes: { envelope: string | null; templateSet: string | null };
	/**
	 * Receipt (JWS) per acknowledged act, keyed by idempotency key (§3.6
	 * rule 4). Each is stored under its own key, so the record never holds
	 * or drops one; the stored record lists them in `receiptKeys`.
	 */
	receipts?: Record<string, string>;
	/** Idempotency keys whose receipt is stored (`${recordKey}-receipt:${key}`). */
	receiptKeys?: string[];
	/** v3 restrictions still applying until the server state answers them (§3.8). */
	imported?: Act[];
	/** The outbox clear generation the record belongs to; a record of an older one is ignored. */
	clearGen?: number;
	/**
	 * The stream generation `server` was committed at. `server` holds the
	 * device scope only: known-person state stays with the session whose
	 * identity read it.
	 */
	stateGen?: number;
	/**
	 * Step 1 of each two-step lift inside its window, keyed `right|scope`
	 * (§10.12), and each step 1 cancelled inside its window, keyed by its
	 * requestId: no page or tab resumes that one.
	 */
	lifts?: Record<string, StoredLift | CancelledLift>;
	/**
	 * The requestId each restriction the mirror holds was sent as, by the
	 * eventId the server recorded it under: a tab that learns a restriction
	 * from state still knows it as the pending one its view showed (§3.4
	 * rule 3). Pruned with the restrictions; never in the cookie.
	 */
	events?: Record<string, string>;
}

export interface StoredLift {
	requestId: string;
	at: number;
	scope: DecisionScope;
	actor: ActorInfo['type'];
	authority: string | null;
	resultingRevision?: string;
	cancelled?: never;
}

export interface CancelledLift {
	requestId: string;
	/** When its step 1 was taken: the record keeps it for that step's window. */
	at: number;
	cancelled: true;
}

export const decisionKey = function decisionKey(
	target: OperationKey,
	purpose: Purpose,
	activity: Activity | undefined,
	actor: DecisionActor,
	scope: DecisionScope
): DecisionKey {
	return `${target}|${purpose}|${activity ?? ''}|${actor}|${scope}`;
};

/** Purposes a non-separate decision on `target` answers. */
const purposesOf = function purposesOf(
	policy: ResolvedPolicy,
	target: OperationKey
): Purpose[] {
	if (target.startsWith('purpose:')) {
		return [target.slice('purpose:'.length) as Purpose];
	}
	const consent = new Set<Purpose>();
	for (const c of policy.constraints) {
		if (c.operation === target && c.requirement === 'consent' && !c.separate) {
			consent.add(c.purpose);
		}
	}
	if (consent.size > 0) {
		return [...consent].sort();
	}
	const op = policy.operations.find((o) => o.key === target);
	return op?.purposes.slice(0, 1) ?? [];
};

/**
 * Decisions from the mirror: grants as `true`, refusals as `false`. A
 * decision whose act is still in the outbox is `pending`.
 */
export const decisionsFromState = function decisionsFromState(
	state: SessionState,
	policy: ResolvedPolicy,
	pending: ReadonlySet<string>,
	previous: Readonly<Record<DecisionKey, StoredDecision>> = {}
): Record<DecisionKey, StoredDecision> {
	const out: Record<DecisionKey, StoredDecision> = {};
	const put = (
		key: DecisionKey,
		value: boolean,
		at: string,
		requestId: string,
		legacy: boolean
	) => {
		let status: StoredDecision['status'] = 'effective';
		if (legacy) {
			status = 'legacy';
		} else if (pending.has(requestId)) {
			status = 'pending';
		}
		const entry: StoredDecision = { at, requestId, status, value };
		const receipt = previous[key]?.receipt;
		if (receipt !== undefined && previous[key]?.requestId === requestId) {
			entry.receipt = receipt;
		}
		out[key] = entry;
	};
	for (const g of state.grants) {
		const purposes =
			g.activity !== undefined && g.purpose !== undefined
				? [g.purpose]
				: purposesOf(policy, g.target);
		for (const q of purposes) {
			put(
				decisionKey(g.target, q, g.activity, g.by, g.scope),
				true,
				g.at,
				g.requestId,
				g.legacy === true
			);
		}
	}
	for (const r of state.refusals) {
		const purposes =
			r.activity !== undefined && r.purpose !== undefined
				? [r.purpose]
				: purposesOf(policy, r.target);
		for (const q of purposes) {
			put(
				decisionKey(r.target, q, r.activity, 'subject', r.scope),
				false,
				r.at,
				r.requestId,
				false
			);
		}
	}
	return out;
};

export const emptyRecordV4 = function emptyRecordV4(): StoredStateV4 {
	return {
		context: null,
		decisions: {},
		deliveries: {},
		hashes: { envelope: null, templateSet: null },
		revision: 'root',
		server: null,
		signals: {},
		v: 4,
	};
};

/** Reads the localStorage JSON; `null` when absent or not a v4 record. */
export const decodeRecordV4 = function decodeRecordV4(
	raw: string | null
): StoredStateV4 | null {
	if (raw === null) {
		return null;
	}
	try {
		const value = JSON.parse(raw) as Partial<StoredStateV4> | null;
		if (
			value === null ||
			typeof value !== 'object' ||
			value.v !== 4 ||
			typeof value.revision !== 'string' ||
			typeof value.decisions !== 'object' ||
			value.decisions === null ||
			Array.isArray(value.decisions)
		) {
			return null;
		}
		return { ...emptyRecordV4(), ...value } as StoredStateV4;
	} catch {
		return null;
	}
};

const hash8 = (value: string): string => sha256Hex(value).slice(0, 8);

/** The purpose-level subject/device decision a bitmask bit stands for. */
const bitmaskKey = (q: Purpose): DecisionKey =>
	decisionKey(`purpose:${q}`, q, undefined, 'subject', 'device');

/**
 * Decisions the cookie carries. A legacy decision counts only once the
 * server confirms it in `State.grants`, so SSR never opens a gate for an
 * unconfirmed v3 grant (§2.3 case 3); until then it is unanswered.
 */
const cookieDecisions = function cookieDecisions(
	record: StoredStateV4
): [DecisionKey, boolean][] {
	const confirmed = new Set(
		(record.server?.grants ?? []).filter((g) => g.legacy).map((g) => g.eventId)
	);
	return Object.entries(record.decisions)
		.filter(([, d]) => d.status !== 'legacy' || confirmed.has(d.requestId))
		.map(([key, d]) => [key, d.value]);
};

/**
 * The compact cookie: `v=4&r=&p=&g=&o=&x=&t=`. A granted purpose-level
 * subject/device decision is a bitmask bit; every other decision, refused
 * purposes included, is a delta (8 hex of `sha256(DecisionKey)` plus
 * `1`/`0`). The written value never exceeds 1,024 bytes: over budget, or on
 * a hash collision, it writes `o=*` (every per-operation decision
 * unanswered, closed); if the restriction list still doesn't fit it writes
 * `x=*` (SSR treats every optional operation as restricted), and last of
 * all drops the purpose bits too. Each step only closes more.
 */
export const encodeRecordV4Cookie = function encodeRecordV4Cookie(
	record: StoredStateV4,
	state: SessionState
): string {
	const decisions = cookieDecisions(record);
	const granted = new Set(
		decisions.filter(([, value]) => value).map(([key]) => key)
	);
	let bitmask = 0;
	PURPOSES.forEach((q, index) => {
		if (granted.has(bitmaskKey(q))) {
			// oxlint-disable-next-line no-bitwise
			bitmask |= 1 << index;
		}
	});
	const implied = new Set(PURPOSES.map(bitmaskKey));
	const deltas: string[] = [];
	const seen = new Set<string>();
	let collision = false;
	for (const [key, value] of decisions.sort(([a], [b]) => (a < b ? -1 : 1))) {
		if (value && implied.has(key)) {
			continue;
		}
		const short = hash8(key);
		if (seen.has(short)) {
			collision = true;
		}
		seen.add(short);
		deltas.push(`${short}${value ? '1' : '0'}`);
	}
	const restrictions = [
		...state.rights.map((r) => `right:${r.right}|${r.scope}`),
		...state.objections.map((o) => `object:${o.operation}|${o.scope}`),
		...state.signals
			.filter((s) => s.liftedAt === undefined)
			.map((s) => `signal:${s.activity}|${s.right}|${s.scope}`),
	]
		.map(hash8)
		.sort();
	const lastAct = Object.values(record.decisions).reduce(
		(latest, d) => (d.at > latest ? d.at : latest),
		''
	);
	const policyHash = (record.context?.policy ?? '').split(':')[1] ?? '';
	const revision = `r=${encodeURIComponent(record.revision)}`;
	const policy = `p=${policyHash.slice(0, 16)}`;
	const time = `t=${lastAct ? Date.parse(lastAct).toString(36) : ''}`;
	const x = `x=${restrictions.join('.')}`;
	const g = `g=${bitmask.toString(16)}`;
	const candidates = [
		...(collision
			? []
			: [['v=4', revision, policy, g, `o=${deltas.join('.')}`, x, time]]),
		['v=4', revision, policy, g, 'o=*', x, time],
		['v=4', revision, policy, g, 'o=*', 'x=*', time],
	].map((fields) => fields.join('&'));
	const fits = (c: string) =>
		utf8Encode(c).length <= RECORD_V4_COOKIE_MAX_BYTES;
	return (
		candidates.find(fits) ??
		['v=4', 'r=root', policy, 'g=0', 'o=*', 'x=*', 't='].join('&')
	);
};

export interface DecodedRecordV4Cookie {
	revision: string;
	policy: string;
	grantedPurposes: Purpose[];
	/** `null` when the writer gave up (`o=*`): every per-operation decision is unanswered. */
	deltas: Record<string, boolean> | null;
	/** `null` when the writer gave up (`x=*`): every optional operation reads as restricted. */
	restrictions: string[] | null;
	lastActAt: number | null;
}

/** Reads the compact cookie (SSR first paint). */
export const decodeRecordV4Cookie = function decodeRecordV4Cookie(
	value: string
): DecodedRecordV4Cookie | null {
	const params = new URLSearchParams(value);
	if (params.get('v') !== '4') {
		return null;
	}
	const mask = Number.parseInt(params.get('g') ?? '0', 16);
	const o = params.get('o') ?? '';
	const deltas: Record<string, boolean> | null = o === '*' ? null : {};
	if (deltas !== null) {
		for (const entry of o.split('.').filter(Boolean)) {
			deltas[entry.slice(0, 8)] = entry.slice(8) === '1';
		}
	}
	const t = params.get('t');
	return {
		deltas,
		grantedPurposes: PURPOSES.filter(
			// oxlint-disable-next-line no-bitwise
			(_, index) => (mask & (1 << index)) !== 0
		),
		lastActAt: t ? Number.parseInt(t, 36) : null,
		policy: params.get('p') ?? '',
		restrictions:
			params.get('x') === '*'
				? null
				: (params.get('x') ?? '').split('.').filter(Boolean),
		revision: params.get('r') ?? 'root',
	};
};

/** Short hash of a decision key, as the cookie writes it. */
export const decisionDeltaKey = (key: DecisionKey): string => hash8(key);
