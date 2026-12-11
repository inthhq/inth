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
import type { Envelope, EnvelopeControl } from '../protocol';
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
 * The link's words, or `null` when it does not show. The right that carries
 * the California privacy options icon names it with its own label; otherwise
 * a link without rights uses `settingsLink.label`. Settings with no right, switch, or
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
 * The choicemark (https://choicemark.org) in an 18 by 18 box. NitroUI draws no
 * SVG, so the web's path (`PRIVACY_CHOICES_ICON`, two 8-point polygons on a 24
 * grid) is laid out as the six bars whose union is that path: per half, one
 * upright bar and two arms turned 36.84 degrees.
 */
const CHOICEMARK_BARS = [
	{ height: 4.8, left: 2.25, rotate: 0, top: 6.6, width: 3.3 },
	{ height: 3.3, left: 2.71, rotate: -36.84, top: 4.68, width: 5.3 },
	{ height: 3.3, left: 2.71, rotate: 36.84, top: 10.02, width: 5.3 },
	{ height: 4.8, left: 12.45, rotate: 0, top: 6.6, width: 3.3 },
	{ height: 3.3, left: 9.99, rotate: 36.84, top: 4.68, width: 5.3 },
	{ height: 3.3, left: 9.99, rotate: -36.84, top: 10.02, width: 5.3 },
] as const;

/**
 * The choicemark, filled with `color`, the link's text color.
 *
 * @internal
 */
export const Choicemark = ({
	color,
}: {
	readonly color: string;
}): ReactNode => (
	<View layout={{ height: 18, width: 18 }}>
		{CHOICEMARK_BARS.map(({ rotate, ...frame }) => (
			<View
				key={`${frame.left}-${frame.top}`}
				layout={{ position: 'absolute', ...frame }}
				style={{ background: color, rotate }}
			/>
		))}
	</View>
);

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
 * Render the Privacy Choices link as a settings row: the CPPA opt-out badge
 * after the title where a right asks for California's icon, and the
 * choicemark, in the title's color, before it everywhere else. Put it in the app's
 * settings list. It renders nothing without an active policies session, or
 * when the settings hold no choice.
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
	const optOutIcon = privacyChoicesLinkOptOutIcon(envelope);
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
			{optOutIcon ? null : <Choicemark color={colors.text} />}
			<View layout={{ flexShrink: 1 }}>
				<Text
					color={colors.text}
					fontSize={theme.typography.fontSize.base}
					fontWeight="semibold"
				>
					{label}
				</Text>
			</View>
			{optOutIcon ? <CppaOptOutPill /> : null}
		</NitroPressable>
	);
};
