/**
 * `loadConsent` — the `+layout.server.ts` half of the SvelteKit layer.
 *
 * Resolves the policies first paint on the server via `resolveFirstPaint()`
 * so the banner renders in the first HTML for visitors who owe a choice and
 * never flashes for returning visitors whose cookie already answers the first
 * layer.
 */
import { building } from '$app/env';
import type { ConsentExperiment, KernelOverrides } from '@inth/sdk/engine';
import {
	projectUrl as builtProjectUrl,
	snapshot as builtSnapshot,
} from '@inth/sdk/generated';
import type { ConsentRequestHeaderInputs } from '@inth/sdk/schema/types';
import type { V3Manifest, V3Wording } from '@inth/sdk/schema/v3';
import {
	readRequestConsent,
	registrableRootDomainOf,
	resolveRenderBudgetMs,
	resolveRequestProjectUrl,
	snapshotMatchesProjectUrl,
	withResolutionBudget,
	writeConsentInputHeaders,
} from '@inth/sdk/server';
import type { FirstPaintInput } from '@inth/sdk/server';
import {
	acceptedSessionExperiment,
	createManifestTransport,
	createV2Transport,
	firstPaintPayload,
	resolveFirstPaint,
	TEST_CONTEXT_HEADER,
	territoryOf,
} from '@inth/sdk/session';
import type { FetchLike, V2Transport, VerifiedState } from '@inth/sdk/session';
import type { RequestEvent } from '@sveltejs/kit';

import { serializeFirstPaint } from '../first-paint.model';
import type { InthProviderState } from '../manager-options.model';
import type { SvelteManifestMode } from '../transports/manifest';
import type {
	ConsentRequestOptions,
	InthLocals,
	KitMode,
} from './kit-locals.model';

/** Process-wide caches for schema-3 manifests and wording in manifest mode. */
const serverManifestCache = new Map<string, V3Manifest>();
const serverWordingCache = new Map<string, V3Wording>();

/** Clears the server-side schema-3 manifest and wording caches. @internal */
export const clearServerFirstPaintCache =
	function clearServerFirstPaintCache(): void {
		serverManifestCache.clear();
		serverWordingCache.clear();
	};

/** Options for {@link loadConsent}, when you call it from your own `load`. */
export interface LoadConsentOptions extends ConsentRequestOptions {
	/**
	 * Visitor age, build registration digest, and optional authenticated
	 * {@link VerifiedState} from `readVerifiedState()` for first paint.
	 */
	firstPaintInput?: FirstPaintInput;
	/**
	 * Extra request headers to forward upstream, such as a token a private
	 * backend needs. `cookie` and `forwarded`/`x-forwarded-*` are never
	 * forwarded from here.
	 */
	forwardHeaders?: string[];
	/**
	 * Resolve a relative `projectUrl` against `forwarded` / `x-forwarded-*`
	 * headers instead of `event.url`.
	 *
	 * @defaultValue false
	 */
	trustForwardedHeaders?: boolean;
	/**
	 * Fetch for a backend on another origin. Defaults to `globalThis.fetch`;
	 * a URL on this app's origin goes through `event.fetch`, in-process.
	 */
	fetch?: typeof globalThis.fetch;
	/**
	 * Longest `loadConsent` waits for upstream first-paint resolution, in ms.
	 * `false` (or `Infinity`) waits without a timeout.
	 *
	 * @default 500
	 */
	timeoutMs?: number | false;
	/** Banner experiment to resolve on the server for first paint. */
	experiment?: ConsentExperiment;
}

/** @internal */
export const readLocals = function readLocals(
	event: RequestEvent
): InthLocals | undefined {
	return (event.locals as { inth?: InthLocals } | undefined)?.inth;
};

const browserModeOf = function browserModeOf(mode: KitMode): KitMode {
	if (mode.type === 'manifest') {
		const { fetch: _fetch, snapshot: _snapshot, ...rest } = mode;
		return rest;
	}
	if (mode.type === 'testing') {
		const { now: _now, sessionContract: _sc, ...rest } = mode;
		return rest;
	}
	return mode;
};

const isV3Manifest = (value: unknown): value is V3Manifest =>
	typeof value === 'object' &&
	value !== null &&
	(value as { schema?: unknown }).schema === 3 &&
	Array.isArray((value as { table?: unknown }).table);

const resolveRequestInputs = function resolveRequestInputs(
	event: RequestEvent,
	locals: InthLocals | undefined,
	options: LoadConsentOptions
): ConsentRequestHeaderInputs {
	const overridesPerCall =
		options.country !== undefined ||
		options.language !== undefined ||
		options.region !== undefined;
	if (locals && !overridesPerCall) {
		return locals.inputs;
	}
	const cookieName = options.cookieName ?? locals?.cookieName;
	return readRequestConsent({
		adapter: '@inth/svelte',
		overrides: {
			country: options.country,
			language: options.language,
			region: options.region,
		},
		request: { headers: event.request.headers, url: event.url },
		shared: false,
		storage: cookieName ? { storageKey: cookieName } : undefined,
	}).inputs;
};

const overridesFromInputs = function overridesFromInputs(
	inputs: ConsentRequestHeaderInputs
): KernelOverrides {
	const overrides: KernelOverrides = {};
	if (inputs.country) {
		overrides.country = inputs.country;
	}
	if (inputs.region) {
		overrides.region = inputs.region;
	}
	if (inputs.language) {
		overrides.language = inputs.language;
	}
	return overrides;
};

const buildUpstreamHeaders = function buildUpstreamHeaders(
	event: RequestEvent,
	inputs: ConsentRequestHeaderInputs,
	options: LoadConsentOptions
) {
	const headers: Record<string, string> = { accept: 'application/json' };
	const manifestHeaders: Record<string, string> = {};
	writeConsentInputHeaders(headers, { ...inputs, gpc: undefined });
	const userAgent = event.request.headers.get('user-agent');
	if (userAgent) {
		headers['user-agent'] = userAgent;
	}
	if (!options.language) {
		const acceptLanguage = event.request.headers.get('accept-language');
		if (acceptLanguage) {
			headers['accept-language'] = acceptLanguage;
		}
	}
	for (const headerName of options.forwardHeaders ?? []) {
		const lower = headerName.toLowerCase();
		if (
			lower === 'cookie' ||
			lower === 'forwarded' ||
			lower.startsWith('x-forwarded-')
		) {
			continue;
		}
		const value = event.request.headers.get(headerName);
		if (value) {
			headers[lower] = value;
			// Only explicit forwards can vary the table. GPC applies per visitor.
			if (lower !== 'sec-gpc' && lower !== 'x-inth-gpc') {
				manifestHeaders[lower] = value;
			}
		}
	}
	return { manifestHeaders, upstreamHeaders: headers };
};

const buildRelayFetch = function buildRelayFetch(
	event: RequestEvent,
	rawProjectUrl: string,
	resolvedBackendUrl: string,
	fetch: typeof globalThis.fetch | undefined,
	budgetMs: number | undefined
): FetchLike {
	const isRelative = rawProjectUrl.startsWith('/');
	const fetchBase: typeof globalThis.fetch = isRelative
		? (input, init) => {
				const urlStr = String(input);
				const originPrefix = new URL(resolvedBackendUrl).origin;
				const localUrl = urlStr.startsWith(originPrefix)
					? urlStr.slice(originPrefix.length)
					: urlStr;
				return event.fetch(localUrl, init);
			}
		: (fetch ?? globalThis.fetch);

	return (input, init) => {
		const fetchInit: RequestInit = { ...init, cache: 'no-store' };
		if (budgetMs !== undefined) {
			fetchInit.signal = AbortSignal.timeout(budgetMs);
		}
		return fetchBase(input, fetchInit) as unknown as ReturnType<FetchLike>;
	};
};

const buildServerTransport = function buildServerTransport(input: {
	mode: KitMode;
	locals: InthLocals | undefined;
	rawProjectUrl: string;
	resolvedBackendUrl: string;
	relayFetch: FetchLike;
	manifestHeaders: Record<string, string>;
	upstreamHeaders: Record<string, string>;
	inputs: ConsentRequestHeaderInputs;
	testContext: string | null;
	now: number;
}): V2Transport {
	const {
		inputs,
		locals,
		manifestHeaders,
		mode,
		now,
		rawProjectUrl,
		relayFetch,
		resolvedBackendUrl,
		testContext,
		upstreamHeaders,
	} = input;
	if (mode.type !== 'manifest') {
		return createV2Transport({
			backendURL: resolvedBackendUrl,
			fetch: relayFetch,
			headers: upstreamHeaders,
			sdkPackage: '@inth/svelte',
			testContext,
		});
	}
	const manifestMode = mode as SvelteManifestMode;
	const matchesBuilt = snapshotMatchesProjectUrl(
		rawProjectUrl,
		builtProjectUrl,
		locals?.routePrefix
	);
	const modeSnapshot =
		manifestMode.snapshot === builtSnapshot && !matchesBuilt
			? undefined
			: manifestMode.snapshot;
	const snapshot =
		manifestMode.source === 'runtime'
			? undefined
			: (modeSnapshot ??
				locals?.snapshot ??
				(matchesBuilt && isV3Manifest(builtSnapshot)
					? builtSnapshot
					: undefined));
	const territory =
		manifestMode.territory === undefined
			? territoryOf(inputs.country, inputs.region)
			: manifestMode.territory;
	// SvelteKit adds cookies and Accept-Language inside event.fetch, after
	// the transport would have chosen a shared key for the absolute URL.
	const isolated = testContext || rawProjectUrl.startsWith('/');
	return createManifestTransport({
		backendURL: resolvedBackendUrl,
		cache: isolated ? undefined : serverManifestCache,
		fetch: relayFetch,
		headers: upstreamHeaders,
		manifestHeaders,
		now: () => now,
		sdkPackage: '@inth/svelte',
		snapshot: testContext ? undefined : snapshot,
		territory,
		testContext,
		wordingCache: isolated ? undefined : serverWordingCache,
	});
};

const resolveProjectUrls = function resolveProjectUrls(
	locals: InthLocals | undefined,
	mode: KitMode
) {
	const modeProjectUrl =
		'projectUrl' in mode
			? (mode as { projectUrl?: string }).projectUrl
			: undefined;
	const rawProjectUrl = locals?.projectUrl ?? modeProjectUrl ?? builtProjectUrl;
	const browserProjectUrl =
		locals?.proxy && locals.routePrefix ? locals.routePrefix : rawProjectUrl;
	return { browserProjectUrl, rawProjectUrl };
};

const resolveBackendUrl = function resolveBackendUrl(
	rawProjectUrl: string,
	event: RequestEvent,
	options: LoadConsentOptions
): string | null {
	return rawProjectUrl.startsWith('/')
		? resolveRequestProjectUrl(rawProjectUrl, {
				headers: event.request.headers,
				requestUrl: event.url,
				trustForwardedHeaders: options.trustForwardedHeaders,
			})
		: rawProjectUrl;
};

const firstPaintOptionsFor = function firstPaintOptionsFor(input: {
	event: RequestEvent;
	inputs: ConsentRequestHeaderInputs;
	locals: InthLocals | undefined;
	now: number;
	options: LoadConsentOptions;
	requestHeaders: Headers;
	transport: V2Transport;
}): Parameters<typeof resolveFirstPaint>[0] {
	const { event, inputs, locals, now, options, requestHeaders, transport } =
		input;
	const { firstPaintInput } = options;
	type ResolveOptions = Parameters<typeof resolveFirstPaint>[0];
	return {
		age: firstPaintInput?.age as ResolveOptions['age'],
		consentCategories:
			locals?.consentCategories === undefined &&
			firstPaintInput?.consentCategories === undefined
				? undefined
				: [
						...(locals?.consentCategories ?? []),
						...(firstPaintInput?.consentCategories ?? []),
					],
		// A refused experiment is left out, so the page keeps its first paint.
		experiment: acceptedSessionExperiment(options.experiment, '@inth/svelte'),
		headers: requestHeaders,
		hostname: event.url.hostname,
		language: options.language ?? inputs.language,
		networkBlocker:
			firstPaintInput?.networkBlocker as ResolveOptions['networkBlocker'],
		now,
		property: firstPaintInput?.property,
		registration: firstPaintInput?.registration,
		rootDomainOf: registrableRootDomainOf,
		scripts: firstPaintInput?.scripts as ResolveOptions['scripts'],
		state: firstPaintInput?.state as VerifiedState | undefined,
		storageConfig: options.storageConfig ?? locals?.storageConfig,
		transport,
		vendors: firstPaintInput?.vendors as ResolveOptions['vendors'],
	};
};

/**
 * Resolves the visitor's policies first paint for `<InthProvider state>`.
 */
export const loadConsent = async function loadConsent(
	event: RequestEvent,
	options: LoadConsentOptions = {}
): Promise<{ consent: InthProviderState }> {
	const locals = readLocals(event);
	const mode: KitMode = locals?.mode ?? { type: 'manifest' };
	const { browserProjectUrl, rawProjectUrl } = resolveProjectUrls(locals, mode);

	const consent: InthProviderState = { mode: browserModeOf(mode) };
	if (browserProjectUrl !== undefined) {
		consent.projectUrl = browserProjectUrl;
	}
	if (locals?.routePrefix !== undefined) {
		consent.routePrefix = locals.routePrefix;
	}

	if (building || locals?.shared === true) {
		return { consent };
	}

	const inputs = resolveRequestInputs(event, locals, options);
	const overrides = overridesFromInputs(inputs);
	const now = Date.now();
	consent.now = now;
	if (Object.keys(overrides).length > 0) {
		consent.overrides = overrides;
	}
	if (inputs.gpc !== undefined) {
		consent.initialPrivacySignals = { gpc: inputs.gpc };
	}

	if (mode.type === 'testing' || !rawProjectUrl) {
		return { consent };
	}

	const resolvedBackendUrl = resolveBackendUrl(rawProjectUrl, event, options);
	if (!resolvedBackendUrl) {
		return { consent };
	}

	const requestHeaders = new Headers(event.request.headers);
	writeConsentInputHeaders(requestHeaders, inputs);
	const budgetMs = resolveRenderBudgetMs(options.timeoutMs);
	const transport = buildServerTransport({
		...buildUpstreamHeaders(event, inputs, options),
		inputs,
		locals,
		mode,
		now,
		rawProjectUrl,
		relayFetch: buildRelayFetch(
			event,
			rawProjectUrl,
			resolvedBackendUrl,
			options.fetch,
			budgetMs
		),
		resolvedBackendUrl,
		testContext: event.request.headers.get(TEST_CONTEXT_HEADER),
	});

	try {
		const task = resolveFirstPaint(
			firstPaintOptionsFor({
				event,
				inputs,
				locals,
				now,
				options,
				requestHeaders,
				transport,
			})
		);
		// A shared read can outlive this render's own fetch timeout.
		const paint = await withResolutionBudget(task, budgetMs);
		consent.firstPaint = serializeFirstPaint(paint, firstPaintPayload(paint), {
			now,
			overrides: Object.keys(overrides).length > 0 ? overrides : undefined,
		});
	} catch {
		// Degrade cleanly: browser resolves after hydration.
	}

	return { consent };
};
