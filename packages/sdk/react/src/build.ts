/**
 * `@inth/react/build` — `consentManifest()`, the Vite plugin that downloads
 * the consent manifest at build time and serves it as
 * `@inth/react/generated`.
 *
 * @example
 * ```ts
 * import react from '@vitejs/plugin-react';
 * import { consentManifest } from '@inth/react/build';
 * import { defineConfig } from 'vite';
 *
 * export default defineConfig({ plugins: [react(), consentManifest()] });
 * ```
 */
import {
	CONSENT_CHUNK_GROUPS,
	createConsentManifestPlugin,
} from '@inth/sdk/build';
import type {
	ConsentManifestPlugin,
	ConsentManifestPluginOptions,
} from '@inth/sdk/build';

/** The Vite plugin returned by {@link consentManifest}. */
export type ReactConsentManifestPlugin = ConsentManifestPlugin;

/**
 * `consentManifest()` from `@inth/sdk/build`, which also serves
 * `@inth/react/generated`.
 *
 * @param options - Backend URL, `onBuildError`, `source` and the
 * `index.html` options.
 */
export const consentManifest = (
	options: ConsentManifestPluginOptions = {}
): ReactConsentManifestPlugin =>
	createConsentManifestPlugin(options, {
		adviseHostedForLocation: true,
		// The toolbar imports createPortal. If Rolldown leaves react-dom in
		// the entry, that entry and the initial Inth chunk import each other
		// before React DOM initializes. Keep the portal entry separate from
		// the much larger react-dom/client renderer.
		consentChunkGroups: [
			...CONSENT_CHUNK_GROUPS,
			{
				entriesAware: true,
				includeDependenciesRecursively: false,
				name: 'react-dom',
				tags: ['$initial'],
				test: /[\\/]node_modules[\\/]react-dom[\\/](?:index|cjs[\\/]react-dom\.[a-z-]+)\.js$/u,
			},
		],
		envNames: ['VITE_INTH_PROJECT_URL'],
		label: '@inth/react/build',
		packages: ['@inth/react'],
	});
export type {
	ConsentManifestPluginOptions,
	ManifestBuildErrorMode,
	ManifestBuildOptions,
} from '@inth/sdk/build';
