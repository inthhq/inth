/**
 * Consent modes for `@inth/astro`.
 *
 * Astro evaluates `astro.config.mjs` at build time, while the browser boot
 * script runs on each page. A transport factory cannot cross that boundary,
 * so the integration takes plain mode data from `manifest()`, `hosted()`, or
 * `testing()` from `@inth/astro/testing`, and the server and browser each
 * build a policies session transport from it.
 */

import type { HostedMode } from '@inth/sdk/modes';
import type { V3Manifest } from '@inth/sdk/schema/v3';

import type { AstroTestingMode } from './testing';

export { hosted } from '@inth/sdk/modes';
export type { HostedMode } from '@inth/sdk/modes';

/** Options for {@link manifest} in `@inth/astro`. */
export interface AstroManifestModeOptions {
	/**
	 * Project URL overriding the integration's `projectUrl`. When the
	 * integration's `projectUrl` is a same-origin consent route such as
	 * `/api/inth` (`createConsentRoute()`), this is only the backend the
	 * build and the server read, so `astro build` can still download the
	 * manifest, and the browser keeps talking to that route.
	 */
	projectUrl?: string;
	/** Explicit manifest URL. Defaults to `${projectUrl}/v1/consent/manifest`. */
	manifestUrl?: string;
	/** Explicit territory code such as `'DE'` or `'US-CA'`. */
	territory?: string | null;
	/**
	 * A same-origin route that answers with the visitor's
	 * `{ country, region }`, such as an edge function that reads the CDN's
	 * geo headers. A browser that doesn't know the visitor's territory asks
	 * it alongside the manifest, on every first load. Without it, a policy
	 * that depends on where the visitor is sends that browser to
	 * `/v1/consent/init` instead.
	 */
	geoUrl?: string;
	/** Known visitor territory (`country` / `region`) for table lookups. */
	inputs?: {
		country?: string;
		region?: string;
	};
	/** Extra headers sent with manifest, wording, and init requests. */
	headers?: Record<string, string>;
	/**
	 * `'runtime'` skips downloading the schema-3 manifest during `astro build`
	 * and `astro dev` so the server fetches it at runtime instead.
	 *
	 * @default 'build'
	 */
	source?: 'build' | 'runtime';
	/** Pre-fetched schema-3 manifest snapshot. */
	snapshot?: V3Manifest;
}

/** Plain data returned by {@link manifest}. */
export interface AstroManifestMode extends AstroManifestModeOptions {
	readonly type: 'manifest';
}

/** Modes accepted by `inth({ mode })`. */
export type AstroConsentMode =
	| HostedMode
	| AstroManifestMode
	| AstroTestingMode;

/**
 * Resolve each visitor's policy from the schema-3 manifest
 * (`/v1/consent/manifest`) and wording (`/v1/consent/wording`), falling back
 * to `/v1/consent/init` when a territory, age range, or language cannot be
 * answered from the table.
 */
export const manifest = function manifest(
	options: AstroManifestModeOptions = {}
): AstroManifestMode {
	return { ...options, type: 'manifest' };
};
