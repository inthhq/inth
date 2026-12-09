/**
 * Serializes the native-supported subset of {@link ConsentThemeOptions} into
 * the canonical JSON payload handed to native via `configureAutoPresent`.
 *
 * JavaScript-only tokens (`motion`, `colors.border`, `radius.full`,
 * `typography.fontWeight`, `typography.lineHeight`, and removed `branding`)
 * are stripped so the same `consent-theme.json` object works across web,
 * React Native components, and live native SwiftUI/Compose overlays without
 * sending noise across the bridge.
 */

import {
	CONSENT_APPEARANCES,
	CONSENT_FIRST_LAYERS,
	CONSENT_PRESENTATIONS,
	CONSENT_SAVE_PLACEMENTS,
} from '../components/theme/create-consent-theme';
import type {
	ConsentAppearance,
	ConsentFirstLayer,
	ConsentFontName,
	ConsentNativeSlot,
	ConsentNativeSlotStyle,
	ConsentPresentation,
	ConsentSavePlacement,
	ConsentThemeColorOptions,
	ConsentThemeOptions,
} from '../components/theme/create-consent-theme';

/** Color tokens drawn by the stock native SwiftUI and Compose screens. */
export type NativeThemeColorKey =
	| 'canvas'
	| 'decision'
	| 'primary'
	| 'surface'
	| 'surfaceMuted'
	| 'text'
	| 'textMuted'
	| 'textOnDecision'
	| 'textOnPrimary';

const NATIVE_COLOR_KEYS: readonly NativeThemeColorKey[] = [
	'canvas',
	'decision',
	'primary',
	'surface',
	'surfaceMuted',
	'text',
	'textMuted',
	'textOnDecision',
	'textOnPrimary',
];

const NATIVE_SLOTS: readonly ConsentNativeSlot[] = [
	'buttonPrimary',
	'buttonSecondary',
	'consentBannerDescription',
	'consentBannerTitle',
];

const RADIUS_KEYS = ['lg', 'md', 'sm'] as const;
const SPACING_KEYS = ['lg', 'md', 'sm', 'xl', 'xs'] as const;
const FONT_SIZE_KEYS = ['base', 'lg', 'sm'] as const;

/** One native slot's serialized overrides. */
export interface NativeThemeSlotPayload {
	readonly backgroundColor?:
		| string
		| { readonly dark: string; readonly light: string };
	readonly borderRadius?: number;
	readonly color?: string | { readonly dark: string; readonly light: string };
	readonly fontSize?: number;
}

/**
 * The native theme overlay carried inside `NativeAutoPresentSettings.theme`.
 */
export interface NativeThemePayload {
	readonly appearance?: ConsentAppearance;
	readonly brand?: {
		readonly hidden?: boolean;
		readonly mark?: string;
		readonly name?: string;
	};
	readonly colors?: Partial<Record<NativeThemeColorKey, string>>;
	readonly dark?: Partial<Record<NativeThemeColorKey, string>>;
	readonly firstLayer?: ConsentFirstLayer;
	readonly presentation?: ConsentPresentation;
	readonly radius?: {
		readonly lg?: number;
		readonly md?: number;
		readonly sm?: number;
	};
	readonly savePlacement?: ConsentSavePlacement;
	readonly slots?: Partial<Record<ConsentNativeSlot, NativeThemeSlotPayload>>;
	readonly spacing?: {
		readonly lg?: number;
		readonly md?: number;
		readonly sm?: number;
		readonly xl?: number;
		readonly xs?: number;
	};
	readonly typography?: {
		readonly fontFamily?: ConsentFontName;
		readonly fontSize?: {
			readonly base?: number;
			readonly lg?: number;
			readonly sm?: number;
		};
		readonly headlineFont?: ConsentFontName;
	};
}

const nonEmptyText = (value: unknown): string | undefined => {
	if (typeof value !== 'string') {
		return undefined;
	}
	const trimmed = value.trim();
	return trimmed === '' ? undefined : trimmed;
};

const finiteNumber = (value: unknown, positive = false): number | undefined => {
	if (typeof value !== 'number' || !Number.isFinite(value)) {
		return undefined;
	}
	return (positive ? value > 0 : value >= 0) ? value : undefined;
};

const pickColors = (
	palette: ConsentThemeColorOptions | undefined
): Partial<Record<NativeThemeColorKey, string>> | undefined => {
	if (palette === undefined) {
		return undefined;
	}
	const out: Partial<Record<NativeThemeColorKey, string>> = {};
	let count = 0;
	for (const key of NATIVE_COLOR_KEYS) {
		const value = nonEmptyText(palette[key]);
		if (value !== undefined) {
			out[key] = value;
			count += 1;
		}
	}
	return count > 0 ? out : undefined;
};

const pickFont = (
	value: ConsentFontName | undefined
): ConsentFontName | undefined => {
	if (value === undefined) {
		return undefined;
	}
	if (typeof value === 'string') {
		return nonEmptyText(value);
	}
	const out: { android?: string; ios?: string } = {};
	const android = nonEmptyText(value.android);
	const ios = nonEmptyText(value.ios);
	if (android !== undefined) {
		out.android = android;
	}
	if (ios !== undefined) {
		out.ios = ios;
	}
	return Object.keys(out).length > 0 ? out : undefined;
};

const pickSlotColor = (
	value: ConsentNativeSlotStyle['color']
): NativeThemeSlotPayload['color'] => {
	if (value === undefined) {
		return undefined;
	}
	if (typeof value === 'string') {
		return nonEmptyText(value);
	}
	const dark = nonEmptyText(value.dark);
	const light = nonEmptyText(value.light);
	if (dark === undefined || light === undefined) {
		return undefined;
	}
	return { dark, light };
};

const pickNumbers = <Key extends string>(
	source: Partial<Record<Key, number>> | undefined,
	keys: readonly Key[],
	positive = false
): Partial<Record<Key, number>> | undefined => {
	if (source === undefined) {
		return undefined;
	}
	const out: Partial<Record<Key, number>> = {};
	let count = 0;
	for (const key of keys) {
		const value = finiteNumber(source[key], positive);
		if (value !== undefined) {
			out[key] = value;
			count += 1;
		}
	}
	return count > 0 ? out : undefined;
};

const pickTypography = (
	typography: ConsentThemeOptions['typography']
): NativeThemePayload['typography'] => {
	if (typography === undefined) {
		return undefined;
	}
	const out: {
		fontFamily?: ConsentFontName;
		fontSize?: {
			readonly base?: number;
			readonly lg?: number;
			readonly sm?: number;
		};
		headlineFont?: ConsentFontName;
	} = {};
	const fontFamily = pickFont(typography.fontFamily);
	const fontSize = pickNumbers(typography.fontSize, FONT_SIZE_KEYS, true);
	const headlineFont = pickFont(typography.headlineFont);
	if (fontFamily !== undefined) {
		out.fontFamily = fontFamily;
	}
	if (fontSize !== undefined) {
		out.fontSize = fontSize;
	}
	if (headlineFont !== undefined) {
		out.headlineFont = headlineFont;
	}
	return Object.keys(out).length > 0 ? out : undefined;
};

const pickSlotStyle = (
	style: ConsentNativeSlotStyle
): NativeThemeSlotPayload | undefined => {
	const out: {
		backgroundColor?: NativeThemeSlotPayload['backgroundColor'];
		borderRadius?: number;
		color?: NativeThemeSlotPayload['color'];
		fontSize?: number;
	} = {};
	const backgroundColor = pickSlotColor(style.backgroundColor);
	const borderRadius = finiteNumber(style.borderRadius);
	const color = pickSlotColor(style.color);
	const fontSize = finiteNumber(style.fontSize, true);
	if (backgroundColor !== undefined) {
		out.backgroundColor = backgroundColor;
	}
	if (borderRadius !== undefined) {
		out.borderRadius = borderRadius;
	}
	if (color !== undefined) {
		out.color = color;
	}
	if (fontSize !== undefined) {
		out.fontSize = fontSize;
	}
	return Object.keys(out).length > 0 ? out : undefined;
};

const pickSlots = (
	slots: ConsentThemeOptions['slots']
): NativeThemePayload['slots'] => {
	if (slots === undefined) {
		return undefined;
	}
	const out: Partial<Record<ConsentNativeSlot, NativeThemeSlotPayload>> = {};
	let count = 0;
	for (const slot of NATIVE_SLOTS) {
		const style = slots[slot];
		if (style === undefined) {
			continue;
		}
		const picked = pickSlotStyle(style);
		if (picked !== undefined) {
			out[slot] = picked;
			count += 1;
		}
	}
	return count > 0 ? out : undefined;
};

const pickBrand = (
	brand: ConsentThemeOptions['brand']
): NativeThemePayload['brand'] => {
	if (brand === undefined) {
		return undefined;
	}
	const out: { hidden?: boolean; mark?: string; name?: string } = {};
	if (typeof brand.hidden === 'boolean') {
		out.hidden = brand.hidden;
	}
	const mark = nonEmptyText(brand.mark);
	if (mark !== undefined) {
		out.mark = mark;
	}
	const name = nonEmptyText(brand.name);
	if (name !== undefined) {
		out.name = name;
	}
	return Object.keys(out).length > 0 ? out : undefined;
};

const pickChoice = <Choice extends string>(
	value: unknown,
	choices: readonly Choice[]
): Choice | undefined =>
	typeof value === 'string' && (choices as readonly string[]).includes(value)
		? (value as Choice)
		: undefined;

const assignIfDefined = <
	Target extends Record<string, unknown>,
	Key extends keyof Target,
>(
	target: Target,
	key: Key,
	value: Target[Key] | undefined
): void => {
	if (value !== undefined) {
		target[key] = value;
	}
};

/**
 * Extract the native-supported fields of `theme` into a deterministic payload,
 * or `undefined` when no native theme field is set.
 *
 * @param theme - The provider's `theme` prop.
 * @returns The payload to send over `configureAutoPresent`, or `undefined`.
 */
export const serializeNativeTheme = function serializeNativeTheme(
	theme: ConsentThemeOptions | undefined
): NativeThemePayload | undefined {
	if (theme === undefined) {
		return undefined;
	}
	const out: Record<string, unknown> = {};
	assignIfDefined(
		out,
		'appearance',
		pickChoice(theme.appearance, CONSENT_APPEARANCES)
	);
	assignIfDefined(out, 'brand', pickBrand(theme.brand));
	assignIfDefined(out, 'colors', pickColors(theme.colors));
	assignIfDefined(out, 'dark', pickColors(theme.dark));
	assignIfDefined(
		out,
		'firstLayer',
		pickChoice(theme.firstLayer, CONSENT_FIRST_LAYERS)
	);
	assignIfDefined(
		out,
		'presentation',
		pickChoice(theme.presentation, CONSENT_PRESENTATIONS)
	);
	assignIfDefined(out, 'radius', pickNumbers(theme.radius, RADIUS_KEYS));
	assignIfDefined(
		out,
		'savePlacement',
		pickChoice(theme.savePlacement, CONSENT_SAVE_PLACEMENTS)
	);
	assignIfDefined(out, 'slots', pickSlots(theme.slots));
	assignIfDefined(out, 'spacing', pickNumbers(theme.spacing, SPACING_KEYS));
	assignIfDefined(out, 'typography', pickTypography(theme.typography));

	return Object.keys(out).length > 0 ? (out as NativeThemePayload) : undefined;
};
