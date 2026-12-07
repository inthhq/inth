/**
 * Node-only: the manifest request framework build integrations send.
 *
 * @packageDocumentation
 * @internal
 */
import type { ConsentManifest } from '@inth/sdk-schema/types';
import type { V3Manifest } from '@inth/sdk-schema/v3';
import { parseV3ManifestWire as parseV3Manifest } from '@inth/sdk-schema/v3-wire';

import { inthVersionHeaders } from './libs/inth-version-header';
import { withManifestLevel } from './manifest-runtime/level';
import { loadStaticManifest } from './server/static-manifest.api';
import { loadStaticV3Manifest } from './session/static-manifest';
import { readApiError } from './transports/v1/inth-api-error';
import { V1_ROUTES } from './transports/v1/v1-routes';

/**
 * The manifest URL a build reads: `manifestUrl`, or the backend URL's
 * `/v1/consent/manifest`. The schema-2 manifest asks for this SDK's
 * `manifestLevel`; the same path without it answers schema 3.
 * @throws {Error} When the source is not an absolute http(s) URL.
 * @internal
 */
export const resolveBuildManifestUrl = (
	options: {
		projectUrl?: string;
		manifestUrl?: string;
	},
	label: string,
	schema: 2 | 3 = 2
): string => {
	const source = options.manifestUrl ?? options.projectUrl;
	let url: URL;
	try {
		url = new URL(source ?? '');
	} catch {
		throw new Error(
			`${label}: build-time manifests require an absolute upstream URL.`
		);
	}
	if (url.protocol !== 'http:' && url.protocol !== 'https:') {
		throw new Error(
			`${label}: build-time manifests require an http(s) upstream URL.`
		);
	}
	if (options.manifestUrl === undefined) {
		url.pathname = `${url.pathname.replace(/\/+$/u, '')}${V1_ROUTES.manifest}`;
		return schema === 3 ? url.href : withManifestLevel(url.href);
	}
	return url.href;
};

/**
 * Loads a snapshot from an absolute upstream URL during framework setup.
 * @param options - Manifest URL, or backend URL whose `/v1/consent/manifest` is read.
 * @param label - Framework name for errors.
 * @throws {Error} When the source is relative, missing or cannot be fetched.
 * @internal
 */
export const loadBuildManifest = (
	options: {
		projectUrl?: string;
		manifestUrl?: string;
		fetch?: typeof globalThis.fetch;
	},
	label: string
): Promise<ConsentManifest> =>
	loadStaticManifest(
		{
			fetch: options.fetch,
			manifestUrl: resolveBuildManifestUrl(options, label),
		},
		label
	);

/**
 * Longest a build or dev server waits for the manifest, in milliseconds.
 * A backend that never answers then counts as a failed fetch instead of
 * holding the command.
 */
export const BUILD_MANIFEST_TIMEOUT_MS = 10_000;

interface BuildManifestSource {
	projectUrl?: string;
	manifestUrl?: string;
	fetch?: typeof globalThis.fetch;
}

/** The source's `fetch`, or the global one, giving up after {@link BUILD_MANIFEST_TIMEOUT_MS}. */
const withBuildTimeout = (source: BuildManifestSource): BuildManifestSource => {
	const fetchImpl = source.fetch ?? globalThis.fetch?.bind(globalThis);
	return {
		...source,
		fetch:
			fetchImpl &&
			((input, init) =>
				fetchImpl(input, {
					...init,
					signal: AbortSignal.timeout(BUILD_MANIFEST_TIMEOUT_MS),
				})),
	};
};

/**
 * {@link loadBuildManifest} with the given or global `fetch`, waiting at
 * most {@link BUILD_MANIFEST_TIMEOUT_MS} for the backend.
 * @param source - Manifest URL, or backend URL whose `/v1/consent/manifest` is read.
 * @param label - Framework name for errors.
 * @internal
 */
export const loadBuildManifestWithTimeout = (
	source: BuildManifestSource,
	label: string
): Promise<ConsentManifest> =>
	loadBuildManifest(withBuildTimeout(source), label);

/**
 * The schema-3 manifest (`V3Manifest`) the server render and the consent
 * route read, waiting at most {@link BUILD_MANIFEST_TIMEOUT_MS}.
 * @param source - Manifest URL, or backend URL whose `/v1/consent/manifest` is read.
 * @param label - Framework name for errors.
 * @throws {Error} When the source is relative, the fetch fails, or the
 * answer is not a schema-3 manifest.
 * @internal
 */
export const loadBuildV3ManifestWithTimeout = (
	source: BuildManifestSource,
	label: string
): Promise<V3Manifest> => {
	const timed = withBuildTimeout(source);
	return loadStaticV3Manifest(
		{
			fetch: timed.fetch,
			manifestUrl: resolveBuildManifestUrl(source, label, 3),
		},
		label
	);
};

/**
 * Fetches `/v1/consent/manifest` once for build-time static banner rendering,
 * parsing schema 3 (`V3Manifest`) when returned and falling back to schema 2
 * (`ConsentManifest`) for older backends/fixtures.
 *
 * @internal
 */
export const loadBuildBannerManifestWithTimeout =
	async function loadBuildBannerManifestWithTimeout(
		source: BuildManifestSource,
		label: string
	): Promise<V3Manifest | ConsentManifest> {
		const timed = withBuildTimeout(source);
		const fetchImpl = timed.fetch ?? globalThis.fetch?.bind(globalThis);
		if (!fetchImpl) {
			throw new Error(`${label}: no fetch available.`);
		}
		const manifestUrl = resolveBuildManifestUrl(source, label, 3);
		const response = await fetchImpl(manifestUrl, {
			headers: { accept: 'application/json', ...inthVersionHeaders() },
			method: 'GET',
		});
		if (!response.ok) {
			throw await readApiError(`${label}: ${V1_ROUTES.manifest}`, response);
		}
		const body: unknown = await response.json();
		if (
			typeof body === 'object' &&
			body !== null &&
			'schema' in body &&
			(body as { schema?: unknown }).schema === 3
		) {
			try {
				return parseV3Manifest(body);
			} catch (cause) {
				throw new Error(
					`${label}: ${V1_ROUTES.manifest} returned an invalid schema-3 consent manifest.`,
					{ cause }
				);
			}
		}
		try {
			const { parseConsentManifest } = await import('@inth/sdk-schema');
			return parseConsentManifest(body);
		} catch (cause) {
			throw new Error(
				`${label}: ${V1_ROUTES.manifest} returned an invalid consent manifest.`,
				{ cause }
			);
		}
	};
