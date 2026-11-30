'use client';

import { ConsentBanner, InthProvider } from '@inth/react';
import { testing } from '@inth/react/testing';
import type { ReactNode } from 'react';

// @hide-next-line
import { demoCategories } from '../demo-categories';

import styles from './banner.module.css';

const Example = ({ children }: { children?: ReactNode }) => (
	<InthProvider
		options={{
			components: {
				banner: {
					card: { className: styles.card },
					footer: { className: styles.footer },
					title: { className: styles.title },
				},
			},
			// @hide-next-line
			consentCategories: demoCategories,
			mode: testing(),
			// @hide-next-line
			storageConfig: { storageKey: 'showcase-css-modules' },
		}}
	>
		{children}
		<ConsentBanner />
	</InthProvider>
);

export default Example;
