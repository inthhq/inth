/**
 * How the two `InthProvider` components, from `@inth/svelte` and
 * `@inth/svelte/kit`, read their props: top-level options merged over
 * `options`, and the runtime options they hand the session runtime.
 *
 * @packageDocumentation
 * @internal
 */

import type { ConsentRuntime } from '@inth/sdk/runtime';
import type { Snippet } from 'svelte';

import { isIABConfigured, lazyCreateIAB, loadGPP } from './lazy-create-iab';
import type { ConsentManagerOptions } from './manager-options.model';

/** Provider options before `mode` is known. @internal */
export type ProviderOptionsInput = Omit<ConsentManagerOptions, 'mode'> & {
	mode?: ConsentManagerOptions['mode'];
	routePrefix?: string;
};

/** Props every provider takes besides its options. @internal */
export interface ProviderRuntimeProps {
	children?: Snippet;
	/**
	 * An externally owned runtime to render instead of creating one.
	 *
	 * The provider neither starts nor disposes a runtime it did not create —
	 * the owner does both.
	 */
	runtime?: ConsentRuntime;
}

const mergeDefinedOptions = function mergeDefinedOptions(
	base: ProviderOptionsInput,
	overrides: ProviderOptionsInput
): ProviderOptionsInput {
	const merged = { ...base };
	for (const [key, value] of Object.entries(overrides) as [
		keyof ConsentManagerOptions,
		ConsentManagerOptions[keyof ConsentManagerOptions],
	][]) {
		if (value !== undefined) {
			merged[key] = value as never;
		}
	}
	return merged;
};

/**
 * A provider's options: its top-level props over `options`, without the
 * props that are not options.
 *
 * @internal
 */
export const resolveProviderOptions = function resolveProviderOptions(
	props: ProviderOptionsInput &
		ProviderRuntimeProps & { options?: ProviderOptionsInput }
): ProviderOptionsInput {
	const {
		children: _children,
		runtime: _runtime,
		options: nestedOptions = {},
		...topLevelOptions
	} = props;
	return mergeDefinedOptions(nestedOptions, topLevelOptions);
};

/**
 * The options a provider hands `createOwnedRuntime`: its own, with the lazy
 * session IAB and GPP loaders and the package name.
 *
 * @internal
 */
export const runtimeOptionsFor = function runtimeOptionsFor(
	options: ProviderOptionsInput
) {
	return {
		...options,
		createIAB: isIABConfigured(options.iab) ? lazyCreateIAB : undefined,
		loadGPP,
		pkg: '@inth/svelte',
	};
};
