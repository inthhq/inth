/**
 * The first-load functions the network blocker calls, passed to
 * `blocker.ts` rather than imported there, so the blocker can load on
 * demand as one chunk that imports nothing the first load has. The hold
 * and vendor ownership keep page-wide state, so these are always the
 * shared implementations.
 *
 * Imported by the public entry and by `onDemandRuntimeModules`, never by
 * the blocker itself.
 *
 * @internal
 */
import { CONTRACT_TWO_BUILD } from '../../libs/contract-two-build';
import { extractConsentNamesFromCondition } from '../../libs/has';
import { declareOwnedVendors, forgetOwnedVendors } from '../../libs/vendors';
import { readDeclarationGate } from '../../session/contract-two-gates';
import { evaluateConsent } from '../has';
import {
	blockedResponse,
	failBlockedXhr,
	releaseNetworkRequests,
	ruleMatches,
	stashXhr,
	XHR_REQUEST,
} from './hold';
import type { NetworkBlockerTools } from './types';

const contractTwoTools: Pick<NetworkBlockerTools, 'gate'> = {
	gate: (rule, snapshot) =>
		readDeclarationGate(
			{
				category: rule.category,
				operation: rule.operation,
				purpose: rule.purpose,
				service: rule.service,
				vendor: rule.vendor,
			},
			snapshot
		),
};

/** @internal */
export const networkBlockerTools: NetworkBlockerTools = {
	blockedResponse,
	categoriesOf: extractConsentNamesFromCondition,
	declareOwners: declareOwnedVendors,
	evaluate: evaluateConsent,
	failBlockedXhr,
	forgetOwners: forgetOwnedVendors,
	releaseHolds: releaseNetworkRequests,
	ruleMatches,
	stashXhr,
	xhrRequest: XHR_REQUEST,
	// A script build has no contract-2 branch that reads it.
	...(CONTRACT_TWO_BUILD ? contractTwoTools : ({} as typeof contractTwoTools)),
};
