/**
 * The first of the engine's two browser imports: the session runtime the
 * engine builds (the session, its kernel, outbox and policy packs). It
 * holds no React, so it runs before the rest of the engine, in a task of
 * its own.
 *
 * The rest of the engine loads with `loadRootEngine`, an `import()` in this
 * module's chunk. The bundler then leaves out of the rest's chunks every
 * module this one brought, which an `import()` from the first-load chunk
 * would copy.
 *
 * @packageDocumentation
 * @internal
 */

// oxlint-disable-next-line oxc/no-barrel-file -- What the engine's provider builds its runtime from.
export { createSessionRuntimeWith } from '@inth/sdk/runtime/session';
export {
	createManifestTransport,
	createOwnedSessionRuntime,
	createV2Transport,
	policyPacks,
} from '@inth/sdk/session';

/** Imports the rest of the engine. @internal */
export const loadRootEngine = () => import('./root-engine');
