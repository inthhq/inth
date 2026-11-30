'use client';

import { ConsentBanner, ConsentTheme, InthProvider } from '@inth/react';
import { testing } from '@inth/react/testing';
import type { ReactNode } from 'react';

// @hide-next-line
import { demoCategories } from '../demo-categories';
import { editorialTheme } from './editorial-theme';

const Example = ({ children }: { children?: ReactNode }) => (
	<>
		{/* Writes the --inth-* tokens. In Next.js, put it in the root layout. */}
		<ConsentTheme theme={editorialTheme} />
		<InthProvider
			options={{
				// @hide-next-line
				consentCategories: demoCategories,
				mode: testing(),
				// @hide-next-line
				storageConfig: { storageKey: 'showcase-editorial' },
				// The provider reads consentActions and slots from the same theme.
				theme: editorialTheme,
			}}
		>
			{children}
			<ConsentBanner />
		</InthProvider>
	</>
);

export default Example;
