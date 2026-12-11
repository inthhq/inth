import { CPPA_OPT_OUT_ICON } from '@inth/sdk/ui/utils/opt-out-icon';
import type { JSX } from '@solidjs/web';
import { For } from 'solid-js';
import type { Component } from 'solid-js';

/** Props for {@link ConsentOptOutIcon}. */
export interface ConsentOptOutIconProps {
	/** A class for the `svg`. */
	class?: JSX.ClassValue;
	/**
	 * Give the icon its own size, 14px tall at the glyph's ratio. A page
	 * whose stylesheet never sizes it would otherwise let it fill the line;
	 * a sizing rule, where one loads, still wins.
	 *
	 * @defaultValue true
	 */
	sized?: boolean;
	/** Inline styles for the `svg`. */
	style?: JSX.CSSProperties;
}

const ICON_HEIGHT = 14;
const [, , BOX_WIDTH = ICON_HEIGHT, BOX_HEIGHT = ICON_HEIGHT] =
	CPPA_OPT_OUT_ICON.viewBox.split(' ').map(Number);
const ICON_WIDTH = Math.round((ICON_HEIGHT * BOX_WIDTH) / BOX_HEIGHT);

/**
 * The California opt-out icon shown beside a "Privacy Choices" link. It is
 * decorative: the link's text names it.
 */
export const ConsentOptOutIcon: Component<ConsentOptOutIconProps> = (props) => {
	const sized = () => props.sized ?? true;

	return (
		<svg
			aria-hidden="true"
			class={props.class}
			style={props.style}
			// Solid's types leave out `focusable`, which keeps old Edge from
			// putting the icon in the Tab order.
			ref={(node) => node.setAttribute('focusable', 'false')}
			width={sized() ? ICON_WIDTH : undefined}
			height={sized() ? ICON_HEIGHT : undefined}
			viewBox={CPPA_OPT_OUT_ICON.viewBox}
			xmlns="http://www.w3.org/2000/svg"
		>
			<For each={CPPA_OPT_OUT_ICON.paths}>
				{(path) => (
					<path
						clip-rule={path.evenOdd ? 'evenodd' : undefined}
						d={path.d}
						fill={path.fill}
						fill-rule={path.evenOdd ? 'evenodd' : undefined}
					/>
				)}
			</For>
		</svg>
	);
};
