import type { Component } from 'solid-js';

/** Props for {@link ChevronRightIcon}. */
export interface ChevronRightIconProps {
	/** The `svg`'s `width` attribute. */
	width?: string;
	/** The `svg`'s `height` attribute. */
	height?: string;
	/** Point the chevron down instead of right. */
	expanded?: boolean;
}

/** A chevron drawn in `currentColor`, pointing right, or down when expanded. */
export const ChevronRightIcon: Component<ChevronRightIconProps> = (props) => (
	<svg
		width={props.width}
		height={props.height}
		viewBox="0 0 24 24"
		fill="none"
		stroke="currentColor"
		stroke-width="2"
	>
		<path d={props.expanded ? 'M19 9l-7 7-7-7' : 'M9 5l7 7-7 7'} />
	</svg>
);
