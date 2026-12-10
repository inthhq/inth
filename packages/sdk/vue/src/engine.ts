/**
 * `@inth/vue/engine` — engine helpers the guides use, such as
 * `defineExperiment`, `validateExperiment`, `hasIn`, `policies` and
 * `webViewConsentSource`, so an app imports them from `@inth/vue` instead of
 * installing `@inth/sdk`. They live in their own entry: the package root
 * re-exports their types only, so an app that does not use them keeps their
 * modules out of its first load.
 */
// oxlint-disable-next-line oxc/no-barrel-file -- A public entry that mirrors part of `@inth/sdk/engine` and `@inth/sdk/session`.
export {
	defineExperiment,
	hasIn,
	webViewConsentSource,
} from '@inth/sdk/engine';
export { validateExperiment } from '@inth/sdk/experiment';
export {
	declaredConsentCategories,
	firstPaintForRequest,
	firstPaintHas,
	firstPaintPayload,
	policies,
	readVerifiedState,
	resolveFirstPaint,
} from '@inth/sdk/session';
export type {
	FirstPaint,
	FirstPaintOptions,
	FirstPaintResult,
	PoliciesOptions,
	ReadVerifiedStateOptions,
	VerifiedState,
} from '@inth/sdk/session';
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
