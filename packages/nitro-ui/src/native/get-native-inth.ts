/**
 * The single lookup point for the `InthNitro` HybridObject.
 *
 * Everything else in `@inth/nitro-ui` talks to Swift and Kotlin through
 * {@link getNativeInth}, {@link getNativeInthEvents}, and
 * {@link getNativeAppLifecycle}, so there is one place that instantiates the
 * Nitro HybridObject, one place that decodes coded native errors, and one
 * readable error when the native module is not linked into the binary.
 */

import type { InthNitro } from '../specs/InthNitro.nitro';

/** Qualified Nitro v1 hybrid class name declared by `nitro.json` (`cxxNamespace` + class). */
export const NITRO_HYBRID_CLASS_NAME = 'inth.nitroui.InthNitro';

interface NitroModulesProxyLike {
	readonly getHybridClass?: (name: string) => new () => InthNitro;
}

/**
 * The method surface the native consent client calls on `InthNitro`.
 *
 * Matches the wire contract in `packages/native-protocol/CONTRACT.md`.
 */
export interface NativeInthModule {
	readonly getBootstrap: () => string;
	readonly getSnapshot: () => string;
	readonly getWebViewConsent: () => string;
	readonly getTrackingAuthorization: () => string;
	readonly isAppActive?: () => boolean;
	readonly dismissNotice: () => void;
	readonly registerConsentCategories?: (categories: string) => void;
	readonly announceForAccessibility?: (message: string) => void;
	readonly announceScreenChange?: (message: string) => void;
	readonly getOptOutState?: () => string;
	readonly optOut?: (request: string) => Promise<string>;
	readonly optIn?: (request: string) => Promise<string>;
	readonly has?: (target: string) => string;
	readonly isIABAllowed?: (
		vendorId: number,
		purposeId: number,
		basis: string
	) => string;
	readonly isAdTechProviderAllowed?: (providerId: number) => string;
	readonly setAge?: (age: string) => Promise<void>;
	readonly getCodeVendors?: () => string;
	readonly saveCodeVendors?: (decisions: string) => Promise<string>;
	readonly commit: (intent: string) => Promise<string>;
	readonly setOverrides: (overrides: string) => Promise<void>;
	readonly refresh: () => Promise<void>;
	readonly identify: (
		externalId: string,
		identityToken: string | null,
		identityProvider?: string | null
	) => Promise<void>;
	readonly setIdentityTokenRefresh?: (settings: string) => void;
	readonly answerIdentityTokenRefresh?: (
		requestId: string,
		token: string | null
	) => Promise<void>;
	readonly logout: () => Promise<void>;
	readonly reset: () => Promise<void>;
	readonly requestTrackingAuthorization: () => Promise<string>;
	readonly requestTrackingAuthorizationWithOptions: (
		options: string
	) => Promise<string>;
	readonly presentConsentPrompt: (privacyPolicyURL: string) => Promise<string>;
	readonly presentPreferences: (privacyPolicyURL: string) => Promise<string>;
	readonly closeConsentPresenter: (sessionId: string) => Promise<void>;
	readonly configureAutoPresent: (settings: string) => Promise<void>;
	readonly setSessionGateState: (state: string) => Promise<void>;
	readonly clearSessionGateState: () => Promise<void>;
	readonly showSessionScreen: (screen: string) => Promise<void>;
	readonly closeSessionScreen: () => Promise<void>;
	readonly answerSessionIntent: (id: string, payload: string) => Promise<void>;
}

/** Backwards-compatible alias for code shared with `@inth/nitro-ui`. */
export type NativeInthTurboModule = NativeInthModule;

/** A subscription returned by {@link NativeEventsLike} or {@link AppLifecycleLike}. */
export interface NativeEventSubscription {
	/** Detach the listener. Safe to call more than once. */
	remove: () => void;
}

/** The event surface the consent client attaches to. */
export interface NativeEventsLike {
	/**
	 * Register a listener for one native event.
	 *
	 * @param eventName - One of `NATIVE_EVENT_NAMES` or a presenter/session event.
	 * @param listener - Receives the event payload as a JSON string.
	 * @returns A subscription to remove when the consumer unmounts.
	 */
	addListener: (
		eventName: string,
		listener: (payload: string) => void
	) => NativeEventSubscription;
}

/** Foreground/active lifecycle surface (replaces React Native `AppState`). */
export interface AppLifecycleLike {
	/** Whether the host app is currently foreground-active. */
	readonly isActive: () => boolean;
	/** Subscribe to foreground-active transitions. */
	readonly addActiveListener: (listener: () => void) => NativeEventSubscription;
}

/**
 * Thrown when the `InthNitro` HybridObject is not linked in the running binary.
 */
export class NativeInthUnavailableError extends Error {
	public constructor(reason: string) {
		super(
			[
				`@inth/nitro-ui cannot reach its native consent module "InthNitro": ${reason}`,
				'',
				'Usual causes:',
				'- `bun run nitro-ui prepare` was not run after installing @inth/nitro-ui.',
				'- The iOS or Android native app was not rebuilt after running prepare.',
				'- `nitroUIRegisterAppModules()` is not called in `ios/NitroUI/AppDelegate.swift` before `super.application`.',
			].join('\n')
		);
		this.name = 'NativeInthUnavailableError';
	}
}

/**
 * Prefix format native Swift and Kotlin rejections carry across Nitro's C++ exception boundary.
 *
 * iOS `RuntimeError` emits `"[INTH_CODE] message"`. Android `fbjni::JniException::what()`
 * prefixes the Java exception class name and may append stack-trace lines, e.g.
 * `"java.lang.IllegalStateException: [INTH_CODE] message\n\tat ..."`.
 */
const CODED_ERROR_PREFIX =
	/^(?:[A-Za-z_][\w.$]*:\s*)?\[(?<code>INTH_[A-Z0-9_]+)\]\s*(?<message>[^\r\n]*)/u;

/**
 * Recover the machine-readable `code` from a Nitro C++ exception rejection.
 *
 * Nitro v1 carries native rejections across C++ as `std::exception::what()` strings.
 * Both `HybridInthNitro.swift` and `HybridInthNitro.kt` prefix rejections with
 * `[INTH_*] `, and this restores `error.code` so callers can branch on the same
 * rejection codes as `@inth/nitro-ui`.
 */
export const normalizeNitroError = function normalizeNitroError(
	error: unknown
): Error {
	if (
		typeof error === 'object' &&
		error !== null &&
		'code' in error &&
		typeof (error as { code?: unknown }).code === 'string' &&
		error instanceof Error
	) {
		return error;
	}

	const rawMessage =
		error instanceof Error
			? error.message
			: String(error ?? 'Native call failed');
	const match = CODED_ERROR_PREFIX.exec(rawMessage);
	if (match?.groups?.code !== undefined) {
		const { code } = match.groups;
		const message = match.groups.message || rawMessage;
		const coded = new Error(message) as Error & { code: string };
		coded.code = code;
		return coded;
	}

	return error instanceof Error ? error : new Error(rawMessage);
};

const wrapAsync = async <T>(promise: Promise<T>): Promise<T> => {
	try {
		return await promise;
	} catch (error: unknown) {
		throw normalizeNitroError(error);
	}
};

/** Normalize an event payload to the JSON string the client expects. */
const toEventJson = function toEventJson(payload: unknown): string {
	if (typeof payload === 'string') {
		return payload;
	}
	if (typeof payload === 'object' && payload !== null) {
		return JSON.stringify(payload);
	}
	return '{}';
};

type MutableNativeInthModule = {
	-readonly [K in keyof NativeInthModule]: NativeInthModule[K];
};

const attachOptionalMethods = function attachOptionalMethods(
	target: MutableNativeInthModule,
	optional: Partial<NativeInthModule>
): void {
	const {
		getCodeVendors,
		getOptOutState,
		has,
		isAdTechProviderAllowed,
		isIABAllowed,
		optIn,
		optOut,
		saveCodeVendors,
		setAge,
	} = optional;

	if (typeof getCodeVendors === 'function') {
		target.getCodeVendors = () => getCodeVendors();
	}
	if (typeof getOptOutState === 'function') {
		target.getOptOutState = () => getOptOutState();
	}
	if (typeof has === 'function') {
		target.has = (arg) => has(arg);
	}
	if (typeof isAdTechProviderAllowed === 'function') {
		target.isAdTechProviderAllowed = (providerId) =>
			isAdTechProviderAllowed(providerId);
	}
	if (typeof isIABAllowed === 'function') {
		target.isIABAllowed = (vendorId, purposeId, basis) =>
			isIABAllowed(vendorId, purposeId, basis);
	}
	if (typeof optIn === 'function') {
		target.optIn = (request) => wrapAsync(optIn(request));
	}
	if (typeof optOut === 'function') {
		target.optOut = (request) => wrapAsync(optOut(request));
	}
	if (typeof saveCodeVendors === 'function') {
		target.saveCodeVendors = (decisions) =>
			wrapAsync(saveCodeVendors(decisions));
	}
	if (typeof setAge === 'function') {
		target.setAge = (age) => wrapAsync(setAge(age));
	}
};

/** Wrap a raw Nitro `InthNitro` HybridObject with coded error recovery and nullable-token normalization. */
const adaptHybridObject = function adaptHybridObject(
	hybrid: InthNitro
): NativeInthModule {
	const adapted: MutableNativeInthModule = {
		announceForAccessibility: (message) => {
			// A native build from before this method has nothing to speak with.
			if (typeof hybrid.announceForAccessibility === 'function') {
				hybrid.announceForAccessibility(message);
			}
		},
		announceScreenChange: (message) => {
			if (typeof hybrid.announceScreenChange === 'function') {
				hybrid.announceScreenChange(message);
			}
		},
		answerIdentityTokenRefresh: (requestId, token) =>
			typeof hybrid.answerIdentityTokenRefresh === 'function'
				? wrapAsync(
						hybrid.answerIdentityTokenRefresh(requestId, token ?? undefined)
					)
				: Promise.resolve(),
		answerSessionIntent: (id, payload) =>
			wrapAsync(hybrid.answerSessionIntent(id, payload)),
		clearSessionGateState: () => wrapAsync(hybrid.clearSessionGateState()),
		closeConsentPresenter: (sessionId) =>
			wrapAsync(hybrid.closeConsentPresenter(sessionId)),
		closeSessionScreen: () => wrapAsync(hybrid.closeSessionScreen()),
		commit: (intent) => wrapAsync(hybrid.commit(intent)),
		configureAutoPresent: (settings) =>
			wrapAsync(hybrid.configureAutoPresent(settings)),
		dismissNotice: () => {
			hybrid.dismissNotice();
		},
		getBootstrap: () => hybrid.getBootstrap(),
		getSnapshot: () => hybrid.getSnapshot(),
		getTrackingAuthorization: () => hybrid.getTrackingAuthorization(),
		getWebViewConsent: () => hybrid.getWebViewConsent(),
		identify: (externalId, identityToken, identityProvider) =>
			wrapAsync(
				hybrid.identify(
					externalId,
					identityToken ?? undefined,
					identityProvider ?? undefined
				)
			),
		isAppActive: () => hybrid.isAppActive(),
		logout: () => wrapAsync(hybrid.logout()),
		presentConsentPrompt: (privacyPolicyURL) =>
			wrapAsync(hybrid.presentConsentPrompt(privacyPolicyURL)),
		presentPreferences: (privacyPolicyURL) =>
			wrapAsync(hybrid.presentPreferences(privacyPolicyURL)),
		refresh: () => wrapAsync(hybrid.refresh()),
		registerConsentCategories: (categories) => {
			// A native build from before this method ignores the call.
			if (typeof hybrid.registerConsentCategories === 'function') {
				hybrid.registerConsentCategories(categories);
			}
		},
		requestTrackingAuthorization: () =>
			wrapAsync(hybrid.requestTrackingAuthorization()),
		requestTrackingAuthorizationWithOptions: (options) =>
			wrapAsync(hybrid.requestTrackingAuthorizationWithOptions(options)),
		reset: () => wrapAsync(hybrid.reset()),
		setIdentityTokenRefresh: (settings) => {
			if (typeof hybrid.setIdentityTokenRefresh === 'function') {
				hybrid.setIdentityTokenRefresh(settings);
			}
		},
		setOverrides: (overrides) => wrapAsync(hybrid.setOverrides(overrides)),
		setSessionGateState: (state) =>
			wrapAsync(hybrid.setSessionGateState(state)),
		showSessionScreen: (screen) => wrapAsync(hybrid.showSessionScreen(screen)),
	};
	attachOptionalMethods(
		adapted,
		hybrid as unknown as Partial<NativeInthModule>
	);
	return adapted;
};

interface InstalledDouble {
	readonly events: NativeEventsLike;
	readonly lifecycle: AppLifecycleLike;
	readonly nativeModule: NativeInthModule;
}

const defaultLifecycle = function defaultLifecycle(): AppLifecycleLike {
	return {
		addActiveListener: () => ({ remove: () => undefined }),
		isActive: () => true,
	};
};

let installed: InstalledDouble | null = null;
let cachedHybrid: InthNitro | null = null;
let cachedAdapted: NativeInthModule | null = null;

/**
 * Serve a module, emitter, and lifecycle double instead of the Nitro registry.
 *
 * @internal
 */
export const installNativeInth = function installNativeInth(
	nativeModule: NativeInthModule,
	events: NativeEventsLike,
	lifecycle: AppLifecycleLike = defaultLifecycle()
): () => void {
	const entry: InstalledDouble = { events, lifecycle, nativeModule };
	installed = entry;

	return () => {
		if (installed === entry) {
			installed = null;
		}
	};
};

const getHybridInstance = function getHybridInstance(): InthNitro {
	if (cachedHybrid !== null) {
		return cachedHybrid;
	}

	try {
		const proxy = (globalThis as { NitroModulesProxy?: NitroModulesProxyLike })
			.NitroModulesProxy;
		const HybridClass = proxy?.getHybridClass?.(NITRO_HYBRID_CLASS_NAME);
		if (typeof HybridClass !== 'function') {
			throw new TypeError(
				`Nitro hybrid class "${NITRO_HYBRID_CLASS_NAME}" is unavailable in this runtime`
			);
		}
		const instance = new HybridClass();
		cachedHybrid = instance;
		return instance;
	} catch (error: unknown) {
		throw new NativeInthUnavailableError(
			error instanceof Error ? error.message : String(error)
		);
	}
};

/**
 * Look up the `InthNitro` native module.
 *
 * @returns The adapted Nitro HybridObject.
 * @throws {NativeInthUnavailableError} When the native module is not linked.
 */
export const getNativeInth = function getNativeInth(): NativeInthModule {
	if (installed !== null) {
		return installed.nativeModule;
	}
	if (cachedAdapted === null) {
		cachedAdapted = adaptHybridObject(getHybridInstance());
	}
	return cachedAdapted;
};

/**
 * Check that a module exposes the core synchronous read and commit surface.
 */
export const hasNativeInthSurface = function hasNativeInthSurface(
	nativeModule: NativeInthModule
): boolean {
	return (
		typeof nativeModule.getBootstrap === 'function' &&
		typeof nativeModule.getSnapshot === 'function' &&
		typeof nativeModule.commit === 'function'
	);
};

/**
 * Build the event emitter for `InthNitro`.
 */
export const getNativeInthEvents =
	function getNativeInthEvents(): NativeEventsLike {
		if (installed !== null) {
			return installed.events;
		}

		const hybrid = getHybridInstance();
		const nativeModule = getNativeInth();
		if (!hasNativeInthSurface(nativeModule)) {
			throw new NativeInthUnavailableError(
				'the registered InthNitro module is missing getBootstrap, getSnapshot, or commit'
			);
		}

		return {
			addListener: (eventName, listener) => {
				const subscription = hybrid.addListener(eventName, (payload) => {
					listener(toEventJson(payload));
				});
				let removed = false;
				return {
					remove: () => {
						if (removed) {
							return;
						}
						removed = true;
						subscription.remove();
					},
				};
			},
		};
	};

/**
 * Access the host app's foreground-active lifecycle via `InthNitro`.
 */
export const getNativeAppLifecycle =
	function getNativeAppLifecycle(): AppLifecycleLike {
		if (installed !== null) {
			return installed.lifecycle;
		}

		try {
			const hybrid = getHybridInstance();
			return {
				addActiveListener: (listener) => {
					const subscription = hybrid.addAppActiveListener(listener);
					let removed = false;
					return {
						remove: () => {
							if (removed) {
								return;
							}
							removed = true;
							subscription.remove();
						},
					};
				},
				isActive: () => hybrid.isAppActive(),
			};
		} catch {
			return defaultLifecycle();
		}
	};

/**
 * Reset the cached HybridObject singleton (for tests only).
 *
 * @internal
 */
export const resetNativeInthCache = function resetNativeInthCache(): void {
	cachedHybrid = null;
	cachedAdapted = null;
};
