import { existsSync, realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname } from 'node:path';

import {
	assertManifestClaimedForBuild,
	createDialogChunkPlugin,
	isTemporarySandboxUrl,
	legacyEnvName,
	readBuildEnvEntry,
	UnclaimedSandboxBuildError,
	verifyProjectClaimedForBuild,
} from '@inth/sdk/build';
import type { BuildEnvSource } from '@inth/sdk/build';
import { isIABConfigured } from '@inth/sdk/runtime';
import { defaultConsentConfig } from '@inth/sdk/schema/config';
import { parseV3Manifest, V3_ROUTES } from '@inth/sdk/schema/v3';
import type { V3Manifest } from '@inth/sdk/schema/v3';
import {
	DEFAULT_CONSENT_ROUTE_PREFIX,
	normalizeRoutePrefix,
} from '@inth/sdk/server';
import {
	DEVTOOLS_ICON_ROUTE,
	DEVTOOLS_PAGE_ROUTE,
	NUXT_PROJECT_URL_ENV,
	NUXT_SERVER_PROJECT_URL_ENV,
	readNuxtMode,
	readNuxtRoutePrefix,
} from '@inth/vue/nuxt';
import type { NuxtManifestMode, NuxtMode } from '@inth/vue/nuxt';
import {
	addComponent,
	addImports,
	addPlugin,
	addServerHandler,
	addServerPlugin,
	addTemplate,
	addTypeTemplate,
	addVitePlugin,
	createResolver,
	defineNuxtModule,
	useLogger,
} from '@nuxt/kit';
import type { Nuxt, NuxtModule } from '@nuxt/schema';
import { defu } from 'defu';
import { joinURL } from 'ufo';
import type { Plugin as VitePlugin } from 'vite';

import { collectStyleSources } from './collect-style-sources';
import { GLOBAL_COMPONENTS } from './global-components';
import { consentPackageDirs, groupConsentChunks } from './group-consent-chunks';
import type { InthNuxtConfig, ModuleOptions } from './nuxt-options';
import { bannerOnlyFiles } from './prefetch/banner-only-files';
import { breakEntryImportCycles } from './prefetch/break-entry-import-cycles';
import { createPackageCheck } from './prefetch/create-package-check';
import { preloadBrowserResolver } from './prefetch/preload-browser-resolver';
import { preloadDeferredEngine } from './prefetch/preload-deferred-engine';
import { stopPrefetchingConsentChunks } from './prefetch/stop-prefetching-consent-chunks';
import { preloadInlinedConsentStyles } from './preload-inlined-consent-styles';
import { readComposableExports } from './read-composable-exports';
import type { LegacyProjectUrlEnv } from './runtime/server/apply-legacy-project-url';
import type { BuiltOptions } from './runtime/server/build-options.model';
import type { StyleSourceIndex } from './style-sources.model';

export { hosted, type HostedMode } from '@inth/sdk/modes';
export { policyPacks, type PolicyPacksOptions } from '@inth/sdk/session';
export { defineTheme, type Theme } from '@inth/sdk/ui/theme';
export type {
	NuxtManifestMode as ManifestMode,
	NuxtMode as ConsentMode,
} from '@inth/vue/nuxt';
// The types of the components and composables the module registers, so a
// Nuxt app needs only this package.
// oxlint-disable-next-line oxc/no-barrel-file -- Type-only: nothing loads at runtime.
export type * from '@inth/vue';

export type {
	InthNuxtAppConfig,
	InthNuxtConfig,
	ConsentModuleOptions,
	ModuleOptions,
} from './nuxt-options';

/** Options for {@link manifest} in `nuxt.config.ts`. */
export type ManifestModeOptions = Omit<NuxtManifestMode, 'type'>;

/**
 * Resolve the visitor's policy from the backend's schema-3 consent manifest
 * and `/v1/consent/wording` on the policies session, falling back to
 * `/v1/consent/init`.
 */
export const manifest = function manifest(
	options: ManifestModeOptions = {}
): NuxtManifestMode {
	return { ...options, type: 'manifest' };
};

interface DevToolsCustomTab {
	category?: 'app';
	icon?: string;
	name: string;
	title: string;
	view: { src: string; type: 'iframe' };
}

const isNuxtDevToolsEnabled = (nuxt: Nuxt): boolean => {
	const { devtools } = nuxt.options;
	return typeof devtools === 'boolean' ? devtools : devtools?.enabled !== false;
};

const addDevToolsTab = (
	nuxt: Nuxt,
	resolve: (path: string) => string
): void => {
	const handler = resolve('./runtime/server/devtools.get');
	addServerHandler({ handler, method: 'get', route: DEVTOOLS_PAGE_ROUTE });
	addServerHandler({ handler, method: 'get', route: DEVTOOLS_ICON_ROUTE });
	addPlugin(
		{ mode: 'client', src: resolve('./runtime/devtools/plugin.nuxt') },
		{ append: true }
	);
	const { baseURL } = nuxt.options.app;
	const hook = nuxt.hook as unknown as (
		name: 'devtools:customTabs',
		callback: (tabs: DevToolsCustomTab[]) => void
	) => void;
	hook('devtools:customTabs', (tabs) => {
		tabs.push({
			category: 'app',
			icon: joinURL(baseURL, DEVTOOLS_ICON_ROUTE),
			name: 'inth',
			title: 'Inth',
			view: { src: joinURL(baseURL, DEVTOOLS_PAGE_ROUTE), type: 'iframe' },
		});
	});
};

const renderSnapshotModule = (snapshot: V3Manifest | undefined): string =>
	`export default ${snapshot ? JSON.stringify(snapshot) : 'undefined'};`;

const nuxtEnvSource = (nuxt: Nuxt): BuildEnvSource => ({
	mode: nuxt.options.dev ? 'development' : 'production',
	root: nuxt.options.rootDir,
});

type ProjectUrlSource = 'option' | 'env' | 'legacy-env' | 'none';

const fillProjectUrlFromEnv = (
	options: ModuleOptions,
	nuxt: Nuxt
): ProjectUrlSource => {
	if (options.projectUrl !== undefined) {
		return 'option';
	}
	const found = readBuildEnvEntry([NUXT_PROJECT_URL_ENV], nuxtEnvSource(nuxt));
	if (!found) {
		return 'none';
	}
	options.projectUrl = found.value;
	return found.name === NUXT_PROJECT_URL_ENV ? 'env' : 'legacy-env';
};

const legacyProjectUrlEnv = (source: ProjectUrlSource): LegacyProjectUrlEnv[] =>
	(
		[
			['public', NUXT_PROJECT_URL_ENV],
			['server', NUXT_SERVER_PROJECT_URL_ENV],
		] as const
	).flatMap(([scope, name]) => {
		const legacy = legacyEnvName(name);
		const applies =
			scope === 'server' || source === 'legacy-env' || source === 'none';
		return legacy && applies ? [{ legacy, name, scope }] : [];
	});

const checkRoutePrefix = function checkRoutePrefix(
	options: ModuleOptions
): string | false {
	if (options.routePrefix === false) {
		return false;
	}
	return normalizeRoutePrefix(
		'@inth/nuxt',
		options.routePrefix ?? DEFAULT_CONSENT_ROUTE_PREFIX
	);
};

const BUILD_MANIFEST_TIMEOUT_MS = 10_000;

const resolveBuildErrorMode = (
	onBuildError: ModuleOptions['onBuildError'],
	envSource: BuildEnvSource
): 'fail' | 'runtime' => {
	const fromEnv = readBuildEnvEntry(['INTH_ON_BUILD_ERROR'], envSource);
	const raw = fromEnv ? fromEnv.value : onBuildError;
	if (raw === undefined) {
		return 'runtime';
	}
	if (raw === 'fail' || raw === 'runtime') {
		return raw;
	}
	throw new Error(
		`@inth/nuxt: onBuildError must be 'runtime' or 'fail', received ${JSON.stringify(raw)}.`
	);
};

const fetchV3BuildManifest = async function fetchV3BuildManifest(
	projectUrl: string,
	isProdBuild: boolean
): Promise<V3Manifest> {
	const url = new URL(projectUrl);
	url.pathname = `${url.pathname.replace(/\/+$/u, '')}${V3_ROUTES.manifest}`;
	const response = await globalThis.fetch(url.href, {
		headers: { accept: 'application/json' },
		method: 'GET',
		signal: AbortSignal.timeout(BUILD_MANIFEST_TIMEOUT_MS),
	});
	if (response.status === 410 && isProdBuild) {
		const text = await response.text().catch(() => '');
		if (isTemporarySandboxUrl(projectUrl) || text.includes('sandbox_expired')) {
			assertManifestClaimedForBuild(
				{ unclaimed: { expiresAt: 'expired' } },
				{ command: 'build', label: '@inth/nuxt' }
			);
		}
	}
	if (!response.ok) {
		throw new Error(
			`manifest request failed with HTTP ${response.status} ${response.statusText}`.trim()
		);
	}
	return parseV3Manifest(await response.json());
};

/**
 * The manifest URL a runtime-sourced manifest mode names, when it is an
 * absolute http(s) URL the build can probe.
 */
const absoluteRuntimeManifestUrl = (mode: NuxtMode): string | undefined => {
	if (mode.type !== 'manifest' || mode.source !== 'runtime') {
		return undefined;
	}
	const raw = 'manifestUrl' in mode ? mode.manifestUrl : undefined;
	return typeof raw === 'string' && /^https?:\/\//iu.test(raw)
		? raw
		: undefined;
};

/**
 * The project URLs a production build probes for a claim. The public URLs
 * count only when the build did not already fetch the manifest itself. Server
 * runtime config reads NUXT_INTH_PROJECT_URL independently of the public
 * projectUrl, so a different server URL is always checked.
 */
const claimProbeProjectUrls = (
	mode: NuxtMode,
	publicUrls: readonly (string | undefined)[],
	serverProjectUrl: string | undefined
): string[] => {
	const urls = new Set<string>();
	const shouldProbeProjects =
		mode.type !== 'manifest' ||
		mode.source === 'runtime' ||
		Boolean(mode.snapshot);
	for (const url of shouldProbeProjects ? publicUrls : []) {
		if (url) {
			urls.add(url);
		}
	}
	if (serverProjectUrl) {
		urls.add(serverProjectUrl);
	}
	return [...urls];
};

const verifySkippedNuxtClaim = async (
	mode: NuxtMode,
	projectUrl: string | undefined,
	nuxt: Nuxt,
	logger: ReturnType<typeof useLogger>
): Promise<void> => {
	const isProdBuild = !nuxt.options._prepare && !nuxt.options.dev;
	if (!isProdBuild) {
		return;
	}
	if (mode.type === 'manifest' && mode.snapshot) {
		assertManifestClaimedForBuild(mode.snapshot, {
			command: 'build',
			label: '@inth/nuxt',
		});
	}
	const serverProjectUrl = readBuildEnvEntry(
		[NUXT_SERVER_PROJECT_URL_ENV],
		nuxtEnvSource(nuxt)
	)?.value;
	const modeProjectUrl =
		'projectUrl' in mode && mode.projectUrl ? mode.projectUrl : undefined;
	const absoluteManifestUrl = absoluteRuntimeManifestUrl(mode);
	const claimPolicy = {
		command: 'build' as const,
		label: '@inth/nuxt',
		logger: {
			info: (message: string) => logger.info(message),
			warn: (message: string) => logger.warn(message),
		},
		mode,
		skipIfNoLocalBreadcrumb: { rootDir: nuxt.options.rootDir },
	};
	const candidateProjectUrls = claimProbeProjectUrls(
		mode,
		[modeProjectUrl, projectUrl],
		serverProjectUrl === projectUrl ? undefined : serverProjectUrl
	);
	await Promise.all(
		candidateProjectUrls.map((candidateUrl) =>
			verifyProjectClaimedForBuild({ projectUrl: candidateUrl }, claimPolicy)
		)
	);
	if (absoluteManifestUrl) {
		await verifyProjectClaimedForBuild(
			{
				manifestUrl: absoluteManifestUrl,
				projectUrl: modeProjectUrl ?? projectUrl,
			},
			claimPolicy
		);
	}
};

const resolveSnapshots = async function resolveSnapshots(
	mode: NuxtMode,
	projectUrl: string | undefined,
	onBuildError: ModuleOptions['onBuildError'],
	nuxt: Nuxt
): Promise<{
	clientSnapshot: V3Manifest | undefined;
	serverSnapshot: V3Manifest | undefined;
}> {
	const logger = useLogger('@inth/nuxt');
	const isProdBuild = !nuxt.options._prepare && !nuxt.options.dev;
	await verifySkippedNuxtClaim(mode, projectUrl, nuxt, logger);
	if (mode.type !== 'manifest') {
		return { clientSnapshot: undefined, serverSnapshot: undefined };
	}
	const errorMode = resolveBuildErrorMode(onBuildError, nuxtEnvSource(nuxt));
	let serverSnapshot = mode.snapshot;
	if (!serverSnapshot && !nuxt.options._prepare && mode.source !== 'runtime') {
		if (!projectUrl) {
			const message = `no backend URL is set, so ${nuxt.options.dev ? 'dev' : 'the build'} cannot fetch the schema-3 consent manifest. Pass projectUrl or set ${NUXT_PROJECT_URL_ENV}.`;
			if (errorMode === 'fail') {
				throw new Error(`@inth/nuxt: ${message}`);
			}
			logger.warn(message);
		} else if (/^https?:\/\//iu.test(projectUrl)) {
			try {
				serverSnapshot = await fetchV3BuildManifest(projectUrl, isProdBuild);
				if (isProdBuild && serverSnapshot) {
					assertManifestClaimedForBuild(serverSnapshot, {
						command: 'build',
						label: '@inth/nuxt',
					});
				}
			} catch (error) {
				if (error instanceof UnclaimedSandboxBuildError) {
					throw error;
				}
				if (isProdBuild && errorMode !== 'fail') {
					await verifyProjectClaimedForBuild(
						{ projectUrl },
						{
							command: 'build',
							label: '@inth/nuxt',
							logger,
							mode,
							skipIfNoLocalBreadcrumb: { rootDir: nuxt.options.rootDir },
						}
					);
				}
				const reason = error instanceof Error ? error.message : String(error);
				const message = `could not fetch the schema-3 consent manifest from ${projectUrl} (${reason}).`;
				if (errorMode === 'fail') {
					throw new Error(`@inth/nuxt: ${message}`, { cause: error });
				}
				logger.warn(`${message} The server will fetch it at runtime instead.`);
			}
		} else {
			logger.info(
				`skipped the consent manifest fetch because ${JSON.stringify(projectUrl)} is not an absolute http(s) URL, so the server fetches the policy at runtime.`
			);
		}
	}
	return {
		clientSnapshot: mode.resolve === 'browser' ? serverSnapshot : undefined,
		serverSnapshot,
	};
};

const warnStaticServerResolution = function warnStaticServerResolution(
	mode: NuxtMode,
	nuxt: Nuxt
): void {
	const { _generate: generate } = nuxt.options as { _generate?: boolean };
	if (
		(generate || nuxt.options.nitro.static) &&
		!nuxt.options._prepare &&
		mode.type === 'manifest' &&
		mode.resolve !== 'browser'
	) {
		useLogger('@inth/nuxt').warn(
			"`nuxt generate` deploys no server, so `manifest()` cannot resolve the policy there. Set `inth: { mode: manifest({ resolve: 'browser' }), routePrefix: false }`, or use `mode: hosted()`."
		);
	}
};

const assertValidMode = function assertValidMode(
	mode: unknown,
	projectUrl: string | undefined,
	checkBackend: boolean
): NuxtMode {
	const resolved = readNuxtMode({ mode: mode as NuxtMode | undefined });
	if (
		typeof resolved !== 'object' ||
		resolved === null ||
		(resolved.type !== 'manifest' &&
			resolved.type !== 'hosted' &&
			resolved.type !== 'testing')
	) {
		throw new TypeError(
			'@inth/nuxt: `mode` must be manifest() or hosted() from @inth/nuxt, or testing() from @inth/nuxt/testing.'
		);
	}
	if (!checkBackend || resolved.type === 'testing') {
		return resolved;
	}
	const hostedUrl =
		resolved.type === 'hosted'
			? (resolved as { projectUrl?: string }).projectUrl
			: undefined;
	if (projectUrl === undefined && hostedUrl === undefined) {
		throw new TypeError(
			`@inth/nuxt: ${resolved.type}() needs a backend URL. Set ${NUXT_PROJECT_URL_ENV}, or \`inth.projectUrl\` in nuxt.config.ts.`
		);
	}
	return resolved;
};

const browserModeOf = function browserModeOf(mode: NuxtMode): NuxtMode {
	if (mode.type !== 'manifest') {
		return mode;
	}
	const { snapshot: _snapshot, source: _source, ...rest } = mode;
	return rest;
};

const publishOptions = function publishOptions(
	options: Omit<ModuleOptions, 'devtools' | 'onBuildError'>,
	built: BuiltOptions,
	nuxt: Nuxt
): void {
	const existing = nuxt.options.runtimeConfig.public.inth as
		| Record<string, unknown>
		| undefined;
	for (const name of ['mode', 'routePrefix'] as const) {
		if (
			existing?.[name] !== undefined &&
			JSON.stringify(existing[name]) !== JSON.stringify(built[name])
		) {
			useLogger('@inth/nuxt').warn(
				`\`runtimeConfig.public.inth.${name}\` is ignored: the build uses \`inth.${name}\` (${JSON.stringify(built[name])}). Set it there.`
			);
		}
	}
	const { mode: _mode, routePrefix: _routePrefix, ...rest } = existing ?? {};
	const published: Record<string, unknown> = defu(rest, options);
	published.mode = built.mode;
	published.routePrefix = built.routePrefix;
	const publicRuntimeConfig: Record<string, unknown> =
		nuxt.options.runtimeConfig.public;
	publicRuntimeConfig.inth = published;
};

const SNAPSHOT_MODULES = [
	[
		'#inth/manifest-snapshot',
		'The server schema-3 manifest snapshot for the consent route.',
	],
	[
		'#@inth/sdk/server-manifest-snapshot',
		'The server schema-3 manifest snapshot for server first paint.',
	],
	[
		'#inth/client-manifest-snapshot',
		"The schema-3 manifest snapshot for `manifest({ resolve: 'browser' })`; otherwise `undefined`.",
	],
] as const;

const module: NuxtModule<ModuleOptions> = defineNuxtModule<ModuleOptions>({
	defaults: () => ({
		...defaultConsentConfig,
		devtools: true,
		routePrefix: DEFAULT_CONSENT_ROUTE_PREFIX,
	}),
	meta: {
		configKey: 'inth',
		name: '@inth/nuxt',
	},
	async setup({ devtools, onBuildError, ...options }, nuxt) {
		const raw = options as Record<string, unknown>;
		if (raw.userConsent !== undefined) {
			throw new Error(
				'@inth/nuxt: `userConsent` has been removed. Use `readVerifiedState()` + `resolveFirstPaint()` (`firstPaintInput.state`) from "@inth/sdk/session" on the server, and `user: { externalId, identityToken }` on the client.'
			);
		}
		if (raw.prefetch !== undefined) {
			throw new Error(
				'@inth/nuxt: `prefetch` has been removed. The policies session reads `/v1/consent/init` directly, or use `resolveFirstPaint()` / `firstPaintForRequest()` from "@inth/sdk/session" for server first paint.'
			);
		}

		const projectUrlSource = fillProjectUrlFromEnv(options, nuxt);
		const configured = (nuxt.options as { inth?: Partial<InthNuxtConfig> })
			.inth;
		if (configured?.colorScheme === null) {
			options.colorScheme = null;
		}
		const resolver = createResolver(import.meta.url);
		const runtime = createResolver(
			dirname(createRequire(import.meta.url).resolve('@inth/vue/vite'))
		);

		const mode = assertValidMode(
			options.mode,
			options.projectUrl,
			!nuxt.options._prepare
		);
		options.routePrefix = checkRoutePrefix(options);
		const routePrefix = readNuxtRoutePrefix({ ...options, mode });
		warnStaticServerResolution(mode, nuxt);
		const { clientSnapshot, serverSnapshot } = await resolveSnapshots(
			mode,
			options.projectUrl,
			onBuildError,
			nuxt
		);

		nuxt.options.alias['#inth/composables'] = ['index.ts', 'index.js']
			.map((file) => runtime.resolve(`./runtime/composables/${file}`))
			.find((path) => existsSync(path)) as string;

		nuxt.options.runtimeConfig.inth = defu(
			nuxt.options.runtimeConfig.inth ?? {},
			{
				projectUrl: '',
				ssr: nuxt.options.ssr !== false,
			}
		);

		nuxt.options.nitro.virtual ||= {};
		nuxt.options.nitro.virtual['#inth/manifest-snapshot'] = () =>
			renderSnapshotModule(serverSnapshot);
		nuxt.options.alias['#@inth/sdk/server-manifest-snapshot'] = addTemplate({
			filename: 'inth-server-manifest-snapshot.mjs',
			getContents: () => renderSnapshotModule(serverSnapshot),
		}).dst;
		nuxt.options.alias['#inth/client-manifest-snapshot'] = addTemplate({
			filename: 'inth-client-manifest-snapshot.mjs',
			getContents: () => renderSnapshotModule(clientSnapshot),
		}).dst;

		const built: BuiltOptions = {
			mode: browserModeOf(mode),
			routePrefix: options.routePrefix ?? false,
		};
		publishOptions(options, built, nuxt);

		nuxt.options.build.transpile.push('@inth/vue');
		for (const runtimeDir of [
			runtime.resolve(),
			resolver.resolve('./runtime'),
		]) {
			nuxt.options.build.transpile.push(runtimeDir);
			try {
				const realRuntimeDir = realpathSync(runtimeDir);
				if (realRuntimeDir !== runtimeDir) {
					nuxt.options.build.transpile.push(realRuntimeDir);
				}
			} catch {
				// Already registered above.
			}
		}

		if (routePrefix !== undefined) {
			addServerHandler({
				handler: resolver.resolve('./runtime/server/consent-route'),
				route: `${routePrefix}/**`,
			});
		}

		const optionTypes = ['nuxt-options.ts', 'module.d.mts']
			.map((file) => resolver.resolve(`./${file}`))
			.find((path) => existsSync(path));
		if (optionTypes) {
			const specifier = optionTypes
				.replace(/\.ts$/u, '')
				.replace(/\.d\.mts$/u, '.mjs');
			addTypeTemplate(
				{
					filename: 'types/inth-app-config.d.ts',
					getContents: () =>
						[
							`import type { InthNuxtAppConfig } from ${JSON.stringify(specifier)};`,
							'',
							"declare module '@nuxt/schema' {",
							'\tinterface CustomAppConfig {',
							'\t\t/** Inth options, merged over the `inth` module options. */',
							'\t\tinth?: Partial<InthNuxtAppConfig>;',
							'\t}',
							'\tinterface AppConfigInput {',
							'\t\t/** Inth options, merged over the `inth` module options. */',
							'\t\tinth?: Partial<InthNuxtAppConfig>;',
							'\t}',
							'}',
							'',
							'export {};',
							'',
						].join('\n'),
				},
				{ nitro: true, nuxt: true }
			);
			addTypeTemplate(
				{
					filename: 'types/inth-manifest-snapshot.d.ts',
					getContents: () =>
						SNAPSHOT_MODULES.flatMap(([id, description]) => [
							`declare module '${id}' {`,
							"\timport type { V3Manifest } from '@inth/sdk/schema/v3';",
							'',
							`\t/** ${description} */`,
							'\tconst manifest: V3Manifest | undefined;',
							'\texport default manifest;',
							'}',
							'',
						]).join('\n'),
				},
				{ nitro: true, nuxt: true }
			);
		}

		addPlugin(runtime.resolve('./runtime/plugin.nuxt'));
		nuxt.options.nitro.virtual['#@inth/sdk/build-options'] = () =>
			`export default ${JSON.stringify(built)};\n`;
		addServerPlugin(resolver.resolve('./runtime/server/build-options.nuxt'));

		let bannerFiles: string[] = [];
		nuxt.options.nitro.virtual['#inth/banner-preload-files'] = () =>
			`export default ${JSON.stringify(bannerFiles)};\n`;
		addServerPlugin(
			runtime.resolve('./runtime/server/banner-preload-priority.nuxt')
		);

		const legacyEnv = legacyProjectUrlEnv(projectUrlSource);
		nuxt.options.nitro.virtual['#inth/legacy-project-url-env'] = () =>
			`export default ${JSON.stringify(legacyEnv)};\n`;
		addServerPlugin(
			resolver.resolve('./runtime/server/legacy-project-url.nuxt')
		);

		const styleSources: StyleSourceIndex = new Map();
		addVitePlugin(() => collectStyleSources(styleSources), {
			dev: false,
			server: false,
		});
		addVitePlugin(() => createDialogChunkPlugin() as unknown as VitePlugin, {
			dev: false,
			server: false,
		});
		addVitePlugin(
			() => groupConsentChunks(consentPackageDirs(import.meta.url)),
			{
				dev: false,
				server: false,
			}
		);

		const iab = isIABConfigured(options.iab);
		const browserResolve =
			mode.type === 'manifest' && mode.resolve === 'browser';
		nuxt.hook('build:manifest', (buildManifest) => {
			breakEntryImportCycles(buildManifest);
			const isConsentFile = createPackageCheck();
			stopPrefetchingConsentChunks(
				buildManifest,
				nuxt.options.srcDir,
				isConsentFile,
				{ browserResolve, iab }
			);
			preloadInlinedConsentStyles(
				buildManifest,
				styleSources,
				nuxt.options.features.inlineStyles,
				isConsentFile
			);
			preloadDeferredEngine(
				buildManifest,
				nuxt.options.srcDir,
				isConsentFile,
				nuxt.options.ssr !== false
			);
			if (browserResolve) {
				preloadBrowserResolver(
					buildManifest,
					nuxt.options.srcDir,
					isConsentFile
				);
			}
			bannerFiles = bannerOnlyFiles(
				buildManifest,
				nuxt.options.srcDir,
				isConsentFile,
				{ browserResolve, iab }
			);
		});

		if (nuxt.options.dev && devtools && isNuxtDevToolsEnabled(nuxt)) {
			addDevToolsTab(nuxt, (path) => runtime.resolve(path));
		}

		for (const [name, file] of GLOBAL_COMPONENTS) {
			addComponent({
				filePath: runtime.resolve(`./runtime/components/${file}.vue`),
				global: true,
				name,
			});
		}

		const composablesEntry = ['index.ts', 'index.js']
			.map((file) => runtime.resolve(`./runtime/composables/${file}`))
			.find((path) => existsSync(path)) as string;
		addImports(
			readComposableExports(composablesEntry).map((name) => ({
				from: composablesEntry,
				name,
			}))
		);
	},
});

export default module;
