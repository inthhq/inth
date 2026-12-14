import {
	cachedServerManifestAge,
	consentTerritoryFromRequest,
	createConsentRouteHandler,
	createConsentRouteMethodHandlers,
	createPoliciesConsentRoute,
	inthVersionHeaders,
	isV3Manifest,
	manifestCacheKey,
	readCachedServerManifestEntry,
	resolveRequestProjectUrl,
	TEST_CONTEXT_HEADER,
	trimPathSlashes,
} from '@inth/sdk/server';
import type {
	ConsentProxyOptions,
	ConsentRouteFetchGvl,
	ConsentRouteMethodHandlersFor,
	ConsentRouteName,
} from '@inth/sdk/server';

import type { ConsentSourceOptions } from './resolve-consent-source';
import {
	readConfigRoutePrefix,
	resolveConsentSource,
} from './resolve-consent-source';

const DEFAULT_MANIFEST_REVALIDATE_SECONDS = 300;

type NextFetchInit = RequestInit & {
	next?: {
		revalidate?: number | false;
		tags?: string[];
	};
};

/**
 * Options for {@link createConsentRoute} and `createPagesConsentRoute`.
 * Everything defaults to `inth.config.ts`.
 */
export interface NextConsentRouteOptions extends ConsentSourceOptions {
	/**
	 * Resolve a relative `projectUrl` or `manifestUrl` against the request's
	 * `forwarded`, `x-forwarded-host` and `x-forwarded-proto` headers instead
	 * of the request URL. Any client can send those headers, so set this
	 * only behind a proxy that sets them and drops incoming ones.
	 *
	 * @default false
	 */
	trustForwardedHeaders?: boolean;

	/**
	 * Next.js Data Cache lifetime for the manifest fetch, in seconds, or
	 * `false` to skip the Data Cache.
	 *
	 * @default 300
	 */
	manifestRevalidateSeconds?: number | false;

	fetch?: typeof globalThis.fetch;

	/**
	 * Receives the promise of detached work a request started (a background
	 * manifest revalidation, a session report, or the rest of a request
	 * whose client went away), so the host can keep it alive past the
	 * response on runtimes that stop detached work once a response is sent.
	 * Called inside the handler, so `after` from `next/server` (Next 15.1
	 * and later; 15.0 exposes it as `unstable_after`) can be used directly.
	 * The promise never rejects.
	 *
	 * @example
	 * ```ts
	 * import { after } from 'next/server';
	 *
	 * export const { GET } = createConsentRoute({
	 *   onBackgroundRevalidate: (refresh) => after(() => refresh),
	 * });
	 * ```
	 */
	onBackgroundRevalidate?: (revalidation: Promise<void>) => void;

	/**
	 * Loads the Global Vendor List for IAB policies. Defaults to the shared
	 * server cache, with a deadline on the upstream request.
	 */
	fetchGvl?: ConsentRouteFetchGvl;

	/**
	 * Forward the other consent paths (`subjects`, `subjects/:id`, `health`,
	 * `status`) to the backend, so browser saves stay on the app's origin.
	 * Pair it with `proxy: true` in `inth.config.ts`, which points the
	 * browser at `routePrefix`. Without it, those paths answer 404.
	 *
	 * @default false
	 */
	proxy?: boolean | ConsentProxyOptions;
}

/**
 * The upstream manifest request as the App Router sees it: JSON, with a
 * `next.revalidate` hint for the Data Cache.
 */
export const createManifestFetchInit = function createManifestFetchInit(
	options: Pick<NextConsentRouteOptions, 'manifestRevalidateSeconds'> = {}
): NextFetchInit {
	return {
		headers: { accept: 'application/json', ...inthVersionHeaders() },
		method: 'GET',
		next: {
			revalidate:
				options.manifestRevalidateSeconds === false
					? 0
					: (options.manifestRevalidateSeconds ??
						DEFAULT_MANIFEST_REVALIDATE_SECONDS),
		},
	};
};

/**
 * The core handler for a set of Next.js options. Built on the first
 * request, so `inth.config.ts` is read once every module has loaded.
 */
const createHandler = function createHandler(options: NextConsentRouteOptions) {
	// `inth.config.ts` went through `defineConsentConfig`; a config passed
	// here did not, so check its prefix now rather than on a request.
	readConfigRoutePrefix(options.config);
	// Two cache layers on purpose. `next.revalidate` reaches the App Router
	// Data Cache; the shared in-process cache covers the Pages Router and
	// any runtime without one, and adds ETag revalidation on top. The
	// in-process cache sends the headers itself, so only the hint goes.
	const { next } = createManifestFetchInit(options);
	let handler: ReturnType<typeof createConsentRouteHandler> | undefined;
	return function handle(
		...args: Parameters<ReturnType<typeof createConsentRouteHandler>>
	) {
		if (!handler) {
			handler = createConsentRouteHandler({
				...resolveConsentSource(options).server.route,
				adapter: '@inth/nextjs',
				fetch: options.fetch,
				fetchGvl: options.fetchGvl,
				manifestFetchInit: { next } as NextFetchInit,
				proxy: options.proxy,
				trustForwardedHeaders: options.trustForwardedHeaders,
			});
		}
		return handler(...args);
	};
};

/**
 * The second argument Next.js passes an App Router route handler. Only
 * `params` is read: a catch-all segment's value names the consent route.
 */
export interface NextRouteHandlerContext {
	params: Promise<Record<string, string | string[] | undefined>>;
}

/**
 * An App Router route handler. The context matches Next.js 15 and later
 * exactly, because Next's route type check rejects anything looser.
 */
export type NextRouteHandler = (
	request: Request,
	context: NextRouteHandlerContext
) => Promise<Response>;

/**
 * Handlers returned by {@link createConsentRoute}: `GET`, plus the write
 * methods with `proxy` on.
 */
export type NextConsentRouteHandlersFor<Options> =
	ConsentRouteMethodHandlersFor<Options, NextRouteHandler>;

/**
 * The path below the route prefix, from the route's catch-all parameter
 * (`['manifest']` from `[...inth]`, whatever the folder calls it). Without
 * one the route is a fixed mount and core reads the last URL segment.
 */
const readCatchAllPath = async function readCatchAllPath(
	context: Partial<NextRouteHandlerContext> | undefined
): Promise<string | undefined> {
	const params = await context?.params;
	if (!params) {
		return undefined;
	}
	for (const value of Object.values(params)) {
		if (Array.isArray(value)) {
			return value.join('/');
		}
	}
	return undefined;
};

const hasCredentialedProxy = (
	proxy: boolean | ConsentProxyOptions | undefined
): boolean =>
	typeof proxy === 'object' &&
	proxy !== null &&
	((proxy.cookieNames?.length ?? 0) > 0 ||
		(proxy.forwardHeaders?.length ?? 0) > 0);

const isManifestRoutePath = function isManifestRoutePath(
	request: Request,
	path: string | undefined
): boolean {
	if (path !== undefined) {
		const trimmed = trimPathSlashes(path);
		return trimmed === 'v1/consent/manifest' || trimmed === 'manifest';
	}
	const pathname = trimPathSlashes(new URL(request.url).pathname);
	return (
		pathname === 'manifest' ||
		pathname.endsWith('/manifest') ||
		pathname.endsWith('/v1/consent/manifest')
	);
};

/**
 * Build the handlers for one catch-all consent route,
 * `app/api/inth/[...inth]/route.ts`. `GET` serves `/v1/consent/manifest` and
 * `/v1/consent/init`, init in the shape the policies session reads; every
 * other path answers 404 unless `proxy` forwards it to the backend.
 *
 * Set `routePrefix: '/api/inth'` in `inth.config.ts` so a browser that
 * resolves consent itself asks this route. Pages the root layout resolves
 * on the server don't need it. The manifest defaults to the snapshot
 * `withConsentManifest` downloaded, and the backend to the config's.
 *
 * @param options - Overrides of `inth.config.ts`, caching, and `proxy`.
 * @returns `GET`, plus `POST`, `PATCH`, `PUT`, `DELETE` and `OPTIONS` when
 * `proxy` is on. A handler throws when it has no manifest, backend URL or
 * `manifestUrl` to read.
 * @throws {TypeError} When `options.config` sets `routePrefix: '/'`.
 * @example
 * ```ts
 * // app/api/inth/[...inth]/route.ts
 * import { createConsentRoute } from '@inth/nextjs/api';
 *
 * export const { GET } = createConsentRoute();
 * ```
 */
export const createConsentRoute = function createConsentRoute<
	Options extends NextConsentRouteOptions = NextConsentRouteOptions,
>(options: Options = {} as Options): NextConsentRouteHandlersFor<Options> {
	const handle = createHandler(options);
	const waitUntil = options.onBackgroundRevalidate;
	const credentialedProxy = hasCredentialedProxy(options.proxy);
	// Init (and wording without proxy) are answered by the shared policies
	// route using the same schema-3 server cache that `firstPaintForRequest`
	// populates. Forwarded proxy paths stay with `handle`.
	const policies = createPoliciesConsentRoute({
		paths: options.proxy ? ['init'] : ['init', 'wording'],
		sdkPackage: '@inth/nextjs',
		sharedCache: !credentialedProxy,
	});
	// Read on the first request, as `handle` reads it: `inth.config.ts` is
	// complete once every module has loaded.
	let source: ReturnType<typeof resolveConsentSource>['server']['route'];
	return createConsentRouteMethodHandlers<Options, NextRouteHandler>(
		options.proxy,
		(route?: ConsentRouteName) => async (request, context) => {
			const path = await readCatchAllPath(context);
			if (route === undefined) {
				source ??= resolveConsentSource(options).server.route;
				if (
					(request.method === 'GET' || request.method === 'HEAD') &&
					options.manifestRevalidateSeconds !== false &&
					!credentialedProxy &&
					!request.headers.get(TEST_CONTEXT_HEADER) &&
					!request.headers.get('if-none-match') &&
					!source.manifestUrl &&
					!source.manifest &&
					source.projectUrl &&
					isManifestRoutePath(request, path) &&
					new URL(request.url).search === ''
				) {
					const backend = resolveRequestProjectUrl(source.projectUrl, {
						headers: request.headers,
						requestUrl: request.url,
						trustForwardedHeaders: options.trustForwardedHeaders,
					});
					const cached = backend
						? readCachedServerManifestEntry(manifestCacheKey(backend))
						: undefined;
					if (cached !== undefined) {
						return Response.json(cached.manifest, {
							headers: {
								age: String(cachedServerManifestAge(cached.meta)),
								'cache-control':
									cached.meta?.cacheControl ?? 'public, max-age=60',
							},
						});
					}
				}
				const answer = await policies.serve(request, path, {
					fetch: options.fetch,
					manifestUrl: source.manifestUrl,
					projectUrl: source.projectUrl,
					snapshot: isV3Manifest(source.manifest) ? source.manifest : undefined,
					territory: consentTerritoryFromRequest(request.headers),
				});
				if (answer) {
					return answer;
				}
			}
			return handle(request, { path, route, waitUntil });
		}
	);
};

export type { ConsentConfig } from './config';
export { defineConsentConfig } from './config';
