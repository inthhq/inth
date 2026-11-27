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
	DeferredConsentDialog as ConsentDialog,
	DeferredOptOutConfirmation as OptOutConfirmation,
} from '@inth/react/deferred';
export type { InthProviderOptions, InthProviderProps } from './inth-provider';
export { InthProvider } from './inth-provider';
