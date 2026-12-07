/**
 * A policy's `appearance` on the stock components, as the web's
 * `policy-appearance.ts` (`packages/sdk/ui`) draws it.
 *
 * The policy editor publishes a palette per colour scheme, card and button
 * corners, a button style and an emphasis. They are fallbacks: a theme field
 * the app moved off its stock value wins, field by field, as `--inth-*`
 * tokens a site sets win over the policy's `--_p-*` fallbacks on the web.
 */

import type { PolicyAppearance, PolicyPalette } from '../../protocol';
import { defaultConsentTheme } from './create-consent-theme';
import type { ConsentTheme, ConsentThemeColors } from './create-consent-theme';

/** How a button is drawn: the web's `data-mode`. */
export type ConsentActionMode = 'filled' | 'ghost' | 'stroke';

/** Which colour a button is drawn in: the web's `variant`. */
export type ConsentActionVariant = 'neutral' | 'primary';

/** One action's look. */
export interface ConsentActionLook {
	readonly mode: ConsentActionMode;
	readonly variant: ConsentActionVariant;
}

/** The first-layer actions a policy's looks apply to. */
export interface ConsentActionLooks {
	readonly accept: ConsentActionLook;
	readonly customize: ConsentActionLook;
	readonly dismiss: ConsentActionLook;
	readonly reject: ConsentActionLook;
}

/**
 * The looks with no policy look: Customize carries the accent outline and the
 * decisions stay neutral together, as `primaryActions` defaults to
 * `customize` on the web. A lone acknowledgement leads.
 */
export const DEFAULT_ACTION_LOOKS: ConsentActionLooks = {
	accept: { mode: 'stroke', variant: 'neutral' },
	customize: { mode: 'stroke', variant: 'primary' },
	dismiss: { mode: 'stroke', variant: 'primary' },
	reject: { mode: 'stroke', variant: 'neutral' },
};

const BUTTON_STYLE_MODE = {
	filled: 'filled',
	ghost: 'ghost',
	outlined: 'stroke',
} as const satisfies Record<
	NonNullable<PolicyAppearance['buttonStyle']>,
	ConsentActionMode
>;

/**
 * The button looks a policy asks for, as the policy editor draws them. Accept,
 * Reject and a notice's acknowledgement wear the policy's `buttonStyle` in
 * the accent. Customize is the quiet one: outlined, or ghost beside ghost
 * buttons. `emphasis: 'accept'` makes Reject quiet too. A policy that sets
 * only `emphasis` is drawn filled.
 *
 * @param appearance - The policy's appearance, if any.
 * @returns The looks, or the stock looks when the policy sets neither field.
 */
export const policyActionLooks = function policyActionLooks(
	appearance: PolicyAppearance | null | undefined
): ConsentActionLooks {
	if (
		appearance?.buttonStyle === undefined &&
		appearance?.emphasis === undefined
	) {
		return DEFAULT_ACTION_LOOKS;
	}
	const buttonStyle = appearance.buttonStyle ?? 'filled';
	const strong: ConsentActionLook = {
		mode: BUTTON_STYLE_MODE[buttonStyle],
		variant: 'primary',
	};
	const quiet: ConsentActionLook = {
		mode: buttonStyle === 'ghost' ? 'ghost' : 'stroke',
		variant: 'neutral',
	};
	return {
		accept: strong,
		customize: quiet,
		dismiss: strong,
		reject: appearance.emphasis === 'accept' ? quiet : strong,
	};
};

const HEX = /^#(?<hex>[\da-f]{3}|[\da-f]{6})$/iu;

/** `#rgb` or `#rrggbb` as 0-255 channels, or `null`. */
const channels = function channels(
	color: string
): readonly [number, number, number] | null {
	const hex = HEX.exec(color.trim())?.groups?.hex;
	if (hex === undefined) {
		return null;
	}
	const full =
		hex.length === 3
			? [...hex].map((digit) => `${digit}${digit}`).join('')
			: hex;
	return [0, 2, 4].map((at) =>
		Number.parseInt(full.slice(at, at + 2), 16)
	) as unknown as readonly [number, number, number];
};

const luminance = function luminance(
	rgb: readonly [number, number, number]
): number {
	const [r, g, b] = rgb.map((value) => {
		const channel = value / 255;
		return channel <= 0.040_45
			? channel / 12.92
			: ((channel + 0.055) / 1.055) ** 2.4;
	}) as [number, number, number];
	return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

/**
 * Black or white, whichever reads better on `background`: the web's
 * `getContrastColor`. White when the colour cannot be read.
 *
 * @param background - A `#rgb` or `#rrggbb` colour.
 * @returns `#000000` or `#FFFFFF`.
 */
export const contrastColor = function contrastColor(
	background: string
): string {
	const rgb = channels(background);
	if (rgb === null) {
		return '#FFFFFF';
	}
	const own = luminance(rgb);
	// Contrast against black is (L + 0.05) / 0.05, against white 1.05 / (L + 0.05).
	return (own + 0.05) / 0.05 >= 1.05 / (own + 0.05) ? '#000000' : '#FFFFFF';
};

/**
 * `color-mix(in srgb, color, black 14%)`, the branding tab's edge.
 *
 * @param color - A `#rgb` or `#rrggbb` colour.
 * @returns The darker colour, or `null` when `color` cannot be read.
 */
const darken = function darken(color: string): string | null {
	const rgb = channels(color);
	if (rgb === null) {
		return null;
	}
	return `#${rgb
		.map((value) =>
			Math.round(value * 0.86)
				.toString(16)
				.padStart(2, '0')
		)
		.join('')
		.toUpperCase()}`;
};

/** The palette's colours as theme colours, before the app's own win. */
const paletteColors = function paletteColors(
	palette: PolicyPalette
): Partial<ConsentThemeColors> {
	const colors = {
		border: palette.border,
		focus: palette.button,
		primary: palette.button,
		// The web's `--inth-primary-text` reads the button colour in both schemes.
		primaryText: palette.button,
		surface: palette.surface,
		switchTrackActive: palette.button,
		text: palette.text,
		textMuted: palette.textMuted,
		textOnPrimary: contrastColor(palette.button),
	};
	const edge = darken(palette.button);
	if (edge === null) {
		return colors;
	}
	return { ...colors, primaryBorder: edge };
};

/**
 * Lay `palette` under `colors`: each colour the app left at its stock value
 * takes the palette's, and every colour the app moved stays the app's.
 */
const mergePalette = function mergePalette(
	colors: ConsentThemeColors,
	stock: ConsentThemeColors,
	palette: PolicyPalette | undefined
): ConsentThemeColors {
	if (palette === undefined) {
		return colors;
	}
	const merged: Record<string, string> = { ...colors };
	for (const [key, value] of Object.entries(paletteColors(palette))) {
		const field = key as keyof ConsentThemeColors;
		if (value !== undefined && colors[field] === stock[field]) {
			merged[field] = value;
		}
	}
	// A label colour the app left stock reads against the fill actually drawn,
	// which is the app's own primary when it set one.
	if (colors.textOnPrimary === stock.textOnPrimary) {
		merged.textOnPrimary = contrastColor(merged.primary ?? palette.button);
	}
	return merged as unknown as ConsentThemeColors;
};

/**
 * Lay a policy's appearance under a theme. A field the theme moved off
 * {@link defaultConsentTheme} is the app's and wins; every other field takes
 * the policy's value. A palette for one colour scheme leaves the other stock.
 *
 * @param theme - The app's theme, or the stock one.
 * @param appearance - The policy's appearance, if any.
 * @returns The theme to draw with.
 */
export const mergePolicyAppearance = function mergePolicyAppearance(
	theme: ConsentTheme,
	appearance: PolicyAppearance | null | undefined
): ConsentTheme {
	if (appearance === null || appearance === undefined) {
		return theme;
	}
	const stock = defaultConsentTheme;
	const radius = { ...theme.radius };
	if (appearance.radius !== undefined && theme.radius.lg === stock.radius.lg) {
		radius.lg = appearance.radius;
	}
	if (
		appearance.buttonRadius !== undefined &&
		theme.radius.md === stock.radius.md
	) {
		radius.md = appearance.buttonRadius;
	}
	return {
		...theme,
		colors: mergePalette(theme.colors, stock.colors, appearance.light),
		dark: mergePalette(theme.dark, stock.dark, appearance.dark),
		radius,
	};
};
