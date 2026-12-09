/**
 * GPC, the only signal in v2.0 (impl/sdk.md §3.9 "Signals", final-shape
 * §10.7). It can only refuse. The client is the writer: it queues one
 * `signal.applied` per right when it first sees GPC for a binding that has
 * never been applied or is clear (lifted, then observed absent). It never
 * sends one for a binding the mirror holds as active or as lifted and not
 * yet seen absent, and disappearance never lifts.
 */

import { applyCommand, observeSignals } from '@inth/policies/state';
import type { SessionState } from '@inth/policies/state';
import type { Activity, ResolvedPolicy } from '@inth/policies/types';

import { readGlobalPrivacyControl } from '../../libs/read-global-privacy-control';
import type { StoredSignal } from '../record-v4.model';
import { signalKey } from '../session-state.model';

/** Reads `navigator.globalPrivacyControl` now. */
export const readGpc = (): boolean => readGlobalPrivacyControl() === true;

/** The capture an act carries: `['gpc']` when present, `[]` records absence. */
export const observedSignalsOf = (gpc: boolean): 'gpc'[] =>
	gpc ? ['gpc'] : [];

/** One `signal.applied` to queue: a right and that right's bindings. */
export interface SignalApplication {
	right: string;
	bindings: { activity: Activity; right: string }[];
}

/**
 * The applications GPC calls for now, one per right (device scope). Empty
 * when GPC is absent or every binding is active or lifted and not yet seen
 * absent.
 */
export const signalApplications = function signalApplications(
	state: SessionState,
	gpc: boolean,
	policy: ResolvedPolicy
): SignalApplication[] {
	const { bindings } = observeSignals(state, { gpc }, policy);
	const byRight = new Map<string, SignalApplication>();
	for (const binding of bindings) {
		const entry = byRight.get(binding.right) ?? {
			bindings: [],
			right: binding.right,
		};
		entry.bindings.push(binding);
		byRight.set(binding.right, entry);
	}
	return [...byRight.values()].sort((a, b) => (a.right < b.right ? -1 : 1));
};

/** What {@link applySignalApplications} applies observed GPC bindings to. */
export interface ApplySignalApplicationsInput {
	/** The applications to apply, one `signal` act per right. */
	applications: readonly SignalApplication[];
	/** The instant set as each act's `occurredAt`. */
	at: string;
	/** The policy whose signal bindings apply. */
	policy: ResolvedPolicy;
	/** The state to apply the acts to. */
	state: SessionState;
}

/**
 * Applies `applications` as verified `signal` acts on `state`, one per right,
 * for local evaluation without recording or sending anything.
 */
export const applySignalApplications = function applySignalApplications({
	applications,
	at,
	policy,
	state,
}: ApplySignalApplicationsInput): SessionState {
	let next = state;
	for (const { bindings, right } of applications) {
		({ state: next } = applyCommand(
			next,
			{
				action: 'signal',
				actor: { type: 'subject' },
				expectedRevision: next.revisions.device,
				observed: { pending: [], revisions: { ...next.revisions } },
				occurredAt: at,
				requestId: `observed:${right}`,
				scope: 'device',
				source: 'signal',
				target: { bindings, kind: 'signal', signal: 'gpc' },
				verification: 'verified',
			},
			{ policy }
		));
	}
	return next;
};

/**
 * Per-binding memory for record v4 (`firstSeenAt`, `optedBackInAt`,
 * `absentSinceOptBackIn`), taken from the mirror. Each acknowledgement replaces
 * the mirror's server part, so a refused or dropped act never leaves
 * `absentSinceOptBackIn` set.
 */
export const signalMemory = function signalMemory(
	state: SessionState,
	previous: Readonly<Record<string, StoredSignal>> = {}
): Record<string, StoredSignal> {
	const out: Record<string, StoredSignal> = {};
	for (const s of state.signals) {
		const key = signalKey(s.activity, s.right, s.scope);
		const firstSeenAt =
			s.firstSeenAt.startsWith('1970-') && previous[key]
				? previous[key].firstSeenAt
				: s.firstSeenAt;
		const entry: StoredSignal = { firstSeenAt };
		if (s.optedBackInAt !== undefined) {
			entry.optedBackInAt = s.optedBackInAt;
			entry.absentSinceOptBackIn = s.absentAfterOptBackIn === true;
		}
		out[key] = entry;
	}
	return out;
};
