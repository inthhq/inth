import { CONSENT_REQUEST_HEADER_NAMES } from '@inth/sdk-schema/types';
import type { V3Manifest } from '@inth/sdk-schema/v3';

import type { HostedMode } from '../modes';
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
import { resolveManifestTerritory } from '../session/client-state';
import { createManifestTransport } from '../session/manifest';
import { policies } from '../session/policies';
import type { PoliciesOptions } from '../session/policies';
import { createV2Transport } from '../session/transport';
import type { FetchLike } from '../session/transport';
import { readHostedMode } from '../transports/hosted-modes.model';
import { manifestFactories } from '../transports/manifest-modes.model';
import { projectUrlOfManifest } from '../transports/manifest-url.model';
import { hosted } from '../transports/mode';
import { assembleConsentRuntime } from './assemble';
import type {
	ConsentRuntime,
	ConsentRuntimeModules,
	ConsentRuntimeOptions,
	RuntimeManifestMode,
	WithProjectUrl,
} from './consent-runtime.model';
import { connectConsentSource } from './controls';
import { lazyRuntimeModule } from './lazy-runtime-module';
import { loadManifestRuntime } from './manifest-runtime-loader';
import { mountRuntimeIAB } from './mount-runtime-iab';
import { mountAgentOnDemand } from './on-demand-agent';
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
	RuntimeManifestMode,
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
export type { RuntimeAgentMountOptions } from '../agent/types';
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
	mountAgent: mountAgentOnDemand,
	mountIAB: mountRuntimeIAB,
	watchRevocationReload,
};

interface PlainHostedMode extends HostedMode {
	readonly projectUrl?: string;
	readonly property?: string;
	readonly fetch?: typeof globalThis.fetch;
	readonly headers?: Record<string, string>;
	readonly initUrl?: string;
}

const isPlainHostedMode = (
	mode: ConsentRuntimeOptions['mode']
): mode is PlainHostedMode =>
	typeof mode === 'object' &&
	mode !== null &&
	'type' in mode &&
	mode.type === 'hosted';

const isManifestMode = (
	mode: ConsentRuntimeOptions['mode']
): mode is RuntimeManifestMode => {
	if (mode === undefined || mode === null) {
		return false;
	}
	if (typeof mode === 'function') {
		return (
			manifestFactories.has(mode) &&
			mode.kind !== 'custom' &&
			'type' in mode &&
			mode.type === 'manifest'
		);
	}
	return typeof mode === 'object' && 'type' in mode && mode.type === 'manifest';
};

const isV3ManifestSnapshot = (value: unknown): value is V3Manifest =>
	typeof value === 'object' &&
	value !== null &&
	(value as { schema?: unknown }).schema === 3;

const extractHostedModeOptions = function extractHostedModeOptions(
	mode: ConsentRuntimeOptions['mode']
): PlainHostedMode | undefined {
	if (typeof mode === 'function') {
		const factoryOptions = readHostedMode(mode);
		return factoryOptions ? { ...factoryOptions, type: 'hosted' } : undefined;
	}
	return isPlainHostedMode(mode) ? mode : undefined;
};

const INIT_HEADER_ALLOWLIST = new Set<string>(CONSENT_REQUEST_HEADER_NAMES);

const allowedInitHeaders = function allowedInitHeaders(
	headers: Record<string, string> | undefined
): Record<string, string> | undefined {
	if (!headers) {
		return undefined;
	}
	const allowed: Record<string, string> = {};
	let hasAny = false;
	for (const [name, value] of Object.entries(headers)) {
		const normalized = name.toLowerCase();
		if (INIT_HEADER_ALLOWLIST.has(normalized)) {
			allowed[normalized] = value;
			hasAny = true;
		}
	}
	return hasAny ? allowed : undefined;
};

const hostedSessionOptions = function hostedSessionOptions(
	options: ConsentRuntimeOptions,
	hostedOptions: PlainHostedMode
): ConsentRuntimeOptions | null {
	const projectUrl =
		options.projectUrl ??
		(typeof hostedOptions.projectUrl === 'string'
			? hostedOptions.projectUrl
			: undefined);
	if (
		projectUrl === undefined &&
		options.enabled !== false &&
		!options.consentSource
	) {
		return null;
	}
	const sessionOptions: PoliciesOptions = {};
	if (projectUrl !== undefined) {
		const initHeaders = allowedInitHeaders(hostedOptions.headers);
		const initUrl =
			typeof hostedOptions.initUrl === 'string' &&
			hostedOptions.initUrl.length > 0
				? hostedOptions.initUrl
				: undefined;
		sessionOptions.backendURL = projectUrl;
		// With nothing custom, the session builds its default transport, which
		// answers the first `/init` from the page's inline prefetch.
		if (
			hostedOptions.fetch !== undefined ||
			initHeaders !== undefined ||
			initUrl !== undefined
		) {
			sessionOptions.transport = createV2Transport({
				backendURL: projectUrl,
				fetch: hostedOptions.fetch as FetchLike | undefined,
				sdkPackage: options.sdkPackage ?? options.pkg,
				...(initHeaders !== undefined && { initHeaders }),
				...(initUrl !== undefined && { initUrl }),
			});
		}
	}
	if (typeof hostedOptions.property === 'string') {
		sessionOptions.property = hostedOptions.property;
	}
	return {
		...options,
		contract: policies(sessionOptions),
		projectUrl,
	};
};

const manifestSessionOptions = function manifestSessionOptions(
	options: ConsentRuntimeOptions,
	mode: RuntimeManifestMode
): ConsentRuntimeOptions | null {
	const projectUrl =
		options.projectUrl ??
		(typeof mode.projectUrl === 'string' ? mode.projectUrl : undefined) ??
		(typeof mode.manifestUrl === 'string' && mode.manifestUrl
			? projectUrlOfManifest(mode.manifestUrl)
			: undefined);
	if (projectUrl === undefined) {
		return options.enabled === false || options.consentSource ? options : null;
	}
	const territory = resolveManifestTerritory(mode, options.overrides);
	const manifestOptions: Parameters<typeof createManifestTransport>[0] = {
		backendURL: projectUrl,
		fetch: mode.fetch as FetchLike | undefined,
		headers: mode.headers,
		sdkPackage: options.sdkPackage ?? options.pkg,
	};
	if (typeof mode.manifestUrl === 'string' && mode.manifestUrl.length > 0) {
		manifestOptions.manifestUrl = mode.manifestUrl;
	}
	if (territory !== undefined) {
		manifestOptions.territory = territory;
	}
	if (mode.source !== 'runtime' && isV3ManifestSnapshot(mode.snapshot)) {
		manifestOptions.snapshot = mode.snapshot;
	}
	const sessionOptions: PoliciesOptions = {
		backendURL: projectUrl,
		transport: createManifestTransport(manifestOptions),
	};
	if (typeof mode.property === 'string') {
		sessionOptions.property = mode.property;
	}
	return {
		...options,
		contract: policies(sessionOptions),
		projectUrl,
	};
};

/**
 * Resolves `options` for the schema-3 policies session runtime, or returns
 * `null` when {@link assembleConsentRuntime} owns the options instead.
 *
 * - An explicit `contract`: policies session runtime as-is.
 * - Omitted `mode` with `projectUrl`: policies session runtime with default
 *   hosted transport.
 * - `mode: hosted()` / `hosted({ projectUrl, property, fetch, headers })`
 *   (plain data from `@inth/sdk/modes` or factory from `@inth/sdk/transports`):
 *   policies session runtime over `createV2Transport`.
 * - `mode: manifest(...)` (plain data from `@inth/sdk` / `@inth/sdk/modes` or
 *   `BrowserManifestModeFactory` from `@inth/sdk/transports/manifest-browser`):
 *   policies session runtime over `createManifestTransport`.
 * - `testing()`, a custom `ProviderTransportFactory`, or missing
 *   `projectUrl` when enabled: {@link assembleConsentRuntime}.
 */
const resolveSessionRuntimeOptions = function resolveSessionRuntimeOptions(
	options: ConsentRuntimeOptions
): ConsentRuntimeOptions | null {
	if (options.contract !== undefined) {
		return options;
	}
	const { mode } = options;
	if (mode === undefined) {
		return options.projectUrl === undefined ? null : options;
	}
	const hostedOptions = extractHostedModeOptions(mode);
	if (hostedOptions !== undefined) {
		return hostedSessionOptions(options, hostedOptions);
	}
	if (isManifestMode(mode)) {
		return manifestSessionOptions(options, mode);
	}
	return null;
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
 * A site that passes a `projectUrl`, `contract`, `mode: hosted(...)`, or
 * `mode: manifest(...)` runs on the policies session runtime. Callers that
 * pass `testing()` or a custom transport factory keep the
 * contract-1 runtime.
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
 *   scripts: [{ category: 'analytics', id: 'ga', src: '...' }],
 * });
 * runtime.start();
 * // ... later
 * runtime.dispose();
 * ```
 */
export const createConsentRuntime = function createConsentRuntime(
	options: WithProjectUrl<ConsentRuntimeOptions>
): ConsentRuntime {
	const sessionOptions = resolveSessionRuntimeOptions(options);
	return sessionOptions === null
		? assembleConsentRuntime(options, defaultRuntimeModules)
		: createSessionRuntimeWith(sessionOptions, defaultRuntimeModules);
};
