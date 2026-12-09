/**
 * The visual tokens behind NitroUI consent surfaces.
 *
 * Mirrors `@inth/react-native` and the web tokens in `@inth/sdk/ui` so one
 * `consent-theme.json` object themes web, React Native/Expo, NitroUI JS
 * components, and the native SwiftUI/Compose consent screens.
 */

import { useColorScheme } from 'nitro-ui-renderer';

/**
 * Palette half of a {@link ConsentTheme}.
 *
 * A colour that has a web token carries that token's name: `primary` is
 * `--inth-primary`, `surfaceHover` is `--inth-surface-hover`.
 */
export interface ConsentThemeColors {
	/** Color behind a modal sheet or blocking card, dimming the app below it. Web: `--inth-overlay`. */
	readonly overlay: string;
	/** Sheet or banner background. Web: `--inth-surface`. */
	readonly surface: string;
	/** Muted surface: banner footer band, secondary controls, and raised rows. Web: `--inth-surface-hover`. */
	readonly surfaceHover: string;
	/** Hairline separating rows from the footer. Web: `--inth-border`. */
	readonly border: string;
	/** Disclosure glyph on a collapsed category row. */
	readonly disclosure: string;
	/** Copy revealed when a category card expands. */
	readonly contentText: string;
	/** Primary text. Web: `--inth-text`. */
	readonly text: string;
	/** Secondary text, such as a heading's supporting line. Web: `--inth-text-muted`. */
	readonly textMuted: string;
	/** Accent: primary action outline/fill and active switch track. Web: `--inth-primary`. */
	readonly primary: string;
	/** Accent text on the surface. Web: `--inth-primary-text`. */
	readonly primaryText: string;
	/** Text on a filled {@link ConsentThemeColors.primary}. Web: `--inth-text-on-primary`. */
	readonly textOnPrimary: string;
	/** Outline of a control filled with the accent. */
	readonly primaryBorder: string;
	/** Focus and selected outline. */
	readonly focus: string;
	/** Quiet chrome tone (`--inth-switch-track`). */
	readonly switchTrack: string;
	/** Off-state switch track. Web: `--inth-switch-track-off`. */
	readonly switchTrackOff: string;
	/** On-state switch track. Web: `--inth-switch-track-active`. */
	readonly switchTrackActive: string;
	/** Switch thumb. Web: `--inth-switch-thumb`. */
	readonly switchThumb: string;
}

/**
 * Colours only the native presenter draws. The JS components in this package
 * ignore them, so one theme object can carry both renderers' values. Each is
 * `#RRGGBB`.
 */
export interface ConsentNativeThemeColors {
	/** Page background behind every native consent screen. */
	readonly canvas?: string;
	/** A quieter native surface for subordinate content. */
	readonly surfaceMuted?: string;
	/** Fill shared by the native Accept all and Reject all. */
	readonly decision?: string;
	/** Text on `decision`. */
	readonly textOnDecision?: string;
}

/** Colour overrides: any palette colour, plus the native-only ones. */
export type ConsentThemeColorOptions = Partial<ConsentThemeColors> &
	ConsentNativeThemeColors;

/** Spacing scale in density-independent pixels, named after `--inth-space-*`. */
export interface ConsentThemeSpacing {
	/** 4 */
	readonly xs: number;
	/** 8 */
	readonly sm: number;
	/** 16 */
	readonly md: number;
	/** 24 */
	readonly lg: number;
	/** 32 */
	readonly xl: number;
}

/** One text style a surface draws, derived from a {@link ConsentThemeTypography}. */
export interface ConsentTypeStyle {
	/** Size before platform font scaling. */
	readonly fontSize: number;
	/** Line height before platform font scaling. */
	readonly lineHeight: number;
	/** Font weight. */
	readonly weight: '400' | '500' | '600';
}

/**
 * Type tokens, named after the web `typography` tokens and the
 * `--inth-font-*` and `--inth-line-height-*` custom properties.
 */
export interface ConsentThemeTypography {
	/** Bundled font family: PostScript name on iOS, font resource name on Android. */
	readonly fontFamily?: ConsentFontName;
	/** Face of headings (`serif`, `rounded`, `sans`, or a bundled font name). */
	readonly headlineFont?: ConsentFontName;
	/** Web: `--inth-font-size-sm`, `-base` and `-lg`. */
	readonly fontSize: {
		/** 14 */
		readonly sm: number;
		/** 16 */
		readonly base: number;
		/** 18 */
		readonly lg: number;
	};
	/** Web: `--inth-font-weight-*`. */
	readonly fontWeight: {
		/** 400 */
		readonly normal: number;
		/** 500 */
		readonly medium: number;
		/** 600 */
		readonly semibold: number;
	};
	/** Web: `--inth-line-height-*`. */
	readonly lineHeight: {
		/** 1.25 */
		readonly tight: number;
		/** 1.5 */
		readonly normal: number;
		/** 1.75 */
		readonly relaxed: number;
	};
}

/** Text roles derived from the type tokens. */
export interface ConsentTypeRoles {
	/** Banner heading: `base` over `normal`, medium. 16/24 by default. */
	readonly bannerTitle: ConsentTypeStyle;
	/** Small copy: `sm` regular over `normal`. 14/21 by default. */
	readonly bannerBody: ConsentTypeStyle;
	/** Sheet title: `base` at 17/16 of its size, semibold over `tight`. */
	readonly title: ConsentTypeStyle;
	/** Body copy of a sheet: `sm` at 13/14 of its size over `normal`. */
	readonly body: ConsentTypeStyle;
	/** Button label: `sm` over `tight` at medium. */
	readonly label: ConsentTypeStyle;
	/** Legal and status line, a step under `sm`. */
	readonly caption: ConsentTypeStyle;
}

/** Corner radii, named after `--inth-radius-*`. */
export interface ConsentThemeRadius {
	/** 4 */
	readonly sm: number;
	/** Buttons and rows. 10 */
	readonly md: number;
	/** Sheet and banner corners. 16 */
	readonly lg: number;
	/** Fully rounded. 9999 */
	readonly full: number;
}

/** Motion half of a theme, in milliseconds. */
export interface ConsentThemeMotion {
	/** Enter duration while motion is allowed. */
	readonly enterDuration: number;
	/** Exit duration while motion is allowed. */
	readonly exitDuration: number;
	/** Enter duration under `reduceMotion`. */
	readonly reducedEnterDuration: number;
	/** Exit duration under `reduceMotion`. */
	readonly reducedExitDuration: number;
	/** Distance a sheet travels on entry, in pixels. */
	readonly enterDistance: number;
}

/** A complete theme. */
export interface ConsentTheme {
	/** Palette in the light appearance. */
	readonly colors: ConsentThemeColors;
	/** Palette in the dark appearance. */
	readonly dark: ConsentThemeColors;
	/** Motion. */
	readonly motion: ConsentThemeMotion;
	/** Corner radii. */
	readonly radius: ConsentThemeRadius;
	/** Spacing scale. */
	readonly spacing: ConsentThemeSpacing;
	/** Type tokens. */
	readonly typography: ConsentThemeTypography;
}

/**
 * Parts of the native presenter a theme can restyle one at a time, named after
 * the web `slots`.
 */
export type ConsentNativeSlot =
	| 'consentBannerTitle'
	| 'consentBannerDescription'
	| 'buttonPrimary'
	| 'buttonSecondary';

/**
 * One native part's overrides, named after the CSS properties a web slot's
 * `style` would set. Colours are `#RRGGBB`, or a light and dark pair.
 */
export interface ConsentNativeSlotStyle {
	readonly color?: string | { readonly light: string; readonly dark: string };
	readonly backgroundColor?:
		| string
		| { readonly light: string; readonly dark: string };
	readonly borderRadius?: number;
	readonly fontSize?: number;
}

/** A font name, once for both platforms or per platform. */
export type ConsentFontName =
	| string
	| { readonly ios?: string; readonly android?: string };

/**
 * Partial overrides accepted by {@link createConsentTheme} and
 * `<InthProvider theme={...}>`, matching `@inth/react-native` and web
 * `@inth/sdk/ui` so one `consent-theme.json` works across every renderer.
 */
export interface ConsentThemeOptions {
	/** Colours in the light appearance, and in the dark one unless `dark` overrides them. */
	readonly colors?: ConsentThemeColorOptions;
	/** Dark-appearance overrides. */
	readonly dark?: ConsentThemeColorOptions;
	/** Motion overrides. */
	readonly motion?: Partial<ConsentThemeMotion>;
	/** Radius overrides. */
	readonly radius?: Partial<ConsentThemeRadius>;
	/** Spacing overrides. */
	readonly spacing?: Partial<ConsentThemeSpacing>;
	/** Type overrides. */
	readonly typography?: {
		readonly fontFamily?: ConsentFontName;
		readonly headlineFont?: ConsentFontName;
		readonly fontSize?: Partial<ConsentThemeTypography['fontSize']>;
		readonly fontWeight?: Partial<ConsentThemeTypography['fontWeight']>;
		readonly lineHeight?: Partial<ConsentThemeTypography['lineHeight']>;
	};
	/** Native presenter part overrides. */
	readonly slots?: Partial<Record<ConsentNativeSlot, ConsentNativeSlotStyle>>;
	/** Native presenter: the app identity shown above the headline. */
	readonly brand?: {
		/** App name shown as an eyebrow above the headline. */
		readonly name?: string;
		/** Image for the mark: an asset-catalogue name on iOS and a drawable name on Android. */
		readonly mark?: string;
		/** `true` hides the app name and mark. */
		readonly hidden?: boolean;
	};
	/**
	 * Native presenter: the provider attribution under the first-layer actions.
	 *
	 * @deprecated Only the Inth backend's `branding` decides the "Consent by" tag.
	 */
	readonly branding?: {
		readonly provider?: 'c15t' | 'inth';
		readonly name?: string;
		readonly mark?: string;
		readonly hidden?: boolean;
	};
	/** Native presenter: how the first layer and notice are drawn (`fullPage` or `card`). */
	readonly presentation?: ConsentPresentation;
	/** Native presenter: retired name for {@link presentation}. */
	readonly firstLayer?: ConsentFirstLayer;
	/** Native presenter: stock palette (`system` or `paper`). */
	readonly appearance?: ConsentAppearance;
	/** Native presenter: where Save sits in Privacy Settings (`top` or `bottom`). */
	readonly savePlacement?: ConsentSavePlacement;
}

/** How the native presenter draws the first layer and the notice. */
export const CONSENT_PRESENTATIONS = ['fullPage', 'card'] as const;

/** One of {@link CONSENT_PRESENTATIONS}. */
export type ConsentPresentation = (typeof CONSENT_PRESENTATIONS)[number];

/** The retired first-layer values, read as {@link CONSENT_PRESENTATIONS}. */
export const CONSENT_FIRST_LAYERS = ['page', 'sheet', 'prompt'] as const;

/** One of {@link CONSENT_FIRST_LAYERS}. */
export type ConsentFirstLayer = (typeof CONSENT_FIRST_LAYERS)[number];

/** The stock palettes of the native presenter. */
export const CONSENT_APPEARANCES = ['paper', 'system'] as const;

/** One of {@link CONSENT_APPEARANCES}. */
export type ConsentAppearance = (typeof CONSENT_APPEARANCES)[number];

/** Where the native presenter can place Save Settings. */
export const CONSENT_SAVE_PLACEMENTS = ['bottom', 'top'] as const;

/** One of {@link CONSENT_SAVE_PLACEMENTS}. */
export type ConsentSavePlacement = (typeof CONSENT_SAVE_PLACEMENTS)[number];

/** The two schemes the package ships defaults for. */
export const CONSENT_COLOR_SCHEMES = ['light', 'dark'] as const;

/** One of {@link CONSENT_COLOR_SCHEMES}. */
export type ConsentColorScheme = (typeof CONSENT_COLOR_SCHEMES)[number];

/**
 * Which scheme to use, given what the platform reported.
 *
 * @param scheme - Value from `useColorScheme()`.
 * @returns The scheme to build styles from.
 */
export const resolveConsentColorScheme = function resolveConsentColorScheme(
	scheme: ConsentColorScheme | 'unspecified' | null | undefined
): ConsentColorScheme {
	return scheme === 'dark' ? 'dark' : 'light';
};

const baseSpacing: ConsentThemeSpacing = {
	lg: 24,
	md: 16,
	sm: 8,
	xl: 32,
	xs: 4,
};

const baseRadius: ConsentThemeRadius = { full: 9999, lg: 16, md: 10, sm: 4 };

const baseTypography: ConsentThemeTypography = {
	fontSize: { base: 16, lg: 18, sm: 14 },
	fontWeight: { medium: 500, normal: 400, semibold: 600 },
	lineHeight: { normal: 1.5, relaxed: 1.75, tight: 1.25 },
};

const baseMotion: ConsentThemeMotion = {
	enterDistance: 24,
	enterDuration: 260,
	exitDuration: 200,
	reducedEnterDuration: 1,
	reducedExitDuration: 1,
};

const lightColors: ConsentThemeColors = {
	border: '#E6E6E6',
	contentText: '#5C5C5C',
	disclosure: '#A3A3A3',
	focus: '#2563EB',
	overlay: 'rgba(0, 0, 0, 0.5)',
	primary: '#2563EB',
	primaryBorder: '#2055CA',
	primaryText: '#2563EB',
	surface: '#FFFFFF',
	surfaceHover: '#FAFAFA',
	switchThumb: '#FFFFFF',
	switchTrack: '#D9D9D9',
	switchTrackActive: '#2563EB',
	switchTrackOff: '#8492A6',
	text: '#1A1A1A',
	textMuted: '#666666',
	textOnPrimary: '#FFFFFF',
};

const darkColors: ConsentThemeColors = {
	border: '#333333',
	contentText: '#999999',
	disclosure: '#CCCCCC',
	focus: '#2F66DF',
	overlay: 'rgba(0, 0, 0, 0.7)',
	primary: '#2F66DF',
	primaryBorder: '#2858C0',
	primaryText: '#8AB4FF',
	surface: '#121212',
	surfaceHover: '#1A1A1A',
	switchThumb: '#EDEDED',
	switchTrack: '#404040',
	switchTrackActive: '#2F66DF',
	switchTrackOff: '#64748B',
	text: '#EDEDED',
	textMuted: '#999999',
	textOnPrimary: '#FFFFFF',
};

/** Keep the palette colours, dropping the native-only ones. */
const paletteOf = function paletteOf(
	colors: ConsentThemeColorOptions | undefined
): Partial<ConsentThemeColors> {
	if (colors === undefined) {
		return {};
	}
	const {
		canvas: _canvas,
		decision: _decision,
		surfaceMuted: _surfaceMuted,
		textOnDecision: _textOnDecision,
		...palette
	} = colors;
	return palette;
};

/**
 * The accent text a palette draws: its own `primaryText`, else its `primary`,
 * else the stock one.
 */
const accentText = function accentText(
	overrides: Partial<ConsentThemeColors>,
	stock: ConsentThemeColors
): string {
	return overrides.primaryText ?? overrides.primary ?? stock.primaryText;
};

const WEIGHTS = { 400: '400', 500: '500', 600: '600' } as const;

const weightOf = function weightOf(weight: number): ConsentTypeStyle['weight'] {
	if (weight >= 550) {
		return WEIGHTS[600];
	}
	return weight >= 450 ? WEIGHTS[500] : WEIGHTS[400];
};

/**
 * Derive text roles from the type tokens, matching `@inth/react-native` and web.
 *
 * @param typography - Type tokens.
 * @returns One style per role.
 */
export const resolveConsentTypeRoles = function resolveConsentTypeRoles(
	typography: ConsentThemeTypography
): ConsentTypeRoles {
	const { fontSize, fontWeight, lineHeight } = typography;
	const caption = (fontSize.sm * 13) / 14;
	const dialogTitle = (fontSize.base * 17) / 16;
	const dialogBody = (fontSize.sm * 13) / 14;
	return {
		bannerBody: {
			fontSize: fontSize.sm,
			lineHeight: fontSize.sm * lineHeight.normal,
			weight: weightOf(fontWeight.normal),
		},
		bannerTitle: {
			fontSize: fontSize.base,
			lineHeight: fontSize.base * lineHeight.normal,
			weight: weightOf(fontWeight.medium),
		},
		body: {
			fontSize: dialogBody,
			lineHeight: dialogBody * lineHeight.normal,
			weight: weightOf(fontWeight.normal),
		},
		caption: {
			fontSize: caption,
			lineHeight: (caption * 18) / 13,
			weight: weightOf(fontWeight.normal),
		},
		label: {
			fontSize: fontSize.sm,
			lineHeight: fontSize.sm * lineHeight.tight,
			weight: weightOf(fontWeight.medium),
		},
		title: {
			fontSize: dialogTitle,
			lineHeight: dialogTitle * lineHeight.tight,
			weight: weightOf(fontWeight.semibold),
		},
	};
};

/**
 * Build a theme from partial overrides.
 *
 * Overrides are shallow per group, so `{ colors: { primary: '#7C3AED' } }`
 * changes one color and inherits the rest. A `colors` value applies in both
 * appearances unless `dark` sets its own, matching `@inth/react-native` and
 * the native presenter.
 *
 * @param options - Groups to override.
 * @returns A complete theme.
 */
export const createConsentTheme = function createConsentTheme(
	options: ConsentThemeOptions = {}
): ConsentTheme {
	const colors = paletteOf(options.colors);
	const dark = { ...colors, ...paletteOf(options.dark) };
	const typography = options.typography ?? {};
	return {
		colors: {
			...lightColors,
			...colors,
			primaryText: accentText(colors, lightColors),
		},
		dark: { ...darkColors, ...dark, primaryText: accentText(dark, darkColors) },
		motion: { ...baseMotion, ...options.motion },
		radius: { ...baseRadius, ...options.radius },
		spacing: { ...baseSpacing, ...options.spacing },
		typography: {
			fontFamily: typography.fontFamily,
			fontSize: { ...baseTypography.fontSize, ...typography.fontSize },
			fontWeight: { ...baseTypography.fontWeight, ...typography.fontWeight },
			headlineFont: typography.headlineFont,
			lineHeight: { ...baseTypography.lineHeight, ...typography.lineHeight },
		},
	};
};

/**
 * The palette a theme draws in one appearance.
 *
 * @param theme - A complete theme.
 * @param scheme - The appearance in force.
 * @returns `theme.dark` in the dark appearance, `theme.colors` otherwise.
 */
export const consentColorsFor = function consentColorsFor(
	theme: ConsentTheme,
	scheme: ConsentColorScheme
): ConsentThemeColors {
	return scheme === 'dark' ? theme.dark : theme.colors;
};

/**
 * The stock theme. It carries both palettes and draws the one the platform
 * reports.
 */
export const defaultConsentTheme: ConsentTheme = createConsentTheme();

/**
 * Resolve active theme colors for the current NitroUI color scheme.
 *
 * @param theme - Complete theme (defaults to {@link defaultConsentTheme}).
 * @returns The active palette for the device's appearance.
 */
export const useConsentThemeColors = function useConsentThemeColors(
	theme: ConsentTheme = defaultConsentTheme
): ConsentThemeColors {
	const resolved = resolveConsentColorScheme(useColorScheme());
	return consentColorsFor(theme, resolved);
};
