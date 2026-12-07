import type { V3Manifest } from '@inth/nextjs/static';
import { createManifestTransport } from '@inth/sdk/session';
import type { V2Transport } from '@inth/sdk/session';

/**
 * The schema-3 manifest shape `@inth/nextjs/static` generates at build time.
 */
export type CompatManifest = V3Manifest;

export interface StaticTransportOptions {
	/** Absolute project URL used for `/v1/consent/commands` and `/v1/consent/state`. */
	projectUrl: string;
	/** Schema-3 manifest generated at build time by `createStaticManifestModule`. */
	manifest: CompatManifest;
}

/**
 * The `output: 'export'` path: init comes from the schema-3 manifest bundled
 * into the app, so the browser resolves from the inline snapshot and posts
 * saves to `projectUrl`.
 */
export const createStaticTransport = function createStaticTransport({
	projectUrl,
	manifest,
}: StaticTransportOptions): V2Transport {
	return createManifestTransport({
		backendURL: projectUrl,
		snapshot: manifest,
		// No `geoUrl`: an export has no location, so it reads the manifest's
		// unknown-location row, as a server render without geo headers does.
		territory: null,
	});
};
