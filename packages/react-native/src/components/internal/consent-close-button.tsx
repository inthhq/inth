/**
 * The icon-only × a consent surface draws in its top trailing corner: the
 * IAB drawer's close control, and a contract-2 first layer's Close when the
 * site's presentation offers it.
 *
 * Two bars of the part's own colour, crossed through their middle, which is
 * what the web's 16pt lucide `x` at stroke-width 2 draws. The box is 28 and
 * the 44 a fingertip needs comes from the hit area, so the header keeps the
 * height the web header measures. It has no text: its name is the label it
 * is given, which a contract-2 surface takes from the pack.
 */

import type { ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import type { ViewStyle } from 'react-native';

import type { ConsentResolvedParts } from '../theme/consent-theme-parts';

/** One bar of the cross, laid over the other in the box's centre. */
const GLYPH_BAR: ViewStyle = { position: 'absolute' };

/** Props for {@link ConsentCloseButton}. */
export interface ConsentCloseButtonProps {
	/** Its accessible name; the control shows no text. */
	readonly label: string;
	readonly onPress: () => void;
	readonly parts: ConsentResolvedParts;
	readonly disabled?: boolean;
	readonly testID?: string;
}

/**
 * Render the ×.
 *
 * @param props - Button props.
 * @returns The control.
 */
export const ConsentCloseButton = ({
	disabled = false,
	label,
	onPress,
	parts,
	testID,
}: ConsentCloseButtonProps): ReactNode => (
	<Pressable
		accessibilityLabel={label}
		accessibilityRole="button"
		accessibilityState={disabled ? { disabled } : undefined}
		disabled={disabled ? true : undefined}
		hitSlop={{ bottom: 8, left: 8, right: 8, top: 8 }}
		onPress={onPress}
		style={parts.closeButton}
		testID={testID}
	>
		<View
			style={[
				parts.closeGlyph,
				GLYPH_BAR,
				{ transform: [{ rotate: '45deg' }] },
			]}
		/>
		<View
			style={[
				parts.closeGlyph,
				GLYPH_BAR,
				{ transform: [{ rotate: '-45deg' }] },
			]}
		/>
	</Pressable>
);
