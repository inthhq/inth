import { POLICY_ACTION_LOOKS } from './policy-action-looks';
import type {
	PolicyActionLooks,
	ThemeWithPolicyActionLooks,
} from './policy-action-looks';
import type { ConsentActionStyle, Theme } from './types';
import {
	defaultDarkColors,
	defaultTheme,
	defaultThemeReferences,
	ensureReadableTextColor,
	getContrastColor,
} from './utils';

/** Complete five-token colour palette carried by a policy's appearance. */
export interface PolicyPalette {
	readonly border: string;
	readonly button: string;
	readonly surface: string;
	readonly text: string;
	readonly textMuted: string;
}

/** Button fill style carried by a policy's appearance. */
export type PolicyButtonStyle = 'filled' | 'outlined' | 'ghost';

/** Action prominence carried by a policy's appearance. */
export type PolicyButtonEmphasis = 'equal' | 'accept';

/**
 * How the prompt's footer meets its body: `divided` (stock) draws a line and
 * a tinted band, `seamless` neither. Open choices stay seamless with a quick
 * background fade above the footer instead of a hairline divider.
 */
export type PolicyFooterStyle = 'divided' | 'seamless';

/**
 * Fallback visual tokens resolved onto a policy (`policy.presentation.appearance`).
 * Structural counterpart of `@inth/policies/types`'s `Appearance` so UI
 * modules stay independent of engine code.
 */
export interface PolicyAppearance {
	readonly buttonRadius?: number;
	readonly buttonStyle?: PolicyButtonStyle;
	readonly dark?: PolicyPalette;
	readonly emphasis?: PolicyButtonEmphasis;
	readonly footer?: PolicyFooterStyle;
	readonly footerIcon?: 'ca-privacy-options' | 'choicemark';
	readonly light?: PolicyPalette;
	readonly radius?: number;
}

/**
 * `id` of the `<style>` element that carries a policy's fallback appearance
 * variables in light-DOM framework adapters.
 */
export const POLICY_APPEARANCE_STYLE_ID = 'inth-policy-appearance';

/** Maps a policy's `buttonStyle` onto the stock button `data-mode` vocabulary. */
export const POLICY_BUTTON_STYLE_TO_MODE: Readonly<
	Record<PolicyButtonStyle, NonNullable<ConsentActionStyle['mode']>>
> = Object.freeze({
	filled: 'filled',
	ghost: 'ghost',
	outlined: 'stroke',
});

/**
 * Single source of truth for how every `PolicyAppearance` field maps onto the
 * stock UI's theme tokens, CSS variables, fallback custom properties, and
 * `consentActions`.
 */
export const POLICY_APPEARANCE_MAPPING = Object.freeze({
	buttonRadius: {
		cssVar: '--inth-radius-md',
		fallbackVar: '--_p-radius-md',
		token: 'radius.md',
	},
	buttonStyle: {
		modes: POLICY_BUTTON_STYLE_TO_MODE,
		// Accept, Reject and dismiss wear the mode; Customize stays quiet
		token: 'consentActions.accept.mode',
	},
	'dark.border': {
		cssVar: '--inth-border',
		derivedCssVar: '--inth-border-strong',
		derivedFallbackVar: '--_p-border-strong',
		fallbackVar: '--_p-border',
		token: 'dark.border',
	},
	'dark.button': {
		cssVar: '--inth-primary',
		darkTextCssVar: '--inth-primary-text',
		darkTextFallbackVar: '--_p-primary-text',
		derivedCssVar: '--inth-text-on-primary',
		derivedFallbackVar: '--_p-text-on-primary',
		fallbackVar: '--_p-primary',
		hoverCssVar: '--inth-primary-hover',
		hoverFallbackVar: '--_p-primary-hover',
		token: 'dark.primary',
	},
	'dark.surface': {
		cssVar: '--inth-surface',
		derivedCssVar: '--inth-surface-hover',
		derivedFallbackVar: '--_p-surface-hover',
		fallbackVar: '--_p-surface',
		token: 'dark.surface',
	},
	'dark.text': {
		cssVar: '--inth-text',
		fallbackVar: '--_p-text',
		token: 'dark.text',
	},
	'dark.textMuted': {
		cssVar: '--inth-text-muted',
		fallbackVar: '--_p-text-muted',
		token: 'dark.textMuted',
	},
	emphasis: {
		// `accept` makes Reject quiet; `equal` keeps both strong
		token: 'consentActions.reject',
	},
	// No theme token: `seamless` travels as layout rules in the policy's
	// style element (`generatePolicyAppearanceCSS`).
	footer: {
		rules: 'seamless',
	},
	'light.border': {
		cssVar: '--inth-border',
		derivedCssVar: '--inth-border-strong',
		derivedFallbackVar: '--_p-border-strong',
		fallbackVar: '--_p-border',
		token: 'colors.border',
	},
	'light.button': {
		cssVar: '--inth-primary',
		derivedCssVar: '--inth-text-on-primary',
		derivedFallbackVar: '--_p-text-on-primary',
		fallbackVar: '--_p-primary',
		hoverCssVar: '--inth-primary-hover',
		hoverFallbackVar: '--_p-primary-hover',
		// Set only when the button colour fails 4.5:1 as text on the surface
		lightTextCssVar: '--inth-primary-text',
		lightTextFallbackVar: '--_p-primary-text',
		token: 'colors.primary',
	},
	'light.surface': {
		cssVar: '--inth-surface',
		derivedCssVar: '--inth-surface-hover',
		derivedFallbackVar: '--_p-surface-hover',
		fallbackVar: '--_p-surface',
		token: 'colors.surface',
	},
	'light.text': {
		cssVar: '--inth-text',
		fallbackVar: '--_p-text',
		token: 'colors.text',
	},
	'light.textMuted': {
		cssVar: '--inth-text-muted',
		fallbackVar: '--_p-text-muted',
		token: 'colors.textMuted',
	},
	radius: {
		cssVar: '--inth-radius-lg',
		fallbackVar: '--_p-radius-lg',
		token: 'radius.lg',
	},
} as const);

/**
 * Policy fallback custom property for each light-mode `--inth-*` token name
 * (without leading `--`), for token-table builders such as Vue's
 * `generateTokensCSS`.
 *
 * @internal
 */
export const POLICY_FALLBACK_VAR_BY_TOKEN_KEY: Readonly<
	Record<string, string>
> = Object.freeze({
	'inth-border': '--_p-border',
	'inth-border-strong': '--_p-border-strong',
	'inth-primary': '--_p-primary',
	'inth-primary-hover': '--_p-primary-hover',
	'inth-primary-text': '--_p-primary-text',
	'inth-radius-lg': '--_p-radius-lg',
	'inth-radius-md': '--_p-radius-md',
	'inth-surface': '--_p-surface',
	'inth-surface-hover': '--_p-surface-hover',
	'inth-text': '--_p-text',
	'inth-text-muted': '--_p-text-muted',
	'inth-text-on-primary': '--_p-text-on-primary',
});

/**
 * Wraps the policy-mappable stock tokens in `var(--_p-*,<stock>)` so a policy
 * appearance applies as a fallback when code sets nothing, while any
 * `--inth-*` value set by the site overrides it directly.
 *
 * @internal
 */
export const policyDefaultFallbackTokens = {
	colors: {
		border: `var(--_p-border,${defaultTheme.colors.border})`,
		borderStrong: `var(--_p-border-strong,${defaultTheme.colors.borderStrong})`,
		primary: `var(--_p-primary,${defaultTheme.colors.primary})`,
		primaryHover: `var(--_p-primary-hover,${defaultThemeReferences.colors.primaryHover})`,
		surface: `var(--_p-surface,${defaultTheme.colors.surface})`,
		surfaceHover: `var(--_p-surface-hover,${defaultTheme.colors.surfaceHover})`,
		text: `var(--_p-text,${defaultTheme.colors.text})`,
		textMuted: `var(--_p-text-muted,${defaultTheme.colors.textMuted})`,
		textOnPrimary: `var(--_p-text-on-primary,${defaultTheme.colors.textOnPrimary})`,
	},
	dark: {
		border: `var(--_p-border,${defaultDarkColors.border})`,
		borderStrong: `var(--_p-border-strong,${defaultDarkColors.borderStrong})`,
		primary: `var(--_p-primary,${defaultDarkColors.primary})`,
		primaryHover: `var(--_p-primary-hover,${defaultThemeReferences.dark.primaryHover})`,
		primaryText: `var(--_p-primary-text,${defaultDarkColors.primaryText})`,
		surface: `var(--_p-surface,${defaultDarkColors.surface})`,
		surfaceHover: `var(--_p-surface-hover,${defaultDarkColors.surfaceHover})`,
		text: `var(--_p-text,${defaultDarkColors.text})`,
		textMuted: `var(--_p-text-muted,${defaultDarkColors.textMuted})`,
		textOnPrimary: `var(--_p-text-on-primary,${defaultDarkColors.textOnPrimary})`,
	},
	radius: {
		lg: `var(--_p-radius-lg,${defaultTheme.radius.lg})`,
		md: `var(--_p-radius-md,${defaultTheme.radius.md})`,
	},
} as const satisfies Theme;

const POLICY_ROOT_SELECTOR = ':root,:host,.inth-theme-root';
const POLICY_DARK_SELECTOR =
	':root.dark,:host(.dark),.dark .inth-theme-root,:root.inth-dark,:host(.inth-dark),.inth-dark .inth-theme-root';

const PALETTE_RESET_CSS = [
	'--_p-surface:initial;',
	'--_p-surface-hover:initial;',
	'--_p-text:initial;',
	'--_p-text-muted:initial;',
	'--_p-border:initial;',
	'--_p-border-strong:initial;',
	'--_p-primary:initial;',
	'--_p-primary-hover:initial;',
	'--_p-primary-text:initial;',
	'--_p-text-on-primary:initial;',
].join('');

/**
 * The tinted band under a policy's buttons, also used for neutral button rings
 * and row hovers: the stock 3% step from the surface toward the text colour.
 */
const policySurfaceHover = (text: string, surface: string): string =>
	`color-mix(in srgb, ${text} 3%, ${surface})`;

/**
 * A filled button's hover: the policy's button colour 10% toward black, so
 * hover stays on brand instead of falling back to the stock blue.
 */
const policyPrimaryHover = (button: string): string =>
	`color-mix(in srgb, ${button}, black 10%)`;

const serializePaletteFallbacks = function serializePaletteFallbacks(
	palette: PolicyPalette,
	isDark: boolean
): string {
	const parts = [
		`--_p-surface:${palette.surface};`,
		// Follow any site `--inth-text` or `--inth-surface` override too, so the
		// band never keeps the policy's colour under a surface the site set.
		`--_p-surface-hover:${policySurfaceHover(
			`var(--inth-text,${palette.text})`,
			`var(--inth-surface,${palette.surface})`
		)};`,
		`--_p-text:${palette.text};`,
		`--_p-text-muted:${palette.textMuted};`,
		`--_p-border:${palette.border};`,
		// Follow any site `--inth-border` override on the card border too, while
		// falling back to `palette.border` inside isolated shadow roots.
		`--_p-border-strong:var(--inth-border,${palette.border});`,
		`--_p-primary:${palette.button};`,
		`--_p-primary-hover:${policyPrimaryHover(palette.button)};`,
		`--_p-text-on-primary:${getContrastColor(palette.button)};`,
	];
	const primaryText = ensureReadableTextColor(palette.button, palette.surface);
	// Dark mode always sets it, since the stock dark text is not the primary.
	// In light mode the text follows the primary unless the button colour is
	// too light to read as text, so a passing palette writes nothing new.
	if (isDark || primaryText !== palette.button) {
		parts.push(`--_p-primary-text:${primaryText};`);
	}
	return parts.join('');
};

const serializeRadiusFallbacks = function serializeRadiusFallbacks(
	appearance: PolicyAppearance
): string {
	const parts: string[] = [];
	if (appearance.radius !== undefined) {
		parts.push(`--_p-radius-lg:${appearance.radius}px;`);
	}
	if (appearance.buttonRadius !== undefined) {
		parts.push(`--_p-radius-md:${appearance.buttonRadius}px;`);
	}
	return parts.join('');
};

/*
 * Layout options a policy turns on. The stock sheets stay as they are, so a
 * site that never sets these pays nothing for them: the policy's style
 * element carries the rules itself, in the stock `components` layer, on the
 * `data-testid` and `data-*` hooks every adapter renders. Anything the site
 * sets outside that layer wins, as it does over the stock rules.
 */
// The doubled attribute outweighs the stock sheets' selectors, whichever
// loads last.
const strongPart = (prefix: string, name: string): string =>
	`[data-testid=${prefix}-${name}][data-testid]`;

/**
 * Real footer bands: every Card, Drawer and IAB footer (collapsed or expanded),
 * plus expanded Banner and Pill footers. Collapsed one-row Banner and Pill bars
 * render inline `.actions` rather than a footer band, so they stay excluded.
 * Wrapping the placement filter in `:where(...)` keeps the base selector at
 * `(0, 3, 0)` so `[data-expanded=true]` (`(0, 4, 0)`) always outweighs it.
 */
const SEAMLESS_FOOTERS = [
	`[data-testid=consent-banner-root]:where(:not([data-placement^=banner]):not([data-placement^=pill]),[data-expanded=true]) ${strongPart('consent-banner', 'footer')}`,
	`[data-testid=iab-consent-banner-root] ${strongPart('iab-consent-banner', 'footer')}`,
];

const SEAMLESS_EXPANDED_FOOTERS = [
	`[data-testid=consent-banner-root][data-expanded=true] ${strongPart('consent-banner', 'footer')}`,
	`[data-testid=consent-banner-root][data-flow=all-in-one] ${strongPart('consent-banner', 'footer')}`,
	`[data-testid=iab-consent-banner-root][data-expanded=true] ${strongPart('iab-consent-banner', 'footer')}`,
	`[data-testid=iab-consent-banner-root][data-flow=all-in-one] ${strongPart('iab-consent-banner', 'footer')}`,
];

// Include `--_inth-d-surface` so Shadow DOM bundles (which rewrite default
// `--inth-*` tokens via `rewriteTokensToFallbackDefaults`) resolve the surface.
const SEAMLESS_FADE_SURFACE =
	'var(--consent-surface-footer-background,var(--_consent-foot,var(--consent-surface-background,var(--_consent-bg,var(--inth-surface,var(--_inth-d-surface))))))';

/**
 * A seamless footer: no hairline divider, no tinted band, and no top gap when
 * collapsed. The site's own footer background and border width still apply.
 * When choices open (`data-expanded=true`), the footer stays seamless and shows
 * a quick background gradient fade above the buttons instead of re-showing the
 * divider line.
 */
const SEAMLESS_FOOTER_RULES = [
	`${SEAMLESS_FOOTERS.join(',')}{position:relative;padding-top:0;background:var(--consent-surface-footer-background,var(--_consent-foot,transparent));border-top-width:var(--consent-banner-border-width,0)}`,
	`${SEAMLESS_EXPANDED_FOOTERS.join(',')}{padding-top:var(--inth-space-xs,4px)}`,
	`${SEAMLESS_FOOTERS.map((s) => `${s}::before`).join(',')}{content:'';position:absolute;inset-inline:0;bottom:calc(100% - var(--inth-space-xs,4px));height:24px;pointer-events:none;opacity:0;background:linear-gradient(to bottom,transparent,${SEAMLESS_FADE_SURFACE});transition:opacity var(--inth-duration-normal,150ms) var(--inth-easing-out,ease-out)}`,
	`${SEAMLESS_EXPANDED_FOOTERS.map((s) => `${s}::before`).join(',')}{opacity:1}`,
	`${SEAMLESS_FOOTERS.map((s) => `[data-animation=off]${s}::before`).join(',')}{transition:none}`,
	`@media(prefers-reduced-motion:reduce){${SEAMLESS_FOOTERS.map((s) => `${s}::before`).join(',')}{transition:none}}`,
].join('');

/** The layout rules a policy's `footer` turns on, if any. */
const policyLayoutRules = function policyLayoutRules(
	appearance: PolicyAppearance
): string {
	const rules = appearance.footer === 'seamless' ? SEAMLESS_FOOTER_RULES : '';
	// The layer statement keeps the SDK's layer order if this element is the
	// first to name a layer.
	return rules
		? `@layer properties,theme,base,components,utilities;@layer components{${rules}}`
		: '';
};

/**
 * The button looks a policy asks for, as the policy editor draws them. Accept,
 * Reject and a notice's dismissal are the strong buttons and wear the policy's
 * `buttonStyle`. Customize is the quiet one: outlined, or ghost beside ghost
 * buttons. `emphasis: 'accept'` makes Reject quiet too. A policy that sets
 * only `emphasis` is drawn filled. A primary action with no look of its own,
 * such as Save in preferences, is strong too, so it never looks weaker than
 * Reject all and Accept all beside it.
 */
const policyConsentActions = function policyConsentActions(
	appearance: PolicyAppearance
): PolicyActionLooks | undefined {
	if (
		appearance.buttonStyle === undefined &&
		appearance.emphasis === undefined
	) {
		return undefined;
	}
	const buttonStyle = appearance.buttonStyle ?? 'filled';
	const strong: ConsentActionStyle = {
		mode: POLICY_BUTTON_STYLE_TO_MODE[buttonStyle],
		variant: 'primary',
	};
	const quiet: ConsentActionStyle = {
		mode: buttonStyle === 'ghost' ? 'ghost' : 'stroke',
		variant: 'neutral',
	};
	return {
		accept: strong,
		customize: quiet,
		dismiss: strong,
		primary: strong,
		reject: appearance.emphasis === 'accept' ? quiet : strong,
	};
};

/**
 * `primaryText` for a light palette whose button fails 4.5:1 as text on its
 * surface, else nothing, so the text follows `primary` as before.
 */
const readablePrimaryText = function readablePrimaryText(
	palette: PolicyPalette
): { primaryText?: string } {
	const primaryText = ensureReadableTextColor(palette.button, palette.surface);
	return primaryText === palette.button ? {} : { primaryText };
};

/**
 * Converts a {@link PolicyAppearance} into the equivalent partial {@link Theme}
 * using {@link POLICY_APPEARANCE_MAPPING}.
 */
export const policyAppearanceToTheme = function policyAppearanceToTheme(
	appearance: PolicyAppearance | undefined
): Theme | undefined {
	if (!appearance) {
		return undefined;
	}
	const theme: Theme = {};
	if (appearance.light) {
		theme.colors = {
			border: appearance.light.border,
			borderStrong: appearance.light.border,
			primary: appearance.light.button,
			primaryHover: policyPrimaryHover(appearance.light.button),
			...readablePrimaryText(appearance.light),
			surface: appearance.light.surface,
			surfaceHover: policySurfaceHover(
				appearance.light.text,
				appearance.light.surface
			),
			text: appearance.light.text,
			textMuted: appearance.light.textMuted,
			textOnPrimary: getContrastColor(appearance.light.button),
		};
	}
	if (appearance.dark) {
		theme.dark = {
			border: appearance.dark.border,
			borderStrong: appearance.dark.border,
			primary: appearance.dark.button,
			primaryHover: policyPrimaryHover(appearance.dark.button),
			primaryText: ensureReadableTextColor(
				appearance.dark.button,
				appearance.dark.surface
			),
			surface: appearance.dark.surface,
			surfaceHover: policySurfaceHover(
				appearance.dark.text,
				appearance.dark.surface
			),
			text: appearance.dark.text,
			textMuted: appearance.dark.textMuted,
			textOnPrimary: getContrastColor(appearance.dark.button),
		};
	}
	if (
		appearance.radius !== undefined ||
		appearance.buttonRadius !== undefined
	) {
		const radius: NonNullable<Theme['radius']> = {};
		if (appearance.radius !== undefined) {
			radius.lg = `${appearance.radius}px`;
		}
		if (appearance.buttonRadius !== undefined) {
			radius.md = `${appearance.buttonRadius}px`;
		}
		theme.radius = radius;
	}
	const actions = policyConsentActions(appearance);
	if (actions) {
		theme.consentActions = actions;
	}
	return Object.keys(theme).length > 0 ? theme : undefined;
};

/**
 * Puts a policy's action appearance (`buttonStyle`, `emphasis`) under a
 * resolved site/experiment theme. The site's `consentActions` stay as they
 * are; the policy's looks ride along under an internal key, and
 * {@link resolveActionAppearance} reads them below every site layer, so
 * anything set in code (or an experiment arm) wins field by field. The
 * site's `primary` look holds them off only on the actions a surface marks
 * primary.
 *
 * Colour and radius tokens travel as CSS fallback custom properties through
 * {@link generatePolicyAppearanceCSS}, so they are deliberately omitted here
 * and never trigger `warnOnUnappliedThemeTokens`.
 */
export const mergePolicyAppearanceTheme = function mergePolicyAppearanceTheme(
	theme: Theme | undefined,
	appearance: PolicyAppearance | undefined
): Theme | undefined {
	if (!appearance) {
		return theme;
	}
	const looks = policyConsentActions(appearance);
	if (!looks) {
		return theme;
	}
	const merged: ThemeWithPolicyActionLooks = {
		...theme,
		[POLICY_ACTION_LOOKS]: looks,
	};
	return merged;
};

type PolicyColorScheme = 'light' | 'dark' | 'system' | null | undefined;

/**
 * Generates CSS that sets the internal `--_p-*` fallback custom properties
 * for a policy's `light`, `dark`, `radius` and `buttonRadius` tokens, and
 * the layout rules its `footer` turns on.
 *
 * Because it never writes `--inth-*` directly, any `--inth-*` token set by the
 * site (via `theme`, `ConsentTheme`, `generateThemeCSS`, `ui.css`, or custom
 * properties on `:root`, a parent, or the host) wins structurally without
 * `!important`. A policy with only `light` resets `--_inth-p-*` to `initial`
 * under dark selectors so dark mode stays stock.
 *
 * `<` is escaped as `\3c `, so the result is safe inside a `<style>` element.
 */
export const generatePolicyAppearanceCSS = function generatePolicyAppearanceCSS(
	appearance: PolicyAppearance | undefined,
	colorScheme?: PolicyColorScheme
): string {
	if (!appearance) {
		return '';
	}
	const radii = serializeRadiusFallbacks(appearance);
	const layout = policyLayoutRules(appearance);
	const lightPalette = appearance.light
		? serializePaletteFallbacks(appearance.light, false)
		: '';
	const darkPalette = appearance.dark
		? serializePaletteFallbacks(appearance.dark, true)
		: '';
	if (!(radii || lightPalette || darkPalette || layout)) {
		return '';
	}
	const rules: string[] = [];
	const rootBody =
		colorScheme === 'dark'
			? `${radii}${darkPalette}`
			: `${radii}${lightPalette}`;
	if (rootBody) {
		rules.push(`${POLICY_ROOT_SELECTOR}{${rootBody}}`);
	}
	// When only `light` is set, dark mode resets the palette fallbacks to
	// `initial` (guaranteed-invalid) so stock dark defaults apply instead.
	const darkBlock = darkPalette || (lightPalette ? PALETTE_RESET_CSS : '');
	if (colorScheme === 'system' && darkBlock) {
		rules.push(
			`@media(prefers-color-scheme:dark){${POLICY_ROOT_SELECTOR}{${darkBlock}}}`
		);
	}
	if (darkBlock) {
		rules.push(`${POLICY_DARK_SELECTOR}{${darkBlock}}`);
	}
	if (layout) {
		rules.push(layout);
	}
	return rules.join('\n').replace(/</gu, '\\3c ');
};

/**
 * {@link generatePolicyAppearanceCSS} for a build-time static banner, with
 * its palette and radius selectors wrapped in `:where()`. The app's own
 * `<style id="inth-policy-appearance">` sets the same properties once it
 * mounts; at zero specificity the static copy always loses to it, so the
 * app's `colorScheme` applies even while both are in the page.
 *
 * @internal
 */
export const generateStaticPolicyAppearanceCSS =
	function generateStaticPolicyAppearanceCSS(
		appearance: PolicyAppearance | undefined
	): string {
		return generatePolicyAppearanceCSS(appearance)
			.replaceAll(
				`${POLICY_ROOT_SELECTOR}{`,
				`:where(${POLICY_ROOT_SELECTOR}){`
			)
			.replaceAll(
				`${POLICY_DARK_SELECTOR}{`,
				`:where(${POLICY_DARK_SELECTOR}){`
			);
	};

/**
 * Syncs `<style id="inth-policy-appearance">` in `doc.head` for light-DOM
 * framework adapters. Reuses a server-rendered element when present, updates
 * it in place when the policy changes, and removes it when the policy has no
 * appearance CSS.
 *
 * @internal
 */
export const syncPolicyAppearanceStyle = function syncPolicyAppearanceStyle(
	doc: Document | undefined,
	css: string,
	nonce?: string
): void {
	if (!doc?.head) {
		return;
	}
	const existing = doc.getElementById(POLICY_APPEARANCE_STYLE_ID);
	if (!css) {
		existing?.remove();
		return;
	}
	const style =
		existing && existing.tagName.toLowerCase() === 'style'
			? existing
			: doc.createElement('style');
	if (!existing) {
		style.id = POLICY_APPEARANCE_STYLE_ID;
		doc.head.appendChild(style);
	}
	if (nonce) {
		style.setAttribute('nonce', nonce);
	}
	if (style.textContent !== css) {
		style.textContent = css;
	}
};

/** Removes `<style id="inth-policy-appearance">` if present. @internal */
export const removePolicyAppearanceStyle = function removePolicyAppearanceStyle(
	doc: Document | undefined
): void {
	doc?.getElementById(POLICY_APPEARANCE_STYLE_ID)?.remove();
};

const VAR_INTH_START = /var\(\s*--inth-(?<name>[a-z0-9-]+)/gu;

const findClosingParen = function findClosingParen(
	css: string,
	start: number
): number {
	let depth = 1;
	for (let end = start; end < css.length; end += 1) {
		const char = css[end];
		if (char === '(') {
			depth += 1;
		} else if (char === ')') {
			depth -= 1;
			if (depth === 0) {
				return end;
			}
		}
	}
	return -1;
};

/**
 * Rewrites `var(--inth-<name>)` and `var(--inth-<name>, <fallback>)` to read
 * `var(--_inth-d-<name>)` as a fallback before any existing fallback. Used by
 * isolated UI hosts (`@inth/sdk` browser shadow/light root) so stock defaults
 * live on `--_inth-d-*` and never block `--inth-*` inheritance from the host
 * or an ancestor.
 *
 * @internal
 */
export const withDefaultTokenFallbacks = function withDefaultTokenFallbacks(
	css: string
): string {
	let output = '';
	let cursor = 0;
	for (let index = 0; index < css.length; index += 1) {
		if (!css.startsWith('var(', index)) {
			continue;
		}
		VAR_INTH_START.lastIndex = index;
		const match = VAR_INTH_START.exec(css);
		const name = match?.index === index ? match.groups?.name : undefined;
		if (!(match && name)) {
			continue;
		}
		const afterName = match.index + match[0].length;
		let pos = afterName;
		while (pos < css.length && /\s/u.test(css[pos] ?? '')) {
			pos += 1;
		}
		const nextChar = css[pos];
		const end =
			nextChar === ')' || nextChar === ','
				? findClosingParen(css, afterName)
				: -1;
		if (end === -1) {
			continue;
		}
		const defaultVar = `--_inth-d-${name}`;
		output += css.slice(cursor, index);
		if (nextChar === ')') {
			output += `var(--inth-${name},var(${defaultVar}))`;
		} else {
			const rest = css.slice(pos + 1, end);
			output += rest.trimStart().startsWith(`var(${defaultVar}`)
				? css.slice(index, end + 1)
				: `var(--inth-${name},var(${defaultVar},${withDefaultTokenFallbacks(rest)}))`;
		}
		cursor = end + 1;
		index = end;
	}
	return cursor === 0 ? css : output + css.slice(cursor);
};

/**
 * Rewrites stock default `--inth-*:` declarations inside `:root` / `:host` /
 * `.inth-theme-root` blocks to `--_inth-d-*:` and updates every `var(--inth-*)`
 * reference in `css` to fall back to `var(--_inth-d-*)`.
 *
 * Inside an isolated UI host (such as the browser client's shadow root), this
 * lets site CSS custom properties on `:root`, `body`, `[data-inth-ui]`, or
 * `ui.css` inherit directly without being shadowed by stock defaults on
 * `:host` or `.inth-theme-root`.
 *
 * @internal
 */
export const rewriteTokensToFallbackDefaults =
	function rewriteTokensToFallbackDefaults(css: string): string {
		// Declarations `--inth-<name>:` appear only in the default token blocks
		// (component rules read `--inth-*` via `var()`, never declare them).
		const renamed = css.replace(
			/(?<prefix>[{;\s])--inth-(?<name>[a-z0-9-]+)(?=\s*:)/gu,
			'$<prefix>--_inth-d-$<name>'
		);
		return withDefaultTokenFallbacks(renamed);
	};
