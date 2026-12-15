'use client';

import { createElement, memo, Suspense, useContext } from 'react';

// A static manifest build resolves this import to the lean client banner.
import { ConsentBanner as Banner } from '#consent-banner';

import { DeferredSessionContext } from '../deferred/deferred-session-context';
import { DeferredConsentBanner } from '../deferred/surface-with-parts';

// Engine attachment updates the session context. Keep the suspended
// boundary stable so React leaves the server banner in place.
const HeldBanner = memo(DeferredConsentBanner);

/**
 * Keep the server banner in its own boundary while the page hydrates.
 * The deferred banner supplies that same boundary and replays early taps
 * once the engine has the first-paint surface.
 */
export const ConsentBanner: typeof Banner = (props) => {
	const session = useContext(DeferredSessionContext);
	return session?.bannerHold
		? createElement(HeldBanner, props)
		: createElement(Suspense, { fallback: null }, createElement(Banner, props));
};
