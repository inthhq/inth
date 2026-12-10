/**
 * Consent category switch matching React Native's `ConsentSwitch` and the web
 * small switch (`28×16` track, `2` padding, `10` thumb with a `4` inner hole,
 * `8` disabled thumb on a `0.4`-opacity track), wrapped in a `44×44` tap box
 * because `nitro-ui-renderer` has no `hitSlop`.
 *
 * In RTL locales the thumb travels from inline-start (right) to inline-end
 * (left), matching web and native switch semantics.
 */

import { View } from 'nitro-ui-renderer';
import type { ReactNode } from 'react';

import type { ConsentThemeColors } from '../theme/create-consent-theme';
import { NitroPressable } from './nitro-pressable';
import type { TextDirection } from './text-direction';

/** Drawn geometry matching React Native's `CONSENT_SWITCH_GEOMETRY`. */
export const NITRO_SWITCH_GEOMETRY = {
	height: 16,
	padding: 2,
	tapTarget: 44,
	thumb: 10,
	thumbDisabled: 8,
	thumbHole: 4,
	width: 28,
} as const;

export interface NitroSwitchProps {
	readonly colors: ConsentThemeColors;
	/** Writing direction for thumb travel; `'rtl'` moves a checked thumb toward the left (inline-end). */
	readonly direction?: TextDirection;
	readonly disabled?: boolean;
	readonly onValueChange: (next: boolean) => void;
	readonly value: boolean;
}

export const NitroSwitch = ({
	colors,
	direction = 'ltr',
	disabled = false,
	onValueChange,
	value,
}: NitroSwitchProps): ReactNode => {
	const trackColor = value ? colors.switchTrackActive : colors.switchTrackOff;
	const thumbSize = disabled
		? NITRO_SWITCH_GEOMETRY.thumbDisabled
		: NITRO_SWITCH_GEOMETRY.thumb;
	const thumbAtRight = direction === 'rtl' ? !value : value;

	return (
		<NitroPressable
			disabled={disabled}
			layout={{
				alignItems: 'center',
				flexShrink: 0,
				justifyContent: 'center',
				minHeight: NITRO_SWITCH_GEOMETRY.tapTarget,
				minWidth: NITRO_SWITCH_GEOMETRY.tapTarget,
			}}
			onPress={() => {
				onValueChange(!value);
			}}
			style={disabled ? { opacity: 1 } : undefined}
		>
			<View
				layout={{
					alignItems: thumbAtRight ? 'flex-end' : 'flex-start',
					height: NITRO_SWITCH_GEOMETRY.height,
					justifyContent: 'center',
					padding: NITRO_SWITCH_GEOMETRY.padding,
					width: NITRO_SWITCH_GEOMETRY.width,
				}}
				style={{
					background: trackColor,
					cornerRadius: NITRO_SWITCH_GEOMETRY.height / 2,
					opacity: disabled ? 0.4 : 1,
				}}
			>
				<View
					layout={{
						alignItems: 'center',
						height: thumbSize,
						justifyContent: 'center',
						width: thumbSize,
					}}
					style={{
						background: disabled ? colors.surfaceHover : colors.switchThumb,
						boxShadow: disabled
							? undefined
							: [
									{
										color: colors.border,
										offsetX: 0,
										offsetY: 0,
										spreadDistance: 1,
									},
								],
						cornerRadius: thumbSize / 2,
					}}
				>
					<View
						layout={{
							height: NITRO_SWITCH_GEOMETRY.thumbHole,
							width: NITRO_SWITCH_GEOMETRY.thumbHole,
						}}
						style={{
							background: trackColor,
							cornerRadius: NITRO_SWITCH_GEOMETRY.thumbHole / 2,
						}}
					/>
				</View>
			</View>
		</NitroPressable>
	);
};
