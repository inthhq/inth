/**
 * `defineConsentConfig` — the app's consent setup, declared once in
 * `inth.config.ts` at the project root.
 *
 * `withConsentManifest` finds that file and hands it to `InthProvider`,
 * `resolveConsent`, `createConsentRoute` and the Pages Router helpers, so
 * the app never imports its own config. The module has no `next` or React
 * runtime imports, so the same config is safe on the server and in the
 * browser.
 */

import type { InthProviderMode } from '@inth/react/provider';

import { assertConsentConfig } from '#assert-config';

import type { ConsentClientOptions } from './consent-client-options.model';

/**
 * Next.js replaces each exact `process.env.NEXT_PUBLIC_*` expression with
 * the variable's build-time value in server and browser bundles, so they
 * must stay written out in full. Outside Next.js there may be no `process`
 * at all.
 */
declare const process: { env: Record<string, string | undefined> };

/** Environment variable `projectUrl` defaults to. */
export const BACKEND_URL_ENV = 'NEXT_PUBLIC_INTH_PROJECT_URL';

/**
 * `NEXT_PUBLIC_INTH_PROJECT_URL`, then c15t's `NEXT_PUBLIC_C15T_BACKEND_URL`,
 * or `undefined` when neither is set or the runtime has no `process`. An
 * app outside `withConsentManifest`, which copies the c15t name to the Inth
 * one, still reads the c15t name.
 *
 * @internal
 */
export const readProjectUrlFromEnv = function readProjectUrlFromEnv():
	| string
	| undefined {
	try {
		return (
			process.env.NEXT_PUBLIC_INTH_PROJECT_URL ||
			process.env.NEXT_PUBLIC_C15T_BACKEND_URL ||
			undefined
		);
	} catch {
		return undefined;
	}
};

/**
 * The consent setup of a Next.js app: where the backend is, how the
 * visitor's policy is resolved, and the browser options `InthProvider`
 * reads.
 *
 * `inth.config.ts` is bundled into the browser as well as the server, so
 * it must hold no secrets. Read server-only values (an API token for
 * `forwardHeaders`, say) in server code instead.
 */
export interface ConsentConfig extends ConsentClientOptions {
	/**
	 * Backend base URL: your Inth project URL. The server reads its
	 * consent manifest (or asks its `/v1/consent/init` with `mode: hosted()`), and
	 * consent saves (`/v1/consent/records`) go here. Required unless `mode` is
	 * `testing()`; the environment variables below supply it when unset.
	 *
	 * @default process.env.NEXT_PUBLIC_INTH_PROJECT_URL, then
	 * process.env.NEXT_PUBLIC_C15T_BACKEND_URL
	 */
	projectUrl?: string;

	/**
	 * How the visitor's policy is resolved. Plain data, so the browser only
	 * loads the code it runs.
	 *
	 * - Omitted, or `manifest()` from `@inth/nextjs`: resolve from the
	 *   backend's consent manifest, which the build downloads. When it is
	 *   unavailable, the server and the consent route ask the backend's
	 *   `/v1/consent/init` instead and log a warning.
	 * - `hosted()` from `@inth/nextjs`: ask the backend's `/v1/consent/init` for every
	 *   visitor.
	 * - `testing()` from `@inth/nextjs/testing`: the browser resolves a policy
	 *   with no network, for tests. Needs no `projectUrl`, and throws in
	 *   production builds.
	 *
	 * To keep consent out of the way in an app's own tests instead, set
	 * `enabled: false`.
	 *
	 * @default manifest()
	 */
	mode?: InthProviderMode;

	/**
	 * Where the app's catch-all consent route from `createConsentRoute` or
	 * `createPagesConsentRoute` is mounted, such as `/api/inth`.
	 */
	routePrefix?: string;

	/**
	 * The route at {@link routePrefix} was created with
	 * `createConsentRoute({ proxy: true })` (or `createPagesConsentRoute`),
	 * so the browser sends saves through it instead of straight to
	 * `projectUrl`. Needs `routePrefix`.
	 *
	 * @default false
	 */
	proxy?: boolean;
}

/**
 * Declare the app's consent setup in `inth.config.ts` at the project root.
 * `withConsentManifest` in `next.config.ts` finds the file, so
 * `InthProvider`, `resolveConsent()`, `createConsentRoute()` and the Pages
 * Router helpers read it without the app importing it.
 *
 * The file is bundled into the browser too, so it can hold functions (such
 * as `scripts`) but must hold no secrets.
 *
 * @param config - Backend URL (defaults to `NEXT_PUBLIC_INTH_PROJECT_URL`),
 * mode, route prefix, journey and the browser options.
 * The checks run where Next.js first evaluates the file: the build, and
 * every server render. A browser bundle skips them.
 *
 * @returns The validated, frozen config.
 * @throws {TypeError} When no backend URL is set and `mode` is not
 * `testing()`, a URL is neither an absolute `http(s)` URL nor a
 * `/`-relative path, `routePrefix` is `/`, `proxy` is set without
 * `routePrefix`, or `mode` or `journey` is not one this package knows.
 * @example
 * ```ts
 * // inth.config.ts
 * import { posthog } from '@inth/integrations/posthog';
 * import { defineConsentConfig } from '@inth/nextjs';
 *
 * export default defineConsentConfig({
 *   scripts: [posthog({ id: 'phc_your_project_key' })],
 * });
 * ```
 */
export const defineConsentConfig = function defineConsentConfig(
	config: ConsentConfig = {}
): ConsentConfig {
	// Next.js renders `inth.config.ts` on the server before any browser
	// runs it, and `withConsentManifest` reads it at build time, so the
	// checks run there. Turbopack resolves `typeof window` in browser
	// bundles, which then drop them.
	if (typeof window === 'undefined') {
		assertConsentConfig(config);
	}
	const projectUrl = config.projectUrl ?? readProjectUrlFromEnv();
	const defined: ConsentConfig = { ...config };
	if (projectUrl !== undefined) {
		defined.projectUrl = projectUrl;
	}
	if (config.routePrefix !== undefined) {
		defined.routePrefix = config.routePrefix.replace(/\/+$/u, '');
	}
	return Object.freeze(defined);
};
