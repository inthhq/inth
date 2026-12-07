/**
 * The "Your Privacy Choices" link an app puts in its own settings or footer,
 * as the web's `PrivacyChoicesLink`, SwiftUI's `PrivacyChoicesLink()` and
 * Compose's (#278) do: the policy session decides whether it shows and what it
 * says.
 */

import type { ReactNode } from 'react';
import { Image, PixelRatio, Pressable, Text } from 'react-native';
import type { ViewStyle } from 'react-native';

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
import { OPT_OUT_ICON_SIZE, selectOptOutIcon } from './internal/opt-out-icon';
import type { ConsentPartStyles } from './theme/consent-theme-parts';
import type { ConsentTheme } from './theme/create-consent-theme';
import { useConsentStyles } from './theme/use-consent-styles';

/** Props for {@link PrivacyChoicesLink}. */
export interface PrivacyChoicesLinkProps {
	/**
	 * Open the app's privacy settings, such as a `ConsentPreferences` it
	 * controls. Without it the link opens the session's settings on the
	 * native screens the provider connected. With `autoPresent={false}`, or a
	 * build without the stock native screens, none are connected, so pass it.
	 */
	readonly onPress?: () => void;
	/** Per-part style overrides. */
	readonly styles?: ConsentPartStyles;
	/** Theme to render with, instead of the platform scheme. */
	readonly theme?: ConsentTheme;
}

/**
 * The link's words, or `null` when it does not show: the web's
 * `sessionPrivacyChoicesLink`. The right that carries the California privacy
 * options icon names it with its own label (web `persistentLinkLabelOf` is
 * `labelOf`); otherwise the pack's `link.privacy-choices` does. Settings with
 * no right, switch or decision hide it.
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

/**
 * A row of the app's settings list: full width, at least 44 tall, the title
 * at its start and the CPPA icon after it (mirrored in a right-to-left
 * layout), the whole row pressable, as the SwiftUI and Compose rows.
 */
const ROW: ViewStyle = {
	alignItems: 'center',
	alignSelf: 'stretch',
	flexDirection: 'row',
	gap: 8,
	minHeight: 44,
};

/** The title gives way to the icon on a narrow row rather than pushing it off. */
const TITLE_SHRINKS = { flexShrink: 1 } as const;

/**
 * Render the Privacy Choices link as a settings row, with the CPPA opt-out
 * icon after its title. Put it in the app's settings list. It renders nothing
 * without a policy session, or when the settings would hold no choice.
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
	styles,
	theme,
}: PrivacyChoicesLinkProps): ReactNode => {
	const session = useActiveConsentSession();
	const envelope = useEnvelope();
	const text = useSessionText();
	const { parts } = useConsentStyles({ styles, theme });
	const label =
		session === null ? null : privacyChoicesLinkLabel(envelope, text);
	if (label === null) {
		return null;
	}
	const open =
		onPress ??
		(async () => {
			// The session's settings on the native screens. Without them, as with
			// autoPresent={false}, the native settings would be another consent
			// engine's, so nothing opens and the app is told to pass onPress.
			if (!hasSessionScreens()) {
				if (!isProduction()) {
					console.warn(
						'PrivacyChoicesLink: no native consent screens are connected (autoPresent={false}, or a build without them), so a tap opens nothing. Pass onPress to open your own settings.'
					);
				}
				return;
			}
			try {
				await presentPreferences(session?.view?.legalLinks.privacyPolicy ?? '');
			} catch {
				// A build without the stock native screens has nothing to open.
			}
		});
	return (
		<Pressable
			accessibilityLabel={label}
			accessibilityRole="button"
			onPress={() => {
				void open();
			}}
			style={ROW}
			testID="privacy-choices-link"
		>
			<Text style={[parts.rowTitle, TITLE_SHRINKS]}>{label}</Text>
			{/* Decorative beside the visible title, so a reader hears the title alone. */}
			<Image
				accessible={false}
				importantForAccessibility="no"
				source={{ uri: selectOptOutIcon(PixelRatio.get()) }}
				style={OPT_OUT_ICON_SIZE}
				testID="inth.privacy-choices-link.icon"
			/>
		</Pressable>
	);
};
