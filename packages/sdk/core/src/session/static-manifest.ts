/**
 * Build-time schema-3 static manifest helpers (`loadStaticManifest` and
 * `createStaticManifestModule`) shared by framework `/static` entries.
 *
 * @packageDocumentation
 */

import type { V3Manifest } from '@inth/sdk-schema/v3';
import {
	parseV3ManifestWire as parseV3Manifest,
	V3_ROUTES,
} from '@inth/sdk-schema/v3-wire';

import { inthVersionHeaders } from '../libs/inth-version-header';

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

/**
 * Fetches and validates a schema-3 manifest (`V3Manifest`) for build-time use.
 */
export const loadStaticV3Manifest = async function loadStaticV3Manifest(
	options: Pick<StaticManifestModuleOptions, 'manifestUrl' | 'fetch'>,
	pkg: string
): Promise<V3Manifest> {
	const fetchImpl = options.fetch ?? globalThis.fetch?.bind(globalThis);
	if (!fetchImpl) {
		throw new Error(`${pkg}: no fetch available.`);
	}
	const response = await fetchImpl(options.manifestUrl, {
		headers: { accept: 'application/json', ...inthVersionHeaders() },
		method: 'GET',
	});
	if (!response.ok) {
		let suffix = '';
		if (response.status === 410) {
			try {
				const text = await response.text();
				if (/sandbox_expired/u.test(text)) {
					suffix = ' (sandbox_expired)';
				}
			} catch {
				// Status-only error still applies if the body cannot be read.
			}
		}
		const error = new Error(
			`${pkg}: ${V3_ROUTES.manifest} responded with status ${response.status}${suffix}.`
		);
		(error as { status?: number }).status = response.status;
		throw error;
	}
	try {
		return parseV3Manifest(await response.json());
	} catch (cause) {
		const error = new Error(
			`${pkg}: ${V3_ROUTES.manifest} returned an invalid schema-3 consent manifest.`
		);
		(error as { cause?: unknown }).cause = cause;
		throw error;
	}
};

/**
 * Generates a typed TypeScript module exporting a schema-3 `V3Manifest`.
 */
export const createStaticV3ManifestModule =
	async function createStaticV3ManifestModule(
		options: StaticManifestModuleOptions,
		pkg: string
	): Promise<string> {
		const exportName = options.exportName ?? 'consentManifest';
		if (
			!/^[A-Za-z_$][\w$]*$/u.test(exportName) ||
			RESERVED_EXPORT_NAMES.has(exportName)
		) {
			throw new Error(
				`${pkg}: exportName must be a valid identifier, received ${JSON.stringify(exportName)}.`
			);
		}
		const importSource = options.importSource ?? pkg;
		if (!/^[A-Za-z0-9@_./+~-]+$/u.test(importSource)) {
			throw new Error(
				`${pkg}: importSource must be a module specifier, received ${JSON.stringify(importSource)}.`
			);
		}
		const manifest = await loadStaticV3Manifest(options, pkg);
		return [
			`import type { V3Manifest } from '${importSource}';`,
			'',
			`export const ${exportName} = ${JSON.stringify(manifest, null, 2)} as const satisfies V3Manifest;`,
			'',
		].join('\n');
	};
