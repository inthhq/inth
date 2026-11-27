'use client';

import { ConsentBanner, InthProvider } from '@inth/react';
import { testing } from '@inth/react/testing';
import type { ReactNode } from 'react';

import './css-variables.css';

// @hide-next-line
import { demoCategories } from '../demo-categories';

const Example = ({ children }: { children?: ReactNode }) => (
	<InthProvider
		options={{
			// @hide-next-line
			consentCategories: demoCategories,
			mode: testing(),
			// @hide-next-line
			storageConfig: { storageKey: 'showcase-css-variables' },
		}}
	>
		{children}
		<ConsentBanner />
	</InthProvider>
);

export default Example;
