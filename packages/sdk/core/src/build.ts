/** Node-only manifest generation for framework build integrations. */
import { existsSync, readFileSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';

import type { ConsentManifest } from '@inth/sdk-schema/types';
import type { V3Manifest } from '@inth/sdk-schema/v3';

import { createDialogChunkPlugin } from './build-dialog-chunk.model';
import type { DialogChunkPlugin } from './build-dialog-chunk.model';
import {
	clientBannerPath,
	deferredSheetSpecifier,
	findPageBanner,
	injectStaticBanner,
	renderStaticBannerHtml,
	renderStaticBannerSheets,
} from './build-static-banner.model';
import type { StaticBannerChunk } from './build-static-banner.model';
import {
	inspectStaticUserConfigProjectUrl,
	loadUserConfigProjectUrlResult,
	pickSharedProjectUrl,
} from './build-user-config.model';
import type {
	UserConfigProjectUrlLoadResult,
	UserConfigProjectUrlOptions,
} from './build-user-config.model';
import {
	BUILD_MANIFEST_TIMEOUT_MS,
	loadBuildManifestWithTimeout,
	loadBuildV3ManifestWithTimeout,
	resolveBuildManifestUrl,
} from './build.api';
import { buildPrefetchScript } from './libs/prefetch/prefetch';
import {
	PREFETCH_SCRIPT_ID,
	prefetchScriptOffset,
} from './libs/prefetch/prefetch-placement.model';
import type { PrefetchOptions } from './libs/prefetch/prefetch.model';
import { loadStaticBannerRenderer } from './load-static-banner-renderer';
import type { ConsentMode } from './modes';
import { buildSnapshotSkipReason } from './server/server-mode.model';
import { manifestNeedsLocation } from './transports/manifest-browser-location';

export type { ConsentManifest } from '@inth/sdk-schema/types';
export { createDialogChunkPlugin } from './build-dialog-chunk.model';
export { loadBuildManifest } from './build.api';
export {
	CORE_CHUNK_MODULES,
	CORE_FIRST_LOAD_MODULES,
	CORE_SURFACE_CONFIG_MODULES,
	coreModuleFile,
	coreModulePattern,
} from './core-chunk-modules';
export { DEFERRED_SHEET_SPECIFIERS } from './build-static-banner.model';
export {
	inspectStaticUserConfigProjectUrl,
	loadUserConfigProjectUrl,
	loadUserConfigProjectUrlResult,
	pickSharedProjectUrl,
	readStaticUserConfigProjectUrl,
} from './build-user-config.model';
export type {
	StaticUserConfigProjectUrlResult,
	UserConfigProjectUrlLoadResult,
	UserConfigProjectUrlOptions,
} from './build-user-config.model';
export type { DialogChunkPlugin } from './build-dialog-chunk.model';

/** Config files looked up at the project root, in this order. */
export const USER_CONFIG_FILES = [
	'inth.config.ts',
	'inth.config.mts',
	'inth.config.js',
	'inth.config.mjs',
] as const;

/** The app's `inth.config.*` at the project root, or `undefined`. */
export const findUserConfig = function findUserConfig(
	root: string
): string | undefined {
	for (const name of USER_CONFIG_FILES) {
		const file = join(root, name);
		if (existsSync(file)) {
			return file;
		}
	}
	return undefined;
};

/**
 * Whether a build can fetch the manifest: the upstream URL is absolute
 * http(s). A relative URL points at the app being built.
 * @param options - Manifest URL, or backend URL whose `/v1/consent/manifest` is read.
 * @returns `true` when {@link loadBuildManifest} has a URL to fetch.
 * @internal
 */
const hasBuildManifestSource = (options: {
	projectUrl?: string;
	manifestUrl?: string;
}): boolean => {
	try {
		resolveBuildManifestUrl(options, '');
		return true;
	} catch {
		return false;
	}
};

/**
 * What happens when the build-time manifest fetch fails. `'runtime'` (the
 * default) logs a warning, and the server fetches the policy at runtime,
 * falling back to the backend's `/v1/consent/init` when the manifest is still
 * unavailable. `'fail'` stops the command with an error.
 */
export type ManifestBuildErrorMode = 'runtime' | 'fail';

/** Whether the framework is building for production or running dev. */
export type ManifestBuildCommand = 'build' | 'dev';

/** Environment variable that overrides `onBuildError` in every framework. */
const MANIFEST_BUILD_ERROR_ENV = 'INTH_ON_BUILD_ERROR';

/** Inth variable suffixes, and the c15t suffixes they replaced. */
const LEGACY_ENV_SUFFIXES = [
	['INTH_PROJECT_URL', 'C15T_BACKEND_URL'],
	['INTH_ON_BUILD_ERROR', 'C15T_ON_BUILD_ERROR'],
] as const;

/**
 * The c15t name an Inth variable replaced, such as `VITE_C15T_BACKEND_URL`
 * for `VITE_INTH_PROJECT_URL`. Builds still read it when the Inth name is
 * unset.
 * @param name - An Inth variable name, with any framework prefix.
 * @returns The legacy name, or `undefined` when the name has none.
 * @internal
 */
export const legacyEnvName = (name: string): string | undefined => {
	for (const [inth, legacy] of LEGACY_ENV_SUFFIXES) {
		if (name === inth || name.endsWith(`_${inth}`)) {
			return `${name.slice(0, -inth.length)}${legacy}`;
		}
	}
	return undefined;
};

/**
 * Where {@link readBuildEnv} looks besides the process environment:
 * variables the framework already loaded, the directory with the `.env`
 * files, and the mode, such as `production`.
 */
export interface BuildEnvSource {
	env?: Record<string, unknown>;
	mode?: string;
	root?: string;
}

/** Values in a `.env` file. Handles `export`, quotes and comments. */
const parseEnvFile = (source: string): Record<string, string> => {
	const values: Record<string, string> = {};
	for (const raw of source.split(/\r?\n/u)) {
		const line = raw.trim().replace(/^export\s+/u, '');
		const equals = line.indexOf('=');
		if (line.startsWith('#') || equals < 1) {
			continue;
		}
		const key = line.slice(0, equals).trim();
		let value = line.slice(equals + 1).trim();
		const [quote] = value;
		// A quoted value ends at its closing quote, so a comment after it,
		// as in `KEY="https://x" # note`, is dropped with the quotes.
		const close = quote === '"' || quote === "'" ? value.indexOf(quote, 1) : -1;
		// Unquoted, `#` starts a comment as in dotenv, with or without a
		// space before it.
		value =
			close > 0 ? value.slice(1, close) : (value.split('#', 1)[0] ?? '').trim();
		values[key] = value;
	}
	return values;
};

/**
 * Reads the first of `names` that is set, then the first of their
 * {@link legacyEnvName legacy names}, and says which name it read. Each
 * name is looked up the way Vite resolves variables: values the framework
 * already loaded, then the process environment, then `.env.[mode].local`,
 * `.env.[mode]`, `.env.local` and `.env` in `root`. An earlier name wins
 * wherever it is set, so `VITE_INTH_PROJECT_URL` in `.env` beats
 * `VITE_C15T_BACKEND_URL` in the environment. An empty value counts as
 * unset.
 * @param names - Inth variable names in order of preference.
 * @param options - Where to look besides the process environment.
 * @returns The name and its value, or `undefined` when no name is set.
 * @internal
 */
export const readBuildEnvEntry = (
	names: readonly string[],
	options: BuildEnvSource = {}
): { name: string; value: string } | undefined => {
	let parsed: Record<string, string>[] | undefined;
	const readFiles = (root: string): Record<string, string>[] => {
		const files = [
			...(options.mode
				? [`.env.${options.mode}.local`, `.env.${options.mode}`]
				: []),
			'.env.local',
			'.env',
		];
		return files.map((file) => {
			try {
				return parseEnvFile(readFileSync(resolve(root, file), 'utf8'));
			} catch {
				return {};
			}
		});
	};
	const legacy = names.flatMap((name) => legacyEnvName(name) ?? []);
	for (const name of [...names, ...legacy]) {
		const loaded = options.env?.[name];
		if (typeof loaded === 'string' && loaded !== '') {
			return { name, value: loaded };
		}
		const fromProcess = process.env[name];
		if (fromProcess) {
			return { name, value: fromProcess };
		}
		if (!options.root) {
			continue;
		}
		parsed ??= readFiles(options.root);
		const files = parsed;
		// `${NAME}` and `$NAME` expand as Vite's dotenv-expand does: from the
		// process environment, then the files; `\$` stays a literal `$`.
		const expand = (value: string, depth: number): string =>
			value.replace(
				/\\?\$(?:\{[A-Za-z_]\w*\}|[A-Za-z_]\w*)/gu,
				(match: string) => {
					if (match.startsWith('\\')) {
						return match.slice(1);
					}
					const key = match.replace(/^\$\{?|\}$/gu, '');
					const found =
						process.env[key] ?? files.find((values) => key in values)?.[key];
					return found === undefined || depth > 8
						? ''
						: expand(found, depth + 1);
				}
			);
		const raw = files.find((values) => values[name])?.[name];
		const value = raw === undefined ? '' : expand(raw, 0);
		if (value) {
			return { name, value };
		}
	}
	return undefined;
};

/**
 * The value {@link readBuildEnvEntry} finds.
 * @param names - Inth variable names in order of preference.
 * @param options - Where to look besides the process environment.
 * @returns The value, or `undefined` when no name is set.
 * @internal
 */
export const readBuildEnv = (
	names: readonly string[],
	options: BuildEnvSource = {}
): string | undefined => readBuildEnvEntry(names, options)?.value;

const isBuildErrorMode = (value: unknown): value is ManifestBuildErrorMode =>
	value === 'runtime' || value === 'fail';

/**
 * Decides what a failed manifest fetch does. `INTH_ON_BUILD_ERROR` wins over
 * `onBuildError`. Without either, the build and dev fall back to runtime
 * fetching with a warning.
 * @param label - Framework name for errors.
 * @param source - Where to read the variable besides the process
 * environment.
 * @returns The mode, and whether the user chose it.
 * @throws {Error} When the option or the variable has another value.
 * @internal
 */
const resolveManifestBuildErrorMode = (
	onBuildError: unknown,
	label: string,
	source: BuildEnvSource = {}
): { explicit: boolean; mode: ManifestBuildErrorMode } => {
	const fromEnv = readBuildEnvEntry([MANIFEST_BUILD_ERROR_ENV], source);
	if (fromEnv) {
		if (!isBuildErrorMode(fromEnv.value)) {
			throw new Error(
				`${label}: ${fromEnv.name} must be 'runtime' or 'fail', received ${JSON.stringify(fromEnv.value)}.`
			);
		}
		return { explicit: true, mode: fromEnv.value };
	}
	if (onBuildError !== undefined) {
		if (!isBuildErrorMode(onBuildError)) {
			throw new Error(
				`${label}: onBuildError must be 'runtime' or 'fail', received ${JSON.stringify(onBuildError)}.`
			);
		}
		return { explicit: true, mode: onBuildError };
	}
	return { explicit: false, mode: 'runtime' };
};

/** Where a build reports a skipped or failed manifest fetch. */
export interface ManifestBuildLogger {
	info: (message: string) => void;
	warn: (message: string) => void;
}

/**
 * Prefixes every message with the framework label, for loggers that do not
 * add one themselves.
 * @param logger - Where messages go. Defaults to the console.
 * @internal
 */
const labelledBuildLogger = (
	label: string,
	logger: ManifestBuildLogger = console
): ManifestBuildLogger => ({
	info: (message) => logger.info(`${label}: ${message}`),
	warn: (message) => logger.warn(`${label}: ${message}`),
});

/** How a framework integration loads the build-time manifest. */
export interface ManifestBuildPolicy {
	/** Production build or dev, named in messages. */
	command: ManifestBuildCommand;
	/** Variables that can carry the backend URL, named in messages. */
	envNames?: readonly string[];
	/** Where `INTH_ON_BUILD_ERROR` is read besides the process environment. */
	envSource?: BuildEnvSource;
	/** Framework name for errors. */
	label: string;
	/** Receives skip notices and warnings, without the label. */
	logger: ManifestBuildLogger;
	onBuildError?: unknown;
	/** Project root for `.inth/claim.json` checks, kept even when `envDir: false` disables dotenv loading. */
	projectRoot?: string;
	/**
	 * Why the framework cannot use a snapshot, such as a static export. The
	 * fetch is skipped and never fails.
	 */
	skipReason?: string;
	/**
	 * The app's mode, when the integration can read it. A mode that reads
	 * no build snapshot (see `needsBuildSnapshot` in `@inth/sdk/server`)
	 * skips the fetch, as `skipReason` does.
	 */
	mode?: ConsentMode;
	/** Appended to the error a failed fetch throws, naming another fix. */
	failureHint?: string;
	/**
	 * For a fetch the build can do without: a failure only warns, with the
	 * message this returns for the failure's reason, whatever
	 * `onBuildError` says.
	 */
	bestEffort?: (reason: string) => string;
}

const describeFailure = (error: unknown, label: string): string => {
	if (error instanceof Error && error.name === 'TimeoutError') {
		return `no response within ${BUILD_MANIFEST_TIMEOUT_MS / 1000} seconds`;
	}
	let reason = error instanceof Error ? error.message : String(error);
	const prefix = `${label}: `;
	if (reason.startsWith(prefix)) {
		reason = reason.slice(prefix.length);
	}
	// A network error is a bare `fetch failed`; the useful part, such as
	// ECONNREFUSED, is in its cause.
	if (error instanceof TypeError && error.cause instanceof Error) {
		reason = `${reason}: ${error.cause.message}`;
	}
	return reason;
};

/**
 * What a failed fetch does under this policy. A best-effort fetch only
 * warns, as an explicit `'runtime'` would.
 */
const failureModeFor = (
	policy: ManifestBuildPolicy
): { explicit: boolean; mode: ManifestBuildErrorMode } =>
	policy.bestEffort
		? { explicit: true, mode: 'runtime' }
		: resolveManifestBuildErrorMode(
				policy.onBuildError,
				policy.label,
				policy.envSource
			);

/**
 * Applies the build policy to a missing backend URL, which counts as a
 * failed fetch: `'fail'` throws, an explicit `'runtime'` logs a notice, and
 * the dev default warns.
 */
const reportMissingSource = (
	policy: ManifestBuildPolicy,
	resolved: { explicit: boolean; mode: ManifestBuildErrorMode },
	envHint: string
): void => {
	const { command, label, logger } = policy;
	const missing = `no backend URL is set, so ${command === 'build' ? 'the build' : 'dev'} cannot fetch the consent manifest.${envHint}`;
	if (resolved.mode === 'fail') {
		throw new Error(
			`${label}: ${missing} Set \`${MANIFEST_BUILD_ERROR_ENV}=runtime\` (or \`onBuildError: 'runtime'\`) to ${command === 'build' ? 'build' : 'run dev'} without a snapshot.`
		);
	}
	if (resolved.explicit) {
		logger.info(
			`skipped the consent manifest fetch because no backend URL is set.${envHint}`
		);
		return;
	}
	logger.warn(
		`${missing} The server fetches it at runtime, or asks the backend's init.`
	);
};

/**
 * Applies the build policy to a failed fetch: a best-effort fetch warns
 * with its own message, `'fail'` throws, and `'runtime'` warns.
 */
const reportFetchFailure = (
	policy: ManifestBuildPolicy,
	resolved: { explicit: boolean; mode: ManifestBuildErrorMode },
	url: string,
	error: unknown
): void => {
	const { command, label, logger } = policy;
	const reason = describeFailure(error, label);
	if (policy.bestEffort) {
		logger.warn(policy.bestEffort(reason));
		return;
	}
	const failure = `could not fetch the consent manifest from ${url} during ${command === 'build' ? 'the build' : 'dev'} (${reason}).`;
	if (resolved.mode === 'fail') {
		throw new Error(
			`${label}: ${failure} Set \`${MANIFEST_BUILD_ERROR_ENV}=runtime\` (or \`onBuildError: 'runtime'\`) to ${command === 'build' ? 'deploy' : 'run dev'} with runtime fetching.${policy.failureHint ?? ''}`,
			{ cause: error }
		);
	}
	logger.warn(
		`${failure} The server fetches it at runtime instead, and asks the backend's init while it is unavailable.${
			resolved.explicit
				? ''
				: ` Set \`${MANIFEST_BUILD_ERROR_ENV}=fail\` (or \`onBuildError: 'fail'\`) to stop the build on this error.`
		}`
	);
};

interface ManifestBuildSource {
	projectUrl?: string;
	manifestUrl?: string;
	fetch?: typeof globalThis.fetch;
}

const ALLOW_UNCLAIMED_BUILD_ENV = 'INTH_ALLOW_UNCLAIMED';

export class UnclaimedSandboxBuildError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'UnclaimedSandboxBuildError';
	}
}

const isUnclaimedBuildAllowed = (): boolean =>
	process.env[ALLOW_UNCLAIMED_BUILD_ENV] === '1' ||
	process.env[ALLOW_UNCLAIMED_BUILD_ENV] === 'true';

export const assertManifestClaimedForBuild = (
	manifest: { unclaimed?: { expiresAt: string } },
	policy: Pick<ManifestBuildPolicy, 'command' | 'label'>
): void => {
	if (
		policy.command !== 'build' ||
		!manifest.unclaimed ||
		isUnclaimedBuildAllowed()
	) {
		return;
	}
	if (manifest.unclaimed.expiresAt === 'expired') {
		throw new UnclaimedSandboxBuildError(
			`${policy.label}: this temporary sandbox project has expired (HTTP 410). Run \`npx inth init\` to create a new project and \`npx inth login\` to claim it before deploying.`
		);
	}
	const parsedExpiry = Date.parse(manifest.unclaimed.expiresAt);
	if (Number.isFinite(parsedExpiry) && parsedExpiry <= Date.now()) {
		throw new UnclaimedSandboxBuildError(
			`${policy.label}: this temporary sandbox project has expired (${manifest.unclaimed.expiresAt}). Run \`npx inth init\` to create a new project and \`npx inth login\` to claim it before deploying.`
		);
	}
	throw new UnclaimedSandboxBuildError(
		`${policy.label}: this Inth project is an unclaimed temporary sandbox (expires ${manifest.unclaimed.expiresAt}). Run \`npx inth login\` to claim it into your organization before deploying, or set \`${ALLOW_UNCLAIMED_BUILD_ENV}=1\` for preview builds.`
	);
};

const isStructuredSandboxExpiredError = (error: unknown): boolean =>
	error instanceof Error && /sandbox_expired/u.test(error.message);

const isHttp410Error = (error: unknown): boolean => {
	if (!(error instanceof Error)) {
		return false;
	}
	const { status } = error as { status?: unknown };
	return (
		status === 410 ||
		/\b(?:HTTP|status|responded)\s+410\b/iu.test(error.message)
	);
};

const expiredSandboxMessage = (label: string): string =>
	`${label}: this temporary sandbox project has expired (HTTP 410). Run \`npx inth init\` to create a new project and \`npx inth login\` to claim it before deploying.`;

const unverifiedSandboxMessage = (label: string, error: unknown): string =>
	`${label}: could not verify whether this temporary sandbox project has been claimed (${describeFailure(error, label)}). Claim it with \`npx inth login\` before deploying, or set \`${ALLOW_UNCLAIMED_BUILD_ENV}=1\` for preview builds.`;

const rethrowIfUnclaimedOrExpired = (
	error: unknown,
	policy: Pick<ManifestBuildPolicy, 'command' | 'label'>,
	isKnownSandbox: boolean
): void => {
	if (error instanceof UnclaimedSandboxBuildError) {
		throw error;
	}
	if (policy.command !== 'build' || isUnclaimedBuildAllowed()) {
		return;
	}
	if (
		isStructuredSandboxExpiredError(error) ||
		(isKnownSandbox && isHttp410Error(error))
	) {
		throw new UnclaimedSandboxBuildError(expiredSandboxMessage(policy.label));
	}
	if (isKnownSandbox) {
		throw new UnclaimedSandboxBuildError(
			unverifiedSandboxMessage(policy.label, error)
		);
	}
};

const normalizeComparableOrigin = (rawUrl: string): string | undefined => {
	try {
		return new URL(rawUrl.trim()).origin.toLowerCase();
	} catch {
		return undefined;
	}
};

const hasMatchingLocalClaimBreadcrumb = (
	urls: readonly (string | undefined)[],
	rootDir?: string
): boolean => {
	const dir = rootDir ?? process.cwd();
	const claimPath = join(dir, '.inth', 'claim.json');
	if (!existsSync(claimPath)) {
		return false;
	}
	try {
		const raw = JSON.parse(readFileSync(claimPath, 'utf-8')) as {
			projectUrl?: unknown;
		};
		if (typeof raw?.projectUrl !== 'string') {
			return false;
		}
		const breadcrumbOrigin = normalizeComparableOrigin(raw.projectUrl);
		if (!breadcrumbOrigin) {
			return false;
		}
		return urls.some(
			(url) =>
				url !== undefined && normalizeComparableOrigin(url) === breadcrumbOrigin
		);
	} catch {
		return false;
	}
};

const isValidManifestProbePayload = (
	payload: unknown
): payload is { unclaimed?: { expiresAt?: unknown } } => {
	if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
		return false;
	}
	const record = payload as Record<string, unknown>;
	if (record.unclaimed !== undefined) {
		if (
			!record.unclaimed ||
			typeof record.unclaimed !== 'object' ||
			Array.isArray(record.unclaimed) ||
			typeof (record.unclaimed as { expiresAt?: unknown }).expiresAt !==
				'string'
		) {
			return false;
		}
		return true;
	}
	// Accept either schema-3 manifest (`schema: 3` + `policies`) or schema-2 manifest (`schemaVersion: 2` + `policyPacks`).
	const isV3 =
		record.schema === 3 &&
		typeof record.policies === 'object' &&
		record.policies !== null &&
		!Array.isArray(record.policies);
	const isV2 = record.schemaVersion === 2 && Array.isArray(record.policyPacks);
	return isV3 || isV2;
};

const fetchManifestClaimProbe = async (
	rawUrl: string,
	fetchImpl: typeof globalThis.fetch,
	policy: Pick<ManifestBuildPolicy, 'command' | 'label'>,
	options: {
		isKnownSandbox: boolean;
		headers?: Record<string, string>;
		headersOrigin?: string;
	}
): Promise<void> => {
	const targetOrigin = normalizeComparableOrigin(rawUrl);
	const extraHeaders =
		options.headers &&
		options.headersOrigin &&
		targetOrigin === options.headersOrigin
			? options.headers
			: undefined;
	const response = await fetchImpl(rawUrl, {
		headers: { accept: 'application/json', ...extraHeaders },
		method: 'GET',
		signal: AbortSignal.timeout(BUILD_MANIFEST_TIMEOUT_MS),
	});
	if (response.status === 410) {
		const text = await response.text().catch(() => '');
		if (options.isKnownSandbox || text.includes('sandbox_expired')) {
			throw new UnclaimedSandboxBuildError(
				`${policy.label}: this temporary sandbox project has expired (HTTP 410). Run \`npx inth init\` to create a new project and \`npx inth login\` to claim it before deploying.`
			);
		}
		throw new Error('HTTP 410');
	}
	if (!response.ok) {
		const text = await response.text().catch(() => '');
		if (text.includes('sandbox_expired')) {
			throw new UnclaimedSandboxBuildError(
				`${policy.label}: this temporary sandbox project has expired. Run \`npx inth init\` to create a new project and \`npx inth login\` to claim it before deploying.`
			);
		}
		throw new Error(`HTTP ${response.status}`);
	}
	const payload: unknown = await response.json();
	if (!isValidManifestProbePayload(payload)) {
		throw new Error('response was not a valid consent manifest');
	}
	if (payload.unclaimed && typeof payload.unclaimed.expiresAt === 'string') {
		assertManifestClaimedForBuild(
			{ unclaimed: { expiresAt: payload.unclaimed.expiresAt } },
			policy
		);
	}
};

export const isTemporarySandboxUrl = (rawUrl: string): boolean => {
	try {
		const host = new URL(rawUrl.trim()).hostname.toLowerCase();
		return host.startsWith('sandbox-') && host.includes('-inth-sandbox.');
	} catch {
		return false;
	}
};

const isKnownSandboxSource = (
	urls: readonly (string | undefined)[],
	rootDir?: string
): boolean =>
	urls.some((url) => Boolean(url && isTemporarySandboxUrl(url))) ||
	hasMatchingLocalClaimBreadcrumb(urls, rootDir);

const resolveProbeManifestUrl = (projectUrl: string): string | undefined => {
	try {
		const parsed = new URL(projectUrl.trim());
		if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
			return undefined;
		}
		parsed.pathname = `${parsed.pathname.replace(/\/+$/u, '')}/v1/consent/manifest`;
		return parsed.toString();
	} catch {
		return undefined;
	}
};

const resolveClaimProbeTarget = (
	source: { projectUrl?: string; manifestUrl?: string },
	skipIfNoLocalBreadcrumb?: { rootDir?: string }
): { isKnownSandbox: boolean; probeUrl: string } | undefined => {
	const trimmedManifestUrl = source.manifestUrl?.trim();
	const absoluteManifestUrl =
		trimmedManifestUrl && /^https?:\/\//iu.test(trimmedManifestUrl)
			? trimmedManifestUrl
			: undefined;
	const resolvedProjectManifestUrl = source.projectUrl
		? resolveProbeManifestUrl(source.projectUrl)
		: undefined;
	const rawUrl = absoluteManifestUrl ?? resolvedProjectManifestUrl;
	if (!rawUrl || !/^https?:\/\//iu.test(rawUrl)) {
		return undefined;
	}
	const projectIsSandbox = Boolean(
		source.projectUrl && isTemporarySandboxUrl(source.projectUrl)
	);
	const isSandboxHost = projectIsSandbox || isTemporarySandboxUrl(rawUrl);
	const hasBreadcrumb = Boolean(
		skipIfNoLocalBreadcrumb &&
		hasMatchingLocalClaimBreadcrumb(
			[source.projectUrl, absoluteManifestUrl, rawUrl],
			skipIfNoLocalBreadcrumb.rootDir
		)
	);
	if (skipIfNoLocalBreadcrumb && !hasBreadcrumb && !isSandboxHost) {
		return undefined;
	}
	const probeUrl =
		projectIsSandbox && resolvedProjectManifestUrl
			? resolvedProjectManifestUrl
			: rawUrl;
	return { isKnownSandbox: hasBreadcrumb || isSandboxHost, probeUrl };
};

export const verifyProjectClaimedForBuild = async (
	source: {
		projectUrl?: string;
		manifestUrl?: string;
		headers?: Record<string, string>;
		fetch?: typeof globalThis.fetch;
	},
	policy: Pick<ManifestBuildPolicy, 'command' | 'label' | 'logger'> & {
		mode?: { type: string };
		skipIfNoLocalBreadcrumb?: { rootDir?: string };
	}
): Promise<void> => {
	if (
		policy.command !== 'build' ||
		policy.mode?.type === 'testing' ||
		isUnclaimedBuildAllowed() ||
		!hasBuildManifestSource(source)
	) {
		return;
	}
	const target = resolveClaimProbeTarget(
		source,
		policy.skipIfNoLocalBreadcrumb
	);
	if (!target) {
		return;
	}
	const headersOrigin = source.manifestUrl
		? normalizeComparableOrigin(source.manifestUrl)
		: undefined;
	try {
		await fetchManifestClaimProbe(
			target.probeUrl,
			source.fetch ?? globalThis.fetch,
			policy,
			{
				headers: source.headers,
				headersOrigin,
				isKnownSandbox: target.isKnownSandbox,
			}
		);
	} catch (error) {
		rethrowIfUnclaimedOrExpired(error, policy, target.isKnownSandbox);
		policy.logger.warn(
			`could not verify whether the configured Inth project is claimed (${describeFailure(error, policy.label)}). Continuing build.`
		);
	}
};

const verifySkippedBuildClaim = async (
	source: ManifestBuildSource,
	policy: ManifestBuildPolicy
): Promise<void> => {
	if (
		policy.mode?.type === 'manifest' &&
		'snapshot' in policy.mode &&
		policy.mode.snapshot
	) {
		assertManifestClaimedForBuild(policy.mode.snapshot, policy);
	}
	await verifyProjectClaimedForBuild(source, {
		...policy,
		skipIfNoLocalBreadcrumb: {
			rootDir: policy.projectRoot ?? policy.envSource?.root,
		},
	});
};

/**
 * Applies the build policy around one manifest loader: `schema` picks the
 * URL (schema 2 asks for `manifestLevel`) and `load` fetches and validates.
 */
const loadUnderBuildPolicy = async <
	Manifest extends { unclaimed?: { expiresAt: string } },
>(
	source: ManifestBuildSource,
	policy: ManifestBuildPolicy,
	schema: 2 | 3,
	load: (source: ManifestBuildSource, label: string) => Promise<Manifest>
): Promise<Manifest | undefined> => {
	const { label, logger } = policy;
	const { explicit, mode } = failureModeFor(policy);
	const skipReason = policy.skipReason ?? buildSnapshotSkipReason(policy.mode);
	if (skipReason) {
		await verifySkippedBuildClaim(source, policy);
		logger.info(`skipped the consent manifest fetch because ${skipReason}.`);
		return undefined;
	}
	const envHint = policy.envNames?.length
		? ` Pass projectUrl or set ${policy.envNames.join(' or ')}.`
		: '';
	const configured = source.manifestUrl ?? source.projectUrl;
	if (!configured) {
		reportMissingSource(policy, { explicit, mode }, envHint);
		return undefined;
	}
	if (!hasBuildManifestSource(source)) {
		if (explicit && mode === 'fail') {
			try {
				resolveBuildManifestUrl(source, label);
			} catch (error) {
				throw new Error(`${(error as Error).message}${envHint}`, {
					cause: error,
				});
			}
		}
		logger.info(
			`skipped the consent manifest fetch because ${JSON.stringify(configured)} is not an absolute http(s) URL, so the server fetches the policy at runtime.`
		);
		return undefined;
	}
	const url = resolveBuildManifestUrl(source, label, schema);
	try {
		const manifest = await load(source, label);
		assertManifestClaimedForBuild(manifest, policy);
		return manifest;
	} catch (error) {
		rethrowIfUnclaimedOrExpired(
			error,
			policy,
			isKnownSandboxSource(
				[url, source.projectUrl],
				policy.projectRoot ?? policy.envSource?.root
			)
		);
		reportFetchFailure(policy, { explicit, mode }, url, error);
		return undefined;
	}
};

/**
 * Loads the snapshot a framework integration bundles, following one policy
 * in every framework:
 *
 * - The fetch waits at most 10 seconds.
 * - When it fails, `onBuildError` decides: `'runtime'` (the default)
 *   warns and returns `undefined` so the server fetches the policy at
 *   runtime, and asks the backend's `/v1/consent/init` when that fails too. `'fail'`
 *   throws. `INTH_ON_BUILD_ERROR` overrides the option.
 * - A missing backend URL counts as a failed fetch: `'fail'` throws, the
 *   default warns, and an explicit `'runtime'` skips with a notice.
 * - A framework `skipReason` skips the fetch. So does a relative or
 *   non-http(s) URL, unless `onBuildError` is explicitly `'fail'`, which
 *   then throws.
 *
 * @param source - Manifest URL, or backend URL whose `/v1/consent/manifest` is read.
 * @param policy - Command, label, logger, `onBuildError` and skip reason.
 * @returns The deployment's manifest, or `undefined` to fetch at runtime.
 * @throws {Error} When the fetch fails in `'fail'` mode, or `onBuildError`
 * or `INTH_ON_BUILD_ERROR` has an unknown value.
 * @internal
 */
export const loadManifestForBuild = (
	source: ManifestBuildSource,
	policy: ManifestBuildPolicy
): Promise<ConsentManifest | undefined> =>
	loadUnderBuildPolicy(source, policy, 2, loadBuildManifestWithTimeout);

/**
 * {@link loadManifestForBuild} for the schema-3 manifest (`V3Manifest`)
 * that the server render (`firstPaintForRequest`) and the policies consent
 * route read. The request leaves out `manifestLevel`, which asks for
 * schema 2.
 * @internal
 */
export const loadV3ManifestForBuild = (
	source: ManifestBuildSource,
	policy: ManifestBuildPolicy
): Promise<V3Manifest | undefined> =>
	loadUnderBuildPolicy(source, policy, 3, loadBuildV3ManifestWithTimeout);

/** Options every build integration takes. */
export interface ManifestBuildOptions {
	/**
	 * Absolute backend base URL. The build appends `/v1/consent/manifest`. Framework
	 * integrations read their public backend URL variable when it is unset.
	 */
	projectUrl?: string;
	/**
	 * What a failed manifest fetch does. `'runtime'` (the default) logs a
	 * warning, and the server fetches the policy at runtime, asking the
	 * backend's `/v1/consent/init` while the manifest is unavailable. `'fail'` stops
	 * the command. The `INTH_ON_BUILD_ERROR` environment variable
	 * overrides this option.
	 */
	onBuildError?: ManifestBuildErrorMode;
	/**
	 * Fetch implementation for the manifest request.
	 * @internal
	 */
	fetch?: typeof globalThis.fetch;
}

/** Options of the `consentManifest()` Vite plugins. */
export interface ConsentManifestPluginOptions extends ManifestBuildOptions {
	/**
	 * `'runtime'` never downloads a snapshot: `@inth/sdk/generated`
	 * exports `snapshot: undefined` and the app reads the manifest at
	 * runtime. Set it when the app's `manifest()` passes an absolute
	 * `manifestUrl` or `source: 'runtime'` (the modes `needsBuildSnapshot`
	 * in `@inth/sdk/server` says read none). Those discard the build's
	 * snapshot, but the bundle still imports it, so without this option the
	 * build fetches `${projectUrl}/v1/consent/manifest` and fails when that fetch
	 * fails.
	 *
	 * @default 'build'
	 */
	source?: 'build' | 'runtime';
	/**
	 * Adds an inline script to `index.html` that sends the `/v1/consent/init` request
	 * as the browser parses `<head>`, while the bundle downloads. The app's
	 * first `/v1/consent/init`, from the provider's default session or from
	 * `hosted()`, then uses that response instead of sending its own
	 * request. The default session sends no cookies with `/v1/consent/init`,
	 * so for a same-origin project URL it uses the response only when the
	 * script sets `credentials: 'omit'`.
	 *
	 * On by default. A production build that bundles the snapshot, as
	 * `manifest()` does, or sets `source: 'runtime'` leaves the script out,
	 * and so does a server-rendered app. The dev server can't tell which
	 * mode the app uses and always adds it, so a `manifest()` app sends one
	 * unused `/v1/consent/init` per page load in dev. Pass `false` to turn it off, or
	 * an object when the app sets `credentials`, a language override or
	 * `storageKey` on `hosted()` or the provider, or turns `journey` off, so
	 * the early request matches the one the app would send. The app never
	 * uses an early response sent with a country or region override or an
	 * `experiment`, so set `false` for those.
	 * Under a Content Security Policy, set Vite's `html.cspNonce` or allow
	 * the script's hash.
	 *
	 * @default true
	 */
	initPrefetch?: boolean | InitPrefetchOptions;
	/**
	 * Puts `@inth/react`'s stock banner in `index.html`, so it shows as soon
	 * as the `initPrefetch` request answers instead of after the app's
	 * JavaScript has run.
	 *
	 * `vite build` reads the manifest and renders the banner of its first
	 * choice policy, in the page's `<html lang>` (else English), hidden. The
	 * `/v1/consent/init` script then shows it when the answer names the same policy,
	 * language, branding and copy, and the visitor has no stored choice;
	 * otherwise the page removes it. `<ConsentBanner />` takes its place when
	 * it renders. A tap on it before then hides it and is recorded once the
	 * app has loaded.
	 *
	 * The banner's stylesheets move from the JavaScript into `index.html`
	 * for every page whose entry imports `ConsentBanner`, banner or not.
	 *
	 * Only a production build of a page whose entry imports `ConsentBanner`
	 * from `@inth/react` or `@inth/react` gets it, and only with the
	 * `initPrefetch` script. A failed manifest fetch leaves the banner out
	 * with a warning; it never fails the build. The build cannot read the
	 * provider's options, so set `false` when the app's banner differs from
	 * the stock one at first render: `i18n` messages, `legalLinks`, a
	 * `theme`, `components` slots, banner props, or a banner of its own.
	 *
	 * @default true
	 */
	staticBanner?: boolean;
}

/** Options of the inline `/v1/consent/init` script `initPrefetch` adds. */
export type InitPrefetchOptions = Pick<
	PrefetchOptions,
	'credentials' | 'experiment' | 'journey' | 'overrides' | 'storageKey'
>;

/** What `@inth/sdk/generated` exports. */
export interface GeneratedManifestModule {
	/** The backend URL the build read the manifest from. */
	projectUrl: string | undefined;
	/**
	 * The fetched manifest, or `undefined` to read it at runtime:
	 * schema 3 from {@link writeManifestCacheModule} and from the Vite
	 * plugin in a server-rendered app, schema 2 from the Vite plugin in a
	 * single-page app.
	 */
	snapshot: ConsentManifest | V3Manifest | undefined;
}

/**
 * The module the build integrations answer with the fetched snapshot. A
 * framework package's own `generated` entry re-exports it; the Vite plugin
 * serves those too for the packages its adapter names.
 * @internal
 */
export const GENERATED_MODULE_ID = '@inth/sdk/generated';

/** Where non-Vite builds write the snapshot, relative to the app root. */
export const MANIFEST_CACHE_DIR = 'node_modules/.cache/inth';

/**
 * Renders the module behind `@inth/sdk/generated`. With `serverOnly`, it
 * imports `server-only`, so a bundler that knows the marker (Next.js) fails
 * the build when client code imports it. With `clientStub`, `snapshot` is
 * `undefined` whatever the build fetched.
 * @param options - Whether to leave the snapshot out, and whether to add
 * the `server-only` import.
 * @internal
 */
const renderGeneratedModule = (
	module: GeneratedManifestModule,
	options: { clientStub?: boolean; serverOnly?: boolean } = {}
): string => {
	let snapshot = `export const snapshot = ${JSON.stringify(module.snapshot, null, 2)};`;
	if (options.clientStub) {
		snapshot =
			'// The snapshot stays on the server; the browser bundle never gets it.\nexport const snapshot = undefined;';
	} else if (!module.snapshot) {
		snapshot =
			'// The build has no snapshot, so the policy is read at runtime.\nexport const snapshot = undefined;';
	}
	return [
		'// Written by the Inth build integration. Do not edit.',
		...(options.serverOnly ? ["import 'server-only';"] : []),
		`export const projectUrl = ${JSON.stringify(module.projectUrl) ?? 'undefined'};`,
		snapshot,
		'',
	].join('\n');
};

/**
 * Renders declarations for a written `@inth/sdk/generated` module.
 * @param importSource - Module the `V3Manifest` type is imported from.
 * @returns TypeScript declarations.
 * @internal
 */
const renderGeneratedDeclarations = (importSource: string): string =>
	[
		`import type { V3Manifest } from '${importSource}';`,
		'',
		'export declare const projectUrl: string | undefined;',
		'export declare const snapshot: V3Manifest | undefined;',
		'',
	].join('\n');

/** Writes `source` unless the file already holds it, so watchers stay quiet. */
const writeModuleFile = async (
	outputFile: string,
	source: string
): Promise<string> => {
	let current: string | undefined;
	try {
		current = await readFile(outputFile, 'utf8');
	} catch (error) {
		if (
			!(error instanceof Error && 'code' in error && error.code === 'ENOENT')
		) {
			throw error;
		}
	}
	if (current !== source) {
		await mkdir(dirname(outputFile), { recursive: true });
		await writeFile(outputFile, source, 'utf8');
	}
	return outputFile;
};

/** The files {@link writeManifestCacheModule} writes. */
export interface ManifestCacheFiles {
	/** The module for browser bundles: `server-only`, and no snapshot. */
	browser: string;
	/** The module for server bundles, with the snapshot. */
	server: string;
}

/**
 * Fetches the schema-3 snapshot under the policy of
 * {@link loadManifestForBuild} and writes it under
 * `node_modules/.cache/inth/`, for bundlers without virtual modules.
 * `manifest.js` holds the snapshot for server bundles, in the schema
 * `firstPaintForRequest` and the policies consent route read.
 * `manifest.browser.js` is for browser bundles: it imports `server-only`, so
 * a bundler that knows the marker (Next.js) fails the build, and its
 * `snapshot` is `undefined` in any case. `manifest.d.ts` types
 * `manifest.js`.
 *
 * Without a snapshot, `manifest.js` exports `undefined`, so imports still
 * compile and the server fetches the manifest at runtime. A failure in
 * `'fail'` mode leaves the files untouched. An unchanged file is not
 * rewritten.
 *
 * @param defaults - Framework label, type import, app root, command,
 * backend URL variables, and why the framework cannot use a snapshot.
 * @param logger - Receives skip notices and warnings, without the label.
 * @returns The absolute paths of the server and browser modules.
 * @throws {Error} When the fetch fails in `'fail'` mode, or a file cannot be
 * written.
 * @internal
 */
export const writeManifestCacheModule = async (
	options: ManifestBuildOptions,
	defaults: {
		command: ManifestBuildCommand;
		envNames?: readonly string[];
		importSource: string;
		label: string;
		mode?: ConsentMode;
		rootDir?: string;
		skipReason?: string;
	},
	logger: ManifestBuildLogger = labelledBuildLogger(defaults.label)
): Promise<ManifestCacheFiles> => {
	const rootDir = defaults.rootDir ?? process.cwd();
	const modeProjectUrl =
		defaults.mode &&
		'projectUrl' in defaults.mode &&
		typeof defaults.mode.projectUrl === 'string'
			? defaults.mode.projectUrl
			: undefined;
	const rawModeManifestUrl =
		defaults.mode &&
		'manifestUrl' in defaults.mode &&
		typeof defaults.mode.manifestUrl === 'string'
			? defaults.mode.manifestUrl
			: undefined;
	// Only forward an absolute http(s) manifestUrl; a `/`-relative manifestUrl
	// still bundles its snapshot from `${projectUrl}/v1/consent/manifest`.
	const absoluteModeManifestUrl =
		rawModeManifestUrl && /^https?:\/\//iu.test(rawModeManifestUrl)
			? rawModeManifestUrl
			: undefined;
	// Match server precedence (`server-mode.model.ts`): mode.projectUrl beats
	// the top-level projectUrl when both are configured.
	const effectiveProjectUrl = modeProjectUrl || options.projectUrl;
	const snapshot = await loadV3ManifestForBuild(
		{
			fetch: options.fetch,
			manifestUrl: absoluteModeManifestUrl,
			projectUrl: effectiveProjectUrl,
		},
		{
			command: defaults.command,
			envNames: defaults.envNames,
			envSource: {
				mode: defaults.command === 'build' ? 'production' : 'development',
				root: rootDir,
			},
			label: defaults.label,
			logger,
			mode: defaults.mode,
			onBuildError: options.onBuildError,
			skipReason: defaults.skipReason,
		}
	);
	const directory = resolve(rootDir, MANIFEST_CACHE_DIR);
	const module = { projectUrl: effectiveProjectUrl, snapshot };
	const [server, browser] = await Promise.all([
		writeModuleFile(
			join(directory, 'manifest.js'),
			renderGeneratedModule(module)
		),
		writeModuleFile(
			join(directory, 'manifest.browser.js'),
			renderGeneratedModule(module, { clientStub: true, serverOnly: true })
		),
		writeModuleFile(
			join(directory, 'manifest.d.ts'),
			renderGeneratedDeclarations(defaults.importSource)
		),
	]);
	return { browser, server };
};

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
const buildsHtml = function buildsHtml(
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
	tags: string[];
	entriesAware: boolean;
	includeDependenciesRecursively: boolean;
}

/**
 * Every SDK package under `node_modules`, whatever the package manager:
 * `@inth/sdk` and the framework packages, not the CLI.
 */
const SDK_MODULE = /[\\/]node_modules[\\/]@inth[\\/](?!cli[\\/])/u;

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
	// Rolldown refuses `includeDependenciesRecursively: false` with strict entry
	// signatures.
	if (
		bundlerOptions.some(
			(options) => options?.preserveEntrySignatures === 'strict'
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
	load: (
		this: ManifestPluginContext | undefined,
		id: string,
		options?: { ssr?: boolean }
	) => Promise<string | undefined>;
	name: string;
	/**
	 * Puts the stock dialog's on-demand code in one chunk in a Rolldown
	 * browser build ({@link createDialogChunkPlugin}).
	 */
	options: DialogChunkPlugin['options'];
	outputOptions: DialogChunkPlugin['outputOptions'];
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

/**
 * Logged when a single-page app bundles a policy that depends on where the
 * visitor is. The browser doesn't know that, so `manifest()` asks the
 * backend's `/v1/consent/init` anyway unless the page supplies a location.
 */
const LOCATION_ADVICE =
	"the consent policy depends on the visitor's location, which the browser doesn't know. Unless you pass `inputs` or `geoUrl` to `manifest()`, every first visit still calls the backend's init, so the bundled policy adds bytes without saving a request. Consider leaving out `mode` and setting only `projectUrl`, which asks the hosted backend instead.";

/** What the plugin bundles: schema 3 for a server render, schema 2 for `manifest()`. */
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
 * Removes {@link CONSENT_CHUNK_GROUP} from a resolved config, for an app
 * the plugin learns only then is server-rendered.
 */
const dropConsentChunkGroup = function dropConsentChunkGroup(
	config: ManifestPluginConfig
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
		const index = groups?.indexOf(CONSENT_CHUNK_GROUP) ?? -1;
		if (groups && index !== -1) {
			groups.splice(index, 1);
		}
	}
};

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
 * single-page app gets the schema-2 manifest its `manifest()` reads.
 * `projectUrl` is public and reaches every environment.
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
	defaults: {
		envNames: readonly string[];
		label: string;
		serverRendered?: boolean | ((config: ManifestPluginConfig) => boolean);
		/**
		 * Packages whose modules import `@inth/sdk/generated`, through their
		 * own `generated` entry or directly. The plugin serves each one's
		 * `generated` entry and keeps it out of dependency pre-bundling, and
		 * server builds bundle the packages so the import reaches the plugin
		 * instead of Node. `@inth/sdk` is always included.
		 */
		packages?: readonly string[];
		/**
		 * Packages that ship framework source files, such as `.vue`, which
		 * Vite's dependency pre-bundling cannot load. They stay out of it.
		 */
		sourcePackages?: readonly string[];
		/**
		 * Warn when the snapshot's policy depends on the visitor's location,
		 * which a single-page app's `manifest()` can't resolve on its own.
		 */
		adviseHostedForLocation?: boolean;
		/**
		 * Virtual/stub specifier aliased to the app's `inth.config.*` at the
		 * project root when present, such as `@inth/tanstack-start/user-config`.
		 */
		userConfigId?: string;
	}
): ConsentManifestPlugin => {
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
	// The stock dialog's on-demand code in a few files (Vite 8).
	const dialogChunks = createDialogChunkPlugin();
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
	 * A server render reads the schema-3 manifest (`firstPaintForRequest`);
	 * a single-page app's `manifest()` reads schema 2.
	 */
	const fetchSnapshot = async (): Promise<BuildSnapshot | undefined> => {
		try {
			await ensureProjectUrl();
			const source = { fetch: options.fetch, projectUrl };
			if (serverRendered) {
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
		const script = `<script id="${PREFETCH_SCRIPT_ID}">${buildPrefetchScript(
			prefetchOptions
		)}</script>`;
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
	let manifestForBanner: Promise<ConsentManifest | undefined> | undefined;
	const loadManifestForBanner = (): Promise<ConsentManifest | undefined> => {
		manifestChecked = true;
		manifestForBanner ??= loadManifestForBuild(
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
	const addStaticBanner = async (
		html: string,
		context: ManifestHtmlContext | undefined,
		prefetched: boolean
	): Promise<string | undefined> => {
		const { bundle, chunk } = context ?? {};
		if (!(chunk && bundle && staticBannerOn())) {
			return undefined;
		}
		const reactRoot = findPageBanner(chunk, bundle);
		const renderer = reactRoot
			? await loadStaticBannerRenderer(reactRoot)
			: undefined;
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
		const banner = manifest
			? renderStaticBannerHtml(renderer, manifest, {
					language,
					storageKey:
						typeof options.initPrefetch === 'object'
							? options.initPrefetch.storageKey
							: undefined,
				})
			: undefined;
		return injectStaticBanner(html, {
			banner: banner?.html,
			// Only the container the banner shows, when the renderer can say.
			sheets: renderStaticBannerSheets(
				renderer.staticBannerSheets?.(banner?.html) ??
					renderer.STATIC_BANNER_SHEETS
			),
		});
	};
	return {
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
			// Server-rendered adapters keep their framework's chunking.
			if (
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
				...consentChunkGroupsConfig(userConfig, [CONSENT_CHUNK_GROUP]),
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
			if (serverRendered && typeof rendered === 'function') {
				// Server-rendered adapters keep their framework's chunking.
				dropConsentChunkGroup(config);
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
			this: ManifestPluginContext | undefined,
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
			const consumer =
				this?.environment?.config?.consumer ??
				(loadOptions?.ssr ? 'server' : 'client');
			const clientStub = serverRendered && consumer === 'client';
			if (command() === 'dev') {
				return renderGeneratedModule(
					{
						projectUrl,
						snapshot:
							clientStub || runtimeOnly ? undefined : await loadSnapshot(),
					},
					{ clientStub }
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
		options: dialogChunks.options,
		outputOptions: dialogChunks.outputOptions,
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
					snapshot ? `(${JSON.stringify(snapshot)})` : 'void 0'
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
			const clientBanner = staticBannerOn()
				? clientBannerPath(id, importer)
				: undefined;
			if (clientBanner) {
				// Pages with the static banner load the stock banner's code
				// after the page's own.
				return clientBanner;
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
