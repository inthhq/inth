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
import { createConsentManifestPlugin } from '@inth/sdk/build';
import type {
	ConsentManifestPlugin,
	ConsentManifestPluginOptions,
	ConsentManifestUserConfig,
} from '@inth/sdk/build';

/**
 * The Vite plugin returned by {@link consentManifest}, without the Vue-only
 * Rolldown dialog chunking hooks (`options` / `outputOptions`).
 */
export type ReactConsentManifestPlugin = Omit<
	ConsentManifestPlugin,
	'options' | 'outputOptions'
>;

const preservesEntrySignatures = (
	userConfig: ConsentManifestUserConfig | undefined
): boolean =>
	[userConfig?.build, userConfig?.environments?.client?.build]
		.flatMap((build) => [build?.rolldownOptions, build?.rollupOptions])
		.some(
			(bundler) =>
				bundler?.preserveEntrySignatures === 'strict' ||
				bundler?.preserveEntrySignatures === 'exports-only'
		);

/**
 * `consentManifest()` from `@inth/sdk/build`, which also serves
 * `@inth/react/generated`.
 *
 * @param options - Backend URL, `onBuildError`, `source` and the
 * `index.html` options.
 */
export const consentManifest = (
	options: ConsentManifestPluginOptions = {}
): ReactConsentManifestPlugin => {
	const plugin = createConsentManifestPlugin(options, {
		adviseHostedForLocation: true,
		envNames: ['VITE_INTH_PROJECT_URL'],
		label: '@inth/react/build',
		packages: ['@inth/react'],
	});
	return {
		apply: plugin.apply,
		buildStart: plugin.buildStart,
		config(this: unknown, userConfig, env) {
			const result = plugin.config.call(this, userConfig, env);
			if (preservesEntrySignatures(userConfig)) {
				return {
					optimizeDeps: result.optimizeDeps,
					ssr: result.ssr,
				};
			}
			return result;
		},
		configResolved: plugin.configResolved,
		enforce: plugin.enforce,
		generateBundle: plugin.generateBundle,
		load: plugin.load,
		name: plugin.name,
		renderChunk: plugin.renderChunk,
		resolveId: plugin.resolveId,
		transformIndexHtml: plugin.transformIndexHtml,
	};
};
export type {
	ConsentManifestPluginOptions,
	ManifestBuildErrorMode,
	ManifestBuildOptions,
} from '@inth/sdk/build';
