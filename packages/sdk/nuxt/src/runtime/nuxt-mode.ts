/**
 * How the Nuxt module's `mode` and `routePrefix` options read on the
 * server and in the browser. Both come from `nuxt.config.ts` only, so the
 * build and every runtime agree on them.
 */
import type { HostedMode } from '@inth/sdk/modes';
import type { V3Manifest } from '@inth/sdk/schema/v3';
import { DEFAULT_CONSENT_ROUTE_PREFIX } from '@inth/sdk/server';
import type { ConsentTesting } from '@inth/vue/testing';

/** Nuxt manifest mode descriptor (plain JSON). */
export interface NuxtManifestMode {
	readonly type: 'manifest';
	/** `'server'` (default) resolves first paint on the server; `'browser'` resolves in the browser. */
	resolve?: 'server' | 'browser';
	/** `'runtime'` skips build-time snapshot download. */
	source?: 'build' | 'runtime';
	/** Inline schema-3 manifest snapshot. */
	snapshot?: V3Manifest;
	/** Custom manifest URL. */
	manifestUrl?: string;
	/** Explicit territory override for manifest table lookups. */
	territory?: string | null;
	/** Known visitor country/region shorthand. */
	inputs?: {
		country?: string;
		region?: string;
	};
	/** Extra headers sent with manifest and init requests. */
	headers?: Record<string, string>;
}

/** The hosted backend, with headers the server forwards. @internal */
export interface NuxtHostedMode {
	readonly type: 'hosted';
	/** Consent headers forwarded to `/v1/consent/init`. */
	headers?: Record<string, string>;
	projectUrl?: string;
}

/** What a Nuxt config resolves to: `manifest()`, `hosted()` or `testing()`. */
export type NuxtMode =
	| NuxtManifestMode
	| NuxtHostedMode
	| HostedMode
	| ConsentTesting;

/** The Nuxt module options that choose where the policy comes from. */
export interface NuxtConsentModeConfig {
	/**
	 * Backend URL. Defaults to `NUXT_PUBLIC_INTH_PROJECT_URL`, read when the
	 * build starts and again by the server at runtime.
	 */
	projectUrl?: string;
	/**
	 * How the visitor's policy is resolved on the policies session. Plain
	 * data, read from `nuxt.config.ts` only.
	 *
	 * - Omitted, or `manifest()` from `@inth/nuxt`: resolve from the schema-3
	 *   consent manifest and `/v1/consent/wording`, falling back to
	 *   `/v1/consent/init`.
	 * - `hosted()` from `@inth/nuxt`: ask the backend's `/v1/consent/init`
	 *   directly for every visitor.
	 * - `testing()` from `@inth/nuxt/testing`: resolve default policies in
	 *   memory with no network, for tests. Throws in production builds.
	 *
	 * @default manifest()
	 */
	mode?: NuxtMode;
	/**
	 * Path of the consent route the module adds in `manifest()` mode. It
	 * answers `${routePrefix}/v1/consent/manifest`,
	 * `${routePrefix}/v1/consent/wording` and `${routePrefix}/v1/consent/init`.
	 * `false` adds no route. `/` is rejected at setup.
	 *
	 * @default '/api/inth'
	 */
	routePrefix?: string | false;
}

const trimTrailingSlashes = function trimTrailingSlashes(path: string): string {
	return path.replace(/\/+$/u, '');
};

/** A mode config holding the mode the build resolved. @internal */
export type NuxtResolvedModeConfig = Omit<NuxtConsentModeConfig, 'mode'> & {
	mode?: NuxtMode;
};

/**
 * The mode a config names, `manifest()` when it names none.
 *
 * @internal
 */
export const readNuxtMode = function readNuxtMode(
	config: Pick<NuxtResolvedModeConfig, 'mode'>
): NuxtMode {
	return config.mode ?? { type: 'manifest' };
};

/**
 * The consent route's path prefix, or `undefined` when the app has no
 * consent route: `routePrefix: false`, or a mode other than `manifest()`.
 *
 * @internal
 */
export const readNuxtRoutePrefix = function readNuxtRoutePrefix(
	config: NuxtResolvedModeConfig
): string | undefined {
	if (
		config.routePrefix === false ||
		readNuxtMode(config).type !== 'manifest'
	) {
		return undefined;
	}
	return trimTrailingSlashes(
		config.routePrefix ?? DEFAULT_CONSENT_ROUTE_PREFIX
	);
};

/**
 * Whether the server render resolves the visitor's first paint: `hosted()`,
 * `manifest()` (unless `resolve: 'browser'`), and `testing()`.
 *
 * @internal
 */
export const resolvesOnServer = function resolvesOnServer(
	mode: NuxtMode
): boolean {
	if (mode.type === 'manifest') {
		return mode.resolve !== 'browser';
	}
	return mode.type === 'hosted' || mode.type === 'testing';
};
