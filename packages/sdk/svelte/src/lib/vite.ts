/**
 * `@inth/svelte/vite` — build-time help for Svelte and SvelteKit apps.
 *
 * {@link consentManifest} fetches and serves the deployment's schema-3 consent
 * manifest (`V3Manifest`) as `@inth/sdk/generated` / `@inth/svelte/generated`.
 * In a SvelteKit build it also lets `inthHandle` preload the on-demand chunks
 * and keeps `@inth/sdk` bundled in dev SSR.
 */
import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

import {
	assertManifestClaimedForBuild,
	CORE_CHUNK_MODULES,
	CORE_FIRST_LOAD_MODULES,
	coreModulePattern,
	findUserConfig,
	inspectStaticUserConfigProjectUrl,
	isTemporarySandboxUrl,
	loadUserConfigProjectUrlResult,
	pickSharedProjectUrl,
	readBuildEnv,
	readBuildEnvEntry,
	UnclaimedSandboxBuildError,
	verifyProjectClaimedForBuild,
} from '@inth/sdk/build';
import type {
	BuildEnvSource,
	ManifestBuildErrorMode,
	ManifestBuildLogger,
	UserConfigProjectUrlLoadResult,
	UserConfigProjectUrlOptions,
} from '@inth/sdk/build';
import { parseV3Manifest, V3_ROUTES } from '@inth/sdk/schema/v3';
import type { V3Manifest } from '@inth/sdk/schema/v3';

// With its extension: Node loads this file straight from `dist`, unbundled.
import { MODULE_PRELOAD_PLACEHOLDERS } from './kit/module-preload.model.js';
import type { PreloadChunkName } from './kit/module-preload.model.js';

export type { ManifestBuildErrorMode } from '@inth/sdk/build';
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
	/** Fetch implementation for the manifest request. @internal */
	fetch?: typeof globalThis.fetch;
}

const SVELTEKIT_PLUGIN = 'vite-plugin-sveltekit-setup';
const ENV_NAMES = ['PUBLIC_INTH_PROJECT_URL', 'VITE_INTH_PROJECT_URL'] as const;
const VIRTUAL_GENERATED_ID = '\0@inth/sdk/generated';
const GENERATED_IDS = ['@inth/sdk/generated', '@inth/svelte/generated'];
const USER_CONFIG_ID = '@inth/svelte/user-config';
const MANIFEST_TIMEOUT_MS = 10_000;
const PLACEHOLDERS = {
	projectUrl: '__inth_build_backend_url__',
	snapshot: '__inth_build_snapshot__',
} as const;

const placeholderExpression = (token: string): string =>
	`/* @__PURE__ */ Object(${JSON.stringify(token)})`;

const placeholderPattern = (token: string): RegExp =>
	new RegExp(
		`(?:/\\*\\s*[#@]__PURE__\\s*\\*/\\s*)?Object\\(\\s*(["'\`])${token}\\1\\s*\\)`,
		'gu'
	);

/** The slice of Vite's resolved config the schema-3 manifest plugin reads. */
export interface ManifestPluginConfig {
	command?: 'build' | 'serve';
	env?: Record<string, unknown>;
	envDir?: string | false;
	envPrefix?: string | string[];
	logger?: ManifestBuildLogger;
	mode?: string;
	plugins?: readonly { name: string }[];
	resolve?: { alias?: unknown };
	root: string;
}

/** The slice of a Vite plugin context `load` reads. */
export interface ManifestPluginContext {
	environment?: { config?: { consumer?: 'client' | 'server' } };
}

/** The schema-3 Vite manifest plugin returned first by {@link consentManifest}. */
export interface ConsentManifestPlugin {
	apply: (config: unknown, environment: { isPreview?: boolean }) => boolean;
	buildStart: () => Promise<void> | void;
	config: () => {
		optimizeDeps: { exclude: string[] };
		ssr: { noExternal: string[] };
	};
	configResolved: (config: ManifestPluginConfig) => void;
	enforce: 'pre';
	generateBundle: () => Promise<void>;
	load: (
		this: ManifestPluginContext | undefined,
		id: string,
		options?: { ssr?: boolean }
	) => Promise<string | undefined>;
	name: string;
	renderChunk: (code: string) => Promise<{ code: string; map: null } | null>;
	resolveId: (id: string) => string | undefined;
}

const isAbsoluteHttpUrl = (value: string): boolean => {
	try {
		const url = new URL(value);
		return url.protocol === 'http:' || url.protocol === 'https:';
	} catch {
		return false;
	}
};

const resolveErrorMode = (
	onBuildError: unknown,
	source: BuildEnvSource
): ManifestBuildErrorMode => {
	const fromEnv = readBuildEnvEntry(['INTH_ON_BUILD_ERROR'], source);
	const raw = fromEnv ? fromEnv.value : onBuildError;
	if (raw === undefined) {
		return 'runtime';
	}
	if (raw === 'runtime' || raw === 'fail') {
		return raw;
	}
	throw new Error(
		`@inth/svelte/vite: onBuildError must be 'runtime' or 'fail', received ${JSON.stringify(raw)}.`
	);
};

const createV3ManifestPlugin = function createV3ManifestPlugin(
	options: ConsentManifestPluginOptions
): ConsentManifestPlugin {
	const runtimeOnly = options.source === 'runtime';
	let resolved: ManifestPluginConfig | undefined;
	let userConfigFile: string | undefined;
	let userConfigProjectUrlResolved = false;
	let userConfigProjectUrlPromise:
		| Promise<UserConfigProjectUrlLoadResult>
		| undefined;
	let ownsExposedEnv = false;
	let initialEnv: Record<string, unknown> | undefined;
	let projectUrl: string | undefined;
	let serverRendered = false;
	let generation: Promise<V3Manifest | undefined> | undefined;
	let missingUrlReported = false;

	const envSource = (): BuildEnvSource => ({
		env: initialEnv,
		mode: resolved?.mode,
		root:
			resolved?.envDir === false
				? undefined
				: (resolved?.envDir ?? resolved?.root),
	});
	const logger = (): ManifestBuildLogger => resolved?.logger ?? console;
	const command = (): 'build' | 'dev' =>
		resolved?.command === 'serve' ? 'dev' : 'build';
	const exposeProjectUrl = (
		config: ManifestPluginConfig | undefined,
		url: string | undefined
	): void => {
		if (url && config?.env && ownsExposedEnv) {
			config.env.VITE_INTH_PROJECT_URL = url;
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
		const envUrl = readBuildEnv(ENV_NAMES, envSource());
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
			const envUrl = readBuildEnv(ENV_NAMES, envSource());
			projectUrl = pickSharedProjectUrl(result.value, envUrl);
			exposeProjectUrl(resolved, projectUrl);
		} else if (result.kind === 'error') {
			logger().warn(
				`@inth/svelte/vite: could not evaluate ${userConfigFile} for build-time projectUrl (${result.reason}). Falling back to plugin options or environment variables.`
			);
		}
		return projectUrl;
	};

	const fetchManifest = async (): Promise<V3Manifest | undefined> => {
		await ensureProjectUrl();
		const errorMode = resolveErrorMode(options.onBuildError, envSource());
		if (!projectUrl) {
			const msg = `@inth/svelte/vite: no projectUrl is set, so ${command() === 'build' ? 'the build' : 'dev'} cannot fetch the schema-3 consent manifest. Pass projectUrl or set ${ENV_NAMES.join(' or ')}.`;
			if (errorMode === 'fail') {
				throw new Error(msg);
			}
			logger().warn(msg);
			return undefined;
		}
		if (!isAbsoluteHttpUrl(projectUrl)) {
			const msg = `@inth/svelte/vite: ${JSON.stringify(projectUrl)} is not an absolute http(s) URL; the manifest will be fetched at runtime.`;
			if (errorMode === 'fail') {
				throw new Error(msg);
			}
			logger().info(msg);
			return undefined;
		}
		const url = `${projectUrl.replace(/\/+$/u, '')}${V3_ROUTES.manifest}`;
		const fetchImpl = options.fetch ?? globalThis.fetch;
		try {
			const response = await fetchImpl(url, {
				headers: { accept: 'application/json' },
				method: 'GET',
				signal: AbortSignal.timeout(MANIFEST_TIMEOUT_MS),
			});
			if (response.status === 410 && command() === 'build') {
				const text = await response.text().catch(() => '');
				if (isTemporarySandboxUrl(url) || text.includes('sandbox_expired')) {
					assertManifestClaimedForBuild(
						{ unclaimed: { expiresAt: 'expired' } },
						{ command: 'build', label: '@inth/svelte/vite' }
					);
				}
			}
			if (!response.ok) {
				throw new Error(`HTTP ${response.status}`);
			}
			const parsed = parseV3Manifest(await response.json());
			assertManifestClaimedForBuild(parsed, {
				command: command(),
				label: '@inth/svelte/vite',
			});
			return parsed;
		} catch (error) {
			generation = undefined;
			if (error instanceof UnclaimedSandboxBuildError) {
				throw error;
			}
			if (command() === 'build' && errorMode !== 'fail') {
				await verifyProjectClaimedForBuild(
					{ fetch: options.fetch, projectUrl },
					{
						command: 'build',
						label: '@inth/svelte/vite',
						logger: logger(),
						skipIfNoLocalBreadcrumb: { rootDir: resolved?.root },
					}
				);
			}
			const reason = error instanceof Error ? error.message : String(error);
			const msg = `@inth/svelte/vite: could not fetch schema-3 consent manifest from ${url} (${reason}).`;
			if (errorMode === 'fail') {
				throw new Error(msg, { cause: error });
			}
			logger().warn(
				`${msg} The app will fetch the manifest or /v1/consent/init at runtime.`
			);
			return undefined;
		}
	};

	let manifestChecked = false;
	const loadSnapshot = (): Promise<V3Manifest | undefined> => {
		manifestChecked = true;
		generation ??= fetchManifest();
		return generation;
	};

	return {
		apply: (_config, environment) => !environment.isPreview,
		buildStart: async () => {
			generation = undefined;
			manifestChecked = false;
			if (resolved) {
				initProjectUrl(resolved);
			}
			await ensureProjectUrl();
			if (resolved?.command !== 'serve' && projectUrl && runtimeOnly) {
				manifestChecked = true;
				await verifyProjectClaimedForBuild(
					{ fetch: options.fetch, projectUrl },
					{
						command: 'build',
						label: '@inth/svelte/vite',
						logger: logger(),
						skipIfNoLocalBreadcrumb: { rootDir: resolved?.root },
					}
				);
			}
		},
		config: () => ({
			optimizeDeps: { exclude: [...GENERATED_IDS, USER_CONFIG_ID] },
			ssr: { noExternal: ['@inth/sdk', '@inth/svelte'] },
		}),
		configResolved(config) {
			resolved = config;
			userConfigFile = config.root ? findUserConfig(config.root) : undefined;
			initialEnv = config.env ? { ...config.env } : undefined;
			ownsExposedEnv = Boolean(config.env && !config.env.VITE_INTH_PROJECT_URL);
			userConfigProjectUrlResolved = false;
			userConfigProjectUrlPromise = undefined;
			resolveErrorMode(options.onBuildError, envSource());
			if (
				options.source !== undefined &&
				options.source !== 'build' &&
				!runtimeOnly
			) {
				throw new Error(
					`@inth/svelte/vite: source must be 'build' or 'runtime', received ${JSON.stringify(options.source)}.`
				);
			}
			serverRendered =
				config.plugins?.some((plugin) => plugin.name === SVELTEKIT_PLUGIN) ??
				false;
			initProjectUrl(config);
		},
		enforce: 'pre',
		generateBundle: async () => {
			await ensureProjectUrl();
			if (resolved?.command !== 'serve' && projectUrl && !manifestChecked) {
				manifestChecked = true;
				await verifyProjectClaimedForBuild(
					{ fetch: options.fetch, projectUrl },
					{
						command: 'build',
						label: '@inth/svelte/vite',
						logger: logger(),
						skipIfNoLocalBreadcrumb: { rootDir: resolved?.root },
					}
				);
			}
		},
		async load(id, loadOptions) {
			if (id !== VIRTUAL_GENERATED_ID) {
				return undefined;
			}
			if (!resolved) {
				throw new Error(
					'@inth/svelte/vite: Vite loaded @inth/sdk/generated before configResolved.'
				);
			}
			await ensureProjectUrl();
			const consumer =
				this?.environment?.config?.consumer ??
				(loadOptions?.ssr ? 'server' : 'client');
			const clientStub = serverRendered && consumer === 'client';
			if (command() === 'dev') {
				const snap =
					clientStub || runtimeOnly ? undefined : await loadSnapshot();
				return [
					'// Written by @inth/svelte/vite.',
					`export const projectUrl = ${JSON.stringify(projectUrl) ?? 'undefined'};`,
					`export const snapshot = ${snap ? JSON.stringify(snap) : 'undefined'};`,
					'',
				].join('\n');
			}
			const snapshotLine =
				clientStub || runtimeOnly
					? 'export const snapshot = undefined;'
					: `export const snapshot = ${placeholderExpression(PLACEHOLDERS.snapshot)};`;
			return [
				'// Written by @inth/svelte/vite.',
				`export const projectUrl = ${
					projectUrl === undefined
						? placeholderExpression(PLACEHOLDERS.projectUrl)
						: JSON.stringify(projectUrl)
				};`,
				snapshotLine,
				'',
			].join('\n');
		},
		name: 'inth:consent-manifest',
		async renderChunk(code) {
			const readsSnapshot = code.includes(PLACEHOLDERS.snapshot);
			const readsProjectUrl = code.includes(PLACEHOLDERS.projectUrl);
			if (!(readsSnapshot || readsProjectUrl)) {
				return null;
			}
			let rendered = code;
			if (readsSnapshot) {
				const snap = await loadSnapshot();
				rendered = rendered.replace(
					placeholderPattern(PLACEHOLDERS.snapshot),
					snap ? `(${JSON.stringify(snap)})` : 'void 0'
				);
			}
			if (readsProjectUrl) {
				await ensureProjectUrl();
				if (!(projectUrl || readsSnapshot || missingUrlReported)) {
					missingUrlReported = true;
					logger().warn(
						`@inth/svelte/vite: no projectUrl is set. Pass projectUrl or set ${ENV_NAMES.join(' or ')}.`
					);
				}
				rendered = rendered.replace(
					placeholderPattern(PLACEHOLDERS.projectUrl),
					projectUrl === undefined ? 'void 0' : JSON.stringify(projectUrl)
				);
			}
			return { code: rendered, map: null };
		},
		resolveId(id) {
			if (GENERATED_IDS.includes(id)) {
				return VIRTUAL_GENERATED_ID;
			}
			if (id === USER_CONFIG_ID && userConfigFile) {
				return userConfigFile;
			}
			return undefined;
		},
	};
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
				const settings = typeof codeSplitting === 'object' ? codeSplitting : {};
				return {
					...options,
					codeSplitting: {
						...settings,
						groups: [
							...(settings.groups ?? []),
							{
								debugName: 'inth',
								name: 'inth',
								test: FIRST_LOAD_SHARED,
							},
						],
					},
				};
			},
		};
	};

/**
 * Serves the deployment's schema-3 consent manifest (`V3Manifest`) and project
 * URL as `@inth/sdk/generated` / `@inth/svelte/generated`, plus SvelteKit
 * module-preload and chunking helpers.
 */
export const consentManifest = (
	options: ConsentManifestPluginOptions = {}
): [
	ConsentManifestPlugin,
	ModulePreloadPlugin,
	ServerGeneratedPlugin,
	FirstLoadChunkPlugin,
] => [
	createV3ManifestPlugin(options),
	createModulePreloadPlugin(),
	createServerGeneratedPlugin(),
	createFirstLoadChunkPlugin(),
];
