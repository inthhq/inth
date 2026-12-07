/**
 * `@inth/astro/build` — `consentManifest()`, the Vite plugin that downloads
 * the schema-3 consent manifest at build time and serves it as
 * `@inth/sdk/generated` (and `@inth/astro/generated`).
 *
 * @example
 * ```ts
 * // astro.config.mjs
 * import { consentManifest } from '@inth/astro/build';
 * import { defineConfig } from 'astro/config';
 *
 * export default defineConfig({
 *   vite: { plugins: [consentManifest()] },
 * });
 * ```
 */
import { createConsentManifestPlugin } from '@inth/sdk/build';
import type {
	ConsentManifestPlugin,
	ConsentManifestPluginOptions,
} from '@inth/sdk/build';

export type {
	ConsentManifestPluginOptions,
	ManifestBuildErrorMode,
	ManifestBuildOptions,
} from '@inth/sdk/build';

/** The Vite plugin returned by {@link consentManifest}. */
export type AstroConsentManifestPlugin = ConsentManifestPlugin;

/**
 * Serves the deployment's schema-3 consent manifest and project URL as
 * `@inth/sdk/generated` (and `@inth/astro/generated`).
 *
 * The snapshot stays on the server: in client builds, `snapshot` is
 * `undefined`. `projectUrl` is public and reaches both environments.
 *
 * @param options - Backend URL, `onBuildError`, and `source`.
 */
export const consentManifest = (
	options: ConsentManifestPluginOptions = {}
): AstroConsentManifestPlugin =>
	createConsentManifestPlugin(options, {
		envNames: ['PUBLIC_INTH_PROJECT_URL'],
		label: '@inth/astro/build',
		packages: ['@inth/astro'],
		serverRendered: true,
	});
