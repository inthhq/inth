'use client';

import { ConsentBanner, InthProvider } from '@inth/react';
import { testing } from '@inth/react/testing';
import type { ReactNode } from 'react';

// @hide-next-line
import { demoCategories } from '../demo-categories';

const Example = ({ children }: { children?: ReactNode }) => (
	<InthProvider
		options={{
			// Tailwind 4 utilities beat Inth's @layer components rules,
			// so no `!important` is needed.
			components: {
				banner: {
					card: {
						className:
							'rounded-3xl border-0 bg-gradient-to-br from-violet-600 to-fuchsia-600 text-white shadow-2xl shadow-violet-500/30 ring-1 ring-white/20 dark:from-violet-950 dark:to-fuchsia-950',
					},
					footer: { className: 'border-white/15 bg-transparent' },
					title: { className: 'text-2xl font-black tracking-tight text-white' },
				},
				button: {
					primary: {
						className:
							'rounded-full bg-white font-semibold text-violet-700 hover:bg-violet-50',
					},
					secondary: {
						className:
							'rounded-full border-white/40 bg-white/10 text-white hover:bg-white/20',
					},
				},
				description: { banner: { className: 'text-violet-100' } },
				tag: { banner: { className: 'hidden' } },
			},
			// @hide-next-line
			consentCategories: demoCategories,
			mode: testing(),
			// @hide-next-line
			storageConfig: { storageKey: 'showcase-tailwind' },
		}}
	>
		{children}
		<ConsentBanner />
	</InthProvider>
);

export default Example;
