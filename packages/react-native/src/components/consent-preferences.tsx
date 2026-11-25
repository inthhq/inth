/**
 * The preference centre: the same category list as the dialog, openable at any
 * time, including when the policy owes nothing.
 *
 * Nothing here gates on a prompt. The centre reads the live snapshot, so it shows
 * what the core decided under the rule that matched, and closing it without
 * pressing save writes nothing at all.
 */

import { useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Text, View } from 'react-native';

import { useSaveConsents } from '../hooks/use-consent-actions';
import { useConsentSelector } from '../hooks/use-consent-selector';
import {
	useActiveConsentSession,
	useSessionText,
} from '../hooks/use-consent-session';
import { uiText } from '../session/session-text';
import { ConsentSessionContent } from './consent-dialog';
import { ConsentBrandingTag } from './internal/consent-branding-tag';
import {
	CONSENT_BUTTON_ROW_ITEM,
	ConsentButton,
} from './internal/consent-button';
import { ConsentCategoryRow } from './internal/consent-category-row';
import {
	isConsentCategoryRowsEqual,
	selectConsentCategoryRows,
} from './internal/consent-category-rows.model';
import {
	isConsentCopyEqual,
	selectConsentCopy,
} from './internal/consent-copy.model';
import type { ConsentCopy } from './internal/consent-copy.model';
import {
	ConsentSurface,
	ConsentSurfaceBody,
	ConsentSurfaceFooter,
	ConsentSurfaceHeader,
	ConsentSurfaceTitle,
	useConsentSurfaceFrame,
} from './internal/consent-surface';
import { useAnnounceOnOpen } from './internal/use-announce-on-open';
import { useCategorySelection } from './internal/use-category-selection';
import type { ConsentPartStyles } from './theme/consent-theme-parts';
import type { ConsentTheme } from './theme/create-consent-theme';
import { useConsentStyles } from './theme/use-consent-styles';

/** Props for {@link ConsentPreferences}. */
export interface ConsentPreferencesProps {
	/**
	 * Hide the "Consent by c15t" tab.
	 *
	 * Off by default, which is what the web surfaces do: the tab is what tells a
	 * subject who is holding their consent, and a plan that has already paid for
	 * removing it is the only reason to.
	 */
	readonly hideBranding?: boolean;
	/**
	 * Request closing after dismissal or a successful local save.
	 * Keep this callback idempotent: a pending save may finish after dismissal.
	 * A save finishing after unmount or while Activity hides the centre does not
	 * call it. Keep the centre mounted and control visibility with `open` if the
	 * host relies on this callback to clear its open state.
	 */
	readonly onRequestClose: () => void;
	/** Whether the centre is open. */
	readonly open: boolean;
	/**
	 * How the card is anchored.
	 *
	 * `dialog` centres it inside the overlay with a 16pt gutter on every side and
	 * caps it at the web card's 448pt width, which is what the web surface does and
	 * the default here. `sheet` drops it to the bottom edge with a grab handle
	 * above it instead: a legitimate choice on a phone, and a host with a lot of
	 * categories to reach may prefer the taller card, but it is not what the web
	 * surface looks like.
	 */
	readonly presentation?: 'dialog' | 'sheet';
	/** Per-part style overrides. */
	readonly styles?: ConsentPartStyles;
	/** Theme to render with, instead of the platform scheme. */
	readonly theme?: ConsentTheme;
}

/** What the sheet contents need, handed down so they read the snapshot once. */
interface ConsentPreferencesContentProps {
	/** Copy resolved by the outer half. */
	readonly copy: ConsentCopy;
	/** Called when the subject closes the centre, saved or not. */
	readonly onRequestClose: () => void;
}

/**
 * The list, the switches, and the two ways out.
 *
 * Mounted only while the centre is on screen.
 *
 * @param props - Content props.
 * @returns The contents of the sheet.
 */
const ConsentPreferencesContent = ({
	copy,
	onRequestClose,
}: ConsentPreferencesContentProps): ReactNode => {
	const saveConsents = useSaveConsents();
	const rows = useConsentSelector(
		selectConsentCategoryRows,
		isConsentCategoryRowsEqual
	);
	const selection = useCategorySelection(rows);
	const { isCurrentPresentation, parts, theme } = useConsentSurfaceFrame();
	const [busy, setBusy] = useState(false);
	const [saveFailed, setSaveFailed] = useState(false);
	const pending = useRef(false);
	useAnnounceOnOpen(saveFailed, copy.saveError);

	const save = async (): Promise<void> => {
		if (pending.current) {
			return;
		}

		pending.current = true;
		setBusy(true);
		setSaveFailed(false);

		let written = false;

		try {
			written = (await saveConsents(selection.commitSelection())).ok;
			setSaveFailed(!written);
		} catch {
			setSaveFailed(true);
			// Keep the draft available for retry after a bridge failure.
		}

		pending.current = false;
		setBusy(false);

		if (written && isCurrentPresentation()) {
			selection.reset();
			onRequestClose();
		}
	};

	/**
	 * Take one of the two whole-centre decisions.
	 *
	 * The centre is openable long after the prompt was answered, so the decisions
	 * here rewrite a standing grant rather than answer a owed one. Either way the
	 * draft is abandoned, the same as in the dialog: the label promises everything
	 * or nothing, and the switches have to show what was written afterwards.
	 *
	 * @param choice - Which way to decide.
	 * @returns Nothing.
	 */
	const decide = async (choice: 'accept' | 'reject'): Promise<void> => {
		if (pending.current) {
			return;
		}

		pending.current = true;
		setBusy(true);
		setSaveFailed(false);

		let written = false;

		try {
			written = (await saveConsents(choice === 'accept' ? 'all' : 'none')).ok;
			setSaveFailed(!written);
		} catch {
			setSaveFailed(true);
			// The centre stays open with the switches where the subject left them.
		}

		pending.current = false;
		setBusy(false);

		if (written && isCurrentPresentation()) {
			selection.reset();
			onRequestClose();
		}
	};

	return (
		<>
			<ConsentSurfaceHeader>
				<ConsentSurfaceTitle>{copy.dialogTitle}</ConsentSurfaceTitle>
				<Text style={parts.description}>{copy.dialogDescription}</Text>
			</ConsentSurfaceHeader>
			<ConsentSurfaceBody>
				{selection.rows.map((row) => (
					<ConsentCategoryRow
						key={row.key}
						onToggle={(value) => {
							selection.toggle(row.key, value);
						}}
						parts={parts}
						row={row}
						theme={theme}
					/>
				))}
			</ConsentSurfaceBody>
			<ConsentSurfaceFooter>
				{saveFailed ? (
					<Text
						accessibilityRole="alert"
						style={parts.description}
					>
						{copy.saveError}
					</Text>
				) : null}
				{/*
				 * One arrangement for both card surfaces: the two decisions sit in the
				 * neutral outline and `Save Settings` carries the accent, which is what
				 * `primaryActions` defaults to for a preference surface, so reject and
				 * accept stay neutral together. Nothing else belongs in this footer. The
				 * web centre offers exactly these three actions, and leaving is already
				 * covered by the scrim, the back gesture, and the escape key.
				 */}
				<View style={parts.row}>
					<ConsentButton
						disabled={busy}
						kind="secondary"
						label={copy.rejectAll}
						testID="inth.prefs.reject-all"
						onPress={() => {
							void decide('reject');
						}}
						parts={parts}
						style={CONSENT_BUTTON_ROW_ITEM}
					/>
					<ConsentButton
						disabled={busy}
						kind="secondary"
						label={copy.acceptAll}
						testID="inth.prefs.accept-all"
						onPress={() => {
							void decide('accept');
						}}
						parts={parts}
						style={CONSENT_BUTTON_ROW_ITEM}
					/>
				</View>
				<ConsentButton
					disabled={busy}
					label={copy.save}
					testID="inth.prefs.save"
					onPress={() => {
						void save();
					}}
					parts={parts}
				/>
			</ConsentSurfaceFooter>
		</>
	);
};

/**
 * Render the always-available preference centre.
 *
 * Wire it to a row in your app's settings. It needs no pending prompt: the
 * switches show what the core decided under the policy that matched, whether or
 * not an interaction is outstanding. Closing without saving writes nothing.
 *
 * @example
 * ```tsx
 * <ConsentPreferences
 *     onRequestClose={() => {
 *         setSettingsOpen(false);
 *     }}
 *     open={settingsOpen}
 * />
 * ```
 *
 * @param props - Preference-centre props.
 * @returns The centre while it is open or animating out.
 */
export const ConsentPreferences = ({
	hideBranding = false,
	onRequestClose,
	open,
	presentation = 'dialog',
	styles,
	theme,
}: ConsentPreferencesProps): ReactNode => {
	const copy = useConsentSelector(selectConsentCopy, isConsentCopyEqual);
	const surface = useConsentStyles({ presentation, styles, theme });
	const session = useActiveConsentSession();
	const text = useSessionText();

	const branding = hideBranding ? undefined : (
		<ConsentBrandingTag
			label={copy.securedBy}
			parts={surface.parts}
			presentation={presentation}
			radius={surface.theme.radius.lg}
		/>
	);

	return (
		<ConsentSurface
			branding={branding}
			dismissLabel={
				session === null ? copy.dismiss : uiText(text, 'dialog.close')
			}
			dismissTestID="inth.prefs.cancel"
			label={session === null ? copy.preferences : uiText(text, 'dialog.title')}
			onRequestClose={onRequestClose}
			open={open}
			presentation={presentation}
			styles={surface}
		>
			{session === null ? (
				<ConsentPreferencesContent
					copy={copy}
					onRequestClose={onRequestClose}
				/>
			) : (
				<ConsentSessionContent
					onRequestClose={onRequestClose}
					session={session}
				/>
			)}
		</ConsentSurface>
	);
};
