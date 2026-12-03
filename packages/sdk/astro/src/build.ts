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
	ConsentManifestUserConfig,
} from '@inth/sdk/build';

export type {
	ConsentManifestPluginOptions,
	ManifestBuildErrorMode,
	ManifestBuildOptions,
} from '@inth/sdk/build';

/**
 * The Vite plugin returned by {@link consentManifest}. Omits the Vue-only
 * Rolldown dialog chunking hooks (`options` / `outputOptions`) whose
 * `includeDependenciesRecursively: false` group conflicts with Astro's
 * `preserveEntrySignatures: 'exports-only'`.
 */
export type AstroConsentManifestPlugin = Omit<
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
): AstroConsentManifestPlugin => {
	const plugin = createConsentManifestPlugin(options, {
		envNames: ['PUBLIC_INTH_PROJECT_URL', 'PUBLIC_C15T_BACKEND_URL'],
		label: '@inth/astro/build',
		packages: ['@inth/astro'],
		serverRendered: true,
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
