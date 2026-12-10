/**
 * The consent prompt rendered with `nitro-ui-renderer` views: a full page by
 * default, as the stock SwiftUI and Compose first layers are, or a card at the
 * bottom of the screen over the app when the app asks for one.
 *
 * Use with `<InthProvider autoPresent={false}>` when you want a NitroUI-rendered
 * prompt instead of the stock SwiftUI / Compose native screens. Supports both
 * contract 1 (native `ConsentSnapshot`) and contract 2 (`<InthProvider session>`),
 * rendering every envelope control and reporting notice delivery when visible.
 */

import { ScrollView, ScrollViewContent, Text, View } from 'nitro-ui-renderer';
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
import { ConsentPreferences } from './consent-preferences';
import { ConsentBrandingTag } from './internal/consent-branding-tag';
import { ConsentCloseButton } from './internal/consent-close-button';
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
import { OptOutConfirmation } from './opt-out-confirmation';
import {
	defaultConsentTheme,
	useConsentThemeColors,
} from './theme/create-consent-theme';
import type {
	ConsentPresentation,
	ConsentTheme,
	ConsentThemeColors,
} from './theme/create-consent-theme';
import {
	DEFAULT_ACTION_LOOKS,
	mergePolicyAppearance,
	policyActionLooks,
} from './theme/policy-appearance';
import type { ConsentActionLook } from './theme/policy-appearance';

/** The app identity a full page shows above its title. */
export interface ConsentBannerBrand {
	/** The app's name. NitroUI draws no images, so the name stands for the logo. */
	readonly name?: string;
}

export type { ConsentPresentation };

export interface ConsentBannerProps {
	/**
	 * The app identity above a full page's title. Without a `name`, the page
	 * shows the Inth wordmark, unless the Inth backend's branding is `none`,
	 * which shows none.
	 */
	readonly brand?: ConsentBannerBrand;
	/** Force visibility regardless of `promptRequirement` (useful for previews). */
	readonly open?: boolean;
	/**
	 * `fullPage`, the default, is a full page; `card` is a card at the bottom of
	 * the screen over the app. The policy's layout settings don't apply on
	 * mobile, but its blocking rule does: a blocking first layer has no × and
	 * the card dims the app; one that does not block gets a × that closes it
	 * without recording a choice, and the card leaves the app usable.
	 */
	readonly presentation?: ConsentPresentation;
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
				fontSize={theme.typography.fontSize.sm}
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
						fontSize={theme.typography.fontSize.sm}
						key={id}
					>
						{slot.text}
					</Text>
				))}
			{exercised ? (
				<Text
					color={colors.textMuted}
					fontSize={theme.typography.fontSize.sm}
				>
					{uiText(text, 'status.exercised')}
				</Text>
			) : null}
		</View>
	);
};

interface ConsentBannerCloseProps {
	/** Told once the layer closed, so the banner steps aside. */
	readonly closed: () => void;
	readonly colors: ConsentThemeColors;
	readonly envelope: Envelope | null;
	/** Whether the × sits on the full-page surface (uses safe-area offsets). */
	readonly page: boolean;
	readonly safeArea: ReturnType<typeof useConsentSafeArea>;
	readonly session: ConsentSession | null;
	readonly text: SessionText | null;
	readonly theme: ConsentTheme;
}

/**
 * The first layer's ×, at the top end of the page or the card, only on a layer
 * that does not block the app. It sends the site's Close where the envelope
 * offers it (what that records is the pack's `onClose`); otherwise it closes
 * the layer and records nothing, so the choice stays owed.
 *
 * @param props - Close props.
 * @returns The ×.
 */
const ConsentBannerClose = ({
	closed,
	colors,
	envelope,
	page,
	safeArea,
	session,
	text,
	theme,
}: ConsentBannerCloseProps): ReactNode => {
	const closing = useRef(false);
	const control =
		session === null || envelope === null ? undefined : panelClose(envelope);
	const site =
		control === undefined || lockedTextMissing(text, control)
			? undefined
			: control;

	const dismiss = async (): Promise<void> => {
		if (session === null || closing.current) {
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

	return (
		<ConsentCloseButton
			colors={colors}
			layout={{
				position: 'absolute',
				right: (page ? safeArea.right : 0) + theme.spacing.xs,
				top: (page ? safeArea.top : 0) + theme.spacing.xs,
			}}
			onPress={() => {
				if (site === undefined) {
					closed();
					return;
				}
				void dismiss();
			}}
			theme={theme}
		/>
	);
};

/** The room a title leaves for the × at the top end. */
const CLOSE_ROOM = 44;

/** A full page's title: larger than the card's, as the native pages set it. */
const PAGE_TITLE_SCALE = 1.5;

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
					color={colors.textMuted}
					fontSize={theme.typography.fontSize.sm}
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
					{/* Reject and accept as one equal pair, then Customize in the accent below, as on the web on a phone. */}
					<View layout={{ flexDirection: 'row', gap: theme.spacing.xs }}>
						{button(ofKind('reject-all'), looks.reject)}
						{button(ofKind('accept-all'), looks.accept)}
					</View>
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
				color={colors.textMuted}
				fontSize={theme.typography.fontSize.sm}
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
				{/* Reject and accept as one equal pair, then Customize in the accent below, as on the web on a phone. */}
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
				<NitroButton
					colors={colors}
					disabled={busy}
					label={copy.customize}
					look={DEFAULT_ACTION_LOOKS.customize}
					onPress={customize}
					theme={theme}
				/>
			</View>
		)}
	</>
);

const resolveBannerText = (
	isContract2: boolean,
	isNotice: boolean,
	sessionText: SessionText | null,
	copy: ReturnType<typeof selectConsentCopy>
): {
	readonly description: string;
	readonly settingsTitle: string;
	readonly title: string;
} => {
	if (isContract2) {
		return {
			description: uiText(sessionText, 'firstLayer.body'),
			settingsTitle: uiText(sessionText, 'dialog.title'),
			title: uiText(sessionText, 'firstLayer.title'),
		};
	}
	return {
		description: isNotice ? copy.noticeDescription : copy.bannerDescription,
		// The heading ConsentPreferences draws, as ConsentDialog announces it.
		settingsTitle: copy.dialogTitle,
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
	// A layer the × closed stays away, under either contract.
	const promptOwed =
		!layerClosed &&
		(isContract2
			? envelope !== null && envelope.firstLayer !== 'none'
			: isPromptOwed(snapshot));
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

/** The prompt's identity: a × that recorded nothing keeps it away until it changes. */
const promptKeyOf = (snapshot: ReturnType<typeof useSnapshot>): string =>
	JSON.stringify([
		snapshot.promptRequirement.kind,
		snapshot.resolution.policyId,
		snapshot.resolution.fingerprint,
	]);

/**
 * A contract-1 prompt the × closed, recording nothing: it stays away until
 * another is owed. Under contract 2 the session's latch does this instead.
 */
const useClosedPrompt = function useClosedPrompt(
	session: ConsentSession | null,
	snapshot: ReturnType<typeof useSnapshot>
): readonly [boolean, () => void] {
	const [closedFor, setClosedFor] = useState<string | null>(null);
	const key = promptKeyOf(snapshot);
	return [
		session === null && closedFor === key,
		() => {
			setClosedFor(key);
		},
	];
};

/**
 * Whether a choice blocks the app: the envelope's `blocking` under contract 2,
 * the native layout's otherwise. Without either it blocks, so nothing shown as
 * a gate turns into something the person can pass.
 */
const blocksApp = (
	envelope: Envelope | null,
	snapshot: ReturnType<typeof useSnapshot>
): boolean =>
	envelope?.blocking ?? snapshot.resolution.layout?.blocking ?? true;

/**
 * The app's name above a full page's title, else the Inth wordmark while the
 * backend's branding credits Inth. Branding `none` with no name shows none.
 */
const PageBrand = ({
	brand,
	branding,
	colors,
	theme,
}: {
	readonly brand: ConsentBannerBrand | undefined;
	readonly branding: ReturnType<typeof useConsentBranding>;
	readonly colors: ConsentThemeColors;
	readonly theme: ConsentTheme;
}): ReactNode => {
	const name = brand?.name ?? (branding === 'none' ? undefined : 'INTH');
	return name === undefined ? null : (
		<Text
			color={colors.text}
			fontSize={theme.typography.fontSize.base}
			fontWeight="bold"
			textAlign="center"
		>
			{name}
		</Text>
	);
};

/** The fold control's words: the pack's `dialog.close`, else Close. */
const foldLabelOf = (
	session: ConsentSession | null,
	text: SessionText | null
): string => {
	const words = session === null ? '' : uiText(text, 'dialog.close');
	return words === '' ? 'Close' : words;
};

/**
 * The settings Customize unfolds in the page or the card, under a control that
 * folds them back. A save folds them too; the banner then steps aside, as
 * nothing is owed any more.
 */
const UnfoldedSettings = ({
	colors,
	fold,
	label,
	onCommit,
	onOpenUrl,
	theme,
}: {
	readonly colors: ConsentThemeColors;
	readonly fold: () => void;
	readonly label: string;
	readonly onCommit: ((result: CommitResult) => void) | undefined;
	readonly onOpenUrl: ((url: string) => void) | undefined;
	readonly theme: ConsentTheme;
}): ReactNode => (
	<View layout={{ flex: 1, gap: theme.spacing.xs }}>
		<NitroPressable
			layout={{
				alignItems: 'flex-start',
				justifyContent: 'center',
				minHeight: 44,
				paddingHorizontal: theme.spacing.sm,
			}}
			onPress={fold}
		>
			<Text
				color={colors.text}
				fontSize={theme.typography.fontSize.base}
				fontWeight="semibold"
			>
				{label}
			</Text>
		</NitroPressable>
		<ConsentPreferences
			onClose={fold}
			onCommit={onCommit}
			onOpenUrl={onOpenUrl}
			theme={theme}
		/>
	</View>
);

interface SurfaceParts {
	readonly actions: ReactNode;
	readonly close: ReactNode;
	readonly colors: ConsentThemeColors;
	readonly heading: ReactNode;
	/** The "Consent by" pill, which floats 8 above the footer or the card. */
	readonly pill: ReactNode;
	readonly safeArea: ReturnType<typeof useConsentSafeArea>;
	/** The settings Customize unfolded in place, or `null` on the first layer. */
	readonly settings: ReactNode;
	readonly text: ReactNode;
	readonly theme: ConsentTheme;
}

/**
 * The full page: the heading and text scroll above a footer that stays put,
 * with the "Consent by" pill 8 above the footer at its end side, in a band of
 * its own. It covers the app, so it draws no scrim.
 */
const FullPage = ({
	actions,
	close,
	colors,
	heading,
	pill,
	safeArea,
	settings,
	text,
	theme,
}: SurfaceParts): ReactNode => (
	<View
		layout={{
			bottom: 0,
			left: 0,
			paddingBottom: safeArea.bottom,
			paddingTop: safeArea.top,
			position: 'absolute',
			right: 0,
			top: 0,
		}}
		style={{ background: colors.surface }}
	>
		{settings ?? (
			<>
				<ScrollView layout={{ flex: 1 }}>
					<ScrollViewContent
						layout={{
							gap: theme.spacing.md,
							paddingHorizontal: theme.spacing.lg,
							paddingTop: theme.spacing.lg * 3,
						}}
					>
						{heading}
						{text}
					</ScrollViewContent>
				</ScrollView>
				{/*
				 * A band of its own between the body and the footer. Hung off the
				 * padded footer with `bottom: 100%`, the pill was drawn behind
				 * Customize, and the body's last line could scroll under it.
				 */}
				<View layout={{ paddingHorizontal: theme.spacing.lg }}>{pill}</View>
				<View
					layout={{
						gap: theme.spacing.xs,
						paddingHorizontal: theme.spacing.lg,
						paddingVertical: theme.spacing.md,
					}}
				>
					{actions}
				</View>
				{close}
			</>
		)}
	</View>
);

/**
 * The card at the bottom of the screen, over the app. A blocking card dims the
 * app behind it; one that does not block leaves the app usable around it. The
 * "Consent by" pill floats 8 above the card's top edge at its end side.
 */
const BottomCard = ({
	actions,
	blocks,
	close,
	colors,
	heading,
	pill,
	safeArea,
	settings,
	text,
	theme,
}: SurfaceParts & { readonly blocks: boolean }): ReactNode => {
	const card = (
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
			{pill}
			<View
				layout={{
					borderWidth: 1,
					gap: theme.spacing.sm,
					padding: theme.spacing.lg,
				}}
				style={{
					background: colors.surface,
					borderColor: colors.border,
					cornerRadius: theme.radius.lg,
				}}
			>
				{settings ?? (
					<>
						{heading}
						{text}
						{actions}
						{close}
					</>
				)}
			</View>
		</View>
	);
	return blocks ? (
		<View
			layout={{ bottom: 0, left: 0, position: 'absolute', right: 0, top: 0 }}
			style={{ background: colors.overlay }}
		>
			{card}
		</View>
	) : (
		card
	);
};

interface ConsentBannerSurfaceProps extends Omit<
	SurfaceParts,
	'heading' | 'text'
> {
	readonly blocks: boolean;
	readonly brand: ConsentBannerBrand | undefined;
	readonly branding: ReturnType<typeof useConsentBranding>;
	readonly description: string;
	/** Whether the first layer, or the settings it unfolded, is on screen. */
	readonly open: boolean;
	/** The full page; the card otherwise. */
	readonly page: boolean;
	readonly title: string;
}

/**
 * The page or the card, with the heading and text set for it: on the page,
 * the brand over a large title, both centred, and the text centred under
 * them; on the card, the title and text at the start edge. Either leaves room
 * for the × beside the title.
 */
const ConsentBannerSurface = ({
	blocks,
	brand,
	branding,
	close,
	description,
	open,
	page,
	title,
	...parts
}: ConsentBannerSurfaceProps): ReactNode => {
	if (!open) {
		return null;
	}
	const { colors, theme } = parts;
	const room = close === null ? 0 : CLOSE_ROOM;
	const align = page ? 'center' : 'start';
	const heading = (
		<View
			layout={
				page
					? {
							alignItems: 'center',
							gap: theme.spacing.xs,
							paddingHorizontal: room,
						}
					: { gap: theme.spacing.xs, paddingRight: room }
			}
		>
			{page ? (
				<PageBrand
					brand={brand}
					branding={branding}
					colors={colors}
					theme={theme}
				/>
			) : null}
			<Text
				color={colors.text}
				fontSize={
					page
						? Math.round(theme.typography.fontSize.lg * PAGE_TITLE_SCALE)
						: theme.typography.fontSize.lg
				}
				fontWeight="bold"
				textAlign={align}
			>
				{title}
			</Text>
		</View>
	);
	const text = (
		<Text
			color={colors.textMuted}
			fontSize={theme.typography.fontSize.base}
			textAlign={align}
		>
			{description}
		</Text>
	);
	return page ? (
		<FullPage
			{...parts}
			close={close}
			heading={heading}
			text={text}
		/>
	) : (
		<BottomCard
			{...parts}
			blocks={blocks}
			close={close}
			heading={heading}
			text={text}
		/>
	);
};

export const ConsentBanner = ({
	brand,
	onCommit,
	onCustomize,
	onOpenUrl,
	open,
	presentation = 'fullPage',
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
	const [promptClosed, closePrompt] = useClosedPrompt(activeSession, snapshot);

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
		layerClosed || promptClosed,
		snapshot,
		open,
		customizing
	);
	// A notice never blocks; a choice blocks as the envelope or the native layout says.
	const blocks = !isNotice && blocksApp(activeEnvelope, snapshot);
	// Customize unfolds the settings in this same page or card.
	const unfolded = customizing && onCustomize === undefined && !iab;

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

	const { description, settingsTitle, title } = resolveBannerText(
		isContract2,
		isNotice,
		sessionText,
		copy
	);

	useAnnounceOnOpen(visible, title);
	// Unfolded settings replace the first layer as a dialog would, so the reader
	// moves to them under the heading ConsentPreferences draws.
	useAnnounceOnOpen(unfolded, settingsTitle, 'screen');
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
	const handleClose = (): void => {
		if (activeSession === null) {
			closePrompt();
			return;
		}
		handleSessionClose();
	};
	const pillAbove = (
		<ConsentBrandingTag
			branding={branding}
			colors={colors}
			label={copy.securedBy}
			onOpenUrl={onOpenUrl}
			theme={theme}
		/>
	);

	const actions =
		activeSession !== null && activeEnvelope !== null ? (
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
		);
	const closes = visible && !blocks;
	const close = closes ? (
		<ConsentBannerClose
			closed={handleClose}
			colors={colors}
			envelope={activeEnvelope}
			page={presentation !== 'card'}
			safeArea={safeArea}
			session={activeSession}
			text={sessionText}
			theme={theme}
		/>
	) : null;
	const settings = unfolded ? (
		<UnfoldedSettings
			colors={colors}
			fold={() => {
				setCustomizing(false);
			}}
			label={foldLabelOf(activeSession, sessionText)}
			onCommit={onCommit}
			onOpenUrl={onOpenUrl}
			theme={theme}
		/>
	) : null;

	return (
		<>
			<ConsentBannerSurface
				actions={actions}
				blocks={blocks}
				brand={brand}
				branding={branding}
				close={close}
				colors={colors}
				description={description}
				open={visible || unfolded}
				page={presentation !== 'card'}
				pill={pillAbove}
				safeArea={safeArea}
				settings={settings}
				theme={theme}
				title={title}
			/>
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
			<OptOutConfirmation
				onOpenPreferences={customize}
				theme={theme}
			/>
		</>
	);
};
