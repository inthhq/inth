/**
 * Core consent session, transports, and `@inth/policies` helpers loaded
 * in Step 2 of `sessionRuntimeLoader` (from `./policy-engine`), leaving
 * legacy readers behind their own on-demand `import()`.
 *
 * @packageDocumentation
 * @internal
 */

export { migratedDenial } from '@inth/policies/gate';
export { restrictionCovers } from '@inth/policies/state';
export { createManifestTransport } from './manifest';
export { createConsentSession, readsSharedCookieSubject } from './session';
export { createV2Transport } from './transport';
