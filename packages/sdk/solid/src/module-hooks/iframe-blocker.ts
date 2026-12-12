import type { IframeBlockerHandle } from '@inth/sdk/modules/iframe-blocker';
import { createEffect, createMemo } from 'solid-js';

import { useKernel } from '../context';
import { read } from '../utils/accessors';
import type { MaybeAccessor } from '../utils/accessors';

const loadIframeBlockerModule = () =>
	import('@inth/sdk/modules/iframe-blocker');

/** Options for {@link useIframeBlocker}. */
export interface UseIframeBlockerOptions {
	/**
	 * Skip the first scan of the page and the observer, to reconcile only
	 * when `processAllIframes()` is called.
	 */
	disableAutomaticBlocking?: boolean;
}

/**
 * Run an iframe blocker on the provider's kernel: an iframe with
 * `data-category` or `data-vendor` keeps its `src` in `data-src` until
 * consent allows it.
 *
 * The blocker loads after the component mounts and is disposed with it. On
 * the server the hook does nothing.
 *
 * The provider already runs an iframe blocker unless its `iframeBlocker`
 * option is `false`. Use this hook when the provider's is off, or to
 * reconcile by hand through `processAllIframes()`.
 *
 * @param options - Blocker options, or an accessor of them. A change to
 * `disableAutomaticBlocking` replaces the blocker.
 * @returns A handle; `processAllIframes()` reaches the blocker once it has
 * loaded.
 * @throws {Error} When called outside an `InthProvider`.
 */
export const useIframeBlocker = function useIframeBlocker(
	options: MaybeAccessor<UseIframeBlockerOptions> = {}
): IframeBlockerHandle {
	const kernel = useKernel();
	// The loaded blocker, once its chunk has arrived.
	const live: { blocker: IframeBlockerHandle | null } = { blocker: null };

	const handle: IframeBlockerHandle = {
		dispose() {
			live.blocker?.dispose();
			live.blocker = null;
		},
		processAllIframes() {
			live.blocker?.processAllIframes();
		},
	};
	// The memos and effects below are created on the server too, where the
	// effects never run, so the owners after them get the same hydration ids
	// on both sides.

	const disableAutomaticBlocking = createMemo(
		() => read(options).disableAutomaticBlocking
	);
	createEffect(disableAutomaticBlocking, (disabled) => {
		const run: { created: IframeBlockerHandle | null; stopped: boolean } = {
			created: null,
			stopped: false,
		};
		void (async () => {
			const { createIframeBlocker } = await loadIframeBlockerModule();
			if (run.stopped) {
				return;
			}
			run.created = createIframeBlocker({
				disableAutomaticBlocking: disabled,
				kernel,
			});
			live.blocker = run.created;
		})();
		return () => {
			run.stopped = true;
			if (run.created && live.blocker === run.created) {
				run.created.dispose();
				live.blocker = null;
			}
		};
	});

	return handle;
};

export type { IframeBlockerHandle };
