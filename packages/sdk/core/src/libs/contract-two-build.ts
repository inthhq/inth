/**
 * Whether this build can run contract 2 (`contract: policyPacks()`).
 *
 * The script-tag builds replace this module with one that says `false`
 * (`browser/rslib.config.ts`): a script tag cannot opt into contract 2, so
 * every branch on it is dead code there and the contract-1 first load
 * carries none of it. Bundlers inline the constant everywhere else.
 *
 * @internal
 */
export const CONTRACT_TWO_BUILD = true;
