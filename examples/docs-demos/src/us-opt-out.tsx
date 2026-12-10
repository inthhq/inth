import { ConsentBanner, PrivacyChoicesLink } from '@inth/react';

import { mountDemo } from './demo';

// A California visitor: optional categories start allowed and no banner
// opens. The site puts PrivacyChoicesLink in its header, the policy's
// opt-out right names it Do Not Sell or Share, and one click records the
// opt-out.
mountDemo(ConsentBanner, {
	page: { headerEnd: <PrivacyChoicesLink className="pp-link" /> },
	territory: 'US-CA',
});
