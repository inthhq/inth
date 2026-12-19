/**
 * Rolldown code-splitting chunk groups and Vite config slices shared across
 * Vite-based build integrations.
 *
 * @packageDocumentation
 * @internal
 */
import type { ManifestBuildLogger } from './env';

/** The slice of Vite's resolved config the manifest plugin reads. */
export interface ManifestPluginConfig {
	build?: ConsentManifestUserConfig['build'];
	command?: 'build' | 'serve';
	env?: Record<string, unknown>;
	envDir?: string | false;
	envPrefix?: string | string[];
	environments?: ConsentManifestUserConfig['environments'];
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

/** What the plugin's `config` hook reads from Vite's plugin context. */
export interface ConsentManifestConfigContext {
	meta?: { rolldownVersion?: string };
}

/** The build options the `config` hook reads, of the app or an environment. */
export interface ConsentManifestBuildConfig {
	ssr?: unknown;
	rolldownOptions?: {
		input?: unknown;
		output?: unknown;
		preserveEntrySignatures?: unknown;
	};
	rollupOptions?: {
		input?: unknown;
		output?: unknown;
		preserveEntrySignatures?: unknown;
	};
}

/** The slice of the app's Vite config the `config` hook reads. */
export interface ConsentManifestUserConfig {
	build?: ConsentManifestBuildConfig;
	/**
	 * Vite's Environment API: the client and the server build share this
	 * config, as Nuxt 5 (and Nuxt 4 with `compatibilityVersion: 5`) builds.
	 */
	environments?: Record<
		string,
		{ build?: ConsentManifestBuildConfig } | undefined
	>;
}

/**
 * Whether a build's entries include an HTML page: Vite's default
 * `index.html`, or an `.html` input. A build without one, such as a backend
 * that renders its own pages around the bundle, has no `index.html` to put
 * the banner's stylesheets in.
 */
export const buildsHtml = function buildsHtml(
	config: ConsentManifestUserConfig | undefined
): boolean {
	const input =
		config?.build?.rolldownOptions?.input ??
		config?.build?.rollupOptions?.input;
	if (input === undefined) {
		return true;
	}
	const entries =
		typeof input === 'object' && input !== null && !Array.isArray(input)
			? Object.values(input)
			: [input].flat();
	return entries.some(
		(entry) => typeof entry === 'string' && /\.html?$/iu.test(entry)
	);
};

/** A Rolldown code-splitting group. */
export interface ConsentChunkGroup {
	name: string;
	test: RegExp;
	tags?: string[];
	minShareCount?: number;
	entriesAware: boolean;
	includeDependenciesRecursively: boolean;
}

/**
 * Every SDK package under `node_modules`, whatever the package manager:
 * `@inth/sdk` and the framework packages, not the CLI.
 */
const SDK_MODULE = /[\\/]node_modules[\\/]@inth[\\/](?!cli[\\/])/u;

/**
 * Non-initial SDK modules shared across multiple lazy chunks (for example
 * `client-engine`, `session-core`, `script-loader`, and `prompt-surface`).
 * Excludes truly optional/lazy feature boundaries so they stay on demand.
 */
const SDK_SHARED_MODULE =
	/^(?!.*(?:[\\/](?:agent|dev-tools|iab|manifest-runtime|translations|preferences|styles[\\/]sheets)[\\/]|[\\/](?:client-engine|install-plugin|create-vue-consent-kernel-context|prompt-session-panel|drawer-surface|pill-surface|strip|testing|session-testing)\.(?:js|mjs|ts|tsx)$|\.vue(?:$|\?))).*[\\/]node_modules[\\/]@inth[\\/](?!cli[\\/])/u;

/**
 * Puts the Inth modules a page's entry imports statically into one chunk.
 * Rolldown otherwise splits the modules a page shares with Inth's lazy
 * chunks into many small ones, and each costs a request: on a slow mobile
 * connection with a warm cache, a revalidation round trip apiece before the
 * page renders. Only modules Inth ships; their dependencies (React) stay
 * where Rolldown puts them, so a page without Inth loads none of it. One
 * chunk for every entry (`entriesAware` would count Inth's lazy chunks as
 * entries and split it again): an app with several entries that use
 * different parts of Inth loads all of them on each.
 */
export const CONSENT_CHUNK_GROUP: ConsentChunkGroup = {
	entriesAware: false,
	includeDependenciesRecursively: false,
	name: 'inth',
	tags: ['$initial'],
	test: SDK_MODULE,
};

/**
 * Consolidates non-initial `@inth/*` modules shared by 2+ dynamic chunks
 * into one `inth-shared` chunk instead of dozens of tiny 0.3–6 KB files that
 * waterfall across HTTP connections on slow mobile networks.
 */
export const CONSENT_SHARED_CHUNK_GROUP: ConsentChunkGroup = {
	entriesAware: false,
	includeDependenciesRecursively: false,
	minShareCount: 2,
	name: 'inth-shared',
	test: SDK_SHARED_MODULE,
};

/** All Rolldown chunk groups added for client-rendered apps, in priority order. */
export const CONSENT_CHUNK_GROUPS: readonly ConsentChunkGroup[] = [
	CONSENT_CHUNK_GROUP,
	CONSENT_SHARED_CHUNK_GROUP,
];

/** Rolldown versions whose groups take `tags` (tested with 1.2). */
const groupsTakeTags = function groupsTakeTags(version: string | undefined) {
	const [major = 0, minor = 0] = (version ?? '').split('.').map(Number);
	return major > 1 || (major === 1 && minor >= 2);
};

/**
 * Whether to add {@link CONSENT_CHUNK_GROUP}: a client build on a Rolldown
 * that supports it, whose app sets no chunking of its own. Setting
 * `codeSplitting`, `advancedChunks` or `manualChunks` opts out.
 */
export const shouldGroupConsentChunks = function shouldGroupConsentChunks(
	context: ConsentManifestConfigContext | undefined,
	config: ConsentManifestUserConfig | undefined,
	env: { isSsrBuild?: boolean } | undefined
): boolean {
	if (env?.isSsrBuild || config?.build?.ssr) {
		return false;
	}
	if (!groupsTakeTags(context?.meta?.rolldownVersion)) {
		return false;
	}
	// The app's chunking, and the client environment's in a shared config.
	const bundlerOptions = [
		config?.build,
		config?.environments?.client?.build,
	].flatMap((build) => [build?.rolldownOptions, build?.rollupOptions]);
	// Rolldown refuses `includeDependenciesRecursively: false` with strict or
	// exports-only entry signatures.
	if (
		bundlerOptions.some(
			(options) =>
				options?.preserveEntrySignatures === 'strict' ||
				options?.preserveEntrySignatures === 'exports-only'
		)
	) {
		return false;
	}
	const outputs = bundlerOptions.map((options) => options?.output);
	return !outputs.some(
		(output) =>
			typeof output === 'object' &&
			output !== null &&
			('codeSplitting' in output ||
				'advancedChunks' in output ||
				'manualChunks' in output)
	);
};

/** The build options {@link consentChunkGroupsConfig} sets. */
export interface ConsentChunkGroupsBuild {
	rolldownOptions: {
		output: { codeSplitting: { groups: ConsentChunkGroup[] } };
	};
	/**
	 * Never set. Vite 6 and 7 have no `rolldownOptions`; a key their
	 * `build` options share keeps the plugin assignable to them.
	 */
	rollupOptions?: undefined;
}

/** The Vite config {@link consentChunkGroupsConfig} returns. */
export interface ConsentChunkGroupsConfig {
	build?: ConsentChunkGroupsBuild;
	environments?: { client: { build: ConsentChunkGroupsBuild } };
}

/**
 * The Vite config that adds `groups` to the browser build's code splitting.
 *
 * With Vite's Environment API the client and the server build share one
 * config, and a plugin's `config` hook runs once for both. Nuxt 5, and Nuxt
 * 4 with `compatibilityVersion: 5`, build that way, and `addVitePlugin`'s
 * `server: false` scopes only the per-environment hooks. A top-level
 * `build` reaches the server build there, where the groups take the style
 * chunks Nuxt emits for its server render; Rolldown then leaves those
 * chunks' file names unresolved and Nitro fails on an import of
 * `preferences-styles-3.mjs-!~{031}~.js`. So a config that declares
 * `environments` gets the groups on its `client` environment, and a build
 * of its own gets them on `build`.
 *
 * @param config - The app's Vite config, as the `config` hook receives it.
 * @param groups - The groups, in priority order.
 * @returns The config slice for the hook to return.
 * @internal
 */
export const consentChunkGroupsConfig = function consentChunkGroupsConfig(
	config: ConsentManifestUserConfig | undefined,
	groups: ConsentChunkGroup[]
): ConsentChunkGroupsConfig {
	const build: ConsentChunkGroupsBuild = {
		rolldownOptions: { output: { codeSplitting: { groups } } },
	};
	return config?.environments
		? { environments: { client: { build } } }
		: { build };
};

/**
 * Removes the adapter's chunk groups from a resolved config for an app
 * the plugin learns only then is server-rendered.
 */
export const dropConsentChunkGroup = function dropConsentChunkGroup(
	config: ManifestPluginConfig,
	targets: readonly ConsentChunkGroup[]
): void {
	const builds = [
		config.build,
		...Object.values(config.environments ?? {}).map(
			(environment) => environment?.build
		),
	];
	for (const build of builds) {
		const output = build?.rolldownOptions?.output as
			| { codeSplitting?: { groups?: unknown[] } }
			| undefined;
		const groups = output?.codeSplitting?.groups;
		if (!groups) {
			continue;
		}
		for (const target of targets) {
			const index = groups.indexOf(target);
			if (index !== -1) {
				groups.splice(index, 1);
			}
		}
	}
};
