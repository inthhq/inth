/**
 * Color, spacing, radius, and typography tokens for NitroUI consent surfaces.
 */

import { useColorScheme } from 'nitro-ui-renderer';

export type ConsentColorScheme = 'light' | 'dark' | 'system';

export interface ConsentThemeColors {
	readonly background: string;
	readonly surface: string;
	readonly border: string;
	readonly text: string;
	readonly textMuted: string;
	readonly primary: string;
	readonly primaryText: string;
	readonly secondary: string;
	readonly secondaryText: string;
	readonly switchOn: string;
	readonly switchOff: string;
	readonly switchThumb: string;
	readonly backdrop: string;
	readonly error: string;
}

export interface ConsentThemeSpacing {
	readonly xs: number;
	readonly sm: number;
	readonly md: number;
	readonly lg: number;
	readonly xl: number;
}

export interface ConsentThemeRadius {
	readonly sm: number;
	readonly md: number;
	readonly lg: number;
	readonly pill: number;
}

export interface ConsentThemeTypography {
	readonly titleSize: number;
	readonly headingSize: number;
	readonly bodySize: number;
	readonly captionSize: number;
}

export interface ConsentTheme {
	readonly colorScheme: ConsentColorScheme;
	readonly colors: {
		readonly light: ConsentThemeColors;
		readonly dark: ConsentThemeColors;
	};
	readonly spacing: ConsentThemeSpacing;
	readonly radius: ConsentThemeRadius;
	readonly typography: ConsentThemeTypography;
}

export interface ConsentThemeOptions {
	readonly colorScheme?: ConsentColorScheme;
	readonly colors?: {
		readonly light?: Partial<ConsentThemeColors>;
		readonly dark?: Partial<ConsentThemeColors>;
	};
	readonly spacing?: Partial<ConsentThemeSpacing>;
	readonly radius?: Partial<ConsentThemeRadius>;
	readonly typography?: Partial<ConsentThemeTypography>;
}

const LIGHT_COLORS: ConsentThemeColors = {
	backdrop: 'rgba(15, 23, 42, 0.45)',
	background: '#ffffff',
	border: '#e2e8f0',
	error: '#dc2626',
	primary: '#0f172a',
	primaryText: '#ffffff',
	secondary: '#f1f5f9',
	secondaryText: '#0f172a',
	surface: '#f8fafc',
	switchOff: '#cbd5e1',
	switchOn: '#0f172a',
	switchThumb: '#ffffff',
	text: '#0f172a',
	textMuted: '#475569',
};

const DARK_COLORS: ConsentThemeColors = {
	backdrop: 'rgba(2, 6, 23, 0.7)',
	background: '#0f172a',
	border: '#334155',
	error: '#f87171',
	primary: '#f8fafc',
	primaryText: '#0f172a',
	secondary: '#1e293b',
	secondaryText: '#f8fafc',
	surface: '#1e293b',
	switchOff: '#475569',
	switchOn: '#f8fafc',
	switchThumb: '#0f172a',
	text: '#f8fafc',
	textMuted: '#cbd5e1',
};

export const defaultConsentTheme: ConsentTheme = {
	colorScheme: 'system',
	colors: {
		dark: DARK_COLORS,
		light: LIGHT_COLORS,
	},
	radius: {
		lg: 16,
		md: 12,
		pill: 999,
		sm: 8,
	},
	spacing: {
		lg: 20,
		md: 16,
		sm: 12,
		xl: 24,
		xs: 8,
	},
	typography: {
		bodySize: 15,
		captionSize: 13,
		headingSize: 16,
		titleSize: 18,
	},
};

export const createConsentTheme = function createConsentTheme(
	options: ConsentThemeOptions = {}
): ConsentTheme {
	return {
		colorScheme: options.colorScheme ?? defaultConsentTheme.colorScheme,
		colors: {
			dark: { ...defaultConsentTheme.colors.dark, ...options.colors?.dark },
			light: { ...defaultConsentTheme.colors.light, ...options.colors?.light },
		},
		radius: { ...defaultConsentTheme.radius, ...options.radius },
		spacing: { ...defaultConsentTheme.spacing, ...options.spacing },
		typography: { ...defaultConsentTheme.typography, ...options.typography },
	};
};

export const resolveConsentColorScheme = function resolveConsentColorScheme(
	preferred: ConsentColorScheme,
	systemScheme: 'light' | 'dark'
): 'light' | 'dark' {
	if (preferred === 'light' || preferred === 'dark') {
		return preferred;
	}
	return systemScheme;
};

export const consentColorsFor = function consentColorsFor(
	theme: ConsentTheme,
	scheme: 'light' | 'dark'
): ConsentThemeColors {
	return scheme === 'dark' ? theme.colors.dark : theme.colors.light;
};

/**
 * Resolve active theme colors for the current NitroUI color scheme.
 */
export const useConsentThemeColors = function useConsentThemeColors(
	theme: ConsentTheme = defaultConsentTheme
): ConsentThemeColors {
	const rawScheme = useColorScheme();
	const systemScheme = rawScheme === 'dark' ? 'dark' : 'light';
	const resolved = resolveConsentColorScheme(theme.colorScheme, systemScheme);
	return consentColorsFor(theme, resolved);
};
