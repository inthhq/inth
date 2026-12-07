/**
 * The client mirror of the server's state machine (impl/sdk.md §3.4). The
 * server's `State` is the base; acts the server has not acknowledged are
 * re-applied on top with the engine's `applyCommand`, so client and server
 * run one transition function.
 *
 * Every row in `State` carries the server's `seq` and `requestId`, so the
 * mirror seeds directly in the server's sequence numbering without
 * renumbering. `State` does not list cleared restrictions: the mirror's
 * covering-restriction check is therefore best effort, and the server
 * decides when the batch arrives.
 */

import { reduceState } from '@inth/policies/state';
import type {
	Act,
	Grant,
	Objection,
	Observed,
	PendingOptBackIn,
	Refusal,
	RightRestriction,
	Scope,
	SessionState,
	SignalRestriction,
	StoredAdapterRecord,
} from '@inth/policies/state';
import type {
	Activity,
	AdapterKind,
	Instant,
	Purpose,
	ResolvedPolicy,
} from '@inth/policies/types';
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

const objectionKey = (target: string): string =>
	target.startsWith('operation:') ? target.slice('operation:'.length) : target;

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

/** Highest server sequence recorded for `requestId` across state rows, or `null` when absent. */
export const serverSeqOf = function serverSeqOf(
	server: V3State | null,
	requestId: string
): number | null {
	if (server === null) {
		return null;
	}
	let best: number | null = null;
	for (const row of [
		...server.grants,
		...server.refusals,
		...server.rights,
		...server.objections,
		...server.signals,
	]) {
		if (row.requestId === requestId && (best === null || row.seq > best)) {
			best = row.seq;
		}
	}
	return best;
};

/** Step-1 metadata this browser remembered for a server pending lift. */
export interface StepOneSeed {
	actor: PendingOptBackIn['actor'];
	authority: string | null;
	observed?: Observed;
	resultingRevision?: string;
}

/**
 * The engine state for the server's `State`. Every row keeps the server's
 * `seq` and `requestId`, and the mirror's sequence counter continues from
 * the server's highest sequence.
 */
export const seedFromServer = function seedFromServer(
	server: V3State,
	stepOnes: ReadonlyMap<string, StepOneSeed> = new Map()
): SessionState {
	const grants: Grant[] = server.grants.map((g) => {
		const grant: Grant = {
			at: g.at,
			by: g.actor,
			requestId: g.requestId,
			scope: g.scope,
			seq: g.seq,
			target: g.operation,
		};
		if (g.activity !== undefined) {
			grant.activity = g.activity;
			grant.purpose = g.purpose;
		}
		if (g.legacy) {
			grant.legacy = true;
		}
		return grant;
	});
	const refusals: Refusal[] = server.refusals.map((r) => {
		const refusal: Refusal = {
			at: r.at,
			requestId: r.requestId,
			scope: r.scope,
			seq: r.seq,
			target: r.operation,
		};
		if (r.activity !== undefined) {
			refusal.activity = r.activity;
			refusal.purpose = r.purpose;
		}
		if (r.migratedVendorDenial) {
			refusal.migrated = true;
		}
		return refusal;
	});
	const rights: RightRestriction[] = server.rights.map((r) => ({
		at: r.exercisedAt,
		kind: 'opt-out',
		requestId: r.requestId,
		right: r.right,
		scope: r.scope,
		seq: r.seq,
	}));
	const objections: Objection[] = server.objections.map((o) => ({
		at: o.at,
		operation: objectionKey(o.target),
		requestId: o.requestId,
		scope: o.scope,
		seq: o.seq,
	}));
	let seq = Math.max(
		revisionNumber(server.revision) ?? 0,
		revisionNumber(server.revisions.device) ?? 0,
		revisionNumber(server.revisions['known-person']) ?? 0
	);
	for (const row of [
		...grants,
		...refusals,
		...rights,
		...objections,
		...server.signals,
	]) {
		seq = Math.max(seq, row.seq);
	}
	for (const s of server.signals) {
		if (s.optedBackInRevision !== null) {
			const lifted = revisionNumber(s.optedBackInRevision);
			if (lifted !== null && lifted > seq) {
				seq = lifted;
			}
		}
	}
	const revision = seq === 0 ? 'root' : `r${seq}`;
	const signals: SignalRestriction[] = server.signals.map((s) => {
		const signal: SignalRestriction = {
			activity: s.activity,
			firstSeenAt: s.firstSeenAt,
			requestId: s.requestId,
			right: s.right,
			scope: s.scope,
			seq: s.seq,
			signal: 'gpc',
		};
		if (s.status !== 'active') {
			signal.optedBackInAt = s.optedBackInAt ?? s.firstSeenAt;
			signal.absentAfterOptBackIn = s.status === 'clear';
			if (s.status === 'opted-back-in') {
				signal.optedBackInRevision =
					s.optedBackInRevision !== null &&
					revisionNumber(s.optedBackInRevision) !== null
						? s.optedBackInRevision
						: revision;
			} else if (s.optedBackInRevision !== null) {
				signal.optedBackInRevision = s.optedBackInRevision;
			}
		}
		return signal;
	});
	// A server pending lift is step 1 already applied. When this browser recorded
	// step 1 it carries its exact resultingRevision and observed; otherwise
	// another device's step 1 falls back to the server's current revisions.
	const browserAuthority = (scope: string): string | null =>
		scope === 'known-person' ? `account:${IDENTITY_TOKEN_REF}` : null;
	const pendingOptBackIns: PendingOptBackIn[] = server.pendingOptBackIns.map(
		(p) => {
			const stepOne = stepOnes.get(p.requestId);
			const stepObserved = stepOne?.observed;
			return {
				actor: stepOne?.actor ?? 'subject',
				at: new Date(
					Date.parse(p.expiresAt) - TWO_STEP_WINDOW_MS
				).toISOString(),
				authority:
					stepOne === undefined ? browserAuthority(p.scope) : stepOne.authority,
				expectedSeq: seq,
				observedPending: stepObserved ? [...stepObserved.pending] : [],
				observedSeq: {
					device: revisionNumber(
						stepObserved?.revisions.device ?? server.revisions.device
					),
					'known-person': revisionNumber(
						stepObserved?.revisions['known-person'] ??
							server.revisions['known-person']
					),
				},
				requestId: p.requestId,
				resultingRevision: stepOne?.resultingRevision ?? revision,
				right: p.right,
				scope: p.scope,
			};
		}
	);
	const adapters: Record<
		Scope,
		Partial<Record<AdapterKind, StoredAdapterRecord>>
	> = { device: {}, 'known-person': {} };
	for (const scope of ['device', 'known-person'] as const) {
		const scopeSeq = revisionNumber(server.revisions[scope]) ?? 0;
		for (const record of server.adapters?.[scope] ?? []) {
			adapters[scope][record.kind] = {
				nativeInput: record.nativeInput,
				output: record.output,
				requestId: '',
				seq: scopeSeq,
				version: record.version,
			};
		}
	}
	return {
		acknowledgements: server.notices.map((n) => ({
			at: n.deliveredAt,
			notice: n.version,
			scope: n.scope,
			version: n.version,
		})),
		adapters,
		cleared: { objections: [], refusals: [], rights: [] },
		grants,
		lastApplied: { device: null, 'known-person': null },
		log: [],
		objections,
		pendingOptBackIns,
		refusals,
		revisions: {
			device: server.revisions.device,
			'known-person': server.revisions['known-person'],
		},
		rights,
		seen: [],
		seq,
		signals,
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
