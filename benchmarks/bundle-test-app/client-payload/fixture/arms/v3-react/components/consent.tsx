'use client';

import {
	ConsentBanner,
	InthProvider,
	PrivacyChoicesLink,
	hosted,
} from '@inth/react';
import type { InthProviderOptions } from '@inth/react';
import type { ReactNode } from 'react';

import { theme } from './theme';

/**
 * The Inth docs site's shape: `InthProvider` from the `@inth/react`
 * umbrella entry in hosted mode, fed the server-resolved state.
 */
export const Consent = ({
	children,
	state,
}: {
	children: ReactNode;
	state: InthProviderOptions['prefetch'];
}) => (
	<InthProvider
		options={{
			mode: hosted(),
			prefetch: state,
			projectUrl: '/mock-backend',
			theme,
		}}
	>
		{children}
		<ConsentBanner />
		<footer className="mx-auto max-w-3xl px-6 py-8">
			<PrivacyChoicesLink>Privacy settings</PrivacyChoicesLink>
		</footer>
	</InthProvider>
);
