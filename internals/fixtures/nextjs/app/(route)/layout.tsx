import type { ReactNode } from 'react';

import { Consent } from '@/components/consent';
import routeConsentConfig from '@/lib/route-consent-config';

import '@/styles/globals.css';

// No resolveConsent: the browser asks the app's own consent route.
const RootLayout = ({ children }: { children: ReactNode }) => (
	<html lang="en">
		<body>
			<Consent
				config={routeConsentConfig}
				state={{}}
			>
				{children}
			</Consent>
		</body>
	</html>
);

export default RootLayout;

export { metadata } from '@/lib/metadata';
