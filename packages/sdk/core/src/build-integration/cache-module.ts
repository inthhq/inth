/**
 * Generated `@inth/sdk/generated` module rendering and filesystem cache
 * (`node_modules/.cache/inth/`) for non-Vite build integrations.
 *
 * @packageDocumentation
 * @internal
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';

import type { ConsentManifest } from '@inth/sdk-schema/types';
import type { V3Manifest } from '@inth/sdk-schema/v3';

import type { ConsentMode } from '../modes';
import { labelledBuildLogger } from './env';
import type { ManifestBuildCommand, ManifestBuildLogger } from './env';
import { loadV3ManifestForBuild } from './manifest-fetch';
import type { ManifestBuildOptions } from './manifest-fetch';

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
 * Mark only the original server export, then freeze the entire JSON tree.
 * Vite inserts this expression after tree-shaking, so it must stand alone.
 */
export const serverSnapshotExpression = (json: string): string =>
	[
		'/* @__PURE__ */ (function (snapshot) {',
		'Object.defineProperty(snapshot, Symbol.for("inth.generatedSnapshot"), { value: snapshot });',
		'function freeze(value) { if (value && typeof value === "object") {',
		'Object.freeze(value); Object.values(value).forEach(freeze);',
		'} }',
		'freeze(snapshot); return snapshot;',
		`})(${json})`,
	].join(' ');

/**
 * Renders the module behind `@inth/sdk/generated`. With `serverOnly`, it
 * imports `server-only`, so a bundler that knows the marker (Next.js) fails
 * the build when client code imports it. With `clientStub`, `snapshot` is
 * `undefined` whatever the build fetched.
 * @param options - Whether to leave the snapshot out, and whether to add
 * the `server-only` import.
 * @internal
 */
export const renderGeneratedModule = (
	module: GeneratedManifestModule,
	options: {
		clientStub?: boolean;
		serverOnly?: boolean;
		serverRendered?: boolean;
	} = {}
): string => {
	let snapshot: string;
	if (options.clientStub) {
		snapshot =
			'// The snapshot stays on the server; the browser bundle never gets it.\nexport const snapshot = undefined;';
	} else if (module.snapshot) {
		const json = JSON.stringify(module.snapshot, null, 2);
		snapshot = `export const snapshot = ${options.serverRendered ? serverSnapshotExpression(json) : json};`;
	} else {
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
			renderGeneratedModule(module, { serverRendered: true })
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
