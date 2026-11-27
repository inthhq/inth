/**
 * The same-origin schema-3 consent route for SvelteKit.
 *
 * Serves `/v1/consent/manifest`, `/v1/consent/wording`, and `/v1/consent/init`
 * on the app's own origin (using the build-time schema-3 manifest snapshot or
 * fetching & caching upstream). With `proxy: true`, also forwards schema-3
 * `/v1/consent/state`, `/v1/consent/commands`, and `/v1/consent/impressions`
 * writes to `projectUrl` with hop-chain headers.
 */
import {
	parseV3Manifest,
	parseV3Wording,
	V3_ROUTES,
} from '@inth/sdk/schema/v3';
import type { V3InitQuery, V3Manifest, V3Wording } from '@inth/sdk/schema/v3';
import {
	createConsentRouteMethodHandlers,
	trimPathSlashes,
} from '@inth/sdk/server';
import type {
	ConsentProxyOptions,
	ConsentRouteMethodHandlersFor,
} from '@inth/sdk/server';
import {
	createManifestTransport,
	TEST_CONTEXT_HEADER,
} from '@inth/sdk/session';
import type { FetchLike } from '@inth/sdk/session';
import { territoryOf } from '@inth/sdk/testing';
import type { RequestEvent, RequestHandler } from '@sveltejs/kit';

import {
	projectUrl as builtProjectUrl,
	snapshot as builtSnapshot,
} from '../generated';
import type { InthLocals } from './kit-locals.model';
import { readLocals } from './load-consent';

export type { ConsentProxyOptions } from '@inth/sdk/server';

const REST_PARAM = /\[\.\.\.(?<name>[^\]=]+)(?:=[^\]]+)?\]/u;

const DEFAULT_PROXY_PATHS = new Set([
	'v1/consent/init',
	'v1/consent/manifest',
	'v1/consent/wording',
	'v1/consent/state',
	'v1/consent/commands',
	'v1/consent/impressions',
	'v1/consent/health',
	'v1/consent/status',
]);

const FORWARDED_IDENTITY_HEADERS = [
	'accept',
	'accept-language',
	'content-type',
	'origin',
	'referer',
	'sec-gpc',
	'user-agent',
	'x-inth-country',
	'x-inth-region',
	'x-inth-language',
	'x-inth-test-context',
	'x-vercel-ip-country',
	'x-vercel-ip-country-region',
	'cf-ipcountry',
	'cf-region-code',
];

const readRestPath = function readRestPath(
	event: RequestEvent
): string | undefined {
	const name = REST_PARAM.exec(event.route?.id ?? '')?.groups?.name;
	const value = name ? event.params?.[name] : undefined;
	if (value !== undefined) {
		return trimPathSlashes(value);
	}
	const pathname = trimPathSlashes(event.url.pathname);
	const v1Index = pathname.indexOf('v1/consent/');
	return v1Index >= 0 ? pathname.slice(v1Index) : pathname;
};

const projectUrlIsRoute = function projectUrlIsRoute(
	event: RequestEvent,
	{ projectUrl, routePrefix }: InthLocals
): boolean {
	if (routePrefix !== undefined || !projectUrl?.startsWith('/')) {
		return false;
	}
	const rest = readRestPath(event);
	const path = trimPathSlashes(event.url.pathname);
	const mount = rest ? path.slice(0, -(rest.length + 1)) : path;
	return trimPathSlashes(projectUrl) === mount;
};

const readForwarding = function readForwarding(event: RequestEvent) {
	let clientAddress: string | undefined;
	try {
		clientAddress = event.getClientAddress();
	} catch {
		// Some adapters and test harnesses cannot tell.
	}
	return {
		for: clientAddress,
		host: event.url.host,
		proto: event.url.protocol.replace(/:$/u, ''),
	};
};

const isV3Manifest = (value: unknown): value is V3Manifest =>
	typeof value === 'object' &&
	value !== null &&
	(value as { schema?: unknown }).schema === 3 &&
	Array.isArray((value as { table?: unknown }).table);

const trimTrailingSlash = (url: string): string => url.replace(/\/+$/u, '');

const unconfiguredResponse = (message: string): Response =>
	Response.json({ error: message }, { status: 502 });

const territoryFromEvent = (
	event: RequestEvent,
	locals: InthLocals | undefined
): string | null => {
	const country =
		locals?.inputs.country ??
		event.request.headers.get('x-inth-country') ??
		event.request.headers.get('x-vercel-ip-country') ??
		event.request.headers.get('cf-ipcountry');
	const region =
		locals?.inputs.region ??
		event.request.headers.get('x-inth-region') ??
		event.request.headers.get('x-vercel-ip-country-region') ??
		event.request.headers.get('cf-region-code');
	return territoryOf(country, region);
};

const initQueryFromUrl = (url: URL): V3InitQuery => {
	const query: V3InitQuery = {};
	const age = url.searchParams.get('age');
	if (age) {
		query.age = age;
	}
	const lang = url.searchParams.get('lang');
	if (lang) {
		query.lang = lang;
	}
	const b = url.searchParams.get('b');
	if (b) {
		query.b = b;
	}
	return query;
};

export interface ConsentRouteOptions {
	projectUrl?: string;
	snapshot?: V3Manifest;
	fetch?: typeof globalThis.fetch;
	proxy?: boolean | ConsentProxyOptions;
}

export type ConsentRouteHandlersFor<Options extends ConsentRouteOptions> =
	ConsentRouteMethodHandlersFor<Options, RequestHandler>;

interface ResolvedUpstream {
	fetchImpl: typeof globalThis.fetch;
	locals: InthLocals | undefined;
	projectUrl: string | undefined;
	snapshot: V3Manifest | undefined;
}

const modeProjectUrlOf = (locals: InthLocals | undefined): string | undefined =>
	locals?.mode && 'projectUrl' in locals.mode
		? (locals.mode as { projectUrl?: string }).projectUrl
		: undefined;

const modeSnapshotOf = (
	locals: InthLocals | undefined
): V3Manifest | undefined =>
	locals?.mode?.type === 'manifest' && locals.mode.source !== 'runtime'
		? locals.mode.snapshot
		: undefined;

/**
 * Creates the catch-all schema-3 consent route for SvelteKit.
 */
export const createConsentRoute = function createConsentRoute<
	Options extends ConsentRouteOptions = ConsentRouteOptions,
>(routeOptions?: Options): ConsentRouteHandlersFor<Options> {
	const options: ConsentRouteOptions = routeOptions ?? {};
	const manifestCache = new Map<string, V3Manifest>();
	const wordingCache = new Map<string, V3Wording>();

	const resolveUpstream = (event: RequestEvent): ResolvedUpstream => {
		const locals = readLocals(event);
		const safeLocals =
			locals && projectUrlIsRoute(event, locals)
				? { ...locals, projectUrl: undefined }
				: locals;
		const projectUrl =
			options.projectUrl ??
			safeLocals?.projectUrl ??
			modeProjectUrlOf(safeLocals) ??
			builtProjectUrl;
		const snapshot =
			options.snapshot ??
			modeSnapshotOf(safeLocals) ??
			safeLocals?.snapshot ??
			(isV3Manifest(builtSnapshot) ? builtSnapshot : undefined);
		const fetchImpl: typeof globalThis.fetch = projectUrl?.startsWith('/')
			? event.fetch
			: (options.fetch ?? globalThis.fetch);
		return { fetchImpl, locals: safeLocals, projectUrl, snapshot };
	};

	const proxyRequest = async (
		event: RequestEvent,
		restPath: string
	): Promise<Response> => {
		const { fetchImpl, projectUrl } = resolveUpstream(event);
		if (!projectUrl) {
			return unconfiguredResponse(
				'Consent backend projectUrl is not configured.'
			);
		}
		const proxyConfig =
			typeof options.proxy === 'object' ? options.proxy : undefined;
		const extraPaths = new Set(
			(proxyConfig?.paths ?? []).map((p) => trimPathSlashes(p))
		);
		if (!(DEFAULT_PROXY_PATHS.has(restPath) || extraPaths.has(restPath))) {
			return new Response(null, { status: 404 });
		}
		const headers = new Headers();
		for (const name of [
			...FORWARDED_IDENTITY_HEADERS,
			...(proxyConfig?.forwardHeaders ?? []),
		]) {
			const val = event.request.headers.get(name);
			if (val) {
				headers.set(name, val);
			}
		}
		const forwarding = readForwarding(event);
		if (forwarding.for) {
			headers.set('x-forwarded-for', forwarding.for);
		}
		headers.set('x-forwarded-host', forwarding.host);
		headers.set('x-forwarded-proto', forwarding.proto);
		headers.set('x-inth-proxy', '@inth/svelte');
		const { method } = event.request;
		const hasBody =
			method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS';
		const body = hasBody ? await event.request.arrayBuffer() : undefined;
		return fetchImpl(
			`${trimTrailingSlash(projectUrl)}/${restPath}${event.url.search}`,
			{ body, headers, method }
		);
	};

	const handleManifestGet = async (
		upstream: ResolvedUpstream
	): Promise<Response> => {
		if (upstream.snapshot) {
			return Response.json(upstream.snapshot, {
				headers: { 'cache-control': 'public, max-age=60' },
			});
		}
		if (!upstream.projectUrl) {
			return unconfiguredResponse('Consent manifest source is not configured.');
		}
		const base = trimTrailingSlash(upstream.projectUrl);
		const response = await upstream.fetchImpl(`${base}${V3_ROUTES.manifest}`, {
			method: 'GET',
		});
		if (!response.ok) {
			return response;
		}
		const parsed = parseV3Manifest(await response.json());
		manifestCache.set(base, parsed);
		const headers = new Headers({ 'content-type': 'application/json' });
		const cc = response.headers.get('cache-control');
		if (cc) {
			headers.set('cache-control', cc);
		}
		return new Response(JSON.stringify(parsed), { headers });
	};

	const handleWordingGet = async (
		event: RequestEvent,
		upstream: ResolvedUpstream
	): Promise<Response> => {
		if (!upstream.projectUrl) {
			return unconfiguredResponse(
				'Consent backend projectUrl is not configured.'
			);
		}
		const base = trimTrailingSlash(upstream.projectUrl);
		const response = await upstream.fetchImpl(
			`${base}${V3_ROUTES.wording}${event.url.search}`,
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

	const handleInitGet = async (
		event: RequestEvent,
		upstream: ResolvedUpstream
	): Promise<Response> => {
		if (!upstream.projectUrl) {
			return unconfiguredResponse(
				'Consent backend projectUrl is not configured.'
			);
		}
		const base = trimTrailingSlash(upstream.projectUrl);
		const cache = new Map(manifestCache);
		if (upstream.snapshot) {
			cache.set(base, upstream.snapshot);
		}
		const testContext = event.request.headers.get(TEST_CONTEXT_HEADER);
		const transport = createManifestTransport({
			backendURL: base,
			cache: testContext ? undefined : cache,
			fetch: upstream.fetchImpl as unknown as FetchLike,
			territory: territoryFromEvent(event, upstream.locals),
			testContext,
			wordingCache: testContext ? undefined : wordingCache,
		});
		const init = await transport.init(initQueryFromUrl(event.url));
		return Response.json(init, {
			headers: { 'cache-control': 'private, no-store' },
		});
	};

	const handleGet = (event: RequestEvent): Promise<Response> => {
		const restPath = readRestPath(event) ?? '';
		const upstream = resolveUpstream(event);
		if (restPath === 'v1/consent/manifest' || restPath === 'manifest') {
			return handleManifestGet(upstream);
		}
		if (restPath === 'v1/consent/wording' || restPath === 'wording') {
			return handleWordingGet(event, upstream);
		}
		if (
			restPath === '' ||
			restPath === 'v1/consent/init' ||
			restPath === 'init'
		) {
			return handleInitGet(event, upstream);
		}
		if (options.proxy) {
			return proxyRequest(event, restPath);
		}
		return Promise.resolve(new Response(null, { status: 404 }));
	};

	return createConsentRouteMethodHandlers<Options, RequestHandler>(
		options.proxy,
		() => (event) => {
			if (event.request.method === 'GET') {
				return handleGet(event);
			}
			if (!options.proxy) {
				return new Response(null, { status: 405 });
			}
			return proxyRequest(event, readRestPath(event) ?? '');
		}
	);
};
