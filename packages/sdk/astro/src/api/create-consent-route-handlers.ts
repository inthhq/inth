/**
 * Schema-3 route handlers for `${routePrefix}/v1/consent/manifest`,
 * `${routePrefix}/v1/consent/wording`, and `${routePrefix}/v1/consent/init`.
 */

import { extractConsentRequestInputs } from '@inth/sdk/schema/types';
import {
	parseV3Manifest,
	parseV3Wording,
	V3_ROUTES,
} from '@inth/sdk/schema/v3';
import type { V3InitQuery, V3Manifest, V3Wording } from '@inth/sdk/schema/v3';
import {
	MANIFEST_PASSTHROUGH_HEADERS,
	readWaitUntil,
	resolveRequestProjectUrl,
	trimPathSlashes,
} from '@inth/sdk/server';
import type { ManifestFetch } from '@inth/sdk/server';
import { createManifestTransport } from '@inth/sdk/session';
import type { FetchLike } from '@inth/sdk/session';

import type { InthResolvedOptions } from '../inth-options.model';

/**
 * The per-request context a route or the middleware can pass so detached work
 * is registered with the platform's `waitUntil`.
 */
export interface RequestLifetime {
	locals?: unknown;
	/** Path below the route, from its rest parameter (`params.path` for `[...path]`). */
	path?: string;
}

interface AdapterLocals {
	cfContext?: unknown;
	runtime?: { ctx?: unknown };
}

/**
 * Hands a promise to the `waitUntil` an Astro adapter exposes (Cloudflare
 * `locals.cfContext` on Astro 6+, `locals.runtime.ctx` on Astro 5).
 */
export const waitUntilFromLocals = function waitUntilFromLocals(
	revalidation: Promise<void>,
	locals: unknown
): void {
	const adapterLocals = locals as AdapterLocals | undefined;
	const waitUntil =
		readWaitUntil(adapterLocals?.cfContext) ??
		readWaitUntil(adapterLocals?.runtime?.ctx);
	waitUntil?.(revalidation);
};

/** Options accepted by {@link createConsentRouteHandlers}. */
export interface ConsentRouteHandlerOptions {
	options: InthResolvedOptions;
	/** Override fetch, mainly for tests. */
	fetch?: ManifestFetch;
	/** Keeps detached work alive past the response. */
	onBackgroundRevalidate?: (revalidation: Promise<void>) => void;
}

const INIT_PATH = trimPathSlashes(V3_ROUTES.init);
const MANIFEST_PATH = trimPathSlashes(V3_ROUTES.manifest);
const WORDING_PATH = trimPathSlashes(V3_ROUTES.wording);
const READ_METHODS: ReadonlySet<string> = new Set(['GET', 'HEAD']);

interface CachedManifestEntry {
	manifest: V3Manifest;
	headers: Record<string, string>;
}

const routeManifestCache = new Map<string, CachedManifestEntry>();
const routeWordingCache = new Map<string, V3Wording>();

/** Clear the process-level schema-3 route manifest and wording caches (tests). @internal */
export const clearAstroRouteCaches = function clearAstroRouteCaches(): void {
	routeManifestCache.clear();
	routeWordingCache.clear();
};

const isOnRoute = function isOnRoute(url: string, prefix: string): boolean {
	const normalized = prefix.endsWith('/') ? prefix.slice(0, -1) : prefix;
	const [path = ''] = url.split(/[?#]/u);
	return path === normalized || path.startsWith(`${normalized}/`);
};

const combineTerritory = (
	country?: string,
	region?: string
): string | undefined => {
	if (!country) {
		return undefined;
	}
	const upper = country.toUpperCase();
	return region ? `${upper}-${region.toUpperCase()}` : upper;
};

const trimTrailingSlash = (url: string): string =>
	url.endsWith('/') ? url.slice(0, -1) : url;

const notFound = () => Response.json({ error: 'Not found' }, { status: 404 });

/**
 * Build the schema-3 `manifest`, `wording`, and `init` route handlers behind
 * the injected `${routePrefix}/[...path]` route.
 */
export const createConsentRouteHandlers = function createConsentRouteHandlers(
	handlerOptions: ConsentRouteHandlerOptions
) {
	const { i18n, mode, projectUrl, routePrefix } = handlerOptions.options;
	const manifestMode = mode.type === 'manifest' ? mode : undefined;
	const configuredBackend = manifestMode?.projectUrl ?? projectUrl;
	const configuredManifestUrl = manifestMode?.manifestUrl;
	if (routePrefix !== undefined) {
		for (const candidate of [configuredBackend, configuredManifestUrl]) {
			if (
				candidate &&
				candidate.startsWith('/') &&
				!candidate.startsWith('//') &&
				isOnRoute(candidate, routePrefix)
			) {
				throw new TypeError(
					`@inth/astro: ${candidate} points inside routePrefix ${routePrefix}, which would loop.`
				);
			}
		}
	}

	const fetchImpl = (handlerOptions.fetch ??
		globalThis.fetch.bind(globalThis)) as typeof globalThis.fetch;

	const resolveBackend = (request: Request): string => {
		if (!configuredBackend) {
			throw new Error('@inth/astro: pass projectUrl or manifestUrl.');
		}
		const resolved = resolveRequestProjectUrl(configuredBackend, {
			headers: request.headers,
			requestUrl: request.url,
		});
		if (!resolved) {
			throw new Error('@inth/astro: invalid projectUrl.');
		}
		return trimTrailingSlash(resolved);
	};

	const resolveManifestUrl = (request: Request): string => {
		if (configuredManifestUrl) {
			const resolved = resolveRequestProjectUrl(configuredManifestUrl, {
				headers: request.headers,
				requestUrl: request.url,
			});
			if (!resolved) {
				throw new Error('@inth/astro: invalid manifestUrl.');
			}
			return resolved;
		}
		return `${resolveBackend(request)}${V3_ROUTES.manifest}`;
	};

	const loadManifestEntry = async (
		request: Request
	): Promise<CachedManifestEntry> => {
		if (manifestMode?.snapshot) {
			return { headers: {}, manifest: manifestMode.snapshot };
		}
		const targetUrl = resolveManifestUrl(request);
		const cached = routeManifestCache.get(targetUrl);
		if (
			cached &&
			(cached.manifest.validUntil === null ||
				Date.now() <= Date.parse(cached.manifest.validUntil))
		) {
			return cached;
		}
		const response = await fetchImpl(targetUrl, {
			headers: { accept: 'application/json', ...manifestMode?.headers },
			method: 'GET',
		});
		if (!response.ok) {
			throw new Error(
				`@inth/astro: failed to fetch manifest from ${targetUrl} (${response.status}).`
			);
		}
		const parsed = parseV3Manifest(await response.json());
		const headers: Record<string, string> = {};
		for (const name of MANIFEST_PASSTHROUGH_HEADERS) {
			const value = response.headers.get(name);
			if (value) {
				headers[name] = value;
			}
		}
		const entry = { headers, manifest: parsed };
		routeManifestCache.set(targetUrl, entry);
		return entry;
	};

	const manifest = async function manifest(
		request: Request,
		_lifetime?: RequestLifetime
	): Promise<Response> {
		const entry = await loadManifestEntry(request);
		const headers = new Headers({
			'content-type': 'application/json',
			...entry.headers,
		});
		const { etag } = entry.headers;
		if (etag && request.headers.get('if-none-match') === etag) {
			return new Response(null, { headers, status: 304 });
		}
		return new Response(JSON.stringify(entry.manifest), { headers });
	};

	const wording = async function wording(
		request: Request,
		_lifetime?: RequestLifetime
	): Promise<Response> {
		const url = new URL(request.url);
		const lang = url.searchParams.get('lang') ?? '';
		const set = url.searchParams.get('set') ?? '';
		const backend = resolveBackend(request);
		const cacheKey = `${backend}\u0000${set}\u0000${lang}`;
		let body = routeWordingCache.get(cacheKey);
		if (!body) {
			const qs = new URLSearchParams();
			if (lang) {
				qs.set('lang', lang);
			}
			if (set) {
				qs.set('set', set);
			}
			const targetUrl = `${backend}${V3_ROUTES.wording}${qs.size > 0 ? `?${qs.toString()}` : ''}`;
			const response = await fetchImpl(targetUrl, {
				headers: { accept: 'application/json', ...manifestMode?.headers },
				method: 'GET',
			});
			if (!response.ok) {
				return new Response(null, { status: response.status });
			}
			body = parseV3Wording(await response.json());
			routeWordingCache.set(cacheKey, body);
		}
		return Response.json(body, {
			headers: { 'cache-control': 'public, max-age=31536000, immutable' },
		});
	};

	const buildInitQuery = (
		url: URL,
		fallbackLanguage: string | undefined
	): V3InitQuery => {
		const query: V3InitQuery = {};
		const age = url.searchParams.get('age');
		const b = url.searchParams.get('b');
		const lang =
			url.searchParams.get('lang') ?? i18n?.locale ?? fallbackLanguage;
		if (age) {
			query.age = age;
		}
		if (b) {
			query.b = b;
		}
		if (lang) {
			query.lang = lang;
		}
		return query;
	};

	const seedManifestCache = (backend: string): Map<string, V3Manifest> => {
		const manifestCache = new Map<string, V3Manifest>();
		if (manifestMode?.snapshot) {
			manifestCache.set(backend, manifestMode.snapshot);
		} else {
			const cached = routeManifestCache.get(`${backend}${V3_ROUTES.manifest}`);
			if (cached) {
				manifestCache.set(backend, cached.manifest);
			}
		}
		return manifestCache;
	};

	const init = async function init(
		request: Request,
		_lifetime?: RequestLifetime
	): Promise<Response> {
		const url = new URL(request.url);
		const backend = resolveBackend(request);
		const inputs = extractConsentRequestInputs(
			request.headers,
			i18n?.locale ? { language: i18n.locale } : undefined
		);
		const territory =
			manifestMode?.territory === undefined
				? (combineTerritory(
						manifestMode?.inputs?.country,
						manifestMode?.inputs?.region
					) ?? combineTerritory(inputs.country, inputs.region))
				: manifestMode.territory;
		const transportOptions: Parameters<typeof createManifestTransport>[0] = {
			backendURL: backend,
			cache: seedManifestCache(backend),
			fetch: fetchImpl as unknown as FetchLike,
			headers: manifestMode?.headers,
			wordingCache: routeWordingCache,
		};
		if (territory !== undefined) {
			transportOptions.territory = territory;
		}
		const transport = createManifestTransport(transportOptions);
		const output = await transport.init(buildInitQuery(url, inputs.language));
		return Response.json(output, {
			headers: { 'cache-control': 'private, no-store' },
		});
	};

	const GET = function GET(
		request: Request,
		lifetime?: RequestLifetime
	): Promise<Response> {
		if (!READ_METHODS.has(request.method.toUpperCase())) {
			return Promise.resolve(
				new Response(null, {
					headers: { allow: 'GET, HEAD' },
					status: 405,
				})
			);
		}
		const path =
			lifetime?.path === undefined
				? trimPathSlashes(new URL(request.url).pathname)
				: trimPathSlashes(lifetime.path);
		if (path === MANIFEST_PATH || path.endsWith('/manifest')) {
			return manifest(request, lifetime);
		}
		if (path === WORDING_PATH || path.endsWith('/wording')) {
			return wording(request, lifetime);
		}
		if (path === '' || path === INIT_PATH || path.endsWith('/init')) {
			return init(request, lifetime);
		}
		return Promise.resolve(notFound());
	};

	return { GET, init, manifest, wording };
};
