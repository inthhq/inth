// #region docs:quickstart-layout title="app/layout.tsx"
import { ConsentBanner, InthProvider, PrivacyChoicesLink } from '@inth/nextjs';
import { resolveConsent } from '@inth/nextjs/server';
import type { ReactNode } from 'react';

import './globals.css';

export default function RootLayout({ children }: { children: ReactNode }) {
	return (
		<html lang="en">
			<body>
				{/* Not awaited: the page renders while consent resolves. */}
				<InthProvider state={resolveConsent()}>
					{children}
					<ConsentBanner />
					<footer>
						<PrivacyChoicesLink />
					</footer>
				</InthProvider>
			</body>
		</html>
	);
}
// #endregion docs:quickstart-layout
