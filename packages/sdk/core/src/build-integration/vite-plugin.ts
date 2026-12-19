/**
 * Canonical `createConsentManifestPlugin()` and `consentManifest()` Vite
 * plugins shared across framework integrations.
 *
 * @packageDocumentation
 * @internal
 */
import type { ConsentManifest } from '@inth/sdk-schema/types';
import type { V3Manifest } from '@inth/sdk-schema/v3';

import { createDialogChunkPlugin } from '../build-dialog-chunk.model';
import type { DialogChunkPlugin } from '../build-dialog-chunk.model';
import {
	clientBannerPath,
	deferredSheetSpecifier,
	findPageBanner,
	injectStaticBanner,
	renderStaticBannerHtml,
	renderStaticBannerSheets,
	renderV3StaticBannerHtml,
} from '../build-static-banner.model';
import type {
	StaticBannerChunk,
	StaticBannerRenderer,
	StaticBannerSheet,
} from '../build-static-banner.model';
import {
	inspectStaticUserConfigProjectUrl,
	loadUserConfigProjectUrlResult,
	pickSharedProjectUrl,
} from '../build-user-config.model';
import type {
	UserConfigProjectUrlLoadResult,
	UserConfigProjectUrlOptions,
} from '../build-user-config.model';
import { buildPrefetchScript } from '../libs/prefetch/prefetch';
import {
	PREFETCH_SCRIPT_ID,
	prefetchScriptOffset,
} from '../libs/prefetch/prefetch-placement.model';
import type { PrefetchOptions } from '../libs/prefetch/prefetch.model';
import { loadStaticBannerRenderer } from '../load-static-banner-renderer';
import { manifestNeedsLocation } from '../transports/manifest-browser-location';
import {
	GENERATED_MODULE_ID,
	renderGeneratedModule,
	serverSnapshotExpression,
} from './cache-module';
import {
	buildsHtml,
	CONSENT_CHUNK_GROUPS,
	consentChunkGroupsConfig,
	dropConsentChunkGroup,
	shouldGroupConsentChunks,
} from './chunk-groups';
import type {
	ConsentChunkGroup,
	ConsentChunkGroupsBuild,
	ConsentChunkGroupsConfig,
	ConsentManifestConfigContext,
	ConsentManifestUserConfig,
	ManifestPluginConfig,
	ManifestPluginContext,
} from './chunk-groups';
import { verifyProjectClaimedForBuild } from './claim-probe';
import {
	findUserConfig,
	labelledBuildLogger,
	readBuildEnv,
	resolveManifestBuildErrorMode,
} from './env';
import type {
	BuildEnvSource,
	ManifestBuildCommand,
	ManifestBuildLogger,
	ManifestBuildPolicy,
} from './env';
import {
	loadBannerManifestForBuild,
	loadManifestForBuild,
	loadV3ManifestForBuild,
} from './manifest-fetch';
import type { ConsentManifestPluginOptions } from './manifest-fetch';

/**
 * The Vite plugin each `consentManifest()` returns, typed structurally so it
 * fits the `plugins` array of every supported Vite version.
 */
export interface ConsentManifestPlugin {
	apply: (config: unknown, environment: { isPreview?: boolean }) => boolean;
	buildStart: () => Promise<void> | void;
	/**
	 * `this` is Vite's plugin context, which differs between Vite versions, or
	 * nothing when called directly; the hook reads it as
	 * {@link ConsentManifestConfigContext}.
	 */
	config: (
		this: unknown,
		config?: ConsentManifestUserConfig,
		env?: { isSsrBuild?: boolean }
	) => {
		optimizeDeps: { exclude: string[] };
		ssr: { noExternal: string[] };
		build?: ConsentChunkGroupsBuild;
		environments?: ConsentChunkGroupsConfig['environments'];
	};
	configResolved: (config: ManifestPluginConfig) => void;
	enforce: 'pre';
	generateBundle: () => Promise<void>;
	/**
	 * `this` is Vite's plugin context, or nothing when called directly; the
	 * hook reads it as {@link ManifestPluginContext}.
	 */
	load: (
		this: unknown,
		id: string,
		options?: { ssr?: boolean }
	) => Promise<string | undefined>;
	name: string;
	/**
	 * Puts Vue's stock dialog on-demand code in one chunk in a Rolldown
	 * browser build ({@link createDialogChunkPlugin}). Attached only when
	 * `dialogChunking: true` is passed to {@link createConsentManifestPlugin}.
	 */
	options?: DialogChunkPlugin['options'];
	outputOptions?: DialogChunkPlugin['outputOptions'];
	renderChunk: (code: string) => Promise<{ code: string; map: null } | null>;
	/**
	 * `this` is Vite's plugin context, or nothing when called directly; the
	 * hook reads it as {@link ManifestPluginResolveContext}.
	 */
	resolveId: (
		this: unknown,
		id: string,
		importer?: string,
		options?: { ssr?: boolean }
	) => Promise<string | undefined> | string | undefined;
	transformIndexHtml: (
		html: string,
		context?: ManifestHtmlContext
	) => Promise<string | undefined>;
}

/** The slice of a Vite plugin context `resolveId` reads. */
export interface ManifestPluginResolveContext extends ManifestPluginContext {
	resolve?: (
		id: string,
		importer?: string,
		options?: { skipSelf?: boolean }
	) => Promise<{ id: string } | null>;
}

/** The slice of Vite's `transformIndexHtml` context the plugin reads. */
export interface ManifestHtmlContext {
	/** The page's entry chunk; set in `vite build` only. */
	chunk?: StaticBannerChunk;
	/** Every output, by file name; set in `vite build` only. */
	bundle?: Readonly<Record<string, StaticBannerChunk>>;
}

/** Framework defaults passed to {@link createConsentManifestPlugin}. */
export interface ConsentManifestPluginDefaults {
	/**
	 * Warn when the snapshot's policy depends on the visitor's location,
	 * which a single-page app's `manifest()` can't resolve on its own.
	 */
	adviseHostedForLocation?: boolean;
	/**
	 * Rolldown groups for client builds. Adapters can extend the default
	 * {@link CONSENT_CHUNK_GROUPS} or pass `false` to manage their own chunks.
	 */
	consentChunkGroups?: boolean | readonly ConsentChunkGroup[];
	/**
	 * Whether to attach Vue's Rolldown dialog-chunking hooks
	 * (`options` / `outputOptions` from {@link createDialogChunkPlugin}).
	 *
	 * @default false
	 */
	dialogChunking?: boolean;
	envNames: readonly string[];
	label: string;
	/**
	 * Manifest schema to fetch. Server-rendered apps always fetch schema 3;
	 * single-page apps default to schema 2 unless the adapter uses the
	 * policies session (`manifestSchema: 3`).
	 */
	manifestSchema?: 2 | 3;
	/**
	 * Packages whose modules import `@inth/sdk/generated`, through their
	 * own `generated` entry or directly. The plugin serves each one's
	 * `generated` entry and keeps it out of dependency pre-bundling, and
	 * server builds bundle the packages so the import reaches the plugin
	 * instead of Node. `@inth/sdk` is always included.
	 */
	packages?: readonly string[];
	serverRendered?: boolean | ((config: ManifestPluginConfig) => boolean);
	/**
	 * Packages that ship framework source files, such as `.vue`, which
	 * Vite's dependency pre-bundling cannot load. They stay out of it.
	 */
	sourcePackages?: readonly string[];
	/**
	 * Framework-specific static banner integration for SPA builds (`@inth/vue/vite`,
	 * `@inth/svelte/vite`). When omitted, falls back to `@inth/react` detection.
	 */
	staticBanner?: {
		findBanner: (
			chunk: StaticBannerChunk,
			bundle: Readonly<Record<string, StaticBannerChunk>>
		) => string | boolean | undefined;
		loadRenderer: (
			found: string | true
		) =>
			| Promise<StaticBannerRenderer | undefined>
			| StaticBannerRenderer
			| undefined;
		renderSheets?: (sheets: readonly StaticBannerSheet[]) => string;
		resolveClientModule?: (
			id: string,
			importer: string | undefined
		) => string | undefined;
	};
	/**
	 * Virtual/stub specifier aliased to the app's `inth.config.*` at the
	 * project root when present, such as `@inth/tanstack-start/user-config`.
	 */
	userConfigId?: string;
}

/**
 * Logged when a single-page app bundles a policy that depends on where the
 * visitor is. The browser doesn't know that, so `manifest()` asks the
 * backend's `/v1/consent/init` anyway unless the page supplies a location.
 */
const LOCATION_ADVICE =
	"the consent policy depends on the visitor's location, which the browser doesn't know. Unless you pass `inputs` or `geoUrl` to `manifest()`, every first visit still calls the backend's init, so the bundled policy adds bytes without saving a request. Consider leaving out `mode` and setting only `projectUrl`, which asks the hosted backend instead.";

/** What the plugin bundles: schema 3 for a server render or policies session, schema 2 for `manifest()`. */
type BuildSnapshot = ConsentManifest | V3Manifest;

/** The resolved id of the virtual `@inth/sdk/generated` module. */
const VIRTUAL_GENERATED_ID = '\0@inth/sdk/generated';

/**
 * Stand-ins a production build gives the generated module's exports until
 * tree-shaking has decided which ones the bundle reads. A pure call keeps
 * an unread export removable and stops the bundler from folding the value.
 */
const PLACEHOLDERS = {
	projectUrl: '__inth_build_backend_url__',
	snapshot: '__inth_build_snapshot__',
} as const;

const placeholderExpression = (token: string): string =>
	`/* @__PURE__ */ Object(${JSON.stringify(token)})`;

/** Matches a stand-in after the bundler rendered it, comment or not. */
const placeholderPattern = (token: string): RegExp =>
	new RegExp(
		`(?:/\\*\\s*[#@]__PURE__\\s*\\*/\\s*)?Object\\(\\s*(["'\`])${token}\\1\\s*\\)`,
		'gu'
	);

/**
 * Builds the Vite plugin behind each `consentManifest` export. It serves
 * the virtual `@inth/sdk/generated` module, so no file is written into the
 * app. Preview uses the existing build. Without `projectUrl`, the first of
 * `envNames` that is set supplies it, or else their c15t names; the first
 * `VITE_` variable, when unset or empty, is then set to the URL used, so app
 * code reads the same value under the Inth name.
 *
 * The manifest is fetched only for a bundle that reads `snapshot`, which
 * the hosted backend and a testing value never do. The mode is chosen in app code, so
 * the plugin cannot know it from the Vite config:
 *
 * - `vite build` gives the exports stand-ins and fills them in after
 *   tree-shaking, in `renderChunk`. A chunk that still contains the
 *   snapshot triggers the fetch, under the build policy. A chunk that
 *   reads `projectUrl` when none is set gets the missing-URL policy.
 * - `vite dev` fetches when the module is first loaded, under the dev
 *   policy. Dev has no tree-shaking, so this also happens for a hosted
 *   app; dev only warns.
 *
 * A failed fetch can be retried.
 *
 * In a server-rendered framework, the snapshot is the schema-3 manifest the
 * server render reads, and the client environment's module exports
 * `snapshot: undefined`, so it never reaches the browser bundle. A
 * single-page app gets the schema-2 manifest its `manifest()` reads unless
 * the adapter requests `manifestSchema: 3`. `projectUrl` is public and
 * reaches every environment.
 *
 * The plugin keeps the virtual module out of dependency pre-bundling and
 * bundles the Inth packages in server builds, so an Inth package can import
 * `@inth/sdk/generated` as app code does.
 *
 * @param defaults - Framework label, backend URL variables, and whether the
 * framework renders on the server (a function receives the resolved config).
 * @internal
 */
export const createConsentManifestPlugin = (
	options: ConsentManifestPluginOptions,
	defaults: ConsentManifestPluginDefaults
): ConsentManifestPlugin => {
	const chunkGroups =
		typeof defaults.consentChunkGroups === 'object'
			? defaults.consentChunkGroups
			: CONSENT_CHUNK_GROUPS;
	const importers = ['@inth/sdk', ...(defaults.packages ?? [])];
	const generatedIds = importers.map((name) => `${name}/generated`);
	const { userConfigId } = defaults;
	let resolved: ManifestPluginConfig | undefined;
	let userConfigFile: string | undefined;
	let userConfigProjectUrlResolved = false;
	let userConfigProjectUrlPromise:
		| Promise<UserConfigProjectUrlLoadResult>
		| undefined;
	let ownsExposedEnv = false;
	let initialEnv: Record<string, unknown> | undefined;
	let projectUrl: string | undefined;
	let serverRendered = defaults.serverRendered === true;
	let generation: Promise<BuildSnapshot | undefined> | undefined;
	let missingURLReported = false;
	let bundlesSnapshot = false;
	let prefetchSkipReported = false;
	let htmlInput = true;
	const runtimeOnly = options.source === 'runtime';
	// Vue's stock dialog on-demand chunking (opt-in; Vite 8 Rolldown).
	const dialogChunks =
		defaults.dialogChunking === true ? createDialogChunkPlugin() : undefined;
	const command = (): ManifestBuildCommand =>
		resolved?.command === 'serve' ? 'dev' : 'build';
	const logger = (): ManifestBuildLogger =>
		labelledBuildLogger(defaults.label, resolved?.logger);
	const envSource = (): BuildEnvSource => ({
		env: initialEnv,
		mode: resolved?.mode,
		root:
			resolved?.envDir === false
				? undefined
				: (resolved?.envDir ?? resolved?.root),
	});
	const exposeProjectUrl = (
		config: ManifestPluginConfig | undefined,
		url: string | undefined
	): void => {
		const exposed = defaults.envNames.find((name) => name.startsWith('VITE_'));
		if (url && exposed && config?.env && ownsExposedEnv) {
			config.env[exposed] = url;
		}
	};
	const userConfigOptions = (): UserConfigProjectUrlOptions => ({
		alias: resolved?.resolve?.alias,
		env: initialEnv,
		envDir: resolved?.envDir ?? resolved?.root,
		envPrefix: resolved?.envPrefix,
		mode: resolved?.mode,
		readEnv: (name) => readBuildEnv([name], envSource()),
		root: resolved?.root,
	});
	const initProjectUrl = (config: ManifestPluginConfig): void => {
		const inspected =
			options.projectUrl === undefined && userConfigFile
				? inspectStaticUserConfigProjectUrl(userConfigFile, userConfigOptions())
				: undefined;
		userConfigProjectUrlResolved =
			inspected !== undefined && inspected.kind !== 'dynamic';
		userConfigProjectUrlPromise = undefined;
		const staticUrl = inspected?.kind === 'value' ? inspected.value : undefined;
		const envUrl = readBuildEnv(defaults.envNames, envSource());
		projectUrl = options.projectUrl ?? pickSharedProjectUrl(staticUrl, envUrl);
		exposeProjectUrl(config, projectUrl);
	};
	const ensureProjectUrl = async (): Promise<string | undefined> => {
		if (
			options.projectUrl !== undefined ||
			!userConfigFile ||
			userConfigProjectUrlResolved
		) {
			return projectUrl;
		}
		userConfigProjectUrlPromise ??= loadUserConfigProjectUrlResult(
			userConfigFile,
			userConfigOptions()
		);
		const result = await userConfigProjectUrlPromise;
		userConfigProjectUrlResolved = true;
		if (result.kind === 'value') {
			const envUrl = readBuildEnv(defaults.envNames, envSource());
			projectUrl = pickSharedProjectUrl(result.value, envUrl);
			exposeProjectUrl(resolved, projectUrl);
		} else if (result.kind === 'error') {
			logger().warn(
				`could not evaluate ${userConfigFile} for build-time projectUrl (${result.reason}). Falling back to plugin options or environment variables.`
			);
		}
		return projectUrl;
	};
	const policy = (): ManifestBuildPolicy => ({
		command: command(),
		envNames: defaults.envNames,
		envSource: envSource(),
		// The mode is set in app code, which the plugin can't read.
		failureHint:
			" If the app passes manifest({ source: 'runtime' }) or an absolute manifest({ manifestUrl }), pass `source: 'runtime'` to this plugin so the build skips this download.",
		label: defaults.label,
		logger: logger(),
		onBuildError: options.onBuildError,
		projectRoot: resolved?.root,
	});
	/**
	 * A server render or policies-session adapter reads the schema-3 manifest;
	 * a legacy single-page app's `manifest()` reads schema 2.
	 */
	const fetchSnapshot = async (): Promise<BuildSnapshot | undefined> => {
		try {
			await ensureProjectUrl();
			const source = { fetch: options.fetch, projectUrl };
			if (serverRendered || defaults.manifestSchema === 3) {
				return await loadV3ManifestForBuild(source, policy());
			}
			const snapshot = await loadManifestForBuild(source, policy());
			// Only a build knows the bundle uses `manifest()`: dev loads the
			// module for every mode.
			if (
				defaults.adviseHostedForLocation &&
				command() === 'build' &&
				snapshot &&
				manifestNeedsLocation(snapshot)
			) {
				logger().warn(LOCATION_ADVICE);
			}
			return snapshot;
		} catch (error) {
			generation = undefined;
			throw error;
		}
	};
	let manifestChecked = false;
	const loadSnapshot = (): Promise<BuildSnapshot | undefined> => {
		manifestChecked = true;
		generation ??= fetchSnapshot();
		return generation;
	};
	/**
	 * A bundle reads `projectUrl` but none is set: the hosted backend or
	 * `manifest()` without their own URL. Warns once rather than failing,
	 * because a mode that passes its own `projectUrl` still reads the
	 * build's as its default; one that does not throws when the app starts.
	 * A bundle that also reads the snapshot was already reported by its
	 * fetch.
	 */
	const reportMissingProjectUrl = (): void => {
		if (missingURLReported) {
			return;
		}
		missingURLReported = true;
		logger().warn(
			`no backend URL is set. A provider without \`projectUrl\`, and \`manifest()\` without its own, throw when the app starts. Pass projectUrl to the plugin or set ${defaults.envNames.join(' or ')}.`
		);
	};
	/** Warns once, for a multi-page app, why no page got the script. */
	const reportPrefetchSkipped = (reason: string): void => {
		// Only an app that asked for the script hears why it got none.
		if (prefetchSkipReported || options.initPrefetch === undefined) {
			return;
		}
		prefetchSkipReported = true;
		logger().warn(
			`initPrefetch: ${reason}, so index.html gets no \`/init\` script. It speeds up the hosted backend only.`
		);
	};
	/**
	 * Adds the `initPrefetch` script to `index.html`. A build runs this
	 * after `renderChunk`, so it knows whether the bundle reads the
	 * snapshot; dev can't tell, and always adds it.
	 */
	const addPrefetchScript = (html: string): string | undefined => {
		const { initPrefetch = true } = options;
		if (!initPrefetch || serverRendered) {
			return undefined;
		}
		if (!projectUrl) {
			if (options.initPrefetch !== undefined) {
				reportMissingProjectUrl();
			}
			return undefined;
		}
		if (runtimeOnly) {
			reportPrefetchSkipped(
				"`source: 'runtime'` means the app uses `manifest()`"
			);
			return undefined;
		}
		if (bundlesSnapshot) {
			reportPrefetchSkipped(
				'the bundle reads the snapshot, as `manifest()` does'
			);
			return undefined;
		}
		const prefetchOptions: PrefetchOptions =
			initPrefetch === true ? { projectUrl } : { ...initPrefetch, projectUrl };
		const script = `<script id="${PREFETCH_SCRIPT_ID}">${buildPrefetchScript({
			...prefetchOptions,
			sdkPackage: defaults.label,
		})}</script>`;
		const end = prefetchScriptOffset(html);
		if (end === undefined) {
			return `${script}\n${html}`;
		}
		const lineStart = html.lastIndexOf('\n', end - 1) + 1;
		const indent = /^[\t ]*/u.exec(html.slice(lineStart))?.[0] ?? '';
		return `${html.slice(0, end)}\n${indent}${script}${html.slice(end)}`;
	};
	/**
	 * Whether this build puts the stock banner's stylesheets in its pages,
	 * and so gives `@inth/react` the sheets' deferred modules: a production
	 * client build of HTML pages that get the `/v1/consent/init` script.
	 */
	const staticBannerOn = (): boolean => {
		const { initPrefetch = true } = options;
		return (
			options.staticBanner !== false &&
			command() === 'build' &&
			!serverRendered &&
			htmlInput &&
			Boolean(initPrefetch) &&
			Boolean(projectUrl) &&
			!runtimeOnly
		);
	};
	let manifestForBanner:
		| Promise<V3Manifest | ConsentManifest | undefined>
		| undefined;
	const loadManifestForBanner = (): Promise<
		V3Manifest | ConsentManifest | undefined
	> => {
		manifestChecked = true;
		manifestForBanner ??= loadBannerManifestForBuild(
			{ fetch: options.fetch, projectUrl },
			{
				...policy(),
				bestEffort: (reason) =>
					`staticBanner: could not fetch the consent manifest (${reason}), so index.html gets no static banner. The app renders its banner as before.`,
			}
		);
		return manifestForBanner;
	};
	/**
	 * Adds the banner's stylesheets to a page whose entry imports the stock
	 * banner, and the banner itself when the page got the `/v1/consent/init` script.
	 */
	const loadBannerRenderer = (
		chunk: StaticBannerChunk,
		bundle: Readonly<Record<string, StaticBannerChunk>>
	): Promise<StaticBannerRenderer | undefined> => {
		if (defaults.staticBanner) {
			const found = defaults.staticBanner.findBanner(chunk, bundle);
			return Promise.resolve(
				found ? defaults.staticBanner.loadRenderer(found) : undefined
			);
		}
		const reactRoot = findPageBanner(chunk, bundle);
		return reactRoot
			? loadStaticBannerRenderer(reactRoot)
			: Promise.resolve(undefined);
	};
	const addStaticBanner = async (
		html: string,
		context: ManifestHtmlContext | undefined,
		prefetched: boolean
	): Promise<string | undefined> => {
		const { bundle, chunk } = context ?? {};
		if (!(chunk && bundle && staticBannerOn())) {
			return undefined;
		}
		const renderer = await loadBannerRenderer(chunk, bundle);
		if (!renderer) {
			return undefined;
		}
		const manifest = prefetched ? await loadManifestForBanner() : undefined;
		const language =
			/<html\s[^>]*\blang=["']?[a-z]{2,3}/iu
				.exec(html)?.[0]
				.slice(-3)
				.replace(/^[^a-z]/iu, '')
				.toLowerCase() ?? 'en';
		const bannerOptions = {
			language,
			storageKey:
				typeof options.initPrefetch === 'object'
					? options.initPrefetch.storageKey
					: undefined,
		};
		let banner: Awaited<ReturnType<typeof renderV3StaticBannerHtml>>;
		if (manifest) {
			banner =
				'schema' in manifest && manifest.schema === 3
					? await renderV3StaticBannerHtml(renderer, manifest, bannerOptions)
					: renderStaticBannerHtml(
							renderer,
							manifest as ConsentManifest,
							bannerOptions
						);
		}
		return injectStaticBanner(html, {
			banner: banner?.html,
			// Only the container the banner shows, when the renderer can say.
			sheets: (defaults.staticBanner?.renderSheets ?? renderStaticBannerSheets)(
				renderer.staticBannerSheets?.(banner?.html) ??
					renderer.STATIC_BANNER_SHEETS
			),
		});
	};
	const plugin: ConsentManifestPlugin = {
		apply: (_config: unknown, environment: { isPreview?: boolean }) =>
			!environment.isPreview,
		buildStart: async () => {
			// `vite build --watch` reuses the plugin: each rebuild decides anew.
			bundlesSnapshot = false;
			generation = undefined;
			manifestChecked = false;
			if (resolved) {
				initProjectUrl(resolved);
			}
			await ensureProjectUrl();
			if (command() === 'build' && projectUrl && runtimeOnly) {
				manifestChecked = true;
				await verifyProjectClaimedForBuild(
					{ fetch: options.fetch, projectUrl },
					{
						command: 'build',
						label: defaults.label,
						logger: logger(),
						skipIfNoLocalBreadcrumb: { rootDir: resolved?.root },
					}
				);
			}
		},
		config(this, userConfig, env) {
			const base = {
				optimizeDeps: {
					exclude: [
						...generatedIds,
						...(userConfigId ? [userConfigId] : []),
						...(defaults.sourcePackages ?? []),
					],
				},
				ssr: { noExternal: [...importers] },
			};
			// Server-rendered adapters and adapters with their own first-load
			// chunking keep their framework's chunking.
			if (
				defaults.consentChunkGroups === false ||
				// A function decides once the config is resolved; see
				// `configResolved`.
				defaults.serverRendered === true ||
				!shouldGroupConsentChunks(
					this as ConsentManifestConfigContext | undefined,
					userConfig,
					env
				)
			) {
				return base;
			}
			return {
				...base,
				...consentChunkGroupsConfig(userConfig, [...chunkGroups]),
			};
		},
		configResolved: (config: ManifestPluginConfig) => {
			resolved = config;
			userConfigFile =
				userConfigId && config.root ? findUserConfig(config.root) : undefined;
			const exposed = defaults.envNames.find((name) =>
				name.startsWith('VITE_')
			);
			initialEnv = config.env ? { ...config.env } : undefined;
			ownsExposedEnv = Boolean(exposed && config.env && !config.env[exposed]);
			userConfigProjectUrlResolved = false;
			userConfigProjectUrlPromise = undefined;
			// The resolved inputs, after every plugin's `config` hook: a
			// framework plugin that builds its own entries sets them there.
			htmlInput = !config.build?.ssr && buildsHtml(config);
			// An unknown `onBuildError` is a setup mistake: report it now, not
			// only when a bundle reads the snapshot.
			resolveManifestBuildErrorMode(
				options.onBuildError,
				defaults.label,
				envSource()
			);
			if (
				options.source !== undefined &&
				options.source !== 'build' &&
				!runtimeOnly
			) {
				throw new Error(
					`${defaults.label}: source must be 'build' or 'runtime', received ${JSON.stringify(options.source)}.`
				);
			}
			const { serverRendered: rendered = false } = defaults;
			serverRendered =
				typeof rendered === 'function' ? rendered(config) : rendered;
			if (
				defaults.consentChunkGroups !== false &&
				serverRendered &&
				typeof rendered === 'function'
			) {
				// Server-rendered adapters keep their framework's chunking.
				dropConsentChunkGroup(config, chunkGroups);
			}
			if (serverRendered && options.initPrefetch) {
				logger().warn(
					'initPrefetch has no effect in a server-rendered app, which resolves consent on the server.'
				);
			}
			initProjectUrl(config);
		},
		enforce: 'pre' as const,
		generateBundle: async () => {
			await ensureProjectUrl();
			if (command() === 'build' && projectUrl && !manifestChecked) {
				manifestChecked = true;
				await verifyProjectClaimedForBuild(
					{ fetch: options.fetch, projectUrl },
					{
						command: 'build',
						label: defaults.label,
						logger: logger(),
						skipIfNoLocalBreadcrumb: { rootDir: resolved?.root },
					}
				);
			}
		},
		async load(
			this: unknown,
			id: string,
			loadOptions?: { ssr?: boolean }
		): Promise<string | undefined> {
			if (id !== VIRTUAL_GENERATED_ID) {
				return undefined;
			}
			if (!resolved) {
				throw new Error(
					`${defaults.label}: Vite loaded ${GENERATED_MODULE_ID} before the plugin read its configuration.`
				);
			}
			await ensureProjectUrl();
			const context = this as ManifestPluginContext | undefined;
			const consumer =
				context?.environment?.config?.consumer ??
				(loadOptions?.ssr ? 'server' : 'client');
			const clientStub = serverRendered && consumer === 'client';
			if (command() === 'dev') {
				return renderGeneratedModule(
					{
						projectUrl,
						snapshot:
							clientStub || runtimeOnly ? undefined : await loadSnapshot(),
					},
					{ clientStub, serverRendered }
				);
			}
			let snapshotLine = `export const snapshot = ${placeholderExpression(PLACEHOLDERS.snapshot)};`;
			if (clientStub) {
				snapshotLine =
					'// The snapshot stays on the server; the browser bundle never gets it.\nexport const snapshot = undefined;';
			} else if (runtimeOnly) {
				snapshotLine =
					"// source: 'runtime': the app reads the manifest at runtime.\nexport const snapshot = undefined;";
			}
			const lines = [
				'// Written by the Inth build integration. Do not edit.',
				'// The build fills in what the bundle still reads after tree-shaking.',
				`export const projectUrl = ${
					projectUrl === undefined
						? placeholderExpression(PLACEHOLDERS.projectUrl)
						: JSON.stringify(projectUrl)
				};`,
				snapshotLine,
				'',
			];
			return lines.join('\n');
		},
		name: 'inth:consent-manifest',
		async renderChunk(code: string) {
			const readsSnapshot = code.includes(PLACEHOLDERS.snapshot);
			const readsProjectUrl = code.includes(PLACEHOLDERS.projectUrl);
			if (!(readsSnapshot || readsProjectUrl)) {
				return null;
			}
			let rendered = code;
			if (readsSnapshot) {
				bundlesSnapshot = true;
				const snapshot = await loadSnapshot();
				// One line, so the chunk's line mappings stay valid.
				rendered = rendered.replace(
					placeholderPattern(PLACEHOLDERS.snapshot),
					() => {
						if (!snapshot) {
							return 'void 0';
						}
						const json = JSON.stringify(snapshot);
						return serverRendered
							? serverSnapshotExpression(json)
							: `(${json})`;
					}
				);
			}
			if (readsProjectUrl) {
				await ensureProjectUrl();
				if (!(projectUrl || readsSnapshot)) {
					reportMissingProjectUrl();
				}
				rendered = rendered.replace(
					placeholderPattern(PLACEHOLDERS.projectUrl),
					projectUrl === undefined ? 'void 0' : JSON.stringify(projectUrl)
				);
			}
			if (
				Object.values(PLACEHOLDERS).some((token) => rendered.includes(token))
			) {
				throw new Error(
					`${defaults.label}: the bundler rewrote the ${GENERATED_MODULE_ID} stand-ins, so the build cannot fill them in.`
				);
			}
			return { code: rendered, map: null };
		},
		resolveId(
			this: unknown,
			id: string,
			importer?: string,
			resolveOptions?: { ssr?: boolean }
		): Promise<string | undefined> | string | undefined {
			if (generatedIds.includes(id)) {
				return VIRTUAL_GENERATED_ID;
			}
			if (id === userConfigId && userConfigFile) {
				return userConfigFile;
			}
			const context = this as ManifestPluginResolveContext | undefined;
			const isServer =
				Boolean(resolveOptions?.ssr) ||
				context?.environment?.config?.consumer === 'server';
			if (isServer) {
				return undefined;
			}
			if (staticBannerOn()) {
				const clientModule =
					defaults.staticBanner?.resolveClientModule?.(id, importer) ??
					clientBannerPath(id, importer);
				if (clientModule) {
					return clientModule;
				}
			}
			const deferred =
				serverRendered || staticBannerOn()
					? deferredSheetSpecifier(id, importer)
					: undefined;
			if (!(deferred && context?.resolve)) {
				return undefined;
			}
			// A `@inth/sdk/ui` without the deferred module keeps the sheet's text.
			return (async () =>
				(await context.resolve?.(deferred, importer, { skipSelf: true }))
					?.id)();
		},
		async transformIndexHtml(
			html: string,
			context?: ManifestHtmlContext
		): Promise<string | undefined> {
			const prefetched = addPrefetchScript(html);
			const withBanner = await addStaticBanner(
				prefetched ?? html,
				context,
				prefetched !== undefined
			);
			return withBanner ?? prefetched;
		},
	};
	if (dialogChunks) {
		plugin.options = dialogChunks.options;
		plugin.outputOptions = dialogChunks.outputOptions;
	}
	return plugin;
};

/**
 * Serves the deployment's consent manifest as `@inth/sdk/generated`, for
 * single-page apps (React, Solid, plain JavaScript). Import `snapshot` from
 * there; no file is written into the app. The manifest is fetched only when
 * the bundle reads `snapshot`, as `manifest()` does, so hosted and
 * testing builds never depend on the backend.
 *
 * A failed fetch stops `vite build` and warns in `vite dev`, where
 * `snapshot` is `undefined`. Set `onBuildError` or `INTH_ON_BUILD_ERROR` to
 * change that. When the policy depends on the visitor's location, it warns
 * and suggests the hosted backend, since the browser's `manifest()` then still asks
 * the backend's `/v1/consent/init` unless the page passes `inputs` or `geoUrl`. With
 * an absolute `manifest({ manifestUrl })` or
 * `manifest({ source: 'runtime' })`, pass `source: 'runtime'` here too, so
 * the build never fetches a snapshot the app would discard.
 *
 * @param options - Backend URL, `onBuildError` and `source`. `projectUrl`
 * defaults to `VITE_INTH_PROJECT_URL`.
 * @returns A Vite plugin, compatible with React, Vue, Svelte and Solid builds.
 * @throws {Error} When the fetch fails in `'fail'` mode, stopping Vite.
 * @example
 * ```ts
 * import { consentManifest } from '@inth/sdk/build';
 * // Reads VITE_INTH_PROJECT_URL, for example from `.env`.
 * export default { plugins: [consentManifest()] };
 * ```
 */
export const consentManifest = (
	options: ConsentManifestPluginOptions = {}
): ConsentManifestPlugin =>
	createConsentManifestPlugin(options, {
		adviseHostedForLocation: true,
		envNames: ['VITE_INTH_PROJECT_URL'],
		label: '@inth/sdk/build',
	});
