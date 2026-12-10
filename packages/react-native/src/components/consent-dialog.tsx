/**
 * The owed-prompt dialog: every category in scope, one switch each, and a save
 * that writes exactly what the subject is looking at.
 *
 * The component is split in two on purpose. The outer half reads copy only, so
 * a grant made somewhere else in the app leaves it alone; the inner half reads
 * the category list and exists only while the sheet is on screen. A dialog that
 * is mounted and shut therefore holds no consent subscription at all, which is
 * what lets `<ConsentBanner />` ship its own manager for free.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Linking, Text, View } from 'react-native';
import type { ViewStyle } from 'react-native';

import { useSaveConsents } from '../hooks/use-consent-actions';
import { useConsentSelector } from '../hooks/use-consent-selector';
import {
	useActiveConsentSession,
	useEnvelope,
	useSessionDraftValues,
	useSessionText,
} from '../hooks/use-consent-session';
import type { EnvelopeControl, PressResult } from '../protocol';
import { createSessionDraft, DRAFT_KINDS } from '../session/session-draft';
import {
	controlLabel,
	lockedTextMissing,
	lockedWording,
	uiText,
} from '../session/session-text';
import type { ConsentSession } from '../session/types';
import { useConsentBrandingTag } from './internal/consent-branding-tag';
import {
	CONSENT_BUTTON_ROW_ITEM,
	ConsentButton,
} from './internal/consent-button';
import { ConsentCategoryRow } from './internal/consent-category-row';
import {
	isConsentCategoryRowsEqual,
	selectConsentCategoryRows,
} from './internal/consent-category-rows.model';
import { ConsentCloseButton } from './internal/consent-close-button';
import {
	isConsentCopyEqual,
	selectConsentCopy,
} from './internal/consent-copy.model';
import type { ConsentCopy } from './internal/consent-copy.model';
import { ConsentRightsRow } from './internal/consent-rights-row';
import {
	ConsentSurface,
	ConsentSurfaceBody,
	ConsentSurfaceFooter,
	ConsentSurfaceHeader,
	ConsentSurfaceTitle,
	useConsentSurfaceFrame,
} from './internal/consent-surface';
import { ConsentVendorTable } from './internal/consent-vendor-table';
import {
	panelCopy,
	pressPanelRight,
	sessionPanel,
} from './internal/session-panel';
import type { PanelCategory, PanelRight } from './internal/session-panel';
import { usePendingLifts } from './internal/session-rights';
import { deliverLinks, deliverSurface } from './internal/session-rows';
import { useAnnounceOnOpen } from './internal/use-announce-on-open';
import { useCategorySelection } from './internal/use-category-selection';
import { VisibleView } from './internal/visible-view';
import type { ConsentPartStyles } from './theme/consent-theme-parts';
import type { ConsentTheme } from './theme/create-consent-theme';
import { useConsentStyles } from './theme/use-consent-styles';

/** The title and the × beside it, the × in the top trailing corner. */
const FOLD_HEADER_ROW: ViewStyle = {
	alignItems: 'flex-start',
	flexDirection: 'row',
	gap: 12,
};

/** The title column takes the width the × leaves. */
const FOLD_HEADER_COPY: ViewStyle = { flex: 1, gap: 4, minWidth: 0 };

/** Folding the settings back into the banner's first layer. */
export interface ConsentFoldBack {
	/** The × label. */
	readonly label: string;
	/** Fold the settings away. */
	readonly onFold: () => void;
}

/**
 * The settings heading: its title and line, and, inside the banner, the ×
 * that folds the settings back into the first layer.
 */
const SettingsHeader = ({
	description,
	fold,
	title,
}: {
	readonly description: string;
	readonly fold?: ConsentFoldBack;
	readonly title: string;
}): ReactNode => {
	const { parts } = useConsentSurfaceFrame();
	const copy = (
		<>
			<ConsentSurfaceTitle>{title}</ConsentSurfaceTitle>
			<Text style={parts.description}>{description}</Text>
		</>
	);
	return (
		<ConsentSurfaceHeader>
			{fold === undefined ? (
				copy
			) : (
				<View style={FOLD_HEADER_ROW}>
					<View style={FOLD_HEADER_COPY}>{copy}</View>
					<ConsentCloseButton
						label={fold.label}
						onPress={() => {
							fold.onFold();
						}}
						parts={parts}
						testID="inth.prefs.cancel"
					/>
				</View>
			)}
		</ConsentSurfaceHeader>
	);
};

/** Props for {@link ConsentDialog}. */
export interface ConsentDialogProps {
	/** Entry point to the app's own preference centre, rendered when supplied. */
	readonly onOpenPreferences?: () => void;
	/**
	 * Request closing after dismissal or a successful local save.
	 * Keep this callback idempotent: a pending save may finish after dismissal.
	 * A save finishing after unmount or while Activity hides the dialog does not
	 * call it. Keep the dialog mounted and control visibility with `open` if the
	 * host relies on this callback to clear its open state.
	 */
	readonly onRequestClose: () => void;
	/** Whether the dialog is open. */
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
interface ConsentDialogContentProps {
	/** Copy resolved by the outer half. */
	readonly copy: ConsentCopy;
	/** Inside the banner: the × that folds the settings away. */
	readonly fold?: ConsentFoldBack;
	/** Entry point to the app's own preference centre. */
	readonly onOpenPreferences?: () => void;
	/** Request closing after dismissal or a successful local save. */
	readonly onRequestClose: () => void;
}

/**
 * The list, the switches, and the save button.
 *
 * Mounted only while the sheet is on screen.
 *
 * @param props - Content props.
 * @returns The contents of the sheet.
 */
export const ConsentDialogContent = ({
	copy,
	fold,
	onOpenPreferences,
	onRequestClose,
}: ConsentDialogContentProps): ReactNode => {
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
	 * Take one of the two whole-sheet decisions.
	 *
	 * A decision is not a save. The label promises everything or nothing, so the
	 * draft on screen is abandoned rather than carried into it, and the switches
	 * reset so that reopening the sheet shows what was written instead of the
	 * toggles that were never applied. Failure follows the save rule: the core
	 * keeps the error, the sheet stays open, and the draft is where it was.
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
			// Same as a failed save: the sheet stays open with the draft intact.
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
			<SettingsHeader
				description={copy.dialogDescription}
				fold={fold}
				title={copy.dialogTitle}
			/>
			<ConsentSurfaceBody>
				{selection.rows.map((row) => (
					<ConsentCategoryRow
						alwaysOnLabel={copy.alwaysOn}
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
				 * The two decisions share a row in the neutral outline and the action
				 * that writes the draft takes the accent below them, which is the split
				 * `policy-actions.ts` draws for a preference surface: there
				 * `primaryActions` defaults to `save`, so reject and accept stay neutral
				 * together. Leaving the decisions out of a surface that owes a prompt
				 * meant a subject could not grant or deny everything without flicking
				 * five switches.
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
				{onOpenPreferences === undefined ? null : (
					<ConsentButton
						kind="link"
						label={copy.preferences}
						onPress={onOpenPreferences}
						parts={parts}
					/>
				)}
			</ConsentSurfaceFooter>
		</>
	);
};

/** The two whole-sheet decisions, in the order the footer row shows them. */
const DECISIONS = ['reject-all', 'accept-all'] as const;

/** What the contract-2 sheet contents need. Every word is the pack's. */
interface ConsentSessionContentProps {
	/** Inside the banner: the × that folds the settings away. */
	readonly fold?: ConsentFoldBack;
	/** Entry point to the app's own preference centre. */
	readonly onOpenPreferences?: () => void;
	/** Request closing after dismissal or a successful local save. */
	readonly onRequestClose: () => void;
	readonly session: ConsentSession;
}

/**
 * The contract-2 list, on the same parts as contract 1 (`session-panel.ts`):
 * a rights row per right (Opt out / Allow, the two-step lift as the row's
 * confirmation), then the category group, the always-on row of strictly
 * necessary uses first, each purpose's operation, separate and
 * joint-consent switches in its vendor table, and the objection switches;
 * then the notice-at-collection link and the signal status, in the same
 * card and footer as the category list.
 *
 * Purpose, operation and separate switches stage until Save; objection
 * switches, a person's own consent step and the rights record when
 * pressed, as the envelope says they apply. The sheet counts as delivered
 * once it is half on screen, and not while a locked control lacks the
 * pack's wording. Every word on it, the title and introduction included,
 * is the pack's (`dialog.*`, `control.*`, `status.*`, `confirm.*`).
 *
 * @param props - Content props.
 * @returns The contents of the sheet.
 * @internal
 */
export const ConsentSessionContent = ({
	fold,
	onOpenPreferences,
	onRequestClose,
	session,
}: ConsentSessionContentProps): ReactNode => {
	const envelope = useEnvelope();
	const text = useSessionText();
	const draft = useMemo(() => createSessionDraft(session), [session]);
	// The sheet's draft dies with it: closing without Save drops what was
	// staged, and with it the session listener a staged switch holds.
	useEffect(
		() => () => {
			draft.reset();
		},
		[draft]
	);
	const staged = useSessionDraftValues(draft);
	const { isCurrentPresentation, parts, theme } = useConsentSurfaceFrame();
	const [busy, setBusy] = useState(false);
	const [failure, setFailure] = useState<string | null>(null);
	const pending = useRef(false);
	useEffect(() => {
		void session.loadWordingFormatter?.();
	}, [session]);
	useAnnounceOnOpen(failure !== null, failure ?? '');
	const pendingOptBackIns = usePendingLifts(session);
	const panel =
		envelope === null
			? null
			: sessionPanel(session, envelope, { pendingOptBackIns, staged, text });
	const rightLinks =
		envelope?.controls.filter((control) => control.kind === 'right-link') ?? [];
	const shown =
		envelope === null
			? []
			: envelope.controls.filter(
					(control) =>
						control.layer === 'settings' ||
						rightLinks.includes(control) ||
						panel?.links.includes(control) === true
				);
	const worded = lockedWording(session, text, shown);
	const shownKey = envelope?.notices.join(' ') ?? '';
	// The sheet's body is its surface: the notices it shows count once it is half on screen.
	const deliverBody =
		envelope === null || !worded
			? null
			: () => {
					deliverSurface(session, envelope.notices, []);
				};

	/**
	 * Record one act. With `close`, a recorded act closes the sheet, as a
	 * save does.
	 */
	const run = async (
		act: () => Promise<PressResult>,
		close: boolean
	): Promise<PressResult | null> => {
		if (pending.current) {
			return null;
		}
		pending.current = true;
		setBusy(true);
		setFailure(null);
		let result: PressResult | null = null;
		try {
			result = await act();
			// The pack words a stale view; no other failure has words of its own.
			if (!result.ok && result.reason === 'stale-view') {
				setFailure(uiText(text, 'note.stale-view'));
			}
		} catch {
			// Nothing was recorded; the person can press again.
		}
		pending.current = false;
		setBusy(false);
		if (result?.ok === true && close && isCurrentPresentation()) {
			draft.reset();
			onRequestClose();
		}
		return result;
	};

	// What the sheet shows, taken with what it was built under: each choice made in it carries this view.
	const view = useMemo(
		() => (envelope === null ? undefined : (session.capture() ?? undefined)),
		[envelope, session]
	);

	/** A switch moved: a draft kind stages until Save, any other records at once. */
	const toggle = (control: EnvelopeControl, value: boolean): void => {
		if (DRAFT_KINDS.has(control.kind)) {
			draft.set(control.id, value, view);
			return;
		}
		void run(
			() =>
				session.press(control.id, {
					source: 'dialog',
					value,
					view,
				}),
			false
		);
	};

	/** A rights row option: Opt out records at once, Allow on an exercised right asks first. */
	const pressRight = (right: PanelRight, option: 'protect' | 'allow'): void => {
		pressPanelRight(session, right, option, (control, options) => {
			void run(
				() => session.press(control, { ...options, source: 'dialog', view }),
				false
			);
		});
	};

	/** Step 2 of the lift the row shows: that request, and no other. */
	const confirmOptBackIn = async (requestId: string): Promise<void> => {
		await run(() => session.confirm(requestId, { source: 'dialog' }), false);
	};

	const renderCategory = (category: PanelCategory): ReactNode => {
		const { control } = category;
		if (control !== null && lockedTextMissing(text, control)) {
			return null;
		}
		const rendered = (
			<ConsentCategoryRow
				alwaysOnLabel={panel?.copy.alwaysOn ?? panelCopy(text).alwaysOn}
				key={category.key}
				onToggle={(value) => {
					if (control !== null) {
						toggle(control, value);
					}
				}}
				parts={parts}
				row={{
					alwaysOn: category.alwaysOn,
					description: category.description,
					disabled: category.disabled,
					key: category.key,
					label: category.title,
					value: category.checked,
				}}
				theme={theme}
			>
				{category.vendors.length === 0 ? null : (
					<ConsentVendorTable
						category={category.key}
						categoryTitle={category.title}
						copy={panel?.copy ?? panelCopy(text)}
						onToggle={(vendor, value) => {
							toggle(vendor.control, value);
						}}
						parts={parts}
						testIDPrefix="inth.prefs"
						theme={theme}
						vendors={category.vendors.filter(
							(vendor) => !lockedTextMissing(text, vendor.control)
						)}
					/>
				)}
			</ConsentCategoryRow>
		);
		if (control?.kind !== 'objection-switch') {
			return rendered;
		}
		// An objection route counts once its own switch is half on screen inside the sheet.
		return (
			<VisibleView
				key={category.key}
				onVisible={
					worded
						? () => {
								deliverSurface(session, [], [control]);
							}
						: null
				}
				testID={`inth.objection.${control.id}`}
				visibleKey={shownKey}
			>
				{rendered}
			</VisibleView>
		);
	};

	const renderRight = (right: PanelRight): ReactNode =>
		lockedTextMissing(text, right.control) ? null : (
			<ConsentRightsRow
				copy={panel?.copy ?? panelCopy(text)}
				disabled={busy}
				key={`${right.control.id}|${right.key}`}
				onCancel={() => {
					if (right.confirming !== undefined) {
						session.cancel(right.confirming.requestId);
					}
				}}
				onConfirm={() => {
					if (right.confirming !== undefined) {
						void confirmOptBackIn(right.confirming.requestId);
					}
				}}
				onPress={(option) => {
					pressRight(right, option);
				}}
				parts={parts}
				right={right}
				testIDPrefix="inth.prefs"
			/>
		);

	const renderLink = (control: EnvelopeControl): ReactNode => {
		if (lockedTextMissing(text, control)) {
			return null;
		}
		if (control.kind === 'signal-status') {
			return (
				<Text
					key={control.id}
					style={parts.description}
				>
					{controlLabel(text, control)}
				</Text>
			);
		}
		const href = session.view?.legalLinks.privacyPolicy;
		return (
			<VisibleView
				key={control.id}
				onVisible={
					worded && envelope !== null
						? () => {
								deliverLinks(session, envelope, [control]);
							}
						: null
				}
				testID={`inth.link.${control.id}`}
				visibleKey={shownKey}
			>
				<ConsentButton
					kind="link"
					label={controlLabel(text, control)}
					onPress={() => {
						void session.press(control.id, { source: 'dialog', view });
						if (href !== undefined) {
							void Linking.openURL(href);
						}
					}}
					parts={parts}
				/>
			</VisibleView>
		);
	};

	if (panel === null || envelope === null) {
		return null;
	}
	// Enabled whenever pressing Save would record at least one act.
	const canSave = draft.canSave();
	const rights = panel.rights.map(renderRight);
	const categories = panel.categories.map(renderCategory);
	// Headings only when the sheet shows both kinds of choice, as the web dialog does.
	const headed = panel.rights.length > 0 && panel.categories.length > 0;

	return (
		<>
			<SettingsHeader
				description={uiText(text, 'dialog.intro')}
				fold={fold}
				title={uiText(text, 'dialog.title')}
			/>
			<ConsentSurfaceBody
				onVisible={deliverBody}
				testID="inth.prefs.body"
				visibleKey={shownKey}
			>
				{headed ? (
					<Text
						accessibilityRole="header"
						style={parts.sectionHeading}
					>
						{uiText(text, 'dialog.heading.rights')}
					</Text>
				) : null}
				{rights}
				{headed ? (
					<Text
						accessibilityRole="header"
						style={parts.sectionHeading}
					>
						{uiText(text, 'dialog.heading.choices')}
					</Text>
				) : null}
				{categories}
				{panel.links.map(renderLink)}
			</ConsentSurfaceBody>
			<ConsentSurfaceFooter>
				{failure === null ? null : (
					<Text
						accessibilityRole="alert"
						style={parts.description}
					>
						{failure}
					</Text>
				)}
				<View style={parts.row}>
					{DECISIONS.flatMap((kind) =>
						envelope.controls.filter((control) => control.kind === kind)
					).map((control) => (
						<ConsentButton
							disabled={busy}
							key={control.id}
							kind="secondary"
							label={controlLabel(text, control)}
							testID={`inth.prefs.${control.id}`}
							onPress={() => {
								void run(
									() =>
										session.press(control.id, {
											source: 'dialog',
											view,
										}),
									true
								);
							}}
							parts={parts}
							style={CONSENT_BUTTON_ROW_ITEM}
						/>
					))}
				</View>
				<ConsentButton
					disabled={busy || !canSave}
					label={uiText(text, 'control.save')}
					testID="inth.prefs.save"
					onPress={() => {
						void run(() => draft.save({ source: 'dialog' }), true);
					}}
					parts={parts}
				/>
				{onOpenPreferences === undefined ? null : (
					<ConsentButton
						kind="link"
						label={uiText(text, 'settingsLink.label')}
						onPress={onOpenPreferences}
						parts={parts}
					/>
				)}
			</ConsentSurfaceFooter>
		</>
	);
};

/**
 * The banner's settings as a modal, for the package's own tests.
 *
 * Not exported: as on the web, `ConsentBanner` unfolds these settings in its
 * own card, and `ConsentPreferences` is the standing entry point. The tests
 * that cover the settings content (`ConsentDialogContent`,
 * `ConsentSessionContent`) still mount it here. The save button writes the
 * categories on screen and nothing else, so a subject who changes one switch
 * does not renew the receipts behind the ones they never looked at.
 *
 * @internal
 * @example
 * ```tsx
 * const [open, setOpen] = useState(false);
 *
 * <ConsentDialog onRequestClose={() => {
 *     setOpen(false);
 * }} open={open} />;
 * ```
 *
 * @param props - Dialog props.
 * @returns The dialog while it is open or animating out.
 */
export const ConsentDialog = ({
	onOpenPreferences,
	onRequestClose,
	open,
	presentation = 'dialog',
	styles,
	theme,
}: ConsentDialogProps): ReactNode => {
	// Words only. The category list belongs to the sheet, and a shut sheet has
	// none on screen.
	const copy = useConsentSelector(selectConsentCopy, isConsentCopyEqual);
	const surface = useConsentStyles({ presentation, styles, theme });
	const session = useActiveConsentSession();
	const text = useSessionText();

	const branding = useConsentBrandingTag(copy.securedBy, presentation, surface);

	return (
		<ConsentSurface
			branding={branding}
			dismissLabel={
				session === null ? copy.dismiss : uiText(text, 'dialog.close')
			}
			dismissTestID="inth.prefs.cancel"
			label={session === null ? copy.dialogTitle : uiText(text, 'dialog.title')}
			onRequestClose={onRequestClose}
			open={open}
			presentation={presentation}
			styles={surface}
		>
			{session === null ? (
				<ConsentDialogContent
					copy={copy}
					onOpenPreferences={onOpenPreferences}
					onRequestClose={onRequestClose}
				/>
			) : (
				<ConsentSessionContent
					onOpenPreferences={onOpenPreferences}
					onRequestClose={onRequestClose}
					session={session}
				/>
			)}
		</ConsentSurface>
	);
};
