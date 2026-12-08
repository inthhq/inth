// #region docs:iab-consent title="components/iab-consent.tsx"
'use client';

import { IABConsentBanner, IABProvider } from '@inth/react/iab';

export const IABConsent = () => (
	<IABProvider>
		<IABConsentBanner />
	</IABProvider>
);
// #endregion docs:iab-consent
