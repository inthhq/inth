/**
 * Custom Astro API route helper combining `createPoliciesConsentRoute`
 * (serving schema-3 `manifest`, `wording`, and `init` from a build snapshot
 * and cache) with `createConsentRouteHandler` (proxying writes and other
 * allowlisted paths) for Astro apps using `routePrefix: false` with a custom
 * route path.
 */

import {
	projectUrl as generatedProjectUrl,
	snapshot as generatedSnapshot,
} from '@inth/sdk/generated';
import type { V3Manifest } from '@inth/sdk/schema/v3';
import {
	consentTerritoryFromRequest,
	createConsentRouteHandler,
	createConsentRouteMethodHandlers,
	createPoliciesConsentRoute,
	isV3Manifest,
	normalizeRoutePrefix,
	readRequestForwarding,
	trimPathSlashes,
} from '@inth/sdk/server';
import type {
	ConsentProxyOptions,
	ConsentRouteFetchGvl,
	ConsentRouteMethodHandlersFor,
	ConsentRouteName,
	ManifestCache,
	PoliciesConsentRoutePath,
} from '@inth/sdk/server';

import type { InthLocals } from '../inth-options.model';
import { waitUntilFromLocals } from './create-consent-route-handlers';

export type { ConsentProxyOptions } from '@inth/sdk/server';

/** Options for {@link createConsentRoute}. */
export interface AstroConsentRouteOptions {
	/**
	 * Backend base URL that serves `/v1/consent/*`, for example
	 * `https://your-project.inth.app`. Defaults to the URL `consentManifest()`
	 * read from `PUBLIC_INTH_PROJECT_URL` (via `@inth/sdk/generated`) or the
	 * integration's `projectUrl` from `Astro.locals.inth`.
	 */
	projectUrl?: string;
	/** Full upstream manifest URL. Takes precedence over `${projectUrl}/v1/consent/manifest`. */
	manifestUrl?: string;
	/**
	 * Pre-fetched schema-3 manifest snapshot. Defaults to the snapshot
	 * `consentManifest()` downloaded (via `@inth/sdk/generated`) or the
	 * integration's `mode.snapshot` from `Astro.locals.inth`.
	 */
	snapshot?: V3Manifest | undefined;
	/** Override fetch, mainly for tests. */
	fetch?: typeof globalThis.fetch;
	/** Custom Global Vendor List loader for IAB policies. */
	fetchGvl?: ConsentRouteFetchGvl;
	/** Manifest cache passed to the proxy/route handler. */
	cache?: ManifestCache;
	/**
	 * Path where this custom route is mounted (e.g. `'/api/consent'`), used to
	 * prevent a relative `projectUrl` or `manifestUrl` from looping back into
	 * this route.
	 */
	routePrefix?: string;
	/**
	 * Resolve relative upstream URLs and client IP chains from forwarding
	 * headers. Enable only behind a trusted proxy that overwrites them.
	 *
	 * @default false
	 */
	trustForwardedHeaders?: boolean;
	/**
	 * Forward consent writes (`POST /v1/consent/commands`, `/v1/consent/state`,
	 * `/v1/consent/impressions`, etc.) and other allowlisted paths to
	 * `projectUrl`. When enabled, returns `POST`, `PATCH`, `PUT`, `DELETE`, and
	 * `OPTIONS` alongside `GET`.
	 *
	 * @default false
	 */
	proxy?: boolean | ConsentProxyOptions;
	/** Keeps detached work alive past the response. Defaults to `waitUntilFromLocals`. */
	onBackgroundRevalidate?: (
		revalidation: Promise<void>,
		locals?: unknown
	) => void;
	/**
	 * Share the process-wide schema-3 manifest and wording caches with SSR
	 * renders. Automatically disabled for credentialed proxies.
	 *
	 * @default true
	 */
	sharedCache?: boolean;
}

/** The subset of Astro's `APIContext` that {@link createConsentRoute} reads. */
export interface AstroConsentRouteContext {
	request: Request;
	params?: Record<string, string | undefined>;
	locals?: unknown;
}

/** An Astro API route handler compatible with `APIRoute`. */
export type AstroConsentRouteHandler = (
	context: AstroConsentRouteContext
) => Promise<Response>;

/**
 * Handlers returned by {@link createConsentRoute}: `GET`, plus `POST`,
 * `PATCH`, `PUT`, `DELETE`, and `OPTIONS` when `proxy` is enabled.
 */
export type AstroConsentRouteHandlersFor<
	Options extends AstroConsentRouteOptions,
> = ConsentRouteMethodHandlersFor<Options, AstroConsentRouteHandler>;

const readCatchAllPath = function readCatchAllPath(
	params: Record<string, string | undefined> | undefined
): string | undefined {
	if (!params) {
		return undefined;
	}
	if (typeof params.path === 'string') {
		return params.path;
	}
	for (const value of Object.values(params)) {
		if (typeof value === 'string') {
			return value;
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

const readInthLocals = (locals: unknown): InthLocals | undefined => {
	if (typeof locals !== 'object' || locals === null || !('inth' in locals)) {
		return undefined;
	}
	const { inth } = locals as { inth?: InthLocals };
	return inth;
};

const localsProjectUrl = (
	locals: InthLocals | undefined
): string | undefined => {
	if (!locals) {
		return undefined;
	}
	const { mode, projectUrl } = locals.options;
	if (mode.type === 'manifest' && mode.projectUrl) {
		return mode.projectUrl;
	}
	return projectUrl;
};

const localsSnapshot = (
	locals: InthLocals | undefined
): V3Manifest | undefined => {
	const mode = locals?.options.mode;
	if (mode?.type === 'manifest' && mode.source !== 'runtime' && mode.snapshot) {
		return mode.snapshot;
	}
	return undefined;
};

const localsManifestUrl = (
	locals: InthLocals | undefined
): string | undefined => {
	const mode = locals?.options.mode;
	return mode?.type === 'manifest' ? mode.manifestUrl : undefined;
};

const RELATIVE_LOOP_BASE = 'http://inth.invalid';
const MANIFEST_SUFFIX = '/v1/consent/manifest';

const isRelativePath = (url: string): boolean =>
	url.startsWith('/') && !url.startsWith('//');

const isOnOrBelowMount = (pathname: string, mount: string): boolean => {
	const normalized = `/${trimPathSlashes(pathname)}`;
	return normalized === mount || normalized.startsWith(`${mount}/`);
};

const isLoopingPath = (
	name: 'projectUrl' | 'manifestUrl',
	pathname: string,
	mount: string
): boolean => {
	if (isOnOrBelowMount(pathname, mount)) {
		return true;
	}
	if (name !== 'projectUrl') {
		return false;
	}
	const base = trimPathSlashes(pathname);
	const manifestPathname = base
		? `/${base}${MANIFEST_SUFFIX}`
		: MANIFEST_SUFFIX;
	return isOnOrBelowMount(manifestPathname, mount);
};

const mountOf = (pathname: string, below: string): string | undefined => {
	const normalized = `/${trimPathSlashes(pathname)}`;
	const rest = trimPathSlashes(below);
	if (rest === '') {
		return normalized === '/' ? undefined : normalized;
	}
	if (!normalized.endsWith(`/${rest}`)) {
		return undefined;
	}
	const mount = normalized.slice(0, -(rest.length + 1));
	return mount === '' ? undefined : mount;
};

type UpstreamEntry = readonly [
	'projectUrl' | 'manifestUrl',
	string | undefined,
];

const checkRelativeLoop = (
	upstreams: readonly UpstreamEntry[],
	mount: string
): string | undefined => {
	for (const [name, url] of upstreams) {
		if (!url || !isRelativePath(url)) {
			continue;
		}
		try {
			const { pathname } = new URL(url, RELATIVE_LOOP_BASE);
			if (isLoopingPath(name, pathname, mount)) {
				return `\`${name}\` is on or beneath the consent route (${mount}), so the route would call itself. Pass the Inth backend's URL.`;
			}
		} catch {
			// Invalid URL fails later during upstream resolution.
		}
	}
	return undefined;
};

const checkRequestLoop = (
	request: Request,
	upstreams: readonly UpstreamEntry[],
	mount: string,
	trustForwardedHeaders: boolean
): string | undefined => {
	const site = readRequestForwarding(request, trustForwardedHeaders);
	for (const [name, url] of upstreams) {
		if (!url) {
			continue;
		}
		try {
			if (isRelativePath(url)) {
				const { pathname } = new URL(url, RELATIVE_LOOP_BASE);
				if (isLoopingPath(name, pathname, mount)) {
					return `\`${name}\` points beneath the consent route on this site (${mount}), so the route would call itself. Pass the Inth backend's URL.`;
				}
				continue;
			}
			const protocolRelative = url.startsWith('//');
			const parsed = new URL(protocolRelative ? `http:${url}` : url);
			if (
				isLoopingPath(name, parsed.pathname, mount) &&
				parsed.host === site.host &&
				(protocolRelative || parsed.protocol.slice(0, -1) === site.proto)
			) {
				return `\`${name}\` points beneath the consent route on this site (${mount}), so the route would call itself. Pass the Inth backend's URL.`;
			}
		} catch {
			// Invalid URL fails later during upstream resolution.
		}
	}
	return undefined;
};

/**
 * Create Astro API route handlers for a custom consent route path (for apps
 * using `routePrefix: false` in `inth()`).
 *
 * Serves schema-3 `manifest`, `wording`, and `init` from the build snapshot
 * and cache via `createPoliciesConsentRoute`, and forwards writes and other
 * allowlisted paths via `createConsentRouteHandler` when `proxy: true`.
 *
 * @example
 * ```ts
 * // src/pages/api/consent/[...path].ts
 * import { createConsentRoute } from '@inth/astro/server';
 *
 * export const prerender = false;
 * export const { GET, POST, PATCH, PUT, DELETE, OPTIONS } = createConsentRoute({
 *   proxy: true,
 * });
 * ```
 */
export const createConsentRoute = function createConsentRoute<
	Options extends AstroConsentRouteOptions = AstroConsentRouteOptions,
>(options?: Options): AstroConsentRouteHandlersFor<Options> {
	const resolved: AstroConsentRouteOptions = options ?? {};
	const normalizedPrefix =
		resolved.routePrefix === undefined
			? undefined
			: normalizeRoutePrefix('@inth/astro', resolved.routePrefix);
	if (normalizedPrefix !== undefined) {
		const loop = checkRelativeLoop(
			[
				['projectUrl', resolved.projectUrl ?? generatedProjectUrl],
				['manifestUrl', resolved.manifestUrl],
			],
			normalizedPrefix
		);
		if (loop) {
			throw new TypeError(`@inth/astro: ${loop}`);
		}
	}
	const credentialedProxy = hasCredentialedProxy(resolved.proxy);
	const explicitSnapshot = 'snapshot' in resolved;
	let defaultSnapshot: V3Manifest | undefined;
	if (explicitSnapshot) {
		defaultSnapshot = resolved.snapshot;
	} else if (isV3Manifest(generatedSnapshot)) {
		defaultSnapshot = generatedSnapshot;
	}

	const snapshotPolicies = createPoliciesConsentRoute({
		paths: ['init', 'manifest'],
		sdkPackage: '@inth/astro',
		sharedCache: false,
	});
	const policyPaths: PoliciesConsentRoutePath[] = [];
	if (!credentialedProxy && resolved.cache === undefined) {
		policyPaths.push('init', 'manifest');
	}
	if (!resolved.proxy) {
		policyPaths.push('wording');
	}
	const policies =
		policyPaths.length > 0
			? createPoliciesConsentRoute({
					paths: policyPaths,
					sdkPackage: '@inth/astro',
					sharedCache:
						resolved.sharedCache !== false &&
						resolved.cache === undefined &&
						!credentialedProxy,
				})
			: undefined;

	let cachedProxy:
		| {
				projectUrl: string | undefined;
				manifestUrl: string | undefined;
				handle: ReturnType<typeof createConsentRouteHandler>;
		  }
		| undefined;

	const getProxyHandler = (
		projectUrl: string | undefined,
		manifestUrl: string | undefined
	) => {
		if (
			cachedProxy &&
			cachedProxy.projectUrl === projectUrl &&
			cachedProxy.manifestUrl === manifestUrl
		) {
			return cachedProxy.handle;
		}
		const handle = createConsentRouteHandler({
			adapter: '@inth/astro',
			cache: resolved.cache,
			fetch: resolved.fetch,
			fetchGvl: resolved.fetchGvl,
			manifestUrl,
			projectUrl,
			proxy: resolved.proxy,
			routePrefix: normalizedPrefix,
			trustForwardedHeaders: resolved.trustForwardedHeaders,
		});
		cachedProxy = { handle, manifestUrl, projectUrl };
		return handle;
	};

	const waitUntilFor =
		(locals: unknown) =>
		(task: Promise<void>): void => {
			if (resolved.onBackgroundRevalidate) {
				resolved.onBackgroundRevalidate(task, locals);
				return;
			}
			waitUntilFromLocals(task, locals);
		};

	const servePolicyRead = async (
		request: Request,
		path: string | undefined,
		{
			manifestUrl,
			projectUrl,
			snapshot,
			territory,
		}: {
			manifestUrl: string | undefined;
			projectUrl: string | undefined;
			snapshot: V3Manifest | undefined;
			territory: ReturnType<typeof consentTerritoryFromRequest>;
		}
	): Promise<Response | null> => {
		const serveOptions = {
			fetch: resolved.fetch,
			manifestUrl,
			projectUrl,
			snapshot,
			territory,
		};
		if (policies) {
			const answer = await policies.serve(request, path, serveOptions);
			if (answer) {
				return answer;
			}
		}
		if (snapshot && !credentialedProxy) {
			return snapshotPolicies.serve(request, path, serveOptions);
		}
		return null;
	};

	const normalizeProxyPath = (path: string | undefined): string | undefined =>
		path === 'init' || path === 'manifest' || path === 'wording'
			? `v1/consent/${path}`
			: path;

	return createConsentRouteMethodHandlers<Options, AstroConsentRouteHandler>(
		resolved.proxy,
		(route?: ConsentRouteName) => async (context) => {
			const locals = readInthLocals(context.locals);
			const projectUrl =
				resolved.projectUrl ?? generatedProjectUrl ?? localsProjectUrl(locals);
			const manifestUrl = resolved.manifestUrl ?? localsManifestUrl(locals);
			const snapshot = explicitSnapshot
				? defaultSnapshot
				: (defaultSnapshot ?? localsSnapshot(locals));
			const rawPath = readCatchAllPath(context.params);
			const path = rawPath === undefined ? undefined : trimPathSlashes(rawPath);

			const requestUrl = new URL(context.request.url);
			const mount =
				normalizedPrefix ??
				(path === undefined ? undefined : mountOf(requestUrl.pathname, path));
			if (mount !== undefined) {
				const loop = checkRequestLoop(
					context.request,
					[
						['projectUrl', projectUrl],
						['manifestUrl', manifestUrl],
					],
					mount,
					resolved.trustForwardedHeaders === true
				);
				if (loop) {
					return Response.json(
						{ error: `@inth/astro: ${loop}` },
						{ status: 500 }
					);
				}
			}

			if (route === undefined && !requestUrl.searchParams.has('inth-gvl')) {
				const answer = await servePolicyRead(context.request, path, {
					manifestUrl,
					projectUrl,
					snapshot,
					territory: consentTerritoryFromRequest(
						context.request.headers,
						locals?.inputs
					),
				});
				if (answer) {
					return answer;
				}
			}

			return getProxyHandler(projectUrl, manifestUrl)(context.request, {
				inputs: locals?.inputs,
				path: normalizeProxyPath(path),
				route,
				waitUntil: waitUntilFor(context.locals),
			});
		}
	);
};
