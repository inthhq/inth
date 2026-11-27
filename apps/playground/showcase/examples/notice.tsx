'use client';

import { ConsentBanner, InthProvider } from '@inth/react';
import { testing } from '@inth/react/testing';
import type { ReactNode } from 'react';

// @hide-next-line
import { demoCategories } from '../demo-categories';

// A US state's opt-out policy owes no prompt: the footer link opens the
// banner with the visitor's rights and Done.
const Example = ({ children }: { children?: ReactNode }) => (
	<InthProvider
		options={{
			components: {
				banner: {
					card: {
						className:
							'border-amber-200 bg-amber-50 dark:border-amber-900 dark:bg-amber-950',
					},
				},
			},
			// @hide-next-line
			consentCategories: demoCategories,
			mode: testing({ territory: 'US-CA' }),
			// @hide-next-line
			storageConfig: { storageKey: 'showcase-notice' },
		}}
	>
		{children}
		<ConsentBanner />
	</InthProvider>
);

export default Example;
