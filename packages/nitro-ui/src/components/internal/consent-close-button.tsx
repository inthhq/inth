/**
 * Icon-only close control (`×`) drawn from two crossed bars in a 28pt box
 * inside a 44pt tap target, matching React Native's `ConsentCloseButton` and
 * the web's 16pt lucide `x` at stroke-width 2.
 */

import { View } from 'nitro-ui-renderer';
import type { ViewProps } from 'nitro-ui-renderer';
import type { ReactNode } from 'react';

import type {
	ConsentTheme,
	ConsentThemeColors,
} from '../theme/create-consent-theme';
import { NitroPressable } from './nitro-pressable';

/** Drawn geometry matching React Native's `closeButton` and `closeGlyph` parts. */
export const CLOSE_BUTTON_GEOMETRY = {
	barLength: 16,
	barThickness: 2,
	box: 28,
	tapTarget: 44,
} as const;

const BAR_LEFT =
	(CLOSE_BUTTON_GEOMETRY.box - CLOSE_BUTTON_GEOMETRY.barLength) / 2;
const BAR_TOP =
	(CLOSE_BUTTON_GEOMETRY.box - CLOSE_BUTTON_GEOMETRY.barThickness) / 2;

const BAR_ANGLES = [45, -45] as const;

export interface ConsentCloseButtonProps {
	readonly colors: ConsentThemeColors;
	readonly disabled?: boolean;
	readonly layout?: ViewProps['layout'];
	readonly onPress: () => void;
	readonly theme: ConsentTheme;
}

export const ConsentCloseButton = ({
	colors,
	disabled = false,
	layout,
	onPress,
	theme,
}: ConsentCloseButtonProps): ReactNode => (
	<NitroPressable
		disabled={disabled}
		layout={{
			alignItems: 'center',
			justifyContent: 'center',
			minHeight: CLOSE_BUTTON_GEOMETRY.tapTarget,
			minWidth: CLOSE_BUTTON_GEOMETRY.tapTarget,
			...layout,
		}}
		onPress={onPress}
	>
		<View
			layout={{
				alignItems: 'center',
				height: CLOSE_BUTTON_GEOMETRY.box,
				justifyContent: 'center',
				width: CLOSE_BUTTON_GEOMETRY.box,
			}}
			style={{
				cornerRadius: theme.radius.md,
			}}
		>
			{BAR_ANGLES.map((rotate) => (
				<View
					key={rotate}
					layout={{
						height: CLOSE_BUTTON_GEOMETRY.barThickness,
						left: BAR_LEFT,
						position: 'absolute',
						top: BAR_TOP,
						width: CLOSE_BUTTON_GEOMETRY.barLength,
					}}
					style={{
						background: colors.textMuted,
						cornerRadius: CLOSE_BUTTON_GEOMETRY.barThickness / 2,
						rotate,
					}}
				/>
			))}
		</View>
	</NitroPressable>
);
