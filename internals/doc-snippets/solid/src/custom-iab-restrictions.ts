// #region docs:custom-iab-restrictions title="src/iab-options.ts"
import type { InthProviderOptions } from '@inth/solid';

// Pass this as `iab` in the InthProvider options.
export const iab: InthProviderOptions['iab'] = {
	publisherRestrictions: [
		// Vendors 10 and 755 may not use purpose 4.
		{ purposeId: 4, restrictionType: 0, vendorIds: [10, 755] },
		// Vendor 755 must use legitimate interest for purpose 7.
		{ purposeId: 7, restrictionType: 2, vendorIds: [755] },
	],
};
// #endregion docs:custom-iab-restrictions
