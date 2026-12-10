/**
 * The first-layer prompt: a notice where the policy allows notice, an opt-in
 * choice where it does not.
 *
 * It is a full page by default, under every policy, as the stock SwiftUI and
 * Compose first layers are: the app's logo and a large title, centred, the
 * text scrolling under them, and a footer that stays put with Customize over
 * Reject all and Accept all. An app can ask for a card at the bottom of the
 * screen over the app instead. The policy's layout settings never choose
 * between them; its blocking rule still decides whether the app stays usable.
 * It reads lifecycle, prompt identity and copy, so a grant made elsewhere in
 * the app does not rerender it.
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
import { Image, Linking, PixelRatio, Text, View } from 'react-native';
import type { ImageSourcePropType, ImageStyle, TextStyle } from 'react-native';

import {
	useDismissNotice,
	useSaveConsents,
} from '../hooks/use-consent-actions';
import { useConsentSelector } from '../hooks/use-consent-selector';
import {
	useActiveConsentSession,
	useConsentBranding,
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
import { selectBrandingMark } from './internal/branding-mark';
import {
	brandingMarkFor,
	useConsentBrandingTag,
} from './internal/consent-branding-tag';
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
import type {
	ConsentPresentation,
	ConsentTheme,
} from './theme/create-consent-theme';
import { policyActionLooks } from './theme/policy-appearance';
import type { ConsentActionLooks } from './theme/policy-appearance';
import { useConsentStyles } from './theme/use-consent-styles';
import type { ConsentStyles } from './theme/use-consent-styles';

/** The room a title leaves for the × at the top end, as the native pages do. */
const CLOSE_ROOM = 40;

/** A full page's text sits centred under its centred title. */
const CENTRED_TEXT: TextStyle = { textAlign: 'center' };

/** The app's logo above a full page's title. */
const LOGO: ImageStyle = { height: 56, marginBottom: 12, width: 56 };

/** The Inth mark above a full page's title, when the app gives no logo. */
const PROVIDER_MARK: ImageStyle = { height: 40, marginBottom: 12, width: 40 };

/** The app identity a full page shows above its title. */
export interface ConsentBannerBrand {
	/** The app's name, read to screen readers in place of the logo. */
	readonly name?: string;
	/** The app's logo. */
	readonly mark?: ImageSourcePropType;
}

/** Props for {@link ConsentBanner}. */
export interface ConsentBannerProps {
	/**
	 * The app identity above a full page's title. Without a `mark`, the page
	 * shows the Inth mark, unless the Inth backend's branding is `none`, which
	 * shows no logo.
	 */
	readonly brand?: ConsentBannerBrand;
	/**
	 * Open the app's own finer controls.
	 *
	 * When omitted, Customize unfolds the settings in the banner itself, as the
	 * web banner does, which is what makes `<ConsentBanner />` on its own a
	 * complete prompt. Under an IAB TCF policy it unfolds the IAB preference
	 * centre.
	 */
	readonly onCustomize?: () => void;
	/**
	 * How the first layer and the notice are drawn, as `ConsentTheme.presentation`
	 * on the native screens. `fullPage`, the default, is a full page; `card` is
	 * a card at the bottom of the screen over the app. The policy's layout
	 * settings don't apply on mobile, but its blocking rule does: a blocking
	 * first layer has no × and dims the app behind the card, and one that does
	 * not block gets a × that closes it without recording a choice, with the
	 * app usable around the card.
	 */
	readonly presentation?: ConsentPresentation;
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
					 * The two decisions share the first row at equal width, then Customize takes
					 * a row of its own below them: the web banner's phone layout, which moves
					 * Customize to the bottom row. The accent is on Customize rather than on
					 * the decisions: `primaryActions` defaults to `customize` so that reject and
					 * accept stay neutral together, which stops the prompt leaning on a subject
					 * either way. With all three in one flex row the labels decided the arithmetic
					 * instead: measured on a device, reject came out 724px wide against customize's
					 * 167, which left the action that opens the choices reading as a caption.
					 */}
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
					<ConsentButton
						disabled={busy}
						testID="inth.first-layer.customize"
						label={copy.customize}
						onPress={customize}
						parts={parts}
					/>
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
 * Whether the first layer blocks the app until a choice: the envelope's
 * `blocking` under contract 2 (the site's `block` within the policy's
 * `pageBlocking` duty), the native layout's otherwise. A notice never blocks.
 * A snapshot without a layout reads as blocking, so nothing shown as a gate
 * turns into something the person can pass.
 */
const selectLayoutBlocks = (snapshot: ConsentSnapshot): boolean =>
	snapshot.resolution.layout?.blocking ?? true;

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
					{/* Reject and accept as one equal pair, then Customize below, as on the web on a phone. */}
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

interface FirstLayerCloseProps {
	/** Told once the layer closed, so the banner steps aside. */
	readonly closed: () => void;
	readonly copy: ConsentCopy;
	/** The first layer on screen, or `null` under contract 1. */
	readonly envelope: Envelope | null;
	readonly session: ConsentSession | null;
	readonly text: SessionText | null;
}

/**
 * The first layer's ×, at the top end of the page or the card (the right in a
 * left-to-right layout, the left in a right-to-left one), only on a layer that
 * does not block the app. It sends the site's Close where the envelope offers
 * it, named by the pack's `control.close`; what that records is the pack's
 * `onClose`. Otherwise it closes the layer and records nothing: the choice
 * stays owed, and the banner shows it again when the policy or the layer
 * changes, or the app mounts it again.
 *
 * @param props - Close props.
 * @returns The ×.
 */
const FirstLayerClose = ({
	closed,
	copy,
	envelope,
	session,
	text,
}: FirstLayerCloseProps): ReactNode => {
	const { parts } = useConsentSurfaceFrame();
	const closing = useRef(false);
	const control =
		session === null || envelope === null ? undefined : panelClose(envelope);
	const site =
		control === undefined || lockedTextMissing(text, control)
			? undefined
			: control;
	let label = copy.close;
	if (site !== undefined) {
		label = controlLabel(text, site);
	} else if (session !== null) {
		label = uiText(text, 'dialog.close') || copy.close;
	}
	const dismiss = async (): Promise<void> => {
		if (session === null || closing.current) {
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
		<ConsentCloseButton
			label={label}
			onPress={() => {
				if (site === undefined) {
					closed();
					return;
				}
				void dismiss();
			}}
			parts={parts}
			testID="inth.first-layer.close"
		/>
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
 * The logo above a full page's title: the app's own, else the Inth mark while
 * the backend's branding shows the "Consent by" tag. Branding `none` with no
 * logo from the app shows none.
 */
const PageLogo = ({
	brand,
	tint,
}: {
	readonly brand: ConsentBannerBrand | undefined;
	readonly tint: string;
}): ReactNode => {
	const credited = brandingMarkFor(useConsentBranding()) !== null;
	if (brand?.mark !== undefined) {
		return (
			<Image
				accessibilityLabel={brand.name}
				accessible={brand.name !== undefined}
				source={brand.mark}
				style={LOGO}
				testID="inth.first-layer.brand"
			/>
		);
	}
	if (!credited) {
		return null;
	}
	return (
		<Image
			accessible={false}
			importantForAccessibility="no"
			resizeMode="contain"
			source={{ uri: selectBrandingMark('inth', PixelRatio.get()) }}
			style={[PROVIDER_MARK, { tintColor: tint }]}
			testID="inth.first-layer.brand"
		/>
	);
};

/**
 * The accessible name of the tap outside a surface: the pack's
 * `control.close` under contract 2, the package's copy otherwise.
 */
const dismissLabelOf = function dismissLabelOf(
	session: ConsentSession | null,
	envelope: Envelope | null,
	text: SessionText | null,
	copy: ConsentCopy
): string {
	return session === null || envelope === null
		? copy.dismiss
		: uiText(text, 'control.close');
};

interface ConsentBannerFirstLayerProps {
	readonly busy: boolean;
	/** Told once a decision or Close was recorded, so the banner steps aside. */
	readonly closed: () => void;
	readonly commit: (
		choice: 'accept' | 'reject'
	) => Promise<boolean | undefined>;
	readonly copy: ConsentCopy;
	readonly customize: () => void;
	readonly deliver: (() => void) | null;
	readonly description: string;
	/** The first layer on screen, or `null` under contract 1. */
	readonly envelope: Envelope | null;
	readonly notice: boolean;
	/** Whether this is the full page, whose text is centred. */
	readonly page: boolean;
	readonly promptKey: string;
	readonly session: ConsentSession | null;
	readonly text: SessionText | null;
	readonly title: string;
}

/**
 * The first layer itself: its title, the text that scrolls, and the footer of
 * actions, from the session's envelope under contract 2 and the native
 * requirement otherwise.
 *
 * @param props - First layer props.
 * @returns The first layer.
 */
const ConsentBannerFirstLayer = ({
	busy,
	closed,
	commit,
	copy,
	customize,
	deliver,
	description,
	envelope,
	notice,
	page,
	promptKey,
	session,
	text,
	title,
}: ConsentBannerFirstLayerProps): ReactNode => {
	const { parts } = useConsentSurfaceFrame();
	return (
		<>
			<ConsentSurfaceHeader>
				<ConsentSurfaceTitle>{title}</ConsentSurfaceTitle>
			</ConsentSurfaceHeader>
			<ConsentSurfaceBody
				onVisible={deliver}
				testID="inth.first-layer.body"
				visibleKey={envelope?.notices.join(' ') ?? ''}
			>
				<Text
					style={page ? [parts.description, CENTRED_TEXT] : parts.description}
				>
					{description}
				</Text>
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
						closed={closed}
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
};

/**
 * Whether the first layer is owed on screen, whether it blocks the app, and
 * how its × closes it.
 *
 * A notice never blocks; a choice blocks as the envelope says under contract 2
 * and as the native layout says otherwise. The × that records nothing puts the
 * layer away until another is owed: the session's latch under contract 2, the
 * prompt's identity otherwise.
 */
const useFirstLayerState = function useFirstLayerState(input: {
	readonly envelope: Envelope | null;
	readonly owed: boolean;
	readonly notice: boolean;
	readonly promptKey: string;
	readonly release: () => void;
	readonly session: ConsentSession | null;
}) {
	const { envelope, notice, promptKey, release, session } = input;
	const layoutBlocks = useConsentSelector(selectLayoutBlocks);
	const [layerClosed, closeLayer] = useClosedLayer(session, envelope);
	const [closedPrompt, setClosedPrompt] = useState<string | null>(null);
	const contract2 = session !== null && envelope !== null;
	const blocks = !notice && (contract2 ? envelope.blocking : layoutBlocks);
	const promptClosed = session === null && closedPrompt === promptKey;
	return {
		blocks,
		closeFirstLayer: (): void => {
			if (session === null) {
				setClosedPrompt(promptKey);
				return;
			}
			closeLayer();
			release();
		},
		owed: input.owed && !layerClosed && !promptClosed,
	};
};

/**
 * Accept all or Reject all under contract 1, one at a time: a second press
 * while one is in flight is dropped.
 *
 * @param saveConsents - The client's save.
 * @returns Whether one is in flight, and the commit, which answers whether
 *   it was written, or `undefined` for a dropped press.
 */
const useBannerCommit = function useBannerCommit(
	saveConsents: ReturnType<typeof useSaveConsents>
): readonly [
	boolean,
	(choice: 'accept' | 'reject') => Promise<boolean | undefined>,
] {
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
	return [busy, commit];
};

/**
 * What the surface draws around the first layer. The × shows on a first layer
 * that does not block, never over the settings, and the title leaves room for
 * it. A full page's first layer centres its header, with the logo over the
 * title.
 */
const firstLayerChromeOf = function firstLayerChromeOf(input: {
	readonly blocks: boolean;
	readonly brand: ConsentBannerBrand | undefined;
	readonly close: ReactNode;
	readonly customizing: boolean;
	readonly owed: boolean;
	readonly page: boolean;
	readonly tint: string;
}): {
	readonly close: ReactNode;
	readonly pageHeader: { readonly logo: ReactNode } | undefined;
	readonly titleRoom: number;
} {
	const firstLayer = !input.customizing;
	const closes = firstLayer && input.owed && !input.blocks;
	return {
		close: closes ? input.close : null,
		pageHeader:
			input.page && firstLayer
				? {
						logo: (
							<PageLogo
								brand={input.brand}
								tint={input.tint}
							/>
						),
					}
				: undefined,
		titleRoom: closes ? CLOSE_ROOM : 0,
	};
};

/**
 * Render the consent banner.
 *
 * Mount it once, at the root of the app, over everything it should cover. It
 * shows itself while the policy owes an interaction and unmounts itself once
 * the subject has acted, and it picks notice or opt-in copy from
 * `promptRequirement.kind`.
 *
 * It is a full page by default; pass `presentation="card"` for a card at the
 * bottom of the screen over the app. Pass `autoPresent={false}` to the provider
 * when you render it, so the native prompt does not open as well.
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
	brand,
	onCustomize,
	presentation = 'fullPage',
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
	const dismissLabel = dismissLabelOf(session, envelope, text, copy);
	// The app picks the full page or the card; the policy's container never does.
	const page = presentation !== 'card';
	const surfacePresentation = page ? 'page' : 'banner';
	// The banner's own type roles: its heading is larger than the copy under it.
	const surface = useConsentStyles({
		presentation: surfacePresentation,
		styles,
		theme,
	});
	// Customize unfolds the settings in this same page or card, as the web
	// banner does: there is no second surface to open.
	const [customizing, setCustomizing] = useState(false);
	const [tab, setTab] = useState<ConsentIabTab>('purposes');
	// An IAB TCF policy folds the IAB preference centre open instead.
	const iabBanner = useConsentSelector(selectIabBanner) && session === null;
	const [busy, commit] = useBannerCommit(saveConsents);

	const state = bannerState(
		session === null ? null : (envelope?.firstLayer ?? 'none'),
		status,
		copy,
		text
	);
	const { description, notice, title } = state;
	const { blocks, closeFirstLayer, owed } = useFirstLayerState({
		envelope,
		notice,
		owed: state.owed,
		promptKey,
		release,
		session,
	});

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

	const branding = useConsentBrandingTag(
		copy.securedBy,
		surfacePresentation,
		surface
	);

	// The settings or the first layer, when the banner is not IAB's.
	const prompt = customizing ? (
		<ConsentBannerSettings
			copy={copy}
			fold={fold}
			session={session}
			text={text}
		/>
	) : (
		<ConsentBannerFirstLayer
			busy={busy}
			closed={closeFirstLayer}
			commit={commit}
			copy={copy}
			customize={customize}
			deliver={firstLayerDelivery(session, envelope, text, owed)}
			description={description}
			envelope={envelope}
			notice={notice}
			page={page}
			promptKey={promptKey}
			session={session}
			text={text}
			title={title}
		/>
	);
	const chrome = firstLayerChromeOf({
		blocks,
		brand,
		close: (
			<FirstLayerClose
				closed={closeFirstLayer}
				copy={copy}
				envelope={envelope}
				session={session}
				text={text}
			/>
		),
		customizing,
		owed,
		page,
		tint: surface.theme.colors.text,
	});

	return (
		<>
			<ConsentSurface
				blocking={blocks}
				branding={branding}
				close={chrome.close}
				dismissLabel={dismissLabel}
				instantExit
				label={title}
				onRequestClose={customizing ? fold : undefined}
				open={owed || customizing}
				pageHeader={chrome.pageHeader}
				presentation={surfacePresentation}
				styles={surface}
				titleRoom={chrome.titleRoom}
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
