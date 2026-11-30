/**
 * `@inth/svelte/gpp` — the IAB Global Privacy Platform module for the policies
 * session. Pass it as `loadGPP: () => import('@inth/svelte/gpp')` to a runtime
 * you create with `createConsentRuntime()`. With the provider's own `gpp`
 * option you need no import.
 */
export {
	createSessionGPP,
	createSessionGPP as createGPP,
	destroyGPPStub,
	encodeGPPString,
	encodeUSSection,
	GPP_VERSION,
	initializeGPPStub,
	resolveUSSectionDefinition,
	resolveUSSectionValues,
	US_NATIONAL_SECTION,
	US_SECTIONS,
	US_STATE_SECTIONS,
} from '@inth/sdk/iab/gpp';
export type {
	CreateSessionGPPOptions,
	CreateSessionGPPOptions as CreateGPPOptions,
	EncodedGPPSection,
	GPPApi,
	GPPCallback,
	GPPCmpStatus,
	GPPDisplayStatus,
	GPPEventData,
	GPPFieldSpec,
	GPPFieldValues,
	GPPHandle,
	GPPMspaMode,
	GPPParsedSubsection,
	GPPPingData,
	GPPSignalStatus,
	GPPUSApproach,
	GPPUSFallback,
	USSectionDefinition,
	USSectionPrefix,
	USSectionValues,
} from '@inth/sdk/iab/gpp';
