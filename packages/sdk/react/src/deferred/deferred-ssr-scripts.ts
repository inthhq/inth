/**
 * SSR/commit-path plain-script registration for deferred roots. Kept separate
 * from `deferred-registry.model.ts` so client-rendered SPAs do not pull
 * `plain-scripts` into their first-load chunk.
 *
 * @packageDocumentation
 * @internal
 */

import type { ConsentKernel } from '@inth/sdk/engine';
import type { Script } from '@inth/sdk/modules/script-loader';
import {
	changedPlainScripts,
	claimPlainScripts,
	isPlainScript,
	releasePlainScripts,
} from '@inth/sdk/surface-actions/plain-scripts';

import { deferredEntryOf } from './deferred-registry.model';

/** @internal */
export const claimDeferredScripts = function claimDeferredScripts(
	kernel: ConsentKernel
): void {
	const entry = deferredEntryOf(kernel);
	for (const [get, owned] of entry?.sources ?? []) {
		if (owned && claimPlainScripts(get(), owned).length > 0) {
			entry?.request();
		}
	}
};

/** @internal */
export const setDeferredScriptStarter = function setDeferredScriptStarter(
	kernel: ConsentKernel,
	start: (scripts: readonly Script[]) => readonly string[] | undefined
): void {
	const entry = deferredEntryOf(kernel);
	if (entry) {
		entry.start = start;
		entry.plainOps = {
			changed: changedPlainScripts,
			claim: claimPlainScripts,
			isPlain: isPlainScript,
			release: releasePlainScripts,
		};
	}
};
