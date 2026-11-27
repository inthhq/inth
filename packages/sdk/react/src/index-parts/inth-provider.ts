/**
 * One group of `@inth/react`'s public exports. The package index re-exports
 * each group with `export *`, so a bundler that splits code by reachability
 * (esbuild) does not treat every module the index names as part of an app
 * that imports one hook: only the groups it uses are live.
 */
export { InthProvider } from '#consent-provider';
export {
	ConsentSessionProvider,
	type ConsentSessionProviderProps,
} from '../session/consent-session-provider';
export { policyPacks, type PolicyPacksOptions } from '@inth/sdk/session';
