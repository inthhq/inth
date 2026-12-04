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
import type { RequestEvent } from '@sveltejs/kit';

import type { ConsentManagerOptions } from '../manager-options.model';
import { manifest } from '../transports/manifest';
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
	const routePrefix =
		options.routePrefix === undefined
			? undefined
			: normalizeRoutePrefix('@inth/svelte', options.routePrefix);
	const projectUrlIsRoute =
		routePrefix !== undefined &&
		options.projectUrl?.replace(/\/+$/u, '') === routePrefix;
	const proxy = options.proxy || projectUrlIsRoute;
	if (proxy && routePrefix === undefined) {
		throw new TypeError('@inth/svelte: `proxy: true` requires `routePrefix`.');
	}
	const projectUrl = projectUrlIsRoute ? undefined : options.projectUrl;
	if (options.mode !== undefined && !isSerializableMode(options.mode)) {
		throw new TypeError(
			'@inth/svelte: `inthHandle({ mode })` expects hosted(), manifest() or testing().'
		);
	}
	const mode: KitMode = options.mode ?? manifest();
	const declares =
		options.consentCategories !== undefined ||
		options.networkBlocker !== undefined ||
		options.scripts !== undefined ||
		options.vendors !== undefined;
	// Only the names are kept, so the locals hold no script callbacks.
	const consentCategories = declares
		? declaredConsentCategories({
				consentCategories: options.consentCategories,
				networkBlocker: options.networkBlocker,
				scripts: options.scripts,
				vendors: options.vendors,
			})
		: undefined;

	return async ({ event, resolve }) => {
		const { headers } = event.request;
		const { inputs } = readRequestConsent({
			adapter: '@inth/svelte',
			overrides: {
				country: options.country,
				language: options.language,
				region: options.region,
			},
			request: { headers, url: event.url },
			shared: building,
			storage: options.cookieName
				? { storageKey: options.cookieName }
				: undefined,
		});
		if (!building) {
			normalizeRequestHeaders(headers, inputs);
		}

		const locals: InthLocals = { inputs, mode };
		if (projectUrl !== undefined) {
			locals.projectUrl = projectUrl;
		}
		if (routePrefix !== undefined) {
			locals.routePrefix = routePrefix;
		}
		if (proxy) {
			locals.proxy = true;
		}
		if (options.snapshot !== undefined) {
			locals.snapshot = options.snapshot;
		}
		if (options.cookieName !== undefined) {
			locals.cookieName = options.cookieName;
		}
		if (options.storageConfig !== undefined) {
			locals.storageConfig = options.storageConfig;
		}
		if (consentCategories !== undefined) {
			locals.consentCategories = consentCategories;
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
