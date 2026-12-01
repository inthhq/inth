/**
 * Step 1b of the Next.js deferred engine import: the consent session and
 * transports, loaded from `./engine-policy`'s chunk so `@inth/policy-packs`
 * stays in Step 1a, and leaving `session-kernel` and the React provider for
 * `./root-engine` (Step 2) so no single chunk exceeds ~160 KB.
 *
 * @packageDocumentation
 * @internal
 */

// oxlint-disable-next-line oxc/no-barrel-file -- What the engine's provider builds its session from.
export {
	createConsentSession,
	createManifestTransport,
	createV2Transport,
} from '@inth/sdk/session-core';

/** Imports Step 2 (the session kernel and React provider). @internal */
export const loadRootEngine = () => import('./root-engine');
