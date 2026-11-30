'use client';

import { ConsentBanner, InthProvider } from '@inth/react';
import { testing } from '@inth/react/testing';
import type { CSSProperties, ReactNode } from 'react';

// @hide-next-line
import { demoCategories } from '../demo-categories';

// Tokens set on the banner root reach only the banner.
const tokens = {
	'--consent-card-width': '300px',
	'--inth-font-family': 'var(--font-geist-mono), ui-monospace, monospace',
	'--inth-radius-lg': '2px',
	'--inth-radius-md': '2px',
} as CSSProperties;

const textButton =
	'border-transparent bg-transparent px-2 font-normal text-zinc-900 shadow-none hover:bg-zinc-100 dark:text-zinc-100 dark:hover:bg-zinc-800';

const Example = ({ children }: { children?: ReactNode }) => (
	<InthProvider
		options={{
			components: {
				banner: {
					card: {
						className:
							'border-zinc-300 bg-white shadow-xl dark:border-zinc-800 dark:bg-zinc-950',
					},
					footer: {
						className:
							'justify-between gap-2 bg-transparent px-3 py-2 dark:border-zinc-800',
					},
					root: { style: tokens },
					title: { className: 'sr-only' },
				},
				button: {
					primary: { className: textButton },
					secondary: { className: textButton },
				},
				description: {
					banner: {
						className:
							'text-[13px] leading-6 tracking-wide text-zinc-700 dark:text-zinc-300',
					},
				},
			},
			// @hide-next-line
			consentCategories: demoCategories,
			mode: testing(),
			// @hide-next-line
			storageConfig: { storageKey: 'showcase-zed-style' },
		}}
	>
		{children}
		<ConsentBanner
			hideBranding
			legalLinks={null}
			// Customize first, then Reject and Accept as one group.
			layout={['customize', ['reject', 'accept']]}
		/>
	</InthProvider>
);

export default Example;
