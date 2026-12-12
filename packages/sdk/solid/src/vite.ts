/**
 * `@inth/solid/vite`: the Vite plugin for a client-rendered Solid app.
 *
 * Serves `@inth/sdk/generated` with `projectUrl` (from `options.projectUrl`
 * or `VITE_INTH_PROJECT_URL`) and the schema-3 consent manifest
 * (`V3Manifest`), which `InthProvider` and `manifest()` read as their
 * defaults, adds the `/v1/consent/init` prefetch script to `index.html`, and
 * in `vite build` puts the stock choice banner in `index.html`, hidden, with
 * the stylesheets it needs.
 *
 * It runs in Node while Vite builds, so it imports nothing from `solid-js`
 * and no component.
 *
 * @packageDocumentation
 */
import {
	createConsentManifestPlugin,
	findModuleInChunkGraph,
} from '@inth/sdk/build';
import type {
	ConsentManifestPlugin,
	InitPrefetchOptions,
	ManifestBuildErrorMode,
	StaticBannerRenderer,
	StaticBannerSheet,
} from '@inth/sdk/build';
import buttonStyles from '@inth/sdk/ui/styles/components/button';
import bannerStyles from '@inth/sdk/ui/styles/components/consent-banner';
import cardStyles from '@inth/sdk/ui/styles/components/consent-card';
import drawerStyles from '@inth/sdk/ui/styles/components/consent-drawer';
import expandStyles from '@inth/sdk/ui/styles/components/consent-expand';
import pillStyles from '@inth/sdk/ui/styles/components/consent-pill';
import surfaceStyles from '@inth/sdk/ui/styles/components/consent-surface';
import legalLinkStyles from '@inth/sdk/ui/styles/components/legal-links';
import * as bannerSheet from '@inth/sdk/ui/styles/sheets/banner';
import * as buttonSheet from '@inth/sdk/ui/styles/sheets/button';
import * as cardSheet from '@inth/sdk/ui/styles/sheets/card';
import * as drawerSheet from '@inth/sdk/ui/styles/sheets/drawer';
import * as partsSheet from '@inth/sdk/ui/styles/sheets/parts';
import * as pillSheet from '@inth/sdk/ui/styles/sheets/pill';
import * as surfaceSheet from '@inth/sdk/ui/styles/sheets/surface';
import * as tokensSheet from '@inth/sdk/ui/styles/sheets/tokens';
import { createStaticBannerRenderer } from '@inth/sdk/ui/utils/static-banner';

import { VITE_PROJECT_URL_ENV } from './runtime/env-names.model';
import { STATIC_BANNER_SHEET_ATTR } from './runtime/static-banner-sheets.model';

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
	 * while the Solid app's bundle downloads. Skipped in `manifest()` builds.
	 *
	 * @default true
	 */
	initPrefetch?: boolean | InitPrefetchOptions;
	/**
	 * Prerenders the stock choice banner and its first-paint CSS into the
	 * `index.html` of a hosted `vite build`, so the banner shows before the
	 * app's bundle has loaded. The consent engine still loads with the app
	 * bundle, and the app's banner takes the static one's place when it
	 * mounts. Set `false` to opt out.
	 *
	 * @default true
	 */
	staticBanner?: boolean;
	/** Custom fetch implementation for tests. @internal */
	fetch?: typeof globalThis.fetch;
}

/**
 * The module of the stock banner in a build's chunk graph: the JSX source
 * an app built with Solid's Vite plugin takes (`dist/source`, by the
 * `solid` export condition), the workspace source (`src`), and the compiled
 * DOM output (`dist/prompt.js`, or the chunk the other entries share).
 * Installed under `node_modules/@inth/solid`, or the real path
 * `packages/sdk/solid` from a workspace or linked install.
 */
const SOLID_BANNER_MODULE =
	/[\\/](?:@inth[\\/]solid|packages[\\/]sdk[\\/]solid)[\\/](?:(?:dist[\\/]source|src)[\\/]components[\\/]prompt[\\/]prompt\.[jt]sx?|dist[\\/](?:chunks[\\/]prompt-[\w-]+|prompt)\.js)$/u;

let cachedRenderer: StaticBannerRenderer | undefined;
/**
 * The shared static banner renderer, giving a page stylesheets only with a
 * banner to style. The core plugin also asks for sheets when it puts no
 * banner in the page (a `manifest()` build, or a manifest it could not
 * fetch), for adapters whose components load a sheet only when the page
 * lacks it. Solid's surfaces render their own sheets whatever the page
 * holds, so sheets without a banner would be bytes nothing reads.
 */
const getSolidStaticBannerRenderer = (): StaticBannerRenderer => {
	if (cachedRenderer) {
		return cachedRenderer;
	}
	const renderer = createStaticBannerRenderer({
		classNames: {
			banner: bannerStyles,
			button: buttonStyles,
			card: cardStyles,
			drawer: drawerStyles,
			expand: expandStyles,
			legalLinks: legalLinkStyles,
			pill: pillStyles,
			surface: surfaceStyles,
		},
		sheets: {
			banner: bannerSheet,
			button: buttonSheet,
			card: cardSheet,
			drawer: drawerSheet,
			parts: partsSheet,
			pill: pillSheet,
			surface: surfaceSheet,
			tokens: tokensSheet,
		},
	});
	cachedRenderer = {
		...renderer,
		staticBannerSheets: (markup) =>
			markup === undefined
				? []
				: (renderer.staticBannerSheets?.(markup) ??
					renderer.STATIC_BANNER_SHEETS),
	};
	return cachedRenderer;
};

/**
 * Emits each sheet as `<style data-inth-styles="<id>">`, the element the
 * app's own surfaces render their sheets in, marked as the static banner's.
 * The app's banner renders its sheets beside itself whatever the page
 * holds, so when it takes over it removes the marked ones from `<head>`:
 * the page never keeps two copies.
 */
const renderSolidStaticBannerSheets = (
	sheets: readonly StaticBannerSheet[]
): string =>
	sheets
		.map(
			({ css, id }) =>
				`<style data-inth-styles="${id}" ${STATIC_BANNER_SHEET_ATTR}>${css.replaceAll('</style', '<\\/style')}</style>`
		)
		.join('');

/**
 * The Inth Vite plugin for a client-rendered Solid app on the policies
 * session. Add it beside Solid's own plugin.
 *
 * @param options - Backend URL, `onBuildError`, `source`, `initPrefetch` and
 * `staticBanner`. `projectUrl` defaults to `VITE_INTH_PROJECT_URL`.
 * @returns A Vite plugin.
 * @throws {Error} When the manifest download fails in `'fail'` mode, which
 * stops Vite.
 * @example
 * ```ts
 * import { consentManifest } from '@inth/solid/vite';
 * import solid from '@solidjs/vite-plugin';
 * import { defineConfig } from 'vite';
 *
 * // Reads VITE_INTH_PROJECT_URL, for example from `.env.local`.
 * export default defineConfig({ plugins: [solid(), consentManifest()] });
 * ```
 */
export const consentManifest = function consentManifest(
	options: ConsentManifestPluginOptions = {}
): ConsentManifestPlugin {
	return createConsentManifestPlugin(options, {
		envNames: [VITE_PROJECT_URL_ENV],
		label: '@inth/solid/vite',
		// `InthProvider` runs the policies session, which reads schema 3.
		manifestSchema: 3,
		// `@inth/solid` imports `@inth/sdk/generated` itself, so a server build
		// has to bundle it for that import to reach this plugin.
		packages: ['@inth/solid'],
		// Under the `solid` condition the package is JSX source, which
		// dependency pre-bundling cannot compile.
		sourcePackages: ['@inth/solid'],
		// No `resolveClientModule`: the app's provider and banner load as they
		// are, with the consent engine, and take over from the static banner.
		staticBanner: {
			findBanner: (chunk, bundle) =>
				Boolean(findModuleInChunkGraph(chunk, bundle, SOLID_BANNER_MODULE)),
			loadRenderer: () => getSolidStaticBannerRenderer(),
			renderSheets: renderSolidStaticBannerSheets,
		},
	});
};
