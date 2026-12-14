'use client';

import {
	applyExperimentAssignment,
	applyExperimentTheme,
	hostExperiment,
	watchRevocationReload,
} from '@inth/sdk/engine';
import type {
	AllConsentNames,
	Callbacks,
	ClearOnRevocationConfig,
	ConsentExperiment,
	ConsentKernel,
	ConsentPresentation,
	HostedMode,
	I18nConfig,
	KernelOverrides,
	KernelUser,
	LegalLinks,
	StorageConfig,
	User,
	Vendor,
} from '@inth/sdk/engine';
import type { ManifestMode, TestingMode } from '@inth/sdk/modes';
import type { Script } from '@inth/sdk/modules/script-loader';
import { createWindowDebug } from '@inth/sdk/modules/window-debug';
import type {
	ConsentControlOptions,
	ConsentRuntime,
	ConsentRuntimeOptions,
	RuntimeContract,
} from '@inth/sdk/runtime';
import { lazyRuntimeModule } from '@inth/sdk/runtime/provider';
import { createSessionRuntimeWith } from '@inth/sdk/runtime/session';
import type { SessionRuntimeModules } from '@inth/sdk/runtime/session';
import {
	acceptedSessionExperiment,
	assertRemovedOptionsAbsent,
	createOwnedSessionRuntime as createOwnedSessionRuntimeBase,
	firstPaintPayload,
	isRuntimeContract,
	lazyTransport,
	policies,
	resolveManifestTerritory,
	sessionRuntimeLoader,
	territoryRequestHeaders,
} from '@inth/sdk/session';
import type {
	FetchLike,
	FirstPaint,
	FirstPaintPayload,
	OwnedSessionRuntime,
	PoliciesOptions,
	V2Transport,
} from '@inth/sdk/session';
import {
	mergePolicyAppearanceTheme,
	warnOnUnappliedThemeTokens,
} from '@inth/sdk/ui/theme';
import type { PolicyAppearance } from '@inth/sdk/ui/theme';
import { applyThemeSlots } from '@inth/sdk/ui/utils';
import type { ReactNode } from 'react';
import {
	useCallback,
	useEffect,
	useLayoutEffect,
	useMemo,
	useReducer,
	useState,
	useSyncExternalStore,
} from 'react';

import { KernelContext, ProviderServicesContext } from './context';
import type { ProviderServices } from './context';
import { ExternalIABProvider } from './external-iab-provider';
import { useColorScheme } from './hooks/use-color-scheme';
import type {
	UseNetworkBlockerOptions,
	UsePersistenceOptions,
	UseScriptLoaderOptions,
} from './module-hooks';
import { createIframeBlockerOnDemand } from './module-hooks/iframe-blocker';
import type { UseIframeBlockerOptions } from './module-hooks/iframe-blocker';
import { UNCOMMITTED_HOLD_MS } from './module-hooks/use-early-network-hold';
import { SessionSurfaceBridge } from './session/consent-session-provider';
import type { ReactTestingMode, TestingModeOptions } from './testing';
import { V3ThemeProvider } from './theme-provider';
import type { ReactManifestMode } from './transports/manifest';
import type { ReactComponentSlots } from './types/react-slots.model';
import type { ReactUIOptions } from './types/react-ui-options.model';
import type { V3UIConfigValue } from './use-ui-config';
import type { DialogPreload } from './warm-dialog-chunk';

/** Replaced by the app's bundler; see the development warnings below. */
declare const process: { env: { NODE_ENV?: string } };

/** Events emitted by the mounted provider without snapshot-derived consent aliases. */
export type InthProviderCallbacks = Pick<
	Callbacks,
	| 'onChoiceRecorded'
	| 'onPermissionsChanged'
	| 'onSurfaceShown'
	| 'onError'
	| 'onBeforeConsentRevocationReload'
>;

/** Modes accepted by {@link InthProviderOptions.mode}. */
export type InthProviderMode =
	| HostedMode
	| ManifestMode
	| ReactManifestMode
	| TestingMode
	| ReactTestingMode;

export interface InthProviderOptions
	extends
		ConsentControlOptions,
		Pick<
			ReactUIOptions,
			| 'colorScheme'
			| 'disableAnimation'
			| 'noStyle'
			| 'scrollLock'
			| 'theme'
			| 'trapFocus'
		> {
	enabled?: boolean;
	presentation?: ConsentPresentation;
	/**
	 * A/B experiment on prompt/preferences presentation. Initial-only: remount
	 * the provider to change the experiment.
	 */
	experiment?: ConsentExperiment;
	/**
	 * Content Security Policy nonce applied to DOM nodes Inth injects.
	 */
	nonce?: string;
	/**
	 * Whether the stock surfaces render their own stylesheets.
	 * @default true
	 */
	styles?: boolean;
	/**
	 * Backend URL, relative (`/api/inth`) or absolute: your Inth project
	 * URL, or the route that proxies it. Required unless `mode` is
	 * `testing()`, `contract` supplies its own backend/transport/policy,
	 * `consentSource` is set, or `enabled` is `false`. Initial-only.
	 */
	projectUrl?: string;
	/**
	 * Same-origin consent route prefix (such as `/api/inth`) mounted by a
	 * server-framework adapter. Routes browser reads (`/v1/consent/init`, or
	 * `/v1/consent/manifest` and `/v1/consent/wording` under
	 * `manifest({ resolve: 'browser' })`) through this prefix while keeping
	 * writes on `projectUrl` unless `proxy` is enabled. Initial-only.
	 */
	routePrefix?: string;
	/**
	 * How the visitor's policy is resolved. Initial-only.
	 *
	 * - Omitted, or `hosted()`: ask `${projectUrl}/v1/consent/init`.
	 * - `manifest()` from `@inth/react/modes`: resolve from `/v1/consent/manifest`
	 *   and `/v1/consent/wording` with fallback to `/v1/consent/init`.
	 * - `testing()` from `@inth/react/testing`: resolve policies in memory with
	 *   no backend, for tests. Throws in production builds.
	 */
	mode?: InthProviderMode;
	/**
	 * Policies session contract from `policies({ ... })` in `@inth/sdk/session`
	 * (or `@inth/react`) to pass session options such as `transport`, `policy`,
	 * `onIdentityTokenExpired`, `storage`, or `age`. Optional: the provider
	 * always runs the policies session by default.
	 */
	contract?: RuntimeContract;
	/**
	 * Refresh an expired signed-in `identityToken`. Forwarded to `policies()`.
	 */
	onIdentityTokenExpired?: PoliciesOptions['onIdentityTokenExpired'];
	/**
	 * Server-resolved first paint from `resolveFirstPaint()` or
	 * `firstPaintForRequest()` so SSR and first client render agree without a
	 * banner flash or hydration mismatch.
	 */
	firstPaint?: FirstPaint | FirstPaintPayload;
	/**
	 * Whether `ConsentBanner` renders on the server once the root's streamed
	 * `state` resolves, so it arrives in the same response, in a later
	 * chunk, before the page hydrates. Read by the roots that take a
	 * `state` promise (`@inth/nextjs`, `@inth/tanstack-start`). It shows
	 * only when the resolved policy shows a banner for this visitor. Set
	 * `false` to mount the banner after hydration instead. No effect when
	 * `state` is not a promise. Use the same value on the server and in the
	 * browser.
	 *
	 * @default true
	 */
	streamBanner?: boolean;
	/**
	 * Where the visitor's choice is stored. Read once at mount.
	 */
	storageConfig?: StorageConfig;
	/** Signed-in user identity (`{ externalId, identityToken }`). */
	user?: User | KernelUser;
	overrides?: KernelOverrides;
	callbacks?: InthProviderCallbacks;
	/**
	 * Remove configured browser data when its consent permission is revoked.
	 * Initial-only.
	 */
	clearOnRevocation?: ClearOnRevocationConfig;
	/**
	 * The consent tools for AI agents over WebMCP: an agent reads the
	 * consent and answers it in one call. Agents may refuse, withdraw and
	 * opt out, recorded as theirs; anything that switches consent on opens
	 * the settings for the visitor to confirm. On by default: in a browser
	 * that offers WebMCP the tools register ahead of the consent engine,
	 * which stays deferred until their first call; elsewhere nothing loads.
	 * `false` turns them off.
	 */
	webMCP?: ConsentRuntimeOptions['webMCP'];
	/**
	 * Load `@inth/integrations` scripts from the Inth script registry.
	 * @default false
	 */
	experimentalScriptRegistry?: ConsentRuntimeOptions['experimentalScriptRegistry'];
	/**
	 * Load the `@inth/integrations` scripts the project added on the Inth
	 * server, next to `scripts`. Each keeps its integration's own consent
	 * settings, and a script in `scripts` for the same integration wins. The
	 * manifest runtime that runs them loads on demand. Initial-only: remount
	 * the provider to change it.
	 * @default false
	 */
	remoteScripts?: boolean;
	/**
	 * Reload the page after an accept, reject, save or opt-out revokes a
	 * previously granted permission.
	 * @default true
	 */
	reloadOnConsentRevoked?: boolean;
	scripts?: Script[];
	/**
	 * Vendors your code declares, each inside a category. A declared vendor
	 * is a service of the page: `has({ service: id })`, scripts with a
	 * matching `vendor`, iframes with `data-vendor` and inert tags with
	 * `data-inth-vendor` follow its category, unless the policy holds a gate
	 * of its own for that name. Unrelated to `iab.vendors`.
	 */
	vendors?: Vendor[];
	scriptLoader?: UseScriptLoaderOptions;
	networkBlocker?: UseNetworkBlockerOptions | false;
	/**
	 * Discover and gate DOM iframes with `data-category`. Enabled by default.
	 */
	iframeBlocker?: UseIframeBlockerOptions | false;
	/**
	 * Store the visitor's choice in a cookie and localStorage. On by default.
	 */
	persistence?: boolean | UsePersistenceOptions;
	i18n?: Partial<I18nConfig>;
	/** Categories to offer alongside discovered integration categories. */
	consentCategories?: AllConsentNames[];
	/** Per-component slot attribute overrides. */
	components?: ReactComponentSlots;
	legalLinks?: LegalLinks;
	/**
	 * When the deferred `<ConsentDialog />` starts loading before it opens.
	 * @default 'idle'
	 */
	preloadDialog?: DialogPreload;
	/**
	 * Adapter package name reported by `window.__inthDebug`.
	 * @internal
	 */
	__debugPkg?: string;
}

/**
 * Options accepted when an external runtime supplies the kernel.
 */
export type ExternalRuntimeProviderOptions = Omit<
	InthProviderOptions,
	'callbacks' | 'mode'
> & {
	mode?: InthProviderOptions['mode'];
	callbacks?: never;
};

/** The provider builds and owns its own policies session runtime. */
export interface OwnedRuntimeProviderProps {
	options: InthProviderOptions;
	children: ReactNode;
	runtime?: undefined;
}

export interface ExternalRuntimeProviderProps {
	options?: ExternalRuntimeProviderOptions;
	children: ReactNode;
	runtime: ConsentRuntime;
}

export type InthProviderProps =
	| OwnedRuntimeProviderProps
	| ExternalRuntimeProviderProps;

const connectConsentSourceOnDemand: SessionRuntimeModules['connectConsentSource'] =
	(kernel, source) => {
		let disconnect: (() => void) | undefined;
		let stopped = false;
		void (async () => {
			try {
				const { connectConsentSource } =
					await import('@inth/sdk/runtime/controls');
				if (!stopped) {
					disconnect = connectConsentSource(kernel, source);
				}
			} catch {
				// Not connected: optional categories stay denied.
			}
		})();
		return () => {
			stopped = true;
			disconnect?.();
		};
	};

// The engine's own import of the loader (`engine-script-loader`), as the
// deferred engine host's: under a deferred root this module runs in the
// engine's chunk, and the bundler then leaves out of the loader's chunks
// every module the engine already brought, which an import of
// `@inth/sdk/modules/script-loader` from the first-load chunk copies.
const loadScriptLoader = async () =>
	(await import('./deferred/engine-script-loader')).createScriptLoader;

/** How long a page looks for a browser that offers WebMCP after start. */
const WEBMCP_WAIT_MS = 5000;

/** Whether the browser offers WebMCP now. Inline: nothing more loads for it. */
const browserOffersWebMCP = (): boolean => {
	const offers = (host: unknown) =>
		typeof (host as { modelContext?: { registerTool?: unknown } } | undefined)
			?.modelContext?.registerTool === 'function';
	return offers(globalThis.document) || offers(globalThis.navigator);
};

/**
 * Mounts the consent tools, loading their mount only once the browser
 * offers WebMCP: a page in a browser without it carries none of it.
 */
const mountAgentLazily: NonNullable<SessionRuntimeModules['mountAgent']> = (
	mountOptions
) => {
	let unmount: (() => void) | undefined;
	let stopped = false;
	let timer: ReturnType<typeof setTimeout> | undefined;
	const mount = async () => {
		const { mountAgentOnDemand } =
			await import('@inth/sdk/runtime/on-demand-factories');
		if (!stopped) {
			unmount = mountAgentOnDemand(mountOptions);
		}
	};
	const until = Date.now() + WEBMCP_WAIT_MS;
	const look = () => {
		if (stopped) {
			return;
		}
		if (browserOffersWebMCP()) {
			void mount();
		} else if (Date.now() < until) {
			timer = setTimeout(look, 250);
		}
	};
	look();
	return () => {
		stopped = true;
		clearTimeout(timer);
		unmount?.();
	};
};

const reactSessionRuntimeModules = (): SessionRuntimeModules => ({
	connectConsentSource: connectConsentSourceOnDemand,
	createClearOnRevocation: lazyRuntimeModule(
		async () =>
			(await import('@inth/sdk/modules/clear-on-revocation'))
				.createClearOnRevocation
	),
	createIframeBlocker: createIframeBlockerOnDemand,
	createNetworkBlocker: lazyRuntimeModule(
		async () =>
			(await import('@inth/sdk/modules/network-blocker')).createNetworkBlocker
	),
	createScriptLoader: lazyRuntimeModule(loadScriptLoader),
	createWindowDebug,
	loadManifestRuntime: () => import('@inth/sdk/manifest-runtime'),
	mountAgent: mountAgentLazily,
	watchRevocationReload,
});

const isFullFirstPaint = (
	value: FirstPaint | FirstPaintPayload
): value is FirstPaint => 'gates' in value && 'init' in value;

const normalizeFirstPaint = (
	value: FirstPaint | FirstPaintPayload | undefined
): FirstPaintPayload | undefined => {
	if (!value) {
		return undefined;
	}
	return isFullFirstPaint(value) ? firstPaintPayload(value) : value;
};

const resolveProviderProjectUrl = (
	options: InthProviderOptions
): string | undefined => {
	if (options.projectUrl !== undefined) {
		return options.projectUrl;
	}
	const { mode } = options;
	if (
		mode &&
		typeof mode === 'object' &&
		mode.type === 'manifest' &&
		'projectUrl' in mode &&
		typeof mode.projectUrl === 'string'
	) {
		return mode.projectUrl;
	}
	return undefined;
};

const loadSessionCore = () => sessionRuntimeLoader.load();

const buildProviderManifestTransport = function buildProviderManifestTransport(
	mode: Extract<InthProviderMode, { type: 'manifest' }>,
	backendURL: string,
	overrides: KernelOverrides | undefined,
	routePrefix: string | undefined,
	pkg: string
): V2Transport {
	const fetchImpl =
		'fetch' in mode ? (mode.fetch as FetchLike | undefined) : undefined;
	const headers = 'headers' in mode ? mode.headers : undefined;
	const territorySource = {
		inputs: 'inputs' in mode ? mode.inputs : undefined,
		territory: 'territory' in mode ? mode.territory : undefined,
	};
	const modeTerritory = resolveManifestTerritory(territorySource);
	const effectiveTerritory = resolveManifestTerritory(
		territorySource,
		overrides
	);
	if (routePrefix) {
		return lazyTransport(async () => {
			const { createV2Transport } = await loadSessionCore();
			return createV2Transport({
				backendURL,
				fetch: fetchImpl,
				headers,
				initBaseURL: routePrefix,
				initHeaders:
					effectiveTerritory === null
						? undefined
						: territoryRequestHeaders(effectiveTerritory),
				sdkMode: 'manifest',
				sdkPackage: pkg,
			});
		});
	}
	return lazyTransport(async () => {
		const { createManifestTransport } =
			await import('@inth/sdk/session-manifest');
		const manifestOptions: Parameters<typeof createManifestTransport>[0] = {
			backendURL,
			fetch: fetchImpl,
			headers,
			sdkPackage: pkg,
		};
		if (routePrefix !== undefined) {
			manifestOptions.manifestBaseURL = routePrefix;
		}
		if ('manifestUrl' in mode && typeof mode.manifestUrl === 'string') {
			manifestOptions.manifestUrl = mode.manifestUrl;
		}
		if (modeTerritory !== undefined) {
			manifestOptions.territory = modeTerritory;
		}
		return createManifestTransport(manifestOptions);
	});
};

const withTransportContract = (
	transport: V2Transport,
	onIdentityTokenExpired: PoliciesOptions['onIdentityTokenExpired']
): RuntimeContract => {
	const sessionOptions: PoliciesOptions = {
		deferOnCleanFirstPaint: true,
		transport,
	};
	if (onIdentityTokenExpired) {
		sessionOptions.onIdentityTokenExpired = onIdentityTokenExpired;
	}
	return policies(sessionOptions);
};

const resolveProviderContract = function resolveProviderContract(
	options: InthProviderOptions,
	pkg: string,
	resolvedProjectUrl: string | undefined
): RuntimeContract {
	const { contract, mode, onIdentityTokenExpired, overrides, routePrefix } =
		options;
	if (contract !== undefined) {
		if (isRuntimeContract(contract)) {
			return contract;
		}
		throw new Error(
			`${pkg}: invalid \`contract\` option ${JSON.stringify(contract)}. Pass policies() from "@inth/sdk/session" (or omit \`contract\` to use the default policies session).`
		);
	}
	if (mode && typeof mode === 'object') {
		if (mode.type === 'testing') {
			if (
				'sessionContract' in mode &&
				typeof mode.sessionContract === 'function'
			) {
				return mode.sessionContract();
			}
			if (process.env.NODE_ENV === 'production') {
				throw new Error(
					`${pkg}/testing: testing() cannot be used in production builds.`
				);
			}
			// A serialized mode lost its factory crossing the server/client
			// boundary. Load the testing transport on first use so production
			// bundles never include it.
			const testingOptions = mode as TestingModeOptions;
			return policies({
				transport: lazyTransport(async () => {
					const { createTestingTransport } = await import('./testing');
					return createTestingTransport(`${pkg}/testing`, testingOptions);
				}),
			});
		}
		if (mode.type === 'manifest' && (resolvedProjectUrl || routePrefix)) {
			const backendURL = (resolvedProjectUrl ?? routePrefix) as string;
			return withTransportContract(
				buildProviderManifestTransport(
					mode,
					backendURL,
					overrides,
					routePrefix,
					pkg
				),
				onIdentityTokenExpired
			);
		}
	}
	if (mode === undefined && routePrefix) {
		const initHeaders = territoryRequestHeaders(
			resolveManifestTerritory({}, overrides)
		);
		return withTransportContract(
			lazyTransport(async () => {
				const { createV2Transport } = await loadSessionCore();
				return createV2Transport({
					backendURL: resolvedProjectUrl ?? routePrefix,
					initBaseURL: routePrefix,
					initHeaders,
					sdkPackage: pkg,
				});
			}),
			onIdentityTokenExpired
		);
	}
	return policies({
		deferOnCleanFirstPaint: true,
		...(onIdentityTokenExpired ? { onIdentityTokenExpired } : undefined),
	});
};

const createOwnedSessionRuntime = function createOwnedSessionRuntime(
	initial: InthProviderOptions
): OwnedSessionRuntime<InthProviderOptions> {
	const pkg = initial.__debugPkg ?? '@inth/react';
	assertRemovedOptionsAbsent(initial, pkg);

	const resolvedProjectUrl = resolveProviderProjectUrl(initial);
	const contract = resolveProviderContract(initial, pkg, resolvedProjectUrl);
	if (
		initial.enabled !== false &&
		!initial.consentSource &&
		!resolvedProjectUrl &&
		!contract.hasOwnBackend
	) {
		throw new Error(
			`${pkg}: \`projectUrl\` is required. Set it to your Inth project URL, or use policies({ transport | policy | backendURL }) or testing() in tests.`
		);
	}

	const modules = reactSessionRuntimeModules();
	return createOwnedSessionRuntimeBase(initial, {
		buildRuntime: (on, callbacks, current) => {
			// A definition the session refuses would throw while this renders.
			const experiment = on
				? acceptedSessionExperiment(current.experiment, pkg)
				: undefined;
			const firstPaint = on
				? normalizeFirstPaint(current.firstPaint)
				: undefined;
			return createSessionRuntimeWith(
				{
					callbacks,
					clearOnRevocation: on ? initial.clearOnRevocation : undefined,
					consentCategories: current.consentCategories,
					consentSource: on ? initial.consentSource : undefined,
					contract: on ? contract : policies(),
					enabled: on,
					experiment,
					experimentalScriptRegistry: initial.experimentalScriptRegistry,
					firstPaint,
					i18n: initial.i18n,
					iframeBlocker: on ? initial.iframeBlocker : false,
					networkBlocker: on ? initial.networkBlocker : undefined,
					nonce: initial.nonce,
					overrides: current.overrides,
					persistence: on ? initial.persistence : false,
					pkg,
					presentation: current.presentation,
					projectUrl: resolvedProjectUrl,
					reloadOnConsentRevoked: initial.reloadOnConsentRevoked,
					remoteScripts: initial.remoteScripts,
					scriptLoader: initial.scriptLoader,
					scripts: initial.scripts,
					storageConfig: initial.storageConfig,
					theme: initial.theme,
					user: current.user,
					vendors: initial.vendors,
					webMCP: initial.webMCP,
				},
				modules
			);
		},
		forwardMainEvents: false,
		onExperimentAdoptionDeclined: () => {
			contract.onExperimentAdoptionDeclined?.();
		},
		pkg,
		reinitOnOverrideChange: false,
	});
};

interface OwnedRuntimeEntry {
	readonly runtime: OwnedSessionRuntime<InthProviderOptions>;
	apply: (options: InthProviderOptions) => void;
	mount: () => (() => void) | null;
}

interface PendingEntry {
	holdKey: string | null;
	sequence: number;
	expire: () => void;
}

const uncommitted = new Set<PendingEntry>();
let entrySequence = 0;

const createOwnedRuntimeEntry = function createOwnedRuntimeEntry(
	initialOptions: InthProviderOptions
): OwnedRuntimeEntry {
	const { networkBlocker } = initialOptions;
	const runtime = createOwnedSessionRuntime(initialOptions);
	let options = initialOptions;
	let expired = false;
	let committed = false;
	let mounts = 0;
	let timer: ReturnType<typeof setTimeout> | undefined;
	entrySequence += 1;
	const pending: PendingEntry = {
		expire() {
			uncommitted.delete(pending);
			clearTimeout(timer);
			expired = true;
			runtime.dispose();
		},
		holdKey:
			initialOptions.enabled !== false &&
			networkBlocker &&
			networkBlocker.enabled !== false
				? JSON.stringify(networkBlocker.rules)
				: null,
		sequence: entrySequence,
	};
	if (typeof window === 'undefined') {
		committed = true;
	} else {
		uncommitted.add(pending);
		timer = setTimeout(pending.expire, UNCOMMITTED_HOLD_MS);
	}

	const commit = function commit(): boolean {
		if (expired) {
			return false;
		}
		if (committed) {
			return true;
		}
		committed = true;
		uncommitted.delete(pending);
		clearTimeout(timer);
		if (pending.holdKey !== null) {
			for (const other of uncommitted) {
				if (
					other.sequence < pending.sequence &&
					other.holdKey === pending.holdKey
				) {
					other.expire();
				}
			}
		}
		return true;
	};

	return {
		apply(next) {
			if (next !== options) {
				options = next;
				void runtime.update(next);
			}
		},
		mount() {
			if (!commit()) {
				return null;
			}
			mounts += 1;
			const mount = mounts;
			runtime.start();
			return () => {
				queueMicrotask(() => {
					if (mounts === mount) {
						runtime.dispose();
					}
				});
			};
		},
		runtime,
	};
};

const createRuntimeHolder = function createRuntimeHolder() {
	let entry: OwnedRuntimeEntry | null = null;
	return {
		get(options: InthProviderOptions): OwnedRuntimeEntry {
			entry ??= createOwnedRuntimeEntry(options);
			return entry;
		},
		reset() {
			entry = null;
		},
	};
};

const increment = (count: number): number => count + 1;
const subscribeNothing = (): (() => void) => () => undefined;

const useOwnedRuntime = function useOwnedRuntime(
	options: InthProviderOptions | undefined
): { entry: OwnedRuntimeEntry; rebuild: () => void } | undefined {
	// oxlint-disable-next-line react/hook-use-state -- Created once, during the first render.
	const [holder] = useState(createRuntimeHolder);
	const [, rerender] = useReducer(increment, 0);
	const rebuild = useCallback(() => {
		holder.reset();
		rerender();
	}, [holder]);
	return options ? { entry: holder.get(options), rebuild } : undefined;
};

const useBrowserLayoutEffect =
	typeof document === 'undefined' ? useEffect : useLayoutEffect;

const OwnedRuntimeLifecycle = ({
	entry,
	options,
	rebuild,
}: {
	entry: OwnedRuntimeEntry;
	options: InthProviderOptions;
	rebuild: () => void;
}) => {
	useBrowserLayoutEffect(() => entry.apply(options), [entry, options]);

	useEffect(() => {
		const unmount = entry.mount();
		if (!unmount) {
			rebuild();
			return;
		}
		return unmount;
	}, [entry, rebuild]);

	return null;
};

/**
 * Provides the policies consent session, its kernel, and its surface
 * controller to the React tree under it.
 *
 * Runs the policies session by default with no `contract` option. Pass
 * `contract: policies({ ... })` to configure session options such as
 * `onIdentityTokenExpired`, `transport`, or `policy`.
 *
 * Pass `runtime` to render a runtime created externally; the provider borrows
 * its kernel without starting or disposing it.
 */
// oxlint-disable-next-line complexity -- Provider selects owned or borrowed lifecycle and renders its contexts.
export const InthProvider = (props: InthProviderProps) => {
	const { children } = props;
	const options = (props.options ?? {}) as InthProviderOptions;
	// oxlint-disable-next-line react/hook-use-state -- Read once, at mount.
	const [mountedRuntime] = useState(() => props.runtime);
	const owned = useOwnedRuntime(mountedRuntime ? undefined : options);
	const providerRuntime = owned?.entry.runtime;
	const borrowed = mountedRuntime
		? (props.runtime ?? mountedRuntime)
		: undefined;
	const runtime = (providerRuntime ?? borrowed) as ConsentRuntime;
	const kernel: ConsentKernel = useSyncExternalStore(
		providerRuntime ? providerRuntime.subscribe : subscribeNothing,
		() => runtime.kernel,
		() => runtime.kernel
	);
	const resolvedFirstPaint = useMemo(
		() => normalizeFirstPaint(options.firstPaint),
		[options.firstPaint]
	);

	// oxlint-disable-next-line react/hook-use-state -- Read once, at mount.
	const [borrowedExperiment] = useState(() =>
		mountedRuntime
			? (mountedRuntime.experiment ??
				hostExperiment(options.experiment, undefined))
			: undefined
	);
	const experiment = providerRuntime
		? providerRuntime.experiment
		: borrowedExperiment;

	const borrowedCategories = borrowed ? options.consentCategories : undefined;
	useEffect(() => {
		if (borrowed && borrowedCategories !== undefined) {
			borrowed.setConsentCategories(borrowedCategories);
		}
	}, [borrowed, borrowedCategories]);

	const { presentation } = options;
	const services = useMemo<ProviderServices>(
		() => ({
			clearRecords: () => runtime.clearRecords(),
			getConsentCategories: () => runtime.consentCategories,
			getPresentation: () =>
				kernel.getSnapshot().contract === 2
					? presentation
					: applyExperimentAssignment(
							presentation,
							experiment,
							kernel.getSnapshot().experiment
						),
			isStarted: () => runtime.started,
			runtime,
			setLanguage: (code: string) => runtime.setLanguage(code),
		}),
		[experiment, kernel, presentation, runtime]
	);

	const hasBorrowedCallbacks = !!borrowed && options.callbacks !== undefined;
	useEffect(() => {
		if (process.env.NODE_ENV === 'production' || !hasBorrowedCallbacks) {
			return;
		}
		console.warn(
			'inth InthProvider: `options.callbacks` is ignored when you pass `runtime`. Pass them to the runtime owner instead.'
		);
	}, [hasBorrowedCallbacks]);

	const assignment = useSyncExternalStore(
		(listener) => kernel.subscribe(listener),
		() => kernel.getSnapshot().experiment,
		() => kernel.getServerSnapshot().experiment
	);
	const snapshotAppearance = useSyncExternalStore(
		(listener) => kernel.subscribe(listener),
		() =>
			kernel.getSnapshot().policy?.appearance as PolicyAppearance | undefined,
		() =>
			kernel.getServerSnapshot().policy?.appearance as
				| PolicyAppearance
				| undefined
	);
	const policyAppearance =
		snapshotAppearance ??
		(resolvedFirstPaint?.surface?.view?.policy?.appearance as
			| PolicyAppearance
			| undefined);
	const userTheme = useMemo(
		() => applyExperimentTheme(options.theme, experiment, assignment),
		[options.theme, experiment, assignment]
	);
	const effectiveTheme = useMemo(
		() => mergePolicyAppearanceTheme(userTheme, policyAppearance),
		[userTheme, policyAppearance]
	);
	useEffect(() => {
		if (process.env.NODE_ENV !== 'production') {
			warnOnUnappliedThemeTokens(
				userTheme,
				document,
				'Render <ConsentTheme theme={theme} /> on the server, or put the CSS from generateThemeCSS() in your stylesheet.'
			);
		}
	}, [userTheme]);

	const themeContextValue = useMemo(
		() => ({
			colorScheme: options.colorScheme,
			disableAnimation: options.disableAnimation,
			noStyle: options.noStyle,
			scrollLock: options.scrollLock,
			theme: effectiveTheme,
			trapFocus: options.trapFocus,
		}),
		[
			effectiveTheme,
			options.noStyle,
			options.disableAnimation,
			options.scrollLock,
			options.trapFocus,
			options.colorScheme,
		]
	);

	const uiConfigValue = useMemo<V3UIConfigValue>(
		() => ({
			components: applyThemeSlots(
				userTheme?.slots,
				options.components,
				'className'
			),
			experiment,
			legalLinks: options.legalLinks,
			nonce: options.nonce,
			preloadDialog: options.preloadDialog,
			presentation: options.presentation,
			styles: options.styles,
			theme: options.theme,
		}),
		[
			userTheme?.slots,
			options.components,
			experiment,
			options.legalLinks,
			options.nonce,
			options.preloadDialog,
			options.presentation,
			options.styles,
			options.theme,
		]
	);

	useColorScheme(options.colorScheme);

	const content = (
		<SessionSurfaceBridge
			firstPaint={resolvedFirstPaint}
			kernel={kernel}
		>
			{children}
		</SessionSurfaceBridge>
	);

	return (
		<KernelContext.Provider value={kernel}>
			<ProviderServicesContext.Provider value={services}>
				<V3ThemeProvider
					themeConfig={themeContextValue}
					uiConfig={uiConfigValue}
				>
					{owned ? (
						<OwnedRuntimeLifecycle
							entry={owned.entry}
							options={options}
							rebuild={owned.rebuild}
						/>
					) : null}
					{borrowed ? (
						<ExternalIABProvider runtime={borrowed}>
							{content}
						</ExternalIABProvider>
					) : (
						content
					)}
				</V3ThemeProvider>
			</ProviderServicesContext.Provider>
		</KernelContext.Provider>
	);
};
