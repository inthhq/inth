/**
 * The same-origin policies consent route for an Angular server.
 *
 * Serves schema-3 consent routes below `routePrefix` (default `/api/inth`):
 * - `GET …/v1/consent/manifest` serves the schema-3 `V3Manifest` (from an
 *   inline `snapshot` or cached from `projectUrl` / `manifestUrl`).
 * - `GET …/v1/consent/wording` serves schema-3 `V3Wording` (from inline
 *   `wording` or cached from `projectUrl`).
 * - `GET …/v1/consent/init` resolves schema-3 `V3InitOutput` from the
 *   manifest + wording or relays upstream.
 * - With `proxy: true`, forwards schema-3 reads and writes (`init`, `manifest`,
 *   `wording`, `state`, `commands`, `impressions`, plus any custom `paths`)
 *   to `projectUrl`.
 */
import type { InthOptions } from '@inth/angular';
import {
	parseAgeParam,
	parseV3Manifest,
	parseV3Wording,
	V3_ROUTES,
} from '@inth/sdk/schema/v3';
import type { V3Manifest, V3Wording } from '@inth/sdk/schema/v3';
import {
	createConsentRouteHandler,
	DEFAULT_CONSENT_ROUTE_PREFIX,
	IN_PROCESS_ORIGIN,
	INTH_VERSION_HEADER,
	inthVersionHeaders,
	sdkHeaders,
	normalizeRoutePrefix,
	readRequestForwarding,
	resolveRequestOrigin,
	resolveRequestProjectUrl,
	trimPathSlashes,
} from '@inth/sdk/server';
import type {
	ConsentProxyForwarding,
	ConsentProxyOptions,
	ManifestFetch,
} from '@inth/sdk/server';
import {
	initFromManifest,
	lookupManifest,
	manifestAgeCell,
} from '@inth/sdk/session';

export type { ConsentProxyOptions } from '@inth/sdk/server';

const ADAPTER = '@inth/angular';

const V3_PROXY_PATHS: readonly string[] = [
	'v1/consent/init',
	'v1/consent/manifest',
	'v1/consent/wording',
	'v1/consent/state',
	'v1/consent/commands',
	'v1/consent/impressions',
];

const INIT_PATH = trimPathSlashes(V3_ROUTES.init);
const MANIFEST_PATH = trimPathSlashes(V3_ROUTES.manifest);
const WORDING_PATH = trimPathSlashes(V3_ROUTES.wording);
const READ_METHODS = new Set(['GET', 'HEAD']);

/** Options for {@link createConsentRoute}. */
export interface ConsentRouteOptions {
	/**
	 * Where the route is mounted. Requests below it are consent requests.
	 *
	 * @default '/api/inth'
	 */
	routePrefix?: string;
	/** The `mode` given to `provideInth()`. */
	mode?: InthOptions['mode'];
	/**
	 * The Inth backend URL. Must not name this route or sit beneath it.
	 */
	projectUrl?: string;
	/** Full schema-3 manifest URL. Takes precedence over `${projectUrl}/v1/consent/manifest`. */
	manifestUrl?: string;
	/** An inline schema-3 `V3Manifest` to serve without fetching upstream. */
	snapshot?: V3Manifest;
	/** Inline schema-3 wording keyed by language tag (or a single `V3Wording`). */
	wording?: V3Wording | Readonly<Record<string, V3Wording>>;
	/** Fetch for upstream requests. Defaults to `globalThis.fetch`. */
	fetch?: ManifestFetch;
	/**
	 * Resolve a relative `projectUrl` or `manifestUrl` against forwarding
	 * headers and trust client IP chains.
	 *
	 * @default false
	 */
	trustForwardedHeaders?: boolean;
	/**
	 * Forward schema-3 consent reads and writes (`state`, `commands`,
	 * `impressions`, etc.) to `projectUrl`. Without it the route answers
	 * `GET`/`HEAD` only and returns `405` for other methods.
	 *
	 * @default false
	 */
	proxy?: boolean | ConsentProxyOptions;
	/** Keeps detached work alive past the response. */
	waitUntil?: (task: Promise<void>) => void;
}

/** A Node request, as `node:http` and Express hand it to middleware. */
export interface NodeRequest {
	readonly method?: string;
	readonly url?: string;
	readonly originalUrl?: string;
	readonly socket?: { readonly remoteAddress?: string };
}

/** A Node response, as `node:http` and Express hand it to middleware. */
export interface NodeResponse {
	statusCode: number;
	readonly headersSent: boolean;
}

/** Connect- and Express-style middleware. */
export type NodeMiddleware = (
	request: NodeRequest,
	response: NodeResponse,
	next: (error?: unknown) => void
) => Promise<void>;

/** The consent route {@link createConsentRoute} returns. */
export interface ConsentRoute {
	/** Where the route is mounted, without a trailing slash. */
	readonly routePrefix: string;
	/** Answers a `Request` below {@link routePrefix}, or returns `null`. */
	readonly fetch: (request: Request) => Promise<Response | null>;
	/** In-process fetch for `/`-relative paths below {@link routePrefix}. */
	readonly localFetch: ManifestFetch;
	/** {@link localFetch} carrying the incoming request's origin and trusted headers. */
	readonly localFetchFor: (
		request: Pick<Request, 'headers' | 'url'> | null
	) => ManifestFetch;
	/** Node middleware for Express or `node:http`. */
	readonly node: NodeMiddleware;
}

const pathBelow = function pathBelow(
	pathname: string,
	prefix: string
): string | undefined {
	if (pathname === prefix) {
		return '';
	}
	return pathname.startsWith(`${prefix}/`)
		? trimPathSlashes(pathname.slice(prefix.length))
		: undefined;
};

const FORWARDING_HEADERS = [
	'forwarded',
	'x-forwarded-for',
	'x-forwarded-host',
	'x-forwarded-proto',
	'x-forwarded-ssl',
] as const;

const normalizeRelativePath = (url: string): string =>
	new URL(url, 'https://loop.invalid').pathname;

const checkRelativeLoop = function checkRelativeLoop(
	label: string,
	url: string | undefined,
	routePrefix: string
): void {
	if (!url || !url.startsWith('/') || url.startsWith('//')) {
		return;
	}
	const pathname = normalizeRelativePath(url);
	if (pathname === routePrefix || pathname.startsWith(`${routePrefix}/`)) {
		throw new TypeError(
			`${ADAPTER}: ${label} (${url}) names the consent route or sits beneath the consent route (${routePrefix}).`
		);
	}
};

const isRequestLoop = function isRequestLoop(
	upstream: string,
	routePrefix: string,
	site: ConsentProxyForwarding
): boolean {
	try {
		const siteOrigin = `${site.proto}://${site.host}`;
		const resolved = upstream.startsWith('//')
			? new URL(`${site.proto}:${upstream}`)
			: new URL(upstream, siteOrigin);
		return (
			resolved.origin === siteOrigin &&
			(resolved.pathname === routePrefix ||
				resolved.pathname.startsWith(`${routePrefix}/`))
		);
	} catch {
		return false;
	}
};

const isSingleWording = (
	value: V3Wording | Readonly<Record<string, V3Wording>>
): value is V3Wording =>
	typeof value === 'object' &&
	value !== null &&
	'slots' in value &&
	Array.isArray(value.slots);

const pickWording = (
	source: V3Wording | Readonly<Record<string, V3Wording>> | undefined,
	lang: string | undefined,
	fallback: string
): V3Wording | null => {
	if (!source) {
		return null;
	}
	if (isSingleWording(source)) {
		return parseV3Wording(source);
	}
	const chosen = (lang ? source[lang] : undefined) ?? source[fallback];
	return chosen ? parseV3Wording(chosen) : null;
};

const territoryFromHeaders = (headers: Headers): string | null => {
	const country =
		headers.get('x-inth-country') ??
		headers.get('x-vercel-ip-country') ??
		headers.get('cf-ipcountry');
	if (!country) {
		return null;
	}
	const region =
		headers.get('x-inth-region') ?? headers.get('x-vercel-ip-country-region');
	const upper = country.toUpperCase();
	return region ? `${upper}-${region.toUpperCase()}` : upper;
};

/**
 * Creates the schema-3 consent route for an Angular server.
 */
// oxlint-disable-next-line max-lines-per-function -- Cohesive route dispatch, manifest resolution, and proxy.
export const createConsentRoute = function createConsentRoute(
	options: ConsentRouteOptions = {}
): ConsentRoute {
	const routePrefix = normalizeRoutePrefix(
		ADAPTER,
		options.routePrefix ?? DEFAULT_CONSENT_ROUTE_PREFIX
	);
	const modeProjectUrl =
		options.mode &&
		'projectUrl' in options.mode &&
		typeof options.mode.projectUrl === 'string'
			? options.mode.projectUrl
			: undefined;
	const modeManifestUrl =
		options.mode &&
		'manifestUrl' in options.mode &&
		typeof options.mode.manifestUrl === 'string'
			? options.mode.manifestUrl
			: undefined;
	const projectUrl = options.projectUrl ?? modeProjectUrl;
	const manifestUrl = options.manifestUrl ?? modeManifestUrl;

	checkRelativeLoop('projectUrl', projectUrl, routePrefix);
	checkRelativeLoop('manifestUrl', manifestUrl, routePrefix);

	const trust = options.trustForwardedHeaders === true;
	let proxyConfig: ConsentProxyOptions | false = false;
	if (options.proxy) {
		const extraProxy =
			typeof options.proxy === 'object' ? options.proxy : undefined;
		proxyConfig = {
			...extraProxy,
			paths: [...V3_PROXY_PATHS, ...(extraProxy?.paths ?? [])],
		};
	}
	const proxyHandler = proxyConfig
		? createConsentRouteHandler({
				adapter: ADAPTER,
				fetch: options.fetch,
				projectUrl,
				proxy: proxyConfig,
				routePrefix,
				trustForwardedHeaders: trust,
			})
		: null;
	const manifestCache = new Map<string, V3Manifest>();
	const wordingCache = new Map<string, V3Wording>();

	const fetchImpl = (input: RequestInfo | URL, init?: RequestInit) =>
		(options.fetch ?? (globalThis.fetch as unknown as ManifestFetch))(
			typeof input === 'string' ? input : String(input),
			init
		);

	const resolveUpstreamBase = (request: Request): string | null => {
		if (!projectUrl) {
			return null;
		}
		return resolveRequestProjectUrl(projectUrl, {
			headers: request.headers,
			requestUrl: request.url,
			trustForwardedHeaders: trust,
		});
	};

	const loadManifest = async (request: Request): Promise<V3Manifest> => {
		if (options.snapshot) {
			return parseV3Manifest(options.snapshot);
		}
		const target = manifestUrl
			? resolveRequestProjectUrl(manifestUrl, {
					headers: request.headers,
					requestUrl: request.url,
					trustForwardedHeaders: trust,
				})
			: (() => {
					const base = resolveUpstreamBase(request);
					return base ? `${base}${V3_ROUTES.manifest}` : null;
				})();
		if (!target) {
			throw new Error(`${ADAPTER}: pass projectUrl, manifestUrl, or snapshot.`);
		}
		const cached = manifestCache.get(target);
		if (
			cached &&
			(cached.validUntil === null ||
				Date.now() <= Date.parse(cached.validUntil))
		) {
			return cached;
		}
		const response = await fetchImpl(target, {
			headers: inthVersionHeaders(),
			method: 'GET',
		});
		if (!response.ok) {
			throw new Error(
				`${ADAPTER}: upstream manifest returned ${response.status}`
			);
		}
		const parsed = parseV3Manifest(await response.json());
		manifestCache.set(target, parsed);
		return parsed;
	};

	const loadWording = async (
		request: Request,
		manifest: V3Manifest,
		requestedLang: string | undefined
	): Promise<V3Wording | null> => {
		const inline = pickWording(
			options.wording,
			requestedLang,
			manifest.wording.default
		);
		if (inline) {
			return inline;
		}
		const base = resolveUpstreamBase(request);
		if (!base) {
			return null;
		}
		const lang = requestedLang ?? manifest.wording.default;
		const key = `${base}\0${manifest.wording.templateSet}\0${lang}`;
		const cached = wordingCache.get(key);
		if (cached) {
			return cached;
		}
		const qs = new URLSearchParams({
			lang,
			set: manifest.wording.templateSet,
		}).toString();
		const response = await fetchImpl(`${base}${V3_ROUTES.wording}?${qs}`, {
			headers: inthVersionHeaders(),
			method: 'GET',
		});
		if (!response.ok) {
			return null;
		}
		const parsed = parseV3Wording(await response.json());
		wordingCache.set(key, parsed);
		return parsed;
	};

	const answerManifest = async (request: Request): Promise<Response> => {
		try {
			const manifest = await loadManifest(request);
			return Response.json(manifest);
		} catch (error) {
			return Response.json(
				{ error: error instanceof Error ? error.message : String(error) },
				{ status: 502 }
			);
		}
	};

	const answerWording = async (
		request: Request,
		url: URL,
		method: string
	): Promise<Response> => {
		const lang = url.searchParams.get('lang') ?? undefined;
		const inline = pickWording(options.wording, lang, 'en');
		if (inline) {
			return Response.json(inline);
		}
		const base = resolveUpstreamBase(request);
		if (!base) {
			return Response.json({ error: 'Not found' }, { status: 404 });
		}
		const response = await fetchImpl(
			`${base}${V3_ROUTES.wording}${url.search}`,
			{ headers: inthVersionHeaders(), method }
		);
		return new Response(response.body, {
			headers: response.headers,
			status: response.status,
		});
	};

	const answerInit = async (
		request: Request,
		url: URL,
		method: string
	): Promise<Response> => {
		try {
			const manifest = await loadManifest(request);
			const territory = territoryFromHeaders(request.headers);
			const age =
				parseAgeParam(url.searchParams.get('age') ?? 'unknown') ?? 'unknown';
			const cell = manifestAgeCell(age, manifest.ageBounds);
			const policyHash = lookupManifest(manifest, territory, age);
			const lang = url.searchParams.get('lang') ?? undefined;
			const wording = await loadWording(request, manifest, lang);
			if (cell && policyHash && wording) {
				const at = new Date().toISOString();
				const body = initFromManifest(manifest, {
					policyHash,
					resolution: {
						age: {
							input: age,
							source: age === 'unknown' ? 'none' : 'site',
						},
						at,
						packs: [],
						place: { source: territory ? 'cdn' : 'none', territory },
						registration: url.searchParams.get('b') ? 'unknown' : 'none',
					},
					serverTime: at,
					wording,
				});
				return Response.json(body, {
					headers: { 'cache-control': 'private, no-store' },
				});
			}
		} catch {
			// Fall through to upstream `/v1/consent/init` when available.
		}
		const base = resolveUpstreamBase(request);
		if (!base) {
			return Response.json(
				{ error: `${ADAPTER}: unable to resolve init` },
				{ status: 502 }
			);
		}
		const upstreamHeaders = new Headers({
			...inthVersionHeaders(),
			...sdkHeaders(ADAPTER, 'manifest'),
		});
		for (const name of [
			'accept',
			'accept-language',
			'x-inth-country',
			'x-inth-region',
			'x-vercel-ip-country',
			'x-vercel-ip-country-region',
			'cf-ipcountry',
			'x-inth-test-context',
			INTH_VERSION_HEADER,
		]) {
			const value = request.headers.get(name);
			if (value) {
				upstreamHeaders.set(name, value);
			}
		}
		const upstream = await fetchImpl(`${base}${V3_ROUTES.init}${url.search}`, {
			headers: upstreamHeaders,
			method,
		});
		return new Response(upstream.body, {
			headers: upstream.headers,
			status: upstream.status,
		});
	};

	const answer = async function answer(
		request: Request,
		forwarding?: () => ConsentProxyForwarding
	): Promise<Response | null> {
		const url = new URL(request.url);
		const path = pathBelow(url.pathname, routePrefix);
		if (path === undefined) {
			return null;
		}
		const site = forwarding
			? forwarding()
			: readRequestForwarding(request, trust);
		for (const candidate of [projectUrl, manifestUrl]) {
			if (candidate && isRequestLoop(candidate, routePrefix, site)) {
				return Response.json(
					{
						error: `${ADAPTER}: upstream ${candidate} loops back to ${routePrefix}.`,
					},
					{ status: 500 }
				);
			}
		}

		const method = request.method.toUpperCase();
		const readable = READ_METHODS.has(method);

		if (readable && path === MANIFEST_PATH) {
			return await answerManifest(request);
		}
		if (readable && path === WORDING_PATH) {
			return await answerWording(request, url, method);
		}
		if (readable && (path === '' || path === INIT_PATH)) {
			return await answerInit(request, url, method);
		}

		if (!proxyHandler) {
			return readable
				? Response.json({ error: 'Not found' }, { status: 404 })
				: new Response(null, {
						headers: { allow: 'GET, HEAD' },
						status: 405,
					});
		}

		return proxyHandler(request, {
			forwarding: () => site,
			path,
			route: 'proxy',
			waitUntil: options.waitUntil,
		});
	};

	const inProcessFetch =
		(origin: string, forwarded?: Headers): ManifestFetch =>
		async (input, init) => {
			const target = typeof input === 'string' ? input : String(input);
			if (
				target.startsWith('/') &&
				!target.startsWith('//') &&
				pathBelow(new URL(target, origin).pathname, routePrefix) !== undefined
			) {
				const headers = new Headers(init?.headers);
				for (const [name, value] of forwarded ?? []) {
					if (!headers.has(name)) {
						headers.set(name, value);
					}
				}
				const response = await answer(
					new Request(new URL(target, origin), { ...init, headers })
				);
				if (response) {
					return response;
				}
			}
			return await globalThis.fetch(input, init);
		};

	const localFetch = inProcessFetch(IN_PROCESS_ORIGIN);

	const localFetchFor: ConsentRoute['localFetchFor'] = (request) => {
		if (!request) {
			return localFetch;
		}
		const origin =
			resolveRequestOrigin({
				headers: request.headers,
				requestUrl: request.url,
				trustForwardedHeaders: trust,
			}) ?? IN_PROCESS_ORIGIN;
		const forwarded = new Headers();
		if (trust) {
			for (const name of FORWARDING_HEADERS) {
				const value = request.headers.get(name);
				if (value !== null) {
					forwarded.set(name, value);
				}
			}
		}
		return inProcessFetch(origin, forwarded);
	};

	const node: NodeMiddleware = async (request, response, next) => {
		const [pathname = '/'] = (request.originalUrl ?? request.url ?? '/').split(
			/[?#]/u
		);
		if (pathBelow(pathname, routePrefix) === undefined) {
			next();
			return;
		}
		try {
			const { createWebRequestFromNodeRequest, writeResponseToNodeResponse } =
				await import('@angular/ssr/node');
			const webRequest = createWebRequestFromNodeRequest(
				request as Parameters<typeof createWebRequestFromNodeRequest>[0]
			);
			const answered = await answer(webRequest, () =>
				readRequestForwarding(webRequest, trust, request.socket?.remoteAddress)
			);
			if (!answered) {
				next();
				return;
			}
			await writeResponseToNodeResponse(
				answered,
				response as unknown as Parameters<typeof writeResponseToNodeResponse>[1]
			);
		} catch (error) {
			return next(error);
		}
	};

	return {
		fetch: (request) => answer(request),
		localFetch,
		localFetchFor,
		node,
		routePrefix,
	};
};
