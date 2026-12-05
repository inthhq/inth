/**
 * SvelteKit `handle` hook that holds the consent config and reads the
 * request's consent context once.
 */
import { building } from '$app/env';
import type { ConsentRequestHeaderInputs } from '@inth/sdk/schema/types';
import type { V3Manifest } from '@inth/sdk/schema/v3';
import {
	normalizeRoutePrefix,
	readRequestConsent,
	writeConsentInputHeaders,
} from '@inth/sdk/server';
import { declaredConsentCategories } from '@inth/sdk/session';
import userConfig from '@inth/svelte/user-config';
import type { RequestEvent } from '@sveltejs/kit';

import type { ConsentConfig } from '../config';
import type { ConsentManagerOptions } from '../manager-options.model';
import { injectModulePreloads } from './inject-module-preloads';
import {
	injectSurfaceStyles,
	nonceEarlyTapScript,
} from './inject-surface-styles';
import type {
	ConsentRequestOptions,
	InthLocals,
	KitMode,
} from './kit-locals.model';
import {
	createServerStartInjector,
	loadServerScriptStart,
} from './load-server-script-start';

/**
 * The categories the site uses, declared as `InthProvider` declares them.
 * Pass the same `scripts`, `vendors`, `networkBlocker` and
 * `consentCategories` the provider gets, so `loadConsent`'s first paint
 * offers the same choices as the browser. Without any of them the server
 * does not know the site's categories: the browser then narrows the banner
 * after hydration, and choices tapped before it are dropped.
 */
export type ConsentDeclarations = Pick<
	ConsentManagerOptions,
	'consentCategories' | 'networkBlocker' | 'scripts' | 'vendors'
>;

export interface InthHandleOptions
	extends ConsentRequestOptions, ConsentDeclarations {
	/**
	 * Shared consent config to use instead of `inth.config.ts` (found
	 * automatically by `consentManifest()`).
	 */
	config?: ConsentConfig;
	/**
	 * The Inth backend. Defaults to the URL `consentManifest()` read from
	 * `PUBLIC_INTH_PROJECT_URL`. Required unless `mode` is `testing()`.
	 */
	projectUrl?: string;
	/**
	 * How the visitor is resolved. Plain data; `InthProvider` loads the code
	 * it needs in the browser only when it runs.
	 *
	 * - Omitted, or `manifest()` from `@inth/svelte/kit`: resolve from the
	 *   schema-3 consent manifest and `/v1/consent/wording`, falling back to
	 *   `/v1/consent/init`.
	 * - `hosted()` from `@inth/svelte/kit`: ask the backend's `/v1/consent/init`
	 *   for every visitor.
	 * - `testing()` from `@inth/svelte/testing`: the server resolves nothing,
	 *   and the browser resolves default policies in memory with no network;
	 *   throws in production builds.
	 *
	 * @default manifest()
	 */
	mode?: KitMode;
	/**
	 * Where `createConsentRoute()` is mounted, such as `/api/inth` for
	 * `src/routes/api/inth/[...path]/+server.ts`.
	 */
	routePrefix?: string;
	/**
	 * Send the browser's consent writes through the consent route at
	 * `routePrefix`, so the browser talks only to this origin. Requires
	 * `routePrefix`.
	 *
	 * @default false
	 */
	proxy?: boolean;
	/**
	 * A schema-3 manifest to resolve with instead of the one `consentManifest()`
	 * downloaded.
	 */
	snapshot?: V3Manifest;
}

/**
 * The `handle` hook signature, assignable to SvelteKit's `Handle` in both
 * Kit 2 and Kit 3.
 */
export type InthHandle = (input: {
	event: RequestEvent;
	resolve: (
		event: RequestEvent,
		options?: {
			transformPageChunk?: (input: {
				done: boolean;
				html: string;
			}) => string | undefined;
		}
	) => Response | Promise<Response>;
}) => Promise<Response>;

const normalizeRequestHeaders = function normalizeRequestHeaders(
	headers: Headers,
	inputs: ConsentRequestHeaderInputs
): void {
	try {
		writeConsentInputHeaders(headers, inputs);
	} catch {
		// Immutable headers — locals still carry the normalized inputs.
	}
};

const isSerializableMode = (value: unknown): value is KitMode =>
	typeof value === 'object' &&
	value !== null &&
	'type' in value &&
	((value as { type: unknown }).type === 'hosted' ||
		(value as { type: unknown }).type === 'manifest' ||
		(value as { type: unknown }).type === 'testing');

const resolveHandleRouting = (
	options: InthHandleOptions,
	config: ConsentConfig | undefined
) => {
	const rawRoutePrefix = options.routePrefix ?? config?.routePrefix;
	const routePrefix =
		rawRoutePrefix === undefined
			? undefined
			: normalizeRoutePrefix('@inth/svelte', rawRoutePrefix);
	const rawProjectUrl = options.projectUrl ?? config?.projectUrl;
	const projectUrlIsRoute =
		routePrefix !== undefined &&
		rawProjectUrl?.replace(/\/+$/u, '') === routePrefix;
	const proxy = Boolean(options.proxy ?? config?.proxy ?? projectUrlIsRoute);
	if (proxy && routePrefix === undefined) {
		throw new TypeError('@inth/svelte: `proxy: true` requires `routePrefix`.');
	}
	const rawMode = options.mode ?? config?.mode;
	if (rawMode !== undefined && !isSerializableMode(rawMode)) {
		throw new TypeError(
			'@inth/svelte: `inthHandle({ mode })` expects hosted(), manifest() or testing().'
		);
	}
	return {
		// Default to a plain manifest descriptor so `loadConsent` and
		// `createConsentRoute` select `builtSnapshot` only after verifying it
		// matches the effective runtime backend URL.
		mode: rawMode ?? { type: 'manifest' as const },
		projectUrl: projectUrlIsRoute ? undefined : rawProjectUrl,
		proxy,
		routePrefix,
	};
};

const resolveHandleCategories = (
	options: InthHandleOptions,
	config: ConsentConfig | undefined
) => {
	const hasKnownScope =
		config !== undefined ||
		options.consentCategories !== undefined ||
		options.networkBlocker !== undefined ||
		options.scripts !== undefined ||
		options.vendors !== undefined;
	if (!hasKnownScope) {
		return undefined;
	}
	return declaredConsentCategories({
		consentCategories: options.consentCategories ?? config?.consentCategories,
		networkBlocker:
			options.networkBlocker === undefined
				? config?.networkBlocker
				: options.networkBlocker,
		scripts: options.scripts ?? config?.scripts,
		vendors: options.vendors ?? config?.vendors,
	});
};

const resolveHandleStorageConfig = (
	options: InthHandleOptions,
	config: ConsentConfig | undefined
): InthHandleOptions['storageConfig'] => {
	if (options.storageConfig !== undefined) {
		return options.storageConfig;
	}
	const persistenceStorage =
		!config?.consentSource && typeof config?.persistence === 'object'
			? config.persistence.storageConfig
			: undefined;
	return persistenceStorage ?? config?.storageConfig;
};

const readSharedConfig = (
	explicit: ConsentConfig | undefined
): ConsentConfig | undefined => {
	if (explicit !== undefined) {
		return explicit;
	}
	try {
		return userConfig;
	} catch {
		return undefined;
	}
};

/**
 * Creates the Inth SvelteKit handle.
 *
 * @returns A `handle` hook that populates `event.locals.inth`.
 * @throws {TypeError} When `mode` is not a serializable mode, `routePrefix` is
 * `/` or not a path, or `proxy` is set without `routePrefix`.
 */
export const inthHandle = function inthHandle(
	options: InthHandleOptions = {}
): InthHandle {
	// Validate against the effective config (including discovered inth.config.*).
	resolveHandleRouting(options, readSharedConfig(options.config));

	const resolveRuntimeOptions = () => {
		const config = readSharedConfig(options.config);
		const routing = resolveHandleRouting(options, config);
		return {
			...routing,
			consentCategories: resolveHandleCategories(options, config),
			cookieName: options.cookieName ?? config?.cookieName,
			country: options.country ?? config?.country,
			language: options.language ?? config?.language,
			region: options.region ?? config?.region,
			snapshot: options.snapshot ?? config?.snapshot,
			storageConfig: resolveHandleStorageConfig(options, config),
		};
	};

	return async ({ event, resolve }) => {
		const resolved = resolveRuntimeOptions();
		const { headers } = event.request;
		const { inputs } = readRequestConsent({
			adapter: '@inth/svelte',
			overrides: {
				country: resolved.country,
				language: resolved.language,
				region: resolved.region,
			},
			request: { headers, url: event.url },
			shared: building,
			storage: resolved.cookieName
				? { storageKey: resolved.cookieName }
				: undefined,
		});
		if (!building) {
			normalizeRequestHeaders(headers, inputs);
		}

		const locals: InthLocals = { inputs, mode: resolved.mode };
		if (resolved.projectUrl !== undefined) {
			locals.projectUrl = resolved.projectUrl;
		}
		if (resolved.routePrefix !== undefined) {
			locals.routePrefix = resolved.routePrefix;
		}
		if (resolved.proxy) {
			locals.proxy = true;
		}
		if (resolved.snapshot !== undefined) {
			locals.snapshot = resolved.snapshot;
		}
		if (resolved.cookieName !== undefined) {
			locals.cookieName = resolved.cookieName;
		}
		if (resolved.storageConfig !== undefined) {
			locals.storageConfig = resolved.storageConfig;
		}
		if (resolved.consentCategories !== undefined) {
			locals.consentCategories = resolved.consentCategories;
		}
		if (building) {
			locals.shared = true;
		}
		(event.locals as { inth?: InthLocals }).inth = locals;

		const injectServerStart = building
			? undefined
			: (await loadServerScriptStart(),
				createServerStartInjector(event.locals));

		return await resolve(event, {
			transformPageChunk: ({ done, html }) => {
				const page = injectModulePreloads(
					nonceEarlyTapScript(injectSurfaceStyles(html))
				);
				return injectServerStart ? injectServerStart(page, done) : page;
			},
		});
	};
};
