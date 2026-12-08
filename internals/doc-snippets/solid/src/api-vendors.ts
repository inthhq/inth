// #region docs:api-vendors title="src/vendors.ts"
import type { InthProviderOptions } from '@inth/solid';

export const vendors = [
	{
		category: 'marketing',
		id: 'x-pixel',
		name: 'X Pixel',
		privacyPolicyUrl: 'https://x.com/privacy',
	},
] satisfies InthProviderOptions['vendors'];
// #endregion docs:api-vendors
