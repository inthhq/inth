/**
 * Server-side first-paint resolution for the Nuxt plugin. Server-only: the
 * plugin loads it behind `import.meta.server`, so server-side transport
 * helpers and the server manifest snapshot never reach the client bundle.
 *
 * Resolves first paint exclusively through `resolveFirstPaint()` +
 * `firstPaintPayload()` from `@inth/sdk/session`, bounded by `timeoutMs`.
 */
import type { V3Manifest, V3Wording } from '@inth/sdk/schema/v3';
import { resolveRenderBudgetMs, withResolutionBudget } from '@inth/sdk/server';
import {
	acceptedSessionExperiment,
	createManifestTransport,
	createV2Transport,
	firstPaintPayload,
	resolveFirstPaint,
	trimTrailingSlash,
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

import snapshot from '#@inth/sdk/server-manifest-snapshot';

import { readNuxtMode } from './nuxt-mode';
import type { NuxtResolvedModeConfig } from './nuxt-mode';
import { toNuxtFirstPaint } from './session-first-paint.model';
import type { NuxtFirstPaint } from './session-first-paint.model';
import type { RuntimeConsentConfig } from './vue-consent-kernel-context.model';

/** Process-level caches for schema-3 manifests and wording on the server. */
const serverManifestCache = new Map<string, V3Manifest>();
const serverWordingCache = new Map<string, V3Wording>();

const headerValue = (
	headers: Record<string, string | undefined>,
	name: string
): string | undefined => {
	const direct = headers[name];
	if (direct !== undefined) {
		return direct;
	}
	const lower = name.toLowerCase();
	for (const [key, value] of Object.entries(headers)) {
		if (key.toLowerCase() === lower) {
			return value;
		}
	}
	return undefined;
};

/** What the plugin read about the request with Nuxt's own composables. */
export interface NuxtConsentRequest {
	/** `useRequestHeaders()`. */
	headers: Record<string, string | undefined>;
	/** `useRequestURL()`. */
	url?: URL | string;
	/**
	 * `useRequestEvent()`: its `fetch` answers this app's routes in-process
	 * (Nitro's local fetch), and its `waitUntil` keeps detached work alive.
	 */
	event?: { fetch?: unknown; waitUntil?: unknown } | null;
	/** Optional verified state from `readVerifiedState()` for signed-in grants on first paint. */
	state?: VerifiedState;
}

const territoryFromHeaders = (
	headers: Record<string, string | undefined>,
	overrides?: { country?: string; region?: string }
): string | null | undefined => {
	const country =
		overrides?.country ??
		headerValue(headers, 'x-inth-country') ??
		headerValue(headers, 'cf-ipcountry') ??
		headerValue(headers, 'x-vercel-ip-country') ??
		headerValue(headers, 'cloudfront-viewer-country');
	const region =
		overrides?.region ??
		headerValue(headers, 'x-inth-region') ??
		headerValue(headers, 'x-vercel-ip-country-region') ??
		headerValue(headers, 'cloudfront-viewer-country-region');
	if (!country) {
		return undefined;
	}
	return territoryOf(country, region);
};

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
	if (
		backendURL.startsWith('/') &&
		!backendURL.startsWith('//') &&
		typeof request.event?.fetch === 'function'
	) {
		return request.event.fetch as FetchLike;
	}
	return undefined;
};

const buildServerTransport = function buildServerTransport(
	config: Partial<RuntimeConsentConfig> & NuxtResolvedModeConfig,
	request: NuxtConsentRequest,
	now: number
): V2Transport | undefined {
	const mode = readNuxtMode(config);
	if (mode.type === 'testing') {
		assertNotProduction('@inth/nuxt/testing');
		const territory =
			mode.territory ??
			territoryFromHeaders(request.headers, config.overrides) ??
			'DE';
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
		if (mode.resolve === 'browser') {
			return undefined;
		}
		const buildSnap =
			mode.source === 'runtime'
				? undefined
				: (mode.snapshot ?? readServerSnapshot());
		if (buildSnap) {
			serverManifestCache.set(trimTrailingSlash(backendURL), buildSnap);
		}
		const territory =
			mode.territory ?? territoryFromHeaders(request.headers, config.overrides);
		const manifestOptions: Parameters<typeof createManifestTransport>[0] = {
			backendURL,
			cache: serverManifestCache,
			fetch: fetchImpl,
			headers: modeHeaders,
			now: () => now,
			wordingCache: serverWordingCache,
		};
		if (territory !== undefined) {
			manifestOptions.territory = territory;
		}
		return createManifestTransport(manifestOptions);
	}

	return createV2Transport({
		backendURL,
		fetch: fetchImpl,
		headers: modeHeaders,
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
	const transport = buildServerTransport(config, request, now);
	if (!transport) {
		return undefined;
	}
	const budgetMs = resolveRenderBudgetMs(config.timeoutMs);
	const options: FirstPaintOptions = {
		// A refused experiment is left out, so the page keeps its first paint.
		experiment: acceptedSessionExperiment(config.experiment, '@inth/nuxt'),
		headers: request.headers,
		language: config.overrides?.language,
		now,
		state: request.state,
		storageConfig: config.storageConfig,
		transport,
	};
	try {
		const paint = await withResolutionBudget(
			resolveFirstPaint(options),
			budgetMs
		);
		return toNuxtFirstPaint(paint, firstPaintPayload(paint), now);
	} catch {
		return undefined;
	}
};
