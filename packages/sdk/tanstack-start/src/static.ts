/**
 * `@inth/tanstack-start/static`: build-time schema-3 manifest helpers.
 */
import type { V3Manifest } from '@inth/sdk/schema/v3';
import {
	createStaticV3ManifestModule,
	loadStaticV3Manifest,
} from '@inth/sdk/session';
import type { StaticManifestModuleOptions } from '@inth/sdk/session';

export type { V3Manifest } from '@inth/sdk/schema/v3';
export type { StaticManifestModuleOptions } from '@inth/sdk/session';

/** Fetches and validates a schema-3 manifest (`V3Manifest`). */
export const loadStaticManifest = (
	options: Pick<StaticManifestModuleOptions, 'manifestUrl' | 'fetch'>
): Promise<V3Manifest> =>
	loadStaticV3Manifest(options, '@inth/tanstack-start/static');

/** Generates a typed TypeScript module exporting a schema-3 `V3Manifest`. */
export const createStaticManifestModule = (
	options: StaticManifestModuleOptions
): Promise<string> =>
	createStaticV3ManifestModule(options, '@inth/tanstack-start/static');
