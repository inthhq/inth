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
	projectUrl as builtProjectUrl,
	snapshot as builtSnapshot,
} from '@inth/sdk/generated';
import {
	parseV3Manifest,
	parseV3Wording,
	V3_ROUTES,
} from '@inth/sdk/schema/v3';
import type { V3InitQuery, V3Manifest, V3Wording } from '@inth/sdk/schema/v3';
import {
	consentTerritoryFromRequest,
	createConsentRouteMethodHandlers,
	INTH_VERSION_HEADER,
	inthVersionHeaders,
	snapshotMatchesProjectUrl,
	trimPathSlashes,
} from '@inth/sdk/server';
import type {
	ConsentProxyOptions,
	ConsentRouteMethodHandlersFor,
} from '@inth/sdk/server';
import {
	createManifestTransport,
	TEST_CONTEXT_HEADER,
	trimTrailingSlash,
} from '@inth/sdk/session';
import type { FetchLike } from '@inth/sdk/session';
import userConfig from '@inth/svelte/user-config';
import type { RequestEvent, RequestHandler } from '@sveltejs/kit';

import type { ConsentConfig } from '../config';
import type { InthLocals, KitMode } from './kit-locals.model';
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

const isSelfRouteProjectUrl = function isSelfRouteProjectUrl(
	event: RequestEvent,
	candidate: string | undefined,
	routePrefix: string | undefined
): boolean {
	if (!candidate?.startsWith('/')) {
		return false;
	}
	const trimmed = trimPathSlashes(candidate);
	if (routePrefix !== undefined && trimmed === trimPathSlashes(routePrefix)) {
		return true;
	}
	const rest = readRestPath(event);
	const path = trimPathSlashes(event.url.pathname);
	const mount = rest ? path.slice(0, -(rest.length + 1)) : path;
	return trimmed === mount;
};

const configProjectUrlMatchesRoutePrefix =
	function configProjectUrlMatchesRoutePrefix(
		config: ConsentConfig | undefined
	): boolean {
		if (!(config?.routePrefix && config.projectUrl)) {
			return false;
		}
		return (
			trimPathSlashes(config.projectUrl) === trimPathSlashes(config.routePrefix)
		);
	};

const projectUrlIsRoute = function projectUrlIsRoute(
	event: RequestEvent,
	{ projectUrl, routePrefix }: InthLocals
): boolean {
	if (routePrefix !== undefined || !projectUrl?.startsWith('/')) {
		return false;
	}
	return isSelfRouteProjectUrl(event, projectUrl, undefined);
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

const unconfiguredResponse = (message: string): Response =>
	Response.json({ error: message }, { status: 502 });

const territoryFromEvent = (
	event: RequestEvent,
	locals: InthLocals | undefined,
	mode: KitMode | undefined
): string | null => {
	if (mode?.type === 'manifest' && mode.territory !== undefined) {
		return mode.territory;
	}
	return consentTerritoryFromRequest(event.request.headers, locals?.inputs);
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
	/**
	 * Shared consent config to use instead of `inth.config.ts` (found
	 * automatically by `consentManifest()`).
	 */
	config?: ConsentConfig;
	projectUrl?: string;
	snapshot?: V3Manifest;
	fetch?: typeof globalThis.fetch;
	proxy?: boolean | ConsentProxyOptions;
}

type EffectiveProxyOptionsFor<Options extends ConsentRouteOptions> =
	Options extends { proxy: false }
		? { proxy: false }
		: Options extends { proxy: true | ConsentProxyOptions }
			? { proxy: Options['proxy'] }
			: Options extends { config: { proxy: true } }
				? { proxy: true }
				: Options;

export type ConsentRouteHandlersFor<Options extends ConsentRouteOptions> =
	ConsentRouteMethodHandlersFor<
		EffectiveProxyOptionsFor<Options>,
		RequestHandler
	>;

interface ResolvedUpstream {
	fetchImpl: typeof globalThis.fetch;
	locals: InthLocals | undefined;
	mode: KitMode | undefined;
	projectUrl: string | undefined;
	snapshot: V3Manifest | undefined;
}

const modeProjectUrlOf = (mode: KitMode | undefined): string | undefined =>
	mode && 'projectUrl' in mode
		? (mode as { projectUrl?: string }).projectUrl
		: undefined;

const modeSnapshotOf = (mode: KitMode | undefined): V3Manifest | undefined =>
	mode?.type === 'manifest' && mode.source !== 'runtime'
		? mode.snapshot
		: undefined;

const resolveUpstreamProjectUrl = (
	event: RequestEvent,
	options: ConsentRouteOptions,
	safeLocals: InthLocals | undefined,
	config: ConsentConfig | undefined,
	effectiveMode: KitMode | undefined
): string | undefined => {
	const routePrefix = safeLocals?.routePrefix ?? config?.routePrefix;
	const rawModeProjectUrl = modeProjectUrlOf(effectiveMode);
	const safeModeProjectUrl = isSelfRouteProjectUrl(
		event,
		rawModeProjectUrl,
		routePrefix
	)
		? undefined
		: rawModeProjectUrl;
	const safeConfigProjectUrl = isSelfRouteProjectUrl(
		event,
		config?.projectUrl,
		routePrefix
	)
		? undefined
		: config?.projectUrl;
	const safeBuiltProjectUrl = isSelfRouteProjectUrl(
		event,
		builtProjectUrl,
		routePrefix
	)
		? undefined
		: builtProjectUrl;
	return (
		options.projectUrl ??
		safeLocals?.projectUrl ??
		safeConfigProjectUrl ??
		safeModeProjectUrl ??
		safeBuiltProjectUrl
	);
};

const resolveUpstreamSnapshot = (
	options: ConsentRouteOptions,
	safeLocals: InthLocals | undefined,
	config: ConsentConfig | undefined,
	effectiveMode: KitMode | undefined,
	projectUrl: string | undefined
): V3Manifest | undefined => {
	if (
		effectiveMode?.type === 'manifest' &&
		effectiveMode.source === 'runtime'
	) {
		return options.snapshot;
	}
	const matchesBuilt = snapshotMatchesProjectUrl(
		projectUrl,
		builtProjectUrl,
		safeLocals?.routePrefix ?? config?.routePrefix
	);
	const rawModeSnapshot = modeSnapshotOf(effectiveMode);
	const modeSnapshot =
		rawModeSnapshot === builtSnapshot && !matchesBuilt
			? undefined
			: rawModeSnapshot;
	return (
		options.snapshot ??
		modeSnapshot ??
		safeLocals?.snapshot ??
		config?.snapshot ??
		(matchesBuilt && isV3Manifest(builtSnapshot) ? builtSnapshot : undefined)
	);
};

/**
 * Creates the catch-all schema-3 consent route for SvelteKit.
 */
export const createConsentRoute = function createConsentRoute<
	Options extends ConsentRouteOptions = ConsentRouteOptions,
>(routeOptions?: Options): ConsentRouteHandlersFor<Options> {
	const options: ConsentRouteOptions = routeOptions ?? {};
	const readConfig = (): ConsentConfig | undefined => {
		if (options.config !== undefined) {
			return options.config;
		}
		try {
			return userConfig;
		} catch {
			return undefined;
		}
	};
	const initialConfig = readConfig();
	const proxy =
		options.proxy ??
		initialConfig?.proxy ??
		(configProjectUrlMatchesRoutePrefix(initialConfig) || undefined);
	const manifestCache = new Map<string, V3Manifest>();
	const wordingCache = new Map<string, V3Wording>();

	const resolveUpstream = (event: RequestEvent): ResolvedUpstream => {
		const config = readConfig();
		const locals = readLocals(event);
		const safeLocals =
			locals && projectUrlIsRoute(event, locals)
				? { ...locals, projectUrl: undefined }
				: locals;
		const effectiveMode = safeLocals?.mode ?? config?.mode;
		const projectUrl = resolveUpstreamProjectUrl(
			event,
			options,
			safeLocals,
			config,
			effectiveMode
		);
		const snapshot = resolveUpstreamSnapshot(
			options,
			safeLocals,
			config,
			effectiveMode,
			projectUrl
		);
		const fetchImpl: typeof globalThis.fetch = projectUrl?.startsWith('/')
			? event.fetch
			: (options.fetch ?? globalThis.fetch);
		return {
			fetchImpl,
			locals: safeLocals,
			mode: effectiveMode,
			projectUrl,
			snapshot,
		};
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
		const proxyConfig = typeof proxy === 'object' ? proxy : undefined;
		const extraPaths = new Set(
			(proxyConfig?.paths ?? []).map((p) => trimPathSlashes(p))
		);
		if (!(DEFAULT_PROXY_PATHS.has(restPath) || extraPaths.has(restPath))) {
			return new Response(null, { status: 404 });
		}
		const headers = new Headers(inthVersionHeaders());
		for (const name of [
			...FORWARDED_IDENTITY_HEADERS,
			INTH_VERSION_HEADER,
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
		event: RequestEvent,
		upstream: ResolvedUpstream
	): Promise<Response> => {
		const testContext = event.request.headers.get(TEST_CONTEXT_HEADER);
		if (!testContext && upstream.snapshot) {
			return Response.json(upstream.snapshot, {
				headers: { 'cache-control': 'public, max-age=60' },
			});
		}
		if (!upstream.projectUrl) {
			return unconfiguredResponse('Consent manifest source is not configured.');
		}
		const base = trimTrailingSlash(upstream.projectUrl);
		const fetchInit: RequestInit = {
			headers: {
				...inthVersionHeaders(),
				...(testContext && { [TEST_CONTEXT_HEADER]: testContext }),
			},
			method: 'GET',
		};
		const response = await upstream.fetchImpl(
			`${base}${V3_ROUTES.manifest}`,
			fetchInit
		);
		if (!response.ok) {
			return response;
		}
		// Only the init transport can store a body with its HTTP lifetime
		// and validator. A bare Map entry would be treated as a snapshot.
		const parsed = parseV3Manifest(await response.json());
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
			{ headers: inthVersionHeaders(), method: 'GET' }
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
		const testContext = event.request.headers.get(TEST_CONTEXT_HEADER);
		// event.fetch can resolve the same local path to a different project.
		const isolated = testContext || upstream.projectUrl.startsWith('/');
		const transport = createManifestTransport({
			backendURL: base,
			cache: isolated ? undefined : manifestCache,
			fetch: upstream.fetchImpl as unknown as FetchLike,
			sdkPackage: '@inth/svelte',
			snapshot: testContext ? undefined : upstream.snapshot,
			territory: territoryFromEvent(event, upstream.locals, upstream.mode),
			testContext,
			wordingCache: isolated ? undefined : wordingCache,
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
			return handleManifestGet(event, upstream);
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
		if (proxy) {
			return proxyRequest(event, restPath);
		}
		return Promise.resolve(new Response(null, { status: 404 }));
	};

	return createConsentRouteMethodHandlers<
		EffectiveProxyOptionsFor<Options>,
		RequestHandler
	>(proxy, () => (event) => {
		if (event.request.method === 'GET') {
			return handleGet(event);
		}
		if (!proxy) {
			return new Response(null, { status: 405 });
		}
		return proxyRequest(event, readRestPath(event) ?? '');
	});
};
