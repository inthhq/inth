// #region docs:browser-layout title="app/layout.tsx"
import { ConsentBanner, InthProvider, PrivacyChoicesLink } from '@inth/nextjs';
import type { ReactNode } from 'react';

import './globals.css';

// No resolveConsent: the browser resolves consent, so pages can be static.
const RootLayout = ({ children }: { children: ReactNode }) => (
	<html lang="en">
		<body>
			<InthProvider>
				{children}
				<ConsentBanner />
				<footer>
					<PrivacyChoicesLink />
				</footer>
			</InthProvider>
		</body>
	</html>
);

export default RootLayout;
// #endregion docs:browser-layout
