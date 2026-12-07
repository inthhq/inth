// #region docs:iab-consent title="components/iab-consent.tsx"
'use client';

import { IABConsentBanner, IABProvider } from '@inth/react/iab';

export const IABConsent = ({ cmpId }: { cmpId: number }) => (
	<IABProvider cmpId={cmpId}>
		<IABConsentBanner />
	</IABProvider>
);
// #endregion docs:iab-consent
