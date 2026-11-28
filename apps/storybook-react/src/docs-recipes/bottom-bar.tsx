import { ConsentBanner } from '@inth/react';

/** The stock banner, drawn as a full-width Banner along the bottom edge. */
export const CookieBanner = () => (
	<ConsentBanner container={{ edge: 'bottom', type: 'banner' }} />
);
