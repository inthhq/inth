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
import { CONTRACT_TWO_BUILD } from '../../libs/contract-two-build';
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
import {
	contractTwoGates,
	readDeclarationGate,
} from '../../session/contract-two-gates';
import {
	deniedVendorIds,
	evaluateConsent,
	getEffectiveGateState,
	has,
} from '../has';
import type { ScriptLoaderTools } from './types';

const deprecations = new Set<string>();

const contractTwoTools: Pick<
	ScriptLoaderTools,
	'contractTwo' | 'deprecated' | 'gate'
> = {
	contractTwo: contractTwoGates,
	deprecated(message) {
		if (!deprecations.has(message)) {
			deprecations.add(message);
			warnInDevelopment(message);
		}
	},
	gate: readDeclarationGate,
};

/** @internal */
export const scriptLoaderTools: ScriptLoaderTools = {
	categoriesOf: extractConsentNamesFromCondition,
	debug: dispatchScriptDebugEvent,
	declareOwners: declareOwnedVendors,
	deniedVendors: deniedVendorIds,
	evaluate: evaluateConsent,
	forgetOwners: forgetOwnedVendors,
	gateState: getEffectiveGateState,
	has,
	isVendorId: isValidVendorId,
	vendorAxisActive,
	withoutOwners: withoutOwnedVendors,
	// A script build has no contract-2 branch that reads these.
	...(CONTRACT_TWO_BUILD ? contractTwoTools : ({} as typeof contractTwoTools)),
};
