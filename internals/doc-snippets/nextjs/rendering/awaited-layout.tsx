// #region docs:app-router-awaited-layout title="app/layout.tsx"
import { ConsentBanner, InthProvider, PrivacyChoicesLink } from '@inth/nextjs';
import { resolveConsent } from '@inth/nextjs/server';
import { Suspense } from 'react';
import type { ReactNode } from 'react';

import './globals.css';

const ResolvedConsent = async ({ children }: { children: ReactNode }) => {
	const state = await resolveConsent();

	return (
		<InthProvider state={state}>
			{children}
			<ConsentBanner />
			<footer>
				<PrivacyChoicesLink />
			</footer>
		</InthProvider>
	);
};

const RootLayout = ({ children }: { children: ReactNode }) => (
	<html lang="en">
		<body>
			<Suspense fallback={null}>
				<ResolvedConsent>{children}</ResolvedConsent>
			</Suspense>
		</body>
	</html>
);

export default RootLayout;
// #endregion docs:app-router-awaited-layout
