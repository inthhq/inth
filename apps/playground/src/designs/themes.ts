import { defineTheme } from '@inth/react';
import type { Theme } from '@inth/react';

export const editorialTheme: Theme = defineTheme({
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
	consentActions: {
		accept: { mode: 'filled', variant: 'primary' },
		default: { mode: 'ghost', variant: 'neutral' },
		reject: { mode: 'filled', variant: 'primary' },
	},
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

const hardEdge = {
	border: '2px solid var(--inth-border)',
	boxShadow: '4px 4px 0 var(--inth-border)',
};

export const brutalistTheme: Theme = defineTheme({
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
	slots: {
		buttonPrimary: { style: hardEdge },
		buttonSecondary: { style: hardEdge },
		consentBannerCard: { style: { border: hardEdge.border } },
		consentBannerTitle: { style: { textTransform: 'uppercase' } },
		consentDialogCard: { style: { border: hardEdge.border } },
	},
	typography: { fontFamily: 'ui-monospace, SFMono-Regular, monospace' },
});

export const minimalTheme: Theme = defineTheme({
	colors: {
		border: '#e4e4e7',
		borderHover: '#d4d4d8',
		primary: '#18181b',
		primaryHover: '#27272a',
		surface: '#ffffff',
		surfaceHover: '#fafafa',
		switchThumb: '#ffffff',
		switchTrack: '#d4d4d8',
		switchTrackActive: '#18181b',
		text: '#18181b',
		textMuted: '#71717a',
		textOnPrimary: '#ffffff',
	},
	consentActions: {
		default: { mode: 'stroke' },
		primary: { variant: 'primary' },
	},
	dark: {
		border: '#27272a',
		borderHover: '#3f3f46',
		primary: '#fafafa',
		primaryHover: '#e4e4e7',
		surface: '#0a0a0a',
		surfaceHover: '#171717',
		text: '#fafafa',
		textMuted: '#a1a1aa',
		textOnPrimary: '#09090b',
	},
	radius: { full: '9999px', lg: '0.5rem', md: '0.375rem', sm: '0.25rem' },
	shadows: {
		lg: '0 4px 16px rgba(0, 0, 0, 0.08)',
		md: '0 2px 8px rgba(0, 0, 0, 0.06)',
		sm: '0 1px 2px rgba(0, 0, 0, 0.04)',
	},
	slots: {
		consentBannerFooter: {
			style: { backgroundColor: 'transparent', paddingTop: 0 },
		},
		consentWidgetFooter: {
			style: { backgroundColor: 'transparent' },
		},
	},
	typography: {
		fontFamily: 'var(--font-sans), system-ui, sans-serif',
		fontSize: { base: '0.875rem', lg: '1rem', sm: '0.8125rem' },
		fontWeight: { medium: 500, normal: 400, semibold: 500 },
	},
});

export const auroraTheme: Theme = defineTheme({
	colors: {
		border: '#e9e5f8',
		borderHover: '#d6cef2',
		overlay: 'rgba(30, 27, 46, 0.4)',
		primary: '#7c3aed',
		primaryHover: '#6d28d9',
		surface: '#ffffff',
		surfaceHover: '#f8f7ff',
		switchThumb: '#ffffff',
		switchTrack: '#e9e5f8',
		switchTrackActive: '#7c3aed',
		text: '#1e1b2e',
		textMuted: '#6f6a85',
		textOnPrimary: '#ffffff',
	},
	consentActions: {
		default: { mode: 'lighter', variant: 'neutral' },
		primary: { mode: 'filled', variant: 'primary' },
	},
	dark: {
		border: '#2e2749',
		borderHover: '#443a6b',
		primary: '#a78bfa',
		primaryHover: '#8b5cf6',
		surface: '#13101f',
		surfaceHover: '#1c1730',
		switchThumb: '#ece9f8',
		switchTrack: '#2e2749',
		switchTrackActive: '#a78bfa',
		text: '#ece9f8',
		textMuted: '#9d95bd',
		textOnPrimary: '#13101f',
	},
	motion: {
		duration: { fast: '120ms', normal: '240ms', slow: '360ms' },
		easingOut: 'cubic-bezier(0.34, 1.4, 0.64, 1)',
	},
	radius: { full: '9999px', lg: '1.125rem', md: '0.75rem', sm: '0.5rem' },
	shadows: {
		lg: '0 16px 48px rgba(124, 58, 237, 0.18)',
		md: '0 8px 24px rgba(124, 58, 237, 0.12)',
		sm: '0 2px 8px rgba(124, 58, 237, 0.08)',
	},
	slots: {
		buttonPrimary: {
			className: 'transition hover:brightness-110',
			style: {
				background:
					'linear-gradient(135deg, #8b5cf6 0%, #6366f1 55%, #ec4899 130%)',
				border: 'none',
				boxShadow: '0 4px 16px rgba(124, 58, 237, 0.35)',
				color: '#ffffff',
			},
		},
	},
});

export const terminalTheme: Theme = defineTheme({
	colors: {
		border: '#14532d',
		borderHover: '#16a34a',
		overlay: 'rgba(2, 16, 6, 0.8)',
		primary: '#22c55e',
		primaryHover: '#4ade80',
		surface: '#030d06',
		surfaceHover: '#06170c',
		switchThumb: '#86efac',
		switchTrack: '#14532d',
		switchTrackActive: '#22c55e',
		text: '#86efac',
		textMuted: '#3f9e63',
		textOnPrimary: '#021006',
	},
	consentActions: {
		default: { mode: 'stroke', variant: 'primary' },
		primary: { mode: 'filled', variant: 'primary' },
	},
	motion: {
		duration: { fast: '50ms', normal: '120ms', slow: '200ms' },
		easing: 'steps(4, end)',
	},
	radius: { full: '0', lg: '0', md: '0', sm: '0' },
	shadows: {
		lg: '0 0 48px rgba(34, 197, 94, 0.3)',
		md: '0 0 24px rgba(34, 197, 94, 0.2)',
		sm: '0 0 8px rgba(34, 197, 94, 0.15)',
	},
	slots: {
		consentBannerCard: {
			style: { border: '1px solid var(--inth-border)' },
		},
	},
	typography: {
		fontFamily: 'ui-monospace, SFMono-Regular, monospace',
		fontSize: { base: '0.875rem', lg: '1rem', sm: '0.8125rem' },
		lineHeight: { normal: '1.6', relaxed: '1.8', tight: '1.3' },
	},
});

const liquidGlassSurface = {
	background:
		'linear-gradient(135deg, color-mix(in srgb, var(--inth-surface) 72%, transparent) 0%, color-mix(in srgb, var(--inth-surface) 48%, transparent) 100%)',
	border: '1px solid color-mix(in srgb, var(--inth-text) 10%, transparent)',
	boxShadow: [
		'inset 0 1px 1px rgba(255, 255, 255, 0.55)',
		'inset 1px 0 1px rgba(255, 255, 255, 0.18)',
		'inset -1px 0 1px rgba(255, 255, 255, 0.18)',
		'inset 0 -1px 1px rgba(0, 0, 0, 0.08)',
		'0 16px 40px rgba(10, 8, 32, 0.18)',
		'0 4px 12px rgba(10, 8, 32, 0.08)',
	].join(', '),
};

const liquidGlassTag = {
	WebkitBackdropFilter: 'blur(12px) saturate(160%)',
	backdropFilter: 'blur(12px) saturate(160%)',
	background: 'color-mix(in srgb, var(--inth-primary) 82%, transparent)',
	border: '1px solid rgba(255, 255, 255, 0.35)',
	borderRadius: 'var(--inth-radius-full)',
	boxShadow:
		'inset 0 1px 0 rgba(255, 255, 255, 0.35), 0 4px 12px rgba(10, 8, 32, 0.18)',
	marginBlockEnd: '0.5rem',
	marginInlineEnd: '1.25rem',
};

export const glassTheme: Theme = defineTheme({
	colors: {
		border: 'rgba(30, 27, 75, 0.12)',
		borderHover: 'rgba(30, 27, 75, 0.25)',
		overlay: 'rgba(30, 27, 75, 0.15)',
		primary: '#4f46e5',
		primaryHover: '#4338ca',
		surface: '#fdfdff',
		surfaceHover: '#f4f4ff',
		switchThumb: '#ffffff',
		switchTrack: 'rgba(30, 27, 75, 0.15)',
		switchTrackActive: '#4f46e5',
		text: '#1e1b4b',
		textMuted: '#5b5786',
		textOnPrimary: '#ffffff',
	},
	consentActions: {
		default: { mode: 'lighter', variant: 'neutral' },
		primary: { mode: 'filled', variant: 'primary' },
	},
	dark: {
		border: 'rgba(199, 210, 254, 0.18)',
		borderHover: 'rgba(199, 210, 254, 0.35)',
		overlay: 'rgba(5, 4, 18, 0.35)',
		primary: '#a5b4fc',
		primaryHover: '#c7d2fe',
		surface: '#100e24',
		surfaceHover: '#191540',
		switchThumb: '#e0e7ff',
		switchTrack: 'rgba(199, 210, 254, 0.2)',
		switchTrackActive: '#a5b4fc',
		text: '#e0e7ff',
		textMuted: '#9fa8da',
		textOnPrimary: '#100e24',
	},
	motion: {
		duration: { fast: '140ms', normal: '280ms', slow: '420ms' },
		easingOut: 'cubic-bezier(0.22, 1, 0.36, 1)',
	},
	radius: { full: '9999px', lg: '1.75rem', md: '1.125rem', sm: '0.75rem' },
	shadows: {
		lg: '0 24px 64px rgba(10, 8, 32, 0.2)',
		md: '0 8px 32px rgba(10, 8, 32, 0.12)',
		sm: '0 2px 8px rgba(10, 8, 32, 0.08)',
	},
	slots: {
		buttonSecondary: {
			style: {
				WebkitBackdropFilter: 'blur(10px)',
				backdropFilter: 'blur(10px)',
				background: 'color-mix(in srgb, var(--inth-surface) 45%, transparent)',
				border:
					'1px solid color-mix(in srgb, var(--inth-text) 12%, transparent)',
				boxShadow:
					'inset 0 1px 0 rgba(255, 255, 255, 0.4), 0 2px 8px rgba(10, 8, 32, 0.08)',
			},
		},
		consentBannerCard: {
			className: 'liquid-glass-card',
			style: liquidGlassSurface,
		},
		consentBannerTag: { style: liquidGlassTag },
		consentDialogCard: {
			className: 'liquid-glass-card',
			style: liquidGlassSurface,
		},
		consentDialogTag: { style: liquidGlassTag },
	},
});
