/**
 * Session-aware IAB save helper for Svelte IAB surfaces.
 * Delegates to `@inth/sdk/session`'s `saveSessionIABSurface`.
 *
 * @internal
 */
import type { ConsentKernel, SaveResult } from '@inth/sdk/engine';
import type { ConsentRuntimeIABHandle } from '@inth/sdk/runtime';
import { saveSessionIABSurface as saveSessionIABSurfaceCore } from '@inth/sdk/session';

export const saveSessionIABSurface = function saveSessionIABSurface(
	kernel: ConsentKernel,
	handle: ConsentRuntimeIABHandle | null,
	save: () => Promise<void> | void,
	onError?: (error: unknown) => void
): Promise<SaveResult> {
	return saveSessionIABSurfaceCore({
		getState: () => handle?.getState?.(),
		kernel,
		onError,
		save: async () => {
			await save();
			return undefined;
		},
	});
};
