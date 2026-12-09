import { View } from 'nitro-ui-renderer';
import type { ReactNode } from 'react';

import type { ConsentThemeColors } from '../theme/create-consent-theme';
import { NitroPressable } from './nitro-pressable';

export interface NitroSwitchProps {
	readonly colors: ConsentThemeColors;
	readonly disabled?: boolean;
	readonly onValueChange: (next: boolean) => void;
	readonly value: boolean;
}

export const NitroSwitch = ({
	colors,
	disabled = false,
	onValueChange,
	value,
}: NitroSwitchProps): ReactNode => (
	<NitroPressable
		disabled={disabled}
		layout={{
			alignItems: value ? 'flex-end' : 'flex-start',
			height: 30,
			justifyContent: 'center',
			padding: 3,
			width: 52,
		}}
		onPress={() => {
			onValueChange(!value);
		}}
		style={{
			background: value ? colors.switchTrackActive : colors.switchTrackOff,
			cornerRadius: 15,
		}}
	>
		<View
			layout={{ height: 24, width: 24 }}
			style={{
				background: colors.switchThumb,
				cornerRadius: 12,
			}}
		/>
	</NitroPressable>
);
