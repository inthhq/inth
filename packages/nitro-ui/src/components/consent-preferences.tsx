/**
 * Embeddable privacy preferences surface rendered with `nitro-ui-renderer`.
 *
 * Mount inside a Settings screen or inside {@link ConsentDialog}. Supports both
 * contract 1 (native `ConsentSnapshot`) and contract 2 (`<InthProvider session>`),
 * rendering purpose switches, nested vendor/operation switches, objection
 * switches, rights rows (including two-step lift confirmation), and legal links
 * from the active envelope.
 */

import { ScrollView, ScrollViewContent, Text, View } from 'nitro-ui-renderer';
import type { ReactNode } from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';

import { useConsentSafeArea, useSaveConsents, useSnapshot } from '../hooks';
import type { SaveConsentsInput } from '../hooks';
import {
	useActiveConsentSession,
	useEnvelope,
	useSessionDraftValues,
	useSessionText,
} from '../hooks/use-consent-session';
import type {
	CommitResult,
	Envelope,
	EnvelopeControl,
	PressResult,
} from '../protocol';
import type {
	AllConsentNames,
	OptionalConsentCategory,
} from '../protocol/consent-vocabulary.model';
import {
	CONSENT_CATEGORIES,
	OPTIONAL_CONSENT_CATEGORIES,
} from '../protocol/consent-vocabulary.model';
import { createSessionDraft, DRAFT_KINDS } from '../session/session-draft';
import {
	controlLabel,
	lockedTextMissing,
	lockedWording,
	uiText,
} from '../session/session-text';
import type { SessionText } from '../session/session-text';
import type { ConsentSession, SessionCapture } from '../session/types';
import { selectConsentCopy } from './internal/consent-copy.model';
import { DECISION_VARIANT, NitroButton } from './internal/nitro-button';
import { NitroSwitch } from './internal/nitro-switch';
import {
	panelCopy,
	pressPanelRight,
	sessionPanel,
} from './internal/session-panel';
import type {
	PanelCategory,
	PanelCopy,
	PanelRight,
} from './internal/session-panel';
import { usePendingLifts } from './internal/session-rights';
import { deliverLinks, deliverSurface } from './internal/session-rows';
import { getTextDirection } from './internal/text-direction';
import type { TextDirection } from './internal/text-direction';
import {
	defaultConsentTheme,
	useConsentThemeColors,
} from './theme/create-consent-theme';
import type {
	ConsentTheme,
	ConsentThemeColors,
} from './theme/create-consent-theme';

export interface ConsentPreferencesProps {
	/** Called after a contract-1 commit settles (whether accepted, rejected, or saved). */
	readonly onCommit?: (result: CommitResult) => void;
	/** Called when the user closes or completes preferences. */
	readonly onClose?: () => void;
	/** Called when a legal link (such as Notice at Collection) is pressed with its URL. */
	readonly onOpenUrl?: (url: string) => void;
	/** Override theme tokens. */
	readonly theme?: ConsentTheme;
}

const DECISIONS = ['reject-all', 'accept-all'] as const;

interface SessionObjectionRowProps {
	readonly busy: boolean;
	readonly category: PanelCategory;
	readonly colors: ConsentThemeColors;
	readonly control: EnvelopeControl;
	readonly direction: TextDirection;
	readonly onToggle: (control: EnvelopeControl, value: boolean) => void;
	readonly session: ConsentSession;
	readonly theme: ConsentTheme;
	readonly worded: boolean;
}

const SessionObjectionRow = ({
	busy,
	category,
	colors,
	control,
	direction,
	onToggle,
	session,
	theme,
	worded,
}: SessionObjectionRowProps): ReactNode => {
	// NitroUI views have no viewport visibility observer; deliver on mount while worded.
	useEffect(() => {
		if (worded) {
			deliverSurface(session, [], [control]);
		}
	}, [control, session, worded]);

	return (
		<View
			layout={{
				alignItems: 'center',
				borderWidth: 1,
				flexDirection: 'row',
				gap: theme.spacing.sm,
				justifyContent: 'space-between',
				padding: theme.spacing.md,
			}}
			style={{
				background: colors.surfaceHover,
				borderColor: colors.border,
				cornerRadius: theme.radius.md,
			}}
		>
			<View layout={{ flex: 1, gap: 4 }}>
				<Text
					color={colors.text}
					fontSize={theme.typography.fontSize.base}
					fontWeight="semibold"
				>
					{category.title}
				</Text>
				{category.description === '' ? null : (
					<Text
						color={colors.textMuted}
						fontSize={theme.typography.fontSize.sm}
					>
						{category.description}
					</Text>
				)}
			</View>
			<NitroSwitch
				colors={colors}
				direction={direction}
				disabled={category.disabled || busy}
				onValueChange={(next) => {
					onToggle(control, next);
				}}
				value={category.checked}
			/>
		</View>
	);
};

interface SessionCategoryRowProps {
	readonly alwaysOnLabel: string;
	readonly busy: boolean;
	readonly category: PanelCategory;
	readonly colors: ConsentThemeColors;
	readonly direction: TextDirection;
	readonly onToggle: (control: EnvelopeControl, value: boolean) => void;
	readonly session: ConsentSession;
	readonly text: SessionText | null;
	readonly theme: ConsentTheme;
	readonly worded: boolean;
}

const SessionCategoryRow = ({
	alwaysOnLabel,
	busy,
	category,
	colors,
	direction,
	onToggle,
	session,
	text,
	theme,
	worded,
}: SessionCategoryRowProps): ReactNode => {
	const { control } = category;
	if (control !== null && lockedTextMissing(text, control)) {
		return null;
	}
	if (control?.kind === 'objection-switch') {
		return (
			<SessionObjectionRow
				busy={busy}
				category={category}
				colors={colors}
				control={control}
				direction={direction}
				onToggle={onToggle}
				session={session}
				theme={theme}
				worded={worded}
			/>
		);
	}
	const vendors = category.vendors.filter(
		(vendor) => !lockedTextMissing(text, vendor.control)
	);
	return (
		<View
			layout={{
				borderWidth: 1,
				gap: theme.spacing.sm,
				padding: theme.spacing.md,
			}}
			style={{
				background: colors.surfaceHover,
				borderColor: colors.border,
				cornerRadius: theme.radius.md,
			}}
		>
			<View
				layout={{
					alignItems: 'center',
					flexDirection: 'row',
					gap: theme.spacing.sm,
					justifyContent: 'space-between',
				}}
			>
				<View layout={{ flex: 1, gap: 4 }}>
					<Text
						color={colors.text}
						fontSize={theme.typography.fontSize.base}
						fontWeight="semibold"
					>
						{category.title}
					</Text>
					{category.description === '' ? null : (
						<Text
							color={colors.textMuted}
							fontSize={theme.typography.fontSize.sm}
						>
							{category.description}
						</Text>
					)}
				</View>
				{category.alwaysOn ? (
					<Text
						color={colors.textMuted}
						fontSize={theme.typography.fontSize.sm}
						fontWeight="medium"
						layout={{ flexShrink: 0 }}
						textAlign="end"
					>
						{alwaysOnLabel}
					</Text>
				) : (
					<NitroSwitch
						colors={colors}
						direction={direction}
						disabled={category.disabled || busy}
						onValueChange={(next) => {
							if (control !== null) {
								onToggle(control, next);
							}
						}}
						value={category.checked}
					/>
				)}
			</View>
			{vendors.map((vendor) => (
				<View
					key={vendor.key}
					layout={{
						alignItems: 'center',
						flexDirection: 'row',
						gap: theme.spacing.sm,
						justifyContent: 'space-between',
						paddingLeft: theme.spacing.sm,
					}}
				>
					<View layout={{ flex: 1, gap: 2 }}>
						<Text
							color={colors.text}
							fontSize={theme.typography.fontSize.base}
						>
							{vendor.name}
						</Text>
						{vendor.purpose === '' ? null : (
							<Text
								color={colors.textMuted}
								fontSize={theme.typography.fontSize.sm}
							>
								{vendor.purpose}
							</Text>
						)}
					</View>
					<NitroSwitch
						colors={colors}
						direction={direction}
						disabled={vendor.disabled || busy}
						onValueChange={(next) => {
							onToggle(vendor.control, next);
						}}
						value={vendor.checked}
					/>
				</View>
			))}
		</View>
	);
};

interface SessionRightRowProps {
	readonly busy: boolean;
	readonly colors: ConsentThemeColors;
	readonly copy: PanelCopy;
	readonly onCancel: (requestId: string) => void;
	readonly onConfirm: (requestId: string) => void;
	readonly onPress: (right: PanelRight, option: 'protect' | 'allow') => void;
	readonly right: PanelRight;
	readonly theme: ConsentTheme;
}

const SessionRightRow = ({
	busy,
	colors,
	copy,
	onCancel,
	onConfirm,
	onPress,
	right,
	theme,
}: SessionRightRowProps): ReactNode => (
	<View
		layout={{
			borderWidth: 1,
			gap: theme.spacing.sm,
			padding: theme.spacing.md,
		}}
		style={{
			background: colors.surfaceHover,
			borderColor: colors.border,
			cornerRadius: theme.radius.md,
		}}
	>
		<View layout={{ gap: 4 }}>
			<Text
				color={colors.text}
				fontSize={theme.typography.fontSize.base}
				fontWeight="semibold"
			>
				{right.title}
			</Text>
			{right.description === '' ? null : (
				<Text
					color={colors.textMuted}
					fontSize={theme.typography.fontSize.sm}
				>
					{right.description}
				</Text>
			)}
		</View>
		<View layout={{ flexDirection: 'row', gap: theme.spacing.xs }}>
			<NitroButton
				colors={colors}
				disabled={busy || right.locked}
				label={copy.protect}
				onPress={() => {
					onPress(right, 'protect');
				}}
				theme={theme}
				variant={right.selected === 'protect' ? 'primary' : 'outline'}
			/>
			<NitroButton
				colors={colors}
				disabled={busy || right.locked}
				label={copy.allow}
				onPress={() => {
					onPress(right, 'allow');
				}}
				theme={theme}
				variant={right.selected === 'allow' ? 'primary' : 'outline'}
			/>
		</View>
		{right.confirming === undefined ? null : (
			<View layout={{ gap: theme.spacing.xs }}>
				<Text
					color={colors.text}
					fontSize={theme.typography.fontSize.base}
					fontWeight="semibold"
				>
					{copy.confirmTitle}
				</Text>
				{copy.confirmDescription === '' ? null : (
					<Text
						color={colors.textMuted}
						fontSize={theme.typography.fontSize.sm}
					>
						{copy.confirmDescription}
					</Text>
				)}
				<View layout={{ flexDirection: 'row', gap: theme.spacing.xs }}>
					<NitroButton
						colors={colors}
						disabled={busy}
						label={copy.confirmCancel}
						onPress={() => {
							if (right.confirming !== undefined) {
								onCancel(right.confirming.requestId);
							}
						}}
						theme={theme}
						variant="secondary"
					/>
					<NitroButton
						colors={colors}
						disabled={busy}
						label={copy.confirmAllow}
						onPress={() => {
							if (right.confirming !== undefined) {
								onConfirm(right.confirming.requestId);
							}
						}}
						theme={theme}
						variant="primary"
					/>
				</View>
			</View>
		)}
	</View>
);

interface SessionPreferencesLinkProps {
	readonly colors: ConsentThemeColors;
	readonly control: EnvelopeControl;
	readonly envelope: Envelope;
	readonly onOpenUrl: ((url: string) => void) | undefined;
	readonly session: ConsentSession;
	readonly text: SessionText | null;
	readonly theme: ConsentTheme;
	readonly view: SessionCapture | undefined;
	readonly worded: boolean;
}

const SessionPreferencesLink = ({
	colors,
	control,
	envelope,
	onOpenUrl,
	session,
	text,
	theme,
	view,
	worded,
}: SessionPreferencesLinkProps): ReactNode => {
	const missing = lockedTextMissing(text, control);
	// NitroUI views have no viewport visibility observer; deliver on mount while worded.
	useEffect(() => {
		if (!missing && worded && control.kind !== 'signal-status') {
			deliverLinks(session, envelope, [control]);
		}
	}, [control, envelope, missing, session, worded]);

	if (missing) {
		return null;
	}
	if (control.kind === 'signal-status') {
		return (
			<Text
				color={colors.textMuted}
				fontSize={theme.typography.fontSize.sm}
			>
				{controlLabel(text, control)}
			</Text>
		);
	}
	return (
		<NitroButton
			colors={colors}
			label={controlLabel(text, control)}
			onPress={() => {
				void session.press(control.id, { source: 'dialog', view });
				const href = session.view?.legalLinks.privacyPolicy;
				if (href !== undefined) {
					onOpenUrl?.(href);
				}
			}}
			theme={theme}
			variant="link"
		/>
	);
};

interface ConsentSessionPreferencesProps {
	readonly colors: ConsentThemeColors;
	readonly envelope: Envelope;
	readonly onClose: (() => void) | undefined;
	readonly onOpenUrl: ((url: string) => void) | undefined;
	readonly safeAreaBottom: number;
	readonly session: ConsentSession;
	readonly text: SessionText | null;
	readonly theme: ConsentTheme;
}

const ConsentSessionPreferences = ({
	colors,
	envelope,
	onClose,
	onOpenUrl,
	safeAreaBottom,
	session,
	text,
	theme,
}: ConsentSessionPreferencesProps): ReactNode => {
	const draft = useMemo(() => createSessionDraft(session), [session]);
	useEffect(
		() => () => {
			draft.reset();
		},
		[draft]
	);
	const staged = useSessionDraftValues(draft);
	const pendingOptBackIns = usePendingLifts(session);
	const [busy, setBusy] = useState(false);
	const [failure, setFailure] = useState<string | null>(null);
	const pending = useRef(false);

	const panel = sessionPanel(session, envelope, {
		pendingOptBackIns,
		staged,
		text,
	});
	const rightLinks = envelope.controls.filter(
		(control) => control.kind === 'right-link'
	);
	const shown = envelope.controls.filter(
		(control) =>
			control.layer === 'settings' ||
			rightLinks.includes(control) ||
			panel.links.includes(control)
	);
	const worded = lockedWording(session, text, shown);

	// NitroUI views have no viewport visibility observer; deliver surface notices on mount while worded.
	useEffect(() => {
		if (worded) {
			deliverSurface(session, envelope.notices, []);
		}
	}, [envelope, session, worded]);

	const view = useMemo<SessionCapture | undefined>(() => {
		const seen = session.capture();
		return seen?.envelope.hash === envelope.hash ? seen : undefined;
	}, [envelope, session]);

	const run = async (
		act: () => Promise<PressResult>,
		close: boolean
	): Promise<void> => {
		if (pending.current) {
			return;
		}
		pending.current = true;
		setBusy(true);
		setFailure(null);
		let ok = false;
		try {
			const result = await act();
			({ ok } = result);
			if (!result.ok && result.reason === 'stale-view') {
				setFailure(uiText(text, 'note.stale-view'));
			}
		} catch {
			// Nothing was recorded; the person can try again.
		}
		pending.current = false;
		setBusy(false);
		if (ok && close) {
			draft.reset();
			onClose?.();
		}
	};

	const toggle = (control: EnvelopeControl, value: boolean): void => {
		if (DRAFT_KINDS.has(control.kind)) {
			draft.set(control.id, value, view);
			return;
		}
		void run(
			() => session.press(control.id, { source: 'dialog', value, view }),
			false
		);
	};

	const pressRight = (right: PanelRight, option: 'protect' | 'allow'): void => {
		pressPanelRight(session, right, option, (control, options) => {
			void run(
				() => session.press(control, { ...options, source: 'dialog', view }),
				false
			);
		});
	};

	const decisions = DECISIONS.flatMap((kind) =>
		envelope.controls.filter(
			(control) => control.kind === kind && !lockedTextMissing(text, control)
		)
	);
	const copy = panelCopy(text);
	const alwaysOnLabel = copy.alwaysOn === '' ? 'Always on' : copy.alwaysOn;
	const direction = getTextDirection(session.view?.wording.language);
	const canSave = draft.canSave();
	const headed = panel.rights.length > 0 && panel.categories.length > 0;
	const saveLabel = uiText(text, 'control.save');

	return (
		<View
			layout={{ flex: 1 }}
			style={{ background: colors.surface }}
		>
			<ScrollView
				contentInsetAdjustmentBehavior="never"
				layout={{ flex: 1 }}
			>
				<ScrollViewContent
					layout={{
						gap: theme.spacing.md,
						paddingBottom: theme.spacing.lg,
						paddingHorizontal: theme.spacing.lg,
						paddingTop: theme.spacing.lg,
					}}
				>
					<Text
						color={colors.text}
						fontSize={theme.typography.fontSize.lg}
						fontWeight="bold"
					>
						{uiText(text, 'dialog.title')}
					</Text>
					<Text
						color={colors.textMuted}
						fontSize={theme.typography.fontSize.base}
					>
						{uiText(text, 'dialog.intro')}
					</Text>
					{failure === null || failure === '' ? null : (
						<Text
							color={colors.textMuted}
							fontSize={theme.typography.fontSize.sm}
						>
							{failure}
						</Text>
					)}
					{headed ? (
						<Text
							color={colors.text}
							fontSize={theme.typography.fontSize.base}
							fontWeight="bold"
						>
							{uiText(text, 'dialog.heading.rights')}
						</Text>
					) : null}
					{panel.rights.map((right) =>
						lockedTextMissing(text, right.control) ? null : (
							<SessionRightRow
								busy={busy}
								colors={colors}
								copy={copy}
								key={`${right.control.id}|${right.key}`}
								onCancel={(requestId) => {
									session.cancel(requestId);
								}}
								onConfirm={(requestId) => {
									void run(
										() => session.confirm(requestId, { source: 'dialog' }),
										false
									);
								}}
								onPress={pressRight}
								right={right}
								theme={theme}
							/>
						)
					)}
					{headed ? (
						<Text
							color={colors.text}
							fontSize={theme.typography.fontSize.base}
							fontWeight="bold"
						>
							{uiText(text, 'dialog.heading.choices')}
						</Text>
					) : null}
					<View layout={{ gap: theme.spacing.sm }}>
						{panel.categories.map((category) => (
							<SessionCategoryRow
								alwaysOnLabel={alwaysOnLabel}
								busy={busy}
								category={category}
								colors={colors}
								direction={direction}
								key={category.key}
								onToggle={toggle}
								session={session}
								text={text}
								theme={theme}
								worded={worded}
							/>
						))}
					</View>
					{panel.links.length === 0 ? null : (
						<View layout={{ gap: theme.spacing.xs }}>
							{panel.links.map((control) => (
								<SessionPreferencesLink
									colors={colors}
									control={control}
									envelope={envelope}
									key={control.id}
									onOpenUrl={onOpenUrl}
									session={session}
									text={text}
									theme={theme}
									view={view}
									worded={worded}
								/>
							))}
						</View>
					)}
				</ScrollViewContent>
			</ScrollView>
			<View
				layout={{
					borderWidth: 1,
					gap: theme.spacing.xs,
					paddingBottom: safeAreaBottom + theme.spacing.md,
					paddingHorizontal: theme.spacing.lg,
					paddingTop: theme.spacing.md,
				}}
				style={{
					background: colors.surface,
					borderColor: colors.border,
				}}
			>
				{saveLabel === '' ? null : (
					<NitroButton
						colors={colors}
						disabled={busy || !canSave}
						label={saveLabel}
						onPress={() => {
							void run(() => draft.save({ source: 'dialog' }), true);
						}}
						theme={theme}
						variant="primary"
					/>
				)}
				{decisions.length === 0 ? null : (
					<View layout={{ flexDirection: 'row', gap: theme.spacing.xs }}>
						{decisions.map((control) => (
							<NitroButton
								colors={colors}
								disabled={busy}
								key={control.id}
								label={controlLabel(text, control)}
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
								theme={theme}
								variant={DECISION_VARIANT}
							/>
						))}
					</View>
				)}
			</View>
		</View>
	);
};

interface DraftEdits {
	readonly revision: number;
	readonly values: Partial<Record<OptionalConsentCategory, boolean>>;
}

export const ConsentPreferences = ({
	onClose,
	onCommit,
	onOpenUrl,
	theme = defaultConsentTheme,
}: ConsentPreferencesProps): ReactNode => {
	const snapshot = useSnapshot();
	const activeSession = useActiveConsentSession();
	const envelope = useEnvelope();
	const sessionText = useSessionText();
	const saveConsents = useSaveConsents();
	const safeArea = useConsentSafeArea();
	const colors = useConsentThemeColors(theme);
	const [busy, setBusy] = useState(false);
	const [errorMessage, setErrorMessage] = useState<string | null>(null);
	const [edits, setEdits] = useState<DraftEdits>(() => ({
		revision: snapshot.revision,
		values: {},
	}));

	const visibleCategories = useMemo<readonly AllConsentNames[]>(() => {
		const scope = snapshot.consentCategories;
		if (scope === null) {
			return CONSENT_CATEGORIES;
		}
		return CONSENT_CATEGORIES.filter(
			(category) => category === 'necessary' || scope.includes(category)
		);
	}, [snapshot.consentCategories]);

	// An IAB TCF policy's settings are the native IAB screens; see
	// `use-native-iab-screens.ts`. Open them with presentPreferences().
	if (activeSession === null && snapshot.model === 'iab') {
		return null;
	}

	if (activeSession !== null) {
		if (envelope === null) {
			return null;
		}
		return (
			<ConsentSessionPreferences
				colors={colors}
				envelope={envelope}
				onClose={onClose}
				onOpenUrl={onOpenUrl}
				safeAreaBottom={safeArea.bottom}
				session={activeSession}
				text={sessionText}
				theme={theme}
			/>
		);
	}

	// Reset local draft overrides automatically whenever the native snapshot revision advances.
	const activeEdits = edits.revision === snapshot.revision ? edits.values : {};
	const draft: Record<OptionalConsentCategory, boolean> = {
		analytics: activeEdits.analytics ?? snapshot.effectivePermissions.analytics,
		experience:
			activeEdits.experience ?? snapshot.effectivePermissions.experience,
		functionality:
			activeEdits.functionality ?? snapshot.effectivePermissions.functionality,
		marketing: activeEdits.marketing ?? snapshot.effectivePermissions.marketing,
	};

	const copy = selectConsentCopy(snapshot);
	const direction = getTextDirection(snapshot.translations?.language);

	const commitAction = async (input: SaveConsentsInput): Promise<void> => {
		if (busy) {
			return;
		}
		setBusy(true);
		setErrorMessage(null);
		try {
			const result = await saveConsents(input);
			onCommit?.(result);
			if (result.ok) {
				onClose?.();
			} else {
				setErrorMessage(copy.saveError);
			}
			setBusy(false);
		} catch (error: unknown) {
			setErrorMessage(error instanceof Error ? error.message : copy.saveError);
			setBusy(false);
		}
	};

	const saveExplicit = (): void => {
		const consents: Partial<Record<OptionalConsentCategory, boolean>> = {};
		for (const category of OPTIONAL_CONSENT_CATEGORIES) {
			if (visibleCategories.includes(category)) {
				consents[category] = draft[category];
			}
		}
		void commitAction(consents);
	};

	return (
		<View
			layout={{ flex: 1 }}
			style={{ background: colors.surface }}
		>
			<ScrollView
				contentInsetAdjustmentBehavior="never"
				layout={{ flex: 1 }}
			>
				<ScrollViewContent
					layout={{
						gap: theme.spacing.md,
						paddingBottom: theme.spacing.lg,
						paddingHorizontal: theme.spacing.lg,
						paddingTop: theme.spacing.lg,
					}}
				>
					<Text
						color={colors.text}
						fontSize={theme.typography.fontSize.lg}
						fontWeight="bold"
					>
						{copy.dialogTitle}
					</Text>
					<Text
						color={colors.textMuted}
						fontSize={theme.typography.fontSize.base}
					>
						{copy.dialogDescription}
					</Text>
					{errorMessage === null ? null : (
						<Text
							color={colors.textMuted}
							fontSize={theme.typography.fontSize.sm}
						>
							{errorMessage}
						</Text>
					)}
					<View layout={{ gap: theme.spacing.sm }}>
						{visibleCategories.map((category) => {
							const locked = category === 'necessary';
							const categoryCopy = copy.categories[category];
							const checked = locked ? true : draft[category];
							return (
								<View
									key={category}
									layout={{
										alignItems: 'center',
										borderWidth: 1,
										flexDirection: 'row',
										gap: theme.spacing.sm,
										justifyContent: 'space-between',
										padding: theme.spacing.md,
									}}
									style={{
										background: colors.surfaceHover,
										borderColor: colors.border,
										cornerRadius: theme.radius.md,
									}}
								>
									<View layout={{ flex: 1, gap: 4 }}>
										<Text
											color={colors.text}
											fontSize={theme.typography.fontSize.base}
											fontWeight="semibold"
										>
											{categoryCopy.title}
										</Text>
										<Text
											color={colors.textMuted}
											fontSize={theme.typography.fontSize.sm}
										>
											{categoryCopy.description}
										</Text>
									</View>
									{locked ? (
										<Text
											color={colors.textMuted}
											fontSize={theme.typography.fontSize.sm}
											fontWeight="medium"
											layout={{ flexShrink: 0 }}
											textAlign="end"
										>
											{copy.alwaysOn}
										</Text>
									) : (
										<NitroSwitch
											colors={colors}
											direction={direction}
											disabled={busy}
											onValueChange={(next) => {
												setEdits((current) => {
													const base =
														current.revision === snapshot.revision
															? { ...current.values }
															: {};
													base[category] = next;
													return {
														revision: snapshot.revision,
														values: base,
													};
												});
											}}
											value={checked}
										/>
									)}
								</View>
							);
						})}
					</View>
				</ScrollViewContent>
			</ScrollView>
			<View
				layout={{
					borderWidth: 1,
					gap: theme.spacing.xs,
					paddingBottom: safeArea.bottom + theme.spacing.md,
					paddingHorizontal: theme.spacing.lg,
					paddingTop: theme.spacing.md,
				}}
				style={{
					background: colors.surface,
					borderColor: colors.border,
				}}
			>
				<NitroButton
					colors={colors}
					disabled={busy}
					label={copy.save}
					onPress={saveExplicit}
					theme={theme}
					variant="primary"
				/>
				<View layout={{ flexDirection: 'row', gap: theme.spacing.xs }}>
					<NitroButton
						colors={colors}
						disabled={busy}
						label={copy.rejectAll}
						onPress={() => {
							void commitAction('none');
						}}
						theme={theme}
						variant={DECISION_VARIANT}
					/>
					<NitroButton
						colors={colors}
						disabled={busy}
						label={copy.acceptAll}
						onPress={() => {
							void commitAction('all');
						}}
						theme={theme}
						variant={DECISION_VARIANT}
					/>
				</View>
			</View>
		</View>
	);
};
