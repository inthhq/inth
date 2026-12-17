import { fileURLToPath } from 'node:url';

import { defineConfig, rspack } from '@rslib/core';

import {
	getRsdoctorPlugins,
	standardExcludePatterns,
} from '../shared/rslib-utils';
import { iabBundleBoundary } from './scripts/iab-bundle-boundary';
import { modeBundleBoundary } from './scripts/mode-bundle-boundary';

/**
 * ESM entries and standalone script-tag builds from one policies-session source tree:
 *
 * - `dist/index.js`, `dist/hosted.js`, `dist/headless.js`, `dist/iab.js`,
 *   `dist/gpp.js`, `dist/devtools.js`, `dist/testing.js` — ESM for bundler users.
 * - `dist/inth.js` & `dist/inth.hosted.js` — hosted one-tag policies client;
 *   loads `dist/inth.session.js` beside itself on demand for the stock UI.
 * - `dist/inth.session.js` — self-contained policies stock UI (`mountSessionUI`),
 *   loaded on demand by `inth.js`, `inth.hosted.js`, and `inth.iab.js`.
 * - `dist/inth.headless.js` — policies client without UI or CSS.
 * - `dist/inth.iab.js` — policies client with IAB TCF session CMP and UI.
 * - `dist/inth.gpp.js` — IAB GPP add-on as a second script tag.
 * - `dist/inth.agent.js` — consent tools for AI agents as a second tag.
 * - `dist/inth.devtools.js` — DevTools panel as a second script tag.
 * - `dist/inth.testing.js` — in-memory policies session and stock UI for test pages.
 */

/** Script builds allowed to contain `@inth/sdk-iab` code. */
const IAB_BUNDLES = new Set(['inth.iab', 'inth.gpp']);

/** Script builds that run thin hosted boot + first-layer banner only. */
const THIN_BUNDLES = new Set(['inth', 'inth.hosted']);

/** Script builds that run hosted mode only. */
const HOSTED_BUNDLES = new Set(['inth.engine']);

/** Script builds that run production policies without testing transport. */
const PRODUCTION_BUNDLES = new Set([
	'inth.agent',
	'inth.headless',
	'inth.iab',
	'inth.gpp',
	'inth.manifests',
]);

/** The UI parts' loader (`ui/parts/load.ts`). */
const PARTS_LOADER = /(?:^|\/)(?:\.\.\/parts\/)?load$/u;

const staticPartsPlugin = () =>
	new rspack.NormalModuleReplacementPlugin(PARTS_LOADER, (resource) => {
		if (
			/[\\/]src[\\/]ui(?:[\\/](?:parts|prompt|dialog))?$/u.test(
				resource.context
			)
		) {
			resource.request = fileURLToPath(
				new URL('./src/ui/parts/load-static.ts', import.meta.url)
			);
		}
	});

// The parallel compilers evict each other's writes in Rspack's shared cache.
// CI reuses the finished build through Turbo. Only local rebuilds reuse Rspack.
const buildCache = (name: string) =>
	process.env.CI === 'true' || process.env.CI === '1'
		? false
		: { cacheDirectory: `node_modules/.cache/rspack/${name}` };

const scriptTagLib = function scriptTagLib(name: string, entry: string) {
	const source: {
		define?: Record<string, string>;
		entry: Record<string, string>;
	} = { entry: { [name]: entry } };
	if (name === 'inth.testing') {
		source.define = { 'process.env.NODE_ENV': JSON.stringify('test') };
	}
	return {
		autoExternal: false,
		dts: false,
		format: 'iife' as const,
		output: {
			distPath: { root: './dist' },
			externals: [],
			filename: { js: '[name].js' },
			minify: {
				jsOptions: { minimizerOptions: { module: false } },
			},
		},
		performance: { buildCache: buildCache(name) },
		source,
		syntax: 'es2020' as const,
		tools: {
			rspack: [
				{
					plugins: [
						new rspack.NormalModuleReplacementPlugin(
							/^\.\/create-runtime$/u,
							'./create-runtime-static'
						),
						staticPartsPlugin(),
						...(name === 'inth.iab'
							? [
									new rspack.NormalModuleReplacementPlugin(
										/^\.\/load-session-ui$/u,
										'./load-session-ui-script'
									),
								]
							: []),
						...(IAB_BUNDLES.has(name) ? [] : [iabBundleBoundary()]),
						...(THIN_BUNDLES.has(name) ? [modeBundleBoundary('thin')] : []),
						...(HOSTED_BUNDLES.has(name) ? [modeBundleBoundary('hosted')] : []),
						...(name === 'inth.session' ? [modeBundleBoundary('session')] : []),
						...(PRODUCTION_BUNDLES.has(name)
							? [modeBundleBoundary('production')]
							: []),
						...(name === 'inth.testing' ? [modeBundleBoundary('testing')] : []),
					],
				},
			],
		},
	};
};

export default defineConfig({
	lib: [
		{
			bundle: true,
			dts: {
				distPath: './dist-types',
			},
			format: 'esm',
			performance: { buildCache: buildCache('esm') },
			source: {
				entry: {
					devtools: './src/devtools.ts',
					gpp: './src/gpp.ts',
					headless: './src/headless.ts',
					hosted: './src/hosted.ts',
					iab: './src/iab.ts',
					index: './src/index.ts',
					'postcss-tailwind3': './src/postcss-tailwind3.ts',
					testing: './src/testing.ts',
				},
			},
		},
		scriptTagLib('inth', './src/entries/cdn.ts'),
		scriptTagLib('inth.hosted', './src/entries/cdn.ts'),
		scriptTagLib('inth.card', './src/entries/cdn-card.ts'),
		scriptTagLib('inth.strip', './src/entries/cdn-strip.ts'),
		scriptTagLib('inth.pill', './src/entries/cdn-pill.ts'),
		scriptTagLib('inth.drawer', './src/entries/cdn-drawer.ts'),
		scriptTagLib('inth.engine', './src/entries/cdn-engine.ts'),
		scriptTagLib('inth.session', './src/entries/cdn-session.ts'),
		scriptTagLib('inth.manifests', './src/entries/cdn-manifests.ts'),
		scriptTagLib('inth.testing', './src/entries/cdn-testing.ts'),
		scriptTagLib('inth.headless', './src/entries/cdn-headless.ts'),
		scriptTagLib('inth.iab', './src/entries/cdn-iab.ts'),
		scriptTagLib('inth.devtools', './src/entries/cdn-devtools.ts'),
		scriptTagLib('inth.gpp', './src/entries/cdn-gpp.ts'),
		scriptTagLib('inth.agent', './src/entries/cdn-agent.ts'),
	],
	output: {
		cleanDistPath: true,
		target: 'web',
	},
	source: {
		exclude: standardExcludePatterns,
	},
	tools: {
		rspack: {
			plugins: [...getRsdoctorPlugins()],
		},
	},
});
