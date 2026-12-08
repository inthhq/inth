// #region docs:api-clear-on-revocation title="src/clear-on-revocation.ts"
import type { ClearOnRevocationConfig } from '@inth/solid';

export const clearOnRevocation: ClearOnRevocationConfig = {
	analytics: { cookies: ['_ga', '_ga_*'], localStorage: ['analytics:*'] },
	marketing: { cookies: ['_fbp'], sessionStorage: ['campaign-id'] },
};
// #endregion docs:api-clear-on-revocation
