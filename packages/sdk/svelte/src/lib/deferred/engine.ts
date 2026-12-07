/**
 * The SvelteKit `InthProvider`'s policies session engine in the browser:
 * loaded after first paint (or immediately for returning visitors / IAB /
 * blockers) to attach the live `ConsentSession` runtime.
 *
 * @packageDocumentation
 * @internal
 */
import type { ConsentProviderRuntime } from '@inth/sdk/runtime';

import { createOwnedRuntime } from '../create-owned-runtime';
import type { OwnedRuntimeOptions } from '../create-owned-runtime';
import type { InthProviderState } from '../manager-options.model';

/** What `InthProvider` read before it loaded the engine. @internal */
export interface RootEngineInput {
	/** `runtimeOptionsFor` the root's options. */
	options: OwnedRuntimeOptions;
	/** `data.consent`, from `loadConsent`. */
	state: InthProviderState;
}

/** The engine runtime. @internal */
export interface RootEngine {
	runtime: ConsentProviderRuntime;
}

/**
 * Builds the root's policies session runtime in the browser from the server's
 * state (`data.consent`).
 *
 * @returns The runtime, not started.
 * @internal
 */
export const createRootEngine = function createRootEngine(
	input: RootEngineInput
): RootEngine {
	const { options, state } = input;
	const projectUrl =
		options.projectUrl ?? state.projectUrl ?? state.routePrefix;
	const routePrefix = options.routePrefix ?? state.routePrefix;
	const overrides =
		state.overrides || options.overrides
			? { ...state.overrides, ...options.overrides }
			: undefined;
	const initialPrivacySignals =
		options.initialPrivacySignals ?? state.initialPrivacySignals;
	const runtimeOptions: OwnedRuntimeOptions = {
		...options,
		mode: state.mode,
	};
	if (overrides) {
		runtimeOptions.overrides = overrides;
	}
	if (initialPrivacySignals) {
		runtimeOptions.initialPrivacySignals = initialPrivacySignals;
	}
	if (projectUrl !== undefined) {
		runtimeOptions.projectUrl = projectUrl;
	}
	if (routePrefix !== undefined) {
		runtimeOptions.routePrefix = routePrefix;
	}
	return {
		runtime: createOwnedRuntime(runtimeOptions),
	};
};
