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
	SessionState,
	SignalRestriction,
} from '@inth/policy-packs/state';
import type {
	Activity,
	Instant,
	Purpose,
	ResolvedPolicy,
} from '@inth/policy-packs/types';
import type { V2State } from '@inth/sdk-schema/v2';

/** The window between the two steps of a lift (§10.7). */
const TWO_STEP_WINDOW_MS = 15 * 60 * 1000;

/** The authorization ref the mirror uses for the batch identity token. */
export const IDENTITY_TOKEN_REF = 'identity-token';

export const signalKey = (
	activity: Activity,
	right: string,
	scope: string
): string => `${activity}|${right}|${scope}`;

type Seeded =
	| { kind: 'grant'; at: Instant; value: Omit<Grant, 'seq'> }
	| { kind: 'refusal'; at: Instant; value: Omit<Refusal, 'seq'> }
	| { kind: 'right'; at: Instant; value: Omit<RightRestriction, 'seq'> }
	| { kind: 'objection'; at: Instant; value: Omit<Objection, 'seq'> }
	| { kind: 'signal'; at: Instant; value: Omit<SignalRestriction, 'seq'> };

const objectionKey = (target: string): string =>
	target.startsWith('operation:') ? target.slice('operation:'.length) : target;

const collect = function collect(server: V2State): Seeded[] {
	const items: Seeded[] = [];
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
		items.push({ at: g.at, kind: 'grant', value: grant });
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
		items.push({ at: r.at, kind: 'refusal', value: refusal });
	}
	for (const r of server.rights) {
		items.push({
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
		items.push({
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
		items.push({ at: firstSeenAt, kind: 'signal', value: signal });
	}
	// Order by act instant; at one instant a restriction sorts after a grant.
	return items
		.map((item, index) => ({ index, item }))
		.sort((a, b) => {
			if (a.item.at !== b.item.at) {
				return a.item.at < b.item.at ? -1 : 1;
			}
			const rank = (i: Seeded): number => (i.kind === 'grant' ? 0 : 1);
			return rank(a.item) - rank(b.item) || a.index - b.index;
		})
		.map(({ item }) => item);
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
	server: V2State,
	seed: SessionState,
	revision: string
): string {
	return revision === server.revision ? seedRevision(seed) : 'root';
};

/**
 * The engine state for the server's `State`. Items are numbered in act
 * order so "later than" reads the same as on the server. When the server's
 * revision is `r<n>`, the last item takes `n` and the ones before it the
 * numbers just below, so each seeded item is numbered at or after the
 * revision that recorded it and a stale check never misses a restriction.
 */
export const seedFromServer = function seedFromServer(
	server: V2State,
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
		revisions: { device: revision, 'known-person': revision },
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
	server: V2State | null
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
