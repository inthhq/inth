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
	createManifestTransport,
	firstPaintPayload,
	policyPacks,
} from '@inth/sdk/session';
import type {
	FetchLike,
	FirstPaint,
	FirstPaintPayload,
	PolicyPacksOptions,
} from '@inth/sdk/session';
import { territoryOf } from '@inth/sdk/testing';
import { warnOnUnappliedThemeTokens } from '@inth/sdk/ui/theme';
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
import { createTestingSessionContract } from './testing';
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
	 * Policies session contract from `policyPacks({ ... })` in `@inth/sdk/session`
	 * (or `@inth/react`) to pass session options such as `transport`, `policy`,
	 * `onIdentityTokenExpired`, `storage`, or `age`. Optional: the provider
	 * always runs the policies session by default.
	 */
	contract?: RuntimeContract;
	/**
	 * Refresh an expired signed-in `identityToken`. Forwarded to `policyPacks()`.
	 */
	onIdentityTokenExpired?: PolicyPacksOptions['onIdentityTokenExpired'];
	/**
	 * Server-resolved first paint from `resolveFirstPaint()` or
	 * `firstPaintForRequest()` so SSR and first client render agree without a
	 * banner flash or hydration mismatch.
	 */
	firstPaint?: FirstPaint | FirstPaintPayload;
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
	 * Load `@inth/integrations` scripts from the Inth script registry.
	 * @default false
	 */
	experimentalScriptRegistry?: ConsentRuntimeOptions['experimentalScriptRegistry'];
	/**
	 * Reload the page after an accept, reject, save or opt-out revokes a
	 * previously granted permission.
	 * @default true
	 */
	reloadOnConsentRevoked?: boolean;
	scripts?: Script[];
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

const loadScriptLoader = async () =>
	(await import('@inth/sdk/modules/script-loader')).createScriptLoader;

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
	watchRevocationReload,
});

const assertRemovedOptionsAbsent = function assertRemovedOptionsAbsent(
	options: InthProviderOptions,
	pkg: string
): void {
	const raw = options as Record<string, unknown>;
	if (raw.userConsent !== undefined) {
		throw new Error(
			`${pkg}: \`userConsent\` has been removed. Use \`readVerifiedState()\` + \`resolveFirstPaint()\` (\`firstPaintInput.state\`) from "@inth/sdk/session" on the server, and \`user: { externalId, identityToken }\` on the client.`
		);
	}
	if (raw.prefetch !== undefined) {
		throw new Error(
			`${pkg}: \`prefetch\` has been removed. The policies session reads \`/v1/consent/init\` directly, or use \`resolveFirstPaint()\` / \`firstPaintForRequest()\` from "@inth/sdk/session" for server first paint.`
		);
	}
};

const isRuntimeContract = (value: unknown): value is RuntimeContract =>
	typeof value === 'object' &&
	value !== null &&
	(value as { contract?: unknown }).contract === 2 &&
	typeof (value as { createKernel?: unknown }).createKernel === 'function';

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

const manifestTerritoryOf = (
	mode: ManifestMode | ReactManifestMode,
	overrides: KernelOverrides | undefined
): string | null | undefined => {
	if ('territory' in mode && mode.territory !== undefined) {
		return mode.territory;
	}
	const country = overrides?.country ?? mode.inputs?.country;
	const region = overrides?.region ?? mode.inputs?.region;
	if (!country) {
		return undefined;
	}
	return territoryOf(country, region);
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

const resolveProviderContract = function resolveProviderContract(
	options: InthProviderOptions,
	pkg: string,
	resolvedProjectUrl: string | undefined
): RuntimeContract {
	const { contract, mode, onIdentityTokenExpired, overrides } = options;
	if (contract !== undefined) {
		if (isRuntimeContract(contract)) {
			return contract;
		}
		throw new Error(
			`${pkg}: invalid \`contract\` option ${JSON.stringify(contract)}. Pass policyPacks() from "@inth/sdk/session" (or omit \`contract\` to use the default policies session).`
		);
	}
	if (mode && typeof mode === 'object') {
		if (mode.type === 'testing') {
			if (
				'sessionContract' in mode &&
				typeof mode.sessionContract === 'function'
			) {
				return mode.sessionContract(overrides);
			}
			return createTestingSessionContract(
				`${pkg}/testing`,
				mode as TestingModeOptions,
				overrides
			);
		}
		if (mode.type === 'manifest' && resolvedProjectUrl) {
			const territory = manifestTerritoryOf(mode, overrides);
			const manifestOptions: Parameters<typeof createManifestTransport>[0] = {
				backendURL: resolvedProjectUrl,
				fetch:
					'fetch' in mode ? (mode.fetch as FetchLike | undefined) : undefined,
				headers: 'headers' in mode ? mode.headers : undefined,
			};
			if (territory !== undefined) {
				manifestOptions.territory = territory;
			}
			const transport = createManifestTransport(manifestOptions);
			const sessionOptions: PolicyPacksOptions = { transport };
			if (onIdentityTokenExpired) {
				sessionOptions.onIdentityTokenExpired = onIdentityTokenExpired;
			}
			return policyPacks(sessionOptions);
		}
	}
	return policyPacks(
		onIdentityTokenExpired ? { onIdentityTokenExpired } : undefined
	);
};

const overridesKey = (overrides: KernelOverrides | undefined): string =>
	JSON.stringify(Object.entries(overrides ?? {}).sort());

const userKey = (user: User | KernelUser | undefined): string => {
	if (!user) {
		return '';
	}
	if ('externalId' in user) {
		return JSON.stringify([
			user.externalId,
			user.identityToken ?? '',
			user.identityProvider ?? '',
		]);
	}
	return JSON.stringify([user.id, '', user.identityProvider ?? '']);
};

interface OwnedSessionRuntime extends ConsentRuntime {
	readonly enabled: boolean;
	update: (next: InthProviderOptions) => void;
}

/**
 * Provider-owned policies session runtime built strictly on
 * `createSessionRuntimeWith`. Supports toggling `enabled` (swapping to a
 * permissive session runtime while disabled without losing main state) and
 * reactive prop updates for `callbacks`, `overrides`, `user`, and
 * `consentCategories`.
 */
// oxlint-disable-next-line max-lines-per-function -- One cohesive lifecycle for main + permissive session runtimes.
const createOwnedSessionRuntime = function createOwnedSessionRuntime(
	initial: InthProviderOptions
): OwnedSessionRuntime {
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
			`${pkg}: \`projectUrl\` is required. Set it to your Inth project URL, or use policyPacks({ transport | policy | backendURL }) or testing() in tests.`
		);
	}

	const firstPaint = normalizeFirstPaint(initial.firstPaint);
	const modules = reactSessionRuntimeModules();
	let current: InthProviderOptions = initial;
	let enabled = initial.enabled ?? true;
	let started = false;
	let disposed = false;

	const listeners = new Set<() => void>();
	const notify = (): void => {
		for (const listener of listeners) {
			listener();
		}
	};

	const callbacks = new Proxy({} as InthProviderCallbacks, {
		get: (_target, name) =>
			current.callbacks?.[name as keyof InthProviderCallbacks],
	});

	const buildRuntime = (on: boolean): ConsentRuntime =>
		createSessionRuntimeWith(
			{
				callbacks,
				clearOnRevocation: on ? initial.clearOnRevocation : undefined,
				consentCategories: current.consentCategories,
				consentSource: on ? initial.consentSource : undefined,
				contract: on ? contract : policyPacks(),
				enabled: on,
				experiment: on ? initial.experiment : undefined,
				experimentalScriptRegistry: initial.experimentalScriptRegistry,
				firstPaint: on ? firstPaint : undefined,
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
				scriptLoader: initial.scriptLoader,
				scripts: initial.scripts,
				storageConfig: initial.storageConfig,
				theme: initial.theme,
				user: current.user,
			},
			modules
		);

	const main = buildRuntime(true);
	let permissive: ConsentRuntime | null = enabled ? null : buildRuntime(false);

	const active = (): ConsentRuntime => permissive ?? main;

	const setEnabled = (next: boolean): void => {
		if (disposed || next === enabled) {
			return;
		}
		enabled = next;
		if (next) {
			permissive?.dispose();
			permissive = null;
			if (started) {
				main.start();
			}
		} else {
			main.kernel.set.activeUI('none');
			permissive = buildRuntime(false);
			if (started) {
				permissive.start();
			}
		}
		notify();
	};

	return {
		clearRecords: () => main.clearRecords(),
		get consentCategories() {
			return active().consentCategories;
		},
		dispose() {
			disposed = true;
			started = false;
			permissive?.dispose();
			permissive = null;
			main.dispose();
			listeners.clear();
		},
		get enabled() {
			return enabled;
		},
		experiment: main.experiment,
		get iab() {
			return main.iab;
		},
		identify: (user) => main.identify(user),
		get kernel() {
			return active().kernel;
		},
		processIframes: () => main.processIframes(),
		reconcileStorage: () => main.reconcileStorage(),
		async reinit() {
			if (enabled) {
				await main.reinit();
			}
		},
		get scripts() {
			return current.scripts ?? [];
		},
		setConsentCategories(categories) {
			main.setConsentCategories(categories);
			permissive?.setConsentCategories(categories);
		},
		setLanguage(code) {
			main.setLanguage(code);
			permissive?.setLanguage(code);
		},
		setOverrides(overrides) {
			main.setOverrides(overrides);
			permissive?.setOverrides(overrides);
		},
		start() {
			if (started || disposed || typeof document === 'undefined') {
				return;
			}
			started = true;
			active().start();
		},
		get started() {
			return started;
		},
		subscribe(listener) {
			listeners.add(listener);
			return () => {
				listeners.delete(listener);
			};
		},
		syncUserConsent: () => main.syncUserConsent(undefined),
		update(next) {
			if (disposed) {
				return;
			}
			assertRemovedOptionsAbsent(next, pkg);
			const previous = current;
			current = next;
			if (overridesKey(next.overrides) !== overridesKey(previous.overrides)) {
				main.setOverrides(next.overrides ?? {});
				permissive?.setOverrides(next.overrides ?? {});
			}
			if (userKey(next.user) !== userKey(previous.user)) {
				void main.identify(next.user);
			}
			if (
				JSON.stringify(next.consentCategories) !==
				JSON.stringify(previous.consentCategories)
			) {
				main.setConsentCategories(next.consentCategories);
				permissive?.setConsentCategories(next.consentCategories);
			}
			setEnabled(next.enabled ?? true);
		},
	};
};

interface OwnedRuntimeEntry {
	readonly runtime: OwnedSessionRuntime;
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
				runtime.update(next);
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
 * `contract: policyPacks({ ... })` to configure session options such as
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
				applyExperimentAssignment(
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
	const userTheme = useMemo(
		() => applyExperimentTheme(options.theme, experiment, assignment),
		[options.theme, experiment, assignment]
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
			theme: userTheme,
			trapFocus: options.trapFocus,
		}),
		[
			userTheme,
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
