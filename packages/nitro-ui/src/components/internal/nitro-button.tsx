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
			? { background: colors.primary, border: null, text: colors.textOnPrimary }
			: { background: colors.text, border: null, text: colors.surface };
	}
	if (look.mode === 'ghost') {
		return {
			background: 'transparent',
			border: null,
			text: accent ? colors.primaryText : colors.text,
		};
	}
	return accent
		? {
				background: colors.surface,
				border: colors.primary,
				text: colors.primaryText,
			}
		: {
				background: colors.surface,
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
		return colors.surfaceHover;
	}
	if (variant === 'link') {
		return 'transparent';
	}
	return colors.surface;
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
	let textColor = colors.text;
	if (look !== undefined) {
		({ background, border, text: textColor } = lookColors(look, colors));
	} else if (variant === 'primary') {
		textColor = colors.textOnPrimary;
	} else if (isLink) {
		textColor = colors.primaryText;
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
				paddingHorizontal: isLink ? theme.spacing.sm : theme.spacing.md,
				paddingVertical: isLink ? theme.spacing.xs : theme.spacing.sm,
			}}
			onPress={onPress}
			style={{
				background,
				borderColor: border ?? colors.border,
				cornerRadius: theme.radius.md,
			}}
		>
			<Text
				color={textColor}
				fontSize={
					isLink ? theme.typography.fontSize.sm : theme.typography.fontSize.base
				}
				fontWeight="semibold"
			>
				{label}
			</Text>
		</NitroPressable>
	);
};
