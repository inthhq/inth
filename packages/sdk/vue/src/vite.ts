/**
 * `@inth/vue/vite` — the Vite plugin for a plain Vue app using the policies
 * session.
 *
 * Serves `@inth/sdk/generated` (and `@inth/vue/generated`) with `projectUrl`
 * (from `options.projectUrl` or `VITE_INTH_PROJECT_URL`) and the schema-3
 * consent manifest (`V3Manifest`), keeps `@inth/vue` out of dependency
 * pre-bundling so `.vue` files compile properly, and wires the dialog chunk
 * and first-load chunk grouping plugins.
 *
 * @packageDocumentation
 */
import {
	assertManifestClaimedForBuild,
	CONSENT_CHUNK_GROUP,
	consentChunkGroupsConfig,
	createDialogChunkPlugin,
	isTemporarySandboxUrl,
	readBuildEnv,
	readBuildEnvEntry,
	shouldGroupConsentChunks,
	UnclaimedSandboxBuildError,
	verifyProjectClaimedForBuild,
} from '@inth/sdk/build';
import type {
	BuildEnvSource,
	ConsentChunkGroupsBuild,
	ConsentChunkGroupsConfig,
	ConsentManifestConfigContext,
	ConsentManifestUserConfig,
	DialogChunkPlugin,
	ManifestBuildErrorMode,
} from '@inth/sdk/build';
import { parseV3Manifest, V3_ROUTES } from '@inth/sdk/schema/v3';
import type { V3Manifest } from '@inth/sdk/schema/v3';

import { VITE_PROJECT_URL_ENV } from './runtime/env-names.model';

export type { ManifestBuildErrorMode } from '@inth/sdk/build';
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
	/** Custom fetch implementation for tests. @internal */
	fetch?: typeof globalThis.fetch;
}

const VIRTUAL_GENERATED_ID = '\0@inth/sdk/generated';
const GENERATED_IDS = ['@inth/sdk/generated', '@inth/vue/generated'];
const BUILD_TIMEOUT_MS = 10_000;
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

const resolveErrorMode = (
	onBuildError: unknown,
	envSource: BuildEnvSource
): ManifestBuildErrorMode => {
	const fromEnv = readBuildEnvEntry(['INTH_ON_BUILD_ERROR'], envSource);
	const raw = fromEnv ? fromEnv.value : onBuildError;
	if (raw === undefined) {
		return 'runtime';
	}
	if (raw === 'runtime' || raw === 'fail') {
		return raw;
	}
	throw new Error(
		`@inth/vue/vite: onBuildError must be 'runtime' or 'fail', received ${JSON.stringify(raw)}.`
	);
};

const fetchV3Manifest = async function fetchV3Manifest(
	projectUrl: string,
	command: 'build' | 'dev',
	customFetch?: typeof globalThis.fetch
): Promise<V3Manifest> {
	const url = new URL(projectUrl);
	if (url.protocol !== 'http:' && url.protocol !== 'https:') {
		throw new Error(
			'@inth/vue/vite: build-time manifests require an http(s) upstream URL.'
		);
	}
	url.pathname = `${url.pathname.replace(/\/+$/u, '')}${V3_ROUTES.manifest}`;
	const fetchImpl = customFetch ?? globalThis.fetch;
	const response = await fetchImpl(url.href, {
		headers: { accept: 'application/json' },
		method: 'GET',
		signal: AbortSignal.timeout(BUILD_TIMEOUT_MS),
	});
	if (response.status === 410 && command === 'build') {
		const text = await response.text().catch(() => '');
		if (
			isTemporarySandboxUrl(projectUrl) ||
			text.includes('sandbox_expired')
		) {
			assertManifestClaimedForBuild(
				{ unclaimed: { expiresAt: 'expired' } },
				{ command: 'build', label: '@inth/vue/vite' }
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

/** The Vite plugin returned by {@link consentManifest}. */
export interface ConsentManifestPlugin {
	apply: (config: unknown, environment: { isPreview?: boolean }) => boolean;
	buildStart: () => Promise<void> | void;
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
	configResolved: (config: {
		command?: 'build' | 'serve';
		env?: Record<string, unknown>;
		envDir?: string | false;
		logger?: { info: (msg: string) => void; warn: (msg: string) => void };
		mode?: string;
		root: string;
	}) => void;
	enforce: 'pre';
	generateBundle: () => Promise<void>;
	load: (id: string) => Promise<string | undefined>;
	name: string;
	options: DialogChunkPlugin['options'];
	outputOptions: DialogChunkPlugin['outputOptions'];
	renderChunk: (code: string) => Promise<{ code: string; map: null } | null>;
	resolveId: (id: string) => string | undefined;
}

/**
 * The Inth Vite plugin for a plain Vue app on the policies session.
 */
export const consentManifest = function consentManifest(
	options: ConsentManifestPluginOptions = {}
): ConsentManifestPlugin {
	let resolved:
		| {
				command?: 'build' | 'serve';
				env?: Record<string, unknown>;
				envDir?: string | false;
				logger?: { info: (msg: string) => void; warn: (msg: string) => void };
				mode?: string;
				root: string;
		  }
		| undefined;
	let projectUrl: string | undefined;
	let snapshotPromise: Promise<V3Manifest | undefined> | undefined;
	const runtimeOnly = options.source === 'runtime';
	const dialogChunks = createDialogChunkPlugin();

	const envSource = (): BuildEnvSource => ({
		env: resolved?.env,
		mode: resolved?.mode,
		root:
			typeof resolved?.envDir === 'string' ? resolved.envDir : resolved?.root,
	});

	const logger = () => resolved?.logger ?? console;

	let manifestChecked = false;
	const loadSnapshot = (): Promise<V3Manifest | undefined> => {
		manifestChecked = true;
		snapshotPromise ??= (async () => {
			const errorMode = resolveErrorMode(options.onBuildError, envSource());
			if (!projectUrl) {
				const message = `@inth/vue/vite: no backend URL is set, so the build cannot fetch the schema-3 consent manifest. Pass projectUrl or set ${VITE_PROJECT_URL_ENV}.`;
				if (errorMode === 'fail') {
					throw new Error(message);
				}
				logger().warn(message);
				return undefined;
			}
			if (!/^https?:\/\//iu.test(projectUrl)) {
				logger().info(
					`@inth/vue/vite: skipped the consent manifest fetch because ${JSON.stringify(projectUrl)} is not an absolute http(s) URL.`
				);
				return undefined;
			}
			try {
				const buildCommand = resolved?.command === 'serve' ? 'dev' : 'build';
				const snapshot = await fetchV3Manifest(
					projectUrl,
					buildCommand,
					options.fetch
				);
				assertManifestClaimedForBuild(snapshot, {
					command: buildCommand,
					label: '@inth/vue/vite',
				});
				return snapshot;
			} catch (error) {
				snapshotPromise = undefined;
				if (error instanceof UnclaimedSandboxBuildError) {
					throw error;
				}
				if (resolved?.command !== 'serve' && errorMode !== 'fail') {
					await verifyProjectClaimedForBuild(
						{ fetch: options.fetch, projectUrl },
						{
							command: 'build',
							label: '@inth/vue/vite',
							logger: logger(),
							skipIfNoLocalBreadcrumb: { rootDir: resolved?.root },
						}
					);
				}
				const reason = error instanceof Error ? error.message : String(error);
				const message = `@inth/vue/vite: could not fetch the schema-3 consent manifest (${reason}).`;
				if (errorMode === 'fail') {
					throw new Error(message, { cause: error });
				}
				logger().warn(`${message} The app will fetch it at runtime instead.`);
				return undefined;
			}
		})();
		return snapshotPromise;
	};

	return {
		apply: (_config, environment) => !environment.isPreview,
		async buildStart() {
			manifestChecked = false;
			if (resolved?.command !== 'serve' && projectUrl && runtimeOnly) {
				manifestChecked = true;
				await verifyProjectClaimedForBuild(
					{ fetch: options.fetch, projectUrl },
					{
						command: 'build',
						label: '@inth/vue/vite',
						logger: logger(),
						skipIfNoLocalBreadcrumb: { rootDir: resolved?.root },
					}
				);
			}
		},
		config(this, userConfig, env) {
			const base = {
				optimizeDeps: {
					exclude: [...GENERATED_IDS, '@inth/vue'],
				},
				ssr: { noExternal: ['@inth/sdk', '@inth/vue'] },
			};
			if (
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
				...consentChunkGroupsConfig(userConfig, [CONSENT_CHUNK_GROUP]),
			};
		},
		configResolved(config) {
			resolved = config;
			resolveErrorMode(options.onBuildError, envSource());
			if (
				options.source !== undefined &&
				options.source !== 'build' &&
				!runtimeOnly
			) {
				throw new Error(
					`@inth/vue/vite: source must be 'build' or 'runtime', received ${JSON.stringify(options.source)}.`
				);
			}
			projectUrl =
				options.projectUrl ?? readBuildEnv([VITE_PROJECT_URL_ENV], envSource());
			if (projectUrl && config.env && !config.env[VITE_PROJECT_URL_ENV]) {
				config.env[VITE_PROJECT_URL_ENV] = projectUrl;
			}
		},
		enforce: 'pre',
		async generateBundle() {
			if (resolved?.command !== 'serve' && projectUrl && !manifestChecked) {
				manifestChecked = true;
				await verifyProjectClaimedForBuild(
					{ fetch: options.fetch, projectUrl },
					{
						command: 'build',
						label: '@inth/vue/vite',
						logger: logger(),
						skipIfNoLocalBreadcrumb: { rootDir: resolved?.root },
					}
				);
			}
		},
		async load(id) {
			if (id !== VIRTUAL_GENERATED_ID) {
				return undefined;
			}
			if (!resolved) {
				throw new Error(
					'@inth/vue/vite: Vite loaded @inth/sdk/generated before the plugin read its configuration.'
				);
			}
			if (resolved.command === 'serve') {
				const snapshot = runtimeOnly ? undefined : await loadSnapshot();
				return [
					'// Generated by @inth/vue/vite.',
					`export const projectUrl = ${JSON.stringify(projectUrl) ?? 'undefined'};`,
					`export const snapshot = ${snapshot ? JSON.stringify(snapshot) : 'undefined'};`,
					'',
				].join('\n');
			}
			return [
				'// Generated by @inth/vue/vite.',
				`export const projectUrl = ${
					projectUrl === undefined
						? placeholderExpression(PLACEHOLDERS.projectUrl)
						: JSON.stringify(projectUrl)
				};`,
				runtimeOnly
					? 'export const snapshot = undefined;'
					: `export const snapshot = ${placeholderExpression(PLACEHOLDERS.snapshot)};`,
				'',
			].join('\n');
		},
		name: 'inth:consent-manifest',
		options: dialogChunks.options,
		outputOptions: dialogChunks.outputOptions,
		async renderChunk(code) {
			const readsSnapshot = code.includes(PLACEHOLDERS.snapshot);
			const readsProjectUrl = code.includes(PLACEHOLDERS.projectUrl);
			if (!(readsSnapshot || readsProjectUrl)) {
				return null;
			}
			let rendered = code;
			if (readsSnapshot) {
				const snapshot = await loadSnapshot();
				rendered = rendered.replace(
					placeholderPattern(PLACEHOLDERS.snapshot),
					snapshot ? `(${JSON.stringify(snapshot)})` : 'void 0'
				);
			}
			if (readsProjectUrl) {
				rendered = rendered.replace(
					placeholderPattern(PLACEHOLDERS.projectUrl),
					'void 0'
				);
			}
			return { code: rendered, map: null };
		},
		resolveId(id) {
			return GENERATED_IDS.includes(id) ? VIRTUAL_GENERATED_ID : undefined;
		},
	};
};
