/**
 * v3 import on the first contract-2 load (impl/sdk.md §3.8). Refusals and
 * opt-outs become restrictions at once; vendor denials become migrated
 * refusals of the vendor's base operation (D11). Category grants become
 * `legacy` decisions that count only once the server confirms them in
 * `State.grants`, so no grant opens a gate before `/state` answers.
 */

import type { Act } from '@inth/policy-packs/state';
import type {
	Activity,
	Purpose,
	ResolvedPolicy,
} from '@inth/policy-packs/types';

import type { ConsentSubject } from '../consent-record/types';
import type {
	StoredConsentEnvelope,
	StoredVendorChoice,
} from '../modules/persistence/record-codec';
import type { StoredDecision } from './record-v4.model';
import { decisionKey } from './record-v4.model';

/** A v3 opt-out record: the refused rights and when they were recorded. */
export interface V3OptOutRecord {
	version: 1;
	rights: ('sale' | 'share' | 'targeted_ads')[];
	method: 'button' | 'gpc' | 'api' | 'propagated';
	recordedAt: number;
	heldBy: 'device' | 'person' | 'both';
	subject?: ConsentSubject;
}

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
		contextIssuedAt: null,
		expectedRevision: 'pending:none',
		scope: 'device',
		source: 'migration',
		verification: 'legacy',
		...partial,
	};
};

export const importV3 = function importV3(
	records: V3Records,
	policy: ResolvedPolicy
): V3Import {
	const restrictions: Act[] = [];
	const legacyDecisions: Record<string, StoredDecision> = {};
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
		const activities = new Set(
			optOut.rights.map((r) => RIGHT_ACTIVITIES[r]).filter(Boolean)
		);
		for (const right of policy.rights) {
			if (right.activities.some((a) => activities.has(a))) {
				restrictions.push(
					migrationAct({
						action: 'opt-out',
						occurredAt: iso(optOut.recordedAt),
						requestId: `v3:opt-out:${right.id}`,
						target: { kind: 'right', right: right.id },
					})
				);
			}
		}
	}
	return {
		imported:
			restrictions.length > 0 || Object.keys(legacyDecisions).length > 0,
		legacyDecisions,
		restrictions,
	};
};
