/**
 * Server-side first-paint resolution for the Nuxt plugin. Server-only: the
 * plugin loads it behind `import.meta.server`, so server-side transport
 * helpers and the server manifest snapshot never reach the client bundle.
 *
 * Resolves first paint exclusively through `resolveFirstPaint()` +
 * `firstPaintPayload()` from `@inth/sdk/session`, bounded by `timeoutMs`.
 */
import type { KernelOverrides } from '@inth/sdk/engine';
import type { V3Manifest, V3Wording } from '@inth/sdk/schema/v3';
import {
	readRequestConsent,
	registrableRootDomainOf,
	resolveRenderBudgetMs,
	withResolutionBudget,
} from '@inth/sdk/server';
import {
	acceptedSessionExperiment,
	createManifestTransport,
	createV2Transport,
	declaredConsentCategories,
	firstPaintPayload,
	resolveFirstPaint,
	serverInitOf,
} from '@inth/sdk/session';
import type {
	FetchLike,
	FirstPaintOptions,
	V2Transport,
	VerifiedState,
} from '@inth/sdk/session';
import {
	assertNotProduction,
	createSessionTestingTransport,
	territoryOf,
} from '@inth/sdk/testing';
import { toNuxtFirstPaint } from '@inth/vue/runtime/first-paint-snapshot.model.js';
import type { NuxtFirstPaint } from '@inth/vue/runtime/first-paint-snapshot.model.js';
import type { RuntimeConsentConfig } from '@inth/vue/runtime/vue-consent-kernel-context.model.js';

import snapshot from '#@inth/sdk/server-manifest-snapshot';

import { readNuxtMode } from './nuxt-mode';
import type { NuxtResolvedModeConfig } from './nuxt-mode';

/** Process-level caches for schema-3 manifests and wording on the server. */
const serverManifestCache = new Map<string, V3Manifest>();
const serverWordingCache = new Map<string, V3Wording>();

/** What the plugin read about the request with Nuxt's own composables. */
export interface NuxtConsentRequest {
	/** `useRequestHeaders()`. */
	headers: Record<string, string | undefined>;
	/** `useRequestURL()`. */
	url?: URL | string;
	/**
	 * `useRequestEvent()`: on Nitro v2 its `fetch` answers this app's routes
	 * in-process (Nitro's local fetch), and its `waitUntil` keeps detached
	 * work alive.
	 */
	event?: { fetch?: unknown; waitUntil?: unknown } | null;
	/**
	 * `useRequestFetch().native`: answers this app's routes in-process on
	 * Nitro v3, whose event has no `fetch`.
	 */
	fetch?: unknown;
	/** Optional verified state from `readVerifiedState()` for signed-in grants on first paint. */
	state?: VerifiedState;
}

const readServerSnapshot = (): V3Manifest | undefined =>
	snapshot &&
	typeof snapshot === 'object' &&
	'schema' in snapshot &&
	(snapshot as { schema?: unknown }).schema === 3
		? (snapshot as unknown as V3Manifest)
		: undefined;

const resolveRequestFetch = (
	backendURL: string,
	request: NuxtConsentRequest
): FetchLike | undefined => {
	if (!backendURL.startsWith('/') || backendURL.startsWith('//')) {
		return undefined;
	}
	const inProcess = [request.event?.fetch, request.fetch].find(
		(candidate) => typeof candidate === 'function'
	);
	return inProcess as FetchLike | undefined;
};

const buildServerTransport = function buildServerTransport(
	config: Partial<RuntimeConsentConfig> & NuxtResolvedModeConfig,
	request: NuxtConsentRequest,
	now: number,
	derivedTerritory: string | null
): V2Transport | undefined {
	const mode = readNuxtMode(config);
	if (mode.type === 'testing') {
		assertNotProduction('@inth/nuxt/testing');
		const territory = mode.territory ?? derivedTerritory ?? 'DE';
		return createSessionTestingTransport({
			iab:
				mode.iab ??
				Boolean(
					config.iab &&
					(typeof config.iab !== 'object' || config.iab.enabled !== false)
				),
			now: () => now,
			presentation: mode.presentation,
			purposes: mode.purposes,
			territory,
		});
	}

	const backendURL =
		config.projectUrl ??
		(mode.type === 'hosted'
			? (mode as { projectUrl?: string }).projectUrl
			: undefined);
	if (!backendURL) {
		return undefined;
	}

	const fetchImpl = resolveRequestFetch(backendURL, request);
	const modeHeaders =
		mode.type === 'hosted' || mode.type === 'manifest'
			? (mode as { headers?: Record<string, string> }).headers
			: undefined;

	if (mode.type === 'manifest') {
		const buildSnap =
			mode.source === 'runtime'
				? undefined
				: (mode.snapshot ?? readServerSnapshot());
		const territory =
			mode.territory === undefined ? derivedTerritory : mode.territory;
		// Nitro resolves a local path against the current request's origin.
		const local = backendURL.startsWith('/');
		const manifestOptions: Parameters<typeof createManifestTransport>[0] = {
			backendURL,
			cache: local ? undefined : serverManifestCache,
			fetch: fetchImpl,
			headers: modeHeaders,
			now: () => now,
			sdkPackage: '@inth/nuxt',
			snapshot: buildSnap,
			territory,
			wordingCache: local ? undefined : serverWordingCache,
		};
		return createManifestTransport(manifestOptions);
	}

	return createV2Transport({
		backendURL,
		fetch: fetchImpl,
		headers: modeHeaders,
		sdkPackage: '@inth/nuxt',
	});
};

/**
 * Resolves the visitor's first paint for a Nuxt server render through
 * `resolveFirstPaint()` from `@inth/sdk/session`. Never throws: an upstream
 * failure or timeout returns `undefined` so the browser resolves on mount.
 *
 * @returns Serializable {@link NuxtFirstPaint}, or `undefined` when skipped or failed.
 */
export const resolveNuxtConsent = async function resolveNuxtConsent(
	config: Partial<RuntimeConsentConfig> & NuxtResolvedModeConfig,
	request: NuxtConsentRequest
): Promise<NuxtFirstPaint | undefined> {
	const now = Date.now();
	const requestInputs = readRequestConsent({
		adapter: '@inth/nuxt',
		overrides: {
			country: config.overrides?.country,
			language: config.overrides?.language,
			region: config.overrides?.region,
		},
		request: { headers: request.headers, url: request.url },
		shared: false,
		storage: config.storageConfig,
	}).inputs;
	const derivedTerritory = territoryOf(
		requestInputs.country,
		requestInputs.region
	);
	const transport = buildServerTransport(
		config,
		request,
		now,
		derivedTerritory
	);
	if (!transport) {
		return undefined;
	}
	const budgetMs = resolveRenderBudgetMs(config.timeoutMs);
	const requestOverrides: KernelOverrides = {};
	if (requestInputs.country) {
		requestOverrides.country = requestInputs.country;
	}
	if (requestInputs.region) {
		requestOverrides.region = requestInputs.region;
	}
	if (requestInputs.language) {
		requestOverrides.language = requestInputs.language;
	}
	const declaredCategories = declaredConsentCategories({
		consentCategories: config.consentCategories,
		networkBlocker: config.networkBlocker,
		scripts: config.scripts,
		vendors: config.vendors,
	});
	const options: FirstPaintOptions = {
		consentCategories: declaredCategories,
		// A refused experiment is left out, so the page keeps its first paint.
		experiment: acceptedSessionExperiment(config.experiment, '@inth/nuxt'),
		headers: request.headers,
		language: requestOverrides.language,
		now,
		rootDomainOf: registrableRootDomainOf,
		state: request.state,
		storageConfig: config.storageConfig,
		transport,
	};
	try {
		const paint = await withResolutionBudget(
			resolveFirstPaint(options),
			budgetMs
		);
		const { surface, ...compactPayload } = firstPaintPayload(paint);
		const serverInit = serverInitOf(paint);
		const payload = serverInit
			? { ...compactPayload, init: serverInit }
			: { ...compactPayload, surface };
		return toNuxtFirstPaint(paint, payload, now, requestOverrides);
	} catch {
		return undefined;
	}
};
