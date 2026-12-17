/**
 * The consent route for `manifest()` mode on the policies session: one
 * handler mounted at `${routePrefix}/**` serving the schema-3 routes:
 *
 * - `GET …/v1/consent/manifest` — cached schema-3 manifest (`V3Manifest`)
 * - `GET …/v1/consent/wording` — cached wording set (`V3Wording`)
 * - `GET …/v1/consent/init` — schema-3 `/init` resolved from the manifest or
 *   relayed to the upstream backend
 * - `POST …/v1/consent/state`, `…/v1/consent/commands`, `…/v1/consent/impressions`
 *   — forwarded to the upstream backend
 *
 * It takes a web `Request` and answers with a web `Response`, and imports no
 * server runtime, so `./consent-route` (`nuxt/server`) and
 * `./consent-route.legacy` (Nitro v2) both run it.
 */
import { COUNTRY_HEADERS, REGION_HEADERS } from '@inth/sdk/schema/types';
import {
	parseV3Manifest,
	parseV3Wording,
	V3_ROUTES,
} from '@inth/sdk/schema/v3';
import type { V3Manifest, V3Wording } from '@inth/sdk/schema/v3';
import {
	INTH_VERSION_HEADER,
	inthVersionHeaders,
	sdkHeaders,
} from '@inth/sdk/server';
import type { ManifestFetch } from '@inth/sdk/server';
import { TEST_CONTEXT_HEADER, trimTrailingSlash } from '@inth/sdk/session';
import type { ConsentConfig } from '@inth/vue';

import { readNuxtMode, readNuxtRoutePrefix } from '../nuxt-mode';
import type { NuxtConsentModeConfig } from '../nuxt-mode';

interface NitroRuntimeConfig {
	app?: { baseURL?: string };
	inth?: Record<string, unknown>;
	public?: {
		inth?: Record<string, unknown>;
	};
}

type RouteConfig = ConsentConfig & NuxtConsentModeConfig;

interface RouteDependencies {
	/** The build's manifest snapshot, served without an upstream request. */
	manifest?: V3Manifest;
}

/** One request to the consent route. */
export interface ConsentRouteRequest {
	/**
	 * Reaches the upstream backend. A `projectUrl` that starts with `/` names
	 * a route of this app, so this must answer such a path in-process.
	 */
	fetch: ManifestFetch;
	request: Request;
	/** The server's runtime config, as `useRuntimeConfig()` returns it. */
	runtimeConfig: unknown;
	/** What the router matched for `**`, when the server reports it. */
	wildcard?: unknown;
}

const trimPathSlashes = (path: string): string =>
	path.replace(/^\/+|\/+$/gu, '');

const readConsentConfig = function readConsentConfig(
	runtimeConfig: unknown
): RouteConfig {
	const config =
		typeof runtimeConfig === 'object' && runtimeConfig !== null
			? (runtimeConfig as NitroRuntimeConfig)
			: {};
	const serverOnly = Object.fromEntries(
		Object.entries(config.inth ?? {}).filter(
			([, value]) => value !== '' && value !== undefined && value !== null
		)
	);
	return {
		...config.public?.inth,
		...serverOnly,
	} as RouteConfig;
};

const readSubpath = function readSubpath(
	wildcard: unknown,
	request: Request,
	prefix: string | undefined
): string {
	if (typeof wildcard === 'string') {
		return trimPathSlashes(wildcard);
	}
	const { pathname } = new URL(request.url);
	if (prefix && pathname.startsWith(`${prefix}/`)) {
		return trimPathSlashes(pathname.slice(prefix.length + 1));
	}
	return trimPathSlashes(pathname);
};

/**
 * Whether `projectUrl` names this app's own consent route. The route is
 * mounted under `app.baseURL`, and a `projectUrl` path can be written with or
 * without it, so both forms count.
 */
const isSelfLoop = (
	projectUrl: string,
	prefix: string | undefined,
	baseURL: string
): boolean => {
	if (!prefix) {
		return false;
	}
	const normalizedTarget = trimTrailingSlash(projectUrl);
	return [prefix, `${trimTrailingSlash(baseURL)}${prefix}`].some((route) => {
		const normalizedRoute = trimTrailingSlash(route);
		return (
			normalizedTarget === normalizedRoute ||
			normalizedTarget.startsWith(`${normalizedRoute}/`)
		);
	});
};

const MANIFEST_SUBPATH = trimPathSlashes(V3_ROUTES.manifest);
const WORDING_SUBPATH = trimPathSlashes(V3_ROUTES.wording);
const INIT_SUBPATH = trimPathSlashes(V3_ROUTES.init);
const FORWARD_POST_SUBPATHS = new Set([
	trimPathSlashes(V3_ROUTES.state),
	trimPathSlashes(V3_ROUTES.commands),
	trimPathSlashes(V3_ROUTES.impressions),
]);

const RELAY_HEADERS = [
	'accept-language',
	...COUNTRY_HEADERS,
	...REGION_HEADERS,
	TEST_CONTEXT_HEADER,
] as const;

const isManifestFresh = (manifest: V3Manifest, now: number): boolean =>
	manifest.validUntil === null || now <= Date.parse(manifest.validUntil);

/**
 * `GET` `/v1/consent/manifest`, `/v1/consent/wording`, `/v1/consent/init`
 * and `POST` `/v1/consent/state`, `/v1/consent/commands`, `/v1/consent/impressions`
 * mounted at `${routePrefix}/**`.
 *
 * @returns The route as a function of one request. It keeps the manifest and
 * wording it fetched, so create it once per server.
 * @internal
 */
export const createConsentRoute = function createConsentRoute(
	dependencies: RouteDependencies = {}
) {
	const manifestCache = new Map<string, V3Manifest>();
	const wordingCache = new Map<string, V3Wording>();

	const upstreamOf = (
		config: RouteConfig,
		prefix: string | undefined,
		baseURL: string
	): { base: string | undefined; inlineManifest: V3Manifest | undefined } => {
		const mode = readNuxtMode(config);
		const inlineManifest =
			mode.type === 'manifest'
				? (mode.snapshot ??
					(mode.source === 'runtime' ? undefined : dependencies.manifest))
				: undefined;
		const rawBase =
			config.projectUrl ??
			(mode.type === 'hosted'
				? (mode as { projectUrl?: string }).projectUrl
				: undefined);
		if (rawBase && isSelfLoop(rawBase, prefix, baseURL)) {
			throw new TypeError(
				`@inth/nuxt: projectUrl ${JSON.stringify(rawBase)} points at this app's own consent route (${prefix}).`
			);
		}
		return {
			base: rawBase ? trimTrailingSlash(rawBase) : undefined,
			inlineManifest,
		};
	};

	const fetchManifest = async (
		fetch: ManifestFetch,
		base: string,
		request: Request
	): Promise<V3Manifest> => {
		const testContext = request.headers.get(TEST_CONTEXT_HEADER);
		if (!testContext) {
			const cached = manifestCache.get(base);
			if (cached && isManifestFresh(cached, Date.now())) {
				return cached;
			}
		}
		const headers: Record<string, string> = {
			accept: 'application/json',
			...inthVersionHeaders(),
		};
		if (testContext) {
			headers[TEST_CONTEXT_HEADER] = testContext;
		}
		const upstream = await fetch(`${base}${V3_ROUTES.manifest}`, {
			headers,
			method: 'GET',
		});
		if (!upstream.ok) {
			throw new Error(
				`@inth/nuxt: upstream manifest returned HTTP ${upstream.status}`
			);
		}
		const manifest = parseV3Manifest(await upstream.json());
		if (!testContext) {
			manifestCache.set(base, manifest);
		}
		return manifest;
	};

	const fetchWording = async (
		fetch: ManifestFetch,
		base: string,
		url: URL,
		request: Request
	): Promise<V3Wording> => {
		const testContext = request.headers.get(TEST_CONTEXT_HEADER);
		const key = `${base}\u0000${url.search}`;
		if (!testContext) {
			const cached = wordingCache.get(key);
			if (cached) {
				return cached;
			}
		}
		const headers: Record<string, string> = {
			accept: 'application/json',
			...inthVersionHeaders(),
		};
		if (testContext) {
			headers[TEST_CONTEXT_HEADER] = testContext;
		}
		const upstream = await fetch(`${base}${V3_ROUTES.wording}${url.search}`, {
			headers,
			method: 'GET',
		});
		if (!upstream.ok) {
			throw new Error(
				`@inth/nuxt: upstream wording returned HTTP ${upstream.status}`
			);
		}
		const wording = parseV3Wording(await upstream.json());
		if (!testContext) {
			wordingCache.set(key, wording);
		}
		return wording;
	};

	const relayInit = async (
		fetch: ManifestFetch,
		base: string,
		url: URL,
		request: Request
	): Promise<Response> => {
		const headers: Record<string, string> = {
			accept: 'application/json',
			...inthVersionHeaders(),
			...sdkHeaders('@inth/nuxt', 'manifest'),
		};
		for (const name of [...RELAY_HEADERS, INTH_VERSION_HEADER]) {
			const value = request.headers.get(name);
			if (value) {
				headers[name] = value;
			}
		}
		const upstream = await fetch(`${base}${V3_ROUTES.init}${url.search}`, {
			headers,
			method: 'GET',
		});
		const body = await upstream.text();
		return new Response(body, {
			headers: {
				'cache-control': 'private, no-store',
				'content-type':
					upstream.headers.get('content-type') ?? 'application/json',
			},
			status: upstream.status,
		});
	};

	const forwardPost = async (
		fetch: ManifestFetch,
		base: string,
		subpath: string,
		request: Request
	): Promise<Response> => {
		const headers: Record<string, string> = {
			accept: 'application/json',
			'content-type': request.headers.get('content-type') ?? 'application/json',
			...inthVersionHeaders(),
		};
		for (const name of [
			'authorization',
			TEST_CONTEXT_HEADER,
			INTH_VERSION_HEADER,
		]) {
			const value = request.headers.get(name);
			if (value) {
				headers[name] = value;
			}
		}
		const body = await request.text();
		const upstream = await fetch(`${base}/${subpath}`, {
			body,
			headers,
			method: 'POST',
		});
		const responseBody = await upstream.text();
		return new Response(responseBody, {
			headers: {
				'cache-control': 'private, no-store',
				'content-type':
					upstream.headers.get('content-type') ?? 'application/json',
			},
			status: upstream.status,
		});
	};

	const missingProjectUrl = () =>
		Response.json(
			{ error: '@inth/nuxt: projectUrl is required.' },
			{ status: 500 }
		);

	const routeRequest = async (
		{ fetch, request }: ConsentRouteRequest,
		method: string,
		subpath: string,
		url: URL,
		upstream: ReturnType<typeof upstreamOf>
	): Promise<Response> => {
		const isGet = method === 'GET' || method === 'HEAD';
		if (isGet && (subpath === MANIFEST_SUBPATH || subpath === 'manifest')) {
			if (upstream.inlineManifest) {
				return Response.json(upstream.inlineManifest);
			}
			if (!upstream.base) {
				return missingProjectUrl();
			}
			const manifest = await fetchManifest(fetch, upstream.base, request);
			return Response.json(manifest, {
				headers: { 'cache-control': 'public, max-age=60' },
			});
		}
		if (isGet && (subpath === WORDING_SUBPATH || subpath === 'wording')) {
			if (!upstream.base) {
				return missingProjectUrl();
			}
			const wording = await fetchWording(fetch, upstream.base, url, request);
			return Response.json(wording, {
				headers: { 'cache-control': 'public, max-age=3600, immutable' },
			});
		}
		if (
			isGet &&
			(subpath === '' || subpath === INIT_SUBPATH || subpath === 'init')
		) {
			if (!upstream.base) {
				return missingProjectUrl();
			}
			return relayInit(fetch, upstream.base, url, request);
		}
		if (method === 'POST' && FORWARD_POST_SUBPATHS.has(subpath)) {
			if (!upstream.base) {
				return missingProjectUrl();
			}
			return forwardPost(fetch, upstream.base, subpath, request);
		}
		return Response.json({ error: 'Not found' }, { status: 404 });
	};

	return (input: ConsentRouteRequest): Promise<Response> => {
		const { request } = input;
		const config = readConsentConfig(input.runtimeConfig);
		const prefix = readNuxtRoutePrefix(config);
		const url = new URL(request.url);
		const subpath = readSubpath(input.wildcard, request, prefix);
		const method = request.method.toUpperCase();

		let upstream: ReturnType<typeof upstreamOf>;
		try {
			upstream = upstreamOf(
				config,
				prefix,
				(input.runtimeConfig as NitroRuntimeConfig | null)?.app?.baseURL ?? '/'
			);
		} catch (error) {
			return Promise.resolve(
				Response.json(
					{ error: error instanceof Error ? error.message : String(error) },
					{ status: 500 }
				)
			);
		}

		return routeRequest(input, method, subpath, url, upstream);
	};
};
