'use client';

import { ConsentBanner, InthProvider, PrivacyChoicesLink } from '@inth/nextjs';
import type { InthProviderProps } from '@inth/nextjs';
import type { ReactNode } from 'react';

import consentConfig from '@/inth.config';
import routeConsentConfig from '@/lib/route-consent-config';

interface ConsentProps {
	children: ReactNode;
	state: InthProviderProps['state'];
	/**
	 * Use `lib/route-consent-config.ts`, the app's own consent route, instead
	 * of `inth.config.ts`. The configs hold scripts, whose functions a server
	 * layout cannot pass to this client component, so it picks one here.
	 */
	viaRoute?: boolean;
}

export const Consent = ({
	children,
	state,
	viaRoute = false,
}: ConsentProps) => (
	<InthProvider
		state={state}
		config={viaRoute ? routeConsentConfig : consentConfig}
	>
		{children}
		<ConsentBanner />
		<footer>
			<PrivacyChoicesLink />
		</footer>
	</InthProvider>
);
