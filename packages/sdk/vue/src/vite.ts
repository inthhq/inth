/**
 * `@inth/vue/vite` — the Vite plugin for a plain Vue app using the policies
 * session.
 *
 * Serves `@inth/sdk/generated` (and `@inth/vue/generated`) with `projectUrl`
 * (from `options.projectUrl` or `VITE_INTH_PROJECT_URL`) and the schema-3
 * consent manifest (`V3Manifest`), keeps `@inth/vue` out of dependency
 * pre-bundling so `.vue` files compile properly, and wires the dialog chunk
 * and first-load chunk grouping plugins.
 *
 * @packageDocumentation
 */
import { createConsentManifestPlugin } from '@inth/sdk/build';
import type {
	ConsentManifestPlugin,
	InitPrefetchOptions,
	ManifestBuildErrorMode,
} from '@inth/sdk/build';

import { VITE_PROJECT_URL_ENV } from './runtime/env-names.model';

export type {
	ConsentManifestPlugin,
	InitPrefetchOptions,
	ManifestBuildErrorMode,
} from '@inth/sdk/build';
export type { V3Manifest as ConsentManifest } from '@inth/sdk/schema/v3';

/** Options accepted by {@link consentManifest}. */
export interface ConsentManifestPluginOptions {
	/**
	 * Absolute backend base URL. The build appends `/v1/consent/manifest`.
	 * Defaults to `VITE_INTH_PROJECT_URL` (including `.env` files).
	 */
	projectUrl?: string;
	/**
	 * What a failed schema-3 manifest download does: `'runtime'` (default)
	 * warns and fetches at runtime; `'fail'` stops `vite build` / `vite dev`.
	 * Overridden by `INTH_ON_BUILD_ERROR`.
	 */
	onBuildError?: ManifestBuildErrorMode;
	/**
	 * `'runtime'` skips downloading the schema-3 manifest during the build and
	 * exports `snapshot: undefined`.
	 *
	 * @default 'build'
	 */
	source?: 'build' | 'runtime';
	/**
	 * Injects an inline script into `index.html` that starts `GET /v1/consent/init`
	 * while the Vue SPA bundle downloads. Skipped in `manifest()` builds.
	 *
	 * @default true
	 */
	initPrefetch?: boolean | InitPrefetchOptions;
	/** Custom fetch implementation for tests. @internal */
	fetch?: typeof globalThis.fetch;
}

/**
 * The Inth Vite plugin for a plain Vue app on the policies session.
 */
export const consentManifest = function consentManifest(
	options: ConsentManifestPluginOptions = {}
): ConsentManifestPlugin {
	return createConsentManifestPlugin(
		{ ...options, staticBanner: false },
		{
			dialogChunking: true,
			envNames: [VITE_PROJECT_URL_ENV],
			label: '@inth/vue/vite',
			manifestSchema: 3,
			packages: ['@inth/vue'],
			sourcePackages: ['@inth/vue'],
		}
	);
};
