/**
 * The choicemark (https://choicemark.org): a neutral icon for privacy and
 * consent choices. "Privacy Choices" links carry it everywhere except where
 * California's opt-out icon is required, and the consent dialog trigger
 * shows it by default.
 *
 * One path on a 24 by 24 grid, filled with `currentColor` so it follows the
 * surrounding text color in light and dark themes.
 */

/** The choicemark's `viewBox` and single path. */
export interface PrivacyChoicesIconGlyph {
	readonly viewBox: string;
	readonly d: string;
}

/** Choicemark geometry. */
export const PRIVACY_CHOICES_ICON: PrivacyChoicesIconGlyph = {
	d: 'M8.66 4.56L3 8.8V15.2L8.66 19.44L11.3 15.92L7.4 13V11L11.3 8.08ZM15.34 4.56L21 8.8V15.2L15.34 19.44L12.7 15.92L16.6 13V11L12.7 8.08Z',
	viewBox: '0 0 24 24',
};

/**
 * The choicemark as static SVG markup, for adapters that write HTML. The
 * icon is decorative next to visible link text, so it sets `aria-hidden`
 * and carries no `<title>` or `id`.
 *
 * @param className - Optional class attribute for the `<svg>` element.
 * @returns An `aria-hidden` `<svg>` string.
 */
export const privacyChoicesIconSvg = function privacyChoicesIconSvg(
	className?: string
): string {
	const classAttr = className ? ` class="${className}"` : '';
	return `<svg aria-hidden="true"${classAttr} fill="currentColor" focusable="false" viewBox="${PRIVACY_CHOICES_ICON.viewBox}" xmlns="http://www.w3.org/2000/svg"><path d="${PRIVACY_CHOICES_ICON.d}"></path></svg>`;
};
