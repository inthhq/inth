/**
 * The "Consent by" tag on the consent banner, crediting Inth.
 *
 * The Inth backend's `branding` decides whether it shows, as the React Native
 * components and the native screens do: `none` hides it, and every other
 * value, `c15t` included, or none yet, shows Inth. The mobile SDKs draw no
 * c15t mark. Nothing the app sets changes it.
 *
 * It is a pill of its own, floating 8 above the card. NitroUI draws no SVG, so
 * the brand is its wordmark alone.
 */

import { Text } from 'nitro-ui-renderer';
import type { ReactNode } from 'react';

import type { ConsentSnapshot } from '../../protocol';
import type {
	ConsentTheme,
	ConsentThemeColors,
} from '../theme/create-consent-theme';
import { NitroPressable } from './nitro-pressable';

/** Where the tab credits, and where a press goes. */
export const resolveBrandingTag = (
	branding: ConsentSnapshot['branding']
): { readonly brand: string; readonly href: string } | null => {
	if (branding === 'none') {
		return null;
	}
	// No `?ref=` as on the web: an app has no hostname to attribute the visit to.
	return { brand: 'Inth', href: 'https://inth.com' };
};

export interface ConsentBrandingTagProps {
	readonly branding: ConsentSnapshot['branding'];
	readonly colors: ConsentThemeColors;
	/** "Consent by", already in the subject's language. */
	readonly label: string;
	readonly onOpenUrl: ((url: string) => void) | undefined;
	readonly theme: ConsentTheme;
}

export const ConsentBrandingTag = ({
	branding,
	colors,
	label,
	onOpenUrl,
	theme,
}: ConsentBrandingTagProps): ReactNode => {
	const tag = resolveBrandingTag(branding);
	if (tag === null) {
		return null;
	}
	return (
		<NitroPressable
			layout={{
				alignItems: 'center',
				alignSelf: 'flex-end',
				borderWidth: 1,
				flexDirection: 'row',
				gap: theme.spacing.xs,
				// Floats 8 above the card or the page's footer at its end side,
				// flush with the card's edge, as the native screens place it.
				marginBottom: theme.spacing.sm,
				paddingHorizontal: theme.spacing.sm,
				paddingVertical: theme.spacing.xs,
			}}
			onPress={() => {
				onOpenUrl?.(tag.href);
			}}
			style={{
				background: colors.surface,
				borderColor: colors.border,
				// `--inth-radius-nested`: the tag's own corner, whatever the card's.
				cornerRadius: 8,
			}}
		>
			<Text
				color={colors.textMuted}
				fontSize={theme.typography.fontSize.sm}
			>
				{label}
			</Text>
			<Text
				color={colors.text}
				fontSize={theme.typography.fontSize.sm}
				fontWeight="semibold"
			>
				{tag.brand}
			</Text>
		</NitroPressable>
	);
};
