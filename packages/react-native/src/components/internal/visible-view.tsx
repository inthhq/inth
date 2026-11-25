/**
 * A view that runs something once it is half on screen for a frame, inside
 * whatever scroll container and surface show it (see `use-visible-once`).
 */

import type { ReactNode } from 'react';
import { View } from 'react-native';
import type { StyleProp, ViewStyle } from 'react-native';

import { useVisibleOnce } from './use-visible-once';

/** Props for {@link VisibleView}. */
export interface VisibleViewProps {
	readonly children: ReactNode;
	/** What to run, or `null` to wait. */
	readonly onVisible: (() => void) | null;
	/** What the view shows; a change measures again. */
	readonly visibleKey: string;
	readonly style?: StyleProp<ViewStyle>;
	readonly testID?: string;
}

/**
 * Wrap one notice-bearing item (a link, an objection row) so it counts as
 * delivered by its own visibility, not its neighbours'.
 *
 * @param props - View props.
 * @returns The measured view.
 */
export const VisibleView = ({
	children,
	onVisible,
	style,
	testID,
	visibleKey,
}: VisibleViewProps): ReactNode => {
	const [ref, handleLayout] = useVisibleOnce(onVisible, visibleKey);
	return (
		<View
			collapsable={false}
			onLayout={handleLayout}
			ref={ref}
			style={style}
			testID={testID}
		>
			{children}
		</View>
	);
};
