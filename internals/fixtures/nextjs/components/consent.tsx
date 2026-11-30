'use client';

import { ConsentBanner, InthProvider, PrivacyChoicesLink } from '@inth/nextjs';
import type { InthProviderProps } from '@inth/nextjs';
import type { ReactNode } from 'react';

import consentConfig from '@/inth.config';
import { scripts } from '@/lib/scripts';

interface ConsentProps {
	children: ReactNode;
	/** The consent config. Defaults to `inth.config.ts`. */
	config?: InthProviderProps['config'];
	state: InthProviderProps['state'];
}

export const Consent = ({
	children,
	config = consentConfig,
	state,
}: ConsentProps) => (
	<InthProvider
		state={state}
		config={config}
		scripts={scripts}
	>
		{children}
		<ConsentBanner />
		<footer>
			<PrivacyChoicesLink />
		</footer>
	</InthProvider>
);
