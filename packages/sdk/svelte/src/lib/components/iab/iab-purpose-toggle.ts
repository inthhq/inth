import type { HeadlessIABDisplayRow } from '@inth/sdk/iab/headless';

import type { SvelteIABState } from '../../consent-context.model';

/** Sets a purpose and every vendor that processes it on consent, as React's panel does. */
export const togglePurposeAndVendors = function togglePurposeAndVendors(
	iabState: SvelteIABState,
	row: HeadlessIABDisplayRow,
	next: boolean
): void {
	iabState.setPurposeConsent(row.id, next);
	for (const vendor of row.vendors) {
		if (!vendor.usesLegitimateInterest) {
			iabState.setVendorConsent(vendor.id, next);
		}
	}
};
