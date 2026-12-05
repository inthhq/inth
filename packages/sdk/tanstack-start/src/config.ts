/**
 * `defineConsentConfig` — the app's consent setup, declared once in
 * `inth.config.ts` at the project root.
 *
 * `consentManifest()` in `vite.config.ts` finds that file and hands it to
 * `InthProvider`, `resolveConsent()`, `createConsentStateHandler()`, and
 * `createConsentRoute()`, so the server and browser read one config without
 * duplicating `scripts`, `vendors`, `networkBlocker`, or `consentCategories`.
 *
 * Zero runtime imports, so browser bundles importing `inth.config.ts` stay
 * completely free of server code.
 */

import type { InthProviderMode } from '@inth/react/provider';
import type { ConsentMode } from '@inth/sdk/modes';

import type { InthProviderProps } from './inth-provider-options.model';
import type { ServerConsentMode } from './server';

/**
 * The shared consent setup of a TanStack Start app: where the backend is, how
 * the visitor's policy is resolved, and the browser options `InthProvider`
 * reads.
 *
 * `inth.config.ts` is bundled into the browser as well as the server, so it
 * must hold no secrets. Read server-only values (an API token for
 * `forwardHeaders`, say) in server code instead.
 */
export interface ConsentConfig extends Omit<
	InthProviderProps,
	'children' | 'config' | 'state'
> {
	/**
	 * Backend base URL: your Inth project URL. Defaults to
	 * `VITE_INTH_PROJECT_URL` (read by `consentManifest()`).
	 */
	projectUrl?: string;

	/**
	 * How the visitor's policy is resolved.
	 *
	 * @default manifest()
	 */
	mode?: ServerConsentMode | ConsentMode | InthProviderMode;

	/**
	 * Where `createConsentRoute()` is mounted, such as `/api/inth`.
	 */
	routePrefix?: string;

	/**
	 * Whether `routePrefix` proxies writes too. Requires `routePrefix`.
	 *
	 * @default false
	 */
	proxy?: boolean;
}

const normalizeConfigRoutePrefix = function normalizeConfigRoutePrefix(
	raw: string
): string {
	const trimmed = raw.replace(/\/+$/u, '');
	if (trimmed === '' || raw === '/') {
		throw new TypeError(
			"@inth/tanstack-start: `routePrefix` can't be '/': a consent route at the site root would catch every page. Use a path such as '/api/inth'."
		);
	}
	if (!(trimmed.startsWith('/') && !trimmed.startsWith('//'))) {
		throw new TypeError(
			`@inth/tanstack-start: \`routePrefix\` must be a relative path such as '/api/inth', received ${JSON.stringify(raw)}.`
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
 * `consentManifest()` in `vite.config.ts` aliases `@inth/tanstack-start/user-config`
 * to this file so `resolveConsent()`, `createConsentStateHandler()`,
 * `createConsentRoute()`, and `<InthProvider>` share the same `scripts`,
 * `vendors`, `networkBlocker`, and `consentCategories`.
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
		throw new TypeError(
			'@inth/tanstack-start: `proxy: true` requires `routePrefix`.'
		);
	}
	const defined: ConsentConfig = { ...config };
	if (routePrefix !== undefined) {
		defined.routePrefix = routePrefix;
	}
	return Object.freeze(defined);
}
