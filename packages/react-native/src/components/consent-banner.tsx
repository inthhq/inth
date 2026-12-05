/**
 * The first-layer prompt: a notice where the policy allows notice, an opt-in
 * choice where it does not.
 *
 * The banner is an absolutely positioned layer over the app, never a row in its
 * layout, so the moment a policy resolves a prompt nothing on screen moves. It
 * reads lifecycle, prompt identity and copy, so a grant
 * made elsewhere in the app does not rerender it.
 */

import {
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState,
	useSyncExternalStore,
} from 'react';
import type { ReactNode } from 'react';
import { Linking, Text, View } from 'react-native';
import type { ViewStyle } from 'react-native';

import {
	useDismissNotice,
	useSaveConsents,
} from '../hooks/use-consent-actions';
import { useConsentSelector } from '../hooks/use-consent-selector';
import {
	useActiveConsentSession,
	useEnvelope,
	usePolicyAppearance,
	useSessionText,
} from '../hooks/use-consent-session';
import { useConsentStatus } from '../hooks/use-consent-status';
import { isStatusPromptOwed } from '../lib/consent-selectors.model';
import type { ConsentStatus } from '../lib/consent-selectors.model';
import { claimPrompt } from '../native/watch-without-native-ui';
import type {
	ConsentSnapshot,
	Envelope,
	EnvelopeControl,
	PolicyAppearance,
	PolicyContainer,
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
import { ConsentDialogContent, ConsentSessionContent } from './consent-dialog';
import type { ConsentIabTab } from './iab-display.model';
import { useConsentBrandingTag } from './internal/consent-branding-tag';
import {
	CONSENT_BUTTON_ROW_ITEM,
	ConsentButton,
	consentButtonLook,
} from './internal/consent-button';
import type { ConsentButtonLook } from './internal/consent-button';
import { ConsentCloseButton } from './internal/consent-close-button';
import {
	isConsentCopyEqual,
	selectConsentCopy,
} from './internal/consent-copy.model';
import type { ConsentCopy } from './internal/consent-copy.model';
import { ConsentIabFold, selectIabBanner } from './internal/consent-iab-fold';
import {
	ConsentSurface,
	ConsentSurfaceBody,
	ConsentSurfaceFooter,
	ConsentSurfaceHeader,
	ConsentSurfaceTitle,
	useConsentSurfaceFrame,
} from './internal/consent-surface';
import { panelClose, panelNoticeAction } from './internal/session-panel';
import {
	carriesNotice,
	deliverLinks,
	deliverSurface,
	persistentLinks,
} from './internal/session-rows';
import { useAnnounceOnOpen } from './internal/use-announce-on-open';
import { VisibleView } from './internal/visible-view';
import { OptOutConfirmation } from './opt-out-confirmation';
import type { ConsentPartStyles } from './theme/consent-theme-parts';
import type { ConsentTheme } from './theme/create-consent-theme';
import { policyActionLooks } from './theme/policy-appearance';
import type { ConsentActionLooks } from './theme/policy-appearance';
import { useConsentStyles } from './theme/use-consent-styles';
import type { ConsentStyles } from './theme/use-consent-styles';

/** The title and the Close × beside it, the × in the top trailing corner. */
const HEADER_ROW: ViewStyle = {
	alignItems: 'flex-start',
	flexDirection: 'row',
	gap: 12,
};

/** The title takes the width the × leaves. */
const HEADER_TITLE: ViewStyle = { flex: 1, minWidth: 0 };

/** Props for {@link ConsentBanner}. */
export interface ConsentBannerProps {
	/**
	 * Open the app's own finer controls.
	 *
	 * When omitted, Customize unfolds the settings in the banner itself, as the
	 * web banner does, which is what makes `<ConsentBanner />` on its own a
	 * complete prompt. Under an IAB TCF policy it unfolds the IAB preference
	 * centre.
	 */
	readonly onCustomize?: () => void;
	/** Per-part style overrides. */
	readonly styles?: ConsentPartStyles;
	/** Theme to render with, instead of the platform scheme. */
	readonly theme?: ConsentTheme;
}

interface ConsentBannerActionsProps {
	readonly busy: boolean;
	readonly commit: (
		choice: 'accept' | 'reject'
	) => Promise<boolean | undefined>;
	readonly copy: ConsentCopy;
	readonly customize: () => void;
	readonly notice: boolean;
}

const selectBannerPromptKey = (snapshot: ConsentSnapshot): string =>
	JSON.stringify([
		snapshot.promptRequirement.kind,
		snapshot.promptRequirement.kind === 'none'
			? null
			: snapshot.promptRequirement.reason,
		snapshot.resolution.policyId,
		snapshot.resolution.fingerprint,
		snapshot.subject?.subjectId,
		snapshot.subject?.externalId,
	]);

const ConsentBannerActions = ({
	busy,
	commit,
	copy,
	customize,
	notice,
}: ConsentBannerActionsProps): ReactNode => {
	const dismissNotice = useDismissNotice();
	const { parts } = useConsentSurfaceFrame();
	const [saveFailed, setSaveFailed] = useState(false);

	const decide = async (choice: 'accept' | 'reject'): Promise<void> => {
		setSaveFailed(false);
		try {
			const written = await commit(choice);
			if (written !== undefined) {
				setSaveFailed(!written);
			}
		} catch {
			setSaveFailed(true);
		}
	};

	useAnnounceOnOpen(saveFailed, copy.saveError);

	return (
		<>
			{saveFailed ? (
				<Text
					accessibilityRole="alert"
					style={parts.description}
				>
					{copy.saveError}
				</Text>
			) : null}
			{notice ? (
				// Customize before the acknowledgement, as the web notice puts it before dismiss.
				<View style={parts.row}>
					<ConsentButton
						kind="secondary"
						testID="inth.first-layer.customize"
						label={copy.customize}
						onPress={customize}
						parts={parts}
						style={CONSENT_BUTTON_ROW_ITEM}
					/>
					<ConsentButton
						label={copy.acknowledge}
						onPress={() => {
							dismissNotice();
						}}
						parts={parts}
						style={CONSENT_BUTTON_ROW_ITEM}
					/>
				</View>
			) : (
				<>
					{/*
					 * Customize leads on a row of its own, then the two decisions share the next
					 * row at equal width: the web's default layout (`defaultLayout` in
					 * `policy-actions.ts`) on a phone. The accent is on Customize rather than on
					 * the decisions: `primaryActions` defaults to `customize` so that reject and
					 * accept stay neutral together, which stops the prompt leaning on a subject
					 * either way. With all three in one flex row the labels decided the arithmetic
					 * instead: measured on a device, reject came out 724px wide against customize's
					 * 167, which left the action that opens the choices reading as a caption.
					 */}
					<ConsentButton
						disabled={busy}
						testID="inth.first-layer.customize"
						label={copy.customize}
						onPress={customize}
						parts={parts}
					/>
					<View style={parts.row}>
						<ConsentButton
							disabled={busy}
							kind="secondary"
							testID="inth.first-layer.reject-all"
							label={copy.rejectAll}
							onPress={() => {
								void decide('reject');
							}}
							parts={parts}
							style={CONSENT_BUTTON_ROW_ITEM}
						/>
						<ConsentButton
							disabled={busy}
							kind="secondary"
							testID="inth.first-layer.accept-all"
							label={copy.acceptAll}
							onPress={() => {
								void decide('accept');
							}}
							parts={parts}
							style={CONSENT_BUTTON_ROW_ITEM}
						/>
					</View>
				</>
			)}
		</>
	);
};

/**
 * Whether the banner shows, in which form, and its words: from the
 * session's first layer and the pack's wording alone under contract 2
 * (`firstLayer` set), from the native requirement and the package's copy
 * otherwise.
 *
 * @param firstLayer - The session's first layer, or `null` under contract 1.
 * @param status - The native lifecycle.
 * @param copy - The package's copy, read under contract 1 only.
 * @param text - The session's wording.
 * @returns What the banner renders.
 */
const bannerState = function bannerState(
	firstLayer: Envelope['firstLayer'] | null,
	status: ConsentStatus,
	copy: ConsentCopy,
	text: SessionText | null
) {
	const notice =
		firstLayer === null
			? status.promptRequirement.kind === 'notice'
			: firstLayer === 'notice';
	if (firstLayer !== null) {
		return {
			description: uiText(text, 'firstLayer.body'),
			notice,
			owed: firstLayer !== 'none',
			title: uiText(text, 'firstLayer.title'),
		};
	}
	return {
		description: notice ? copy.noticeDescription : copy.bannerDescription,
		notice,
		owed:
			isStatusPromptOwed(status) &&
			(status.activeUI === null || status.activeUI === 'banner'),
		title: notice ? copy.noticeTitle : copy.bannerTitle,
	};
};

/**
 * How the stock banner draws the site's container under contract 2. React
 * Native has no corner card or side drawer of its own, so it keeps this
 * minimal: a centred Card is the centred dialog (which blocks, as a centred
 * Card always does), and every other container is the banner layer over
 * the app.
 *
 * @param container - The envelope's container.
 * @returns The surface presentation.
 */
const presentationOf = (container: PolicyContainer): 'banner' | 'dialog' =>
	container.type === 'card' && container.position === 'center'
		? 'dialog'
		: 'banner';

/**
 * The banner's surface and the accessible name of its dismiss control: the
 * envelope's container and the pack's `control.close` under contract 2,
 * the banner layer and the package's copy otherwise.
 */
const bannerChrome = function bannerChrome(
	session: ConsentSession | null,
	envelope: Envelope | null,
	text: SessionText | null,
	copy: ConsentCopy
) {
	return session === null || envelope === null
		? { dismissLabel: copy.dismiss, presentation: 'banner' as const }
		: {
				dismissLabel: uiText(text, 'control.close'),
				presentation: presentationOf(envelope.container),
			};
};

/**
 * The first layer's looks from the policy's `buttonStyle` and `emphasis`, or
 * `null` when it sets neither and the stock looks stand.
 */
const sessionActionLooks = function sessionActionLooks(
	appearance: PolicyAppearance | null
): ConsentActionLooks | null {
	return appearance?.buttonStyle === undefined &&
		appearance?.emphasis === undefined
		? null
		: policyActionLooks(appearance);
};

interface ConsentBannerSessionActionsProps {
	readonly customize: () => void;
	/** Told once Close was recorded, so the banner steps aside. */
	readonly closed: () => void;
	readonly envelope: Envelope;
	readonly session: ConsentSession;
	readonly text: SessionText | null;
}

/**
 * Press a link on the first layer or the persistent row: the settings link
 * opens settings; the notice at collection records its press and opens the
 * privacy policy; a single right not yet exercised is exercised, and any
 * other right opens settings, where its status and lift are.
 */
const pressLink = function pressLink(
	session: ConsentSession,
	control: EnvelopeControl,
	customize: () => void,
	press: (control: EnvelopeControl, options: PressOptions) => void,
	source: PressOptions['source']
): void {
	if (control.kind === 'settings-link') {
		customize();
		return;
	}
	if (control.kind === 'notice-at-collection-link') {
		press(control, { source });
		const href = session.view?.legalLinks.privacyPolicy;
		if (href !== undefined) {
			void Linking.openURL(href);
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

/**
 * Whether the person closed the first layer the envelope owes now. A
 * recorded Close or Continue puts it away until the policy or the layer
 * changes, whoever pressed it: the banner's own ×, or a host's own Close
 * through `session.dismiss`. The session still owes it on the next launch.
 *
 * @param session - The active session, if any.
 * @param envelope - Its envelope, if any.
 * @returns Whether it is closed, and what to call once Close was recorded.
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
	// Core marks the layer a recorded dismissal put away, whoever pressed it.
	const read = useCallback(() => {
		const last = session?.dismissed;
		return last ? `${last.policy}|${last.firstLayer}` : undefined;
	}, [session]);
	const dismissed = useSyncExternalStore(subscribe, read, read);
	// Owing no first layer, the session ends the latch: one owed later is new.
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
 * The first layer on screen: the envelope's while the session owes one, and
 * a notice layer the person has not acted on yet after that. Delivering the
 * notice ends what the session owes, never the prompt on screen (spec
 * §10.4): it stays until the person acknowledges or closes it, or anything
 * is recorded meanwhile.
 *
 * @param session - The active session, if any.
 * @param envelope - Its envelope, if any.
 * @returns The layer to show, and what to call once the person acted on it.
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

/**
 * What the banner's body delivers once half on screen: it is the first
 * layer's notice, so its notices, while the layer is on screen with every
 * locked label; `null` otherwise.
 */
const firstLayerDelivery = function firstLayerDelivery(
	session: ConsentSession | null,
	envelope: Envelope | null,
	text: SessionText | null,
	owed: boolean
): (() => void) | null {
	if (session === null || envelope === null || !owed) {
		return null;
	}
	const first = envelope.controls.filter(
		(control) => control.layer === 'first'
	);
	if (!lockedWording(session, text, first)) {
		return null;
	}
	return () => {
		deliverSurface(session, envelope.notices, []);
	};
};

interface SessionLinkProps {
	readonly control: EnvelopeControl;
	readonly customize: () => void;
	readonly disabled?: boolean;
	readonly envelope: Envelope;
	readonly parts: ConsentStyles['parts'];
	readonly persistent?: boolean;
	readonly press: (control: EnvelopeControl, options: PressOptions) => void;
	readonly session: ConsentSession;
	readonly source: PressOptions['source'];
	readonly text: SessionText | null;
	/** Whether the surface has every locked label, so its links may count as delivered. */
	readonly worded: boolean;
}

/**
 * One link of the first layer or the persistent row. A link carrying a
 * notice counts as delivered by its own visibility; the settings link
 * carrying one shows that notice's `settingsLink.*` words, and counts only
 * with them. A locked link the wording has no text for renders nothing.
 */
const SessionLink = ({
	control,
	customize,
	disabled = false,
	envelope,
	parts,
	persistent = false,
	press,
	session,
	source,
	text,
	worded,
}: SessionLinkProps): ReactNode => {
	if (lockedTextMissing(text, control)) {
		return null;
	}
	if (control.kind === 'signal-status') {
		return <Text style={parts.description}>{controlLabel(text, control)}</Text>;
	}
	const disclosure =
		control.kind === 'settings-link' && control.notice !== undefined
			? slotsUnder(session, text, 'settingsLink.')
			: [];
	const label =
		disclosure.find(([id]) => id === 'settingsLink.label')?.[1].text ??
		(persistent
			? persistentLinkLabel(text, control)
			: controlLabel(text, control));
	const credits =
		worded &&
		carriesNotice(control) &&
		(control.kind !== 'settings-link' || disclosure.length > 0);
	const exercised = (control.exercised?.length ?? 0) > 0;
	return (
		<VisibleView
			onVisible={
				credits
					? () => {
							deliverLinks(session, envelope, [control]);
						}
					: null
			}
			testID={`inth.link.${control.id}`}
			visibleKey={control.notice?.version ?? envelope.notices.join(' ')}
		>
			<ConsentButton
				disabled={disabled}
				icon={control.icon}
				kind="link"
				label={label}
				onPress={() => {
					pressLink(session, control, customize, press, source);
				}}
				parts={parts}
			/>
			{disclosure
				.filter(([id]) => id !== 'settingsLink.label')
				.map(([id, slot]) => (
					<Text
						key={id}
						style={parts.description}
					>
						{slot.text}
					</Text>
				))}
			{exercised ? (
				<Text style={parts.description}>
					{uiText(text, 'status.exercised')}
				</Text>
			) : null}
		</VisibleView>
	);
};

/**
 * The contract-2 first layer, on the parts the contract-1 banner draws. A
 * choice gets reject (when the first layer must offer it) beside accept,
 * and Customize below; a notice gets its own action (link style: its right
 * link, else its settings link; it opens the options) beside OK. The
 * envelope's Close is the × in the header, and only when the site's
 * presentation offers it. First-layer objection switches and rights show
 * with the options Customize opens, never on the first layer itself; the
 * notice-at-collection link and the signal status follow the actions, each
 * notice-bearing link counting as delivered once it is half on screen
 * itself. A locked control the wording has no text for renders nothing to
 * press.
 *
 * @param props - Action props.
 * @returns The banner's actions.
 */
const ConsentBannerSessionActions = ({
	closed,
	customize,
	envelope,
	session,
	text,
}: ConsentBannerSessionActionsProps): ReactNode => {
	const { parts, theme } = useConsentSurfaceFrame();
	// The policy's button looks; with none, the stock kinds below stand.
	const looks = sessionActionLooks(usePolicyAppearance());
	const dress = (
		action: keyof ConsentActionLooks,
		stock: 'primary' | 'secondary'
	): ConsentButtonLook =>
		looks === null
			? { kind: stock }
			: consentButtonLook(looks[action], theme.colors);
	const [busy, setBusy] = useState(false);
	const [failure, setFailure] = useState<string | null>(null);
	const pending = useRef(false);
	useAnnounceOnOpen(failure !== null, failure ?? '');
	// What the banner shows, taken with what it was built under: each choice made in it carries this view.
	const view = useMemo<SessionCapture | undefined>(() => {
		const seen = session.capture();
		// A first layer kept on screen after the session moved on is not the view it captures now.
		return seen?.envelope.hash === envelope.hash ? seen : undefined;
	}, [envelope, session]);
	const first = envelope.controls.filter(
		(control) => control.layer === 'first'
	);
	// Rights are the options' rights rows; the notice reaches them through its action.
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
			// A notice layer whose notice was delivered meanwhile owes nothing to acknowledge.
			ok =
				result.ok ||
				(result.reason === 'not-in-envelope' && session.firstLayer === 'none');
			// The pack words a stale view; no other failure has words of its own.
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

	/** A first-layer decision: once recorded, the person acted on the layer. */
	const decide = async (control: EnvelopeControl): Promise<void> => {
		if (
			await record(() => session.press(control.id, { source: 'banner', view }))
		) {
			closed();
		}
	};

	/** Acknowledge the notice this layer showed, from the view that showed it. */
	const acknowledge = async (): Promise<void> => {
		if (await record(() => session.acknowledge({ source: 'banner', view }))) {
			closed();
		}
	};

	const button = (
		control: EnvelopeControl | undefined,
		testID: string,
		look: ConsentButtonLook
	): ReactNode =>
		control === undefined || lockedTextMissing(text, control) ? null : (
			<ConsentButton
				disabled={busy}
				kind={look.kind}
				label={controlLabel(text, control)}
				labelStyle={look.labelStyle}
				onPress={() => {
					void (control.kind === 'acknowledge'
						? acknowledge()
						: decide(control));
				}}
				parts={parts}
				style={[CONSENT_BUTTON_ROW_ITEM, look.style]}
				testID={testID}
			/>
		);
	const ofKind = (kind: EnvelopeControl['kind']) =>
		first.find(
			(control) => control.kind === kind && control.group === 'primary'
		);
	const settings = ofKind('settings-link');
	const customizeLook = dress('customize', 'primary');

	return (
		<>
			{failure === null ? null : (
				<Text
					accessibilityRole="alert"
					style={parts.description}
				>
					{failure}
				</Text>
			)}
			{envelope.firstLayer === 'notice' ? (
				<View style={parts.row}>
					{action === null || lockedTextMissing(text, action.control) ? null : (
						<ConsentButton
							disabled={busy}
							icon={action.control.icon}
							kind="link"
							label={action.label}
							onPress={customize}
							parts={parts}
							style={CONSENT_BUTTON_ROW_ITEM}
							testID="inth.first-layer.notice-action"
						/>
					)}
					{button(
						ofKind('acknowledge'),
						'inth.first-layer.acknowledge',
						dress('dismiss', 'secondary')
					)}
				</View>
			) : (
				<>
					{/* Customize leads; reject and accept follow as one equal pair. */}
					{settings === undefined ? null : (
						<ConsentButton
							disabled={busy}
							kind={customizeLook.kind}
							label={controlLabel(text, settings)}
							labelStyle={customizeLook.labelStyle}
							onPress={customize}
							parts={parts}
							style={customizeLook.style}
							testID="inth.first-layer.customize"
						/>
					)}
					<View style={parts.row}>
						{button(
							ofKind('reject-all'),
							'inth.first-layer.reject-all',
							dress('reject', 'secondary')
						)}
						{button(
							ofKind('accept-all'),
							'inth.first-layer.accept-all',
							dress('accept', 'secondary')
						)}
					</View>
				</>
			)}
			<View testID="inth.first-layer.links">
				{links.map((control) => (
					<SessionLink
						control={control}
						customize={customize}
						disabled={busy}
						envelope={envelope}
						key={control.id}
						parts={parts}
						press={press}
						session={session}
						source="banner"
						text={text}
						worded={worded}
					/>
				))}
			</View>
		</>
	);
};

interface ConsentBannerHeaderProps {
	/** Told once Close was recorded, so the banner steps aside. */
	readonly closed: () => void;
	/** The first layer on screen, or `null` (contract 1, or none owed). */
	readonly envelope: Envelope | null;
	readonly session: ConsentSession | null;
	readonly text: SessionText | null;
	readonly title: string;
}

/**
 * The banner's title, with the site's Close beside it when the envelope
 * offers it: an icon-only × in the top trailing corner (trailing mirrors in
 * a right-to-left layout), named by the pack's `control.close`. Pressing it
 * dismisses the prompt with `how: close`; what that records is the pack's
 * `onClose`. It is never a link or an action.
 *
 * @param props - Header props.
 * @returns The header.
 */
const ConsentBannerHeader = ({
	closed,
	envelope,
	session,
	text,
	title,
}: ConsentBannerHeaderProps): ReactNode => {
	const { parts } = useConsentSurfaceFrame();
	const closing = useRef(false);
	const close =
		session === null || envelope === null ? undefined : panelClose(envelope);
	if (
		session === null ||
		close === undefined ||
		lockedTextMissing(text, close)
	) {
		return (
			<ConsentSurfaceHeader>
				<ConsentSurfaceTitle>{title}</ConsentSurfaceTitle>
			</ConsentSurfaceHeader>
		);
	}
	const dismiss = async (): Promise<void> => {
		if (closing.current) {
			return;
		}
		closing.current = true;
		try {
			const result = await session.dismiss('close', { source: 'banner' });
			// A layer the session already ended (a notice delivered meanwhile) closes too.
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
		<ConsentSurfaceHeader>
			<View style={HEADER_ROW}>
				<View style={HEADER_TITLE}>
					<ConsentSurfaceTitle>{title}</ConsentSurfaceTitle>
				</View>
				<ConsentCloseButton
					label={controlLabel(text, close)}
					onPress={() => {
						void dismiss();
					}}
					parts={parts}
					testID="inth.first-layer.close"
				/>
			</View>
		</ConsentSurfaceHeader>
	);
};

interface ConsentPersistentLinksProps {
	readonly customize: () => void;
	readonly envelope: Envelope;
	readonly layer: ConsentStyles['bannerLayer'];
	readonly parts: ConsentStyles['parts'];
	readonly session: ConsentSession;
	readonly text: SessionText | null;
}

/**
 * The persistent links once the first layer is gone, or with none at all:
 * the same link buttons the banner ends with, on the banner's own layer,
 * so the settings link and the notice at collection stay reachable and
 * keep counting as delivered, each by its own visibility (spec §10.4).
 *
 * @param props - Link props.
 * @returns The links, when the envelope has any.
 */
const ConsentPersistentLinks = ({
	customize,
	envelope,
	layer,
	parts,
	session,
	text,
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
			pointerEvents="box-none"
			style={layer}
		>
			<View
				accessibilityLabel={uiText(text, 'links.label')}
				style={parts.row}
				testID="inth.persistent-links"
			>
				{links.map((control) => (
					<SessionLink
						control={control}
						customize={customize}
						envelope={envelope}
						key={control.id}
						parts={parts}
						persistent
						press={press}
						session={session}
						source="widget"
						text={text}
						worded={worded}
					/>
				))}
			</View>
		</View>
	);
};

interface ConsentBannerSettingsProps {
	readonly copy: ConsentCopy;
	/** Fold the settings back into the first layer. */
	readonly fold: () => void;
	readonly session: ConsentSession | null;
	readonly text: SessionText | null;
}

/**
 * The settings the banner unfolds into: the session's under contract 2, the
 * category list otherwise. A save that is written folds them back; the banner
 * then steps aside, as nothing is owed any more.
 */
const ConsentBannerSettings = ({
	copy,
	fold,
	session,
	text,
}: ConsentBannerSettingsProps): ReactNode =>
	session === null ? (
		<ConsentDialogContent
			copy={copy}
			fold={{ label: copy.close, onFold: fold }}
			onRequestClose={fold}
		/>
	) : (
		<ConsentSessionContent
			fold={{ label: uiText(text, 'dialog.close'), onFold: fold }}
			onRequestClose={fold}
			session={session}
		/>
	);

/**
 * Render the consent banner.
 *
 * Mount it once, inside the view that holds your screen. It shows itself while
 * the policy owes an interaction and unmounts itself once the subject has acted,
 * and it picks notice or opt-in copy from `promptRequirement.kind`.
 *
 * Pass `autoPresent={false}` to the provider when you render it, so the native
 * prompt does not open as well.
 *
 * @example
 * ```tsx
 * <InthProvider autoPresent={false}>
 *     <App />
 *     <ConsentBanner />
 * </InthProvider>
 * ```
 *
 * @param props - Banner props.
 * @returns The banner while a prompt is owed, and nothing otherwise.
 */
export const ConsentBanner = ({
	onCustomize,
	styles,
	theme,
}: ConsentBannerProps): ReactNode => {
	const saveConsents = useSaveConsents();
	const status = useConsentStatus();
	const client = useConsentClient();
	useEffect(() => claimPrompt(client), [client]);
	const promptKey = useConsentSelector(selectBannerPromptKey);
	const copy = useConsentSelector(selectConsentCopy, isConsentCopyEqual);
	const session = useActiveConsentSession();
	const live = useEnvelope();
	const text = useSessionText();
	const [envelope, release] = useHeldLayer(session, live);
	// Under contract 2 the envelope's container picks the surface; host props never do.
	const { dismissLabel, presentation } = bannerChrome(
		session,
		envelope,
		text,
		copy
	);
	// The banner's own type roles: its heading is larger than the copy under it.
	const surface = useConsentStyles({ presentation, styles, theme });
	// Customize unfolds the settings in this same card, as the web banner does:
	// there is no second surface to open.
	const [customizing, setCustomizing] = useState(false);
	const [tab, setTab] = useState<ConsentIabTab>('purposes');
	// An IAB TCF policy folds the IAB preference centre open instead.
	const iabBanner = useConsentSelector(selectIabBanner) && session === null;
	const [busy, setBusy] = useState(false);
	const pending = useRef(false);

	const commit = async (
		choice: 'accept' | 'reject'
	): Promise<boolean | undefined> => {
		if (pending.current) {
			return;
		}
		pending.current = true;
		setBusy(true);
		let written: boolean;
		try {
			const result = await saveConsents(choice === 'accept' ? 'all' : 'none');
			written = result.ok;
		} catch {
			written = false;
		}
		pending.current = false;
		setBusy(false);
		return written;
	};

	const state = bannerState(
		session === null ? null : (envelope?.firstLayer ?? 'none'),
		status,
		copy,
		text
	);
	const { description, notice, title } = state;
	const [layerClosed, closeLayer] = useClosedLayer(session, envelope);
	const owed = state.owed && !layerClosed;
	const deliverFirstLayer = firstLayerDelivery(session, envelope, text, owed);

	const customize = (): void => {
		if (onCustomize === undefined) {
			setCustomizing(true);
			return;
		}

		onCustomize();
	};
	const fold = (): void => {
		setCustomizing(false);
	};
	const unfold = (next: ConsentIabTab): void => {
		setTab(next);
		customize();
	};

	const { parts } = surface;

	const branding = useConsentBrandingTag(copy.securedBy, presentation, surface);

	// The settings or the first layer, when the banner is not IAB's.
	const prompt = customizing ? (
		<ConsentBannerSettings
			copy={copy}
			fold={fold}
			session={session}
			text={text}
		/>
	) : (
		<>
			<ConsentBannerHeader
				closed={() => {
					closeLayer();
					release();
				}}
				envelope={owed ? envelope : null}
				session={session}
				text={text}
				title={title}
			/>
			<ConsentSurfaceBody
				onVisible={deliverFirstLayer}
				testID="inth.first-layer.body"
				visibleKey={envelope?.notices.join(' ') ?? ''}
			>
				<Text style={parts.description}>{description}</Text>
			</ConsentSurfaceBody>
			<ConsentSurfaceFooter>
				{session === null || envelope === null ? (
					<ConsentBannerActions
						busy={busy}
						commit={commit}
						copy={copy}
						customize={customize}
						key={promptKey}
						notice={notice}
					/>
				) : (
					<ConsentBannerSessionActions
						closed={() => {
							closeLayer();
							release();
						}}
						customize={customize}
						envelope={envelope}
						key={envelope.controls[0]?.viewRevision}
						session={session}
						text={text}
					/>
				)}
			</ConsentSurfaceFooter>
		</>
	);

	return (
		<>
			<ConsentSurface
				branding={branding}
				dismissLabel={dismissLabel}
				instantExit
				label={title}
				onRequestClose={customizing ? fold : undefined}
				open={owed || customizing}
				presentation={presentation}
				styles={surface}
			>
				{iabBanner ? (
					<ConsentIabFold
						fold={fold}
						saveError={copy.saveError}
						tab={tab}
						unfold={unfold}
						unfolded={customizing}
					/>
				) : (
					prompt
				)}
			</ConsentSurface>
			{session === null || live === null || owed || customizing ? null : (
				<ConsentPersistentLinks
					customize={customize}
					envelope={live}
					layer={surface.bannerLayer}
					parts={parts}
					session={session}
					text={text}
				/>
			)}
			{/* The opt-out confirmation `useOptOut()` opens, as a centred card. */}
			<OptOutConfirmation
				onOpenPreferences={customize}
				styles={styles}
				theme={theme}
			/>
		</>
	);
};
