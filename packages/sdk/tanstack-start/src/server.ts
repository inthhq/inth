/**
 * `@inth/tanstack-start/server` server-only helpers for the policies consent
 * session.
 *
 * Reads the incoming request (cookies + headers via `getRequest()` from
 * `@tanstack/react-start/server`) and resolves first paint through
 * `firstPaintForRequest()` so server HTML and hydrated client state agree
 * with no banner flash.
 */

import type {
	AllConsentNames,
	KernelOverrides,
	KernelUser,
	ServerExperiment,
	StorageConfig,
} from '@inth/sdk/engine';
import {
	projectUrl as generatedProjectUrl,
	snapshot as generatedSnapshot,
} from '@inth/sdk/generated';
import type { ConsentMode, HostedMode, ManifestMode } from '@inth/sdk/modes';
import type { ConsentManifest } from '@inth/sdk/schema/types';
import {
	normalizeRoutePrefix,
	resolveRequestConsent,
	resolveServerMode,
	snapshotMatchesProjectUrl,
} from '@inth/sdk/server';
import type {
	FirstPaintInput,
	FirstPaintResolver,
	ManifestCache,
} from '@inth/sdk/server';
import {
	assertRemovedOptionsAbsent,
	declaredConsentCategories,
	firstPaintForRequest,
	firstPaintHas,
	firstPaintPayload,
	readCookie,
	readVerifiedState,
	resolveFirstPaint,
} from '@inth/sdk/session';
import type { FirstPaintPayload } from '@inth/sdk/session';
import userConfig from '@inth/tanstack-start/user-config';

import type { ConsentConfig } from './config';
import {
	readConsentInputs,
	rememberVisitorRender,
} from './consent-request/consent-request-inputs.model';
import { handledRequestFor } from './consent-request/handled-request-for';
import { isPrerendering } from './consent-request/is-prerendering';
import type { InthProviderProps } from './inth-provider-options.model';
import type { TestingMode } from './testing';

type Awaitable<Value> = Promise<Value> | Value;

export {
	firstPaintForRequest,
	firstPaintHas,
	firstPaintPayload,
	readCookie,
	readVerifiedState,
	resolveFirstPaint,
};
export type { ConsentConfig } from './config';
export type {
	FirstPaint,
	FirstPaintOptions,
	FirstPaintPayload,
	FirstPaintResult,
	FirstPaintSurfaceData,
	HasTarget,
	InstantOutcomes,
	ReadVerifiedStateOptions,
	VerifiedState,
} from '@inth/sdk/session';
export type { ManifestCache } from '@inth/sdk/server';

/** Where the helpers read the current request from. */
export type ConsentRequestSource = Request | (() => Awaitable<Request>);

const readCurrentRequest = async function readCurrentRequest(
	source: ConsentRequestSource | undefined
): Promise<Request> {
	if (source instanceof Request) {
		return source;
	}
	if (source) {
		return await source();
	}
	const { getRequest } = await import('@tanstack/react-start/server');
	return getRequest();
};

export interface ConsentRequestOptions {
	/** Request clock reused for record validation and hydration. */
	now?: number;
	/** Cookie name holding persisted consent. */
	cookieName?: string;
	/** Cookie storage config (`crossSubdomain` / `defaultDomain`) matching the browser. */
	storageConfig?: StorageConfig;
	/** Override the auto-detected country from request headers. */
	country?: string;
	/** Override the auto-detected language. */
	language?: string;
	/** The request to read, or a function that returns it. */
	request?: ConsentRequestSource;
}

/** Serializable testing mode without function fields (for Start server functions). */
export type SerializableTestingMode = Omit<TestingMode, 'now'>;

/** Modes safe to return from a TanStack Start server function. */
export type ServerConsentMode =
	| HostedMode
	| ManifestMode
	| SerializableTestingMode;

/** Where the browser sends consent requests. */
export interface ConsentClientConfig {
	/** Backend URL the browser talks to (or routePrefix when proxy is on). */
	projectUrl?: string;
	/** The mode, as serializable data. */
	mode?: ServerConsentMode;
	/** Where the consent route is mounted, such as `/api/inth`. */
	routePrefix?: string;
}

/**
 * The visitor's resolved policies consent state: serializable first paint,
 * request overrides, clock, and client connection config.
 */
export interface ConsentState extends ConsentClientConfig {
	/** Server-resolved first paint from `firstPaintForRequest()` / `resolveFirstPaint()`. */
	initialFirstPaint?: FirstPaintPayload;
	/** Request geo/language overrides resolved on the server. */
	initialOverrides?: KernelOverrides;
	/** Request clock (ms), used by server script start. */
	now?: number;
	/** Signed-in user identity (externalId, identityProvider). */
	initialUser?: KernelUser;
	/** Server-resolved experiment arm, if any. */
	experiment?: ServerExperiment;
}

/**
 * The categories the site uses, declared as `InthProvider` declares them.
 * Pass the same `scripts`, `vendors` and `networkBlocker` the provider gets,
 * and the categories in its `options.consentCategories`, so the server's
 * first paint offers the same choices as the browser. Without any of them
 * the server does not know the site's categories: the browser then narrows
 * the banner after hydration, and choices tapped before it are dropped.
 */
export interface ConsentDeclarations {
	/** Categories the site uses beyond its scripts, vendors and network rules. */
	consentCategories?: readonly AllConsentNames[];
	/** The provider's `scripts`. Only their categories are read. */
	scripts?: InthProviderProps['scripts'];
	/** The provider's `vendors`. Only their categories are read. */
	vendors?: InthProviderProps['vendors'];
	/** The provider's `networkBlocker`. Only its rules' categories are read. */
	networkBlocker?: InthProviderProps['networkBlocker'];
}

/** Options for {@link resolveConsent}. */
export interface ResolveConsentOptions
	extends ConsentRequestOptions, ConsentDeclarations {
	/**
	 * Shared consent config to use instead of `inth.config.ts` (found
	 * automatically by `consentManifest()`).
	 */
	config?: ConsentConfig;
	/** Custom first-paint resolver. Defaults to `firstPaintForRequest`. */
	firstPaint?: FirstPaintResolver;
	/** Visitor inputs for first paint (`age`, `registration`, verified `state`). */
	firstPaintInput?: FirstPaintInput;
	/** How the visitor's policy is resolved. */
	mode?: ServerConsentMode | ConsentMode;
	/** Backend base URL of your Inth project. */
	projectUrl?: string;
	/** Inline manifest snapshot. */
	snapshot?: ConsentManifest | undefined;
	/** Fetch implementation override. */
	fetch?: typeof globalThis.fetch;
	/** Request headers to forward upstream. */
	forwardHeaders?: string[];
	/** Cookie names to forward on manifest fetch. */
	cookieNames?: readonly string[];
	/** Trust `x-forwarded-host` and `x-forwarded-proto` behind a trusted proxy. */
	trustForwardedHeaders?: boolean;
	/** Manifest cache override. */
	cache?: ManifestCache;
	/** Receives background work that outlives this request. */
	onBackgroundRevalidate?: (revalidation: Promise<void>) => void;
	/** Longest the render waits for the policy, in ms. @default 500 */
	timeoutMs?: number | false;
	/** Signed-in user identity. */
	user?: {
		readonly externalId: string;
		readonly externalIdType?: string;
		readonly identityProvider?: string;
	};
	/** Banner experiment arm resolved on the server. */
	experiment?: ServerExperiment;
	/** Where `createConsentRoute()` is mounted, such as `/api/inth`. */
	routePrefix?: string;
	/** Whether `routePrefix` proxies writes too. @default false */
	proxy?: boolean;
	/** Whether this HTML is shared across visitors (prerendered/cached). */
	shared?: boolean;
	/** Called when the backend request fails or times out. */
	onError?: (error: unknown) => void;
}

const readRoutePrefix = function readRoutePrefix(
	options: ResolveConsentOptions,
	config?: ConsentConfig
): string | undefined {
	const raw = options.routePrefix ?? config?.routePrefix;
	return raw === undefined
		? undefined
		: normalizeRoutePrefix('@inth/tanstack-start', raw);
};

const DECLARATION_KEYS = [
	'consentCategories',
	'networkBlocker',
	'scripts',
	'vendors',
] as const satisfies readonly (keyof ConsentDeclarations)[];

/**
 * `firstPaintInput` with the categories the options and shared config declare.
 * When neither declares anything and no shared config is present, leaves the
 * site's categories unknown.
 */
const firstPaintInputFor = function firstPaintInputFor(
	options: ResolveConsentOptions,
	config: ConsentConfig | undefined
): FirstPaintInput | undefined {
	const { firstPaintInput } = options;
	const hasKnownScope =
		config !== undefined ||
		DECLARATION_KEYS.some((key) => options[key] !== undefined);
	if (!hasKnownScope) {
		return firstPaintInput;
	}
	const configuredCategories =
		options.consentCategories ?? config?.options?.consentCategories;
	return {
		...firstPaintInput,
		consentCategories: declaredConsentCategories({
			consentCategories: [
				...(configuredCategories ?? []),
				...(firstPaintInput?.consentCategories ?? []),
			],
			networkBlocker:
				options.networkBlocker === undefined
					? config?.networkBlocker
					: options.networkBlocker,
			scripts: options.scripts ?? config?.scripts,
			vendors: options.vendors ?? config?.vendors,
		}),
	};
};

const resolveStorageConfig = (
	options: ResolveConsentOptions,
	config: ConsentConfig | undefined
): StorageConfig | undefined => {
	const configStorage =
		(!config?.options?.consentSource && typeof config?.persistence === 'object'
			? config.persistence.storageConfig
			: undefined) ?? config?.options?.storageConfig;
	const base = options.storageConfig ?? configStorage;
	return options.cookieName
		? { ...base, storageKey: options.cookieName }
		: base;
};

const clientConfigOf = (
	projectUrl: string | undefined,
	mode: ResolveConsentOptions['mode'],
	routePrefix: string | undefined
): ConsentClientConfig => {
	const client: ConsentClientConfig = {};
	if (projectUrl !== undefined) {
		client.projectUrl = projectUrl;
	}
	if (mode !== undefined) {
		client.mode = mode as ServerConsentMode;
	}
	if (routePrefix !== undefined) {
		client.routePrefix = routePrefix;
	}
	return client;
};

const toConsentState = (
	client: ConsentClientConfig,
	raw: Awaited<ReturnType<typeof resolveRequestConsent>>
): ConsentState => {
	const state: ConsentState = { ...client };
	if (raw.initialFirstPaint !== undefined) {
		state.initialFirstPaint = raw.initialFirstPaint;
	}
	if (raw.initialOverrides !== undefined) {
		state.initialOverrides = raw.initialOverrides;
	}
	if (raw.now !== undefined) {
		state.now = raw.now;
	}
	if (raw.initialUser !== undefined) {
		state.initialUser = raw.initialUser;
	}
	if (raw.experiment !== undefined) {
		state.experiment = raw.experiment;
	}
	return state;
};

const resolveConsentServerMode = (
	options: ResolveConsentOptions,
	config: ConsentConfig | undefined,
	routePrefix: string | undefined
) => {
	const mode = options.mode ?? (config?.mode as ResolveConsentOptions['mode']);
	const modeProjectUrl =
		mode && typeof mode === 'object' && 'projectUrl' in mode
			? (mode as { projectUrl?: string }).projectUrl
			: undefined;
	const configProjectUrlIsRoute =
		routePrefix !== undefined &&
		config?.projectUrl?.replace(/\/+$/u, '') === routePrefix;
	const safeConfigProjectUrl = configProjectUrlIsRoute
		? undefined
		: config?.projectUrl;
	const explicitProjectUrl =
		options.projectUrl ?? modeProjectUrl ?? safeConfigProjectUrl;
	const fallbackSnapshot = snapshotMatchesProjectUrl(
		explicitProjectUrl,
		generatedProjectUrl,
		routePrefix
	)
		? generatedSnapshot
		: undefined;
	return {
		mode,
		server: resolveServerMode({
			adapter: '@inth/tanstack-start',
			buildSnapshot:
				'snapshot' in options ? options.snapshot : fallbackSnapshot,
			mode: mode as ConsentMode | undefined,
			projectUrl: explicitProjectUrl ?? generatedProjectUrl,
			proxy:
				options.proxy ??
				config?.proxy ??
				(configProjectUrlIsRoute || undefined),
			routePrefix,
		}),
	};
};

const resolveConsentState = async function resolveConsentState(
	options: ResolveConsentOptions
): Promise<ConsentState> {
	assertRemovedOptionsAbsent(options, '@inth/tanstack-start/server');
	const config = options.config ?? userConfig;
	const routePrefix = readRoutePrefix(options, config);
	const { mode, server } = resolveConsentServerMode(
		options,
		config,
		routePrefix
	);
	const client = clientConfigOf(server.browser.projectUrl, mode, routePrefix);
	const request = await readCurrentRequest(options.request);
	const handled = await handledRequestFor(request);
	const shared = options.shared ?? isPrerendering();
	if (!shared) {
		rememberVisitorRender(handled);
	}
	const raw = await resolveRequestConsent({
		...server.consent,
		adapter: '@inth/tanstack-start',
		cache: options.cache,
		cookieNames: options.cookieNames,
		experiment: options.experiment,
		fetch: options.fetch,
		firstPaint: options.firstPaint ?? firstPaintForRequest,
		firstPaintInput: firstPaintInputFor(options, config),
		forwardHeaders: options.forwardHeaders,
		now: options.now,
		onError: options.onError,
		overrides: { country: options.country, language: options.language },
		request: {
			headers: request.headers,
			inputs: readConsentInputs(handled),
			url: request.url,
		},
		shared,
		storage: resolveStorageConfig(options, config),
		timeoutMs: options.timeoutMs,
		trustForwardedHeaders: options.trustForwardedHeaders,
		user: options.user,
		waitUntil: options.onBackgroundRevalidate,
	});
	return toConsentState(client, raw);
};

/**
 * Resolves the visitor's policies consent state from the current TanStack
 * Start request via `firstPaintForRequest()`.
 */
export const resolveConsent = async function resolveConsent(
	options: ResolveConsentOptions = {}
): Promise<ConsentState> {
	return await resolveConsentState(options);
};

export { consentLoaderOptions } from './consent-loader-options';

/** Builds the handler for the consent state server function. */
export const createConsentStateHandler = function createConsentStateHandler(
	options: ResolveConsentOptions = {}
): () => Promise<ConsentState> {
	readRoutePrefix(options, options.config ?? userConfig);
	return () => resolveConsent(options);
};
