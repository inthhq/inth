/**
 * `@inth/svelte/vite` — build-time help for Svelte and SvelteKit apps.
 *
 * {@link consentManifest} fetches and serves the deployment's schema-3 consent
 * manifest (`V3Manifest`) as `@inth/sdk/generated` / `@inth/svelte/generated`.
 * In a plain Svelte SPA it also prerenders the build-time static banner and
 * minimal first-paint CSS into `index.html` and defers loading the consent
 * engine until consent interaction or mismatch. In a SvelteKit build it lets
 * `inthHandle` preload the on-demand chunks and keeps `@inth/sdk` bundled in
 * dev SSR.
 */
import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

import {
	CORE_CHUNK_MODULES,
	CORE_FIRST_LOAD_MODULES,
	coreModulePattern,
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

// With its extension: Node loads this file straight from `dist`, unbundled.
import { MODULE_PRELOAD_PLACEHOLDERS } from './kit/module-preload.model.js';
import type { PreloadChunkName } from './kit/module-preload.model.js';

export type {
	ConsentManifestPlugin,
	InitPrefetchOptions,
	ManifestBuildErrorMode,
	ManifestPluginConfig,
	ManifestPluginContext,
} from '@inth/sdk/build';
export type {
	V3Manifest,
	V3Manifest as ConsentManifest,
} from '@inth/sdk/schema/v3';

/** Options for {@link consentManifest}. */
export interface ConsentManifestPluginOptions {
	/**
	 * Absolute backend base URL. Appends `/v1/consent/manifest`. Defaults to
	 * `PUBLIC_INTH_PROJECT_URL`, then `VITE_INTH_PROJECT_URL`.
	 */
	projectUrl?: string;
	/**
	 * What happens when the build-time manifest fetch fails: `'runtime'`
	 * (default) warns and fetches at runtime; `'fail'` stops the build.
	 * Overridden by `INTH_ON_BUILD_ERROR`.
	 */
	onBuildError?: ManifestBuildErrorMode;
	/**
	 * `'runtime'` skips downloading a snapshot at build time so the app reads
	 * the manifest at runtime.
	 *
	 * @default 'build'
	 */
	source?: 'build' | 'runtime';
	/**
	 * Injects an inline script into `index.html` that starts `GET /v1/consent/init`
	 * while the Svelte SPA bundle downloads. Skipped in SvelteKit and `manifest()`
	 * builds.
	 *
	 * @default true
	 */
	initPrefetch?: boolean | InitPrefetchOptions;
	/**
	 * Prerenders the stock choice banner and its minimal first-paint CSS into
	 * hosted Svelte SPA `index.html` pages and defers loading the consent engine
	 * until consent interaction or mismatch. Automatically skipped in SvelteKit
	 * and `manifest()` builds. Set `false` to opt out.
	 *
	 * @default true
	 */
	staticBanner?: boolean;
	/** Fetch implementation for the manifest request. @internal */
	fetch?: typeof globalThis.fetch;
}

const SVELTEKIT_PLUGIN = 'vite-plugin-sveltekit-setup';
const ENV_NAMES = ['PUBLIC_INTH_PROJECT_URL', 'VITE_INTH_PROJECT_URL'] as const;
const USER_CONFIG_ID = '@inth/svelte/user-config';

const SVELTE_PACKAGE =
	/[\\/](?:node_modules[\\/]@inth[\\/]svelte|packages[\\/]sdk[\\/]svelte)[\\/]/u;
const SVELTE_BANNER_MODULE =
	/[\\/](?:@inth[\\/]svelte|packages[\\/]sdk[\\/]svelte)[\\/](?:dist|src[\\/]lib)[\\/]components[\\/]prompt[\\/](?:prompt|deferred-prompt)\.svelte$/u;
const SVELTE_INDEX_IMPORTER =
	/[\\/](?:dist|src[\\/]lib)[\\/]index\.[cm]?[jt]s$/u;
const SVELTE_PROVIDER_IMPORT =
	/(?:^|[\\/])components[\\/]inth-provider\.svelte$/u;
const SVELTE_PROMPT_IMPORT =
	/(?:^|[\\/])components[\\/]prompt[\\/]prompt\.svelte$/u;

let cachedRenderer: StaticBannerRenderer | undefined;
const getSvelteStaticBannerRenderer = (): StaticBannerRenderer => {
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

/**
 * Emits `<style data-inth-styles="<id>">` tags so Svelte's `ensureSurfaceStyles`
 * recognizes the inlined first-paint sheets and skips fetching deferred CSS chunks.
 */
const renderSvelteStaticBannerSheets = (
	sheets: readonly StaticBannerSheet[]
): string =>
	sheets
		.map(
			({ css, id }) =>
				`<style data-inth-styles="${id}">${css.replaceAll('</style', '<\\/style')}</style>`
		)
		.join('');

const resolveSvelteClientModule = (
	id: string,
	importer: string | undefined
): string | undefined => {
	if (!importer) {
		return undefined;
	}
	const match = SVELTE_PACKAGE.exec(importer);
	if (!match || !SVELTE_INDEX_IMPORTER.test(importer)) {
		return undefined;
	}
	const packageRoot = importer.slice(0, match.index + match[0].length);
	const inSrc = /[\\/]src[\\/]lib[\\/]/u.test(
		importer.slice(packageRoot.length)
	);
	const base = inSrc ? 'src/lib' : 'dist';
	if (SVELTE_PROVIDER_IMPORT.test(id)) {
		return path.join(
			packageRoot,
			`${base}/components/deferred-spa-provider.svelte`
		);
	}
	if (SVELTE_PROMPT_IMPORT.test(id)) {
		return path.join(
			packageRoot,
			`${base}/components/prompt/deferred-prompt.svelte`
		);
	}
	return undefined;
};

/** The slice of Vite's resolved config {@link ServerGeneratedPlugin} edits. */
interface ExternalConfigLike {
	environments?: Record<string, { resolve?: { external?: unknown } }>;
	ssr?: { external?: unknown };
}

/** The plugin that keeps `@inth/sdk` bundled in dev SSR. */
export interface ServerGeneratedPlugin {
	configResolved: (config: ExternalConfigLike) => void;
	name: string;
}

/** @internal */
export const createServerGeneratedPlugin =
	function createServerGeneratedPlugin(): ServerGeneratedPlugin {
		const keepCore = (external: unknown): void => {
			if (!Array.isArray(external)) {
				return;
			}
			for (let index = external.length - 1; index >= 0; index -= 1) {
				if (external[index] === '@inth/sdk') {
					external.splice(index, 1);
				}
			}
		};
		return {
			configResolved(config) {
				keepCore(config.ssr?.external);
				for (const environment of Object.values(config.environments ?? {})) {
					keepCore(environment.resolve?.external);
				}
			},
			name: 'inth:svelte-server-generated',
		};
	};

/** The module each on-demand chunk starts from. */
const CHUNK_MODULES: Readonly<Record<PreloadChunkName, RegExp>> = {
	engine:
		/[\\/](?:@inth[\\/]svelte|packages[\\/](?:sdk[\\/])?svelte)[\\/](?:dist|src[\\/]lib)[\\/]deferred[\\/]engine\.[cm]?[jt]s$/u,
	'loader-and-blocker': new RegExp(
		`[\\\\/](?:@inth[\\\\/]sdk[\\\\/]lib|packages[\\\\/]sdk[\\\\/]sdk[\\\\/]lib|packages(?:[\\\\/]sdk)?)[\\\\/]${coreModulePattern([CORE_CHUNK_MODULES.loaderAndBlocker])}`,
		'u'
	),
};

const CHUNK_NAMES = Object.keys(CHUNK_MODULES) as PreloadChunkName[];

interface OutputChunkLike {
	fileName: string;
	isEntry: boolean;
	moduleIds?: readonly string[];
	modules?: Readonly<Record<string, unknown>>;
	type: 'chunk';
}

interface KitConfigLike {
	outDir?: string;
	paths?: { assets?: string; base?: string };
}

interface ResolvedConfigLike {
	build: { ssr?: unknown };
	plugins: readonly { api?: unknown; name: string }[];
	root: string;
}

export interface ModulePreloadPlugin {
	apply: 'build';
	configResolved: (config: ResolvedConfigLike) => void;
	name: string;
	writeBundle: (
		this: { environment?: { name: string } },
		options: unknown,
		bundle: Record<string, { type: string }>
	) => Promise<void>;
}

/** @internal */
export const resolveChunkHrefs = function resolveChunkHrefs(
	bundle: Record<string, { type: string }>,
	base: string
): Record<PreloadChunkName, string> {
	const hrefs: Record<PreloadChunkName, string> = {
		engine: '',
		'loader-and-blocker': '',
	};
	for (const output of Object.values(bundle)) {
		if (output.type !== 'chunk') {
			continue;
		}
		const chunk = output as OutputChunkLike;
		const ids = chunk.moduleIds ?? Object.keys(chunk.modules ?? {});
		for (const name of CHUNK_NAMES) {
			if (ids.some((id) => CHUNK_MODULES[name].test(id))) {
				hrefs[name] = chunk.isEntry ? '' : `${base}/${chunk.fileName}`;
			}
		}
	}
	return hrefs;
};

const listScripts = async function listScripts(
	directory: string
): Promise<string[]> {
	let entries;
	try {
		entries = await readdir(directory, { recursive: true });
	} catch {
		return [];
	}
	return entries
		.filter((entry) => /\.m?js$/u.test(entry))
		.map((entry) => path.join(directory, entry));
};

/** @internal */
export const writeChunkHrefs = async function writeChunkHrefs(
	serverDirectory: string,
	hrefs: Readonly<Record<PreloadChunkName, string>>
): Promise<string[]> {
	const files = await listScripts(serverDirectory);
	const changed = await Promise.all(
		files.map(async (file) => {
			const source = await readFile(file, 'utf8');
			let next = source;
			for (const name of CHUNK_NAMES) {
				next = next.replaceAll(MODULE_PRELOAD_PLACEHOLDERS[name], hrefs[name]);
			}
			if (next === source) {
				return null;
			}
			await writeFile(file, next);
			return file;
		})
	);
	return changed.filter((file): file is string => file !== null);
};

/** @internal */
export const createModulePreloadPlugin =
	function createModulePreloadPlugin(): ModulePreloadPlugin {
		let kit: KitConfigLike | undefined;
		let root = '';
		let ssr = false;
		return {
			apply: 'build',
			configResolved(config) {
				({ root } = config);
				ssr = Boolean(config.build.ssr);
				const setup = config.plugins.find(
					(plugin) => plugin.name === SVELTEKIT_PLUGIN
				);
				const options = (
					setup?.api as
						| { options?: KitConfigLike & { kit?: KitConfigLike } }
						| undefined
				)?.options;
				kit = options?.kit ?? options;
			},
			name: 'inth:module-preload',
			async writeBundle(_options, bundle) {
				const client = this.environment
					? this.environment.name === 'client'
					: !ssr;
				if (!kit || !client) {
					return;
				}
				const { assets = '', base = '' } = kit.paths ?? {};
				await writeChunkHrefs(
					path.resolve(root, kit.outDir ?? '.svelte-kit', 'output', 'server'),
					resolveChunkHrefs(bundle, assets || base)
				);
			},
		};
	};

const FIRST_LOAD_SHARED = new RegExp(
	`^\\0vite[\\\\/]preload-helper\\.js$|[\\\\/]node_modules[\\\\/]@inth[\\\\/]sdk[\\\\/]lib[\\\\/](?:${coreModulePattern(CORE_FIRST_LOAD_MODULES)}|(?:translations[\\\\/]dist[\\\\/]translations[\\\\/]en|ui[\\\\/]dist[\\\\/]utils[\\\\/]text-direction)\\.js$)`,
	'u'
);

interface OutputOptionsLike {
	advancedChunks?: unknown;
	codeSplitting?: boolean | { groups?: unknown[] };
	inlineDynamicImports?: boolean;
	manualChunks?: unknown;
}

interface ChunkedOutputOptions {
	codeSplitting: { groups: unknown[] };
	inlineDynamicImports?: boolean;
}

interface OutputHookContext {
	environment?: { name: string };
	meta: { rolldownVersion?: string; watchMode: boolean };
}

export interface FirstLoadChunkPlugin {
	apply: 'build';
	name: string;
	outputOptions: (
		this: OutputHookContext,
		options: OutputOptionsLike
	) => ChunkedOutputOptions | undefined;
}

/** @internal */
export const createFirstLoadChunkPlugin =
	function createFirstLoadChunkPlugin(): FirstLoadChunkPlugin {
		return {
			apply: 'build',
			name: 'inth:first-load-chunk',
			outputOptions(options) {
				const { codeSplitting } = options;
				if (
					this.environment?.name !== 'client' ||
					!this.meta.rolldownVersion ||
					options.manualChunks !== undefined ||
					options.advancedChunks !== undefined ||
					options.inlineDynamicImports === true ||
					codeSplitting === false
				) {
					return undefined;
				}
				const [major = 0, minor = 0] = this.meta.rolldownVersion
					.split('.')
					.map(Number);
				const supportsTags = major > 1 || (major === 1 && minor >= 2);
				const settings = typeof codeSplitting === 'object' ? codeSplitting : {};
				return {
					...options,
					codeSplitting: {
						...settings,
						groups: [
							...(settings.groups ?? []),
							(() => {
								const group: {
									debugName: string;
									name: string;
									tags?: string[];
									test: RegExp;
								} = {
									debugName: 'inth',
									name: 'inth',
									test: FIRST_LOAD_SHARED,
								};
								if (supportsTags) {
									group.tags = ['$initial'];
								}
								return group;
							})(),
						],
					},
				};
			},
		};
	};

/**
 * Serves the deployment's schema-3 consent manifest (`V3Manifest`) and project
 * URL as `@inth/sdk/generated` / `@inth/svelte/generated`, injects build-time
 * static banners into plain Svelte SPAs, and provides SvelteKit module-preload
 * and chunking helpers.
 */
export const consentManifest = (
	options: ConsentManifestPluginOptions = {}
): [
	ConsentManifestPlugin,
	ModulePreloadPlugin,
	ServerGeneratedPlugin,
	FirstLoadChunkPlugin,
] => [
	createConsentManifestPlugin(options, {
		consentChunkGroups: false,
		envNames: ENV_NAMES,
		label: '@inth/svelte/vite',
		manifestSchema: 3,
		packages: ['@inth/svelte'],
		serverRendered: (config) =>
			config.plugins?.some((plugin) => plugin.name === SVELTEKIT_PLUGIN) ??
			false,
		staticBanner: {
			findBanner: (chunk, bundle) =>
				Boolean(findModuleInChunkGraph(chunk, bundle, SVELTE_BANNER_MODULE)),
			loadRenderer: () => getSvelteStaticBannerRenderer(),
			renderSheets: renderSvelteStaticBannerSheets,
			resolveClientModule: resolveSvelteClientModule,
		},
		userConfigId: USER_CONFIG_ID,
	}),
	createModulePreloadPlugin(),
	createServerGeneratedPlugin(),
	createFirstLoadChunkPlugin(),
];
