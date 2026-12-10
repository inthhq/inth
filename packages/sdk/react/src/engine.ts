/**
 * `@inth/react/engine` — policies session and experiment helpers, so an app
 * imports them from `@inth/react` instead of installing `@inth/sdk`.
 */
// oxlint-disable-next-line oxc/no-barrel-file -- Public subpath re-exporting core helpers.
export {
	defineExperiment,
	hasIn,
	isVendorAllowed,
	webViewConsentSource,
} from '@inth/sdk/engine';
export { validateExperiment } from '@inth/sdk/experiment';
export {
	createManifestTransport,
	createV2Transport,
	firstPaintForRequest,
	firstPaintHas,
	firstPaintPayload,
	offlinePolicyFromManifest,
	policies,
	readVerifiedState,
	resolveFirstPaint,
} from '@inth/sdk/session';
export type {
	CategoryDecision,
	ExperimentArmName,
	ExperimentAssignment,
	HasTarget,
	LegacyCondition,
	Script,
	ScriptCallbackInfo,
	TCData,
	TCDataOutsideTCF,
} from '@inth/sdk/engine';
export type {
	FirstPaint,
	FirstPaintOptions,
	FirstPaintPayload,
	FirstPaintResult,
	FirstPaintSurfaceData,
	ManifestTransportOptions,
	OfflineManifestOptions,
	PoliciesOptions,
	ReadVerifiedStateOptions,
	V2Transport,
	V2TransportOptions,
	VerifiedState,
} from '@inth/sdk/session';
