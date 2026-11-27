'use client';

import { ConsentBanner, InthProvider } from '@inth/react';
import { testing } from '@inth/react/testing';
import type { ReactNode } from 'react';

// @hide-next-line
import { demoCategories } from '../demo-categories';

const Example = ({ children }: { children?: ReactNode }) => (
	<InthProvider
		options={{
			// @hide-next-line
			consentCategories: demoCategories,
			mode: testing(),
			// @hide-next-line
			storageConfig: { storageKey: 'showcase-stock' },
		}}
	>
		{children}
		<ConsentBanner />
	</InthProvider>
);

export default Example;
