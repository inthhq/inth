/**
 * Reads IAB TCF applicability and store state for both contract 1 (legacy
 * `snapshot.iab` / `snapshot.policyRule.model === 'iab'`) and contract 2
 * (resolved `iab-tcf` adapter + TCF store on `client.runtime.iab`).
 */

import type { ConsentSnapshot, KernelIABState } from '@inth/sdk-core';

import type { ConsentClient } from '../consent-client.model';

/** Whether the resolved policy uses IAB TCF for this visitor. */
export const isIabActive = function isIabActive(
	snapshot: ConsentSnapshot
): boolean {
	if (snapshot.contract === 2) {
		return snapshot.policy?.adapters?.some((a) => a.kind === 'iab-tcf') === true;
	}
	return snapshot.policyRule.model === 'iab';
};

/**
 * Whether the IAB UI owns the first layer: under contract 2 only when the
 * resolved policy carries `iab-tcf` AND the session's first layer is `choice`.
 */
export const iabOwnsFirstLayer = function iabOwnsFirstLayer(
	snapshot: ConsentSnapshot
): boolean {
	if (snapshot.contract === 2) {
		return isIabActive(snapshot) && snapshot.firstLayer === 'choice';
	}
	return snapshot.policyRule.model === 'iab';
};

/**
 * Reads the current TCF state: from the TCF session store on contract 2, or
 * from `snapshot.iab` on contract 1.
 */
export const readIabState = function readIabState(
	client: Pick<ConsentClient, 'runtime'>,
	snapshot: ConsentSnapshot
): Readonly<KernelIABState> | null {
	if (snapshot.contract === 2) {
		return client.runtime.iab?.getState?.() ?? null;
	}
	return snapshot.iab;
};
