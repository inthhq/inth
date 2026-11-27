/**
 * `@inth/svelte/engine` — engine helpers the guides use, such as
 * `defineExperiment`, `validateExperiment`, `hasIn`, `policyPacks`, and
 * `webViewConsentSource`, so an app imports them from `@inth/svelte` instead
 * of installing `@inth/sdk`.
 */
// oxlint-disable-next-line oxc/no-barrel-file -- A public entry that mirrors part of `@inth/sdk/engine`.
export {
	defineExperiment,
	hasIn,
	webViewConsentSource,
} from '@inth/sdk/engine';
export { validateExperiment } from '@inth/sdk/experiment';
export { policyPacks } from '@inth/sdk/session';
export type { PolicyPacksOptions } from '@inth/sdk/session';
export type {
	ExperimentArmName,
	ExperimentAssignment,
	HasTarget,
	LegacyCondition,
	Script,
	ScriptCallbackInfo,
	TCData,
	TCDataOutsideTCF,
} from '@inth/sdk/engine';
