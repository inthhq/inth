/**
 * `defineConsentConfig` — the app's consent setup, declared once in
 * `inth.config.ts` at the project root.
 *
 * `consentManifest()` in `vite.config.ts` finds that file and hands it to
 * `inthHandle()`, `createConsentRoute()`, and SvelteKit's `<InthProvider>`, so
 * the server and browser read one config without duplicating `scripts`,
 * `vendors`, `networkBlocker`, or `consentCategories`.
 *
 * Zero runtime imports, so browser bundles importing `inth.config.ts` stay
 * completely free of server code.
 */

import type { V3Manifest } from '@inth/sdk/schema/v3';

import type { ConsentRequestOptions, KitMode } from './kit/kit-locals.model';
import type { ConsentManagerOptions } from './manager-options.model';

/**
 * The shared consent setup of a SvelteKit app: where the backend is, how the
 * visitor's policy is resolved, and the browser options `<InthProvider>` reads.
 *
 * `inth.config.ts` is bundled into the browser as well as the server, so it
 * must hold no secrets. Read server-only values in server code instead.
 */
export interface ConsentConfig
	extends Omit<ConsentManagerOptions, 'mode'>, ConsentRequestOptions {
	/**
	 * How the visitor is resolved (`manifest()`, `hosted()`, or `testing()`).
	 *
	 * @default manifest()
	 */
	mode?: KitMode;

	/**
	 * Where `createConsentRoute()` is mounted, such as `/api/inth`.
	 */
	routePrefix?: string;

	/**
	 * Send the browser's consent writes through `routePrefix`. Requires `routePrefix`.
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

const normalizeConfigRoutePrefix = function normalizeConfigRoutePrefix(
	raw: string
): string {
	const trimmed = raw.replace(/\/+$/u, '');
	if (trimmed === '' || raw === '/') {
		throw new TypeError(
			"@inth/svelte: `routePrefix` can't be '/': a consent route at the site root would catch every page. Use a path such as '/api/inth'."
		);
	}
	if (!(trimmed.startsWith('/') && !trimmed.startsWith('//'))) {
		throw new TypeError(
			`@inth/svelte: \`routePrefix\` must be a relative path such as '/api/inth', received ${JSON.stringify(raw)}.`
		);
	}
	return trimmed;
};

/**
 * Return type of {@link defineConsentConfig} preserving a literal `proxy` flag
 * so `createConsentRoute({ config })` exposes `POST` and other write handlers
 * at compile time when `proxy: true` is declared in shared config.
 */
export type DefinedConsentConfig<
	Proxy extends boolean | undefined = boolean | undefined,
> = Readonly<
	Omit<ConsentConfig, 'proxy'> &
		([Proxy] extends [true]
			? { readonly proxy: true }
			: [Proxy] extends [false]
				? { readonly proxy: false }
				: { readonly proxy?: Proxy })
>;

/**
 * Declare the app's consent setup once in `inth.config.ts` at the project root.
 * `consentManifest()` in `vite.config.ts` aliases `@inth/svelte/user-config`
 * to this file so `inthHandle()`, `createConsentRoute()`, and `<InthProvider>`
 * share the same `scripts`, `vendors`, `networkBlocker`, and `consentCategories`.
 *
 * @throws {TypeError} When `routePrefix` is invalid or `proxy: true` is set without `routePrefix`.
 */
export function defineConsentConfig(
	config: Omit<ConsentConfig, 'proxy'> & { proxy: true }
): DefinedConsentConfig<true>;
export function defineConsentConfig(
	config: Omit<ConsentConfig, 'proxy'> & { proxy: false }
): DefinedConsentConfig<false>;
export function defineConsentConfig(
	config?: ConsentConfig
): Readonly<ConsentConfig>;
export function defineConsentConfig(
	config: ConsentConfig = {}
): Readonly<ConsentConfig> {
	const routePrefix =
		config.routePrefix === undefined
			? undefined
			: normalizeConfigRoutePrefix(config.routePrefix);
	if (config.proxy && routePrefix === undefined) {
		throw new TypeError('@inth/svelte: `proxy: true` requires `routePrefix`.');
	}
	const defined: ConsentConfig = { ...config };
	if (routePrefix !== undefined) {
		defined.routePrefix = routePrefix;
	}
	return Object.freeze(defined);
}
