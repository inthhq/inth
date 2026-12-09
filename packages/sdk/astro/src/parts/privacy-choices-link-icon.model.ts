/**
 * The icon after "Your Privacy Choices": California's CPPA opt-out icon
 * when a right asks for it, else the choicemark (https://choicemark.org).
 *
 * The `legal-links` sheet's `.optOutIcon` and `.privacyChoicesIcon` rules
 * size them, but a page that shows only the prompt never loads that sheet.
 * So unless the host asked for no styling, the SVG carries an intrinsic
 * size: the opt-out icon 14px tall and as wide as its `viewBox` ratio, the
 * choicemark 18px square, as React's `PrivacyChoicesLink` does. A
 * stylesheet that sizes it still wins, since CSS beats presentation
 * attributes.
 *
 * @internal
 */

import {
	CPPA_OPT_OUT_ICON,
	cppaOptOutIconSvg,
} from '@inth/sdk/ui/utils/opt-out-icon';
import { privacyChoicesIconSvg } from '@inth/sdk/ui/utils/privacy-choices-icon';

/** Which icon a link shows: `opt-out` (California) or `choicemark`. */
export type PrivacyChoicesLinkIconKind = 'opt-out' | 'choicemark';

/** Names the icon's kind on the `<svg>`, so the client can swap it. */
export const PRIVACY_CHOICES_ICON_KIND_ATTRIBUTE = 'data-inth-icon';

/** The opt-out icon's rendered height, in CSS pixels. */
export const OPT_OUT_ICON_HEIGHT = 14;

/** The opt-out icon's rendered width: its `viewBox` ratio at {@link OPT_OUT_ICON_HEIGHT}. */
export const OPT_OUT_ICON_WIDTH = (() => {
	const [, , width = 30, height = 14] = CPPA_OPT_OUT_ICON.viewBox
		.split(/\s+/u)
		.map(Number);
	return Math.round((OPT_OUT_ICON_HEIGHT * width * 100) / height) / 100;
})();

/** The choicemark's rendered size, in CSS pixels, as React's. */
export const CHOICEMARK_ICON_SIZE = 18;

/**
 * The opt-out icon's markup for a "Your Privacy Choices" link.
 *
 * @param className - The icon's class, or none under `noStyle`.
 * @param sized - Give the SVG its intrinsic size; `false` under `noStyle`.
 */
export const privacyChoicesLinkIconSvg = function privacyChoicesLinkIconSvg(
	className: string | undefined,
	sized: boolean
): string {
	const size = sized
		? `height="${OPT_OUT_ICON_HEIGHT}" width="${OPT_OUT_ICON_WIDTH}" `
		: '';
	return cppaOptOutIconSvg(className).replace(
		'<svg ',
		`<svg ${PRIVACY_CHOICES_ICON_KIND_ATTRIBUTE}="opt-out" ${size}`
	);
};

/**
 * The choicemark's markup for a "Your Privacy Choices" link with no
 * California right.
 *
 * @param className - The icon's class, or none under `noStyle`.
 * @param sized - Give the SVG its intrinsic size; `false` under `noStyle`.
 */
export const privacyChoicesLinkChoicemarkSvg =
	function privacyChoicesLinkChoicemarkSvg(
		className: string | undefined,
		sized: boolean
	): string {
		const size = sized
			? `height="${CHOICEMARK_ICON_SIZE}" width="${CHOICEMARK_ICON_SIZE}" `
			: '';
		return privacyChoicesIconSvg(className).replace(
			'<svg ',
			`<svg ${PRIVACY_CHOICES_ICON_KIND_ATTRIBUTE}="choicemark" data-testid="privacy-choices-icon" ${size}`
		);
	};
