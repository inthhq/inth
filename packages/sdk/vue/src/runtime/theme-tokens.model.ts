import { defaultConsentConfig } from '@inth/sdk/schema/config';
import {
	defaultDarkColors,
	defaultThemeReferences,
	generateDefaultThemeCSS,
	generatePrimaryTintSupportsCSS,
	generateThemeCSS,
	POLICY_FALLBACK_VAR_BY_TOKEN_KEY,
	policyDefaultFallbackTokens,
} from '@inth/sdk/ui/theme';

import type { ConsentConfig } from './config';
import { TOKENS_STYLE_ID } from './tokens-style-id';

/** The config fields {@link generateTokensCSS} reads besides `tokens`. */
export type TokensCSSOptions = Pick<ConsentConfig, 'colorScheme' | 'theme'>;

export { TOKENS_STYLE_ID };

/**
 * The stock dark palette under the `.dark` and `.inth-dark` selectors.
 *
 * React and Svelte get it from `@inth/sdk/ui/styles.css`. The Vue components
 * import per-component stylesheets that carry no tokens, so it ships here,
 * on the same selectors: one class above the `tokens` rule, and one below a
 * `theme`. The derived tokens are the stylesheet's `var()` references, not
 * fixed colours, so a dark `--inth-primary` or `--inth-surface` set anywhere
 * (a dark rule in the site's CSS, say) moves the dark tint and switch too.
 */
const DEFAULT_DARK_CSS = generateDefaultThemeCSS({
	dark: {
		...defaultDarkColors,
		...defaultThemeReferences.dark,
		...policyDefaultFallbackTokens.dark,
	},
});

/**
 * The CSS that applies `tokens` as `--{key}` custom properties, over the
 * default token values the Vue components read.
 *
 * The Nuxt module and the Vue plugin add this to the page themselves. A
 * plain Vue app that renders on the server can put it in the server HTML,
 * in a `<style id="inth-css-vars">` element, so the first paint is styled
 * before the app hydrates.
 *
 * The stock dark palette always comes with it, under the `.inth-dark` and
 * `.dark` selectors, as in the React and Svelte stylesheet. With a `theme`
 * or a `colorScheme`, the CSS also carries the theme's tokens and the dark
 * tokens: under the same selectors, in a `prefers-color-scheme: dark` media
 * query for `'system'`, and on the root for `'dark'`. The dark tokens then
 * apply on the first paint, before any script has set a class.
 *
 * @param tokens - Token values from the consent config. Omitted keys keep
 * their defaults.
 * @returns CSS rules for `:root` and `:host`.
 *
 * @example
 * ```ts
 * import { generateTokensCSS } from '@inth/vue/vue-plugin';
 *
 * const css = generateTokensCSS(
 * 	{ 'inth-primary': '#2f6f4e' },
 * 	{ colorScheme: 'system', theme: { dark: { primary: '#7fd1a8' } } }
 * );
 * const head = `<style id="inth-css-vars">${css}</style>`;
 * ```
 */
export const generateTokensCSS = function generateTokensCSS(
	tokens?: ConsentConfig['tokens'],
	options: TokensCSSOptions = {}
): string {
	const declarations = Object.entries({
		...defaultConsentConfig.tokens,
		...tokens,
	})
		.filter(([, value]) => value !== undefined && value !== null)
		.map(([key, value]) => {
			const fallbackVar = POLICY_FALLBACK_VAR_BY_TOKEN_KEY[key];
			const userSet =
				tokens !== undefined &&
				Object.hasOwn(tokens, key) &&
				(tokens as Record<string, unknown>)[key] !== undefined &&
				(tokens as Record<string, unknown>)[key] !== null;
			const resolved =
				!userSet && fallbackVar
					? `var(${fallbackVar},${String(value)})`
					: String(value);
			return `--${key}:${resolved};`;
		})
		.join('');
	// The opaque tint comes after the `tokens` rule at the same specificity,
	// so its light half stays out when the page sets its own tint.
	const tintCSS = generatePrimaryTintSupportsCSS({
		light: tokens?.['inth-primary-tint'] === undefined,
	});
	// Escaped the way `generateThemeCSS` escapes it, so a token value cannot
	// close the surrounding `<style>` element.
	const base =
		`:root,:host{${declarations}}\n${DEFAULT_DARK_CSS}\n${tintCSS}`.replace(
			/</gu,
			'\\3c '
		);
	const { colorScheme, theme } = options;
	if (!theme && (colorScheme === undefined || colorScheme === null)) {
		return base;
	}
	// Its selectors carry one more class than `:root`, so theme and dark
	// values beat the `tokens` rule above.
	return `${base}\n${generateThemeCSS(theme ?? {}, colorScheme)}`;
};
