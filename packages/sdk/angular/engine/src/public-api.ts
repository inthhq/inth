/**
 * `@inth/angular/engine` — engine helpers the guides use, such as
 * `defineExperiment`, `validateExperiment` and `webViewConsentSource`, so an
 * app imports them from `@inth/angular` instead of installing `@inth/sdk`.
 */
// oxlint-disable-next-line oxc/no-barrel-file -- A public entry that mirrors part of `@inth/sdk/engine`.
export {
	defineExperiment,
	hasIn,
	isVendorAllowed,
	webViewConsentSource,
} from '@inth/sdk/engine';
export { validateExperiment } from '@inth/sdk/experiment';
export type {
	CategoryDecision,
	ExperimentArmName,
	ExperimentAssignment,
	HasTarget,
	LegacyCondition,
	ResolvedVendor,
	Script,
	ScriptCallbackInfo,
	TCData,
	TCDataOutsideTCF,
	Vendor,
} from '@inth/sdk/engine';
