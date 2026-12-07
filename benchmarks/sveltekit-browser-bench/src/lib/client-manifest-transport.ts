/**
 * Browser-resolved schema-3 manifest transport for the `client-manifest` arm.
 *
 * The SvelteKit layer resolves manifests on the server by default
 * (`inthHandle` with `manifest()`, plus `createConsentRoute`). This helper
 * exercises the client-side manifest transport directly against the schema-3
 * `/api/bench-consent` fixture.
 */
import { parseV3Manifest } from '@inth/sdk/schema/v3';
import type { V3Manifest } from '@inth/sdk/schema/v3';
import { createManifestTransport } from '@inth/sdk/session';
import type { V2Transport } from '@inth/sdk/session';

const BACKEND_URL = '/api/bench-consent';
const MANIFEST_URL = '/api/bench-consent/v1/consent/manifest';

const fetchManifest = async function fetchManifest(): Promise<V3Manifest> {
	const response = await fetch(MANIFEST_URL, {
		headers: { accept: 'application/json' },
		method: 'GET',
	});
	if (!response.ok) {
		throw new Error(
			`sveltekit-browser-bench: /manifest responded ${response.status}`
		);
	}
	return parseV3Manifest(await response.json());
};

/**
 * Build the schema-3 browser manifest transport for the `client-manifest` arm.
 */
export const createBrowserManifestTransport =
	async function createBrowserManifestTransport(): Promise<V2Transport> {
		const snapshot = await fetchManifest();
		return createManifestTransport({
			backendURL: BACKEND_URL,
			snapshot,
		});
	};
