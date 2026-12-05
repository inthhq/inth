import { Text } from 'nitro-ui-renderer';
import type { ReactNode } from 'react';

import type {
	ConsentTheme,
	ConsentThemeColors,
} from '../theme/create-consent-theme';
import { NitroPressable } from './nitro-pressable';

export type NitroButtonVariant = 'primary' | 'secondary' | 'outline' | 'link';

/**
 * The one look Reject all and Accept all share on every surface. Neither may be
 * louder than the other: the web renders both neutral, and so do the native UIs.
 */
export const DECISION_VARIANT: NitroButtonVariant = 'outline';

export interface NitroButtonProps {
	readonly colors: ConsentThemeColors;
	readonly disabled?: boolean;
	readonly label: string;
	readonly onPress: () => void;
	readonly theme: ConsentTheme;
	readonly variant?: NitroButtonVariant;
}

const buttonBackground = (
	variant: NitroButtonVariant,
	colors: ConsentThemeColors
): string => {
	if (variant === 'primary') {
		return colors.primary;
	}
	if (variant === 'secondary') {
		return colors.secondary;
	}
	if (variant === 'link') {
		return 'transparent';
	}
	return colors.background;
};

export const NitroButton = ({
	colors,
	disabled = false,
	label,
	onPress,
	theme,
	variant = 'secondary',
}: NitroButtonProps): ReactNode => {
	const background = buttonBackground(variant, colors);
	const isLink = variant === 'link';
	let textColor = colors.secondaryText;
	if (variant === 'primary') {
		textColor = colors.primaryText;
	} else if (isLink) {
		textColor = colors.primary;
	}

	return (
		<NitroPressable
			disabled={disabled}
			layout={{
				alignItems: 'center',
				borderWidth: variant === 'outline' ? 1 : 0,
				flex: isLink ? undefined : 1,
				justifyContent: 'center',
				minHeight: isLink ? 36 : 44,
				paddingHorizontal: isLink ? theme.spacing.xs : theme.spacing.md,
				paddingVertical: isLink ? theme.spacing.xs : theme.spacing.sm,
			}}
			onPress={onPress}
			style={{
				background,
				borderColor: colors.border,
				cornerRadius: theme.radius.sm,
			}}
		>
			<Text
				color={textColor}
				fontSize={
					isLink ? theme.typography.captionSize : theme.typography.bodySize
				}
				fontWeight="semibold"
			>
				{label}
			</Text>
		</NitroPressable>
	);
};
