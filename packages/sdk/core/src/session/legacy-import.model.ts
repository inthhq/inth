/**
 * v3 import on the first contract-2 load (impl/sdk.md §3.8). Refusals and
 * opt-outs become restrictions at once; vendor denials become migrated
 * refusals of the vendor's base operation (D11). Category grants become
 * `legacy` decisions that count only once the server confirms them in
 * `State.grants`, so no grant opens a gate before `/state` answers.
 *
 * v1 and v3 kept an opt-out (a "do not sell or share") as a category
 * `false`. A purpose refusal closes no opt-out activity, so a refused
 * category also exercises every right the policy offers over an opt-out
 * activity of that purpose, as the v3 opt-out record's rights do.
 */

import type { Act } from '@inth/policy-packs/state';
import type {
	Activity,
	Purpose,
	ResolvedPolicy,
} from '@inth/policy-packs/types';
import type { OptOutRecord } from '@inth/sdk-schema/types';

import type {
	StoredConsentEnvelope,
	StoredVendorChoice,
} from './legacy-read/record-codec.model';
import type { ConsentSubject } from './legacy-read/types';
import type { StoredDecision } from './record-v4.model';
import { decisionKey } from './record-v4.model';

/**
 * A v3 opt-out record: the refused rights and when they were recorded. The
 * stored record carries `version: 1`; a hydrated one (`HydrationRecords`)
 * does not.
 */
export type V3OptOutRecord = OptOutRecord & {
	version?: 1;
	subject?: ConsentSubject;
};

export interface V3Records {
	envelope?: StoredConsentEnvelope | null;
	vendors?: StoredVendorChoice | null;
	optOut?: V3OptOutRecord | null;
}

export interface V3Import {
	/** Restrictive acts the mirror applies until the server state arrives. */
	restrictions: Act[];
	/** Category grants, kept as legacy decisions for the server to confirm. */
	legacyDecisions: Record<string, StoredDecision>;
	/** Whether anything was imported (the session then calls `/state`). */
	imported: boolean;
}

const RIGHT_ACTIVITIES: Readonly<Record<string, Activity>> = {
	limit_sensitive: 'sensitive-use',
	sale: 'sale',
	share: 'share',
	targeted_ads: 'targeted-ads',
};

/**
 * The old SDK stored an opt-out locally with `rights: []` until the backend
 * answered, treating an empty list as all three opt-out rights.
 */
const DEFAULT_OPT_OUT_RIGHTS: readonly string[] = [
	'sale',
	'share',
	'targeted_ads',
];

/**
 * A v3 instant; one a Date cannot hold reads as the epoch, so its
 * restriction still applies and a grant at it has long expired.
 */
const iso = (ms: number): string => {
	const date = new Date(ms);
	return Number.isNaN(date.getTime())
		? new Date(0).toISOString()
		: date.toISOString();
};

const migrationAct = function migrationAct(
	partial: Pick<Act, 'action' | 'target' | 'occurredAt' | 'requestId'>
): Act {
	return {
		actor: { type: 'system' },
		expectedRevision: 'pending:none',
		observed: {
			pending: [],
			revisions: { device: 'root', 'known-person': 'root' },
		},
		scope: 'device',
		source: 'migration',
		verification: 'legacy',
		...partial,
	};
};

/**
 * Rights over an activity the policy holds to an opt-out on a declared
 * operation serving `purpose` (a synthetic one stands for every activity,
 * and would opt the visitor out of more than that category).
 */
const optOutRightsOf = function optOutRightsOf(
	policy: ResolvedPolicy,
	purpose: Purpose
): string[] {
	const declared = new Set(
		policy.operations.filter((o) => !o.synthetic).map((o) => o.key)
	);
	const optOut = new Set(
		policy.constraints
			.filter((c) => c.requirement === 'opt-out' && declared.has(c.operation))
			.map((c) => `${c.operation}|${c.activity}`)
	);
	return policy.rights
		.filter((right) =>
			right.targets.some(
				(t) =>
					t.purpose === purpose && optOut.has(`${t.operation}|${t.activity}`)
			)
		)
		.map((right) => right.id);
};

export const importV3 = function importV3(
	records: V3Records,
	policy: ResolvedPolicy
): V3Import {
	const restrictions: Act[] = [];
	const legacyDecisions: Record<string, StoredDecision> = {};
	/** Rights to exercise, with when the opt-out was recorded. */
	const optedOut = new Map<string, string>();
	const categories = records.envelope?.categories ?? {};
	for (const [category, choice] of Object.entries(categories)) {
		if (choice === undefined) {
			continue;
		}
		const purpose = category as Purpose;
		const at = iso(choice.confirmedAt);
		const requestId = `v3:${purpose}`;
		if (choice.value) {
			legacyDecisions[
				decisionKey(
					`purpose:${purpose}`,
					purpose,
					undefined,
					'subject',
					'device'
				)
			] = { at, requestId, status: 'legacy', value: true };
		} else {
			restrictions.push(
				migrationAct({
					action: 'refuse',
					occurredAt: at,
					requestId,
					target: { kind: 'purposes', purposes: [purpose] },
				})
			);
			for (const right of optOutRightsOf(policy, purpose)) {
				optedOut.set(right, at);
			}
		}
	}
	const known = new Set(
		policy.operations.filter((o) => !o.synthetic).map((o) => o.key)
	);
	for (const vendor of records.vendors?.denied ?? []) {
		if (!known.has(vendor)) {
			continue;
		}
		restrictions.push(
			migrationAct({
				action: 'refuse',
				occurredAt: iso(records.vendors?.confirmedAt ?? 0),
				requestId: `v3:vendor:${vendor}`,
				target: { kind: 'operations', operations: [vendor] },
			})
		);
	}
	const { optOut } = records;
	if (optOut) {
		const rights =
			optOut.rights.length > 0 ? optOut.rights : DEFAULT_OPT_OUT_RIGHTS;
		const activities = new Set(
			rights.map((r) => RIGHT_ACTIVITIES[r]).filter(Boolean)
		);
		for (const right of policy.rights) {
			if (right.activities.some((a) => activities.has(a))) {
				optedOut.set(right.id, iso(optOut.recordedAt));
			}
		}
	}
	for (const right of policy.rights) {
		const at = optedOut.get(right.id);
		if (at !== undefined) {
			restrictions.push(
				migrationAct({
					action: 'opt-out',
					occurredAt: at,
					requestId: `v3:opt-out:${right.id}`,
					target: { kind: 'right', right: right.id },
				})
			);
		}
	}
	return {
		imported:
			restrictions.length > 0 || Object.keys(legacyDecisions).length > 0,
		legacyDecisions,
		restrictions,
	};
};
