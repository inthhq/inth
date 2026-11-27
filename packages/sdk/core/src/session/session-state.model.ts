/**
 * The client mirror of the server's state machine (impl/sdk.md §3.4). The
 * server's `State` is the base; acts the server has not acknowledged are
 * re-applied on top with the engine's `applyCommand`, so client and server
 * run one transition function.
 */

import { reduceState } from '@inth/policy-packs/state';
import type {
	Act,
	Grant,
	Objection,
	PendingLift,
	Refusal,
	RightRestriction,
	Scope,
	SessionState,
	SignalRestriction,
} from '@inth/policy-packs/state';
import type {
	Activity,
	Instant,
	Purpose,
	ResolvedPolicy,
} from '@inth/policy-packs/types';
import type { V3State } from '@inth/sdk-schema/v3';

/** The window between the two steps of a lift (§10.7). */
const TWO_STEP_WINDOW_MS = 15 * 60 * 1000;

/** The authorization ref the mirror uses for the batch identity token. */
export const IDENTITY_TOKEN_REF = 'identity-token';

export const signalKey = (
	activity: Activity,
	right: string,
	scope: string
): string => `${activity}|${right}|${scope}`;

/** `commit`: the item's commit order on the server, when `State` carries one. */
type Seeded = { at: Instant; commit?: number } & (
	| { kind: 'grant'; value: Omit<Grant, 'seq'> }
	| { kind: 'refusal'; value: Omit<Refusal, 'seq'> }
	| { kind: 'right'; value: Omit<RightRestriction, 'seq'> }
	| { kind: 'objection'; value: Omit<Objection, 'seq'> }
	| { kind: 'signal'; value: Omit<SignalRestriction, 'seq'> }
);

const objectionKey = (target: string): string =>
	target.startsWith('operation:') ? target.slice('operation:'.length) : target;

type StateItem = V3State[
	| 'grants'
	| 'refusals'
	| 'rights'
	| 'objections'
	| 'signals'][number];

/** A `seq` on a `State` item: its commit order, which api.md §4.11 does not send yet. */
const commitOf = (item: StateItem): number | undefined => {
	const { seq } = item as { seq?: unknown };
	return typeof seq === 'number' && Number.isFinite(seq) ? seq : undefined;
};

const purposeTarget = (t: string) => t.startsWith('purpose:');

/**
 * Whether a refusal and a grant may decide one constraint. Two purpose
 * targets meet only when they name one purpose; a purpose and an operation
 * may (the seed has no policy to tell which operations a purpose covers).
 */
const overlaps = (
	refusal: Omit<Refusal, 'seq'>,
	grant: Omit<Grant, 'seq'>
): boolean =>
	refusal.target === grant.target ||
	(purposeTarget(refusal.target) !== purposeTarget(grant.target) &&
		(purposeTarget(refusal.target) || purposeTarget(grant.target)));

/**
 * Within one scope a refusal removes the grants it covers and a grant the
 * refusal it answers, so a purpose refusal, or an operation refusal beside
 * a separate grant of that operation, is older than the grant: those keep
 * act order, which a person switching one service back on under a refused
 * purpose relies on.
 */
const actOrdered = (
	refusal: Omit<Refusal, 'seq'>,
	grant: Omit<Grant, 'seq'>
): boolean =>
	overlaps(refusal, grant) &&
	refusal.scope === grant.scope &&
	(purposeTarget(refusal.target) ||
		(refusal.activity === undefined && refusal.target === grant.target));

/**
 * Whether a refusal and a grant both in `State` may decide one constraint
 * in an order `at` does not show: any overlap act order does not settle (an
 * operation refusal under a purpose grant, or the two in different scopes)
 * committed in either order.
 */
const unordered = (
	refusal: Omit<Refusal, 'seq'>,
	grant: Omit<Grant, 'seq'>
): boolean => overlaps(refusal, grant) && !actOrdered(refusal, grant);

/**
 * Items by commit order when every one carries it. Otherwise by act
 * instant, a restriction after a grant at one instant, and a refusal after
 * every grant it is `unordered` with: the server may have committed it
 * last, and the mirror never opens what the server may have closed. A grant
 * act order puts after a refusal waits for it, at an equal or earlier
 * instant too, so neither moving the refusal nor the instants reverse an
 * order the two acts settle.
 */
const order = function order(items: Seeded[]): Seeded[] {
	const commits = items.map((i) => i.commit);
	if (items.length > 0 && commits.every((c) => c !== undefined)) {
		return items
			.map((item, index) => ({ index, item }))
			.sort(
				(a, b) =>
					(a.item.commit ?? 0) - (b.item.commit ?? 0) || a.index - b.index
			)
			.map(({ item }) => item);
	}
	const byAt = items
		.map((item, index) => ({ index, item }))
		.sort((a, b) => {
			if (a.item.at !== b.item.at) {
				return a.item.at < b.item.at ? -1 : 1;
			}
			const rank = (i: Seeded): number => (i.kind === 'grant' ? 0 : 1);
			return rank(a.item) - rank(b.item) || a.index - b.index;
		})
		.map(({ item }) => item);
	const grants = byAt.filter((i) => i.kind === 'grant');
	const out: Seeded[] = [];
	const placed = new Set<Seeded>();
	let deferred: { item: Seeded; after: Seeded[] }[] = [];
	const place = (item: Seeded) => {
		out.push(item);
		placed.add(item);
	};
	const release = () => {
		let ready = deferred.find((d) => d.after.every((g) => placed.has(g)));
		while (ready !== undefined) {
			const next = ready;
			deferred = deferred.filter((d) => d !== next);
			place(next.item);
			ready = deferred.find((d) => d.after.every((g) => placed.has(g)));
		}
	};
	for (const item of byAt) {
		let after: Seeded[] = [];
		if (item.kind === 'refusal') {
			const { value } = item;
			after = grants.filter(
				(g) => g.kind === 'grant' && !placed.has(g) && unordered(value, g.value)
			);
		} else if (item.kind === 'grant') {
			// Both in `State`, so the grant committed after the refusal, whatever their instants say.
			const { value } = item;
			after = byAt.filter(
				(r) =>
					r.kind === 'refusal' && !placed.has(r) && actOrdered(r.value, value)
			);
		}
		if (after.length > 0) {
			deferred.push({ after, item });
			continue;
		}
		place(item);
		release();
	}
	// What still waits is a cycle of waits: its grants go before its refusals, so
	// no grant opens past a refusal the server may have committed after it.
	for (const kind of ['grant', 'refusal']) {
		for (const { item } of deferred) {
			if ((item.kind === 'grant') === (kind === 'grant')) {
				place(item);
			}
		}
	}
	return out;
};

const collect = function collect(server: V3State): Seeded[] {
	const items: Seeded[] = [];
	const push = (source: StateItem, item: Seeded) => {
		const commit = commitOf(source);
		items.push(commit === undefined ? item : { ...item, commit });
	};
	for (const g of server.grants) {
		const grant: Omit<Grant, 'seq'> = {
			at: g.at,
			by: g.actor,
			requestId: g.eventId,
			scope: g.scope,
			target: g.operation,
		};
		if (g.activity !== undefined) {
			grant.activity = g.activity;
			grant.purpose = g.purpose;
		}
		if (g.legacy) {
			grant.legacy = true;
		}
		push(g, { at: g.at, kind: 'grant', value: grant });
	}
	for (const r of server.refusals) {
		const refusal: Omit<Refusal, 'seq'> = {
			at: r.at,
			requestId: r.eventId,
			scope: r.scope,
			target: r.operation,
		};
		if (r.activity !== undefined) {
			refusal.activity = r.activity;
			refusal.purpose = r.purpose;
		}
		if (r.migratedVendorDenial) {
			refusal.migrated = true;
		}
		push(r, { at: r.at, kind: 'refusal', value: refusal });
	}
	for (const r of server.rights) {
		push(r, {
			at: r.exercisedAt,
			kind: 'right',
			value: {
				at: r.exercisedAt,
				kind: 'opt-out',
				requestId: r.eventId,
				right: r.right,
				scope: r.scope,
			},
		});
	}
	for (const o of server.objections) {
		push(o, {
			at: o.at,
			kind: 'objection',
			value: {
				at: o.at,
				operation: objectionKey(o.target),
				requestId: o.eventId,
				scope: o.scope,
			},
		});
	}
	for (const s of server.signals) {
		const { firstSeenAt } = s;
		const signal: Omit<SignalRestriction, 'seq'> = {
			activity: s.activity,
			firstSeenAt,
			requestId: `signal:${s.activity}|${s.right}|${s.scope}|${firstSeenAt}`,
			right: s.right,
			scope: s.scope,
			signal: 'gpc',
		};
		if (s.status !== 'active') {
			signal.liftedAt = s.liftedAt ?? firstSeenAt;
			signal.absentAfterLift = s.status === 'clear';
			if (s.liftedRevision !== null) {
				signal.liftedRevision = s.liftedRevision;
			}
		}
		push(s, { at: firstSeenAt, kind: 'signal', value: signal });
	}
	return order(items);
};

/** `n` of an engine revision (`root` is 0); null for any other string. */
const revisionNumber = function revisionNumber(
	revision: string
): number | null {
	if (revision === 'root') {
		return 0;
	}
	const digits = revision.startsWith('r') ? revision.slice(1) : '';
	return /^\d+$/u.test(digits) ? Number(digits) : null;
};

/** The local revision both scopes have in a freshly seeded state. */
export const seedRevision = (seed: SessionState): string =>
	seed.seq === 0 ? 'root' : `r${seed.seq}`;

/**
 * A server revision as the seeded mirror reads it (§10.6). The server's own
 * revision is the seed's. Any other revision reads as `root`, built before
 * every seeded item: `State` carries no per-item revisions (api.md §4.11),
 * so a seeded restriction may have been committed as late as the server's
 * revision, and the mirror never treats an older act as built after it.
 */
export const localRevision = function localRevision(
	server: V3State,
	seed: SessionState,
	revision: string
): string {
	return revision === server.revision ? seedRevision(seed) : 'root';
};

/**
 * Per-scope variant of {@link localRevision}: maps an act's observed base
 * revision for `scope` onto the seeded mirror. `'root'` always maps to
 * `'root'` (nothing confirmed in that scope); a revision matching the server's
 * confirmed revision for `scope` maps to the seed's revision; any older or
 * unrecognized revision maps to `'root'` so seeded items in that scope count
 * as unseen.
 */
export const localScopeRevision = function localScopeRevision(
	server: V3State,
	seed: SessionState,
	revision: string,
	scope: Scope
): string {
	if (revision === 'root') {
		return 'root';
	}
	return revision === server.revisions[scope] ? seedRevision(seed) : 'root';
};

/**
 * The engine state for the server's `State`. Items are numbered in the
 * order `order` gives, so "later than" reads as on the server, or closes
 * where `State` cannot tell what the server decided. When the server's
 * revision is `r<n>`, the last item takes `n` and the ones before it the
 * numbers just below, so each seeded item is numbered at or after the
 * revision that recorded it and a stale check never misses a restriction.
 */
export const seedFromServer = function seedFromServer(
	server: V3State,
	stepOnes: ReadonlyMap<
		string,
		{ actor: PendingLift['actor']; authority: string | null }
	> = new Map()
): SessionState {
	const grants: Grant[] = [];
	const refusals: Refusal[] = [];
	const rights: RightRestriction[] = [];
	const objections: Objection[] = [];
	const signals: SignalRestriction[] = [];
	const items = collect(server);
	const serverSeq = revisionNumber(server.revision);
	let seq =
		serverSeq !== null && serverSeq >= items.length
			? serverSeq - items.length
			: 0;
	for (const item of items) {
		seq += 1;
		switch (item.kind) {
			case 'grant':
				grants.push({ ...item.value, seq });
				break;
			case 'refusal':
				refusals.push({ ...item.value, seq });
				break;
			case 'right':
				rights.push({ ...item.value, seq });
				break;
			case 'objection':
				objections.push({ ...item.value, seq });
				break;
			default:
				signals.push({ ...item.value, seq });
		}
	}
	const revision = seq === 0 ? 'root' : `r${seq}`;
	// A server pending lift is step 1 already applied: locally it resulted in
	// the seed revision, which a local step 2 expects (§10.12). Its actor and
	// authority are step 1's as this browser recorded them, else the person's
	// with the batch identity token as known-person authority.
	const browserAuthority = (scope: string): string | null =>
		scope === 'known-person' ? `account:${IDENTITY_TOKEN_REF}` : null;
	const pendingLifts: PendingLift[] = server.pendingLifts.map((p) => {
		const stepOne = stepOnes.get(p.requestId);
		return {
			actor: stepOne?.actor ?? 'subject',
			at: new Date(Date.parse(p.expiresAt) - TWO_STEP_WINDOW_MS).toISOString(),
			authority:
				stepOne === undefined ? browserAuthority(p.scope) : stepOne.authority,
			expectedSeq: seq,
			observedPending: [],
			observedSeq: {
				device: server.revisions.device === 'root' ? 0 : seq,
				'known-person': server.revisions['known-person'] === 'root' ? 0 : seq,
			},
			requestId: p.requestId,
			resultingRevision: revision,
			right: p.right,
			scope: p.scope,
		};
	});
	// Absence counts against a lifted binding only from acts built at or
	// after the lift's revision (§3.9); a lift revision outside the seed's
	// numbering reads as the seed revision, so no older act counts.
	const shared = serverSeq === seq;
	const seededSignals = signals.map((sig) => {
		if (sig.liftedAt === undefined || sig.absentAfterLift === true) {
			return sig;
		}
		const lifted = sig.liftedRevision;
		return {
			...sig,
			liftedRevision:
				shared && lifted !== undefined && revisionNumber(lifted) !== null
					? lifted
					: revision,
		};
	});
	return {
		acknowledgements: server.notices.map((n) => ({
			at: n.deliveredAt,
			notice: n.version,
			scope: n.scope,
			version: n.version,
		})),
		cleared: { objections: [], refusals: [], rights: [] },
		grants,
		lastApplied: { device: null, 'known-person': null },
		log: [],
		objections,
		pendingLifts,
		refusals,
		revisions: {
			device: server.revisions.device === 'root' ? 'root' : revision,
			'known-person':
				server.revisions['known-person'] === 'root' ? 'root' : revision,
		},
		rights,
		seen: [],
		seq,
		signals: seededSignals,
	};
};

/**
 * The mirror: the server's state with every unacknowledged act re-applied
 * in queue order. Acts the engine finds ineffective leave it unchanged.
 */
export const mirrorState = function mirrorState(
	seed: SessionState,
	pending: readonly Act[],
	policy: ResolvedPolicy
): SessionState {
	return reduceState(pending, { policy }, seed);
};

/** Delivery instants per notice version recorded in server state. */
export const serverDeliveries = function serverDeliveries(
	server: V3State | null
): Record<string, Instant> {
	const out: Record<string, Instant> = {};
	for (const n of server?.notices ?? []) {
		out[n.version] ??= n.deliveredAt;
	}
	return out;
};

/** Purposes with a purpose-level grant in the state (for the cookie bitmask). */
export const grantedPurposes = function grantedPurposes(
	state: SessionState
): Purpose[] {
	return state.grants
		.filter((g) => g.target.startsWith('purpose:') && g.activity === undefined)
		.map((g) => g.target.slice('purpose:'.length) as Purpose);
};
