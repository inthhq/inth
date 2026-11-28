import { ConsentBanner } from '@inth/react';

/** A centred Card with a backdrop. The page waits for a choice. */
export const CookieBanner = () => (
	<ConsentBanner container={{ position: 'center', type: 'card' }} />
);
