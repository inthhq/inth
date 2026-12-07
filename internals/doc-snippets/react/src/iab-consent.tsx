// #region docs:iab-consent
import { IABConsentBanner, IABProvider } from '@inth/react/iab';

export const IABConsent = ({ cmpId }: { cmpId: number }) => (
	<IABProvider cmpId={cmpId}>
		<IABConsentBanner />
	</IABProvider>
);
// #endregion docs:iab-consent
