import { defineTheme } from '@inth/react';

export const editorialTheme = defineTheme({
	colors: {
		border: '#e0d5c0',
		primary: '#9a3412',
		primaryHover: '#7c2d12',
		surface: '#faf6ef',
		surfaceHover: '#f3ecdf',
		switchTrackActive: '#9a3412',
		text: '#1c1917',
		textMuted: '#78716c',
		textOnPrimary: '#faf6ef',
	},
	// Which buttons are filled, outlined or ghost. Reject and Accept must
	// look the same; Inth warns when they don't.
	consentActions: {
		accept: { mode: 'filled', variant: 'primary' },
		default: { mode: 'ghost', variant: 'neutral' },
		reject: { mode: 'filled', variant: 'primary' },
	},
	// Used when <html> has the `dark` class.
	dark: {
		border: '#44362a',
		primary: '#fdba74',
		primaryHover: '#fb923c',
		surface: '#1c1410',
		surfaceHover: '#292017',
		switchTrackActive: '#fdba74',
		text: '#f5ede3',
		textMuted: '#b3a18c',
		textOnPrimary: '#1c1410',
	},
	motion: { duration: { normal: '260ms', slow: '380ms' } },
	radius: { lg: '6px', md: '2px', sm: '2px' },
	shadows: { lg: '0 18px 40px rgba(28, 25, 23, 0.14)' },
	spacing: { lg: '1.75rem', md: '1.25rem' },
	typography: {
		fontFamily: "Georgia, 'Times New Roman', serif",
		fontSize: { base: '1.0625rem', lg: '1.375rem', sm: '0.9375rem' },
		lineHeight: { normal: '1.65', relaxed: '1.85', tight: '1.3' },
	},
});
