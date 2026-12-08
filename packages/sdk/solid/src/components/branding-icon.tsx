import type { KernelBranding } from '@inth/sdk/engine';
import { BRAND_MARKS, resolveBrandMark } from '@inth/sdk/ui/utils';
import type { BrandMark } from '@inth/sdk/ui/utils';
import type { JSX } from '@solidjs/web';
import { For, omit } from 'solid-js';
import type { Component } from 'solid-js';

/** Props for {@link ConsentBrandingIcon}. */
export interface ConsentBrandingIconProps extends JSX.SvgSVGAttributes<SVGSVGElement> {
	/** The branding the backend sent; picks the mark. */
	branding?: KernelBranding | null;
	/** The mark to draw. It wins over `branding`. */
	mark?: BrandMark;
}

/**
 * A brand mark, decorative and filled with `currentColor`: on the
 * "Consent by" tag and on the dialog trigger.
 *
 * @example
 * ```tsx
 * <ConsentBrandingIcon branding={branding()} width="16" />
 * ```
 */
export const ConsentBrandingIcon: Component<ConsentBrandingIconProps> = (
	props
) => {
	const glyph = () =>
		BRAND_MARKS[props.mark ?? resolveBrandMark(props.branding)];
	const rest = omit(props, 'branding', 'mark');

	return (
		<svg
			xmlns="http://www.w3.org/2000/svg"
			viewBox={glyph().viewBox}
			fill="none"
			aria-hidden="true"
			{...rest}
		>
			<For each={glyph().paths}>
				{(path) => (
					<path
						fill="currentColor"
						fill-rule={path.evenOdd ? 'evenodd' : undefined}
						clip-rule={path.evenOdd ? 'evenodd' : undefined}
						d={path.d}
					/>
				)}
			</For>
		</svg>
	);
};
