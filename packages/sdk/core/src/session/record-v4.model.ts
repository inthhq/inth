/**
 * Record v4 (impl/sdk.md §3.8): current decisions plus hashes, keyed by
 * (target, purpose, separate activity, actor, scope) so nothing overwrites
 * another. localStorage holds the full JSON; the cookie a compact form SSR
 * reads, never over 1,024 bytes.
 */

import { sha256Hex, utf8Encode } from '@inth/policies/digest';
import type {
	Act,
	ActorInfo,
	Observed,
	SessionState,
} from '@inth/policies/state';
import type {
	Activity,
	OperationKey,
	Purpose,
	ResolvedPolicy,
} from '@inth/policies/types';
import { PURPOSES } from '@inth/policies/vocabulary';
import type { V3State } from '@inth/sdk-schema/v3';
import { isValidV3StateAdapters } from '@inth/sdk-schema/v3-wire';

import type { StoredKeptInit } from './kept-init';

export {
	RECORD_V4_KEY,
	resolveRecordKey,
	TEST_RECORD_V4_KEY,
} from '../libs/storage-keys';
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
	optedBackInAt?: string;
	absentSinceOptBackIn?: boolean;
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
	server: V3State | null;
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
	 * Last `/init` answer kept once the visitor has a stored choice (D7).
	 * Stored in localStorage only; never written to the cookie.
	 */
	keptInit?: StoredKeptInit;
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
	observed: Observed;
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

/** Whether `value` is a schema-3 `Observed` `{ revisions: { device, 'known-person' }, pending: string[] }`. */
export const isValidObserved = function isValidObserved(
	value: unknown
): value is Observed {
	if (typeof value !== 'object' || value === null) {
		return false;
	}
	const { revisions, pending } = value as Partial<Observed>;
	if (
		typeof revisions !== 'object' ||
		revisions === null ||
		typeof revisions.device !== 'string' ||
		typeof revisions['known-person'] !== 'string' ||
		!Array.isArray(pending)
	) {
		return false;
	}
	return pending.every((id) => typeof id === 'string' && id.length > 0);
};

const isValidStateRow = (row: unknown): boolean => {
	if (typeof row !== 'object' || row === null) {
		return false;
	}
	const { requestId, seq } = row as { requestId?: unknown; seq?: unknown };
	return (
		typeof requestId === 'string' &&
		requestId.length > 0 &&
		typeof seq === 'number' &&
		Number.isInteger(seq) &&
		seq >= 0
	);
};

const isValidPendingOptBackInRow = (row: unknown): boolean => {
	if (typeof row !== 'object' || row === null) {
		return false;
	}
	const { expiresAt, requestId, right, scope } = row as {
		expiresAt?: unknown;
		requestId?: unknown;
		right?: unknown;
		scope?: unknown;
	};
	return (
		typeof expiresAt === 'string' &&
		expiresAt.length > 0 &&
		typeof requestId === 'string' &&
		requestId.length > 0 &&
		typeof right === 'string' &&
		right.length > 0 &&
		(scope === 'device' || scope === 'known-person')
	);
};

const hasValidStoredState = (server: unknown): server is V3State => {
	if (typeof server !== 'object' || server === null) {
		return false;
	}
	const s = server as Partial<V3State>;
	const { revisions } = s;
	if (
		typeof revisions !== 'object' ||
		revisions === null ||
		typeof revisions.device !== 'string' ||
		typeof revisions['known-person'] !== 'string'
	) {
		return false;
	}
	for (const key of [
		'grants',
		'objections',
		'refusals',
		'rights',
		'signals',
	] as const) {
		const rows = s[key];
		if (!Array.isArray(rows) || !rows.every(isValidStateRow)) {
			return false;
		}
	}
	if (
		!Array.isArray(s.pendingOptBackIns) ||
		!s.pendingOptBackIns.every(isValidPendingOptBackInRow)
	) {
		return false;
	}
	if (s.adapters !== undefined && !isValidV3StateAdapters(s.adapters)) {
		return false;
	}
	return true;
};

/** Records decoded by {@link decodeRecordV4} whose stored `server` was discarded. */
const discardedServers = new WeakSet<StoredStateV4>();

/** Whether {@link decodeRecordV4} discarded a stored server state on `record`. */
export const hadDiscardedServer = (record: StoredStateV4): boolean =>
	discardedServers.has(record);

const LEGACY_MEASUREMENT_PURPOSE = 'measurement';
const LEGACY_MEASUREMENT_OPERATION = 'purpose:measurement';

const normalizeLegacyOperation = (value: string): string =>
	value === LEGACY_MEASUREMENT_OPERATION ? 'purpose:analytics' : value;

const normalizeLegacyPurpose = (value: string): string =>
	value === LEGACY_MEASUREMENT_PURPOSE ? 'analytics' : value;

const normalizeLegacyDecisionKey = (key: DecisionKey): DecisionKey => {
	const parts = key.split('|');
	if (parts.length < 2) {
		return key;
	}
	const target = normalizeLegacyOperation(parts[0] ?? '');
	const purpose = normalizeLegacyPurpose(parts[1] ?? '');
	if (target === parts[0] && purpose === parts[1]) {
		return key;
	}
	return [target, purpose, ...parts.slice(2)].join('|');
};

const normalizeLegacyDecisions = (
	decisions: Record<DecisionKey, StoredDecision>
): Record<DecisionKey, StoredDecision> => {
	const entries = Object.entries(decisions);
	if (
		!entries.some(
			([key]) =>
				key.includes(LEGACY_MEASUREMENT_OPERATION) ||
				key.includes(`|${LEGACY_MEASUREMENT_PURPOSE}|`)
		)
	) {
		return decisions;
	}
	const out: Record<DecisionKey, StoredDecision> = {};
	for (const [key, decision] of entries) {
		const normalized = normalizeLegacyDecisionKey(key);
		if (normalized === key || !Object.hasOwn(out, normalized)) {
			out[normalized] = decision;
		}
	}
	return out;
};

const normalizeLegacyServerSignalRow = (
	row: V3State['signals'][number]
): V3State['signals'][number] => {
	const raw = row as Omit<V3State['signals'][number], 'status'> & {
		liftedAt?: string | null;
		liftedRevision?: string | null;
		status?: string;
	};
	const hasLegacy =
		Object.hasOwn(raw, 'liftedAt') ||
		Object.hasOwn(raw, 'liftedRevision') ||
		raw.status === 'lifted';
	if (!hasLegacy) {
		return row;
	}
	const { liftedAt, liftedRevision, ...rest } = raw;
	return {
		...rest,
		optedBackInAt:
			rest.optedBackInAt === undefined
				? (liftedAt ?? null)
				: rest.optedBackInAt,
		optedBackInRevision:
			rest.optedBackInRevision === undefined
				? (liftedRevision ?? null)
				: rest.optedBackInRevision,
		status: (raw.status === 'lifted'
			? 'opted-back-in'
			: raw.status) as V3State['signals'][number]['status'],
	};
};

const normalizeLegacyPendingOptBackIns = (server: unknown): unknown => {
	if (typeof server !== 'object' || server === null) {
		return server;
	}
	const raw = server as Record<string, unknown>;
	const hasLegacyPendingLifts =
		Object.hasOwn(raw, 'pendingLifts') || raw.pendingOptBackIns === undefined;
	if (!hasLegacyPendingLifts) {
		return server;
	}
	const { pendingLifts, ...rest } = raw;
	return {
		...rest,
		pendingOptBackIns:
			rest.pendingOptBackIns ??
			(Array.isArray(pendingLifts) ? pendingLifts : []),
	};
};

const normalizeLegacyServerState = (server: V3State): V3State => {
	const hasLegacyGrantOrRefusal = (
		rows: readonly { operation: string; purpose: string }[]
	) =>
		rows.some(
			(row) =>
				row.operation === LEGACY_MEASUREMENT_OPERATION ||
				row.purpose === LEGACY_MEASUREMENT_PURPOSE
		);
	const hasLegacyObjection = server.objections.some(
		(row) => row.target === LEGACY_MEASUREMENT_OPERATION
	);
	const hasLegacySignal = server.signals.some((row) => {
		const raw = row as unknown as Record<string, unknown>;
		return (
			Object.hasOwn(raw, 'liftedAt') ||
			Object.hasOwn(raw, 'liftedRevision') ||
			raw.status === 'lifted'
		);
	});
	if (
		!hasLegacyGrantOrRefusal(server.grants) &&
		!hasLegacyGrantOrRefusal(server.refusals) &&
		!hasLegacyObjection &&
		!hasLegacySignal
	) {
		return server;
	}
	return {
		...server,
		grants: server.grants.map((grant) => ({
			...grant,
			operation: normalizeLegacyOperation(grant.operation),
			purpose: normalizeLegacyPurpose(grant.purpose) as Purpose,
		})),
		objections: server.objections.map((objection) => ({
			...objection,
			target: normalizeLegacyOperation(objection.target),
		})),
		refusals: server.refusals.map((refusal) => ({
			...refusal,
			operation: normalizeLegacyOperation(refusal.operation),
			purpose: normalizeLegacyPurpose(refusal.purpose) as Purpose,
		})),
		signals: server.signals.map(normalizeLegacyServerSignalRow),
	};
};

const normalizeLegacyActTarget = (target: unknown): unknown => {
	if (typeof target === 'string') {
		return normalizeLegacyOperation(target);
	}
	if (target === null || typeof target !== 'object' || Array.isArray(target)) {
		return target;
	}
	const record = target as Record<string, unknown>;
	const { operation, purpose, purposes } = record;
	const hasLegacyPurposes =
		Array.isArray(purposes) && purposes.includes(LEGACY_MEASUREMENT_PURPOSE);
	if (
		operation !== LEGACY_MEASUREMENT_OPERATION &&
		purpose !== LEGACY_MEASUREMENT_PURPOSE &&
		!hasLegacyPurposes
	) {
		return target;
	}
	const next: Record<string, unknown> = { ...record };
	if (typeof operation === 'string') {
		next.operation = normalizeLegacyOperation(operation);
	}
	if (typeof purpose === 'string') {
		next.purpose = normalizeLegacyPurpose(purpose);
	}
	if (hasLegacyPurposes) {
		next.purposes = [
			...new Set(
				(purposes as unknown[]).map((entry) =>
					typeof entry === 'string' ? normalizeLegacyPurpose(entry) : entry
				)
			),
		];
	}
	return next;
};

const normalizeLegacyImportedAct = (act: Act): Act => {
	const raw = act as unknown as Record<string, unknown>;
	const { action, operation, purpose, target } = raw;
	const nextTarget = normalizeLegacyActTarget(target);
	if (
		action !== 'lift' &&
		nextTarget === target &&
		purpose !== LEGACY_MEASUREMENT_PURPOSE &&
		operation !== LEGACY_MEASUREMENT_OPERATION
	) {
		return act;
	}
	const next: Record<string, unknown> = { ...raw };
	if (action === 'lift') {
		next.action = 'opt-back-in';
	}
	if (nextTarget !== target) {
		next.target = nextTarget;
	}
	if (typeof purpose === 'string') {
		next.purpose = normalizeLegacyPurpose(purpose);
	}
	if (typeof operation === 'string') {
		next.operation = normalizeLegacyOperation(operation);
	}
	return next as unknown as Act;
};

const normalizeLegacySignalsRecord = (
	signals: StoredStateV4['signals']
): StoredStateV4['signals'] => {
	if (!signals || typeof signals !== 'object') {
		return signals;
	}
	let changed = false;
	const out: Record<string, StoredSignal> = {};
	for (const [key, entry] of Object.entries(signals)) {
		const raw = entry as StoredSignal & {
			absentSinceLift?: boolean;
			liftedAt?: string;
		};
		if (
			Object.hasOwn(raw, 'liftedAt') ||
			Object.hasOwn(raw, 'absentSinceLift')
		) {
			changed = true;
			const { absentSinceLift, liftedAt, ...rest } = raw;
			const normalized: StoredSignal = { ...rest };
			if (normalized.optedBackInAt === undefined && liftedAt !== undefined) {
				normalized.optedBackInAt = liftedAt;
			}
			if (
				normalized.absentSinceOptBackIn === undefined &&
				absentSinceLift !== undefined
			) {
				normalized.absentSinceOptBackIn = absentSinceLift;
			}
			out[key] = normalized;
		} else {
			out[key] = entry;
		}
	}
	return changed ? out : signals;
};

/**
 * Reads the localStorage JSON; `null` when absent or not a v4 record.
 * Safely migrates or discards pre-schema-3 nested shapes: a stored `server`
 * lacking per-scope `revisions` or row `seq`/`requestId` is discarded (so
 * `start()` fetches fresh state for a stored subject), non-cancelled stored
 * lifts lacking `observed` are dropped, and imported migration acts with an
 * older `observed` shape are normalized to root and lose any adapter data.
 */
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
		const merged = { ...emptyRecordV4(), ...value } as StoredStateV4;
		merged.decisions = normalizeLegacyDecisions(merged.decisions);
		merged.signals = normalizeLegacySignalsRecord(merged.signals);
		if (merged.server !== null) {
			const normalizedServer = normalizeLegacyPendingOptBackIns(merged.server);
			if (hasValidStoredState(normalizedServer)) {
				merged.server = normalizeLegacyServerState(normalizedServer);
			} else {
				merged.server = null;
				merged.stateGen = 0;
				discardedServers.add(merged);
			}
		}
		if (merged.lifts !== undefined) {
			const cleanLifts: Record<string, StoredLift | CancelledLift> = {};
			for (const [k, entry] of Object.entries(merged.lifts)) {
				if (entry.cancelled === true || isValidObserved(entry.observed)) {
					cleanLifts[k] = entry;
				}
			}
			merged.lifts = cleanLifts;
		}
		if (Array.isArray(merged.imported)) {
			// A migration act never carries an adapter record: whatever is
			// stored under that name is not the session's.
			merged.imported = merged.imported.map((stored) => {
				const act = normalizeLegacyImportedAct({ ...stored });
				delete act.adapters;
				return isValidObserved(act.observed)
					? act
					: {
							...act,
							observed: {
								pending: [],
								revisions: { device: 'root', 'known-person': 'root' },
							},
						};
			});
		}
		return merged;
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
): [DecisionKey, StoredDecision][] {
	const confirmed = new Set(
		(record.server?.grants ?? [])
			.filter((g) => g.legacy)
			.map((g) => g.requestId)
	);
	return Object.entries(record.decisions).filter(
		([, d]) => d.status !== 'legacy' || confirmed.has(d.requestId)
	);
};

const earliestGrantTime = (
	decisions: readonly [DecisionKey, StoredDecision][],
	lastActMs: number | null
): string | null => {
	if (lastActMs === null || !Number.isFinite(lastActMs)) {
		return null;
	}
	let earliest: number | null = null;
	for (const [, d] of decisions) {
		if (!d.value) {
			continue;
		}
		const atMs = Date.parse(d.at);
		if (Number.isFinite(atMs) && (earliest === null || atMs < earliest)) {
			earliest = atMs;
		}
	}
	return earliest !== null && earliest < lastActMs
		? `e=${earliest.toString(36)}`
		: null;
};

const latestActMs = (record: StoredStateV4): number | null => {
	let latest = '';
	for (const d of Object.values(record.decisions)) {
		if (d.at > latest) {
			latest = d.at;
		}
	}
	if (!latest) {
		return null;
	}
	const ms = Date.parse(latest);
	return Number.isFinite(ms) ? ms : null;
};

/**
 * The compact cookie: `v=4&r=&p=&g=&o=&x=&t=[&e=][&s=]`. A granted
 * purpose-level subject/device decision is a bitmask bit; every other
 * decision, refused purposes included, is a delta (8 hex of
 * `sha256(DecisionKey)` plus `1`/`0`). `e` carries the earliest grant
 * timestamp when it predates `t`, so SSR never extends an older grant's
 * `consentMax` window past its original timestamp. `s` carries the subject ID
 * when present. The written value never exceeds 1,024 bytes: over budget, or on
 * a hash collision, it writes `o=*` (every per-operation decision unanswered,
 * closed); if the restriction list still doesn't fit it writes `x=*` (SSR
 * treats every optional operation as restricted), then drops `s`, and last of
 * all drops the purpose bits too. Each step only closes more.
 */
export const encodeRecordV4Cookie = function encodeRecordV4Cookie(
	record: StoredStateV4,
	state: SessionState
): string {
	const decisions = cookieDecisions(record);
	const granted = new Set(
		decisions.filter(([, d]) => d.value).map(([key]) => key)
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
	for (const [key, d] of decisions.sort(([a], [b]) => (a < b ? -1 : 1))) {
		if (d.value && implied.has(key)) {
			continue;
		}
		const short = hash8(key);
		if (seen.has(short)) {
			collision = true;
		}
		seen.add(short);
		deltas.push(`${short}${d.value ? '1' : '0'}`);
	}
	const restrictions = [
		...state.rights.map((r) => `right:${r.right}|${r.scope}`),
		...state.objections.map((o) => `object:${o.operation}|${o.scope}`),
		...state.signals
			.filter((s) => s.optedBackInAt === undefined)
			.map((s) => `signal:${s.activity}|${s.right}|${s.scope}`),
	]
		.map(hash8)
		.sort();
	const lastActMs = latestActMs(record);
	const policyHash = (record.context?.policy ?? '').split(':')[1] ?? '';
	const revision = `r=${encodeURIComponent(record.revision)}`;
	const policy = `p=${policyHash.slice(0, 16)}`;
	const time = `t=${lastActMs === null ? '' : lastActMs.toString(36)}`;
	const earliest = earliestGrantTime(decisions, lastActMs);
	const x = `x=${restrictions.join('.')}`;
	const g = `g=${bitmask.toString(16)}`;
	const subjectId = record.subject?.subjectId;
	const subject =
		typeof subjectId === 'string' && subjectId.length > 0
			? `s=${encodeURIComponent(subjectId)}`
			: null;
	const withSubject = (fields: string[]): string[] =>
		subject === null ? fields : [...fields, subject];
	const primaryFields = [
		'v=4',
		revision,
		policy,
		g,
		`o=${deltas.join('.')}`,
		x,
		time,
		...(earliest === null ? [] : [earliest]),
	];
	const candidates = [
		...(collision ? [] : [withSubject(primaryFields)]),
		withSubject(['v=4', revision, policy, g, 'o=*', x, time]),
		withSubject(['v=4', revision, policy, g, 'o=*', 'x=*', time]),
		...(subject === null
			? []
			: [['v=4', revision, policy, g, 'o=*', 'x=*', time]]),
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
	/** Earliest active grant timestamp in `e=`, when older than `lastActAt`. */
	earliestGrantAt?: number;
	/** Subject ID carried in `s=`, when present. */
	subjectId?: string;
}

const REQUIRED_COOKIE_FIELDS: readonly string[] = [
	'v',
	'r',
	'p',
	'g',
	'o',
	'x',
	't',
];
const OPTIONAL_COOKIE_FIELDS: readonly string[] = ['e', 's'];
const POLICY_FIELD = /^[0-9a-f]{0,16}$/u;
const MASK_FIELD = /^(?:0|[1-9a-f][0-9a-f]*)$/u;
const DELTAS_FIELD = /^[0-9a-f]{8}[01](?:\.[0-9a-f]{8}[01])*$/u;
const CODES_FIELD = /^[0-9a-f]{8}(?:\.[0-9a-f]{8})*$/u;
const TIME_FIELD = /^[0-9a-z]{1,11}$/u;
const MAX_INSTANT_MS = 8.64e15;

/** The cookie's fields, each required field once and optional fields at most once, or `null`. */
const cookieFields = function cookieFields(
	value: string
): Map<string, string> | null {
	const fields = new Map<string, string>();
	for (const part of value.split('&')) {
		const index = part.indexOf('=');
		const name = part.slice(0, index);
		if (
			index < 1 ||
			fields.has(name) ||
			(!REQUIRED_COOKIE_FIELDS.includes(name) &&
				!OPTIONAL_COOKIE_FIELDS.includes(name))
		) {
			return null;
		}
		fields.set(name, part.slice(index + 1));
	}
	return REQUIRED_COOKIE_FIELDS.every((name) => fields.has(name))
		? fields
		: null;
};

/** The `o` field: `null` for `o=*`, `undefined` when malformed or a delta repeats. */
const cookieDeltas = function cookieDeltas(
	o: string
): Record<string, boolean> | null | undefined {
	if (o === '*') {
		return null;
	}
	if (o !== '' && !DELTAS_FIELD.test(o)) {
		return undefined;
	}
	const deltas: Record<string, boolean> = {};
	for (const entry of o.split('.').filter(Boolean)) {
		const short = entry.slice(0, 8);
		if (short in deltas) {
			return undefined;
		}
		deltas[short] = entry.slice(8) === '1';
	}
	return deltas;
};

/** The `t` field: `null` when empty, `undefined` when not an instant. */
const cookieTime = function cookieTime(t: string): number | null | undefined {
	if (t === '') {
		return null;
	}
	const ms = Number.parseInt(t, 36);
	return TIME_FIELD.test(t) && ms <= MAX_INSTANT_MS ? ms : undefined;
};

const decodedRevision = function decodedRevision(raw: string): string | null {
	try {
		return decodeURIComponent(raw) || null;
	} catch {
		return null;
	}
};

const cookieEarliestGrant = (
	fields: Map<string, string>,
	lastActAt: number | null | undefined
): number | null | undefined => {
	if (!fields.has('e')) {
		return undefined;
	}
	const parsed = cookieTime(fields.get('e') ?? '');
	if (
		typeof parsed !== 'number' ||
		typeof lastActAt !== 'number' ||
		parsed > lastActAt
	) {
		return null;
	}
	return parsed;
};

/**
 * Reads the compact cookie (SSR first paint). Anything the writer could not
 * have written is `null`: over the byte budget, a missing, unknown or
 * repeated field, a partial number, a delta named twice, or a time outside
 * the instant range. Never throws.
 */
export const decodeRecordV4Cookie = function decodeRecordV4Cookie(
	value: string
): DecodedRecordV4Cookie | null {
	if (new TextEncoder().encode(value).length > RECORD_V4_COOKIE_MAX_BYTES) {
		return null;
	}
	const fields = cookieFields(value);
	const field = (name: string): string => fields?.get(name) ?? '';
	if (
		fields === null ||
		field('v') !== '4' ||
		!POLICY_FIELD.test(field('p')) ||
		!MASK_FIELD.test(field('g'))
	) {
		return null;
	}
	const mask = Number.parseInt(field('g'), 16);
	const revision = decodedRevision(field('r'));
	// oxlint-disable-next-line no-bitwise
	if (revision === null || mask >= 1 << PURPOSES.length) {
		return null;
	}
	const deltas = cookieDeltas(field('o'));
	const x = field('x');
	const lastActAt = cookieTime(field('t'));
	const earliestGrantAt = cookieEarliestGrant(fields, lastActAt);
	const subjectId = fields.has('s') ? decodedRevision(field('s')) : undefined;
	if (
		deltas === undefined ||
		lastActAt === undefined ||
		earliestGrantAt === null ||
		subjectId === null ||
		(x !== '*' && x !== '' && !CODES_FIELD.test(x))
	) {
		return null;
	}
	return {
		deltas,
		...(earliestGrantAt !== undefined && { earliestGrantAt }),
		grantedPurposes: PURPOSES.filter(
			// oxlint-disable-next-line no-bitwise
			(_, index) => (mask & (1 << index)) !== 0
		),
		lastActAt,
		policy: field('p'),
		restrictions: x === '*' ? null : x.split('.').filter(Boolean),
		revision,
		...(subjectId !== undefined && { subjectId }),
	};
};

/** Short hash of a decision key, as the cookie writes it. */
export const decisionDeltaKey = (key: DecisionKey): string => hash8(key);

/** What a record v4 cookie says before a policy interprets its codes. */
export type CookieRead =
	| { kind: 'absent' }
	| { kind: 'malformed' }
	| { kind: 'read'; cookie: DecodedRecordV4Cookie };

/**
 * Reads a record v4 cookie value, unwrapping one URI-encoding layer as the
 * browser's cookie reader does. Never throws.
 */
export const readRecordV4Cookie = function readRecordV4Cookie(
	raw: string | null
): CookieRead {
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

/** One restriction a record v4 cookie's `x=` field can name. */
export type CookieRestriction =
	| { kind: 'right'; right: string; scope: DecisionScope }
	| { kind: 'object'; operation: OperationKey; scope: DecisionScope }
	| {
			kind: 'signal';
			activity: Activity;
			right: string;
			scope: DecisionScope;
	  };

/**
 * Every restriction code a policy's rights, objections and signal bindings
 * can write, by short hash. Codes sharing a hash all apply.
 */
export const restrictionCodes = function restrictionCodes(
	policy: Pick<ResolvedPolicy, 'operations' | 'rights' | 'signals'>
): Map<string, CookieRestriction[]> {
	const codes = new Map<string, CookieRestriction[]>();
	const add = (code: string, restriction: CookieRestriction) => {
		const short = decisionDeltaKey(code);
		codes.set(short, [...(codes.get(short) ?? []), restriction]);
	};
	for (const scope of ['device', 'known-person'] as const) {
		for (const right of policy.rights) {
			add(`right:${right.id}|${scope}`, {
				kind: 'right',
				right: right.id,
				scope,
			});
		}
		for (const op of policy.operations) {
			add(`object:${op.key}|${scope}`, {
				kind: 'object',
				operation: op.key,
				scope,
			});
		}
		for (const binding of policy.signals) {
			add(`signal:${binding.activity}|${binding.right}|${scope}`, {
				activity: binding.activity,
				kind: 'signal',
				right: binding.right,
				scope,
			});
		}
	}
	return codes;
};

/**
 * The restrictions a decoded cookie's `x=` field names, or every restriction
 * the policy can name when the cookie is malformed, overflowed (`x=*`), or
 * carries an unknown code.
 */
export const cookieRestrictions = function cookieRestrictions(
	cookie: DecodedRecordV4Cookie | null,
	policy: Pick<ResolvedPolicy, 'operations' | 'rights' | 'signals'>
): CookieRestriction[] {
	// Only an explicit empty list means no restrictions. Unknown means all.
	if (cookie?.restrictions?.length === 0) {
		return [];
	}
	const codes = restrictionCodes(policy);
	const named = cookie?.restrictions?.map((code) => codes.get(code)) ?? null;
	return named === null || named.some((r) => r === undefined)
		? [...codes.values()].flat()
		: (named as CookieRestriction[][]).flat();
};
