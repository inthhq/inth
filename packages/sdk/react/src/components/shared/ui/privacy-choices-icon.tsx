import { PRIVACY_CHOICES_ICON } from '@inth/sdk/ui/utils/privacy-choices-icon';
import type { SVGProps } from 'react';

/**
 * The choicemark (https://choicemark.org), filled with `currentColor`:
 * beside "Privacy Choices" links outside California, and on the dialog
 * trigger. Decorative next to visible text (`aria-hidden="true"`).
 *
 * @internal
 */
export const PrivacyChoicesIcon = (props: SVGProps<SVGSVGElement>) => (
	<svg
		aria-hidden="true"
		fill="currentColor"
		focusable="false"
		viewBox={PRIVACY_CHOICES_ICON.viewBox}
		xmlns="http://www.w3.org/2000/svg"
		{...props}
	>
		<path d={PRIVACY_CHOICES_ICON.d} />
	</svg>
);
