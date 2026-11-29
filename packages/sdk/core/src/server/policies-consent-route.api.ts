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

import { trimTrailingSlash } from '../libs/trim-slash';
import { createManifestTransport } from '../session/manifest';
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
	/**
	 * The paths this route answers. The rest are left to the adapter.
	 *
	 * @default ['init', 'manifest', 'wording']
	 */
	paths?: readonly PoliciesConsentRoutePath[];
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

const COUNTRY_HEADERS = [
	'x-inth-country',
	'x-vercel-ip-country',
	'cf-ipcountry',
];
const REGION_HEADERS = [
	'x-inth-region',
	'x-vercel-ip-country-region',
	'cf-region-code',
];

const firstHeader = (
	headers: Headers,
	names: readonly string[]
): string | null =>
	names.map((name) => headers.get(name)).find(Boolean) ?? null;

/**
 * The visitor's territory from the request's geo headers: Inth's own, then
 * Vercel's, then Cloudflare's. `inputs` are what an adapter already
 * resolved for the request, and win.
 */
export const consentTerritoryFromRequest = function consentTerritoryFromRequest(
	headers: Headers,
	inputs: { country?: string | null; region?: string | null } = {}
): string | null {
	return consentTerritory(
		inputs.country ?? firstHeader(headers, COUNTRY_HEADERS),
		inputs.region ?? firstHeader(headers, REGION_HEADERS)
	);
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
 * `fetchImpl`, reading the manifest from `manifestUrl` in place of the
 * backend's own `/v1/consent/manifest`. Everything else goes where it went.
 */
const readingManifestFrom = function readingManifestFrom(
	fetchImpl: typeof globalThis.fetch,
	backend: string | null,
	manifestUrl: string | undefined
): typeof globalThis.fetch {
	if (backend === null || manifestUrl === undefined) {
		return fetchImpl;
	}
	const own = `${backend}${V3_ROUTES.manifest}`;
	return (input, init) => {
		const asked = typeof input === 'string' ? input : String(input);
		return asked === own || asked.startsWith(`${own}?`)
			? fetchImpl(manifestUrl, init)
			: fetchImpl(input, init);
	};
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
	const answered = new Set<PoliciesConsentRoutePath>(
		options.paths ?? ['init', 'manifest', 'wording']
	);
	const manifestCache = new Map<string, V3Manifest>();
	const wordingCache = new Map<string, V3Wording>();

	const serveManifest = async (
		backend: string | null,
		upstream: PoliciesConsentRouteUpstream,
		fetchImpl: typeof globalThis.fetch
	): Promise<Response> => {
		if (upstream.snapshot) {
			return Response.json(upstream.snapshot, {
				headers: { 'cache-control': 'public, max-age=60' },
			});
		}
		if (backend === null) {
			return unavailable('Consent manifest source is not configured.');
		}
		const response = await fetchImpl(`${backend}${V3_ROUTES.manifest}`, {
			method: 'GET',
		});
		if (!response.ok) {
			return response;
		}
		const parsed = parseV3Manifest(await response.json());
		manifestCache.set(backend, parsed);
		const headers = new Headers({ 'content-type': 'application/json' });
		const cacheControl = response.headers.get('cache-control');
		if (cacheControl) {
			headers.set('cache-control', cacheControl);
		}
		return new Response(JSON.stringify(parsed), { headers });
	};

	const serveWording = async (
		url: URL,
		backend: string | null,
		fetchImpl: typeof globalThis.fetch
	): Promise<Response> => {
		if (backend === null) {
			return unavailable('Consent backend projectUrl is not configured.');
		}
		const response = await fetchImpl(
			`${backend}${V3_ROUTES.wording}${url.search}`,
			{ method: 'GET' }
		);
		if (!response.ok) {
			return response;
		}
		return Response.json(parseV3Wording(await response.json()), {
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
		upstream: PoliciesConsentRouteUpstream,
		fetchImpl: typeof globalThis.fetch
	): Promise<Response> => {
		if (backend === null) {
			return unavailable('Consent backend projectUrl is not configured.');
		}
		// A test context names its own policy, so nothing cached answers it.
		// Otherwise the manifest and the wording this route has read stay with
		// it, so it keeps answering while the backend is down: from the
		// snapshot or the last manifest it read, and the wording it already
		// holds. A snapshot carries no wording, so a route that has never
		// reached the backend cannot answer.
		const testContext = request.headers.get(TEST_CONTEXT_HEADER);
		const transport = createManifestTransport({
			backendURL: backend,
			cache: testContext ? undefined : manifestCache,
			fetch: fetchImpl as unknown as FetchLike,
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
			const fetchImpl = readingManifestFrom(
				upstream.fetch ?? globalThis.fetch,
				backend,
				upstream.manifestUrl
					? new URL(upstream.manifestUrl, url).href
					: undefined
			);
			if (route === 'manifest') {
				return serveManifest(backend, upstream, fetchImpl);
			}
			if (route === 'wording') {
				return serveWording(url, backend, fetchImpl);
			}
			return serveInit(request, url, backend, upstream, fetchImpl);
		},
	};
};
