import { IABConsentBanner, IABProvider } from '@inth/react/iab';

// An excerpt of the IAB Global Vendor List (VDX.tv, Index Exchange, Captify,
// Google). A real site loads the list from your Inth project; the demos have
// no network, so it is passed in.
import { mockGVL } from '../../../packages/sdk/react/src/components/iab/__tests__/fixtures/mock-consent-state';
import { mountDemo } from './demo';

/** The IAB banner as the IAB docs mount it, inside `InthProvider`. */
const IABConsent = () => (
	<IABProvider gvl={mockGVL}>
		<IABConsentBanner />
	</IABProvider>
);

// An EU visitor under a policy with the IAB TCF adapter
mountDemo(IABConsent, { iab: true });
