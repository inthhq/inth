/**
 * Step 1a of the Next.js deferred engine import: loads `@inth/policy-packs`
 * in its own short task (~15 ms on 4x mobile) before importing the session
 * runtime (`./engine-session`) from this chunk so nothing downloads twice.
 *
 * @packageDocumentation
 * @internal
 */

export * from '@inth/sdk/session-policy';

/** Imports Step 1b (the consent session and transports). @internal */
export const loadEngineSession = () => import('./engine-session');
