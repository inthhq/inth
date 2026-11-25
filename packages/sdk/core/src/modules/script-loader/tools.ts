/**
 * The first-load functions the script loader calls, passed to `loader.ts`
 * rather than imported there, so the loader can load on demand as one
 * chunk that imports nothing the first load has. Vendor ownership keeps
 * state per kernel, so these are always the shared implementations.
 *
 * Imported by the public entry and by `onDemandRuntimeModules`, never by
 * the loader itself.
 *
 * @internal
 */
import { extractConsentNamesFromCondition } from '../../libs/has';
import { warnInDevelopment } from '../../libs/is-production';
import { dispatchScriptDebugEvent } from '../../libs/script-loader/debug';
import {
	declareOwnedVendors,
	forgetOwnedVendors,
	isValidVendorId,
	vendorAxisActive,
	withoutOwnedVendors,
} from '../../libs/vendors';
import { hasIn } from '../../session/has';
import { inheritCatalogueLoaderRule, loaderRuleOf } from '../catalogue-rule';
import { declarationGate } from '../gate-key';
import {
	deniedVendorIds,
	evaluateConsent,
	getEffectiveGateState,
	has,
} from '../has';
import type { ScriptLoaderTools } from './types';

const deprecations = new Set<string>();

/** @internal */
export const scriptLoaderTools: ScriptLoaderTools = {
	categoriesOf: extractConsentNamesFromCondition,
	debug: dispatchScriptDebugEvent,
	declareOwners: declareOwnedVendors,
	deniedVendors: deniedVendorIds,
	deprecated(message) {
		if (!deprecations.has(message)) {
			deprecations.add(message);
			warnInDevelopment(message);
		}
	},
	evaluate: evaluateConsent,
	forgetOwners: forgetOwnedVendors,
	gate: (declaration, snapshot) =>
		declarationGate(declaration, snapshot, (condition) =>
			hasIn(snapshot, condition)
		),
	gateState: getEffectiveGateState,
	has,
	inheritLoaderRule: inheritCatalogueLoaderRule,
	isVendorId: isValidVendorId,
	loaderRule: loaderRuleOf,
	vendorAxisActive,
	withoutOwners: withoutOwnedVendors,
};
