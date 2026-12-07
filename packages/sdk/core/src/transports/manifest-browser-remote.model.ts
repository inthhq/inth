/**
 * The network half of the browser manifest resolver: fetching the manifest
 * when the build bundled none, and asking `geoUrl` for the visitor's
 * location. A page with a bundled snapshot and no `geoUrl` never runs
 * either, so the resolver loads this module only when it needs one.
 *
 * @internal
 */
import type { ConsentManifest } from '@inth/sdk-schema/types';

import { createManifestRequestInit } from './manifest-request.model';
import { readApiError } from './v1/inth-api-error';

/** Legacy visitor location inputs for the internal manifest-browser transport. */
export interface ManifestModeInputs {
	country?: string;
	region?: string;
}

/**
 * Fetch the backend's consent manifest.
 *
 * @throws {Error} When the backend answers with an error status.
 * @internal
 */
export const fetchManifest = async function fetchManifest(
	manifestUrl: string,
	fetchImpl: typeof globalThis.fetch,
	options: {
		credentials?: RequestCredentials;
		headers?: Record<string, string>;
		includeVersionHeader?: boolean;
	}
): Promise<ConsentManifest> {
	const response = await fetchImpl(
		manifestUrl,
		createManifestRequestInit(options)
	);
	if (!response.ok) {
		throw await readApiError(
			'inth manifest transport: /v1/consent/manifest',
			response
		);
	}
	return (await response.json()) as ConsentManifest;
};

const normalizeGeoValue = function normalizeGeoValue(
	value: unknown
): string | undefined {
	return typeof value === 'string' && value.trim()
		? value.trim().toUpperCase()
		: undefined;
};

/**
 * A location as the policy resolver reads it: trimmed, upper-case codes,
 * from `country`/`region` or else `countryCode`/`regionCode`. A field that
 * is not a non-blank string is unknown.
 *
 * @internal
 */
export const readGeoInputs = function readGeoInputs(
	payload: unknown
): ManifestModeInputs {
	const geo = (payload ?? {}) as Record<string, unknown>;
	return {
		country:
			normalizeGeoValue(geo.country) ?? normalizeGeoValue(geo.countryCode),
		region: normalizeGeoValue(geo.region) ?? normalizeGeoValue(geo.regionCode),
	};
};

/**
 * Ask a same-origin route for the visitor's `{ country, region }`.
 *
 * @returns The location, or `undefined` when the route fails; the `/v1/consent/init`
 * fallback still answers then.
 * @internal
 */
export const fetchGeoInputs = async function fetchGeoInputs(
	geoUrl: string,
	fetchImpl: typeof globalThis.fetch
): Promise<ManifestModeInputs | undefined> {
	try {
		const response = await fetchImpl(geoUrl, {
			credentials: 'same-origin',
			headers: { accept: 'application/json' },
			method: 'GET',
		});
		if (!response.ok) {
			return undefined;
		}
		return readGeoInputs(await response.json());
	} catch {
		return undefined;
	}
};
