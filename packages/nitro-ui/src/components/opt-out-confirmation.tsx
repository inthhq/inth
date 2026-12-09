/**
 * The opt-out confirmation shown once an opt-out is honored, built on
 * `nitro-ui-renderer`. Displays the policy's link label as its title, the
 * status, the receipt sentence, Recorded and Reference, then Done and Manage
 * preferences.
 *
 * `useOptOut()` opens it. `ConsentBanner` mounts one automatically; an app
 * without `ConsentBanner` can mount `<OptOutConfirmation />` directly.
 */

import { Text, View } from 'nitro-ui-renderer';
import type { ReactNode } from 'react';

import { useConsentSafeArea } from '../hooks/use-consent-safe-area';
import { useConsentSelector } from '../hooks/use-consent-selector';
import { useEnvelope, useSessionText } from '../hooks/use-consent-session';
import {
	useOptOutConfirmationHost,
	useOptOutState,
} from '../hooks/use-opt-out';
import type { ConsentSnapshot, OptOutState } from '../protocol';
import { NitroButton } from './internal/nitro-button';
import { useAnnounceOnOpen } from './internal/use-announce-on-open';
import { privacyChoicesLinkLabel } from './privacy-choices-link';
import {
	defaultConsentTheme,
	useConsentThemeColors,
} from './theme/create-consent-theme';
import type { ConsentTheme } from './theme/create-consent-theme';

/** The confirmation's words, with English fallbacks. */
interface OptOutCopy {
	readonly done: string;
	readonly preferences: string;
	readonly receiptAccount: string;
	readonly receiptAccountWithRights: string;
	readonly receiptBrowser: string;
	readonly receiptBrowserWithRights: string;
	readonly recordedLabel: string;
	readonly referenceLabel: string;
	readonly rightsAll: string;
	readonly rightsSaleAndShare: string;
	readonly rightsSaleAndTargetedAds: string;
	readonly statusRequest: string;
	readonly statusSignal: string;
	readonly title: string;
}

const ENGLISH: OptOutCopy = {
	done: 'Done',
	preferences: 'Manage preferences',
	receiptAccount: "You're opted out on this browser and your account.",
	receiptAccountWithRights:
		"You're opted out of {rights} on this browser and your account.",
	receiptBrowser: "You're opted out on this browser.",
	receiptBrowserWithRights: "You're opted out of {rights} on this browser.",
	recordedLabel: 'Recorded',
	referenceLabel: 'Reference',
	rightsAll: 'sale, sharing and targeted advertising',
	rightsSaleAndShare: 'sale and sharing',
	rightsSaleAndTargetedAds: 'sale and targeted advertising',
	statusRequest: 'Opt-out request honored',
	statusSignal: 'Opt-out preference signal honored',
	title: 'Your Privacy Choices',
};

const selectCopy = (snapshot: ConsentSnapshot): OptOutCopy => {
	const bundle = (snapshot.translations?.translations ?? {}) as {
		readonly optOut?: Partial<Record<keyof OptOutCopy, string>>;
		readonly rights?: { readonly preferences?: string };
	};
	const own = bundle.optOut ?? {};
	const pick = (value: string | undefined, fallback: string): string =>
		typeof value === 'string' && value.trim() !== '' ? value : fallback;
	const copy = Object.fromEntries(
		(Object.keys(ENGLISH) as (keyof OptOutCopy)[]).map((key) => [
			key,
			pick(own[key], ENGLISH[key]),
		])
	) as unknown as OptOutCopy;
	return {
		...copy,
		preferences: pick(bundle.rights?.preferences, ENGLISH.preferences),
	};
};

const isCopyEqual = (left: OptOutCopy, right: OptOutCopy): boolean =>
	(Object.keys(left) as (keyof OptOutCopy)[]).every(
		(key) => left[key] === right[key]
	);

const receiptSentence = function receiptSentence(
	copy: OptOutCopy,
	receipt: OptOutState
): string {
	const rights = new Set(receipt.rights);
	let phrase: string | null = null;
	if (rights.has('sale') && rights.size === 3) {
		phrase = copy.rightsAll;
	} else if (rights.has('sale') && rights.has('share') && rights.size === 2) {
		phrase = copy.rightsSaleAndShare;
	} else if (
		rights.has('sale') &&
		rights.has('targeted_ads') &&
		rights.size === 2
	) {
		phrase = copy.rightsSaleAndTargetedAds;
	}
	const account = receipt.scope === 'account';
	if (phrase === null) {
		return account ? copy.receiptAccount : copy.receiptBrowser;
	}
	return (
		account ? copy.receiptAccountWithRights : copy.receiptBrowserWithRights
	).replace('{rights}', phrase);
};

/** When it was recorded, in the device's own format. */
const recordedAt = (at: number): string => {
	try {
		return new Intl.DateTimeFormat(undefined, {
			dateStyle: 'medium',
			timeStyle: 'short',
		}).format(at);
	} catch {
		return new Date(at).toISOString();
	}
};

/** Props for {@link OptOutConfirmation}. */
export interface OptOutConfirmationProps {
	/** Whether it shows; by default, while `useOptOut()` has it open. */
	readonly open?: boolean;
	/** Called when Done closes it. */
	readonly onClose?: () => void;
	/** Open the app's preferences; Manage preferences shows only with it. */
	readonly onOpenPreferences?: () => void;
	/** Theme to render with, instead of the platform scheme. */
	readonly theme?: ConsentTheme;
}

/**
 * Render the opt-out confirmation as a centred card over the app while an
 * opt-out is honored. When the app mounts more than one, the last mounted
 * draws it.
 *
 * @example
 * ```tsx
 * <OptOutConfirmation onOpenPreferences={() => setPreferencesOpen(true)} />
 * ```
 *
 * @param props - Confirmation props.
 * @returns The card while it is open.
 */
export const OptOutConfirmation = ({
	open: openProp,
	onClose,
	onOpenPreferences,
	theme = defaultConsentTheme,
}: OptOutConfirmationProps): ReactNode => {
	const [hosted, close] = useOptOutConfirmationHost();
	const safeArea = useConsentSafeArea();
	const colors = useConsentThemeColors(theme);
	const copy = useConsentSelector(selectCopy, isCopyEqual);
	const receipt = useOptOutState();
	const envelope = useEnvelope();
	const text = useSessionText();
	const title = privacyChoicesLinkLabel(envelope, text) ?? copy.title;
	const visible = (openProp ?? hosted) && receipt.honored;

	useAnnounceOnOpen(visible, title, 'screen');

	if (!visible) {
		return null;
	}

	const onDone = (): void => {
		close();
		onClose?.();
	};

	return (
		<View
			layout={{
				alignItems: 'center',
				bottom: 0,
				justifyContent: 'center',
				left: 0,
				paddingBottom: safeArea.bottom + theme.spacing.md,
				paddingHorizontal: theme.spacing.md,
				paddingTop: safeArea.top + theme.spacing.md,
				position: 'absolute',
				right: 0,
				top: 0,
			}}
			style={{ background: colors.overlay }}
		>
			<View
				layout={{
					borderWidth: 1,
					gap: theme.spacing.md,
					maxWidth: 420,
					padding: theme.spacing.lg,
					width: '100%',
				}}
				style={{
					background: colors.surface,
					borderColor: colors.border,
					cornerRadius: theme.radius.md,
				}}
			>
				<View layout={{ gap: theme.spacing.xs }}>
					<Text
						color={colors.text}
						fontSize={theme.typography.fontSize.lg}
						fontWeight="bold"
					>
						{title}
					</Text>
					<Text
						color={colors.textMuted}
						fontSize={theme.typography.fontSize.base}
					>
						{receipt.via === 'signal' ? copy.statusSignal : copy.statusRequest}
					</Text>
				</View>
				<View layout={{ gap: theme.spacing.sm }}>
					<Text
						color={colors.textMuted}
						fontSize={theme.typography.fontSize.base}
					>
						{receiptSentence(copy, receipt)}
					</Text>
					{receipt.at === null ? null : (
						<View layout={{ gap: 2 }}>
							<Text
								color={colors.textMuted}
								fontSize={theme.typography.fontSize.sm}
								fontWeight="semibold"
							>
								{copy.recordedLabel}
							</Text>
							<Text
								color={colors.text}
								fontSize={theme.typography.fontSize.base}
							>
								{recordedAt(receipt.at)}
							</Text>
						</View>
					)}
					{receipt.reference === null ? null : (
						<View layout={{ gap: 2 }}>
							<Text
								color={colors.textMuted}
								fontSize={theme.typography.fontSize.sm}
								fontWeight="semibold"
							>
								{copy.referenceLabel}
							</Text>
							<Text
								color={colors.text}
								fontSize={theme.typography.fontSize.base}
							>
								{receipt.reference}
							</Text>
						</View>
					)}
				</View>
				<View layout={{ gap: theme.spacing.xs }}>
					<View layout={{ flexDirection: 'row' }}>
						<NitroButton
							colors={colors}
							label={copy.done}
							onPress={onDone}
							theme={theme}
							variant="primary"
						/>
					</View>
					{onOpenPreferences === undefined ? null : (
						<NitroButton
							colors={colors}
							label={copy.preferences}
							onPress={() => {
								onDone();
								onOpenPreferences();
							}}
							theme={theme}
							variant="link"
						/>
					)}
				</View>
			</View>
		</View>
	);
};
