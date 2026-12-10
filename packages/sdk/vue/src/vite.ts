/**
 * `@inth/vue/vite` — the Vite plugin for a plain Vue app using the policies
 * session.
 *
 * Serves `@inth/sdk/generated` (and `@inth/vue/generated`) with `projectUrl`
 * (from `options.projectUrl` or `VITE_INTH_PROJECT_URL`) and the schema-3
 * consent manifest (`V3Manifest`), keeps `@inth/vue` out of dependency
 * pre-bundling so `.vue` files compile properly, injects the build-time static
 * banner and minimal CSS into hosted SPA `index.html` pages, and wires the
 * dialog chunk and first-load chunk grouping plugins.
 *
 * @packageDocumentation
 */
import { join } from 'node:path';

import {
	createConsentManifestPlugin,
	findModuleInChunkGraph,
} from '@inth/sdk/build';
import type {
	ConsentManifestPlugin,
	InitPrefetchOptions,
	ManifestBuildErrorMode,
	StaticBannerRenderer,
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
	/**
	 * Prerenders the stock choice banner and its minimal first-paint CSS into
	 * hosted SPA `index.html` pages and defers loading the consent engine until
	 * consent interaction or mismatch. Set `false` to opt out.
	 *
	 * @default true
	 */
	staticBanner?: boolean;
	/** Custom fetch implementation for tests. @internal */
	fetch?: typeof globalThis.fetch;
}

const VUE_PACKAGE =
	/[\\/](?:node_modules[\\/]@inth[\\/]vue|packages[\\/]sdk[\\/]vue)[\\/]/u;

const VUE_BANNER_MODULE =
	/[\\/](?:@inth[\\/]vue|packages[\\/]sdk[\\/]vue)[\\/](?:dist|src)[\\/]runtime[\\/]components[\\/](?:inth-provider\.vue|prompt[\\/]prompt\.vue|deferred-prompt\.[cm]?[jt]s)$/u;

const VUE_INSTALL_IMPORT =
	/(?:^|[\\/])runtime[\\/]install-plugin(?:\.[cm]?[jt]s)?$/u;
const VUE_PROMPT_IMPORT = /(?:^|[\\/])prompt[\\/]prompt\.vue$/u;

let cachedRenderer: StaticBannerRenderer | undefined;
const getVueStaticBannerRenderer = (): StaticBannerRenderer => {
	cachedRenderer ??= createStaticBannerRenderer({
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
	return cachedRenderer;
};

const resolveVueClientModule = (
	id: string,
	importer: string | undefined
): string | undefined => {
	if (!importer) {
		return undefined;
	}
	const match = VUE_PACKAGE.exec(importer);
	if (!match) {
		return undefined;
	}
	const packageRoot = importer.slice(0, match.index + match[0].length);
	const inSrc = /[\\/]src[\\/]/u.test(importer.slice(packageRoot.length));
	const base = inSrc ? 'src' : 'dist';
	const ext = inSrc ? 'ts' : 'js';
	if (
		VUE_INSTALL_IMPORT.test(id) &&
		/[\\/](?:dist|src)[\\/]index\.[cm]?[jt]s$/u.test(importer)
	) {
		return join(packageRoot, `${base}/runtime/deferred-install-plugin.${ext}`);
	}
	if (
		VUE_PROMPT_IMPORT.test(id) &&
		/[\\/]components[\\/](?:inth-provider\.vue|index\.[cm]?[jt]s)$/u.test(
			importer
		)
	) {
		return join(
			packageRoot,
			`${base}/runtime/components/deferred-prompt.${ext}`
		);
	}
	return undefined;
};

/**
 * The Inth Vite plugin for a plain Vue app on the policies session.
 */
export const consentManifest = function consentManifest(
	options: ConsentManifestPluginOptions = {}
): ConsentManifestPlugin {
	return createConsentManifestPlugin(options, {
		dialogChunking: true,
		envNames: [VITE_PROJECT_URL_ENV],
		label: '@inth/vue/vite',
		manifestSchema: 3,
		packages: ['@inth/vue'],
		sourcePackages: ['@inth/vue'],
		staticBanner: {
			findBanner: (chunk, bundle) =>
				Boolean(findModuleInChunkGraph(chunk, bundle, VUE_BANNER_MODULE)),
			loadRenderer: () => getVueStaticBannerRenderer(),
			resolveClientModule: resolveVueClientModule,
		},
	});
};
