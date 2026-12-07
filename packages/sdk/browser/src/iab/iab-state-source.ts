/**
 * Reads IAB TCF applicability and store state for a policies session client.
 */

import type { ConsentSnapshot, KernelIABState } from '@inth/sdk-core';

import type { ConsentClient } from '../consent-client.model';

/** Whether the resolved policy uses IAB TCF for this visitor. */
export const isIabActive = function isIabActive(
	snapshot: ConsentSnapshot
): boolean {
	return snapshot.policy?.adapters?.some((a) => a.kind === 'iab-tcf') === true;
};

/**
 * Whether the IAB UI owns the first layer: when the resolved policy carries
 * `iab-tcf` and either the session's first layer is `choice`, or the IAB
 * module has to ask the visitor again (`askAgain`).
 */
export const iabOwnsFirstLayer = function iabOwnsFirstLayer(
	snapshot: ConsentSnapshot,
	iabState: Readonly<KernelIABState> | null
): boolean {
	return (
		isIabActive(snapshot) &&
		(snapshot.firstLayer === 'choice' || iabState?.askAgain === true)
	);
};

/** Reads the current TCF state from the TCF session store. */
export const readIabState = function readIabState(
	client: Pick<ConsentClient, 'runtime'>,
	_snapshot: ConsentSnapshot
): Readonly<KernelIABState> | null {
	return client.runtime.iab?.getState?.() ?? null;
};
