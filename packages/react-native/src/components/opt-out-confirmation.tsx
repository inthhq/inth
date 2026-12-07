/**
 * The opt-out confirmation: what web's `OptOutConfirmation` shows once an
 * opt-out is honored, and what SwiftUI (#312) and Compose (#278) show too.
 * The policy's link label as its title, the status, the receipt sentence,
 * Recorded and Reference, then Done and Manage preferences.
 *
 * `useOptOut()` opens it. `ConsentBanner` draws it, so an app that mounts the
 * banner needs nothing more; an app without the banner mounts this. Its words
 * come from the served translations (`optOut.*`), English where the bundle
 * has none.
 */

import type { ReactNode } from 'react';
import { Text, View } from 'react-native';
import type { ViewStyle } from 'react-native';

import { useConsentSelector } from '../hooks/use-consent-selector';
import { useEnvelope, useSessionText } from '../hooks/use-consent-session';
import {
	useOptOutConfirmationHost,
	useOptOutState,
} from '../hooks/use-opt-out';
import type { ConsentSnapshot, OptOutState } from '../protocol';
import { ConsentButton } from './internal/consent-button';
import {
	ConsentSurface,
	ConsentSurfaceBody,
	ConsentSurfaceFooter,
	ConsentSurfaceHeader,
	ConsentSurfaceTitle,
} from './internal/consent-surface';
import { privacyChoicesLinkLabel } from './privacy-choices-link';
import type { ConsentPartStyles } from './theme/consent-theme-parts';
import type { ConsentTheme } from './theme/create-consent-theme';
import { useConsentStyles } from './theme/use-consent-styles';

/** The confirmation's words: the web's `optOut` group, English as the fallback. */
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

/** `optOut.*` and `rights.preferences` in `@inth/sdk/translations`' English. */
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

/** The web's `resolveOptOutReceiptSentence`. */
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

const DETAIL_ROW: ViewStyle = { gap: 2 };

/** Props for {@link OptOutConfirmation}. */
export interface OptOutConfirmationProps {
	/** Whether it shows; by default, while `useOptOut()` has it open. */
	readonly open?: boolean;
	/** Called when Done closes it. */
	readonly onClose?: () => void;
	/** Open the app's preferences; Manage preferences shows only with it. */
	readonly onOpenPreferences?: () => void;
	/** Per-part style overrides. */
	readonly styles?: ConsentPartStyles;
	/** Theme to render with, instead of the platform scheme. */
	readonly theme?: ConsentTheme;
}

/**
 * Render the opt-out confirmation as a centred card over the app, while an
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
	styles: styleOverrides,
	theme,
}: OptOutConfirmationProps): ReactNode => {
	const [hosted, close] = useOptOutConfirmationHost();
	const styles = useConsentStyles({
		presentation: 'dialog',
		styles: styleOverrides,
		theme,
	});
	const copy = useConsentSelector(selectCopy, isCopyEqual);
	const receipt = useOptOutState();
	const envelope = useEnvelope();
	const text = useSessionText();
	const title = privacyChoicesLinkLabel(envelope, text) ?? copy.title;
	const { parts } = styles;
	const onDone = () => {
		close();
		onClose?.();
	};
	return (
		<ConsentSurface
			label={title}
			onRequestClose={onDone}
			open={(openProp ?? hosted) && receipt.honored}
			presentation="dialog"
			styles={styles}
		>
			<ConsentSurfaceHeader>
				<ConsentSurfaceTitle>{title}</ConsentSurfaceTitle>
				<Text
					style={parts.description}
					testID="opt-out-confirmation-status"
				>
					{receipt.via === 'signal' ? copy.statusSignal : copy.statusRequest}
				</Text>
			</ConsentSurfaceHeader>
			<ConsentSurfaceBody testID="opt-out-confirmation-receipt">
				<Text style={parts.description}>{receiptSentence(copy, receipt)}</Text>
				{receipt.at === null ? null : (
					<View style={DETAIL_ROW}>
						<Text style={parts.rowMeta}>{copy.recordedLabel}</Text>
						<Text
							style={parts.description}
							testID="opt-out-confirmation-recorded-at"
						>
							{recordedAt(receipt.at)}
						</Text>
					</View>
				)}
				{receipt.reference === null ? null : (
					<View style={DETAIL_ROW}>
						<Text style={parts.rowMeta}>{copy.referenceLabel}</Text>
						<Text
							selectable
							style={parts.description}
							testID="opt-out-confirmation-reference"
						>
							{receipt.reference}
						</Text>
					</View>
				)}
			</ConsentSurfaceBody>
			<ConsentSurfaceFooter>
				<ConsentButton
					label={copy.done}
					onPress={onDone}
					parts={parts}
					testID="opt-out-confirmation-done"
				/>
				{onOpenPreferences === undefined ? null : (
					<ConsentButton
						kind="link"
						label={copy.preferences}
						onPress={() => {
							onDone();
							onOpenPreferences();
						}}
						parts={parts}
						testID="opt-out-confirmation-preferences"
					/>
				)}
			</ConsentSurfaceFooter>
		</ConsentSurface>
	);
};
