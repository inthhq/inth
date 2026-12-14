/**
 * `provideInthServer()`: resolves policies first paint while the server
 * renders via `resolveFirstPaint()` and hands it to the browser through
 * `TransferState`, so the first HTML carries the resolved banner (or no
 * banner for a returning visitor) and hydration matches with zero flash.
 */
import {
	CSP_NONCE,
	DOCUMENT,
	inject,
	makeEnvironmentProviders,
	provideAppInitializer,
	REQUEST,
	TransferState,
} from '@angular/core';
import type { EnvironmentProviders } from '@angular/core';
import { BEFORE_APP_SERIALIZED } from '@angular/platform-server';
import {
	INTH_OPTIONS,
	ɵINTH_SERVER_STATE,
	ɵINTH_SERVER_STATE_GATE,
	ɵresolveProjectUrl,
	ɵServerStateGate,
	ɵtoFirstPaintBoot,
} from '@inth/angular';
import type {
	InthProviderOptions,
	ɵSessionFirstPaintBoot as SessionFirstPaintBoot,
} from '@inth/angular';
import { isIABConfigured } from '@inth/sdk/runtime';
import { registrableRootDomainOf } from '@inth/sdk/server';
import type { ManifestFetch } from '@inth/sdk/server';
import {
	createManifestTransport,
	createV2Transport,
	declaredConsentCategories,
	resolveFirstPaint,
} from '@inth/sdk/session';
import type {
	FetchLike,
	FirstPaint,
	FirstPaintOptions,
	V2Transport,
	VerifiedState,
} from '@inth/sdk/session';
import {
	assertNotProduction,
	createSessionTestingTransport,
	territoryOf,
} from '@inth/sdk/testing';

import { addEarlyTapScript } from './add-early-tap-script';
import type { ConsentRoute } from './consent-route.api';
import { startScriptsOnServer } from './start-scripts-on-server';

const DEFAULT_TIMEOUT_MS = 500;

/** Inputs for policies first paint on a server request. */
export interface ServerFirstPaintInput {
	readonly age?: FirstPaintOptions['age'];
	readonly consentCategories?: FirstPaintOptions['consentCategories'];
	readonly property?: string | null;
	readonly registration?: string;
	readonly state?: VerifiedState;
}

/** Options for {@link provideInthServer}. */
export interface InthServerOptions {
	/** Optional custom first-paint resolver (defaults to `resolveFirstPaint`). */
	firstPaint?: (options: FirstPaintOptions) => Promise<FirstPaint>;
	/**
	 * Visitor age, build registration, and optional `VerifiedState` from
	 * `readVerifiedState()` for first-paint gate evaluation; a function reads
	 * them per request.
	 */
	firstPaintInput?:
		| ServerFirstPaintInput
		| ((
				request: Request | null
		  ) => ServerFirstPaintInput | Promise<ServerFirstPaintInput>);
	/**
	 * The app's consent route from `createConsentRoute()`. A relative
	 * `projectUrl` below its prefix is then resolved in-process instead of
	 * over the network.
	 */
	route?: ConsentRoute;
	/** Country that replaces what the request's geo headers say. */
	country?: string;
	/** Region that replaces what the request's geo headers say. */
	region?: string;
	/** Language that replaces the request's `accept-language`. */
	language?: string;
	/**
	 * Extra request headers to forward upstream, such as a token a private
	 * backend needs. `cookie` and `forwarded`/`x-forwarded-*` are ignored.
	 */
	forwardHeaders?: string[];
	/**
	 * Resolve a relative backend against the request's forwarding headers.
	 * Only behind a proxy that sets those headers and drops incoming ones.
	 *
	 * @default false
	 */
	trustForwardedHeaders?: boolean;
	/** Fetch for a backend on another origin. Defaults to `globalThis.fetch`. */
	fetch?: typeof globalThis.fetch;
	/**
	 * Longest the render waits for the policy, in milliseconds. Past it the
	 * page renders pending and the browser resolves after hydration.
	 * `false` waits for the upstream.
	 *
	 * @default 500
	 */
	timeoutMs?: number | false;
	/**
	 * The HTML is served to more than one visitor, as with a cached route:
	 * no cookie, geo header or clock is read, and only `testing()` resolves.
	 * A render without a request (prerendering) is always shared.
	 *
	 * @default false
	 */
	shared?: boolean;
}

const FORBIDDEN_FORWARD_HEADERS = new Set([
	'cookie',
	'forwarded',
	'x-forwarded-for',
	'x-forwarded-host',
	'x-forwarded-proto',
]);

const isAbsoluteUrl = (url: string): boolean => /^https?:\/\//iu.test(url);

const isOwnRoutePath = (url: string, prefix: string): boolean => {
	const [path = ''] = url.split(/[?#]/u);
	return path === prefix || path.startsWith(`${prefix}/`);
};

const withTimeout = async <Value>(
	task: Promise<Value>,
	timeoutMs: number | false | undefined
): Promise<Value> => {
	if (timeoutMs === false || timeoutMs === Number.POSITIVE_INFINITY) {
		return await task;
	}
	const ms =
		timeoutMs === undefined || !Number.isFinite(timeoutMs) || timeoutMs < 0
			? DEFAULT_TIMEOUT_MS
			: timeoutMs;
	let timer: ReturnType<typeof setTimeout> | undefined;
	const timeout = new Promise<never>((_resolve, reject) => {
		timer = setTimeout(() => {
			reject(new Error(`@inth/angular: first paint timed out after ${ms}ms`));
		}, ms);
	});
	try {
		return await Promise.race([task, timeout]);
	} finally {
		if (timer !== undefined) {
			clearTimeout(timer);
		}
	}
};

const buildRequestHeaders = function buildRequestHeaders(
	request: Request | null,
	options: InthServerOptions,
	shared: boolean
): Headers {
	const headers = new Headers();
	if (!shared && request) {
		request.headers.forEach((value, name) => {
			headers.set(name, value);
		});
	}
	if (options.country) {
		headers.set('x-inth-country', options.country);
	}
	if (options.region) {
		headers.set('x-inth-region', options.region);
	}
	if (options.language) {
		headers.set('accept-language', options.language);
	}
	return headers;
};

const buildUpstreamHeaders = function buildUpstreamHeaders(
	request: Request | null,
	options: InthServerOptions,
	shared: boolean
): Record<string, string> {
	const out: Record<string, string> = {};
	if (!shared && request) {
		for (const geo of [
			'x-vercel-ip-country',
			'x-vercel-ip-country-region',
			'cf-ipcountry',
		] as const) {
			const value = request.headers.get(geo);
			if (value) {
				out[geo] = value;
			}
		}
	}
	if (options.country) {
		out['x-inth-country'] = options.country;
	}
	if (options.region) {
		out['x-inth-region'] = options.region;
	}
	if (!shared && request) {
		for (const name of options.forwardHeaders ?? []) {
			const lower = name.toLowerCase();
			if (FORBIDDEN_FORWARD_HEADERS.has(lower)) {
				continue;
			}
			const value = request.headers.get(lower);
			if (value) {
				out[lower] = value;
			}
		}
	}
	return out;
};

const resolveBackendTarget = function resolveBackendTarget(
	projectUrl: string,
	options: InthServerOptions,
	request: Request | null
): { backendURL: string; fetch: FetchLike } | null {
	const { route } = options;
	if (route && !isAbsoluteUrl(projectUrl)) {
		if (isOwnRoutePath(projectUrl, route.routePrefix)) {
			const localFetch: ManifestFetch = route.localFetchFor(request);
			return {
				backendURL: projectUrl,
				fetch: localFetch as unknown as FetchLike,
			};
		}
	}
	if (!isAbsoluteUrl(projectUrl)) {
		// Never self-fetch the app's own consent route over the network.
		if (isOwnRoutePath(projectUrl, route?.routePrefix ?? '/api/inth')) {
			return null;
		}
		if (!request) {
			return null;
		}
		const base = new URL(request.url).origin;
		return {
			backendURL: new URL(projectUrl, base).toString(),
			fetch: (options.fetch ?? globalThis.fetch) as unknown as FetchLike,
		};
	}
	return {
		backendURL: projectUrl,
		fetch: (options.fetch ?? globalThis.fetch) as unknown as FetchLike,
	};
};

const headerCountry = (request: Request | null): string | null =>
	request?.headers.get('x-vercel-ip-country') ??
	request?.headers.get('cf-ipcountry') ??
	null;

const buildTestingServerTransport = (
	provider: InthProviderOptions,
	mode: Extract<NonNullable<InthProviderOptions['mode']>, { type: 'testing' }>,
	options: InthServerOptions,
	request: Request | null,
	shared: boolean
): V2Transport => {
	assertNotProduction('@inth/angular/testing');
	const country =
		options.country ??
		provider.overrides?.country ??
		mode.country ??
		(shared ? null : headerCountry(request));
	const region =
		options.region ??
		provider.overrides?.region ??
		mode.region ??
		(shared ? null : request?.headers.get('x-vercel-ip-country-region'));
	const territory =
		mode.territory === undefined
			? territoryOf(country, region)
			: mode.territory;
	return createSessionTestingTransport({
		iab: mode.iab ?? isIABConfigured(provider.iab),
		now: mode.now,
		presentation: mode.presentation,
		purposes: mode.purposes,
		territory,
	});
};

const buildManifestServerTransport = (
	provider: InthProviderOptions,
	mode: Extract<NonNullable<InthProviderOptions['mode']>, { type: 'manifest' }>,
	options: InthServerOptions,
	request: Request | null,
	target: { backendURL: string; fetch: FetchLike },
	headers: Record<string, string>
): V2Transport => {
	const country =
		options.country ??
		provider.overrides?.country ??
		mode.inputs?.country ??
		headerCountry(request);
	const region =
		options.region ??
		provider.overrides?.region ??
		mode.inputs?.region ??
		request?.headers.get('x-vercel-ip-country-region');
	const territory =
		mode.territory === undefined
			? territoryOf(country, region)
			: mode.territory;
	const manifestOptions: Parameters<typeof createManifestTransport>[0] = {
		backendURL: target.backendURL,
		fetch: (mode.fetch as FetchLike | undefined) ?? target.fetch,
		headers: { ...mode.headers, ...headers },
		sdkPackage: '@inth/angular',
		territory,
	};
	return createManifestTransport(manifestOptions);
};

const buildServerTransport = function buildServerTransport(
	provider: InthProviderOptions,
	options: InthServerOptions,
	request: Request | null,
	shared: boolean
): V2Transport | null {
	if (
		provider.runtime ||
		provider.enabled === false ||
		provider.consentSource
	) {
		return null;
	}
	const { mode } = provider;
	if (mode?.type === 'testing') {
		return buildTestingServerTransport(
			provider,
			mode,
			options,
			request,
			shared
		);
	}
	if (shared) {
		return null;
	}
	const projectUrl = ɵresolveProjectUrl({
		mode: provider.mode,
		projectUrl: provider.projectUrl,
	});
	if (!projectUrl) {
		return null;
	}
	const target = resolveBackendTarget(projectUrl, options, request);
	if (!target) {
		return null;
	}
	const headers = buildUpstreamHeaders(request, options, shared);
	if (mode?.type === 'manifest') {
		return buildManifestServerTransport(
			provider,
			mode,
			options,
			request,
			target,
			headers
		);
	}
	return createV2Transport({
		backendURL: target.backendURL,
		fetch: target.fetch,
		headers,
		sdkPackage: '@inth/angular',
	});
};

const requestHostname = function requestHostname(
	request: Request | null,
	shared: boolean
): string | undefined {
	if (shared || !request?.url) {
		return undefined;
	}
	try {
		return new URL(request.url).hostname;
	} catch {
		return undefined;
	}
};

const buildServerPaintOptions = function buildServerPaintOptions(input: {
	firstPaintInput: ServerFirstPaintInput | undefined;
	now: number | undefined;
	options: InthServerOptions;
	provider: InthProviderOptions;
	request: Request | null;
	shared: boolean;
	transport: NonNullable<ReturnType<typeof buildServerTransport>>;
}): FirstPaintOptions {
	const {
		firstPaintInput,
		now,
		options,
		provider,
		request,
		shared,
		transport,
	} = input;
	const paintOptions: FirstPaintOptions = {
		headers: buildRequestHeaders(request, options, shared),
		language: options.language ?? provider.overrides?.language,
		rootDomainOf: registrableRootDomainOf,
		transport,
	};
	const hostname = requestHostname(request, shared);
	if (hostname !== undefined) {
		paintOptions.hostname = hostname;
	}
	if (firstPaintInput?.age !== undefined) {
		paintOptions.age = firstPaintInput.age;
	}
	paintOptions.consentCategories = declaredConsentCategories({
		consentCategories: [
			...(provider.consentCategories ?? []),
			...(firstPaintInput?.consentCategories ?? []),
		],
		networkBlocker: provider.networkBlocker,
		scripts: provider.scripts,
		vendors: provider.vendors,
	});
	if (provider.experiment) {
		paintOptions.experiment = provider.experiment;
	}
	if (now !== undefined) {
		paintOptions.now = now;
	}
	if (firstPaintInput?.property !== undefined) {
		paintOptions.property = firstPaintInput.property;
	}
	if (firstPaintInput?.registration) {
		paintOptions.registration = firstPaintInput.registration;
	}
	if (firstPaintInput?.state && !shared) {
		paintOptions.state = firstPaintInput.state;
	}
	if (provider.storageConfig) {
		paintOptions.storageConfig = provider.storageConfig;
	}
	return paintOptions;
};

const resolveServerFirstPaint = async function resolveServerFirstPaint(
	options: InthServerOptions,
	provider: InthProviderOptions,
	request: Request | null
): Promise<SessionFirstPaintBoot | null> {
	const shared = options.shared === true || request === null;
	const transport = buildServerTransport(provider, options, request, shared);
	if (!transport) {
		return null;
	}
	let firstPaintInput: ServerFirstPaintInput | undefined;
	try {
		firstPaintInput =
			typeof options.firstPaintInput === 'function'
				? await options.firstPaintInput(request)
				: options.firstPaintInput;
	} catch {
		// Never fail the render: proceed without caller inputs.
	}
	const now = shared ? undefined : Date.now();
	const resolvePaint = options.firstPaint ?? resolveFirstPaint;
	const paintOptions = buildServerPaintOptions({
		firstPaintInput,
		now,
		options,
		provider,
		request,
		shared,
		transport,
	});
	const paint = await withTimeout(
		resolvePaint(paintOptions),
		options.timeoutMs
	);
	return ɵtoFirstPaintBoot(paint, { now, shared });
};

/**
 * Resolves the visitor's policies first paint on the server via
 * `resolveFirstPaint()`, so the first HTML is authoritative: the banner is in
 * it for a visitor who owes a choice or notice, and absent for a returning
 * visitor who already answered.
 *
 * Add it to `app.config.server.ts`, next to `provideServerRendering()`.
 *
 * @example
 * ```ts
 * // app.config.server.ts
 * import { mergeApplicationConfig } from '@angular/core';
 * import { provideServerRendering, withRoutes } from '@angular/ssr';
 * import { provideInthServer } from '@inth/angular/ssr';
 *
 * export const config = mergeApplicationConfig(appConfig, {
 *   providers: [
 *     provideServerRendering(withRoutes(serverRoutes)),
 *     provideInthServer({ route: consentRoute }),
 *   ],
 * });
 * ```
 */
export const provideInthServer = function provideInthServer(
	options: InthServerOptions = {}
): EnvironmentProviders {
	return makeEnvironmentProviders([
		{
			provide: ɵINTH_SERVER_STATE_GATE,
			useFactory: () => new ɵServerStateGate(),
		},
		provideAppInitializer(async () => {
			const provider = inject(INTH_OPTIONS);
			const gate = inject(ɵINTH_SERVER_STATE_GATE);
			if (provider.runtime || provider.enabled === false) {
				gate.open();
				return;
			}
			const request = inject(REQUEST, { optional: true });
			const transferState = inject(TransferState);
			const document = inject(DOCUMENT);
			const nonce = provider.nonce ?? inject(CSP_NONCE, { optional: true });
			let boot: SessionFirstPaintBoot | null = null;
			try {
				boot = await resolveServerFirstPaint(options, provider, request);
				if (boot) {
					transferState.set(ɵINTH_SERVER_STATE, boot);
				}
			} catch {
				// Never fail the render; the browser resolves after hydration.
			} finally {
				gate.open();
			}
			if (
				boot &&
				(provider.scripts?.length || provider.remoteScripts === true)
			) {
				await startScriptsOnServer(document, provider, boot, nonce);
			}
		}),
		{
			multi: true,
			provide: BEFORE_APP_SERIALIZED,
			useFactory: () => {
				const document = inject(DOCUMENT);
				const nonce =
					inject(INTH_OPTIONS).nonce ?? inject(CSP_NONCE, { optional: true });
				return () => addEarlyTapScript(document, nonce);
			},
		},
	]);
};
