import type {
	BlockedRequestInfo,
	NetworkBlockerHandle,
	NetworkBlockerRule,
} from '@inth/sdk/modules/network-blocker';
import { holdNetworkRequests, NOT_HELD } from '@inth/sdk/modules/network-hold';
import type { NetworkHold } from '@inth/sdk/modules/network-hold';
import { isServer } from '@solidjs/web';
import { createEffect, createMemo, onCleanup, untrack } from 'solid-js';

import { useKernel } from '../context';
import type { UseNetworkBlockerOptions } from '../runtime/solid-consent-context.model';
import { read } from '../utils/accessors';
import type { MaybeAccessor } from '../utils/accessors';

const loadNetworkBlockerModule = () =>
	import('@inth/sdk/modules/network-blocker');

/**
 * Block `fetch` and XHR requests that match `rules` until the visitor's
 * consent allows them.
 *
 * Blocking starts when the hook is called in the browser: matching
 * requests wait from then on, including ones this component's children
 * send as they mount. The blocker loads after mount and decides each
 * waiting request. If the component is removed before the blocker loads,
 * nothing checked consent for the requests it held, so they fail as
 * blocked: a 451 response for `fetch`, a failed XHR. On the server the
 * hook does nothing.
 *
 * Prefer the provider's `networkBlocker` option. It starts blocking when
 * the provider is created, so it also covers components rendered before
 * this one.
 *
 * @param options - Rules and logging options, or an accessor of them. A
 * change to `rules` or `enabled` is applied to the running blocker; a
 * change to `logBlockedRequests` or `onRequestBlocked` replaces it.
 * @returns A handle to update rules or toggle blocking.
 * @throws {Error} When called outside an `InthProvider`.
 */
export const useNetworkBlocker = function useNetworkBlocker(
	options: MaybeAccessor<UseNetworkBlockerOptions>
): NetworkBlockerHandle {
	const kernel = useKernel();
	// Read once here; the effects below follow later changes.
	const initial = untrack(() => read(options));
	const live: {
		blocker: NetworkBlockerHandle | null;
		/** Held from the hook call until the first blocker takes it over. */
		early: NetworkHold | null;
		enabled: boolean | undefined;
		rules: NetworkBlockerRule[];
	} = {
		blocker: null,
		early: null,
		enabled: initial.enabled,
		rules: initial.rules,
	};

	const handle: NetworkBlockerHandle = {
		dispose() {
			live.blocker?.dispose();
			live.blocker = null;
		},
		setEnabled(enabled) {
			live.enabled = enabled;
			live.blocker?.setEnabled(enabled);
		},
		updateRules(next) {
			live.rules = next;
			live.blocker?.updateRules(next);
		},
	};
	// The memos and effects below are created on the server too, where the
	// effects never run, so the owners after them get the same hydration ids
	// on both sides.

	// Before any child renders, so a request a child sends as it mounts waits.
	if (!isServer && initial.enabled !== false) {
		live.early = holdNetworkRequests(initial.rules);
	}
	onCleanup(() => live.early?.block());

	const rules = createMemo(() => read(options).rules);
	const enabled = createMemo(() => read(options).enabled);
	const logBlockedRequests = createMemo(() => read(options).logBlockedRequests);
	const onRequestBlocked = createMemo(() => read(options).onRequestBlocked);

	createEffect(rules, (next) => handle.updateRules(next), { defer: true });
	createEffect(
		enabled,
		(next) => {
			if (next !== undefined) {
				handle.setEnabled(next);
			}
		},
		{ defer: true }
	);

	const claimHold = (): NetworkHold => {
		const { early } = live;
		live.early = null;
		if (early?.held) {
			return early;
		}
		// A disabled blocker gets a hold that holds nothing: without one it
		// would end every other caller's hold.
		return live.enabled === false ? NOT_HELD : holdNetworkRequests(live.rules);
	};

	createEffect(
		() => ({ log: logBlockedRequests(), onBlocked: onRequestBlocked() }),
		(config) => {
			const run: { created: NetworkBlockerHandle | null; stopped: boolean } = {
				created: null,
				stopped: false,
			};
			const hold = claimHold();
			void (async () => {
				let loaded: Awaited<ReturnType<typeof loadNetworkBlockerModule>>;
				try {
					loaded = await loadNetworkBlockerModule();
				} catch {
					// No blocker will decide the held requests: answer them as
					// blocked instead of holding them for good.
					hold.fail();
					return;
				}
				if (run.stopped) {
					return;
				}
				run.created = loaded.createNetworkBlocker({
					enabled: live.enabled,
					hold,
					kernel,
					logBlockedRequests: config.log,
					onRequestBlocked: config.onBlocked,
					rules: live.rules,
				});
				live.blocker = run.created;
			})();
			return () => {
				run.stopped = true;
				if (run.created && live.blocker === run.created) {
					run.created.dispose();
					live.blocker = null;
				}
				// A no-op once a blocker took the hold over.
				hold.block();
			};
		}
	);

	return handle;
};

export type {
	BlockedRequestInfo,
	NetworkBlockerHandle,
	NetworkBlockerRule,
	UseNetworkBlockerOptions,
};
