// #region docs:brand-theme title="src/consent-theme.ts"
import { defineTheme } from '@inth/react';

export const brandTheme = defineTheme({
	colors: {
		border: '#e4dccf',
		primary: '#2f6f4e',
		primaryHover: '#24563c',
		surface: '#fbf8f3',
		textOnPrimary: '#ffffff',
	},
	// Reject and Accept are the filled pair; Customize stays an outline.
	// `primary` still fills Save choices in the settings.
	consentActions: {
		accept: { mode: 'filled', variant: 'primary' },
		customize: { mode: 'stroke', variant: 'neutral' },
		primary: { mode: 'filled', variant: 'primary' },
		reject: { mode: 'filled', variant: 'primary' },
	},
	radius: { lg: '4px', md: '4px' },
	typography: {
		fontFamily: 'Georgia, "Times New Roman", serif',
	},
});
// #endregion docs:brand-theme
