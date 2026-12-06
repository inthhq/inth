/**
 * state(events, signals, at) (spec §3, §10.6, §10.7). Pure functions over
 * an act list; the server is authoritative and the client mirrors it.
 *
 * - Restrictive acts (refuse, withdraw, object, opt-out, limit, signal)
 *   apply at once, verified or not.
 * - Expanding acts (grant, lift) apply only when verified, by an eligible
 *   actor, with no covering restriction newer than the expected revision.
 * - Every act is logged; `effective` says whether it changed state.
 */

import { addExact, compareToExact, pickExact } from './internal/calendar';
import { compareStrings } from './internal/order';
import { compareInstants } from './period';
import type {
	Activity,
	AdapterKind,
	Hash,
	Id,
	Instant,
	OperationKey,
	Period,
	Purpose,
	ResolvedSettings,
	ResolvedPolicy,
} from './types';
import { syntheticKey } from './vocabulary';

export type Scope = 'device' | 'known-person';
export type Action =
	| 'grant'
	| 'refuse'
	| 'withdraw'
	| 'object'
	| 'opt-out'
	| 'limit'
	| 'opt-back-in'
	| 'acknowledge'
	| 'dismiss'
	| 'signal'
	| 'respond';

export type CommandTarget =
	| { kind: 'operations'; operations: readonly OperationKey[] }
	| { kind: 'purposes'; purposes: readonly Purpose[] }
	/** A separate grant or refusal names operation, purpose and activity (D23). */
	| {
			kind: 'separate';
			operation: OperationKey;
			purpose: Purpose;
			activity: Activity;
	  }
	| { kind: 'right'; right: Id }
	| { kind: 'notice'; notice: Id; version: Hash }
	| { kind: 'prompt' }
	| {
			kind: 'signal';
			signal: 'gpc';
			bindings: readonly { activity: Activity; right: Id }[];
	  };

export interface ActorInfo {
	type: 'subject' | 'guardian' | 'agent' | 'business' | 'operator' | 'system';
	preparedBy?: 'agent';
	confirmedBy?: 'subject' | 'guardian';
	authorization?: {
		kind: 'signed-permission' | 'guardian' | 'account';
		ref: string;
	};
}

export interface Observed {
	/**
	 * Per scope: the last revision the server confirmed, in the state the view
	 * was built from. `'root'` when the server confirmed nothing for that
	 * scope, which includes `'known-person'` for a session that has not signed
	 * in. Never a revision the client assigned to an unsent act.
	 */
	revisions: Readonly<Record<Scope, string>>;
	/**
	 * `requestId`s of effective restrictive acts applied on top of `revisions`
	 * in the mirror the view was built from. Includes open acts from any tab
	 * sharing this browser's queue and acts already acknowledged whose server
	 * state has not reached this tab yet; never an act of the same save.
	 */
	pending: readonly string[];
}

/** One adapter record carried on an act (plain strings, uncapped here). */
export interface ActAdapterRecord {
	kind: AdapterKind;
	version: string;
	nativeInput: string | null;
	output: string;
}

/** One adapter record held in session state for a scope and kind. */
export interface StoredAdapterRecord {
	version: string;
	nativeInput: string | null;
	output: string;
	requestId: string;
	seq: number;
}

/** One act as recorded (spec §6 `EventBase`, the fields state reads). */
export interface Act {
	requestId: string;
	/** Defaults to `${requestId}#${step}`; two lift steps share a requestId. */
	idempotencyKey?: string;
	action: Action;
	target: CommandTarget;
	scope: Scope;
	/** A revision, or `pending:${requestId}` (§10.6). */
	expectedRevision: string;
	/**
	 * What the act's view was built from: the last server-confirmed revision
	 * per scope and the requestIds of effective restrictive acts applied on
	 * top of it in that view (from any tab sharing this browser's queue, or
	 * acknowledged acts whose state has not reached this tab yet; never an act
	 * of the same save). Every act built from one view carries the same
	 * `observed`.
	 */
	observed: Observed;
	actor: ActorInfo;
	verification: 'verified' | 'mismatch' | 'legacy' | 'unverifiable';
	source?:
		| 'banner'
		| 'dialog'
		| 'widget'
		| 'custom-ui'
		| 'agent-tool'
		| 'api'
		| 'migration'
		| 'signal';
	step?: 1 | 2;
	occurredAt: Instant;
	/**
	 * Signals observed when the act was built (§10.6); absence of 'gpc' is an
	 * observation, counted against a lift only when the act was built after it.
	 */
	observedSignals?: readonly 'gpc'[];
	/** Adapter records carried with the act (e.g. TC / AC strings). */
	adapters?: readonly ActAdapterRecord[];
}

export type GrantBy = 'subject' | 'guardian' | 'agent';

export interface Grant {
	/** Operation key, or `purpose:${q}` for a purpose grant. */
	target: OperationKey;
	/** Set on a separate grant, with `activity`. */
	purpose?: Purpose;
	activity?: Activity;
	by: GrantBy;
	scope: Scope;
	at: Instant;
	seq: number;
	requestId: string;
	/** Imported legacy grant (§10.6). */
	legacy?: true;
}

export interface Refusal {
	target: OperationKey;
	purpose?: Purpose;
	activity?: Activity;
	scope: Scope;
	at: Instant;
	seq: number;
	requestId: string;
	/** A migrated vendor denial (D11). */
	migrated?: true;
}

export interface RightRestriction {
	kind: 'opt-out' | 'limit';
	right: Id;
	scope: Scope;
	at: Instant;
	seq: number;
	requestId: string;
}

export interface Objection {
	/** Operation key; `purpose:${q}` for an objection to a purpose. */
	operation: OperationKey;
	scope: Scope;
	at: Instant;
	seq: number;
	requestId: string;
}

export interface SignalRestriction {
	signal: 'gpc';
	activity: Activity;
	right: Id;
	scope: Scope;
	firstSeenAt: Instant;
	seq: number;
	requestId: string;
	optedBackInAt?: Instant;
	/** The lift's resulting revision; absence counts only from acts built at or after it. */
	optedBackInRevision?: string;
	/** Observed absent after the lift (the binding is clear), so a re-assertion applies again. */
	absentAfterOptBackIn?: boolean;
}

export interface PendingOptBackIn {
	right: Id;
	scope: Scope;
	requestId: string;
	/** Step 1's receipt time (`TransitionContext.recordedAt`, else `occurredAt`). */
	at: Instant;
	/** Step 1's resulting revision: the revision step 2 must expect (§10.12). */
	resultingRevision: string;
	/** The revision step 1 expected, resolved when it applied (§10.6 `pending:`). */
	expectedSeq: number | null;
	/** The server-confirmed revisions step 1 observed per scope, resolved when it applied. */
	observedSeq: Readonly<Record<Scope, number | null>>;
	/** Request ids of unconfirmed queued acts step 1's view had already applied. */
	observedPending: readonly string[];
	actor: ActorInfo['type'];
	/** The authenticated authority of step 1 (`kind:ref`), or null without one. */
	authority: string | null;
}

export type IneffectiveReason =
	| 'duplicate'
	| 'unverified'
	| 'actor-ineligible'
	| 'needs-person'
	| 'needs-guardian'
	| 'needs-authority'
	| 'revision-conflict'
	| 'already-active'
	| 'step-mismatch'
	| 'step-expired'
	| 'nothing-to-opt-back-in'
	/** An agent opt-out lacking required signed permission: device only (§10.7). */
	| 'needs-signed-permission';

export interface LogEntry {
	requestId: string;
	action: Action;
	effective: boolean;
	reason?: IneffectiveReason;
	resultingRevision: string;
}

export interface SessionState {
	/** Global act sequence; a scope's revision is `r${seq}` of its last change. */
	seq: number;
	revisions: Readonly<Record<Scope, string>>;
	/** requestId of the latest applied act per scope (for `pending:`). */
	lastApplied: Readonly<
		Record<Scope, { requestId: string; revision: string } | null>
	>;
	seen: readonly string[];
	grants: readonly Grant[];
	refusals: readonly Refusal[];
	rights: readonly RightRestriction[];
	objections: readonly Objection[];
	signals: readonly SignalRestriction[];
	pendingOptBackIns: readonly PendingOptBackIn[];
	/**
	 * Restrictions a later expanding act cleared. They no longer close a gate
	 * but still count in the revision check of every expanding act, so an act
	 * built before them never applies (§3, §10.6).
	 */
	cleared: Readonly<{
		refusals: readonly Refusal[];
		objections: readonly Objection[];
		rights: readonly RightRestriction[];
	}>;
	acknowledgements: readonly {
		notice: Id;
		version: Hash;
		scope: Scope;
		at: Instant;
	}[];
	/** Latest stored adapter record per scope and kind; never read by `gate` or `envelope`. */
	adapters: Readonly<
		Record<Scope, Readonly<Partial<Record<AdapterKind, StoredAdapterRecord>>>>
	>;
	log: readonly LogEntry[];
}

export interface TransitionContext {
	policy: ResolvedPolicy;
	/**
	 * The server's own observation at receipt (`Sec-GPC`) for the batch. It
	 * counts only for present bindings: when an act's absence clears a lifted
	 * binding, a receipt-time GPC presence re-applies it at once (api.md §4.8).
	 */
	receipt?: { gpc: boolean };
	/**
	 * The server's receipt time for the batch (`recordedAt`). A two-step
	 * lift's 15-minute window runs on it (api.md §4.6: `expires_at =
	 * recordedAt + 15 min`), never on the client's `occurredAt`; the client
	 * mirror, which has no receipt time, falls back to `occurredAt`.
	 */
	recordedAt?: Instant;
}

export const ROOT_REVISION = 'root';
const TWO_STEP_WINDOW: Period = 'PT15M';

export const initialState = function initialState(): SessionState {
	return {
		acknowledgements: [],
		adapters: { device: {}, 'known-person': {} },
		cleared: { objections: [], refusals: [], rights: [] },
		grants: [],
		lastApplied: { device: null, 'known-person': null },
		log: [],
		objections: [],
		pendingOptBackIns: [],
		refusals: [],
		revisions: { device: ROOT_REVISION, 'known-person': ROOT_REVISION },
		rights: [],
		seen: [],
		seq: 0,
		signals: [],
	};
};

export const classifyAction = function classifyAction(
	action: Action
): 'restrictive' | 'expanding' | 'neutral' {
	switch (action) {
		case 'grant':
		case 'opt-back-in':
			return 'expanding';
		case 'refuse':
		case 'withdraw':
		case 'object':
		case 'opt-out':
		case 'limit':
		case 'signal':
			return 'restrictive';
		default:
			return 'neutral';
	}
};

const revisionSeq = (revision: string): number | null => {
	if (revision === ROOT_REVISION) {
		return 0;
	}
	const match = /^r(?<n>\d+)$/u.exec(revision);
	return match?.groups?.n === undefined ? null : Number(match.groups.n);
};

/** The sequence an act expects, or null when `pending:` doesn't name the latest act. */
const expectedSeq = function expectedSeq(
	state: SessionState,
	act: Act
): number | null {
	if (act.expectedRevision.startsWith('pending:')) {
		const requestId = act.expectedRevision.slice('pending:'.length);
		const last = state.lastApplied[act.scope];
		return last?.requestId === requestId ? revisionSeq(last.revision) : null;
	}
	return revisionSeq(act.expectedRevision);
};

/** Resolves an act's per-scope observed revisions; malformed ones read as null (never seen). */
const observedSeq = (
	observed: Observed
): Readonly<Record<Scope, number | null>> => ({
	device: revisionSeq(observed.revisions.device),
	'known-person': revisionSeq(observed.revisions['known-person']),
});

// ---------------------------------------------------------------------------
// Coverage of targets

interface Entities {
	operations: Set<OperationKey>;
	purposes: Set<Purpose>;
}

/**
 * Expands purposes to the operations that serve them (and their synthetic
 * operation). Operations are not widened to their purposes, so two
 * operations of one purpose never cover each other (§10.6).
 */
const entities = function entities(
	policy: ResolvedPolicy,
	operations: readonly OperationKey[],
	purposes: readonly Purpose[]
): Entities {
	const out: Entities = {
		operations: new Set(operations),
		purposes: new Set(purposes),
	};
	for (const op of policy.operations) {
		if (op.purposes.some((q) => purposes.includes(q))) {
			out.operations.add(op.key);
		}
	}
	for (const purpose of purposes) {
		out.operations.add(syntheticKey(purpose));
	}
	return out;
};

const keyEntities = function keyEntities(
	policy: ResolvedPolicy,
	key: OperationKey
): Entities {
	if (key.startsWith('purpose:')) {
		return entities(policy, [], [key.slice('purpose:'.length) as Purpose]);
	}
	return entities(policy, [key], []);
};

const overlap = (a: Entities, b: Entities): boolean =>
	[...a.operations].some((o) => b.operations.has(o)) ||
	[...a.purposes].some((q) => b.purposes.has(q));

/**
 * Whether a refusal or withdrawal of `restricted` covers a grant of
 * `expanding`, by the overlap `coveringRestrictions` applies to recorded
 * refusals (§10.6): both keys reach a common operation. A purpose key reaches
 * every operation that serves it. A session reads this to keep a save from
 * sending a grant its own refusals would make ineffective.
 */
export const restrictionCovers = function restrictionCovers(
	policy: ResolvedPolicy,
	restricted: OperationKey,
	expanding: OperationKey
): boolean {
	return overlap(
		keyEntities(policy, expanding),
		keyEntities(policy, restricted)
	);
};

const targetEntities = function targetEntities(
	policy: ResolvedPolicy,
	target: CommandTarget
): Entities {
	switch (target.kind) {
		case 'operations':
			return entities(policy, target.operations, []);
		case 'purposes':
			return entities(policy, [], target.purposes);
		case 'separate':
			return entities(policy, [target.operation], []);
		default:
			return { operations: new Set(), purposes: new Set() };
	}
};

/** The operations a right blocks; a signal binding only its activity's (D1). */
const rightTargets = function rightTargets(
	policy: ResolvedPolicy,
	right: Id,
	activity?: Activity
): Entities {
	const targets = (
		policy.rights.find((r) => r.id === right)?.targets ?? []
	).filter((t) => activity === undefined || t.activity === activity);
	return entities(
		policy,
		targets.map((t) => t.operation),
		[]
	);
};

/**
 * A restriction as an expanding act's checks read it. `id` names it across
 * revisions: the requestId of the act that recorded a refusal, objection or
 * right (the server's eventId once seeded from its state), and for a signal
 * its binding and when it was first seen.
 */
export interface Restriction {
	id: string;
	requestId: string;
	scope: Scope;
	seq: number;
	at: Instant;
}

const signalRestriction = (s: SignalRestriction): Restriction => ({
	at: s.firstSeenAt,
	id: `signal:${s.activity}|${s.right}|${s.scope}|${s.firstSeenAt}`,
	requestId: s.requestId,
	scope: s.scope,
	seq: s.seq,
});

const recorded = (r: Refusal | Objection | RightRestriction): Restriction => ({
	at: r.at,
	id: r.requestId,
	requestId: r.requestId,
	scope: r.scope,
	seq: r.seq,
});

/** Every restriction the state holds, cleared ones included: what a view showed (§3.4 rule 3). */
export const restrictionsOf = function restrictionsOf(
	state: SessionState
): Restriction[] {
	return [
		...[
			...state.refusals,
			...state.cleared.refusals,
			...state.objections,
			...state.cleared.objections,
			...state.rights,
			...state.cleared.rights,
		].map(recorded),
		...state.signals.map(signalRestriction),
	];
};

/**
 * The restrictions covering an expanding act's target (§3, §10.6). Lifted
 * signals and cleared rows still count: an act built before them is stale
 * whatever the current switch value.
 */
export const coveringRestrictions = function coveringRestrictions(
	state: SessionState,
	act: Act,
	policy: ResolvedPolicy
): Restriction[] {
	const { target } = act;
	const refusals = [...state.refusals, ...state.cleared.refusals];
	const objections = [...state.objections, ...state.cleared.objections];
	const rights = [...state.rights, ...state.cleared.rights];
	if (target.kind === 'right') {
		// A lift covers only that right's restrictions in its own scope (§3).
		return [
			...rights
				.filter((r) => r.right === target.right && r.scope === act.scope)
				.map(recorded),
			...state.signals
				.filter((s) => s.right === target.right && s.scope === act.scope)
				.map(signalRestriction),
		];
	}
	const mine = targetEntities(policy, target);
	const objected = objections
		.filter((o) => overlap(mine, keyEntities(policy, o.operation)))
		.map(recorded);
	if (act.action === 'opt-back-in') {
		return objected;
	}
	// A separate refusal covers only a grant of that exact constraint (D23).
	const sameSeparate = (r: Refusal): boolean =>
		target.kind === 'separate' &&
		target.operation === r.target &&
		target.purpose === r.purpose &&
		target.activity === r.activity;
	return [
		...refusals
			.filter((r) =>
				r.activity === undefined
					? overlap(mine, keyEntities(policy, r.target))
					: sameSeparate(r)
			)
			.map(recorded),
		...objected,
		...rights
			.filter((r) => overlap(mine, rightTargets(policy, r.right)))
			.map(recorded),
		...state.signals
			.filter((s) => overlap(mine, rightTargets(policy, s.right, s.activity)))
			.map(signalRestriction),
	];
};

// ---------------------------------------------------------------------------
// Transitions

export interface Transition {
	state: SessionState;
	effective: boolean;
	reason?: IneffectiveReason;
	/** Bindings a receipt-time GPC presence re-applied before the act (api.md §4.8). */
	receiptBindings?: readonly { activity: Activity; right: Id }[];
}

const actKey = (act: Act): string =>
	act.idempotencyKey ?? `${act.requestId}#${act.step ?? 0}`;

const sameRow = function sameRow(
	a: Readonly<Record<string, unknown>>,
	b: Readonly<Record<string, unknown>>
): boolean {
	const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
	for (const key of keys) {
		if (a[key] !== b[key]) {
			return false;
		}
	}
	return true;
};

const sameScopeRows = function sameScopeRows<T extends { scope: Scope }>(
	before: readonly T[],
	after: readonly T[],
	scope: Scope
): boolean {
	const prev = before.filter((row) => row.scope === scope);
	const next = after.filter((row) => row.scope === scope);
	if (prev.length !== next.length) {
		return false;
	}
	for (let i = 0; i < prev.length; i += 1) {
		if (
			!sameRow(
				prev[i] as Readonly<Record<string, unknown>>,
				next[i] as Readonly<Record<string, unknown>>
			)
		) {
			return false;
		}
	}
	return true;
};

/**
 * Whether `after` differs from `before` in any of `scope`'s grants,
 * refusals, objections, rights or signals, compared by row content.
 */
const scopeDecisionChanged = function scopeDecisionChanged(
	before: SessionState,
	after: SessionState,
	scope: Scope
): boolean {
	return (
		!sameScopeRows(before.grants, after.grants, scope) ||
		!sameScopeRows(before.refusals, after.refusals, scope) ||
		!sameScopeRows(before.objections, after.objections, scope) ||
		!sameScopeRows(before.rights, after.rights, scope) ||
		!sameScopeRows(before.signals, after.signals, scope)
	);
};

/**
 * Whether an earlier part of this act's command was refused. The parts of one
 * command share its request id; a resent part is a duplicate, not a refusal.
 */
const earlierPartRefused = (state: SessionState, act: Act): boolean =>
	state.log.some(
		(entry) =>
			entry.requestId === act.requestId &&
			!entry.effective &&
			entry.reason !== 'duplicate'
	);

const nextScopeAdapters = function nextScopeAdapters(
	current: Readonly<Partial<Record<AdapterKind, StoredAdapterRecord>>>,
	act: Act,
	appliedScope: Scope,
	seq: number,
	changed: boolean,
	wholeCommand: boolean
): Readonly<Partial<Record<AdapterKind, StoredAdapterRecord>>> {
	// Records describe the whole command in the scope it declared: they are
	// discarded when the act landed in another scope, or when an earlier part
	// of the command was refused
	const carried =
		appliedScope === act.scope && wholeCommand ? (act.adapters ?? []) : [];
	if (!changed && carried.length === 0) {
		return current;
	}
	const next: Partial<Record<AdapterKind, StoredAdapterRecord>> = changed
		? {}
		: { ...current };
	for (const record of carried) {
		next[record.kind] = {
			nativeInput: record.nativeInput,
			output: record.output,
			requestId: act.requestId,
			seq,
			version: record.version,
		};
	}
	return next;
};

const commit = function commit(
	state: SessionState,
	act: Act,
	next: Partial<SessionState>,
	scope: Scope
): Transition {
	const seq = state.seq + 1;
	const revision = `r${seq}`;
	const candidate: SessionState = { ...state, ...next };
	const changed = scopeDecisionChanged(state, candidate, scope);
	const scopeAdapters = nextScopeAdapters(
		state.adapters[scope],
		act,
		scope,
		seq,
		changed,
		!earlierPartRefused(state, act)
	);
	const adapters =
		scopeAdapters === state.adapters[scope]
			? state.adapters
			: { ...state.adapters, [scope]: scopeAdapters };
	return {
		effective: true,
		state: {
			...candidate,
			adapters,
			lastApplied: {
				...state.lastApplied,
				[scope]: { requestId: act.requestId, revision },
			},
			log: [
				...state.log,
				{
					action: act.action,
					effective: true,
					requestId: act.requestId,
					resultingRevision: revision,
				},
			],
			revisions: { ...state.revisions, [scope]: revision },
			seen: [...state.seen, actKey(act)],
			seq,
		},
	};
};

const reject = function reject(
	state: SessionState,
	act: Act,
	reason: IneffectiveReason
): Transition {
	return {
		effective: false,
		reason,
		state: {
			...state,
			log: [
				...state.log,
				{
					action: act.action,
					effective: false,
					reason,
					requestId: act.requestId,
					resultingRevision: state.revisions[act.scope],
				},
			],
			seen: reason === 'duplicate' ? state.seen : [...state.seen, actKey(act)],
		},
	};
};

/**
 * Account authority for a known-person change: an authorization, and for a
 * guardian a guardian authorization (§10.7, §10.12).
 */
const hasAccountAuthority = function hasAccountAuthority(act: Act): boolean {
	const { actor } = act;
	if (actor.authorization === undefined) {
		return false;
	}
	return actor.type !== 'guardian' || actor.authorization.kind === 'guardian';
};

/**
 * Known-person restrictive acts without account authority (an unverified
 * guardian's included) apply at device scope, decided before the state row
 * and revision are chosen (D17, §10.12).
 */
const effectiveScope = (act: Act): Scope =>
	act.scope === 'known-person' && !hasAccountAuthority(act)
		? 'device'
		: act.scope;

/**
 * §10.7: when the project requires signed permission, an agent opt-out or
 * limit of a right marked `agentPermissionMayBeRequired` without it still
 * applies to the device; its known-person effect is ineffective.
 */
const lacksSignedPermission = function lacksSignedPermission(
	act: Act,
	policy: ResolvedPolicy
): boolean {
	const { target } = act;
	if (
		act.actor.type !== 'agent' ||
		!policy.agentOptOutRequiresSignedPermission ||
		target.kind !== 'right' ||
		act.actor.authorization?.kind === 'signed-permission'
	) {
		return false;
	}
	return (
		policy.rights.find((r) => r.id === target.right)
			?.agentPermissionMayBeRequired === true
	);
};

/** D16, D17: who an expanding act counts as, or why it is ineffective. */
const grantor = function grantor(
	act: Act,
	settings: ResolvedSettings
): GrantBy | IneffectiveReason {
	const { actor } = act;
	if (act.scope === 'known-person' && actor.authorization === undefined) {
		return 'needs-authority';
	}
	switch (actor.type) {
		case 'subject':
			return 'subject';
		case 'guardian':
			return actor.authorization?.kind === 'guardian'
				? 'guardian'
				: 'needs-guardian';
		case 'agent':
			// An agent act meets only `person`, confirmed or not (§3); a guardian
			// confirms only when authenticated as one (§10.7).
			if (
				actor.confirmedBy === 'guardian' &&
				actor.authorization?.kind !== 'guardian'
			) {
				return 'needs-guardian';
			}
			return settings.agentsGrant === 'allowed' ||
				actor.confirmedBy !== undefined
				? 'agent'
				: 'needs-person';
		default:
			return 'actor-ineligible';
	}
};

/**
 * The revision an act was built at (§10.6): its `expectedRevision`, with a
 * `pending:<requestId>` read as the revision that act produced, so a later
 * rejected replay of the same request never moves it. Null when it names no
 * known revision.
 */
const builtAtSeq = function builtAtSeq(
	state: SessionState,
	act: Act
): number | null {
	if (act.expectedRevision.startsWith('pending:')) {
		const requestId = act.expectedRevision.slice('pending:'.length);
		for (let i = state.log.length - 1; i >= 0; i -= 1) {
			const entry = state.log[i];
			if (entry?.requestId === requestId && entry.effective) {
				return revisionSeq(entry.resultingRevision);
			}
		}
		return null;
	}
	return revisionSeq(act.expectedRevision);
};

/**
 * Folds an act's GPC absence: a lifted binding becomes clear only when the
 * act observed the lift's resulting revision in that signal's own scope,
 * never from an older queued act and never by `occurredAt` (§10.6). Returns
 * the bindings this absence cleared.
 */
const markAbsence = function markAbsence(
	state: SessionState,
	act: Act
): { state: SessionState; cleared: SignalRestriction[] } {
	if (
		act.observedSignals === undefined ||
		act.observedSignals.includes('gpc')
	) {
		return { cleared: [], state };
	}
	const built = builtAtSeq(state, act);
	const cleared: SignalRestriction[] = [];
	const signals = state.signals.map((s) => {
		if (s.optedBackInAt === undefined || s.absentAfterOptBackIn === true) {
			return s;
		}
		const seen =
			act.scope === s.scope
				? built
				: revisionSeq(act.observed.revisions[s.scope]);
		const lifted = revisionSeq(s.optedBackInRevision ?? ROOT_REVISION);
		if (seen === null || lifted === null || seen < lifted) {
			return s;
		}
		const next = { ...s, absentAfterOptBackIn: true };
		cleared.push(next);
		return next;
	});
	return cleared.length === 0
		? { cleared, state }
		: { cleared, state: { ...state, signals } };
};

/** Objection keys an act names: operations, or `purpose:${q}` per purpose. */
const objectionKeys = function objectionKeys(
	target: CommandTarget
): OperationKey[] {
	if (target.kind === 'operations') {
		return [...target.operations];
	}
	if (target.kind === 'purposes') {
		return target.purposes.map(syntheticKey);
	}
	return [];
};

/** The scope an opt-out or limit of a right is recorded in (§10.7, §10.12). */
const rightAppliedScope = function rightAppliedScope(
	act: Act,
	policy: ResolvedPolicy
): Scope {
	const scope = effectiveScope(act);
	return scope === 'known-person' && lacksSignedPermission(act, policy)
		? 'device'
		: scope;
};

/** An opt-out or limit of a right (§3 state, §10.7). */
const restrictRight = function restrictRight(
	state: SessionState,
	act: Act,
	policy: ResolvedPolicy,
	right: Id,
	pendingOptBackIns: readonly PendingOptBackIn[]
): Transition {
	const scope = effectiveScope(act);
	const deviceOnly = rightAppliedScope(act, policy) !== scope;
	const applied: Scope = deviceOnly ? 'device' : scope;
	const kind = act.action === 'limit' ? 'limit' : 'opt-out';
	const transition = commit(
		state,
		act,
		{
			pendingOptBackIns,
			rights: [
				...state.rights,
				{
					at: act.occurredAt,
					kind,
					requestId: act.requestId,
					right,
					scope: applied,
					seq: state.seq + 1,
				},
			],
		},
		applied
	);
	if (!deviceOnly) {
		return transition;
	}
	const log = [...transition.state.log];
	const last = log.pop();
	return {
		...transition,
		reason: 'needs-signed-permission',
		state: {
			...transition.state,
			log: last
				? [...log, { ...last, reason: 'needs-signed-permission' }]
				: log,
		},
	};
};

const applyRestrictive = function applyRestrictive(
	state: SessionState,
	act: Act,
	policy: ResolvedPolicy
): Transition {
	const scope = effectiveScope(act);
	const seq = state.seq + 1;
	const base = { at: act.occurredAt, requestId: act.requestId, scope, seq };
	const { target } = act;
	// A restrictive act on a right between two lift steps cancels step 1 in
	// each scope it covers: a device restriction does not restrict the
	// account, an account restriction restricts its devices (§10.7, api.md §4.5).
	const restricted = new Set<Id>();
	let restrictedScope: Scope = 'device';
	if (target.kind === 'right') {
		restricted.add(target.right);
		restrictedScope = rightAppliedScope(act, policy);
	} else if (target.kind === 'signal') {
		target.bindings.forEach((b) => restricted.add(b.right));
	}
	const pendingOptBackIns = state.pendingOptBackIns.filter(
		(p) =>
			!restricted.has(p.right) ||
			(p.scope === 'known-person' && restrictedScope === 'device')
	);
	if (act.action === 'opt-out' || act.action === 'limit') {
		return target.kind === 'right'
			? restrictRight(state, act, policy, target.right, pendingOptBackIns)
			: reject(state, act, 'actor-ineligible');
	}
	if (act.action === 'signal') {
		if (target.kind !== 'signal') {
			return reject(state, act, 'actor-ineligible');
		}
		let changed = false;
		const signals = [...state.signals];
		for (const binding of target.bindings) {
			const index = signals.findIndex(
				(s) => s.activity === binding.activity && s.right === binding.right
			);
			const existing = signals[index];
			if (
				existing &&
				(existing.optedBackInAt === undefined || !existing.absentAfterOptBackIn)
			) {
				// Already active, or lifted and never observed absent since (§3).
				continue;
			}
			changed = true;
			const record: SignalRestriction = {
				...binding,
				firstSeenAt: act.occurredAt,
				requestId: act.requestId,
				scope: 'device',
				seq,
				signal: 'gpc',
			};
			if (index === -1) {
				signals.push(record);
			} else {
				signals[index] = record;
			}
		}
		return changed
			? commit(state, act, { pendingOptBackIns, signals }, 'device')
			: reject(state, act, 'already-active');
	}
	if (act.action === 'object') {
		const keys = objectionKeys(target);
		return commit(
			state,
			act,
			{
				objections: [
					...state.objections,
					...keys.map((operation) => ({ ...base, operation })),
				],
			},
			scope
		);
	}
	// refuse or withdraw
	const migrated =
		act.source === 'migration' ? { migrated: true as const } : {};
	if (target.kind === 'separate') {
		return commit(
			state,
			act,
			{
				grants: state.grants.filter(
					(g) =>
						g.scope !== scope ||
						!(
							g.target === target.operation &&
							g.purpose === target.purpose &&
							g.activity === target.activity
						)
				),
				refusals: [
					...state.refusals,
					{
						...base,
						activity: target.activity,
						purpose: target.purpose,
						target: target.operation,
					},
				],
			},
			scope
		);
	}
	if (target.kind === 'operations') {
		const ops = new Set(target.operations);
		return commit(
			state,
			act,
			{
				// Turning an operation off refuses its separate constraints too (D23).
				grants: state.grants.filter(
					(g) => g.scope !== scope || !ops.has(g.target)
				),
				refusals: [
					...state.refusals,
					...target.operations.map((t) => ({
						...base,
						...migrated,
						target: t,
					})),
				],
			},
			scope
		);
	}
	if (target.kind === 'purposes') {
		const covered = entities(policy, [], target.purposes);
		return commit(
			state,
			act,
			{
				grants: state.grants.filter(
					(g) =>
						g.scope !== scope ||
						(!covered.operations.has(g.target) &&
							!(
								g.target.startsWith('purpose:') &&
								covered.purposes.has(g.target.slice(8) as Purpose)
							))
				),
				refusals: [
					...state.refusals,
					...target.purposes.map((q) => ({ ...base, target: syntheticKey(q) })),
				],
			},
			scope
		);
	}
	return commit(state, act, {}, scope);
};

/** The authenticated authority an act carries, as `kind:ref`. */
const authorityOf = (act: Act): string | null =>
	act.actor.authorization === undefined
		? null
		: `${act.actor.authorization.kind}:${act.actor.authorization.ref}`;

/**
 * Step 2 expects step 1's resulting revision (§10.12), directly or as
 * `pending:<requestId>` while step 1 is still the latest act in its scope.
 */
const expectsStepOne = (
	state: SessionState,
	act: Act,
	pending: PendingOptBackIn
): boolean => {
	const expected = expectedSeq(state, act);
	return (
		expected !== null && expected === revisionSeq(pending.resultingRevision)
	);
};

/**
 * Step 2 of a two-step lift is bound to step 1's request, scope and
 * resulting revision (§3, §10.7, §10.12). Its covering-restriction check
 * reads the revision step 1 expected, so nothing newer than what the person
 * saw before step 1 slips through.
 */
const pendingStep = function pendingStep(
	state: SessionState,
	act: Act
): PendingOptBackIn | undefined {
	const { target } = act;
	if (
		act.action !== 'opt-back-in' ||
		act.step !== 2 ||
		target.kind !== 'right'
	) {
		return undefined;
	}
	return state.pendingOptBackIns.find(
		(p) =>
			p.right === target.right &&
			p.scope === act.scope &&
			p.requestId === act.requestId &&
			expectsStepOne(state, act, p)
	);
};

const liftRight = function liftRight(
	state: SessionState,
	act: Act,
	right: Id,
	policy: ResolvedPolicy,
	receivedAt: Instant
): Transition {
	const definition = policy.rights.find((r) => r.id === right);
	const apply = (s: SessionState): Transition => {
		const lifted = (r: RightRestriction): boolean =>
			r.right === right && r.scope === act.scope;
		const rights = s.rights.filter((r) => !lifted(r));
		const cleared = {
			...s.cleared,
			rights: [...s.cleared.rights, ...s.rights.filter(lifted)],
		};
		// A lift exempts only the binding of its own right and scope (§3).
		const signals = s.signals.map((sig) =>
			sig.right === right &&
			sig.scope === act.scope &&
			sig.optedBackInAt === undefined
				? {
						...sig,
						absentAfterOptBackIn: false,
						optedBackInAt: act.occurredAt,
						optedBackInRevision: `r${s.seq + 1}`,
					}
				: sig
		);
		// The right is lifted in this scope; a pending lift in another scope
		// stays (§10.7).
		const pendingOptBackIns = s.pendingOptBackIns.filter(
			(p) => !(p.right === right && p.scope === act.scope)
		);
		return commit(
			s,
			act,
			{ cleared, pendingOptBackIns, rights, signals },
			act.scope
		);
	};
	if (definition?.twoStepOptBackIn !== true) {
		// A step 2 is bound to its step 1; if the right no longer takes a
		// two-step lift, it must not clear the restriction as a one-step lift.
		return act.step === 2 ? reject(state, act, 'step-mismatch') : apply(state);
	}
	if (act.step !== 2) {
		const pending: PendingOptBackIn = {
			actor: act.actor.type,
			at: receivedAt,
			authority: authorityOf(act),
			expectedSeq: expectedSeq(state, act),
			observedPending: [...act.observed.pending],
			observedSeq: observedSeq(act.observed),
			requestId: act.requestId,
			resultingRevision: `r${state.seq + 1}`,
			right,
			scope: act.scope,
		};
		return commit(
			state,
			act,
			{
				pendingOptBackIns: [
					...state.pendingOptBackIns.filter(
						(p) =>
							!(
								p.right === right &&
								p.scope === act.scope &&
								p.requestId === act.requestId
							)
					),
					pending,
				],
			},
			act.scope
		);
	}
	const pending = state.pendingOptBackIns.find(
		(p) =>
			p.right === right &&
			p.scope === act.scope &&
			p.requestId === act.requestId
	);
	if (
		pending === undefined ||
		pending.actor !== act.actor.type ||
		pending.authority !== authorityOf(act) ||
		!expectsStepOne(state, act, pending)
	) {
		return reject(state, act, 'step-mismatch');
	}
	// Step 2 is received within [step 1, step 1 + PT15M] (§10.7, api.md §4.6).
	if (
		compareInstants(receivedAt, pending.at) < 0 ||
		compareToExact(receivedAt, addExact(pending.at, TWO_STEP_WINDOW)) > 0
	) {
		return reject(state, act, 'step-expired');
	}
	return apply(state);
};

/**
 * The covering-restriction check every expanding write path runs (§3):
 * `expectedRevision` must resolve, no covering restriction may be newer than
 * it, and every covering restriction must either sit at or below the view's
 * server-confirmed revision for that restriction's own scope or carry a
 * `requestId` listed in `observed.pending`.
 */
const restrictionCheck = function restrictionCheck(
	state: SessionState,
	act: Act,
	policy: ResolvedPolicy
): IneffectiveReason | null {
	const pending = pendingStep(state, act);
	const expected =
		pending === undefined ? expectedSeq(state, act) : pending.expectedSeq;
	const observed =
		pending === undefined ? observedSeq(act.observed) : pending.observedSeq;
	const observedPending =
		pending === undefined ? act.observed.pending : pending.observedPending;
	if (expected === null) {
		return 'revision-conflict';
	}
	const covering = coveringRestrictions(state, act, policy);
	return covering.some((r) => {
		if (r.seq > expected) {
			return true;
		}
		const seen = observed[r.scope];
		const seenByRevision = seen !== null && r.seq <= seen;
		const seenByPending = observedPending.includes(r.requestId);
		return !seenByRevision && !seenByPending;
	})
		? 'revision-conflict'
		: null;
};

/** Who an expanding act counts as, or why it can't apply (§3 state). */
const checkExpanding = function checkExpanding(
	state: SessionState,
	act: Act,
	policy: ResolvedPolicy,
	legacy: boolean
): GrantBy | IneffectiveReason {
	if (legacy) {
		// Accepted legacy grants skip verification and the actor rule (§10.6),
		// never the revision check against newer restrictions (§3).
		return restrictionCheck(state, act, policy) ?? 'subject';
	}
	if (act.verification !== 'verified') {
		return 'unverified';
	}
	const by = grantor(act, policy.settings);
	if (by !== 'subject' && by !== 'guardian' && by !== 'agent') {
		return by;
	}
	return restrictionCheck(state, act, policy) ?? by;
};

const liftObjection = function liftObjection(
	state: SessionState,
	act: Act
): Transition {
	const keys = new Set(objectionKeys(act.target));
	const lifted = (o: Objection): boolean =>
		keys.has(o.operation) && o.scope === act.scope;
	const objections = state.objections.filter((o) => !lifted(o));
	if (objections.length === state.objections.length) {
		return reject(state, act, 'nothing-to-opt-back-in');
	}
	const cleared = {
		...state.cleared,
		objections: [
			...state.cleared.objections,
			...state.objections.filter(lifted),
		],
	};
	return commit(state, act, { cleared, objections }, act.scope);
};

const grantsFor = function grantsFor(
	target: CommandTarget,
	base: Omit<Grant, 'target'>
): Grant[] {
	switch (target.kind) {
		case 'operations':
			return target.operations.map((t) => ({ ...base, target: t }));
		case 'purposes':
			return target.purposes.map((q) => ({ ...base, target: syntheticKey(q) }));
		case 'separate':
			return [
				{
					...base,
					activity: target.activity,
					purpose: target.purpose,
					target: target.operation,
				},
			];
		default:
			return [];
	}
};

const sameGrant = (a: Grant, b: Grant): boolean =>
	a.target === b.target &&
	a.purpose === b.purpose &&
	a.activity === b.activity &&
	a.by === b.by &&
	a.scope === b.scope;

const applyExpanding = function applyExpanding(
	state: SessionState,
	act: Act,
	policy: ResolvedPolicy,
	receivedAt: Instant
): Transition {
	const legacy =
		act.action === 'grant' &&
		act.verification === 'legacy' &&
		act.source === 'migration';
	const by = checkExpanding(state, act, policy, legacy);
	if (by !== 'subject' && by !== 'guardian' && by !== 'agent') {
		return reject(state, act, by);
	}
	if (act.action === 'opt-back-in') {
		return act.target.kind === 'right'
			? liftRight(state, act, act.target.right, policy, receivedAt)
			: liftObjection(state, act);
	}
	const base: Omit<Grant, 'target'> = {
		at: act.occurredAt,
		by,
		requestId: act.requestId,
		scope: act.scope,
		seq: state.seq + 1,
	};
	if (legacy) {
		base.legacy = true;
	}
	const added = grantsFor(act.target, base);
	const grants = [
		...state.grants.filter((g) => !added.some((n) => sameGrant(g, n))),
		...added,
	];
	const answered = (r: Refusal): boolean =>
		r.scope === act.scope &&
		added.some(
			(g) =>
				g.target === r.target &&
				g.activity === r.activity &&
				g.purpose === r.purpose
		);
	const refusals = state.refusals.filter((r) => !answered(r));
	const cleared = {
		...state.cleared,
		refusals: [...state.cleared.refusals, ...state.refusals.filter(answered)],
	};
	return commit(state, act, { cleared, grants, refusals }, act.scope);
};

/**
 * api.md §4.8: when an act's absence clears a lifted binding and the same
 * batch arrived with GPC present, the server applies that presence to the
 * newly cleared bindings immediately after folding the absence, as a
 * system-written `signal` under the one writer rule.
 */
const applyReceiptPresence = function applyReceiptPresence(
	absence: ReturnType<typeof markAbsence>,
	act: Act,
	ctx: TransitionContext
): {
	state: SessionState;
	bindings: { activity: Activity; right: Id }[];
} {
	const { cleared, state } = absence;
	if (ctx.receipt?.gpc !== true || cleared.length === 0) {
		return { bindings: [], state };
	}
	const bindings = cleared
		.filter((s) =>
			ctx.policy.signals.some(
				(b) => b.activity === s.activity && b.right === s.right
			)
		)
		.map((s) => ({ activity: s.activity, right: s.right }));
	if (bindings.length === 0) {
		return { bindings, state };
	}
	const requestId = `receipt-gpc:${act.requestId}`;
	const result = applyRestrictive(
		state,
		{
			action: 'signal',
			actor: { type: 'system' },
			expectedRevision: state.revisions.device,
			idempotencyKey: requestId,
			observed: { pending: [], revisions: { ...state.revisions } },
			observedSignals: ['gpc'],
			occurredAt: act.occurredAt,
			requestId,
			scope: 'device',
			source: 'signal',
			target: { bindings, kind: 'signal', signal: 'gpc' },
			verification: act.verification,
		},
		ctx.policy
	);
	return { bindings: result.effective ? bindings : [], state: result.state };
};

const applyObserved = function applyObserved(
	observed: SessionState,
	act: Act,
	ctx: TransitionContext
): Transition {
	switch (classifyAction(act.action)) {
		case 'restrictive':
			return applyRestrictive(observed, act, ctx.policy);
		case 'expanding':
			return applyExpanding(
				observed,
				act,
				ctx.policy,
				ctx.recordedAt ?? act.occurredAt
			);
		default: {
			if (act.action === 'acknowledge' && act.target.kind === 'notice') {
				const { notice, version } = act.target;
				return commit(
					observed,
					act,
					{
						acknowledgements: [
							...observed.acknowledgements,
							{ at: act.occurredAt, notice, scope: act.scope, version },
						],
					},
					act.scope
				);
			}
			return commit(observed, act, {}, act.scope);
		}
	}
};

/** One transition; the same code runs on the server and in the client mirror. */
export const applyCommand = function applyCommand(
	state: SessionState,
	act: Act,
	ctx: TransitionContext
): Transition {
	if (state.seen.includes(actKey(act))) {
		return reject(state, act, 'duplicate');
	}
	const absence = markAbsence(state, act);
	const receipt = applyReceiptPresence(absence, act, ctx);
	const transition = applyObserved(receipt.state, act, ctx);
	return receipt.bindings.length === 0
		? transition
		: { ...transition, receiptBindings: receipt.bindings };
};

export const reduceState = function reduceState(
	acts: readonly Act[],
	ctx: TransitionContext,
	seed: SessionState = initialState()
): SessionState {
	let state = seed;
	for (const act of acts) {
		({ state } = applyCommand(state, act, ctx));
	}
	return state;
};

/**
 * Compares observed signals with state: returns the `signal` acts to record
 * (first sight, or re-assertion after an absence following a lift) and the
 * mirror state with absences marked. Disappearance never lifts.
 */
export const observeSignals = function observeSignals(
	state: SessionState,
	observed: { gpc: boolean },
	policy: ResolvedPolicy
): {
	state: SessionState;
	bindings: { activity: Activity; right: Id }[];
} {
	if (!observed.gpc) {
		return {
			bindings: [],
			state: {
				...state,
				signals: state.signals.map((s) =>
					s.optedBackInAt === undefined
						? s
						: { ...s, absentAfterOptBackIn: true }
				),
			},
		};
	}
	const bindings = policy.signals
		.filter((binding) => {
			const existing = state.signals.find(
				(s) => s.activity === binding.activity && s.right === binding.right
			);
			return (
				existing === undefined ||
				(existing.optedBackInAt !== undefined &&
					existing.absentAfterOptBackIn === true)
			);
		})
		.map((b) => ({ activity: b.activity, right: b.right }))
		.sort((a, b) =>
			compareStrings(`${a.activity}${a.right}`, `${b.activity}${b.right}`)
		);
	return { bindings, state };
};

/**
 * Re-solicitation after a refusal waits for both every refusalMin deadline
 * and the reaskAfter deadline; without reaskAfter it never happens.
 */
export const canResolicit = function canResolicit(
	refusedAt: Instant,
	policy: Pick<ResolvedPolicy, 'settings' | 'reaskAfter'>,
	at: Instant
): boolean {
	if (policy.reaskAfter === undefined) {
		return false;
	}
	const min = pickExact(refusedAt, policy.settings.refusalMin ?? [], 'latest');
	if (min !== null && compareToExact(at, min) < 0) {
		return false;
	}
	return compareToExact(at, addExact(refusedAt, policy.reaskAfter)) >= 0;
};
