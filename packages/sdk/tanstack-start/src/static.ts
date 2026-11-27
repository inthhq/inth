/**
 * `@inth/tanstack-start/static`: build-time schema-3 manifest helpers.
 */
import { parseV3Manifest, V3_ROUTES } from '@inth/sdk/schema/v3';
import type { V3Manifest } from '@inth/sdk/schema/v3';

export type { V3Manifest } from '@inth/sdk/schema/v3';

export interface StaticManifestModuleOptions {
	manifestUrl: string;
	fetch?: typeof globalThis.fetch;
	exportName?: string;
	importSource?: string;
}

const RESERVED_EXPORT_NAMES = new Set([
	'arguments',
	'await',
	'break',
	'case',
	'catch',
	'class',
	'const',
	'continue',
	'debugger',
	'default',
	'delete',
	'do',
	'else',
	'enum',
	'eval',
	'export',
	'extends',
	'false',
	'finally',
	'for',
	'function',
	'if',
	'implements',
	'import',
	'in',
	'instanceof',
	'interface',
	'let',
	'new',
	'null',
	'package',
	'private',
	'protected',
	'public',
	'return',
	'static',
	'super',
	'switch',
	'this',
	'throw',
	'true',
	'try',
	'typeof',
	'var',
	'void',
	'while',
	'with',
	'yield',
]);

/** Fetches and validates a schema-3 manifest (`V3Manifest`). */
export const loadStaticManifest = async function loadStaticManifest(
	options: Pick<StaticManifestModuleOptions, 'manifestUrl' | 'fetch'>
): Promise<V3Manifest> {
	const fetchImpl = options.fetch ?? globalThis.fetch?.bind(globalThis);
	if (!fetchImpl) {
		throw new Error('@inth/tanstack-start/static: no fetch available.');
	}
	const response = await fetchImpl(options.manifestUrl, {
		headers: { accept: 'application/json' },
		method: 'GET',
	});
	if (!response.ok) {
		throw new Error(
			`@inth/tanstack-start/static: ${V3_ROUTES.manifest} responded with status ${response.status}.`
		);
	}
	try {
		return parseV3Manifest(await response.json());
	} catch (cause) {
		const error = new Error(
			`@inth/tanstack-start/static: ${V3_ROUTES.manifest} returned an invalid schema-3 consent manifest.`
		);
		(error as { cause?: unknown }).cause = cause;
		throw error;
	}
};

/** Generates a typed TypeScript module exporting a schema-3 `V3Manifest`. */
export const createStaticManifestModule =
	async function createStaticManifestModule(
		options: StaticManifestModuleOptions
	): Promise<string> {
		const exportName = options.exportName ?? 'consentManifest';
		if (
			!/^[A-Za-z_$][\w$]*$/u.test(exportName) ||
			RESERVED_EXPORT_NAMES.has(exportName)
		) {
			throw new Error(
				`@inth/tanstack-start/static: exportName must be a valid identifier, received ${JSON.stringify(exportName)}.`
			);
		}
		const importSource = options.importSource ?? '@inth/tanstack-start/static';
		if (!/^[A-Za-z0-9@_./+~-]+$/u.test(importSource)) {
			throw new Error(
				`@inth/tanstack-start/static: importSource must be a module specifier, received ${JSON.stringify(importSource)}.`
			);
		}
		const manifest = await loadStaticManifest(options);
		return [
			`import type { V3Manifest } from '${importSource}';`,
			'',
			`export const ${exportName} = ${JSON.stringify(manifest, null, 2)} as const satisfies V3Manifest;`,
			'',
		].join('\n');
	};
