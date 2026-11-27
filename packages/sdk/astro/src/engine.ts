/**
 * `@inth/astro/engine` — engine helpers the guides use, such as
 * `policyPacks`, `defineExperiment`, `validateExperiment`, `hasIn`, and
 * `webViewConsentSource`, so an app imports them from `@inth/astro` instead
 * of installing `@inth/sdk`.
 */
// oxlint-disable-next-line oxc/no-barrel-file -- A public entry that mirrors part of `@inth/sdk/engine` and `@inth/sdk/session`.
export {
	defineExperiment,
	hasIn,
	webViewConsentSource,
} from '@inth/sdk/engine';
export { validateExperiment } from '@inth/sdk/experiment';
export { policyPacks } from '@inth/sdk/session';
export type { PolicyPacksOptions } from '@inth/sdk/session';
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
} from '@inth/sdk/engine';
