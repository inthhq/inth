/**
 * `@inth/policy-packs`: the policy engine shared by the backend, CLI and
 * SDKs. The root entry exports types and vocabulary only; each module has
 * its own subpath so browsers load only what they run.
 */

export type * from './types';
export * from './vocabulary';
