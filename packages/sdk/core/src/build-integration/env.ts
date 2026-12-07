/**
 * Environment, config-file discovery, error-mode resolution, and logger
 * helpers shared across framework build integrations.
 *
 * @packageDocumentation
 * @internal
 */
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import {
	BUILD_MANIFEST_TIMEOUT_MS,
	resolveBuildManifestUrl,
} from '../build.api';
import type { ConsentMode } from '../modes';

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
export const hasBuildManifestSource = (options: {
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
export const MANIFEST_BUILD_ERROR_ENV = 'INTH_ON_BUILD_ERROR';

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
export const resolveManifestBuildErrorMode = (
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
export const labelledBuildLogger = (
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

/** Source fields accepted by build-time manifest loaders. */
export interface ManifestBuildSource {
	projectUrl?: string;
	manifestUrl?: string;
	fetch?: typeof globalThis.fetch;
}

export const describeFailure = (error: unknown, label: string): string => {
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
