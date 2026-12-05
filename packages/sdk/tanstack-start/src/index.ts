/**
 * `@inth/tanstack-start` client entry for the policies consent session.
 */

export type {
	ConsentMode,
	ConsentModeType,
	HostedMode,
	ManifestMode,
	ManifestModeInputs,
	ManifestModeOptions,
	TestingMode,
} from '@inth/sdk/modes';
export { hosted, manifest } from '@inth/sdk/modes';
// oxlint-disable-next-line oxc/no-barrel-file -- Public entry re-exporting @inth/react with TanStack Start's InthProvider.
export * from '@inth/react';
export {
	DeferredConsentBanner as ConsentBanner,
	DeferredOptOutConfirmation as OptOutConfirmation,
} from '@inth/react/deferred';
// Export `defineConsentConfig` BEFORE `./inth-provider`: `./inth-provider`
// imports `@inth/tanstack-start/user-config` (the app's `inth.config.ts`),
// which imports `defineConsentConfig` from this entry. Evaluating `./config`
// first breaks the circular TDZ at module load.
export type { ConsentConfig, DefinedConsentConfig } from './config';
export { defineConsentConfig } from './config';
export type { InthProviderOptions, InthProviderProps } from './inth-provider';
export { InthProvider } from './inth-provider';
