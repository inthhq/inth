// #region docs:components-iab-consent-banner title="src/consent-surfaces.tsx"
import { ConsentBanner } from '@inth/solid';
import { IABConsentBanner } from '@inth/solid/iab';

// Render this inside InthProvider in place of the quickstart's ConsentBanner.
export const ConsentSurfaces = () => (
	<>
		{/* Shows under opt-in and opt-out policies. */}
		<ConsentBanner />
		{/* Shows under IAB TCF policies. */}
		<IABConsentBanner />
	</>
);
// #endregion docs:components-iab-consent-banner
