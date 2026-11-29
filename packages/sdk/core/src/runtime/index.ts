import type {
	ClearOnRevocationHandle,
	ClearOnRevocationOptions,
} from '../modules/clear-on-revocation/clear-on-revocation.model';
/**
 * `@inth/sdk/runtime` — the framework-agnostic consent runtime.
 *
 * A provider is two things: a kernel wired to every opt-in module, and a
 * component tree that renders it. This module is the first half. It builds
 * a kernel from the prepared server snapshot, then mounts persistence,
 * the script loader, network and iframe blockers, IAB, the callback bridge,
 * `window.__inthDebug` and the initial `init()` (or adopts a resolved prefetch) on
 * `start()`, and undoes all of it on `dispose()`.
 *
 * Two constructors share that lifecycle. `createConsentRuntime` is for a
 * host that configures once. `createConsentProviderRuntime` is for a
 * framework provider whose options follow its props: it adds `update()`,
 * the `enabled` toggle and a streamed `prefetch`, and takes the module
 * factories so the provider can load some on demand.
 *
 * Framework packages own reactivity and rendering; they do not re-derive
 * any of this. Hosts without a component tree (an Astro page whose islands
 * cannot share context, a SvelteKit root layout) create one runtime and
 * hand it to whatever renders.
 *
 * @example
 * ```ts
 * import { createConsentRuntime } from '@inth/sdk-core/runtime';
 *
 * const runtime = createConsentRuntime({
 *   projectUrl: '/api/inth',
 *   pkg: '@inth/astro',
 * });
 * runtime.start();
 * ```
 */
import { createIframeBlocker } from '../modules/iframe-blocker';
import type {
	NetworkBlockerHandle,
	NetworkBlockerOptions,
} from '../modules/network-blocker/network-blocker.model';
import { createPersistence } from '../modules/persistence';
import { watchRevocationReload } from '../modules/revocation-reload';
import { createScriptLoader } from '../modules/script-loader';
import { createWindowDebug } from '../modules/window-debug';
import { hosted } from '../transports/mode';
import { assembleConsentRuntime } from './assemble';
import type {
	ConsentRuntime,
	ConsentRuntimeModules,
	ConsentRuntimeOptions,
	WithProjectUrl,
} from './consent-runtime.model';
import { connectConsentSource } from './controls';
import { lazyRuntimeModule } from './lazy-runtime-module';
import { loadManifestRuntime } from './manifest-runtime-loader';
import { mountRuntimeIAB } from './mount-runtime-iab';
import { createSessionRuntimeWith } from './session-runtime';

export { connectConsentSource } from './controls';
export type { ConsentControlOptions } from './controls';
export { inferConsentCategories } from './create-runtime-kernel';

export type {
	ExternalConsentSource,
	ConsentRuntime,
	ConsentRuntimeIABFactory,
	ConsentRuntimeIABFactoryOptions,
	ConsentRuntimeGPPFactory,
	ConsentRuntimeGPPFactoryOptions,
	ConsentRuntimeGPPHandle,
	ConsentRuntimeIABHandle,
	ConsentProviderRuntime,
	ConsentProviderRuntimeOptions,
	ConsentRuntimeModules,
	ConsentRuntimeOptions,
	ConsentRuntimeUpdate,
	ExperimentalScriptRegistryOptions,
	GPPModuleLoader,
	RuntimeGPPOptions,
	RuntimeIABOptions,
	RuntimeContract,
	RuntimeNetworkBlockerOptions,
	RuntimePersistenceOptions,
	RuntimePrefetch,
	StreamedPrefetch,
	RuntimeScriptLoaderOptions,
	WithProjectUrl,
} from './consent-runtime.model';
export type { WireRuntimeCallbacksOptions } from './wire-runtime-callbacks';
export { wireRuntimeCallbacks } from './wire-runtime-callbacks';
export type {
	IABModuleLoader,
	IABSurfaceActions,
	LazyIABFactory,
} from './lazy-iab';
export { isIABConfigured } from './is-iab-configured';
export { createLazyIABFactory, iabSurfaceActions } from './lazy-iab';
export { lazyRuntimeModule } from './lazy-runtime-module';
export { loadManifestRuntime } from './manifest-runtime-loader';
export { mountRuntimeIAB } from './mount-runtime-iab';
export type { RuntimeIABMountOptions } from './mount-runtime-iab';
export { mountRuntimeGPP } from './mount-runtime-gpp';
export type { RuntimeGPPMountOptions } from './mount-runtime-gpp';

const loadClearOnRevocation = function loadClearOnRevocation(
	options: ClearOnRevocationOptions
): ClearOnRevocationHandle {
	return lazyRuntimeModule(async () => {
		const module = await import('../modules/clear-on-revocation');
		return module.createClearOnRevocation;
	})(options);
};

const loadNetworkBlocker = function loadNetworkBlocker(
	options: NetworkBlockerOptions
): NetworkBlockerHandle {
	return lazyRuntimeModule(async () => {
		const module = await import('../modules/network-blocker');
		return module.createNetworkBlocker;
	})(options);
};

/**
 * The module factories `createConsentRuntime` mounts. Pass them to
 * `createConsentProviderRuntime` to do the same, or spread them and swap
 * some for `lazyRuntimeModule`.
 *
 * Persistence, the script loader, the iframe blocker, window debug and the
 * revocation reload are imported statically. The network blocker and data
 * clearing are opt-in, so they load on demand: a page that configures
 * neither never downloads them. (A provider that loads every module on
 * demand uses `onDemandRuntimeModules` from `@inth/sdk/runtime/on-demand`,
 * whose chunks import nothing from the first load.) Matching
 * requests stay held from construction until the blocker has loaded and
 * decides them. Data clearing sweeps denied categories when it mounts, so a
 * revocation before it loaded is still cleared, a moment later.
 */
export const defaultRuntimeModules: ConsentRuntimeModules = {
	// Arrow functions rather than calls, so the object stays free of side
	// effects and a bundler drops it, and the modules it names, from a host
	// that never reads it.
	connectConsentSource,
	createClearOnRevocation: (options) => loadClearOnRevocation(options),
	createIframeBlocker,
	createNetworkBlocker: (options) => loadNetworkBlocker(options),
	createPersistence,
	createScriptLoader,
	createWindowDebug,
	hostedMode: (projectUrl) => hosted({ projectUrl }),
	loadManifestRuntime,
	mountIAB: mountRuntimeIAB,
	watchRevocationReload,
};

/**
 * Picks which runtime builder {@link createConsentRuntime} uses.
 *
 * - An explicit `contract` or a hosted backend (a `projectUrl` with no `mode`
 *   or `mode: hosted()`, or a transport factory whose `kind` is `'hosted'`)
 *   uses the policies session runtime, because the hosted backend answers in
 *   schema 3.
 * - Any other `mode` (`testing()`, `offline()`, `manifest()`, or a custom
 *   transport factory) uses {@link assembleConsentRuntime} so local and custom
 *   modes behave as before.
 * - An unconfigured call with no `contract`, no `projectUrl`, and no transport
 *   factory also goes to {@link assembleConsentRuntime}, where
 *   `requireTransportFactory` throws the missing-`projectUrl` error when
 *   enabled and preserves the lazy-rejecting disabled runtime when
 *   `enabled: false`.
 */
const usesSessionRuntime = function usesSessionRuntime(
	options: ConsentRuntimeOptions
): boolean {
	if (options.contract !== undefined) {
		return true;
	}
	const { mode } = options;
	if (typeof mode === 'function') {
		return mode.kind === 'hosted';
	}
	if (mode && 'transport' in mode && mode.transport) {
		return mode.transport.kind === 'hosted';
	}
	return options.projectUrl !== undefined;
};

/**
 * Creates a consent runtime: a kernel plus every opt-in module, wired.
 *
 * For a page-level host that configures once: the script tag, an Astro
 * page, a root layout sharing one runtime. It mounts
 * {@link defaultRuntimeModules}. A framework provider whose options follow
 * its props uses `createConsentProviderRuntime`, which adds `update()`, the
 * `enabled` toggle, a streamed `prefetch` and a choice of module loading.
 *
 * A site that reaches a hosted backend, or passes a `contract`, runs on the
 * policies session runtime. The other modes (`testing()`, `offline()`,
 * `manifest()`, a transport factory of the site's own) keep the runtime
 * they had.
 *
 * Construction preserves the prepared server snapshot. Storage hydration and
 * browser privacy-signal activation happen on start.
 *
 * Nothing else happens until {@link ConsentRuntime.start} is called.
 *
 * @throws {Error} When enabled with no `contract` and no transport factory (`projectUrl` or `mode`).
 *
 * @example
 * ```ts
 * const runtime = createConsentRuntime({
 *   createIAB,
 *   projectUrl: '/api/inth',
 *   iab: { cmpId: 123 },
 *   scripts: [{ category: 'measurement', id: 'ga', src: '...' }],
 * });
 * runtime.start();
 * // ... later
 * runtime.dispose();
 * ```
 */
export const createConsentRuntime = function createConsentRuntime(
	options: WithProjectUrl<ConsentRuntimeOptions>
): ConsentRuntime {
	return usesSessionRuntime(options)
		? createSessionRuntimeWith(options, defaultRuntimeModules)
		: assembleConsentRuntime(options, defaultRuntimeModules);
};
