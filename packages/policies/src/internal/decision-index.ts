import type { Grant, Refusal, SessionState } from '../state';
import type { Instant, OperationKey, ResolvedPolicy } from '../types';
import { compareToExact, pickExact } from './calendar';
import type { ExactInstant } from './calendar';

type Decisions = Pick<SessionState, 'grants' | 'refusals'>;
interface Bucket {
	grants: Grant[];
	refusals: Refusal[];
}
interface Expiry {
	grantedAt: Instant;
	deadline: ExactInstant | null;
	expired: boolean;
}

const index = Symbol('decision index');
interface Input {
	state: SessionState;
	policy: ResolvedPolicy;
	at: Instant;
	[index]?: { groups: Map<OperationKey, Bucket>; lastExpiry?: Expiry };
}
const empty: Decisions = { grants: [], refusals: [] };

/** Group decisions once per pass. Never retain the index on a visitor's state. */
export const indexDecisions = function indexDecisions<T extends Input>(
	input: T
): T {
	const { grants, refusals } = input.state;
	if (input[index] || (grants.length === 0 && refusals.length < 2)) {
		return input;
	}
	const groups = new Map<OperationKey, Bucket>();
	const bucket = (target: OperationKey): Bucket => {
		let rows = groups.get(target);
		if (!rows) {
			rows = { grants: [], refusals: [] };
			groups.set(target, rows);
		}
		return rows;
	};
	for (const grant of grants) {
		bucket(grant.target).grants.push(grant);
	}
	for (const refusal of refusals) {
		bucket(refusal.target).refusals.push(refusal);
	}
	return { ...input, [index]: { groups } };
};

/** Candidates only. Single gate calls can scan the original rows directly. */
export const decisionsFor = function decisionsFor(
	input: Input,
	key: OperationKey
): Decisions {
	const groups = input[index]?.groups;
	return groups ? (groups.get(key) ?? empty) : input.state;
};

export const candidateGrants = function candidateGrants(
	input: Input,
	key: OperationKey,
	purposeKey: OperationKey | undefined
): readonly Grant[] {
	const groups = input[index]?.groups;
	if (!groups) {
		return input.state.grants;
	}
	const direct = groups.get(key)?.grants;
	const purpose =
		purposeKey === undefined ? undefined : groups.get(purposeKey)?.grants;
	// When both kinds apply, the last expired or invalidated grant determines
	// the failure reason. Preserve the original order.
	if (!direct?.length) {
		return purpose ?? empty.grants;
	}
	return purpose?.length ? input.state.grants : direct;
};

/** A bulk grant shares one timestamp. The policy and clock are fixed for this pass. */
export const grantExpiry = function grantExpiry(
	input: Input,
	grantedAt: Instant
): Expiry {
	const pass = input[index];
	if (pass?.lastExpiry?.grantedAt === grantedAt) {
		return pass.lastExpiry;
	}
	const deadline = pickExact(
		grantedAt,
		input.policy.settings.consentMax ?? [],
		'earliest'
	);
	const expiry = {
		deadline,
		expired: deadline !== null && compareToExact(input.at, deadline) >= 0,
		grantedAt,
	};
	if (pass) {
		pass.lastExpiry = expiry;
	}
	return expiry;
};
