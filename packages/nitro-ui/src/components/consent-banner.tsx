/**
 * Bottom-docked consent banner rendered with `nitro-ui-renderer` views.
 *
 * Use with `<InthProvider autoPresent={false}>` when you want a NitroUI-rendered
 * banner instead of the stock SwiftUI / Compose native screens. Supports both
 * contract 1 (native `ConsentSnapshot`) and contract 2 (`<InthProvider session>`),
 * rendering every envelope control and reporting notice delivery when visible.
 */

import { Text, View } from 'nitro-ui-renderer';
import type { ReactNode } from 'react';
import {
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState,
	useSyncExternalStore,
} from 'react';

import {
	useConsentSafeArea,
	useDismissNotice,
	useSaveConsents,
	useSnapshot,
} from '../hooks';
import {
	useActiveConsentSession,
	useConsentBranding,
	useEnvelope,
	usePolicyAppearance,
	useSessionText,
} from '../hooks/use-consent-session';
import { isPromptOwed } from '../lib/consent-selectors.model';
import { claimPrompt } from '../native/watch-without-native-ui';
import type {
	CommitResult,
	Envelope,
	EnvelopeControl,
	PressResult,
} from '../protocol';
import { useConsentClient } from '../provider/consent-client-context';
import { firstLayerLatch, latchHolds } from '../session/first-layer-latch';
import {
	controlLabel,
	lockedTextMissing,
	lockedWording,
	persistentLinkLabel,
	slotsUnder,
	uiText,
} from '../session/session-text';
import type { SessionText } from '../session/session-text';
import type {
	ConsentSession,
	PressOptions,
	SessionCapture,
} from '../session/types';
import { ConsentDialog } from './consent-dialog';
import { ConsentBrandingTag } from './internal/consent-branding-tag';
import { selectConsentCopy } from './internal/consent-copy.model';
import { NitroButton } from './internal/nitro-button';
import { NitroPressable } from './internal/nitro-pressable';
import { panelClose, panelNoticeAction } from './internal/session-panel';
import {
	carriesNotice,
	deliverLinks,
	deliverSurface,
	persistentLinks,
} from './internal/session-rows';
import { useAnnounceOnOpen } from './internal/use-announce-on-open';
import { useNativeIabPrompt } from './internal/use-native-iab-screens';
import {
	defaultConsentTheme,
	useConsentThemeColors,
} from './theme/create-consent-theme';
import type {
	ConsentTheme,
	ConsentThemeColors,
} from './theme/create-consent-theme';
import {
	DEFAULT_ACTION_LOOKS,
	mergePolicyAppearance,
	policyActionLooks,
} from './theme/policy-appearance';
import type { ConsentActionLook } from './theme/policy-appearance';

export interface ConsentBannerProps {
	/** Force visibility regardless of `promptRequirement` (useful for previews). */
	readonly open?: boolean;
	/** Called when the person taps "Customize" / "Manage preferences". */
	readonly onCustomize?: () => void;
	/** Called after a contract-1 commit settles. */
	readonly onCommit?: (result: CommitResult) => void;
	/** Called when a legal link (such as Notice at Collection) is pressed with its URL. */
	readonly onOpenUrl?: (url: string) => void;
	/** Override theme tokens. */
	readonly theme?: ConsentTheme;
}

/**
 * Whether the person closed the first layer the envelope owes now. A recorded
 * Close or Continue puts it away until the policy or the layer changes.
 */
const useClosedLayer = function useClosedLayer(
	session: ConsentSession | null,
	envelope: Envelope | null
): readonly [boolean, () => void] {
	const [closedFor, setClosedFor] = useState<string | null>(null);
	const subscribe = useCallback(
		(listener: () => void) =>
			session === null ? () => undefined : session.subscribe(listener),
		[session]
	);
	const read = useCallback(() => {
		const last = session?.dismissed;
		return last ? `${last.policy}|${last.firstLayer}` : undefined;
	}, [session]);
	const dismissed = useSyncExternalStore(subscribe, read, read);
	if (closedFor !== null && session !== null && !latchHolds(session)) {
		setClosedFor(null);
	}
	const latch =
		session === null || envelope === null
			? null
			: firstLayerLatch(session, envelope);
	const owedNow =
		session === null || envelope === null
			? null
			: `${session.policy?.hash ?? ''}|${envelope.firstLayer}`;
	return [
		(latch !== null && closedFor === latch) ||
			(owedNow !== null && dismissed === owedNow),
		() => {
			setClosedFor(latch);
		},
	];
};

/**
 * The first layer on screen: the envelope's while the session owes one, and a
 * notice layer the person has not acted on yet after that (delivering a notice
 * ends what the session owes, never the prompt on screen; spec §10.4).
 */
const useHeldLayer = function useHeldLayer(
	session: ConsentSession | null,
	envelope: Envelope | null
): readonly [Envelope | null, () => void] {
	const policy = session?.policy?.hash ?? null;
	const seq = session?.state.seq ?? 0;
	const [held, setHeld] = useState<{
		readonly envelope: Envelope;
		readonly policy: string | null;
		readonly seq: number;
	} | null>(null);
	const live =
		envelope !== null && envelope.firstLayer !== 'none' ? envelope : null;
	if (
		live !== null &&
		(held?.envelope !== live || held.policy !== policy || held.seq !== seq)
	) {
		setHeld({ envelope: live, policy, seq });
	}
	const kept =
		held !== null &&
		held.envelope.firstLayer === 'notice' &&
		held.policy === policy &&
		held.seq === seq
			? held.envelope
			: null;
	return [
		live ?? kept,
		() => {
			setHeld(null);
		},
	];
};

const pressLink = function pressLink(
	session: ConsentSession,
	control: EnvelopeControl,
	customize: () => void,
	press: (control: EnvelopeControl, options: PressOptions) => void,
	source: PressOptions['source'],
	onOpenUrl: ((url: string) => void) | undefined
): void {
	if (control.kind === 'settings-link') {
		customize();
		return;
	}
	if (control.kind === 'notice-at-collection-link') {
		press(control, { source });
		const href = session.view?.legalLinks.privacyPolicy;
		if (href !== undefined) {
			onOpenUrl?.(href);
		}
		return;
	}
	const [right, ...others] = control.rights ?? [];
	if (
		right !== undefined &&
		others.length === 0 &&
		control.exercised?.includes(right) !== true
	) {
		press(control, { right, source });
		return;
	}
	customize();
};

interface SessionLinkProps {
	readonly colors: ConsentThemeColors;
	readonly control: EnvelopeControl;
	readonly customize: () => void;
	readonly disabled?: boolean;
	readonly envelope: Envelope;
	readonly onOpenUrl: ((url: string) => void) | undefined;
	readonly persistent?: boolean;
	readonly press: (control: EnvelopeControl, options: PressOptions) => void;
	readonly session: ConsentSession;
	readonly source: PressOptions['source'];
	readonly text: SessionText | null;
	readonly theme: ConsentTheme;
	readonly worded: boolean;
}

const SessionLink = ({
	colors,
	control,
	customize,
	disabled = false,
	envelope,
	onOpenUrl,
	persistent = false,
	press,
	session,
	source,
	text,
	theme,
	worded,
}: SessionLinkProps): ReactNode => {
	const missing = lockedTextMissing(text, control);
	const disclosure =
		control.kind === 'settings-link' && control.notice !== undefined
			? slotsUnder(session, text, 'settingsLink.')
			: [];
	const credits =
		!missing &&
		worded &&
		carriesNotice(control) &&
		(control.kind !== 'settings-link' || disclosure.length > 0);
	// NitroUI views have no viewport visibility observer; banner links are pinned to the viewport and deliver on mount.
	useEffect(() => {
		if (credits) {
			deliverLinks(session, envelope, [control]);
		}
	}, [control, credits, envelope, session]);

	if (missing) {
		return null;
	}
	if (control.kind === 'signal-status') {
		return (
			<Text
				color={colors.textMuted}
				fontSize={theme.typography.captionSize}
			>
				{controlLabel(text, control)}
			</Text>
		);
	}
	const label =
		disclosure.find(([id]) => id === 'settingsLink.label')?.[1].text ??
		(persistent
			? persistentLinkLabel(text, control)
			: controlLabel(text, control));
	const exercised = (control.exercised?.length ?? 0) > 0;

	return (
		<View layout={{ gap: 4 }}>
			<NitroButton
				colors={colors}
				disabled={disabled}
				label={label}
				onPress={() => {
					pressLink(session, control, customize, press, source, onOpenUrl);
				}}
				theme={theme}
				variant="link"
			/>
			{disclosure
				.filter(([id]) => id !== 'settingsLink.label')
				.map(([id, slot]) => (
					<Text
						color={colors.textMuted}
						fontSize={theme.typography.captionSize}
						key={id}
					>
						{slot.text}
					</Text>
				))}
			{exercised ? (
				<Text
					color={colors.textMuted}
					fontSize={theme.typography.captionSize}
				>
					{uiText(text, 'status.exercised')}
				</Text>
			) : null}
		</View>
	);
};

interface ConsentBannerHeaderProps {
	readonly closed: () => void;
	readonly colors: ConsentThemeColors;
	readonly envelope: Envelope | null;
	readonly session: ConsentSession | null;
	readonly text: SessionText | null;
	readonly theme: ConsentTheme;
	readonly title: string;
}

const ConsentBannerHeader = ({
	closed,
	colors,
	envelope,
	session,
	text,
	theme,
	title,
}: ConsentBannerHeaderProps): ReactNode => {
	const closing = useRef(false);
	const close =
		session === null || envelope === null ? undefined : panelClose(envelope);

	if (
		session === null ||
		close === undefined ||
		lockedTextMissing(text, close)
	) {
		return (
			<Text
				color={colors.text}
				fontSize={theme.typography.titleSize}
				fontWeight="bold"
			>
				{title}
			</Text>
		);
	}

	const dismiss = async (): Promise<void> => {
		if (closing.current) {
			return;
		}
		closing.current = true;
		try {
			const result = await session.dismiss('close', { source: 'banner' });
			if (
				result.ok ||
				(result.reason === 'not-in-envelope' && session.firstLayer === 'none')
			) {
				closed();
			}
		} catch {
			// Nothing was recorded; the person can press again.
		}
		closing.current = false;
	};

	const closeLabel = controlLabel(text, close);

	return (
		<View
			layout={{
				alignItems: 'center',
				flexDirection: 'row',
				gap: theme.spacing.sm,
				justifyContent: 'space-between',
			}}
		>
			<View layout={{ flex: 1 }}>
				<Text
					color={colors.text}
					fontSize={theme.typography.titleSize}
					fontWeight="bold"
				>
					{title}
				</Text>
			</View>
			<NitroPressable
				layout={{
					alignItems: 'center',
					justifyContent: 'center',
					minHeight: 36,
					paddingHorizontal: theme.spacing.xs,
				}}
				onPress={() => {
					void dismiss();
				}}
			>
				<Text
					color={colors.textMuted}
					fontSize={theme.typography.captionSize}
					fontWeight="semibold"
				>
					{closeLabel === '' ? '×' : closeLabel}
				</Text>
			</NitroPressable>
		</View>
	);
};

interface ConsentBannerSessionActionsProps {
	readonly closed: () => void;
	readonly colors: ConsentThemeColors;
	readonly customize: () => void;
	readonly envelope: Envelope;
	readonly onOpenUrl: ((url: string) => void) | undefined;
	readonly session: ConsentSession;
	readonly text: SessionText | null;
	readonly theme: ConsentTheme;
}

const ConsentBannerSessionActions = ({
	closed,
	colors,
	customize,
	envelope,
	onOpenUrl,
	session,
	text,
	theme,
}: ConsentBannerSessionActionsProps): ReactNode => {
	const [busy, setBusy] = useState(false);
	const [failure, setFailure] = useState<string | null>(null);
	const pending = useRef(false);

	const view = useMemo<SessionCapture | undefined>(() => {
		const seen = session.capture();
		return seen?.envelope.hash === envelope.hash ? seen : undefined;
	}, [envelope, session]);

	const first = envelope.controls.filter(
		(control) => control.layer === 'first'
	);
	const links = first.filter(
		(control) => control.group === 'links' && control.kind !== 'right-link'
	);
	const worded = lockedWording(session, text, first);
	const action = panelNoticeAction(envelope, text);

	const record = async (act: () => Promise<PressResult>): Promise<boolean> => {
		if (pending.current) {
			return false;
		}
		pending.current = true;
		setBusy(true);
		setFailure(null);
		let ok = false;
		try {
			const result = await act();
			ok =
				result.ok ||
				(result.reason === 'not-in-envelope' && session.firstLayer === 'none');
			if (!ok && !result.ok && result.reason === 'stale-view') {
				setFailure(uiText(text, 'note.stale-view'));
			}
		} catch {
			// Nothing was recorded; the person can press again.
		}
		pending.current = false;
		setBusy(false);
		return ok;
	};

	const press = (control: EnvelopeControl, options: PressOptions = {}) => {
		void record(() =>
			session.press(control.id, {
				source: 'banner',
				view,
				...options,
			})
		);
	};

	const decide = async (control: EnvelopeControl): Promise<void> => {
		if (
			await record(() => session.press(control.id, { source: 'banner', view }))
		) {
			closed();
		}
	};

	const acknowledge = async (): Promise<void> => {
		if (await record(() => session.acknowledge({ source: 'banner', view }))) {
			closed();
		}
	};

	const ofKind = (kind: EnvelopeControl['kind']) =>
		first.find(
			(control) => control.kind === kind && control.group === 'primary'
		);

	const button = (
		control: EnvelopeControl | undefined,
		look: ConsentActionLook
	): ReactNode =>
		control === undefined || lockedTextMissing(text, control) ? null : (
			<NitroButton
				colors={colors}
				disabled={busy}
				label={controlLabel(text, control)}
				look={look}
				onPress={() => {
					void (control.kind === 'acknowledge'
						? acknowledge()
						: decide(control));
				}}
				theme={theme}
			/>
		);

	const settings = ofKind('settings-link');
	// The policy's button looks, or the stock ones.
	const looks = policyActionLooks(usePolicyAppearance());

	return (
		<View layout={{ gap: theme.spacing.xs }}>
			{failure === null || failure === '' ? null : (
				<Text
					color={colors.error}
					fontSize={theme.typography.captionSize}
				>
					{failure}
				</Text>
			)}
			{envelope.firstLayer === 'notice' ? (
				<View layout={{ flexDirection: 'row', gap: theme.spacing.xs }}>
					{action === null || lockedTextMissing(text, action.control) ? null : (
						<NitroButton
							colors={colors}
							disabled={busy}
							label={action.label}
							onPress={customize}
							theme={theme}
							variant="link"
						/>
					)}
					{button(ofKind('acknowledge'), looks.dismiss)}
				</View>
			) : (
				<View layout={{ gap: theme.spacing.xs }}>
					{/* Customize leads in the accent; reject and accept follow as one equal pair. */}
					{settings === undefined ||
					lockedTextMissing(text, settings) ? null : (
						<NitroButton
							colors={colors}
							disabled={busy}
							label={controlLabel(text, settings)}
							look={looks.customize}
							onPress={customize}
							theme={theme}
						/>
					)}
					<View layout={{ flexDirection: 'row', gap: theme.spacing.xs }}>
						{button(ofKind('reject-all'), looks.reject)}
						{button(ofKind('accept-all'), looks.accept)}
					</View>
				</View>
			)}
			{links.length === 0 ? null : (
				<View
					layout={{
						flexDirection: 'row',
						flexWrap: 'wrap',
						gap: theme.spacing.xs,
					}}
				>
					{links.map((control) => (
						<SessionLink
							colors={colors}
							control={control}
							customize={customize}
							disabled={busy}
							envelope={envelope}
							key={control.id}
							onOpenUrl={onOpenUrl}
							press={press}
							session={session}
							source="banner"
							text={text}
							theme={theme}
							worded={worded}
						/>
					))}
				</View>
			)}
		</View>
	);
};

interface ConsentPersistentLinksProps {
	readonly bottomInset: number;
	readonly colors: ConsentThemeColors;
	readonly customize: () => void;
	readonly envelope: Envelope;
	readonly onOpenUrl: ((url: string) => void) | undefined;
	readonly session: ConsentSession;
	readonly text: SessionText | null;
	readonly theme: ConsentTheme;
}

const ConsentPersistentLinks = ({
	bottomInset,
	colors,
	customize,
	envelope,
	onOpenUrl,
	session,
	text,
	theme,
}: ConsentPersistentLinksProps): ReactNode => {
	const links = persistentLinks(session, envelope);
	const worded = lockedWording(session, text, links);
	if (links.length === 0) {
		return null;
	}
	const press = (control: EnvelopeControl, options: PressOptions) => {
		void session.press(control.id, {
			view: session.capture() ?? undefined,
			...options,
		});
	};
	return (
		<View
			layout={{
				bottom: 0,
				flexDirection: 'row',
				flexWrap: 'wrap',
				gap: theme.spacing.xs,
				left: 0,
				paddingBottom: bottomInset + theme.spacing.sm,
				paddingHorizontal: theme.spacing.md,
				paddingTop: theme.spacing.xs,
				position: 'absolute',
				right: 0,
			}}
		>
			{links.map((control) => (
				<SessionLink
					colors={colors}
					control={control}
					customize={customize}
					envelope={envelope}
					key={control.id}
					onOpenUrl={onOpenUrl}
					persistent
					press={press}
					session={session}
					source="widget"
					text={text}
					theme={theme}
					worded={worded}
				/>
			))}
		</View>
	);
};

interface ConsentBannerLegacyActionsProps {
	readonly busy: boolean;
	readonly colors: ConsentThemeColors;
	readonly copy: ReturnType<typeof selectConsentCopy>;
	readonly customize: () => void;
	readonly dismissNotice: () => void;
	readonly errorMessage: string | null;
	readonly isNotice: boolean;
	readonly runAction: (choice: 'all' | 'none') => Promise<void>;
	readonly theme: ConsentTheme;
}

const ConsentBannerLegacyActions = ({
	busy,
	colors,
	copy,
	customize,
	dismissNotice,
	errorMessage,
	isNotice,
	runAction,
	theme,
}: ConsentBannerLegacyActionsProps): ReactNode => (
	<>
		{errorMessage === null ? null : (
			<Text
				color={colors.error}
				fontSize={theme.typography.captionSize}
			>
				{errorMessage}
			</Text>
		)}
		{isNotice ? (
			// Customize before the acknowledgement, as the web notice puts it before dismiss.
			<View layout={{ flexDirection: 'row', gap: theme.spacing.xs }}>
				<NitroButton
					colors={colors}
					disabled={busy}
					label={copy.customize}
					onPress={customize}
					theme={theme}
					variant="secondary"
				/>
				<NitroButton
					colors={colors}
					disabled={busy}
					label={copy.acknowledge}
					look={DEFAULT_ACTION_LOOKS.dismiss}
					onPress={dismissNotice}
					theme={theme}
				/>
			</View>
		) : (
			<View layout={{ gap: theme.spacing.xs }}>
				{/* Customize leads in the accent; reject and accept follow as one equal pair. */}
				<NitroButton
					colors={colors}
					disabled={busy}
					label={copy.customize}
					look={DEFAULT_ACTION_LOOKS.customize}
					onPress={customize}
					theme={theme}
				/>
				<View layout={{ flexDirection: 'row', gap: theme.spacing.xs }}>
					<NitroButton
						colors={colors}
						disabled={busy}
						label={copy.rejectAll}
						look={DEFAULT_ACTION_LOOKS.reject}
						onPress={() => {
							void runAction('none');
						}}
						theme={theme}
					/>
					<NitroButton
						colors={colors}
						disabled={busy}
						label={copy.acceptAll}
						look={DEFAULT_ACTION_LOOKS.accept}
						onPress={() => {
							void runAction('all');
						}}
						theme={theme}
					/>
				</View>
			</View>
		)}
	</>
);

const resolveBannerText = (
	isContract2: boolean,
	isNotice: boolean,
	sessionText: SessionText | null,
	copy: ReturnType<typeof selectConsentCopy>
): { readonly description: string; readonly title: string } => {
	if (isContract2) {
		return {
			description: uiText(sessionText, 'firstLayer.body'),
			title: uiText(sessionText, 'firstLayer.title'),
		};
	}
	return {
		description: isNotice ? copy.noticeDescription : copy.bannerDescription,
		title: isNotice ? copy.noticeTitle : copy.bannerTitle,
	};
};

const resolveBannerVisibility = (
	activeSession: ConsentSession | null,
	envelope: Envelope | null,
	live: Envelope | null,
	layerClosed: boolean,
	snapshot: ReturnType<typeof useSnapshot>,
	open: boolean | undefined,
	customizing: boolean
) => {
	const isContract2 = activeSession !== null;
	// An IAB TCF policy's first layer is the native folding IAB banner.
	const iab = !isContract2 && snapshot.model === 'iab';
	const activeEnvelope = open === true ? (envelope ?? live) : envelope;
	const isNotice = isContract2
		? activeEnvelope?.firstLayer === 'notice'
		: snapshot.promptRequirement.kind === 'notice';
	const promptOwed = isContract2
		? envelope !== null && envelope.firstLayer !== 'none' && !layerClosed
		: isPromptOwed(snapshot);
	const visible = (open ?? promptOwed) && !customizing && !iab;
	const showPersistentLinks =
		open !== false && isContract2 && live !== null && !visible && !customizing;
	return {
		activeEnvelope,
		iab,
		iabOwed: iab && (open ?? promptOwed),
		isContract2,
		isNotice,
		showPersistentLinks,
		visible,
	};
};

export const ConsentBanner = ({
	onCommit,
	onCustomize,
	onOpenUrl,
	open,
	theme: appTheme = defaultConsentTheme,
}: ConsentBannerProps): ReactNode => {
	const client = useConsentClient();
	// The policy's appearance under the app's theme; the app's own fields win.
	const appearance = usePolicyAppearance();
	const branding = useConsentBranding();
	const theme = useMemo(
		() => mergePolicyAppearance(appTheme, appearance),
		[appTheme, appearance]
	);
	const snapshot = useSnapshot();
	const activeSession = useActiveConsentSession();
	const live = useEnvelope();
	const sessionText = useSessionText();
	const saveConsents = useSaveConsents();
	const dismissNotice = useDismissNotice();
	const safeArea = useConsentSafeArea();
	const colors = useConsentThemeColors(theme);
	const [customizing, setCustomizing] = useState(false);
	const [busy, setBusy] = useState(false);
	const [errorMessage, setErrorMessage] = useState<string | null>(null);

	// Tell `watchWithoutNativeUI` that a JavaScript prompt surface is mounted.
	useEffect(() => claimPrompt(client), [client]);

	const [envelope, release] = useHeldLayer(activeSession, live);
	const [layerClosed, closeLayer] = useClosedLayer(activeSession, envelope);

	const copy = selectConsentCopy(snapshot);
	const {
		activeEnvelope,
		iab,
		iabOwed,
		isContract2,
		isNotice,
		showPersistentLinks,
		visible,
	} = resolveBannerVisibility(
		activeSession,
		envelope,
		live,
		layerClosed,
		snapshot,
		open,
		customizing
	);

	const firstControls =
		activeEnvelope === null
			? []
			: activeEnvelope.controls.filter((control) => control.layer === 'first');
	const bodyWorded =
		activeSession !== null &&
		activeEnvelope !== null &&
		lockedWording(activeSession, sessionText, firstControls);

	// NitroUI views have no viewport visibility observer; the banner is pinned to the viewport and delivers on mount.
	useEffect(() => {
		if (
			visible &&
			activeSession !== null &&
			activeEnvelope !== null &&
			bodyWorded
		) {
			deliverSurface(activeSession, activeEnvelope.notices, []);
		}
	}, [activeEnvelope, activeSession, bodyWorded, visible]);

	const customize = (): void => {
		if (onCustomize !== undefined) {
			onCustomize();
			return;
		}
		setCustomizing(true);
	};

	const { description, title } = resolveBannerText(
		isContract2,
		isNotice,
		sessionText,
		copy
	);

	useAnnounceOnOpen(visible, title);
	useNativeIabPrompt(client, iabOwed);

	const runAction = async (choice: 'all' | 'none'): Promise<void> => {
		if (busy) {
			return;
		}
		setBusy(true);
		setErrorMessage(null);
		try {
			const result = await saveConsents(choice);
			onCommit?.(result);
			if (!result.ok) {
				setErrorMessage(copy.saveError);
			}
			setBusy(false);
		} catch (error: unknown) {
			setErrorMessage(error instanceof Error ? error.message : copy.saveError);
			setBusy(false);
		}
	};

	const handleSessionClose = (): void => {
		closeLayer();
		release();
	};

	return (
		<>
			{visible ? (
				<View
					layout={{
						bottom: 0,
						left: 0,
						paddingBottom: safeArea.bottom + theme.spacing.md,
						paddingHorizontal: theme.spacing.md,
						paddingTop: theme.spacing.md,
						position: 'absolute',
						right: 0,
					}}
				>
					<ConsentBrandingTag
						branding={branding}
						colors={colors}
						label={copy.securedBy}
						onOpenUrl={onOpenUrl}
						theme={theme}
					/>
					<View
						layout={{
							borderWidth: 1,
							gap: theme.spacing.sm,
							padding: theme.spacing.lg,
						}}
						style={{
							background: colors.background,
							borderColor: colors.border,
							cornerRadius: theme.radius.lg,
						}}
					>
						<ConsentBannerHeader
							closed={handleSessionClose}
							colors={colors}
							envelope={activeEnvelope}
							session={activeSession}
							text={sessionText}
							theme={theme}
							title={title}
						/>
						<Text
							color={colors.textMuted}
							fontSize={theme.typography.bodySize}
						>
							{description}
						</Text>
						{activeSession !== null && activeEnvelope !== null ? (
							<ConsentBannerSessionActions
								closed={handleSessionClose}
								colors={colors}
								customize={customize}
								envelope={activeEnvelope}
								key={activeEnvelope.controls[0]?.viewRevision}
								onOpenUrl={onOpenUrl}
								session={activeSession}
								text={sessionText}
								theme={theme}
							/>
						) : (
							<ConsentBannerLegacyActions
								busy={busy}
								colors={colors}
								copy={copy}
								customize={customize}
								dismissNotice={dismissNotice}
								errorMessage={errorMessage}
								isNotice={isNotice}
								runAction={runAction}
								theme={theme}
							/>
						)}
					</View>
				</View>
			) : null}
			{showPersistentLinks && activeSession !== null && live !== null ? (
				<ConsentPersistentLinks
					bottomInset={safeArea.bottom}
					colors={colors}
					customize={customize}
					envelope={live}
					onOpenUrl={onOpenUrl}
					session={activeSession}
					text={sessionText}
					theme={theme}
				/>
			) : null}
			{onCustomize === undefined && !iab ? (
				<ConsentDialog
					onClose={() => {
						setCustomizing(false);
					}}
					onCommit={onCommit}
					onOpenUrl={onOpenUrl}
					open={customizing}
					theme={theme}
				/>
			) : null}
		</>
	);
};
