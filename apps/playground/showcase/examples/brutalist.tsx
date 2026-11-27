'use client';

import {
	ConsentBanner,
	ConsentTheme,
	InthProvider,
	defineTheme,
} from '@inth/react';
import { testing } from '@inth/react/testing';
import type { ReactNode } from 'react';

// @hide-next-line
import { demoCategories } from '../demo-categories';

const hardEdge = {
	border: '2px solid var(--inth-border)',
	boxShadow: '4px 4px 0 var(--inth-border)',
};

const theme = defineTheme({
	colors: {
		border: '#0a0a0a',
		primary: '#1d4ed8',
		primaryHover: '#1e40af',
		surface: '#fffdf5',
		surfaceHover: '#fef9c3',
		text: '#0a0a0a',
		textMuted: '#404040',
		textOnPrimary: '#ffffff',
	},
	consentActions: {
		default: { mode: 'stroke', variant: 'neutral' },
		primary: { mode: 'filled', variant: 'primary' },
	},
	dark: {
		border: '#fafafa',
		primary: '#facc15',
		primaryHover: '#eab308',
		surface: '#0a0a0a',
		surfaceHover: '#171717',
		text: '#fafafa',
		textMuted: '#d4d4d4',
		textOnPrimary: '#0a0a0a',
	},
	motion: { easing: 'linear', easingOut: 'linear' },
	radius: { full: '0', lg: '0', md: '0', sm: '0' },
	shadows: { lg: '8px 8px 0 var(--inth-border)' },
	// Slots take a class string, or { className, style, noStyle }.
	slots: {
		buttonPrimary: { style: hardEdge },
		buttonSecondary: { style: hardEdge },
		consentBannerCard: { style: { border: hardEdge.border } },
		consentBannerTitle: { style: { textTransform: 'uppercase' } },
		consentDialogCard: { style: { border: hardEdge.border } },
	},
	typography: { fontFamily: 'ui-monospace, SFMono-Regular, monospace' },
});

const Example = ({ children }: { children?: ReactNode }) => (
	<>
		<ConsentTheme theme={theme} />
		<InthProvider
			options={{
				// @hide-next-line
				consentCategories: demoCategories,
				mode: testing(),
				// @hide-next-line
				storageConfig: { storageKey: 'showcase-brutalist' },
				theme,
			}}
		>
			{children}
			<ConsentBanner />
		</InthProvider>
	</>
);

export default Example;
