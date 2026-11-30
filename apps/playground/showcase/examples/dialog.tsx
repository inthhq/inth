'use client';

import { ConsentBanner, InthProvider, useSetActiveUI } from '@inth/react';
import { testing } from '@inth/react/testing';
import { useEffect } from 'react';
import type { ReactNode } from 'react';

// @hide-next-line
import { demoCategories } from '../demo-categories';

/**
 * What the footer's Privacy Choices link does, on load: the banner opens
 * with the choices showing, in its own container.
 */
const OpenSettings = () => {
	const setActiveUI = useSetActiveUI();
	useEffect(() => setActiveUI('dialog'), [setActiveUI]);
	return null;
};

const Example = ({ children }: { children?: ReactNode }) => (
	<InthProvider
		options={{
			components: {
				banner: {
					card: {
						className:
							'rounded-2xl border-slate-200 shadow-2xl dark:border-slate-700 dark:bg-slate-900',
					},
					footer: { className: 'bg-slate-50 dark:bg-slate-800/60' },
					title: { className: 'font-semibold tracking-tight' },
				},
				button: {
					primary: {
						className:
							'border-emerald-600 bg-emerald-600 text-white hover:bg-emerald-700',
					},
				},
				switch: {
					track: { className: 'data-[state=checked]:bg-emerald-500' },
				},
			},
			// @hide-next-line
			consentCategories: demoCategories,
			mode: testing(),
			// @hide-next-line
			storageConfig: { storageKey: 'showcase-dialog' },
		}}
	>
		{children}
		<ConsentBanner />
		<OpenSettings />
	</InthProvider>
);

export default Example;
