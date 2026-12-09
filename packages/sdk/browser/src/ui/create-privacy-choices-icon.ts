import { PRIVACY_CHOICES_ICON } from '@inth/sdk-ui/utils/privacy-choices-icon';

const SVG_NS = 'http://www.w3.org/2000/svg';

/**
 * Build the choicemark (https://choicemark.org) as a decorative SVG, for a
 * "Your Privacy Choices" link without California's opt-out icon.
 *
 * Always rendered next to visible link text, so it sets
 * `aria-hidden="true"` and `focusable="false"`. Filled with `currentColor`,
 * so it follows the link's text color.
 */
export const createPrivacyChoicesIcon = function createPrivacyChoicesIcon(
	className?: string
): SVGSVGElement {
	const element = document.createElementNS(SVG_NS, 'svg');
	element.setAttribute('viewBox', PRIVACY_CHOICES_ICON.viewBox);
	element.setAttribute('aria-hidden', 'true');
	element.setAttribute('focusable', 'false');
	element.setAttribute('fill', 'currentColor');
	element.setAttribute('data-testid', 'privacy-choices-icon');
	if (className) {
		element.setAttribute('class', className);
	}
	const path = document.createElementNS(SVG_NS, 'path');
	path.setAttribute('d', PRIVACY_CHOICES_ICON.d);
	element.append(path);
	return element;
};
