/**
 * `@inth/nextjs/server` server-only helpers for the policies consent session.
 *
 * `resolveConsent()` reads the incoming Next.js request (cookies + headers
 * via `next/headers`) and resolves first paint through `firstPaintForRequest`
 * so server-rendered HTML and client hydration agree with zero banner flash.
 */
import type { ServerExperiment, StorageConfig } from '@inth/sdk/engine';
import { resolveRequestConsent } from '@inth/sdk/server';
import type { FirstPaintInput, FirstPaintResolver } from '@inth/sdk/server';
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
import * as React from 'react';

import { createManifestFetchInit } from './api';
import type { ConsentState } from './consent-client-options.model';
import type { ConsentSourceOptions } from './resolve-consent-source';
import { resolveConsentSource } from './resolve-consent-source';

type Awaitable<Value> = Promise<Value> | Value;

export {
	firstPaintForRequest,
	firstPaintHas,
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
	HasTarget,
	InstantOutcomes,
	ReadVerifiedStateOptions,
	VerifiedState,
} from '@inth/sdk/session';

/** Request context the server helpers read from. */
export interface NextRequestContext {
	cookies: () => Awaitable<{ toString: () => string }>;
	headers: () => Awaitable<Headers>;
}

interface NextRequestFacts {
	headers: Headers;
	cookie: string;
}

const memoize: <Read extends () => Promise<NextRequestFacts>>(
	read: Read
) => Read =
	(React as { cache?: <Read>(read: Read) => Read }).cache ?? ((read) => read);

const readAppRouterRequest = memoize(async (): Promise<NextRequestFacts> => {
	const [nextHeaders, nextServer] = await Promise.all([
		import('next/headers.js'),
		import('next/server.js'),
	]);
	await nextServer.connection?.();
	const headers = (await nextHeaders.headers()) as Headers;
	const cookie =
		headers.get('cookie') ?? (await nextHeaders.cookies()).toString();
	return { cookie, headers };
});

const readRequestContext = async function readRequestContext(
	request: NextRequestContext
): Promise<NextRequestFacts> {
	const headers = await request.headers();
	const cookie = headers.get('cookie') ?? (await request.cookies()).toString();
	return { cookie, headers };
};

/** How the request is read. */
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
	/** Request context adapter. Defaults to `next/headers`. */
	request?: NextRequestContext;
}

export type { ConsentState } from './consent-client-options.model';
export type { ConsentConfig } from './config';
export { defineConsentConfig } from './config';

export interface ResolveConsentOptions
	extends ConsentRequestOptions, ConsentSourceOptions {
	/**
	 * Custom first-paint resolver. Defaults to `firstPaintForRequest` from
	 * `@inth/sdk/session`.
	 */
	firstPaint?: FirstPaintResolver;
	/**
	 * Visitor inputs for first paint: `age`, `registration`, and verified
	 * `state` from `readVerifiedState()`.
	 */
	firstPaintInput?: FirstPaintInput;
	/** Override fetch. */
	fetch?: typeof globalThis.fetch;
	/** Request headers to forward onto the backend call. */
	forwardHeaders?: string[];
	/**
	 * Resolve a relative backend URL against `forwarded` / `x-forwarded-*`
	 * headers instead of `host`.
	 * @default false
	 */
	trustForwardedHeaders?: boolean;
	/** Called when the backend request fails or times out. */
	onError?: (error: unknown) => void;
	/** Longest the render waits for the visitor's policy, in ms. @default 500 */
	timeoutMs?: number | false;
	/** Banner experiment arm resolved on the server. */
	experiment?: ServerExperiment;
	/** Signed-in user identity (externalId, identityProvider). */
	user?: {
		readonly externalId: string;
		readonly externalIdType?: string;
		readonly identityProvider?: string;
	};
	/** Keeps background work alive past the response (`after` from `next/server`). */
	waitUntil?: (task: Promise<void>) => void;
}

const isProduction = function isProduction(): boolean {
	const nodeEnv = (globalThis as { process?: { env?: { NODE_ENV?: string } } })
		.process?.env?.NODE_ENV;
	return nodeEnv === 'production';
};

const reportPrefetchError = function reportPrefetchError(
	options: ResolveConsentOptions,
	error: unknown,
	url: string | undefined
): void {
	if (options.onError) {
		options.onError(error);
		return;
	}
	if (isProduction()) {
		return;
	}
	const message = error instanceof Error ? error.message : String(error);
	console.warn(
		`[inth] resolveConsent: request to ${url ?? 'the backend'} failed (${message}); rendering with the request-only state and letting the client retry.`
	);
};

const firstPaintInputFor = (
	source: ReturnType<typeof resolveConsentSource>,
	options: ResolveConsentOptions
): FirstPaintInput | undefined => {
	const hasKnownScope =
		source.config !== undefined ||
		options.firstPaintInput?.consentCategories !== undefined;
	if (!hasKnownScope) {
		return options.firstPaintInput;
	}
	const declaredCategories = declaredConsentCategories({
		consentCategories: [
			...(source.config?.options?.consentCategories ?? []),
			...(options.firstPaintInput?.consentCategories ?? []),
		],
		networkBlocker: source.config?.networkBlocker,
		scripts: source.config?.scripts,
		vendors: source.config?.vendors,
	});
	return {
		...options.firstPaintInput,
		consentCategories: declaredCategories,
	};
};

export const resolveConsent = async function resolveConsent(
	options: ResolveConsentOptions = {}
): Promise<ConsentState> {
	assertRemovedOptionsAbsent(options, '@inth/nextjs/server');
	const source = resolveConsentSource(options);
	const facts = options.request
		? await readRequestContext(options.request)
		: await readAppRouterRequest();
	const configStorage =
		(typeof source.config?.persistence === 'object'
			? source.config.persistence.storageConfig
			: undefined) ?? source.config?.options?.storageConfig;
	const baseStorage = options.storageConfig ?? configStorage;
	let storage = baseStorage;
	if (options.cookieName) {
		storage = { ...baseStorage, storageKey: options.cookieName };
	}
	const firstPaintInput = firstPaintInputFor(source, options);
	const raw = await resolveRequestConsent({
		...source.server.consent,
		adapter: '@inth/nextjs',
		experiment: options.experiment,
		fetch: options.fetch,
		firstPaint: options.firstPaint ?? firstPaintForRequest,
		firstPaintInput,
		forwardHeaders: options.forwardHeaders,
		manifestFetchInit: { next: createManifestFetchInit().next } as Omit<
			RequestInit,
			'headers' | 'method'
		>,
		now: options.now,
		onError: (error, url) => reportPrefetchError(options, error, url),
		overrides: { country: options.country, language: options.language },
		ownRoutes: source.routePrefix ? [source.routePrefix] : [],
		request: facts,
		storage,
		timeoutMs: options.timeoutMs,
		trustForwardedHeaders: options.trustForwardedHeaders,
		user: options.user,
		waitUntil: options.waitUntil,
	});
	const result: ConsentState = {};
	if (raw.initialFirstPaint !== undefined) {
		result.initialFirstPaint = raw.initialFirstPaint;
	}
	if (raw.initialOverrides !== undefined) {
		result.initialOverrides = raw.initialOverrides;
	}
	if (raw.now !== undefined) {
		result.now = raw.now;
	}
	if (raw.initialUser !== undefined) {
		result.initialUser = raw.initialUser;
	}
	if (raw.experiment !== undefined) {
		result.experiment = raw.experiment;
	}
	return result;
};
