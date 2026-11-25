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
import {
	pendingLiftOf,
	signalHolds,
	usePendingLifts,
} from './internal/session-rights';
import {
	buildSessionRows,
	deliverLinks,
	deliverSurface,
	rightTitle,
} from './internal/session-rows';
import type { ConsentSessionRow } from './internal/session-rows';
import { useAnnounceOnOpen } from './internal/use-announce-on-open';
import { useCategorySelection } from './internal/use-category-selection';
import { VisibleView } from './internal/visible-view';
import type { ConsentPartStyles } from './theme/consent-theme-parts';
import type { ConsentTheme } from './theme/create-consent-theme';
import { useConsentStyles } from './theme/use-consent-styles';

/** Props for {@link ConsentDialog}. */
export interface ConsentDialogProps {
	/**
	 * Hide the "Consent by c15t" tab.
	 *
	 * Off by default, which is what the web surfaces do: the tab is what tells a
	 * subject who is holding their consent, and a plan that has already paid for
	 * removing it is the only reason to.
	 */
	readonly hideBranding?: boolean;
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
const ConsentDialogContent = ({
	copy,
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
	/** Entry point to the app's own preference centre. */
	readonly onOpenPreferences?: () => void;
	/** Request closing after dismissal or a successful local save. */
	readonly onRequestClose: () => void;
	readonly session: ConsentSession;
}

/**
 * The contract-2 list: the envelope's purpose switches with their nested
 * operation, separate and joint-consent rows, its objection switches, its
 * right links, notice-at-collection link and signal status, in the same
 * card, rows and footer as the category list.
 *
 * Purpose, operation and separate switches stage until Save; objection
 * switches, a person's own consent step and right links record when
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
	onOpenPreferences,
	onRequestClose,
	session,
}: ConsentSessionContentProps): ReactNode => {
	const envelope = useEnvelope();
	const text = useSessionText();
	const draft = useMemo(() => createSessionDraft(session), [session]);
	const staged = useSessionDraftValues(draft);
	const { isCurrentPresentation, parts, theme } = useConsentSurfaceFrame();
	const [busy, setBusy] = useState(false);
	const [failure, setFailure] = useState<string | null>(null);
	const [openGroup, setOpenGroup] = useState<string | null>(null);
	const pending = useRef(false);
	useEffect(() => {
		void session.loadWordingFormatter?.();
	}, [session]);
	useAnnounceOnOpen(failure !== null, failure ?? '');
	const pendingLifts = usePendingLifts(session);
	const rows =
		envelope === null ? null : buildSessionRows(envelope, { staged, text });
	const shown =
		envelope === null
			? []
			: envelope.controls.filter(
					(control) =>
						control.layer === 'settings' ||
						rows?.links.includes(control) === true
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

	const toggle = (row: ConsentSessionRow, value: boolean): void => {
		if (DRAFT_KINDS.has(row.control.kind)) {
			draft.set(row.control.id, value, view);
			return;
		}
		void run(
			() =>
				session.press(row.control.id, {
					source: 'dialog',
					value,
					view,
				}),
			false
		);
	};

	/** Exercise a right: the right's own locked link. */
	const exercise = async (
		control: EnvelopeControl,
		right: string
	): Promise<void> => {
		await run(
			() => session.press(control.id, { right, source: 'dialog', view }),
			false
		);
	};

	/** Lift an exercised right: step 1, which a two-step right then confirms. */
	const lift = async (
		control: EnvelopeControl,
		right: string
	): Promise<void> => {
		await run(
			() =>
				session.press(control.id, {
					lift: true,
					right,
					source: 'dialog',
					view,
				}),
			false
		);
	};

	/** Step 2 of the lift the panel shows: that request, and no other. */
	const confirmLift = async (requestId: string): Promise<void> => {
		await run(() => session.confirm(requestId, { source: 'dialog' }), false);
	};

	const renderRow = (row: ConsentSessionRow): ReactNode => {
		if (lockedTextMissing(text, row.control)) {
			return null;
		}
		const rendered = (
			<ConsentCategoryRow
				key={row.key}
				onToggle={(value) => {
					toggle(row, value);
				}}
				parts={parts}
				row={row}
				theme={theme}
			>
				{row.children.length === 0 ? null : row.children.map(renderRow)}
			</ConsentCategoryRow>
		);
		if (row.control.kind !== 'objection-switch') {
			return rendered;
		}
		// An objection route counts once its own switch is half on screen inside the sheet.
		return (
			<VisibleView
				key={row.key}
				onVisible={
					worded
						? () => {
								deliverSurface(session, [], [row.control]);
							}
						: null
				}
				testID={`inth.objection.${row.control.id}`}
				visibleKey={shownKey}
			>
				{rendered}
			</VisibleView>
		);
	};

	const titleOf = (control: EnvelopeControl, right: string): string =>
		rightTitle(session, text, control, right);

	/**
	 * One right: its locked title exercises it; once exercised the title
	 * shows the status, and a separate action lifts it unless a signal
	 * holds it. A two-step lift shows its confirmation under the right.
	 */
	const renderRight = (control: EnvelopeControl, right: string): ReactNode => {
		const exercised = control.exercised?.includes(right) ?? false;
		const held = control.disabled === true || signalHolds(session, right);
		const confirming = pendingLiftOf(pendingLifts, control.id, right);
		return (
			<View key={`${control.id}|${right}`}>
				<ConsentButton
					disabled={busy || exercised || control.disabled === true}
					icon={
						session.policy?.rights.find((each) => each.id === right)?.icon ??
						control.icon
					}
					kind="link"
					label={titleOf(control, right)}
					onPress={() => {
						void exercise(control, right);
					}}
					parts={parts}
				/>
				{exercised ? (
					<Text style={parts.description}>
						{uiText(text, 'status.exercised')}
					</Text>
				) : null}
				{exercised && !held && confirming === undefined ? (
					<ConsentButton
						disabled={busy}
						kind="link"
						label={uiText(text, 'control.lift')}
						onPress={() => {
							void lift(control, right);
						}}
						parts={parts}
					/>
				) : null}
				{exercised && !held && confirming !== undefined ? (
					<View>
						<Text style={parts.description}>
							{uiText(text, 'confirm.lift')}
						</Text>
						<View style={parts.row}>
							<ConsentButton
								disabled={busy}
								kind="secondary"
								label={uiText(text, 'control.cancel')}
								onPress={() => {
									session.cancel(confirming.requestId);
								}}
								parts={parts}
								style={CONSENT_BUTTON_ROW_ITEM}
							/>
							<ConsentButton
								disabled={busy}
								label={uiText(text, 'confirm.lift.yes')}
								onPress={() => {
									void confirmLift(confirming.requestId);
								}}
								parts={parts}
								style={CONSENT_BUTTON_ROW_ITEM}
							/>
						</View>
					</View>
				) : null}
			</View>
		);
	};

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
		if (control.kind === 'notice-at-collection-link') {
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
		}
		const rights = control.rights ?? [];
		if (control.alternativeGroup === undefined || rights.length < 2) {
			return rights.map((right) => renderRight(control, right));
		}
		// One entry for the group, opening the choice of its rights (§4.2).
		const expanded = openGroup === control.id;
		return (
			<View key={control.id}>
				<ConsentButton
					icon={control.icon}
					kind="link"
					label={controlLabel(text, control)}
					onPress={() => {
						setOpenGroup(expanded ? null : control.id);
					}}
					parts={parts}
				/>
				{expanded ? rights.map((right) => renderRight(control, right)) : null}
			</View>
		);
	};

	if (rows === null) {
		return null;
	}

	return (
		<>
			<ConsentSurfaceHeader>
				<ConsentSurfaceTitle>
					{uiText(text, 'dialog.title')}
				</ConsentSurfaceTitle>
				<Text style={parts.description}>{uiText(text, 'dialog.intro')}</Text>
			</ConsentSurfaceHeader>
			<ConsentSurfaceBody
				onVisible={deliverBody}
				testID="inth.prefs.body"
				visibleKey={shownKey}
			>
				{rows.purposes.map(renderRow)}
				{rows.objections.map(renderRow)}
				{rows.links.map(renderLink)}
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
					{DECISIONS.flatMap(
						(kind) =>
							envelope?.controls.filter((control) => control.kind === kind) ??
							[]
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
					disabled={busy}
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
 * Render the consent manager as a modal.
 *
 * Open it from your own state, or let {@link ConsentBanner} open it when the
 * subject taps customize. The save button writes the categories on screen and
 * nothing else, so a subject who changes one switch does not renew the receipts
 * behind the ones they never looked at.
 *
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
	hideBranding = false,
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
