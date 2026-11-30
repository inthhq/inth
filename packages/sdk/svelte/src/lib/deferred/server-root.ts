/**
 * The SvelteKit `InthProvider`'s server render: creates the server runtime
 * and plans the first-paint boot data left in the HTML for hydration.
 *
 * `InthProvider` imports it as `#server-root`, which resolves to
 * `server-root-browser.ts` in browser builds.
 *
 * @packageDocumentation
 * @internal
 */
import type { ConsentProviderRuntime } from '@inth/sdk/runtime';

import { createOwnedRuntime } from '../create-owned-runtime';
import type { OwnedRuntimeOptions } from '../create-owned-runtime';
import type { InthProviderState } from '../manager-options.model';
import { modulePreloadMarker } from '../module-preload-marker';
import type { ProviderOptionsInput } from '../resolve-provider-options';
import { planServerBoot } from './plan-server-boot';

/** What a server render of SvelteKit's `InthProvider` renders with. @internal */
export interface ServerRoot {
	runtime: ConsentProviderRuntime;
	/** The boot data's markup. */
	boot: string;
	/** The preload marker: the engine's chunk unless the engine may wait. */
	preloadMarker: string;
}

/**
 * Builds the server's policies session runtime and boot data for one render.
 *
 * @internal
 */
export const createServerRoot = function createServerRoot(input: {
	state: InthProviderState;
	options: ProviderOptionsInput;
	runtimeOptions: OwnedRuntimeOptions;
}): ServerRoot {
	const { options, runtimeOptions, state } = input;
	const projectUrl =
		runtimeOptions.projectUrl ?? state.projectUrl ?? state.routePrefix;
	const routePrefix = runtimeOptions.routePrefix ?? state.routePrefix;
	const overrides =
		state.overrides || runtimeOptions.overrides
			? { ...state.overrides, ...runtimeOptions.overrides }
			: undefined;
	const initialPrivacySignals =
		runtimeOptions.initialPrivacySignals ?? state.initialPrivacySignals;
	const ownOptions: OwnedRuntimeOptions = {
		...runtimeOptions,
		mode: state.mode,
	};
	if (overrides) {
		ownOptions.overrides = overrides;
	}
	if (initialPrivacySignals) {
		ownOptions.initialPrivacySignals = initialPrivacySignals;
	}
	if (projectUrl !== undefined) {
		ownOptions.projectUrl = projectUrl;
	}
	if (routePrefix !== undefined) {
		ownOptions.routePrefix = routePrefix;
	}
	const runtime = createOwnedRuntime(ownOptions);
	const planned = planServerBoot(state.firstPaint, options);
	return {
		boot: planned.html,
		preloadMarker: planned.defer
			? ''
			: modulePreloadMarker(options, { engine: true }),
		runtime,
	};
};
