import {
	defaultTheme,
	generateThemeCSS,
	THEME_STYLE_ELEMENT_ID,
} from '@inth/sdk/ui/theme';
import type { Theme } from '@inth/sdk/ui/theme';
import type { JSX } from '@solidjs/web';

/** Props for {@link ConsentTheme}. */
export interface ConsentThemeProps {
	/**
	 * Theme tokens: colors, dark colors, typography, spacing, radius,
	 * shadows and motion. Defaults to the built-in theme, which the package
	 * stylesheet already contains, so omit it only to pick a `colorScheme`
	 * before hydration.
	 */
	theme?: Theme;
	/**
	 * Color scheme to apply before hydration. `'dark'` makes the dark
	 * tokens the default, and `'system'` follows `prefers-color-scheme`.
	 * Omit it to follow the `dark` / `inth-dark` class on `<html>`. Pass the
	 * same value as the provider's `colorScheme` option.
	 */
	colorScheme?: 'light' | 'dark' | 'system' | null;
	/** Content Security Policy nonce for the `<style>` element. */
	nonce?: string;
}

/**
 * Renders the `--inth-*` CSS variables for a theme as a `<style>` element.
 *
 * Render it once, next to the consent provider, when the server HTML must
 * carry the theme: the provider adds its own token CSS only in the
 * browser, after it mounts.
 *
 * @returns A `<style id="inth-theme">` element.
 * @example
 * ```tsx
 * import { ConsentTheme } from '@inth/solid';
 * import { theme } from './consent-theme';
 *
 * <ConsentTheme theme={theme} colorScheme="system" />
 * ```
 */
export const ConsentTheme = (props: ConsentThemeProps): JSX.Element => (
	<style
		id={THEME_STYLE_ELEMENT_ID}
		nonce={props.nonce}
		// `generateThemeCSS` escapes `<`, so the CSS cannot close the element.
		innerHTML={generateThemeCSS(props.theme ?? defaultTheme, props.colorScheme)}
	/>
);
