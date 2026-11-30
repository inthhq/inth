/**
 * `@inth/svelte/generated` — the schema-3 manifest snapshot and backend URL
 * that `consentManifest()` from `@inth/svelte/vite` downloaded. The plugin
 * serves this module; without it, both exports are `undefined`.
 */
import {
	projectUrl as rawProjectUrl,
	snapshot as rawSnapshot,
} from '@inth/sdk/generated';
import type { V3Manifest } from '@inth/sdk/schema/v3';

export const projectUrl: string | undefined = rawProjectUrl;
export const snapshot: V3Manifest | undefined = rawSnapshot as unknown as
	| V3Manifest
	| undefined;
