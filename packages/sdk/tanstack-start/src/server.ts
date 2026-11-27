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
	KernelOverrides,
	KernelUser,
	ServerExperiment,
} from '@inth/sdk/engine';
import {
	projectUrl as generatedProjectUrl,
	snapshot as generatedSnapshot,
} from '@inth/sdk/generated';
import type { ConsentMode, HostedMode, ManifestMode } from '@inth/sdk/modes';
import type { TestingMode } from './testing';
import type { ConsentManifest } from '@inth/sdk/schema/types';
import {
	normalizeRoutePrefix,
	resolveRequestConsent,
	resolveServerMode,
} from '@inth/sdk/server';
import type {
	FirstPaintInput,
	FirstPaintResolver,
	ManifestCache,
} from '@inth/sdk/server';
import {
	firstPaintForRequest,
	firstPaintPayload,
	readCookie,
	readVerifiedState,
	resolveFirstPaint,
} from '@inth/sdk/session';
import type { FirstPaintPayload } from '@inth/sdk/session';

import {
	readConsentInputs,
	rememberVisitorRender,
} from './consent-request/consent-request-inputs.model';
import { handledRequestFor } from './consent-request/handled-request-for';
import { isPrerendering } from './consent-request/is-prerendering';

type Awaitable<Value> = Promise<Value> | Value;

export {
	firstPaintForRequest,
	firstPaintPayload,
	readCookie,
	readVerifiedState,
	resolveFirstPaint,
};
export type {
	FirstPaint,
	FirstPaintOptions,
	FirstPaintPayload,
	FirstPaintResult,
	FirstPaintSurfaceData,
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

/** Options for {@link resolveConsent}. */
export interface ResolveConsentOptions extends ConsentRequestOptions {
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
	options: ResolveConsentOptions
): string | undefined {
	return options.routePrefix === undefined
		? undefined
		: normalizeRoutePrefix('@inth/tanstack-start', options.routePrefix);
};

const assertRemovedServerOptions = function assertRemovedServerOptions(
	options: ResolveConsentOptions
): void {
	const raw = options as Record<string, unknown>;
	if (raw.userConsent !== undefined) {
		throw new Error(
			'@inth/tanstack-start/server: `userConsent` has been removed. Use `readVerifiedState()` + `resolveFirstPaint()` (`firstPaintInput.state`) from "@inth/sdk/session" on the server, and `user: { externalId, identityToken }` on the client.'
		);
	}
	if (raw.prefetch !== undefined) {
		throw new Error(
			'@inth/tanstack-start/server: `prefetch` has been removed. The policies session reads `/v1/consent/init` directly, or use `resolveFirstPaint()` / `firstPaintForRequest()` from "@inth/sdk/session" for server first paint.'
		);
	}
};

const resolveConsentState = async function resolveConsentState(
	options: ResolveConsentOptions
): Promise<ConsentState> {
	assertRemovedServerOptions(options);
	const routePrefix = readRoutePrefix(options);
	const server = resolveServerMode({
		adapter: '@inth/tanstack-start',
		buildSnapshot: 'snapshot' in options ? options.snapshot : generatedSnapshot,
		mode: options.mode as ConsentMode | undefined,
		projectUrl: options.projectUrl ?? generatedProjectUrl,
		proxy: options.proxy,
		routePrefix,
	});
	const client: ConsentClientConfig = {};
	if (server.browser.projectUrl !== undefined) {
		client.projectUrl = server.browser.projectUrl;
	}
	if (options.mode !== undefined) {
		client.mode = options.mode as ServerConsentMode;
	}
	if (routePrefix !== undefined) {
		client.routePrefix = routePrefix;
	}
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
		firstPaintInput: options.firstPaintInput,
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
		storage: options.cookieName
			? { storageKey: options.cookieName }
			: undefined,
		timeoutMs: options.timeoutMs,
		trustForwardedHeaders: options.trustForwardedHeaders,
		user: options.user,
		waitUntil: options.onBackgroundRevalidate,
	});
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
	readRoutePrefix(options);
	return () => resolveConsent(options);
};
