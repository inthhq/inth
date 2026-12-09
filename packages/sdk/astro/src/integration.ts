/**
 * The `inth()` Astro integration.
 *
 * It wires these into an Astro app:
 *
 * 1. A `pre`-order middleware that resolves first paint for every request
 *    into `Astro.locals.inth`, and the `App.Locals` type for it.
 * 2. A page-level boot script that starts the one policies session client the
 *    page shares — Astro islands never share a component tree, so the client
 *    is a page singleton rather than a provider. The consent engine behind it
 *    is a virtual module (`virtual:inth/engine`) the client imports when it
 *    needs it.
 * 3. In `manifest()` mode, one catch-all route under `routePrefix` that
 *    answers schema-3 `manifest`, `wording`, and `init`.
 * 4. A virtual module (`virtual:inth/options`) carrying the serialized
 *    options to all of the above.
 * 5. The component stylesheet, on every page.
 */

import {
	assertManifestClaimedForBuild,
	inthVersionHeaders,
	isTemporarySandboxUrl,
	readBuildEnv,
	UnclaimedSandboxBuildError,
	verifyProjectClaimedForBuild,
} from '@inth/sdk/build';
import type { BuildEnvSource } from '@inth/sdk/build';
import { isIABConfigured } from '@inth/sdk/runtime';
import {
	parseV3Manifest,
	parseV3Wording,
	V3_ROUTES,
} from '@inth/sdk/schema/v3';
import type { V3Manifest } from '@inth/sdk/schema/v3';
import {
	expandManifestWording,
	resolveManifestWordingLanguage,
} from '@inth/sdk/schema/v3-wire';
import {
	DEFAULT_CONSENT_ROUTE_PREFIX,
	normalizeRoutePrefix,
} from '@inth/sdk/server';
import { assertRemovedOptionsAbsent as assertRemovedOptionsAbsentCore } from '@inth/sdk/session';
import type { AstroIntegration } from 'astro';

import { toClientOptions } from './client-options.model';
import type {
	InthAstroOptions,
	InthMiddlewareOptions,
	InthResolvedOptions,
	InthUIAdapterName,
} from './inth-options.model';
import { createClassMapPlugin } from './libs/create-class-map-plugin';
import type { AstroConsentMode } from './mode';

export { toClientOptions };

const VIRTUAL_ID = 'virtual:inth/options';
const RESOLVED_VIRTUAL_ID = `\0${VIRTUAL_ID}`;
const DECLARATIONS_ID = 'virtual:inth/client-declarations';
const RESOLVED_DECLARATIONS_ID = `\0${DECLARATIONS_ID}`;
const ENGINE_ID = 'virtual:inth/engine';
const RESOLVED_ENGINE_ID = `\0${ENGINE_ID}`;

/** The variable the top-level `projectUrl` defaults to. */
const PROJECT_URL_ENV = 'PUBLIC_INTH_PROJECT_URL';
const LEGACY_PROJECT_URL_ENV = 'PUBLIC_C15T_BACKEND_URL';
const BUILD_ERROR_ENV = 'INTH_ON_BUILD_ERROR';
const BUILD_MANIFEST_TIMEOUT_MS = 10_000;

/** Files tried, in order, when `clientEntrypoint` is unset. */
const CLIENT_ENTRYPOINT_CANDIDATES = [
	'src/inth.client.ts',
	'src/inth.client.js',
	'src/inth.client.mjs',
];

/** Maps an `@inth/astro/...` specifier to what Astro should load. */
export type EntryResolver = (specifier: string) => string;

/**
 * Create a resolver for this package's own entry points.
 *
 * @returns The resolver.
 */
export const createOwnEntryResolver =
	async function createOwnEntryResolver(): Promise<EntryResolver> {
		try {
			const { createRequire } = await import('node:module');
			const require = createRequire(import.meta.url);
			return (specifier) => {
				try {
					return require.resolve(specifier);
				} catch {
					return specifier;
				}
			};
		} catch {
			return (specifier) => specifier;
		}
	};

const UI_ADAPTER_INTEGRATIONS: Record<InthUIAdapterName, string> = {
	react: '@astrojs/react',
	solid: '@astrojs/solid-js',
	svelte: '@astrojs/svelte',
	vue: '@astrojs/vue',
};

const UI_ADAPTER_NAMES = Object.keys(
	UI_ADAPTER_INTEGRATIONS
) as InthUIAdapterName[];

/**
 * The `ui` adapter for a site that did not set one: the framework of the
 * one Astro UI integration it registers, else Svelte.
 *
 * @internal
 */
export const inferUIAdapter = function inferUIAdapter(
	installed: Iterable<string>
): InthUIAdapterName {
	const names = new Set(installed);
	const registered = UI_ADAPTER_NAMES.filter((name) =>
		names.has(UI_ADAPTER_INTEGRATIONS[name])
	);
	return registered.length === 1 && registered[0] ? registered[0] : 'svelte';
};

const resolveMiddleware = function resolveMiddleware(
	options: InthAstroOptions
): InthResolvedOptions['middleware'] {
	const raw: InthMiddlewareOptions =
		typeof options.middleware === 'boolean'
			? { enabled: options.middleware }
			: (options.middleware ?? {});
	const resolved: InthResolvedOptions['middleware'] = {
		enabled: raw.enabled ?? true,
		skip: raw.skip ?? [],
	};
	if (raw.timeoutMs !== undefined) {
		resolved.timeoutMs = raw.timeoutMs;
	}
	return resolved;
};

const resolveRoutePrefix = function resolveRoutePrefix(
	routePrefix: InthAstroOptions['routePrefix']
): string | undefined {
	if (routePrefix === false) {
		return undefined;
	}
	return normalizeRoutePrefix(
		'@inth/astro',
		routePrefix ?? DEFAULT_CONSENT_ROUTE_PREFIX
	);
};

const MODE_TYPES: ReadonlySet<string> = new Set([
	'manifest',
	'hosted',
	'testing',
]);

/**
 * Reject removed contract-1 options (`prefetch`, `userConsent`) with the same
 * replacement wording the browser client uses.
 *
 * @internal
 */
export const assertRemovedOptionsAbsent = function assertRemovedOptionsAbsent(
	options: Record<string, unknown>,
	pkg = '@inth/astro'
): void {
	assertRemovedOptionsAbsentCore(options, pkg);
};

const resolveMode = function resolveMode(
	rawMode: InthAstroOptions['mode'],
	projectUrl: string | undefined
): AstroConsentMode {
	const mode: AstroConsentMode =
		rawMode === undefined ? { type: 'manifest' } : rawMode;
	if (
		typeof mode !== 'object' ||
		mode === null ||
		typeof mode.type !== 'string' ||
		!MODE_TYPES.has(mode.type)
	) {
		throw new TypeError(
			'@inth/astro: `mode` must be manifest() or hosted() from @inth/astro, or testing() from @inth/astro/testing.'
		);
	}
	if (mode.type === 'testing') {
		return mode;
	}
	const hint = ` Set ${PROJECT_URL_ENV} in .env, or pass \`projectUrl\` to inth().`;
	if (mode.type === 'hosted') {
		if (projectUrl === undefined) {
			throw new TypeError(
				`@inth/astro: hosted() needs a project URL to ask for each visitor's policy.${hint}`
			);
		}
		return mode;
	}
	const backend = mode.projectUrl ?? projectUrl;
	if (backend === undefined && !mode.manifestUrl && !mode.snapshot) {
		throw new TypeError(
			`@inth/astro: manifest() needs a project URL to read /v1/consent/manifest and save consent.${hint}`
		);
	}
	if (backend === '' && !mode.manifestUrl && !mode.snapshot) {
		throw new TypeError(
			"@inth/astro: `projectUrl: ''` gives the server no manifest URL to fetch. Pass manifest({ manifestUrl }) or manifest({ snapshot })."
		);
	}
	return mode;
};

const findFunction = function findFunction(
	value: unknown,
	path: string,
	seen: Set<unknown>
): string | undefined {
	if (typeof value === 'function') {
		return path;
	}
	if (typeof value !== 'object' || value === null || seen.has(value)) {
		return undefined;
	}
	seen.add(value);
	const entries = Array.isArray(value)
		? value.map((item, index) => [`${path}[${index}]`, item] as const)
		: Object.entries(value).map(
				([key, item]) => [`${path}.${key}`, item] as const
			);
	for (const [childPath, item] of entries) {
		const found = findFunction(item, childPath, seen);
		if (found) {
			return found;
		}
	}
	return undefined;
};

const assertSerializable = function assertSerializable(
	options: InthAstroOptions
): void {
	const { mode: _mode, ...serialized } = options;
	const found = findFunction(serialized, 'inth()', new Set());
	if (found) {
		throw new Error(
			`@inth/astro: ${found} is a function. inth() options are serialized into the page as JSON, which drops functions. Move it to src/inth.client.ts, whose default export (an InthClientOptionsExtension) can hold scripts with callbacks, \`callbacks\`, \`contract: policies({...})\` and \`networkBlocker.onRequestBlocked\`.`
		);
	}
};

/**
 * Normalize user options into the serializable shape every consumer reads.
 */
export const resolveOptions = function resolveOptions(
	options: InthAstroOptions = {}
): InthResolvedOptions {
	assertRemovedOptionsAbsent(options as Record<string, unknown>, '@inth/astro');
	assertSerializable(options);
	const mode = resolveMode(options.mode, options.projectUrl);
	if (
		options.ui !== undefined &&
		!Object.hasOwn(UI_ADAPTER_INTEGRATIONS, options.ui)
	) {
		throw new Error(
			`@inth/astro: unknown \`ui\` ${JSON.stringify(options.ui)}. Supported adapters: ${UI_ADAPTER_NAMES.join(', ')}.`
		);
	}
	if (
		options.experiment &&
		typeof options.experiment.arm !== 'string' &&
		options.middleware !== false &&
		(typeof options.middleware !== 'object' ||
			options.middleware.enabled !== false)
	) {
		throw new Error(
			'@inth/astro: `experiment` needs an arm resolved on the server. ' +
				'Set `middleware: false` and export `inthMiddleware({ experimentArm })` ' +
				'from src/middleware.ts to pick one per request, or pass a fixed `experiment.arm`.'
		);
	}
	const {
		colorScheme: rawColorScheme,
		middleware: _middleware,
		requireUIIntegration: _requireUIIntegration,
		routePrefix,
		...rest
	} = options;
	const resolved: InthResolvedOptions = {
		...rest,
		inlineStyles: options.styles !== false,
		middleware: resolveMiddleware(options),
		mode,
		ui: options.ui ?? 'svelte',
	};
	if (rawColorScheme === null) {
		resolved.colorScheme = 'none';
	} else if (rawColorScheme !== undefined) {
		resolved.colorScheme = rawColorScheme;
	}
	const prefix = resolveRoutePrefix(routePrefix);
	if (prefix !== undefined) {
		resolved.routePrefix = prefix;
	}
	return resolved;
};

/** Matches Windows drive paths and URI/virtual module scheme prefixes (`C:`, `virtual:`). */
const SCHEME_PREFIX = /^[a-z][a-z0-9+.-]*:/iu;
/** Matches leading path/alias characters that must never be resolved from project root. */
const NON_RELATIVE_SPECIFIER_PREFIX = /^[/\\@#~]/u;

/**
 * Where the `clientEntrypoint` module is.
 *
 * @internal
 */
export const resolveClientEntrypoint = async function resolveClientEntrypoint(
	configured: string | undefined,
	root: URL | undefined
): Promise<string | undefined> {
	const { existsSync } = await import('node:fs');
	const { isAbsolute } = await import('node:path');
	const { fileURLToPath, pathToFileURL } = await import('node:url');
	const rawRoot = root ?? pathToFileURL(process.cwd());
	const rootURL = rawRoot.href.endsWith('/')
		? rawRoot
		: new URL(`${rawRoot.href}/`);
	const fromRoot = (path: string): string =>
		fileURLToPath(new URL(path, rootURL));
	if (configured === undefined) {
		return CLIENT_ENTRYPOINT_CANDIDATES.map(fromRoot).find((path) =>
			existsSync(path)
		);
	}
	if (configured.startsWith('.')) {
		const path = fromRoot(configured);
		if (!existsSync(path)) {
			throw new Error(
				`@inth/astro: clientEntrypoint ${JSON.stringify(configured)} resolves to ${path}, which does not exist. Relative paths start from the project root.`
			);
		}
		return path;
	}
	if (
		!isAbsolute(configured) &&
		!SCHEME_PREFIX.test(configured) &&
		!NON_RELATIVE_SPECIFIER_PREFIX.test(configured)
	) {
		const candidate = fromRoot(configured);
		if (existsSync(candidate)) {
			return candidate;
		}
	}
	return configured;
};

/**
 * Whether the site at `root` builds its CSS with Tailwind CSS 3.
 *
 * @internal
 */
export const usesTailwind3 = async function usesTailwind3(
	root: URL | undefined
): Promise<boolean> {
	if (!root) {
		return false;
	}
	try {
		const { createRequire } = await import('node:module');
		const require = createRequire(new URL('package.json', root));
		const { version } = require('tailwindcss/package.json') as {
			version?: string;
		};
		return version?.startsWith('3.') === true;
	} catch {
		return false;
	}
};

interface VitePluginLike {
	name: string;
}

interface VirtualOptionsPlugin extends VitePluginLike {
	name: string;
	resolveId: (id: string) => string | undefined;
	load: (id: string, options?: { ssr?: boolean }) => string | undefined;
}

const createVirtualOptionsPlugin = function createVirtualOptionsPlugin(
	resolved: InthResolvedOptions
): VirtualOptionsPlugin {
	const serialized = JSON.stringify(resolved);
	const serializedClient = JSON.stringify(toClientOptions(resolved));
	return {
		load(id, options) {
			if (id === RESOLVED_DECLARATIONS_ID) {
				// The middleware reads the client entrypoint's scripts and
				// network rules, so the server offers the categories the
				// browser does. The browser never imports this module.
				return options?.ssr && resolved.clientEntrypoint
					? [
							`import extension from ${JSON.stringify(resolved.clientEntrypoint)};`,
							'export default { networkBlocker: extension.networkBlocker, scripts: extension.scripts };',
						].join('\n')
					: 'export default {};';
			}
			if (id !== RESOLVED_VIRTUAL_ID) {
				return undefined;
			}
			return `export default ${options?.ssr ? serialized : serializedClient};`;
		},
		name: 'inth:options',
		resolveId(id: string) {
			if (id === DECLARATIONS_ID) {
				return RESOLVED_DECLARATIONS_ID;
			}
			return id === VIRTUAL_ID ? RESOLVED_VIRTUAL_ID : undefined;
		},
	};
};

const createVirtualEnginePlugin = function createVirtualEnginePlugin(
	source: string
): VirtualOptionsPlugin {
	return {
		load(id) {
			return id === RESOLVED_ENGINE_ID ? source : undefined;
		},
		name: 'inth:engine',
		resolveId(id: string) {
			return id === ENGINE_ID ? RESOLVED_ENGINE_ID : undefined;
		},
	};
};

interface PageRuntimeModule {
	name: 'connectConsentSource' | 'createNetworkBlocker' | 'createScriptLoader';
	exportName?: string;
	specifier: string;
}

const pageRuntimeModules = function pageRuntimeModules(
	resolved: InthResolvedOptions
): PageRuntimeModule[] {
	const modules: PageRuntimeModule[] = [];
	if (
		(resolved.scripts?.length ?? 0) > 0 ||
		resolved.remoteScripts === true ||
		resolved.clientEntrypoint
	) {
		modules.push({
			name: 'createScriptLoader',
			specifier: '@inth/sdk/modules/script-loader',
		});
	}
	if (resolved.networkBlocker) {
		modules.push({
			name: 'createNetworkBlocker',
			specifier: '@inth/sdk/modules/network-blocker',
		});
	} else if (resolved.clientEntrypoint) {
		modules.push({
			exportName: 'networkBlockerOnDemand',
			name: 'createNetworkBlocker',
			specifier: '@inth/sdk/runtime/on-demand-factories',
		});
	}
	if (resolved.clientEntrypoint) {
		modules.push({
			name: 'connectConsentSource',
			specifier: '@inth/sdk/runtime/controls',
		});
	}
	return modules;
};

const transportExport = function transportExport(
	resolved: InthResolvedOptions
): 'hostedTransport' | 'manifestTransport' | 'testingTransport' {
	if (resolved.mode.type === 'testing') {
		return 'testingTransport';
	}
	if (resolved.mode.type === 'manifest') {
		return 'manifestTransport';
	}
	return 'hostedTransport';
};

/** The two modules {@link buildBootScript} writes. */
export interface BootScripts {
	/** The page script, injected at the `page` stage: the first load. */
	page: string;
	/** `virtual:inth/engine`, which the page's client imports. */
	engine: string;
}

/**
 * Build the page script the integration injects, and the engine module it
 * loads.
 */
export const buildBootScript = function buildBootScript(
	resolved: InthResolvedOptions,
	resolveEntry: EntryResolver
): BootScripts {
	const quote = (specifier: string): string =>
		JSON.stringify(resolveEntry(specifier));
	const client = quote('@inth/astro/client');
	const page = [
		`import options from '${VIRTUAL_ID}';`,
		`import { startDeferredClient } from ${client};`,
	];
	const loadEngine = `() => import('${ENGINE_ID}')`;
	if (resolved.clientEntrypoint) {
		page.push(
			`import clientOptions from ${JSON.stringify(resolved.clientEntrypoint)};`,
			`startDeferredClient(options, ${loadEngine}, clientOptions);`
		);
	} else {
		page.push(`startDeferredClient(options, ${loadEngine});`);
	}

	const transport = transportExport(resolved);
	const engine = [
		`import { boot, registerTransport, ${transport} } from ${client};`,
		`registerTransport(${transport});`,
	];
	const runtimeModules = pageRuntimeModules(resolved);
	if (runtimeModules.length > 0) {
		engine.push(`import { registerRuntimeModules } from ${client};`);
		for (const { exportName, name, specifier } of runtimeModules) {
			const binding = exportName ? `${exportName} as ${name}` : name;
			engine.push(`import { ${binding} } from ${quote(specifier)};`);
		}
		engine.push(
			`registerRuntimeModules({ ${runtimeModules.map(({ name }) => name).join(', ')} });`
		);
	}
	if (isIABConfigured(resolved.iab)) {
		engine.push(
			`import { registerIAB } from ${client};`,
			`import { createLazyIABFactory } from ${quote('@inth/sdk/runtime')};`,
			`import { mountRuntimeIAB } from ${quote('@inth/sdk/runtime/on-demand')};`,
			`registerIAB({ ...createLazyIABFactory(async () => ({ createIAB: (await import(${quote('@inth/sdk/iab')})).createSessionIAB })), mount: mountRuntimeIAB });`
		);
	}
	engine.push('export { boot };');
	return { engine: engine.join('\n'), page: page.join('\n') };
};

/**
 * Build the stylesheet imports for a Tailwind 3 site.
 */
export const buildStylesImport = function buildStylesImport(
	resolved: InthResolvedOptions,
	resolveEntry: EntryResolver
): string {
	const quote = (specifier: string): string =>
		JSON.stringify(resolveEntry(specifier));
	if (resolved.styles === false) {
		return '';
	}
	const lines: string[] = [];
	if (!resolved.inlineStyles) {
		lines.push(`import ${quote('@inth/astro/styles.css')};`);
	}
	if (!resolved.inlineStyles && isIABConfigured(resolved.iab)) {
		lines.push(`import ${quote('@inth/astro/iab/styles.css')};`);
	}
	return lines.join('\n');
};

/**
 * The Vite plugins the app needs for the configured `ui`.
 */
export const buildVitePlugins = function buildVitePlugins(
	resolved: InthResolvedOptions,
	engineSource?: string
): VitePluginLike[] {
	const plugins: VitePluginLike[] = [createVirtualOptionsPlugin(resolved)];
	if (engineSource !== undefined) {
		plugins.push(createVirtualEnginePlugin(engineSource));
	}
	if (resolved.styles !== false) {
		plugins.push(
			createClassMapPlugin({
				iabStylesInjected: isIABConfigured(resolved.iab),
			})
		);
	}
	if (resolved.ui === 'vue') {
		plugins.push({
			config: () => ({
				optimizeDeps: { exclude: ['@inth/vue'] },
			}),
			name: '@inth/vue',
		} as VitePluginLike);
	}
	return plugins;
};

const injectsRoute = function injectsRoute(
	resolved: InthResolvedOptions
): resolved is InthResolvedOptions & { routePrefix: string } {
	return (
		resolved.routePrefix !== undefined && resolved.mode.type === 'manifest'
	);
};

const missingAdapterMessage = function missingAdapterMessage(
	routePrefix: string
): string {
	return `@inth/astro: manifest() injects an on-demand route at ${routePrefix}/[...path], which needs a server adapter to build. For a static site, use hosted(), or set \`routePrefix: false\`.`;
};

const resolveBuildErrorMode = function resolveBuildErrorMode(
	onBuildError: InthAstroOptions['onBuildError'],
	envSource: BuildEnvSource
): 'fail' | 'runtime' {
	const fromEnv = readBuildEnv([BUILD_ERROR_ENV], envSource);
	if (fromEnv !== undefined) {
		if (fromEnv !== 'fail' && fromEnv !== 'runtime') {
			throw new Error(
				`@inth/astro: ${BUILD_ERROR_ENV} must be 'runtime' or 'fail', received ${JSON.stringify(fromEnv)}.`
			);
		}
		return fromEnv;
	}
	if (onBuildError !== undefined) {
		if (onBuildError !== 'fail' && onBuildError !== 'runtime') {
			throw new Error(
				`@inth/astro: onBuildError must be 'runtime' or 'fail', received ${JSON.stringify(onBuildError)}.`
			);
		}
		return onBuildError;
	}
	return 'runtime';
};

const verifySkippedAstroClaim = async (
	resolved: InthResolvedOptions,
	command: 'build' | 'dev',
	logger: { info: (message: string) => void; warn: (message: string) => void },
	envSource: BuildEnvSource
): Promise<boolean> => {
	const { mode } = resolved;
	const claimCheckProjectUrl =
		'projectUrl' in mode && mode.projectUrl
			? mode.projectUrl
			: resolved.projectUrl;
	const rawManifestUrl = 'manifestUrl' in mode ? mode.manifestUrl : undefined;
	const absoluteManifestUrl =
		rawManifestUrl && /^https?:\/\//iu.test(rawManifestUrl)
			? rawManifestUrl
			: undefined;

	if (mode.type !== 'manifest') {
		if (
			mode.type === 'hosted' &&
			command === 'build' &&
			claimCheckProjectUrl &&
			/^https?:\/\//iu.test(claimCheckProjectUrl)
		) {
			return false;
		}
		if (command === 'build' && claimCheckProjectUrl) {
			await verifyProjectClaimedForBuild(
				{ projectUrl: claimCheckProjectUrl },
				{
					command: 'build',
					label: '@inth/astro',
					logger,
					mode,
					skipIfNoLocalBreadcrumb: { rootDir: envSource.root },
				}
			);
		}
		return true;
	}
	if (mode.snapshot) {
		assertManifestClaimedForBuild(mode.snapshot, {
			command,
			label: '@inth/astro',
		});
		if (command === 'build' && claimCheckProjectUrl) {
			await verifyProjectClaimedForBuild(
				{ projectUrl: claimCheckProjectUrl },
				{
					command: 'build',
					label: '@inth/astro',
					logger,
					mode,
					skipIfNoLocalBreadcrumb: { rootDir: envSource.root },
				}
			);
		}
		logger.info(
			'skipped the consent manifest fetch because manifest({ snapshot }) is already set.'
		);
		return true;
	}
	if (mode.source === 'runtime') {
		if (command === 'build' && (claimCheckProjectUrl || absoluteManifestUrl)) {
			await verifyProjectClaimedForBuild(
				{
					headers: mode.headers,
					manifestUrl: absoluteManifestUrl,
					projectUrl: claimCheckProjectUrl,
				},
				{
					command: 'build',
					label: '@inth/astro',
					logger,
					mode,
					skipIfNoLocalBreadcrumb: { rootDir: envSource.root },
				}
			);
		}
		logger.info(
			"skipped the consent manifest fetch because manifest({ source: 'runtime' }) is set."
		);
		return true;
	}
	return false;
};

/**
 * Fetch the schema-3 manifest during `astro build` or `astro dev` and attach
 * it as `mode.snapshot` unless `mode` is not `manifest()`, already has a
 * `snapshot`, or sets `source: 'runtime'`.
 */
const verifyAstroSandboxFallback = async (
	mode: InthResolvedOptions['mode'],
	base: string | undefined,
	command: 'build' | 'dev',
	logger: { info: (message: string) => void; warn: (message: string) => void },
	envSource: BuildEnvSource
): Promise<void> => {
	if (command !== 'build') {
		return;
	}
	const rawManifestUrl =
		mode.type === 'manifest' ? mode.manifestUrl : undefined;
	const absoluteManifestUrl =
		rawManifestUrl && /^https?:\/\//iu.test(rawManifestUrl)
			? rawManifestUrl
			: undefined;
	await verifyProjectClaimedForBuild(
		{
			headers: mode.type === 'manifest' ? mode.headers : undefined,
			manifestUrl: absoluteManifestUrl,
			projectUrl: base,
		},
		{
			command,
			label: '@inth/astro',
			logger,
			mode,
			skipIfNoLocalBreadcrumb: { rootDir: envSource.root },
		}
	);
};

const manifestUrlForProject = (base: string | undefined): string | undefined =>
	base
		? `${base.endsWith('/') ? base.slice(0, -1) : base}${V3_ROUTES.manifest}`
		: undefined;

const fetchHostedStaticBannerWording =
	async function fetchHostedStaticBannerWording(
		resolved: InthResolvedOptions,
		snapshot: V3Manifest,
		base: string | undefined
	): Promise<void> {
		if (!base || !/^https?:\/\//iu.test(base)) {
			return;
		}
		const requestedLang = resolved.i18n?.locale ?? 'en';
		const resolvedLang = resolveManifestWordingLanguage(
			snapshot.wording,
			requestedLang
		);
		if (
			expandManifestWording(
				snapshot.wording,
				snapshot.wording.templateSet,
				resolvedLang
			)
		) {
			return;
		}
		try {
			const trimmed = base.endsWith('/') ? base.slice(0, -1) : base;
			const qs = new URLSearchParams({
				lang: resolvedLang,
				set: snapshot.wording.templateSet,
			}).toString();
			const wordingRes = await globalThis.fetch(
				`${trimmed}${V3_ROUTES.wording}?${qs}`,
				{
					headers: {
						accept: 'application/json',
						...inthVersionHeaders(),
					},
					method: 'GET',
					signal: AbortSignal.timeout(BUILD_MANIFEST_TIMEOUT_MS),
				}
			);
			if (wordingRes.ok) {
				resolved.staticBannerWording = parseV3Wording(await wordingRes.json());
			}
		} catch {
			// Best-effort: static banner is skipped if wording is unavailable.
		}
	};

interface BuildManifestTarget {
	base: string | undefined;
	errorMode: 'fail' | 'runtime';
	headers: Record<string, string> | undefined;
	isHostedBannerFetch: boolean;
	rawUrl: string | undefined;
}

const resolveBuildManifestTarget = function resolveBuildManifestTarget(
	resolved: InthResolvedOptions,
	command: 'build' | 'dev',
	envSource: BuildEnvSource
): BuildManifestTarget | null {
	const { mode } = resolved;
	if (mode.type === 'manifest') {
		const base = mode.projectUrl ?? resolved.projectUrl;
		return {
			base,
			errorMode: resolveBuildErrorMode(resolved.onBuildError, envSource),
			headers: mode.headers,
			isHostedBannerFetch: false,
			rawUrl: mode.manifestUrl ?? manifestUrlForProject(base),
		};
	}
	if (mode.type === 'hosted' && command === 'build') {
		return {
			base: resolved.projectUrl,
			errorMode: 'runtime',
			headers: undefined,
			isHostedBannerFetch: true,
			rawUrl: manifestUrlForProject(resolved.projectUrl),
		};
	}
	return null;
};

const checkBuildManifestResponse = async function checkBuildManifestResponse(
	response: Response,
	rawUrl: string,
	command: 'build' | 'dev'
): Promise<V3Manifest> {
	if (response.status === 410 && command === 'build') {
		const text = await response.text().catch(() => '');
		if (isTemporarySandboxUrl(rawUrl) || text.includes('sandbox_expired')) {
			assertManifestClaimedForBuild(
				{ unclaimed: { expiresAt: 'expired' } },
				{ command, label: '@inth/astro' }
			);
		}
	}
	if (!response.ok) {
		throw new Error(`HTTP ${response.status}`);
	}
	const snapshot: V3Manifest = parseV3Manifest(await response.json());
	assertManifestClaimedForBuild(snapshot, { command, label: '@inth/astro' });
	return snapshot;
};

const bundleBuildManifest = async function bundleBuildManifest(
	resolved: InthResolvedOptions,
	command: 'build' | 'dev',
	logger: { info: (message: string) => void; warn: (message: string) => void },
	envSource: BuildEnvSource
): Promise<void> {
	if (await verifySkippedAstroClaim(resolved, command, logger, envSource)) {
		return;
	}
	const target = resolveBuildManifestTarget(resolved, command, envSource);
	if (!target) {
		return;
	}
	const { base, errorMode, headers, isHostedBannerFetch, rawUrl } = target;
	if (!rawUrl || !/^https?:\/\//iu.test(rawUrl)) {
		if (errorMode === 'fail') {
			throw new Error(
				`@inth/astro: cannot fetch the schema-3 consent manifest during ${command}: ${JSON.stringify(rawUrl ?? '')} is not an absolute http(s) URL.`
			);
		}
		logger.info(
			`skipped the consent manifest fetch because ${JSON.stringify(rawUrl ?? '')} is not an absolute http(s) URL; the server fetches it at runtime.`
		);
		await verifyAstroSandboxFallback(
			resolved.mode,
			base,
			command,
			logger,
			envSource
		);
		return;
	}
	try {
		const response = await globalThis.fetch(rawUrl, {
			headers: {
				accept: 'application/json',
				...inthVersionHeaders(),
				...headers,
			},
			method: 'GET',
			signal: AbortSignal.timeout(BUILD_MANIFEST_TIMEOUT_MS),
		});
		const snapshot = await checkBuildManifestResponse(
			response,
			rawUrl,
			command
		);
		if (resolved.mode.type === 'manifest') {
			const { source: _source, ...rest } = resolved.mode;
			resolved.mode = { ...rest, snapshot };
		} else {
			resolved.staticBannerManifest = snapshot;
			await fetchHostedStaticBannerWording(resolved, snapshot, base);
		}
	} catch (error) {
		if (error instanceof UnclaimedSandboxBuildError) {
			throw error;
		}
		if (errorMode !== 'fail') {
			await verifyAstroSandboxFallback(
				resolved.mode,
				base,
				command,
				logger,
				envSource
			);
		}
		const reason = error instanceof Error ? error.message : String(error);
		if (errorMode === 'fail') {
			throw new Error(
				`@inth/astro: could not fetch the schema-3 consent manifest from ${rawUrl} during ${command} (${reason}). Set \`${BUILD_ERROR_ENV}=runtime\` or \`onBuildError: 'runtime'\` to fetch at runtime.`,
				{ cause: error }
			);
		}
		logger.warn(
			isHostedBannerFetch
				? `could not fetch the schema-3 consent manifest from ${rawUrl} during ${command} (${reason}), so static pages skip the build-time static banner.`
				: `could not fetch the schema-3 consent manifest from ${rawUrl} during ${command} (${reason}). The server fetches it at runtime instead.`
		);
	}
};

/**
 * The `App.Locals` declaration the integration adds to `.astro/types.d.ts`.
 *
 * @internal
 */
export const LOCALS_TYPES = [
	'declare namespace App {',
	'	interface Locals {',
	'		/** Consent context resolved by the Inth middleware. */',
	"		inth: import('@inth/astro').InthLocals;",
	'	}',
	'}',
	'',
].join('\n');

const resolveSiteOptions = async function resolveSiteOptions(
	options: InthAstroOptions,
	config: { root?: URL; integrations?: { name: string }[] } | undefined,
	envSource: BuildEnvSource
): Promise<InthResolvedOptions> {
	const root = config?.root;
	const projectUrl =
		options.projectUrl ??
		readBuildEnv([PROJECT_URL_ENV, LEGACY_PROJECT_URL_ENV], envSource);
	const site = resolveOptions(
		projectUrl === undefined ? options : { ...options, projectUrl }
	);
	if (options.ui === undefined) {
		site.ui = inferUIAdapter(
			(config?.integrations ?? []).map((integration) => integration.name)
		);
	}
	const clientEntrypoint = await resolveClientEntrypoint(
		options.clientEntrypoint,
		root
	);
	if (clientEntrypoint === undefined) {
		delete site.clientEntrypoint;
	} else {
		site.clientEntrypoint = clientEntrypoint;
	}
	return site;
};

/**
 * Create the Inth Astro integration.
 */
export const inth = function inth(
	options: InthAstroOptions = {}
): AstroIntegration {
	assertRemovedOptionsAbsent(options as Record<string, unknown>, '@inth/astro');
	assertSerializable(options);
	let resolved: InthResolvedOptions | undefined;
	let command: string | undefined;

	return {
		hooks: {
			'astro:config:done'({ config, injectTypes }) {
				if (!resolved) {
					return;
				}
				injectTypes({
					content: LOCALS_TYPES,
					filename: 'locals.d.ts',
				});
				if (command === 'build' && injectsRoute(resolved) && !config.adapter) {
					throw new Error(missingAdapterMessage(resolved.routePrefix));
				}
			},

			async 'astro:config:setup'({
				addMiddleware,
				command: setupCommand,
				config,
				injectRoute,
				injectScript,
				logger,
				updateConfig,
			}) {
				command = setupCommand;
				const root = config?.root;
				const { fileURLToPath } = await import('node:url');
				const envSource = {
					mode: command === 'build' ? 'production' : 'development',
					root: root ? fileURLToPath(root) : process.cwd(),
				};
				const site = await resolveSiteOptions(options, config, envSource);
				resolved = site;
				if (command === 'build' || command === 'dev') {
					await bundleBuildManifest(site, command, logger, envSource);
				}
				const resolveEntry = await createOwnEntryResolver();
				if (site.inlineStyles && (await usesTailwind3(root))) {
					site.inlineStyles = false;
				}

				const { buildAstroCsp } = await import('./build-astro-csp');
				const csp = await buildAstroCsp(config, site);
				const serialized = csp?.browser ? { ...site, csp: csp.browser } : site;
				const bootScripts = buildBootScript(site, resolveEntry);
				const viteConfig: {
					plugins: VitePluginLike[];
					ssr?: { noExternal: RegExp[] };
				} = {
					plugins: buildVitePlugins(serialized, bootScripts.engine),
				};
				if (config?.vite?.ssr?.noExternal !== true) {
					viteConfig.ssr = { noExternal: [/^@inth\//u] };
				}
				updateConfig({ vite: viteConfig });
				if (csp) {
					updateConfig(csp.update);
				}

				if (site.middleware.enabled) {
					addMiddleware({
						entrypoint: resolveEntry('@inth/astro/middleware'),
						order: 'pre',
					});
				}

				injectScript('page', bootScripts.page);

				const styles = buildStylesImport(site, resolveEntry);
				if (styles) {
					injectScript('page-ssr', styles);
				}

				if (injectsRoute(site)) {
					injectRoute({
						entrypoint: resolveEntry('@inth/astro/api'),
						pattern: `${site.routePrefix}/[...path]`,
						prerender: false,
					});
				}
			},
		},
		name: '@inth/astro',
	};
};

export default inth;
