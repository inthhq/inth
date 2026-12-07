// #region docs:clear-on-revocation title="src/clear-on-revocation.ts"
import type { ConsentKernel } from '@inth/sdk/engine';
import { createClearOnRevocation } from '@inth/sdk/modules/clear-on-revocation';

export const clearTrackingData = function clearTrackingData(
	kernel: ConsentKernel
) {
	return createClearOnRevocation({
		config: {
			analytics: {
				cookies: ['_ga', '_ga_*'],
				localStorage: ['analytics:*'],
			},
			marketing: { cookies: ['_fbp', '_gcl_au'] },
		},
		kernel,
	});
};
// #endregion docs:clear-on-revocation
