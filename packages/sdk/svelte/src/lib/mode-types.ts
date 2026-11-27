/**
 * Internal mode type aliases shared without creating circular imports between
 * `selected-mode.ts`, `testing.ts`, and `transports/manifest.ts`.
 *
 * @internal
 */
export type { SvelteTestingMode } from './testing';
export type { SvelteManifestMode } from './transports/manifest';
