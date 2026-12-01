/**
 * Core consent session and transports without the direct-session legacy reader
 * wrapper (`create-consent-session.ts`), so Step 1b of a deferred browser
 * engine import preloads `session.ts` while leaving legacy readers behind
 * their on-demand `import()`.
 *
 * @packageDocumentation
 * @internal
 */

export { createManifestTransport } from './manifest';
export { createConsentSession } from './session';
export { createV2Transport } from './transport';
