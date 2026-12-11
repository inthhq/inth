/**
 * The "Your Privacy Choices" link an app puts in its own settings or footer,
 * as the web's `PrivacyChoicesLink`, SwiftUI's `PrivacyChoicesLink()` and
 * Compose's (#278) do: the policy session decides whether it shows and what it
 * says.
 */

import type { ReactNode } from 'react';
import { Image, PixelRatio, Pressable, StyleSheet, Text } from 'react-native';
import type { ViewStyle } from 'react-native';

import {
	useActiveConsentSession,
	useEnvelope,
	useSessionText,
} from '../hooks/use-consent-session';
import { isProduction } from '../native/create-consent-client';
import { hasSessionScreens, presentPreferences } from '../native/presenter';
import type { Envelope, EnvelopeControl } from '../protocol';
import { controlLabel, uiText } from '../session/session-text';
import type { SessionText } from '../session/session-text';
import { OPT_OUT_ICON_SIZE, selectOptOutIcon } from './internal/opt-out-icon';
import {
	PRIVACY_CHOICES_ICON_SIZE,
	selectPrivacyChoicesIcon,
} from './internal/privacy-choices-icon';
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

/** A right link that asks for California's opt-out icon. */
const caMarked = (control: EnvelopeControl): boolean =>
	control.kind === 'right-link' && control.icon === 'ca-privacy-options';

/**
 * Whether the link carries California's opt-out icon: a right asks for it.
 * Otherwise it carries the choicemark, as the web's link does.
 *
 * @param envelope - The session's envelope.
 * @returns `true` for the CPPA icon, `false` for the choicemark.
 * @internal
 */
export const privacyChoicesLinkOptOutIcon =
	function privacyChoicesLinkOptOutIcon(envelope: Envelope | null): boolean {
		return envelope?.controls.some(caMarked) ?? false;
	};

/**
 * The link's words, or `null` when it does not show: the web's
 * `sessionPrivacyChoicesLink`. The right that carries the California privacy
 * options icon names it with its own label (web `persistentLinkLabelOf` is
 * `labelOf`); otherwise a link without rights uses `settingsLink.label`. Settings with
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
	const marked = rights.find(caMarked);
	const label =
		marked === undefined
			? uiText(
					text,
					rights.length ? 'link.privacy-choices' : 'settingsLink.label'
				)
			: controlLabel(text, marked);
	return label === '' ? null : label;
};

/**
 * A row of the app's settings list: full width, at least 44 tall, the title
 * with its icon (mirrored in a right-to-left layout), the whole row
 * pressable, as the SwiftUI and Compose rows.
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
 * Render the Privacy Choices link as a settings row: California's opt-out
 * icon after the title where a right asks for it, and the choicemark
 * (https://choicemark.org), in the title's color, before it everywhere else.
 * Put it in the app's settings list. It renders nothing without a policy
 * session, or when the settings would hold no choice.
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
	const optOutIcon = privacyChoicesLinkOptOutIcon(envelope);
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
			{/* Icons are decorative beside the visible title, so a reader hears
			the title alone. */}
			{optOutIcon ? null : (
				<Image
					accessible={false}
					importantForAccessibility="no"
					source={{ uri: selectPrivacyChoicesIcon(PixelRatio.get()) }}
					style={[
						PRIVACY_CHOICES_ICON_SIZE,
						{ tintColor: StyleSheet.flatten(parts.rowTitle)?.color },
					]}
					testID="inth.privacy-choices-link.choicemark"
				/>
			)}
			<Text style={[parts.rowTitle, TITLE_SHRINKS]}>{label}</Text>
			{optOutIcon ? (
				<Image
					accessible={false}
					importantForAccessibility="no"
					source={{ uri: selectOptOutIcon(PixelRatio.get()) }}
					style={OPT_OUT_ICON_SIZE}
					testID="inth.privacy-choices-link.icon"
				/>
			) : null}
		</Pressable>
	);
};
