import type {
	ConsentExperiment,
	KernelOverrides,
	StorageConfig,
} from '@inth/sdk/engine';
import type { Script } from '@inth/sdk/modules/script-loader';
import type { RuntimeContract } from '@inth/sdk/runtime';
import {
	acceptedSessionExperiment,
	firstPaintGateView,
	isFirstPaintScriptOpen,
	policies,
	resolveManifestTerritory,
	sessionRuntimeLoader,
	territoryRequestHeaders,
	withServerInit,
} from '@inth/sdk/session';
import type {
	FetchLike,
	FirstPaintPayload,
	PoliciesOptions,
	ServerInit,
	V2Transport,
} from '@inth/sdk/session';

/**
 * Policies-session helpers shared by `root-engine.tsx` on the server and in
 * the browser:
 * - contract-2 stored-choice check for returning visitors whose engine can
 *   wait for the page's priority images;
 * - read-only render-time decision for preloading `@inth/sdk/modules/script-loader`;
 * - streamed-state transport that holds `/init` until a streamed `state`
 *   promise settles without suspending page children.
 *
 * @internal
 */
import type { InthProviderMode } from '../provider';

const TEST_RECORD_V4_KEY = 'inth-test-v4';

const DEFAULT_V3_STORAGE_NAMES = [
	'inth',
	'c15t',
	'privacy-consent-storage',
] as const;

const v3NamesFor = (storageConfig: StorageConfig | undefined): string[] => {
	const custom = storageConfig?.storageKey;
	if (
		!custom ||
		(DEFAULT_V3_STORAGE_NAMES as readonly string[]).includes(custom)
	) {
		return [...DEFAULT_V3_STORAGE_NAMES];
	}
	return [custom, ...DEFAULT_V3_STORAGE_NAMES];
};

type PersistenceOption =
	| boolean
	| { skipHydration?: boolean; storageConfig?: StorageConfig };

const readBrowserCookie = (name: string): string | null => {
	try {
		for (const part of document.cookie.split(/;\s*/u)) {
			const index = part.indexOf('=');
			if (index > 0 && part.slice(0, index) === name) {
				return part.slice(index + 1);
			}
		}
	} catch {
		return null;
	}
	return null;
};

const cookieField = (
	cookieValue: string,
	field: string
): string | undefined => {
	const prefix = `${field}=`;
	for (const part of cookieValue.split('&')) {
		if (part.startsWith(prefix)) {
			return part.slice(prefix.length);
		}
	}
	return undefined;
};

const hasLegacyBrowserRecord = (
	paint: FirstPaintPayload,
	persistence: PersistenceOption | undefined,
	storageConfig: StorageConfig | undefined
): boolean => {
	const names =
		paint.cookie.name === TEST_RECORD_V4_KEY
			? []
			: v3NamesFor(
					(typeof persistence === 'object'
						? persistence.storageConfig
						: undefined) ?? storageConfig
				);
	for (const name of names) {
		const v = localStorage.getItem(name);
		if (v !== null && v !== '') {
			return true;
		}
		if (readBrowserCookie(name)) {
			return true;
		}
	}
	return false;
};

const isStoredV4NewerThanCookie = (
	raw: string,
	cookieValue: string
): boolean => {
	const rec = JSON.parse(raw) as {
		revision?: string;
		decisions?: Record<string, { at?: string }>;
	};
	const cookieRev = cookieField(cookieValue, 'r');
	if (
		cookieRev !== undefined &&
		typeof rec.revision === 'string' &&
		encodeURIComponent(rec.revision) !== cookieRev
	) {
		return true;
	}
	const cookieTimeField = cookieField(cookieValue, 't');
	if (cookieTimeField && rec.decisions) {
		const cookieTime = Number.parseInt(cookieTimeField, 36);
		for (const decision of Object.values(rec.decisions)) {
			if (decision?.at && Date.parse(decision.at) > cookieTime) {
				return true;
			}
		}
	}
	return false;
};

const isBrowserStateStale = (
	paint: FirstPaintPayload,
	persistence: PersistenceOption | undefined,
	storageConfig: StorageConfig | undefined
): boolean => {
	try {
		if (
			!paint.gpc &&
			(navigator as { globalPrivacyControl?: unknown }).globalPrivacyControl ===
				true
		) {
			return true;
		}
	} catch {
		// Ignore restricted navigator access.
	}
	if (
		paint.nextChangeAt !== null &&
		!(Date.now() < Date.parse(paint.nextChangeAt))
	) {
		return true;
	}
	if (persistence === false) {
		return false;
	}
	if (readBrowserCookie(paint.cookie.name) !== paint.cookie.value) {
		return true;
	}
	try {
		const raw = localStorage.getItem(paint.cookie.name);
		if (paint.cookie.value === null) {
			return (
				raw !== null ||
				hasLegacyBrowserRecord(paint, persistence, storageConfig)
			);
		}
		return raw !== null && isStoredV4NewerThanCookie(raw, paint.cookie.value);
	} catch {
		return true;
	}
};

export interface PreloadScriptLoaderCheckOptions {
	consentSource?: unknown;
	enabled?: boolean;
	firstPaint?: FirstPaintPayload;
	persistence?: PersistenceOption;
	scripts?: readonly Script[];
	storageConfig?: StorageConfig;
}

/**
 * Pure read-only check during browser render: should the root preload
 * `@inth/sdk/modules/script-loader` before hydration? Writes nothing.
 */
export const shouldPreloadScriptLoader = function shouldPreloadScriptLoader(
	options: PreloadScriptLoaderCheckOptions
): boolean {
	if (typeof document === 'undefined' || !options.scripts?.length) {
		return false;
	}
	if (options.enabled === false) {
		return true;
	}
	if (options.consentSource || !options.firstPaint) {
		return false;
	}
	if (
		isBrowserStateStale(
			options.firstPaint,
			options.persistence,
			options.storageConfig
		)
	) {
		return false;
	}
	const paint = options.firstPaint;
	const authoritativeView = firstPaintGateView(paint);
	const claimedView = paint.claimedOpen?.length
		? firstPaintGateView({
				...paint,
				open: [...paint.open, ...paint.claimedOpen],
			})
		: null;
	return options.scripts.some(
		(script) =>
			isFirstPaintScriptOpen(script, authoritativeView) ||
			(claimedView !== null && isFirstPaintScriptOpen(script, claimedView))
	);
};

export interface StreamedStateResolution {
	mode?: InthProviderMode;
	overrides?: KernelOverrides;
	projectUrl?: string;
	routePrefix?: string;
	/** The server render's `/init` answer (`initialFirstPaint.init`). */
	serverInit?: ServerInit;
	/**
	 * The envelope the server render built (`initialFirstPaint.surface
	 * .envelope`), whose hash the session reuses for the same envelope.
	 */
	serverEnvelope?: unknown;
}

/**
 * The parts of a streamed state's first paint a {@link StreamedStateResolution}
 * hands to the browser session: its `/init` answer and its envelope.
 *
 * @internal
 */
export const serverFirstPaintOf = (
	paint: FirstPaintPayload | undefined
): Pick<StreamedStateResolution, 'serverEnvelope' | 'serverInit'> => ({
	serverEnvelope: paint?.surface?.envelope,
	serverInit: paint?.init,
});

const loadSessionCore = () => sessionRuntimeLoader.load();

const buildManifestTransportFor = async (
	mode: Extract<InthProviderMode, { type: 'manifest' }>,
	backendURL: string,
	overrides: KernelOverrides | undefined,
	routePrefix: string | undefined,
	pkg: string
): Promise<V2Transport> => {
	const fetchImpl =
		'fetch' in mode ? (mode.fetch as FetchLike | undefined) : undefined;
	const headers = 'headers' in mode ? mode.headers : undefined;
	const territory = resolveManifestTerritory(
		{
			inputs: 'inputs' in mode ? mode.inputs : undefined,
			territory: 'territory' in mode ? mode.territory : undefined,
		},
		overrides
	);
	if (routePrefix) {
		const { createV2Transport } = await loadSessionCore();
		return createV2Transport({
			backendURL,
			fetch: fetchImpl,
			headers,
			initBaseURL: routePrefix,
			initHeaders:
				territory === null ? undefined : territoryRequestHeaders(territory),
			sdkMode: 'manifest',
			sdkPackage: pkg,
		});
	}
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
	if (territory !== undefined) {
		manifestOptions.territory = territory;
	}
	return createManifestTransport(manifestOptions);
};

const buildTransportFor = async (
	resolved: StreamedStateResolution,
	pkg: string
): Promise<V2Transport> => {
	const { mode, overrides, projectUrl, routePrefix } = resolved;
	if (mode && typeof mode === 'object') {
		if (mode.type === 'testing') {
			const territory = resolveManifestTerritory(
				'territory' in mode ? { territory: mode.territory } : {},
				overrides
			);
			// Loaded on demand so production bundles never include it. The
			// provider imports the same module, so bundlers emit one chunk.
			const { sessionTestingTransport } = await import('../testing');
			return sessionTestingTransport({ territory: territory ?? 'DE' });
		}
		if (mode.type === 'manifest' && (projectUrl || routePrefix)) {
			return buildManifestTransportFor(
				mode,
				(projectUrl ?? routePrefix) as string,
				overrides,
				routePrefix,
				pkg
			);
		}
	}
	if (mode === undefined && routePrefix) {
		const { createV2Transport } = await loadSessionCore();
		return createV2Transport({
			backendURL: projectUrl ?? routePrefix,
			initBaseURL: routePrefix,
			initHeaders: territoryRequestHeaders(
				resolveManifestTerritory({}, overrides)
			),
			sdkPackage: pkg,
		});
	}
	if (!projectUrl) {
		throw new Error(
			`${pkg}: \`projectUrl\` is required. Set it to your Inth project URL, or use testing() in tests.`
		);
	}
	const { createV2Transport } = await loadSessionCore();
	return createV2Transport({ backendURL: projectUrl, sdkPackage: pkg });
};

/**
 * A policies session contract whose transport waits for a streamed `state`
 * promise before calling `/init`, without suspending the page tree.
 */
export const createStreamedStateContract = function createStreamedStateContract<
	State,
>(
	settled: Promise<State | undefined>,
	resolveTarget: (state: State | undefined) => StreamedStateResolution,
	options: {
		onIdentityTokenExpired?: PoliciesOptions['onIdentityTokenExpired'];
		pkg: string;
	}
): RuntimeContract {
	let delegatePromise: Promise<V2Transport> | undefined;
	let resolvedDelegate: V2Transport | undefined;
	// Read by the session when it builds its first envelope, after `/init`,
	// which waits for the streamed state.
	let streamedEnvelope: unknown;
	let hasTerritoryOverride = false;
	let pendingTerritory: string | null | undefined;
	const loadDelegate = (): Promise<V2Transport> => {
		delegatePromise ??= (async () => {
			const resolved = resolveTarget(await settled);
			streamedEnvelope = resolved.serverEnvelope;
			const built = await buildTransportFor(resolved, options.pkg);
			// The server's /init answer was resolved for the server's
			// territory, so a territory the page overrides asks the backend.
			const delegate =
				resolved.serverInit && !hasTerritoryOverride
					? withServerInit(built, resolved.serverInit)
					: built;
			if (hasTerritoryOverride) {
				delegate.setTerritory?.(pendingTerritory);
			}
			resolvedDelegate = delegate;
			return delegate;
		})();
		return delegatePromise;
	};
	let kernelSeq = 0;
	let adoptionDeclined = false;
	let holdPromise: Promise<void> | null = null;
	let releaseInitHold: (() => void) | null = null;
	return {
		contract: 2,
		createKernel(config, runtime) {
			kernelSeq += 1;
			const seq = kernelSeq;
			if (seq > 1) {
				releaseInitHold = null;
				holdPromise = null;
			}
			const hasExperiment = runtime.experiment !== undefined;
			const transport: V2Transport = {
				async commands(body) {
					return await (await loadDelegate()).commands(body);
				},
				async impressions(body) {
					const delegate = await loadDelegate();
					if (delegate.impressions) {
						await delegate.impressions(body);
					}
				},
				async init(query) {
					const resolved = await settled;
					const resolvedExperiment = (
						resolved as { readonly experiment?: ConsentExperiment } | undefined
					)?.experiment;
					if (
						seq === 1 &&
						!hasExperiment &&
						!adoptionDeclined &&
						acceptedSessionExperiment(resolvedExperiment, options.pkg) !==
							undefined
					) {
						// The root adopts `resolved.experiment` via `runtime.update()` and
						// replaces this boot kernel; hold so it neither fetches `/init`
						// twice nor flashes the default layout before handoff. If adoption
						// is declined (e.g. returning visitor with kept choice or a prior
						// experiment option), `onExperimentAdoptionDeclined` releases this
						// hold so `/init` proceeds normally.
						holdPromise ??= new Promise<void>((resolve) => {
							releaseInitHold = resolve;
						});
						await holdPromise;
					}
					return await (await loadDelegate()).init(query);
				},
				setTerritory(territory) {
					hasTerritoryOverride = true;
					pendingTerritory = territory;
					resolvedDelegate?.setTerritory?.(territory);
				},
				async state(body) {
					return await (await loadDelegate()).state(body);
				},
			};
			// A first paint given to the kernel carries its own envelope.
			const session: PoliciesOptions = { transport };
			if (config.initialFirstPaint?.surface?.envelope === undefined) {
				session.serverEnvelope = () => streamedEnvelope;
			}
			if (options.onIdentityTokenExpired) {
				session.onIdentityTokenExpired = options.onIdentityTokenExpired;
			}
			return policies(session).createKernel(config, runtime);
		},
		hasOfflinePolicy: false,
		hasOwnBackend: true,
		onExperimentAdoptionDeclined() {
			adoptionDeclined = true;
			const release = releaseInitHold;
			releaseInitHold = null;
			holdPromise = null;
			release?.();
		},
	};
};
