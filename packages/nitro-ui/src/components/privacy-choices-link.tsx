/**
 * The "Your Privacy Choices" link an app puts in its own settings or footer,
 * rendered with `nitro-ui-renderer`. The policies session decides whether it
 * shows and what it says.
 */

import { Text, View } from 'nitro-ui-renderer';
import type { ReactNode } from 'react';

import {
	useActiveConsentSession,
	useEnvelope,
	useSessionText,
} from '../hooks/use-consent-session';
import { isProduction } from '../native/create-consent-client';
import { hasSessionScreens, presentPreferences } from '../native/presenter';
import type { Envelope } from '../protocol';
import { controlLabel, uiText } from '../session/session-text';
import type { SessionText } from '../session/session-text';
import { NitroPressable } from './internal/nitro-pressable';
import {
	defaultConsentTheme,
	useConsentThemeColors,
} from './theme/create-consent-theme';
import type { ConsentTheme } from './theme/create-consent-theme';

/** Props for {@link PrivacyChoicesLink}. */
export interface PrivacyChoicesLinkProps {
	/**
	 * Open the app's privacy settings, such as a `ConsentDialog` or
	 * `ConsentPreferences` it controls. Without it the link opens the session's
	 * settings on the native screens the provider connected. With
	 * `autoPresent={false}`, or a build without the stock native screens, none
	 * are connected, so pass it.
	 */
	readonly onPress?: () => void;
	/** Theme to render with, instead of the platform scheme. */
	readonly theme?: ConsentTheme;
}

/**
 * The link's words, or `null` when it does not show. The right that carries
 * the California privacy options icon names it with its own label; otherwise
 * the pack's `link.privacy-choices` does. Settings with no right, switch, or
 * decision hide it.
 *
 * @param envelope - The session's envelope.
 * @param text - Its wording.
 * @returns The label, or `null`.
 * @internal
 */
export const privacyChoicesLinkLabel = function privacyChoicesLinkLabel(
	envelope: Envelope | null,
	text: SessionText | null
): string | null {
	if (envelope === null) {
		return null;
	}
	const settings = envelope.controls.filter(
		(control) => control.layer === 'settings'
	);
	const rights = envelope.controls.filter(
		(control) => control.kind === 'right-link'
	);
	if (settings.length === 0 && rights.length === 0) {
		return null;
	}
	const marked = rights.find(
		(control) => control.icon === 'ca-privacy-options'
	);
	const label =
		marked === undefined
			? uiText(text, 'link.privacy-choices')
			: controlLabel(text, marked);
	return label === '' ? null : label;
};

/** Official California CCPA opt-out blue and white pill built on `nitro-ui-renderer`. */
const CPPA_BLUE = '#0066FF';
const CPPA_WHITE = '#FFFFFF';

const CppaOptOutPill = (): ReactNode => (
	<View
		layout={{
			alignItems: 'center',
			borderWidth: 1.5,
			flexDirection: 'row',
			height: 16,
			width: 32,
		}}
		style={{
			background: CPPA_WHITE,
			borderColor: CPPA_BLUE,
			cornerRadius: 8,
		}}
	>
		<View
			layout={{
				alignItems: 'center',
				flex: 1,
				height: 13,
				justifyContent: 'center',
			}}
			style={{ background: CPPA_WHITE }}
		>
			<Text
				color={CPPA_BLUE}
				fontSize={9}
				fontWeight="bold"
			>
				✓
			</Text>
		</View>
		<View
			layout={{
				alignItems: 'center',
				flex: 1,
				height: 13,
				justifyContent: 'center',
			}}
			style={{ background: CPPA_BLUE }}
		>
			<Text
				color={CPPA_WHITE}
				fontSize={9}
				fontWeight="bold"
			>
				×
			</Text>
		</View>
	</View>
);

/**
 * Render the Privacy Choices link as a settings row with the CPPA opt-out
 * badge after its title. Put it in the app's settings list. It renders nothing
 * without an active policies session, or when the settings hold no choice.
 *
 * @example
 * ```tsx
 * <PrivacyChoicesLink onPress={() => setPreferencesOpen(true)} />
 * ```
 *
 * @param props - Link props.
 * @returns The link, or nothing.
 */
export const PrivacyChoicesLink = ({
	onPress,
	theme = defaultConsentTheme,
}: PrivacyChoicesLinkProps): ReactNode => {
	const session = useActiveConsentSession();
	const envelope = useEnvelope();
	const text = useSessionText();
	const colors = useConsentThemeColors(theme);
	const label =
		session === null ? null : privacyChoicesLinkLabel(envelope, text);
	if (label === null) {
		return null;
	}
	const open =
		onPress ??
		(async () => {
			if (!hasSessionScreens()) {
				if (!isProduction()) {
					console.warn(
						'PrivacyChoicesLink: no native consent screens are connected (autoPresent={false}, or a build without them), so a tap opens nothing. Pass onPress to open your own settings.'
					);
				}
				return;
			}
			try {
				await presentPreferences(session?.view?.legalLinks.privacyPolicy);
			} catch {
				// A build without the stock native screens has nothing to open.
			}
		});
	return (
		<NitroPressable
			layout={{
				alignItems: 'center',
				flexDirection: 'row',
				gap: theme.spacing.xs,
				minHeight: 44,
			}}
			onPress={() => {
				void open();
			}}
		>
			<View layout={{ flexShrink: 1 }}>
				<Text
					color={colors.text}
					fontSize={theme.typography.fontSize.base}
					fontWeight="semibold"
				>
					{label}
				</Text>
			</View>
			<CppaOptOutPill />
		</NitroPressable>
	);
};
