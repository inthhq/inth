import { PRIVACY_CHOICES_ICON } from '@inth/sdk/ui/utils/privacy-choices-icon';
import type { JSX } from '@solidjs/web';
import type { Component } from 'solid-js';

/** Props for {@link ConsentPrivacyChoicesIcon}. */
export type ConsentPrivacyChoicesIconProps = Omit<
	JSX.SvgSVGAttributes<SVGSVGElement>,
	'ref'
>;

/**
 * The choicemark (https://choicemark.org), filled with `currentColor`:
 * beside "Privacy Choices" links outside California, and on the dialog
 * trigger. It is decorative: the link's text or the trigger's label names it.
 */
export const ConsentPrivacyChoicesIcon: Component<
	ConsentPrivacyChoicesIconProps
> = (props) => (
	<svg
		aria-hidden="true"
		fill="currentColor"
		// Solid's types leave out `focusable`, which keeps old Edge from
		// putting the icon in the Tab order.
		ref={(node) => node.setAttribute('focusable', 'false')}
		viewBox={PRIVACY_CHOICES_ICON.viewBox}
		xmlns="http://www.w3.org/2000/svg"
		{...props}
	>
		<path d={PRIVACY_CHOICES_ICON.d} />
	</svg>
);
