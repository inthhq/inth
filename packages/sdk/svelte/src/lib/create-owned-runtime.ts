/**
 * The policies session runtime a Svelte provider creates for itself.
 *
 * Built directly on `createSessionRuntimeWith` and `createOwnedSessionRuntime`
 * from `@inth/sdk/session`.
 *
 * @packageDocumentation
 * @internal
 */

import { watchRevocationReload } from '@inth/sdk/engine';
import { createIframeBlocker } from '@inth/sdk/modules/iframe-blocker';
import { createWindowDebug } from '@inth/sdk/modules/window-debug';
import { lazyRuntimeModule } from '@inth/sdk/runtime';
import type {
	ConsentProviderRuntime,
	ConsentRuntime,
	ConsentRuntimeOptions,
} from '@inth/sdk/runtime';
import {
	mountRuntimeIAB,
	onDemandRuntimeModules,
} from '@inth/sdk/runtime/on-demand';
import { createSessionRuntimeWith } from '@inth/sdk/runtime/session';
import type { SessionRuntimeModules } from '@inth/sdk/runtime/session';
import {
	acceptedSessionExperiment,
	createOwnedSessionRuntime,
} from '@inth/sdk/session';

import { firstPaintPayloadOf } from './first-paint.model';
import type { SerializedFirstPaint } from './first-paint.model';
import type { ConsentManagerOptions } from './manager-options.model';
import { resolveSessionMode } from './selected-mode';
import type { ResolveSessionModeInput } from './selected-mode';

const SESSION_MODULES: SessionRuntimeModules = {
	...onDemandRuntimeModules,
	createIframeBlocker,
	createWindowDebug,
	mountIAB: mountRuntimeIAB,
	watchRevocationReload,
};

/** Options accepted by {@link createOwnedRuntime}. @internal */
export type OwnedRuntimeOptions = Omit<
	ConsentRuntimeOptions,
	'firstPaint' | 'mode' | 'prefetch' | 'userConsent'
> &
	ResolveSessionModeInput & {
		/** The server-resolved first paint; its compact payload seeds the kernel. */
		firstPaint?: SerializedFirstPaint;
	};

/**
 * Creates a configure-once policies session runtime for apps using
 * `createConsentRuntime()` from `@inth/svelte`.
 */
export const createSessionConsentRuntime = function createSessionConsentRuntime(
	options: Omit<ConsentManagerOptions, 'firstPaint'> &
		Partial<Pick<ConsentRuntimeOptions, 'createIAB' | 'loadGPP' | 'pkg'>>
): ConsentRuntime {
	const resolved = resolveSessionMode(options);
	const runtimeOptions: ConsentRuntimeOptions = {
		...(options as unknown as ConsentRuntimeOptions),
		contract: resolved.contract,
		mode: undefined,
		pkg: options.pkg ?? '@inth/svelte',
		projectUrl: resolved.projectUrl,
	};
	return createSessionRuntimeWith(runtimeOptions, SESSION_MODULES);
};

/**
 * Creates the policies session provider runtime that `<InthProvider>` owns.
 *
 * @param holdScriptLoader - Holds the script loader until it settles. The
 * static-banner shell passes one that settles once a tap on the static
 * banner has replayed into the session, so the loader adopts the scripts
 * the tap started instead of removing them and inserting them again.
 * @internal
 */
export const createOwnedRuntime = function createOwnedRuntime(
	options: OwnedRuntimeOptions,
	holdScriptLoader?: PromiseLike<unknown>
): ConsentProviderRuntime {
	const pkg = options.pkg ?? '@inth/svelte';
	const modules: SessionRuntimeModules = holdScriptLoader
		? {
				...SESSION_MODULES,
				createScriptLoader: lazyRuntimeModule(async () => {
					await holdScriptLoader;
					return SESSION_MODULES.createScriptLoader;
				}),
			}
		: SESSION_MODULES;
	const resolved = resolveSessionMode({ ...options, pkg });
	// A definition the session refuses would throw while the provider mounts.
	const experiment = acceptedSessionExperiment(options.experiment, pkg);

	return createOwnedSessionRuntime(options, {
		buildRuntime: (isEnabled, callbacks) =>
			createSessionRuntimeWith(
				{
					...(options as unknown as ConsentRuntimeOptions),
					callbacks,
					contract: resolved.contract,
					enabled: isEnabled,
					experiment,
					// The core runtime takes the compact payload, not the SvelteKit wrapper
					firstPaint: firstPaintPayloadOf(options.firstPaint),
					mode: undefined,
					pkg,
					projectUrl: resolved.projectUrl,
				},
				modules
			),
		mergeUpdate: true,
		pkg,
	}) as unknown as ConsentProviderRuntime;
};
