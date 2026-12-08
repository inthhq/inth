import { subscribeToScriptDebugEvents } from '@inth/sdk/engine';
import type {
	Script,
	ScriptLoaderDebugEvent,
	ScriptLoaderHandle,
} from '@inth/sdk/modules/script-loader';
import { createEffect, onCleanup } from 'solid-js';

import { useConsentContext } from '../context';
import type { RegisteredScripts } from '../runtime/with-registered-scripts';
import { read } from '../utils/accessors';
import type { MaybeAccessor } from '../utils/accessors';

/** Options for {@link useScriptLoader}. */
export interface UseScriptLoaderOptions {
	/**
	 * Receives the script loader's lifecycle events for this hook's scripts.
	 * Read once, when the hook is called.
	 */
	onDebug?: (event: ScriptLoaderDebugEvent) => void;
	/**
	 * Set `false` to start every `scripts` entry after hydration. Kept for
	 * parity with `@inth/react`: `@inth/solid` has no server start, so every
	 * entry starts after mount whatever this is.
	 *
	 * @default true
	 */
	serverStart?: boolean;
}

/**
 * Load scripts a component decides at runtime, by consent category.
 *
 * The provider's `scripts` option covers scripts known when the app
 * starts. Use this for ones a component learns later, such as a tenant's
 * tag or a script a route needs. They join the provider's one script
 * loader, which loads each while its category is allowed and removes it
 * when consent is withdrawn, so a script never loads twice. They are
 * registered once the component has mounted and removed with it. On the
 * server the hook does nothing.
 *
 * @param scripts - The scripts, or an accessor of them; a change
 * reconciles.
 * @param options - `onDebug` for the loader's lifecycle events.
 * @returns A handle to replace the scripts, list the ones that loaded, or
 * remove them ahead of the component.
 * @throws {Error} When called outside an `InthProvider`.
 * @example
 * ```tsx
 * useScriptLoader(() => [posthog({ projectKey: props.tenant.posthogKey })]);
 * ```
 */
export const useScriptLoader = function useScriptLoader(
	scripts: MaybeAccessor<Script[]>,
	options: UseScriptLoaderOptions = {}
): ScriptLoaderHandle {
	const context = useConsentContext();
	const live: {
		disposed: boolean;
		registered: RegisteredScripts | null;
		scripts: readonly Script[];
	} = { disposed: false, registered: null, scripts: [] };

	const { onDebug } = options;
	// The provider's loader reports to the page's debug listeners; pass on
	// the events about this hook's scripts.
	const stopDebug = onDebug
		? subscribeToScriptDebugEvents((event) => {
				if (
					event.source === 'script-loader' &&
					live.scripts.some((script) => script.id === event.scriptId)
				) {
					onDebug(event as ScriptLoaderDebugEvent);
				}
			})
		: undefined;

	const handle: ScriptLoaderHandle = {
		dispose() {
			live.disposed = true;
			live.registered?.dispose();
			live.registered = null;
			stopDebug?.();
		},
		getLoadedScriptIds() {
			return live.registered?.getLoadedScriptIds() ?? [];
		},
		updateScripts(next) {
			if (live.disposed) {
				return;
			}
			live.scripts = next;
			if (live.registered) {
				live.registered.update(next);
			} else {
				live.registered = context.registerScripts(next);
			}
		},
	};

	createEffect(
		() => read(scripts),
		(next) => handle.updateScripts(next)
	);
	onCleanup(handle.dispose);

	return handle;
};

export type { Script, ScriptLoaderDebugEvent, ScriptLoaderHandle };
