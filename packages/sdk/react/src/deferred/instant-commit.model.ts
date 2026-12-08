/**
 * A deferred root's instant commit: a banner or dialog save recorded on the
 * stand-in kernel in the tap's own task, before any chunk loads.
 *
 * In the first-load chunk, so it is small. For a visitor with no stored
 * choice (`planInstantCommit` says which), it starts the plain scripts the
 * choice allows, then gives the stand-in the committed snapshot, whose
 * listeners (`useSnapshot`) hear it at once. Storage, the save, the root's
 * callbacks and events follow from the commit chunk (`commit.ts`), which
 * the caller loads next and which takes this commit over.
 *
 * @packageDocumentation
 * @internal
 */

import {
	generateUuidV7,
	hasStoredClearEpoch,
	pendingIsInert,
	planInstantCommit,
} from '@inth/sdk/surface-actions/instant-commit';
import type { InstantCommit } from '@inth/sdk/surface-actions/instant-commit';
import { startPlainScripts } from '@inth/sdk/surface-actions/plain-scripts';

import type { DeferredKernelHandle } from './create-deferred-kernel';
import type { DeferredCommitConfig } from './deferred-committed.model';
import { deferredScripts } from './deferred-registry.model';
import { claimDeferredScripts } from './deferred-ssr-scripts';

export { startPlainScripts } from '@inth/sdk/surface-actions/plain-scripts';

/**
 * What an instant commit reads from storage and the clock, read ahead of
 * the tap so the tap's task does not wait on storage. A clear epoch stored
 * after this is caught by the commit chunk, which hands the save to the
 * engine.
 *
 * @internal
 */
export interface InstantCommitAhead {
	clearEpoch: boolean;
	/** Recorded only when the visitor has no subject id. */
	subjectId: string;
}

/**
 * Reads what {@link commitInstantly} needs from storage, ahead of a tap.
 *
 * @internal
 */
export const readAheadOfTap = function readAheadOfTap(
	config: DeferredCommitConfig
): InstantCommitAhead {
	return {
		clearEpoch: hasStoredClearEpoch(config.storageConfig),
		subjectId: generateUuidV7(),
	};
};

/**
 * Commits a save on the stand-in now, when it is the short case: the
 * granted plain scripts start first, so their requests leave at the tap,
 * then the stand-in's listeners hear the committed snapshot. Returns `null`
 * and changes nothing otherwise; the commit chunk or the engine records
 * it then. The caller must check the engine has not attached.
 *
 * @param choice - What `commands.save` was called with.
 * @param actionAt - Epoch milliseconds of the tap.
 * @param ahead - From {@link readAheadOfTap}; read now when absent.
 * @returns The commit, for `commitEarlyTap` to complete, or `null`.
 * @internal
 */
export const commitInstantly = function commitInstantly(
	handle: DeferredKernelHandle,
	config: DeferredCommitConfig,
	choice: unknown,
	actionAt: number,
	ahead: InstantCommitAhead = readAheadOfTap(config)
): InstantCommit | null {
	if (!pendingIsInert(handle) || ahead.clearEpoch) {
		return null;
	}
	const plan = planInstantCommit({
		actionAt,
		choice,
		snapshot: handle.kernel.getSnapshot(),
		subjectId: ahead.subjectId,
	});
	if (!plan) {
		return null;
	}
	startPlainScripts(
		[...deferredScripts(handle.kernel), ...(config.scripts ?? [])],
		plan.snapshot,
		config.nonce,
		config.reserved
	);
	// The hooks whose scripts it started hold them from this task on.
	claimDeferredScripts(handle.kernel);
	return handle.commit(plan.snapshot, []) ? plan : null;
};
