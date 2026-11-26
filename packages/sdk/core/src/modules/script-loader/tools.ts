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
import { contractTwoGates } from '../../libs/page-globals';
import { dispatchScriptDebugEvent } from '../../libs/script-loader/debug';
import {
	declareOwnedVendors,
	forgetOwnedVendors,
	isValidVendorId,
	vendorAxisActive,
	withoutOwnedVendors,
} from '../../libs/vendors';
import {
	deniedVendorIds,
	evaluateConsent,
	getEffectiveGateState,
	has,
} from '../has';
import type { ScriptLoaderTools } from './script-loader.model';

const contractTwoTools: Pick<ScriptLoaderTools, 'contractTwo'> = {
	contractTwo: contractTwoGates,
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
	// A script build has no contract-2 branch that reads it.
	...(CONTRACT_TWO_BUILD ? contractTwoTools : ({} as typeof contractTwoTools)),
};
