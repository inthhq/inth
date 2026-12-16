/**
 * The same-origin consent route of the policies contract, without a
 * framework: it answers `/v1/consent/manifest`, `/v1/consent/wording` and
 * `/v1/consent/init` in the schema-3 shape the policies session reads.
 *
 * A framework adapter gives it a web `Request`, the path below its mount,
 * and what it resolved for the request (backend URL, snapshot, fetch,
 * territory). Every other path is the adapter's: it forwards it through the
 * proxy or answers 404. An adapter that already serves the manifest and the
 * wording another way takes `init` alone with `paths`.
 *
 * One copy of this logic, so the adapters cannot drift. `/init` is answered
 * through `createManifestTransport`, the transport a browser in manifest
 * mode uses, so the route and the browser resolve a policy the same way.
 */
import {
	parseV3Manifest,
	parseV3Wording,
	V3_ROUTES,
} from '@inth/sdk-schema/v3';
import type { V3InitQuery, V3Manifest, V3Wording } from '@inth/sdk-schema/v3';

import { inthVersionHeaders } from '../libs/inth-version-header';
import { trimTrailingSlash } from '../libs/trim-slash';
import { createManifestTransport } from '../session/manifest';
import {
	cachedServerManifestAge,
	manifestCacheKey,
	readManifestCache,
	serverManifestCache,
	serverWordingCache,
	shareableManifestUrl,
	writeWordingCache,
} from '../session/server-cache';
import {
	manifestRequestHeaders,
	readServerManifest,
} from '../session/server-manifest';
import { TEST_CONTEXT_HEADER } from '../session/transport';
import type { FetchLike } from '../session/transport';
import { trimPathSlashes } from './server-adapter.model';

/** What a framework adapter resolved for one request. */
export interface PoliciesConsentRouteUpstream {
	/** The backend. A `/`-relative URL is resolved against the request. */
	projectUrl: string | undefined;
	/** A schema-3 manifest the deployment holds, such as a build snapshot. */
	snapshot?: V3Manifest | undefined;
	/**
	 * Where the manifest is read, when it is not the backend's own
	 * `/v1/consent/manifest`: a CDN copy, say. A `/`-relative URL is resolved
	 * against the request. Used for the manifest path and for init.
	 */
	manifestUrl?: string | undefined;
	/** Reaches the backend. Defaults to `globalThis.fetch`. */
	fetch?: typeof globalThis.fetch;
	/** The visitor's territory, such as `DE` or `US-CA`, when known. */
	territory?: string | null;
}

/** The paths this route answers itself. */
export type PoliciesConsentRoutePath = 'init' | 'manifest' | 'wording';

/** Options for {@link createPoliciesConsentRoute}. */
export interface PoliciesConsentRouteOptions {
	/** @internal */
	sdkPackage?: string;
	/**
	 * The paths this route answers. The rest are left to the adapter.
	 *
	 * Manifests are server-only by default, so this route answers only `'init'`
	 * (resolving each visitor from the server's manifest and returning only
	 * that visitor's single-language `V3InitOutput`). Pass `'manifest'` or
	 * `'wording'` explicitly only when a caller intentionally exposes them.
	 *
	 * @default ['init']
	 */
	paths?: readonly PoliciesConsentRoutePath[];
	/**
	 * Share the process-wide schema-3 manifest and wording caches with server
	 * renders (`firstPaintForRequest`), so a manifest already read by a page
	 * render is reused by `/v1/consent/manifest`, `/v1/consent/wording`, and
	 * `/v1/consent/init` after any required revalidation.
	 *
	 * @default false
	 */
	sharedCache?: boolean;
}

/** A consent route for the policies contract. */
export interface PoliciesConsentRoute {
	/**
	 * Answers a `GET` for the manifest, the wording or init.
	 *
	 * @param path - The path below the route's mount (`v1/consent/init`,
	 * `init`, or `''` for a fixed init mount). Without one it is read from
	 * the request URL: the `v1/consent/…` part, else a last segment of
	 * `manifest` or `wording`, else init.
	 * @returns The response, or `null` for a path or method this route does
	 * not answer: the adapter forwards it or answers 404.
	 */
	serve: (
		request: Request,
		path: string | undefined,
		upstream: PoliciesConsentRouteUpstream
	) => Promise<Response | null>;
}

const PATHS: Readonly<Record<string, PoliciesConsentRoutePath>> = {
	'': 'init',
	init: 'init',
	manifest: 'manifest',
	'v1/consent/init': 'init',
	'v1/consent/manifest': 'manifest',
	'v1/consent/wording': 'wording',
	wording: 'wording',
};

/** Whether `value` is a schema-3 manifest. */
export const isV3Manifest = (value: unknown): value is V3Manifest =>
	typeof value === 'object' &&
	value !== null &&
	(value as { schema?: unknown }).schema === 3 &&
	Array.isArray((value as { table?: unknown }).table);

/**
 * The visitor's territory from a country and region, as an ISO code:
 * `DE`, or `US-CA` with a region.
 */
export const consentTerritory = function consentTerritory(
	country: string | null | undefined,
	region: string | null | undefined
): string | null {
	if (!country) {
		return null;
	}
	const upper = country.toUpperCase();
	return region ? `${upper}-${region.toUpperCase()}` : upper;
};

const GEO_HEADER_PAIRS: readonly (readonly [string, string])[] = [
	['x-inth-country', 'x-inth-region'],
	['x-vercel-ip-country', 'x-vercel-ip-country-region'],
	['cf-ipcountry', 'cf-region-code'],
];

/**
 * The visitor's territory from the request's geo headers: Inth's own, then
 * Vercel's, then Cloudflare's. `inputs` are what an adapter already
 * resolved for the request, and win.
 */
export const consentTerritoryFromRequest = function consentTerritoryFromRequest(
	headers: Headers,
	inputs: { country?: string | null; region?: string | null } = {}
): string | null {
	if (inputs.country) {
		return consentTerritory(inputs.country, inputs.region);
	}
	for (const [countryHeader, regionHeader] of GEO_HEADER_PAIRS) {
		const country = headers.get(countryHeader);
		if (country) {
			return consentTerritory(
				country,
				inputs.region ?? headers.get(regionHeader)
			);
		}
	}
	return null;
};

const pathOf = function pathOf(
	request: Request,
	path: string | undefined
): string {
	if (path !== undefined) {
		return trimPathSlashes(path);
	}
	const pathname = trimPathSlashes(new URL(request.url).pathname);
	const at = pathname.indexOf('v1/consent/');
	if (at !== -1) {
		return pathname.slice(at);
	}
	// A fixed mount: its last segment names the manifest or the wording,
	// and any other mount answers init.
	const last = pathname.split('/').at(-1) ?? '';
	return last === 'manifest' || last === 'wording' ? last : '';
};

const initQueryOf = function initQueryOf(url: URL): V3InitQuery {
	const query: V3InitQuery = {};
	for (const name of ['age', 'lang', 'b'] as const) {
		const value = url.searchParams.get(name);
		if (value) {
			query[name] = value;
		}
	}
	return query;
};

const unavailable = (message: string): Response =>
	Response.json({ error: message }, { status: 502 });

// A render can populate the shared cache using the compact wire parser.
// Check the full response schema once before exposing that object over HTTP.
const checked = new WeakMap<V3Manifest, V3Manifest>();
const publicManifest = function publicManifest(
	manifest: V3Manifest
): V3Manifest {
	const prior = checked.get(manifest);
	if (prior) {
		return prior;
	}
	const parsed = parseV3Manifest(manifest);
	checked.set(manifest, parsed);
	return parsed;
};

/**
 * The backend's base URL for a request, or `null` when none is configured
 * or a relative one points back at the route that is asking.
 */
const backendOf = function backendOf(
	request: Request,
	projectUrl: string | undefined
): string | null {
	if (!projectUrl) {
		return null;
	}
	if (!projectUrl.startsWith('/')) {
		return trimTrailingSlash(projectUrl);
	}
	const url = new URL(request.url);
	const mount = trimPathSlashes(projectUrl);
	const asked = trimPathSlashes(url.pathname);
	if (asked === mount || asked.startsWith(`${mount}/`)) {
		return null;
	}
	return trimTrailingSlash(new URL(projectUrl, url).href);
};

/**
 * Creates the consent route. It holds the manifest and wording it fetched,
 * so create one per mount and reuse it across requests.
 *
 * @example
 * ```ts
 * const route = createPoliciesConsentRoute();
 * const response =
 *   (await route.serve(request, params.splat, {
 *     projectUrl,
 *     territory: consentTerritoryFromRequest(request.headers),
 *   })) ?? new Response(null, { status: 404 });
 * ```
 */
export const createPoliciesConsentRoute = function createPoliciesConsentRoute(
	options: PoliciesConsentRouteOptions = {}
): PoliciesConsentRoute {
	const answered = new Set<PoliciesConsentRoutePath>(options.paths ?? ['init']);
	const manifestCache = options.sharedCache
		? serverManifestCache
		: new Map<string, V3Manifest>();
	const wordingCache = options.sharedCache
		? serverWordingCache
		: new Map<string, V3Wording>();

	const serveManifest = async (
		request: Request,
		backend: string | null,
		resolvedManifestUrl: string | undefined,
		upstream: PoliciesConsentRouteUpstream,
		fetchImpl: typeof globalThis.fetch
	): Promise<Response> => {
		const testContext = request.headers.get(TEST_CONTEXT_HEADER);
		if (!testContext && upstream.snapshot) {
			return Response.json(upstream.snapshot, {
				headers: { 'cache-control': 'public, max-age=60' },
			});
		}
		const targetUrl =
			resolvedManifestUrl ??
			(backend === null ? null : manifestCacheKey(backend));
		if (targetUrl === null) {
			return unavailable('Consent manifest source is not configured.');
		}
		try {
			const isolated = testContext || !shareableManifestUrl(targetUrl);
			const cache = isolated ? new Map<string, V3Manifest>() : manifestCache;
			const cached = readManifestCache(cache, targetUrl);
			if (cached) {
				return Response.json(publicManifest(cached.manifest), {
					headers: {
						age: String(cachedServerManifestAge(cached.meta)),
						'cache-control': cached.meta?.cacheControl ?? 'public, max-age=60',
					},
				});
			}
			const result = await readServerManifest({
				cache,
				check: publicManifest,
				key: targetUrl,
				now: Date.now,
				async request(etag) {
					try {
						return await fetchImpl(targetUrl, {
							headers: manifestRequestHeaders({
								...inthVersionHeaders(),
								...(testContext && { [TEST_CONTEXT_HEADER]: testContext }),
								...(etag && { 'if-none-match': etag }),
							}),
							method: 'GET',
						});
					} catch {
						return unavailable('Consent manifest upstream is unavailable.');
					}
				},
			});
			if ('error' in result) {
				return result.error;
			}
			const headers = new Headers();
			if (isolated) {
				headers.set('cache-control', 'private, no-store');
			} else {
				if (result.cacheControl) {
					headers.set('cache-control', result.cacheControl);
				}
				if (result.age) {
					headers.set('age', result.age);
				}
			}
			return Response.json(publicManifest(result.manifest), { headers });
		} catch {
			return unavailable(
				'Consent manifest upstream returned an invalid payload.'
			);
		}
	};

	const serveWording = async (
		url: URL,
		backend: string | null,
		fetchImpl: typeof globalThis.fetch
	): Promise<Response> => {
		if (backend === null) {
			return unavailable('Consent backend projectUrl is not configured.');
		}
		const requestedSet = url.searchParams.get('set');
		const requestedLang = url.searchParams.get('lang');
		if (requestedSet && requestedLang) {
			const cached = wordingCache.get(`${requestedSet}\u0000${requestedLang}`);
			if (cached !== undefined) {
				return Response.json(cached, {
					headers: {
						'cache-control': 'public, max-age=31536000, immutable',
					},
				});
			}
		}
		const response = await fetchImpl(
			`${backend}${V3_ROUTES.wording}${url.search}`,
			{ headers: inthVersionHeaders(), method: 'GET' }
		);
		if (!response.ok) {
			return response;
		}
		const parsed = parseV3Wording(await response.json());
		writeWordingCache(
			wordingCache,
			`${parsed.templateSet}\u0000${parsed.language}`,
			parsed
		);
		return Response.json(parsed, {
			headers: {
				'cache-control':
					response.headers.get('cache-control') ??
					'public, max-age=31536000, immutable',
			},
		});
	};

	const serveInit = async (
		request: Request,
		url: URL,
		backend: string | null,
		resolvedManifestUrl: string | undefined,
		upstream: PoliciesConsentRouteUpstream,
		fetchImpl: typeof globalThis.fetch
	): Promise<Response> => {
		if (backend === null) {
			return unavailable('Consent backend projectUrl is not configured.');
		}
		// A test context names its own policy, so nothing cached answers it.
		// Otherwise the manifest and any cached wording stay on the server so
		// it keeps answering while the backend is down. A manifest with inline
		// normalized wording answers with zero backend requests.
		const testContext = request.headers.get(TEST_CONTEXT_HEADER);
		const transport = createManifestTransport({
			backendURL: backend,
			cache: testContext ? undefined : manifestCache,
			fetch: fetchImpl as unknown as FetchLike,
			manifestUrl: resolvedManifestUrl,
			sdkPackage: options.sdkPackage,
			snapshot: testContext ? undefined : upstream.snapshot,
			territory: upstream.territory ?? null,
			testContext,
			wordingCache: testContext ? undefined : wordingCache,
		});
		let init: Awaited<ReturnType<typeof transport.init>>;
		try {
			init = await transport.init(initQueryOf(url));
		} catch {
			// The manifest and the backend's own `/init` both failed. The
			// browser treats this as a failed init and keeps scripts off.
			return unavailable('Consent init is unavailable.');
		}
		// One visitor's policy: never stored by a shared cache.
		return Response.json(init, {
			headers: { 'cache-control': 'private, no-store' },
		});
	};

	return {
		serve(request, path, upstream) {
			if (request.method !== 'GET' && request.method !== 'HEAD') {
				return Promise.resolve(null);
			}
			const route = PATHS[pathOf(request, path)];
			if (route === undefined || !answered.has(route)) {
				return Promise.resolve(null);
			}
			const url = new URL(request.url);
			const backend = backendOf(request, upstream.projectUrl);
			const resolvedManifestUrl = upstream.manifestUrl
				? new URL(upstream.manifestUrl, url).href
				: undefined;
			const fetchImpl = upstream.fetch ?? globalThis.fetch;
			if (route === 'manifest') {
				return serveManifest(
					request,
					backend,
					resolvedManifestUrl,
					upstream,
					fetchImpl
				);
			}
			if (route === 'wording') {
				return serveWording(url, backend, fetchImpl);
			}
			return serveInit(
				request,
				url,
				backend,
				resolvedManifestUrl,
				upstream,
				fetchImpl
			);
		},
	};
};
