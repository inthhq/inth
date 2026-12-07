import { Text } from 'nitro-ui-renderer';
import type { ReactNode } from 'react';

import type {
	ConsentTheme,
	ConsentThemeColors,
} from '../theme/create-consent-theme';
import type { ConsentActionLook } from '../theme/policy-appearance';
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
	/**
	 * A first-layer action's look, the stock one or the policy's, as the web
	 * and React Native draw it. Replaces `variant` when set.
	 */
	readonly look?: ConsentActionLook;
	readonly onPress: () => void;
	readonly theme: ConsentTheme;
	readonly variant?: NitroButtonVariant;
}

/** The fill, edge and label one {@link ConsentActionLook} draws with. */
const lookColors = (
	look: ConsentActionLook,
	colors: ConsentThemeColors
): { background: string; border: string | null; text: string } => {
	const accent = look.variant === 'primary';
	if (look.mode === 'filled') {
		return accent
			? { background: colors.primary, border: null, text: colors.primaryText }
			: { background: colors.text, border: null, text: colors.background };
	}
	if (look.mode === 'ghost') {
		return {
			background: 'transparent',
			border: null,
			text: accent ? colors.primary : colors.text,
		};
	}
	return accent
		? {
				background: colors.background,
				border: colors.primary,
				text: colors.primary,
			}
		: {
				background: colors.background,
				border: colors.border,
				text: colors.text,
			};
};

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
	look,
	theme,
	variant = 'secondary',
}: NitroButtonProps): ReactNode => {
	const isLink = look === undefined && variant === 'link';
	let background = buttonBackground(variant, colors);
	let border: string | null = variant === 'outline' ? colors.border : null;
	let textColor = colors.secondaryText;
	if (look !== undefined) {
		({ background, border, text: textColor } = lookColors(look, colors));
	} else if (variant === 'primary') {
		textColor = colors.primaryText;
	} else if (isLink) {
		textColor = colors.primary;
	}

	return (
		<NitroPressable
			disabled={disabled}
			layout={{
				alignItems: 'center',
				borderWidth: border === null ? 0 : 1,
				flex: isLink ? undefined : 1,
				justifyContent: 'center',
				minHeight: isLink ? 36 : 44,
				paddingHorizontal: isLink ? theme.spacing.xs : theme.spacing.md,
				paddingVertical: isLink ? theme.spacing.xs : theme.spacing.sm,
			}}
			onPress={onPress}
			style={{
				background,
				borderColor: border ?? colors.border,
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
