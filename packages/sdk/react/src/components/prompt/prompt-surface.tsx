'use client';

/**
 * The consent prompt: a Card, Banner or Drawer that shows the same
 * content, copy and decisions in every container. The entry modules beside
 * this file (`card-surface.tsx`, `strip.tsx`, `drawer-surface.tsx`) pass the stylesheets
 * of one container each, so a page downloads only the container it
 * renders.
 */

import { commitBannerChoice, resolveOptOutState } from '@inth/sdk/engine';
import type {
	BannerCommitAction,
	PresentationAction,
	ResolvedConsentLayout,
	ResolvedConsentPresentation,
} from '@inth/sdk/engine';
import type * as CoreTypes from '@inth/sdk/engine';
import { importChunk } from '@inth/sdk/runtime/import-chunk';
import { SURFACE_ROOT_ATTRIBUTE } from '@inth/sdk/runtime/page-globals';
import type { EarlyConsentTap } from '@inth/sdk/runtime/page-globals';
import {
	announcementText,
	defaultTranslationConfig,
	resolveBannerAllowedAnnouncement,
	resolvePrivacyChoicesBannerCopy,
	resolvePrivacyChoicesVariant,
} from '@inth/sdk/surface-state';
import type { PrivacyChoicesPromptVariant } from '@inth/sdk/surface-state';
import {
	afterMotion,
	attachLiveRegion,
	attachPageBlock,
	attachScrollFades,
	attachTopLayerTrap,
	deepActiveElement,
	restoreFocus,
} from '@inth/sdk/ui/primitives/surface';
import type { LiveRegion } from '@inth/sdk/ui/primitives/surface';
import expandStyles from '@inth/sdk/ui/styles/components/consent-expand';
import surfaceStyles from '@inth/sdk/ui/styles/components/consent-surface';
import {
	getTextDirection,
	resolveBrandingTag,
	tabbableElements,
} from '@inth/sdk/ui/utils';
import type { SurfaceHost } from '@inth/sdk/ui/utils/envelope-controller';
import type { SurfaceAction } from '@inth/sdk/ui/utils/envelope-surface';
import {
	useCallback,
	useEffect,
	useId,
	useMemo,
	useRef,
	useState,
} from 'react';
import type { ReactNode, RefObject } from 'react';

import { useTranslations } from '~/component-hooks/use-translations';
import { usePhoneLayout } from '~/components/parts/use-phone-layout';
import {
	rightsBundleOf,
	useOptOutReceiptData,
	useSurfaceSession,
} from '~/components/parts/use-surface-session';
import { useComposedRefs } from '~/components/shared/libs/compose-refs';
import { ConsentButton } from '~/components/shared/primitives/consent-button';
import { InlineLegalLinks } from '~/components/shared/primitives/legal-links/inline-legal-links';
import type { InlineLegalLinksProps } from '~/components/shared/primitives/legal-links/inline-legal-links';
import { BrandMarkIcon } from '~/components/shared/ui/brand-mark-icon';
import { CloseIcon } from '~/components/shared/ui/close-icon';
import { toSaveUISource } from '~/context/consent-tracking-context';
import {
	SessionSurfaceContext,
	useSessionSurface,
} from '~/context/session-surface-context';
import { ignoreHostText } from '~/context/session-text';
import { LocalThemeContext } from '~/context/theme-context';
import { ConsentDraftProvider, useConsentDraftStore } from '~/draft';
import {
	useBranding,
	useDismissNotice,
	useHasConsentUI,
	useModel,
	useSnapshot,
	useTranslations as useKernelTranslations,
} from '~/hooks';
import {
	matchesSessionModels,
	toSessionSource,
} from '~/hooks/session-model-match.model';
import { useBrowserLayoutEffect } from '~/hooks/use-browser-layout-effect';
import { useIsHydrated } from '~/hooks/use-is-hydrated';
import { useReducedMotion } from '~/hooks/use-reduced-motion';
import { useTextDirection } from '~/hooks/use-text-direction';
import { useTheme } from '~/hooks/use-theme';
import { useKernel } from '~/use-kernel';
import { useUIConfig } from '~/use-ui-config';
import { createDeferredModule } from '~/utils/create-deferred-module';
import { inertProps } from '~/utils/inert-props';
import { getSlotProps, mergeSlotProps } from '~/utils/merge-slot-props';
import {
	registerDialogChunkWarmer,
	warmDialogChunk,
} from '~/warm-dialog-chunk';

import { SurfaceStyles, useSurfaceSheetsReady } from '../shared/surface-styles';
import type { SurfaceStyleSheet } from '../shared/surface-styles';
import { EarlyTapScript } from './early-tap-script';
import { PromptCloseButton } from './prompt-close-button';
import { removeStaticBanner } from './static-banner-shell';

const sessionPanelModule = createDeferredModule(() =>
	importChunk(
		() => import('./prompt-session-panel'),
		(module) =>
			typeof module.PromptSessionPanel === 'function' ? module : undefined
	)
);
const LazySessionPanel = sessionPanelModule.component(
	(module) => module.PromptSessionPanel
);

/** Exits are 160ms; the controllers add their own slack. */
const EXIT_MS = 160;

/**
 * How long Customize waits for its options to render folded before it
 * opens without them. Longer than a warm or local load takes, short enough
 * that a slow one still answers the press.
 */
const OPEN_WAIT_MS = 200;

/**
 * How long a contract-1 choice keeps the prompt as it stood when it was
 * pressed, if the banner is still there. It records as it is pressed, so
 * its banner leaves well inside this.
 */
const CHOICE_HOLD_MS = 1000;

/**
 * The longest a contract-2 choice keeps the prompt held and out of reach
 * while core answers. Core answers at once unless it has to refresh or
 * send earlier acts first; past this the banner takes input again.
 */
const CHOICE_LIMIT_MS = 5000;

/** Class names of one container's sheet (`consent-card`, `consent-banner` or `consent-drawer`). */
export type PresentationStyles = Readonly<Record<string, string>>;

/** What the stock `ConsentBanner` passes on to the prompt. */
export interface PromptSurfaceOptions {
	container: NonNullable<ResolvedConsentPresentation['container']>;
	noStyle?: boolean;
	disableAnimation?: boolean;
	legalLinks?: InlineLegalLinksProps['links'];
	hideBranding?: boolean;
	models?: CoreTypes.Model[];
	uiSource?: string;
	title?: ReactNode;
	description?: ReactNode;
	rejectButtonText?: ReactNode;
	acceptButtonText?: ReactNode;
	customizeButtonText?: ReactNode;
	dismissButtonText?: ReactNode;
	/** Show the first layer when a choice is owed. `false`: only when reopened. */
	showPrompt?: boolean;
	/**
	 * The first-layer actions the policy allows, in the host's order and
	 * groups. Absent, every action shows in the default order.
	 */
	actionGroups?: readonly (readonly PresentationAction[])[];
}

interface SurfaceProps extends PromptSurfaceOptions {
	/** Tokens, buttons, the shell, and this presentation's sheet, in cascade order. */
	sheets: readonly SurfaceStyleSheet[];
	presentation: PresentationStyles;
}

const DEFAULT_MODELS: CoreTypes.Model[] = ['opt-in', 'opt-out'];
const DEFAULT_ACTION_GROUPS: readonly (readonly PresentationAction[])[] = [
	['customize'],
	['reject', 'accept'],
];
const CARD_LINKS: NonNullable<InlineLegalLinksProps['links']> = [
	'privacyPolicy',
	'cookiePolicy',
];

/** Where focus goes after a choice (BNR-06, ARCH-03). */
const RETURN_TARGETS = [
	'[data-testid="privacy-choices-link"]',
	'[data-testid="consent-dialog-trigger"]',
];

const cx = (noStyle: boolean | undefined, ...names: (string | undefined)[]) =>
	noStyle ? undefined : names.filter(Boolean).join(' ') || undefined;

/** Settings the prompt closes itself: nothing else to open or close. */
const NO_HOST: SurfaceHost = {
	closeSettings: () => undefined,
	openSettings: () => undefined,
};

/** The stock test id of each footer action on the prompt. */
const ACTION_TEST_IDS: Record<SurfaceAction, string> = {
	accept: 'consent-banner-accept-button',
	customize: 'consent-banner-customize-button',
	dismiss: 'consent-banner-dismiss-button',
	reject: 'consent-banner-reject-button',
	save: 'consent-banner-save-button',
};

/** The "Consent by [INTH]" tag (BNR-11, §5). */
const ConsentTag = ({
	noStyle,
	className,
}: {
	noStyle?: boolean;
	/** The presentation sheet's own `.tag` class, which places it. */
	className?: string;
}) => {
	const branding = useBranding();
	const kernelTranslations = useKernelTranslations();
	const { common } = useTranslations();
	const { components } = useUIConfig();
	const isHydrated = useIsHydrated();
	const tag = resolveBrandingTag({
		branding,
		hostname: isHydrated ? window.location.hostname : undefined,
		noStyle: true,
		styles: {},
		surface: 'banner',
	});
	if (!tag) {
		return null;
	}
	const props = mergeSlotProps(components?.tag?.banner, {
		baseClassName: [surfaceStyles.tag, className],
		noStyle,
	});
	const rawSecuredBy = (
		kernelTranslations?.translations as
			| { common?: { securedBy?: string } }
			| undefined
	)?.common?.securedBy;
	const tagDir = rawSecuredBy
		? getTextDirection(kernelTranslations?.language)
		: 'ltr';
	return (
		<a
			{...props}
			href={tag.href}
			target="_blank"
			rel="noreferrer"
			dir={tagDir}
			data-branding={tag.brand}
			data-testid="consent-banner-branding"
		>
			<span>{common.securedBy}</span>
			<BrandMarkIcon
				mark={tag.brand === 'inth' ? 'inth' : 'c15t'}
				className={cx(noStyle, surfaceStyles.tagMark)}
			/>
			<span className={cx(noStyle, surfaceStyles.visuallyHidden)}>
				{tag.brand === 'inth' ? 'Inth' : 'c15t'}
			</span>
		</a>
	);
};

/** Move focus to "Your Privacy Choices", or leave it where it is. */
const focusReturnTarget = function focusReturnTarget(): void {
	restoreFocus({ fallbacks: RETURN_TARGETS });
};

/** One `role="status"` region, kept by a controller for its lifetime. */
const useLiveRegion = function useLiveRegion(
	ref: RefObject<HTMLElement | null>
): RefObject<LiveRegion | null> {
	const region = useRef<LiveRegion | null>(null);
	useEffect(() => {
		if (!ref.current) {
			return;
		}
		const controller = attachLiveRegion(ref.current);
		region.current = controller;
		return () => {
			controller();
			region.current = null;
		};
	}, [ref]);
	return region;
};

type Phase = 'hidden' | 'shown' | 'leaving';

// oxlint-disable-next-line max-lines-per-function, complexity -- One component owns the prompt's lifecycle, focus and keys so they stay in step.
const SurfaceContent = ({
	container,
	sheets,
	presentation,
	noStyle,
	disableAnimation,
	legalLinks,
	hideBranding,
	models = DEFAULT_MODELS,
	uiSource,
	title,
	description,
	rejectButtonText,
	acceptButtonText,
	customizeButtonText,
	dismissButtonText,
	showPrompt = true,
	actionGroups = DEFAULT_ACTION_GROUPS,
}: SurfaceProps) => {
	const kernel = useKernel();
	const snapshot = useSnapshot();
	const hasConsentUI = useHasConsentUI();
	const rawModel = useModel();
	const model = rawModel ?? 'opt-in';
	const translations = useTranslations();
	const kernelTranslations = useKernelTranslations();
	const textDirection = useTextDirection(
		kernelTranslations?.language ?? defaultTranslationConfig.defaultLanguage
	);
	const { components } = useUIConfig();
	const { theme } = useTheme();
	const { session, state } = useSurfaceSession();
	// Contract 2: the envelope controller decides what shows (impl/sdk.md §4.2).
	const liveEnvelope = useSessionSurface();
	const liveBanner = liveEnvelope?.banner ?? null;
	// The banner is the only consent UI. An opener (the Privacy Choices link,
	// the trigger, a ConsentGate, `openDialog()`) asks for the session's
	// settings, the kernel's `dialog` surface, and the banner answers it: it
	// shows in its own container with the choices open, whether or not a
	// first layer is still owed.
	const reopened =
		(liveEnvelope?.settings ?? null) !== null && snapshot.activeUI === 'dialog';
	// Closes reopened settings: the session's host leaves the `dialog` surface.
	const closeSettingsHost = liveEnvelope?.host ?? null;
	// The prompt keeps what it shows while it animates out, as contract 1's
	// does (BNR-06). The controller drops its banner the moment the first
	// layer is answered, so the exit renders the last state that had one.
	const [heldEnvelope, setHeldEnvelope] = useState(liveEnvelope);
	if (liveBanner && heldEnvelope !== liveEnvelope) {
		setHeldEnvelope(liveEnvelope);
	}
	// A choice made here freezes the prompt as it stood when it was pressed:
	// recording it changes the envelope (its Reject and Accept go) and folds
	// the options a moment before the banner is answered, and the prompt
	// must not redraw itself on its way out.
	const [choice, setChoice] = useState<{
		envelope: typeof liveEnvelope;
		expanded: boolean;
		/** Made in reopened settings: the exit keeps showing them. */
		reopened: boolean;
	} | null>(null);
	const held =
		!liveBanner &&
		!reopened &&
		heldEnvelope?.banner &&
		heldEnvelope.controller === liveEnvelope?.controller
			? heldEnvelope
			: liveEnvelope;
	const envelope =
		liveEnvelope && choice?.envelope?.controller === liveEnvelope.controller
			? choice.envelope
			: held;
	const shownBanner = envelope?.banner ?? null;
	const optionsModule = sessionPanelModule;
	const receiptData = useOptOutReceiptData();
	const dismissNotice = useDismissNotice();
	const draft = useConsentDraftStore();
	const phone = usePhoneLayout();
	const reducedMotion = useReducedMotion();
	const sheetsReady = useSurfaceSheetsReady(sheets, noStyle);
	// The exit keeps the layout it showed with, too: an answered first layer
	// resolves another (a notice never blocks; what follows it may).
	const shownContainer =
		envelope !== liveEnvelope && envelope?.layout ? envelope.layout : container;
	const layout: ResolvedConsentLayout = phone
		? shownContainer.phone
		: shownContainer.desktop;
	// The effective model: an `iab` rule whose vendor list is unavailable
	// falls back to the standard opt-in prompt.
	const sessionVariant: PrivacyChoicesPromptVariant =
		(shownBanner?.view.envelope ?? envelope?.envelope)?.firstLayer === 'notice'
			? 'notice'
			: 'choice';
	const variant: PrivacyChoicesPromptVariant = envelope
		? sessionVariant
		: resolvePrivacyChoicesVariant({
				...snapshot.policyRule,
				model,
			});
	const activeUI = snapshot.activeUI ?? 'none';
	// Under a session the banner shows from the first time a first layer is
	// due until it is answered (§4.3), and again whenever settings are asked
	// for. `showPrompt={false}` leaves the first layer to a headless prompt.
	const modelMatches = matchesSessionModels(models, snapshot, rawModel);
	const wantsShow = envelope
		? sheetsReady &&
			modelMatches &&
			((liveBanner !== null && activeUI !== 'dialog' && showPrompt) || reopened)
		: sheetsReady &&
			hasConsentUI &&
			activeUI === 'banner' &&
			models.includes(model) &&
			variant !== 'none';

	const [phase, setPhase] = useState<Phase>(wantsShow ? 'shown' : 'hidden');
	const [panelReady, setPanelReady] = useState(false);
	const rootRef = useRef<HTMLDivElement>(null);
	// Contract 2: the prompt binds as the surface for the render check (§4.6).
	const bindRef = envelope?.bindRef;
	const surfaceRef = useMemo(() => bindRef?.('surface'), [bindRef]);
	const composedRootRef = useComposedRefs(rootRef, surfaceRef);
	// Contract 2: the first layer's notice text is what delivers its notice
	// (§4.6). It is always the pack's: host text props never replace it.
	const carrierRef = envelope?.carrierRef;
	const carries = Boolean(shownBanner?.body);
	const firstLayerRef = useMemo(
		() => (carries ? carrierRef?.('firstLayer') : undefined),
		[carrierRef, carries]
	);
	if (envelope) {
		ignoreHostText('ConsentBanner', {
			acceptButtonText,
			customizeButtonText,
			description,
			dismissButtonText,
			rejectButtonText,
			title,
		});
	}
	const shellRef = useRef<HTMLDivElement>(null);
	const cardRef = useRef<HTMLElement>(null);
	const panelRef = useRef<HTMLDivElement>(null);
	const scrollRef = useRef<HTMLDivElement>(null);
	const expandRef = useRef<HTMLButtonElement>(null);
	/** Customize was pressed before its options rendered: they open once they have. */
	const pendingOpen = useRef(false);
	/** Opens them anyway once the wait is over, so a slow load still answers the press. */
	const openDeadline = useRef<ReturnType<typeof setTimeout> | undefined>(
		undefined
	);
	// Contract 2: a notice's own action, contract 1's "Do not sell or share"
	// link: its first-layer right link, else its settings link. It opens the
	// rights in place and is bound to its control for the render check.
	const noticeControl = envelope
		? envelope.parts.noticeAction(envelope)?.control.id
		: undefined;
	const noticeRef = useMemo(
		() => (noticeControl ? bindRef?.(noticeControl) : undefined),
		[bindRef, noticeControl]
	);
	const expandActionRef = useComposedRefs(expandRef, noticeRef);
	const pageRegionRef = useRef<HTMLDivElement>(null);
	const pageRegion = useLiveRegion(pageRegionRef);
	/** A choice was made here: release, announce and return focus as the prompt leaves. */
	const committed = useRef<string | null>(null);
	/**
	 * The hold of the contract-2 press `committed` speaks for, until core
	 * has answered it. A press core refuses takes back only its own
	 * announcement, never a later press's with the same words; one still
	 * unanswered announces nothing, however the prompt came to leave.
	 */
	const committedBy = useRef<object | null>(null);
	/** The hold of the last press core recorded: its announcement may run. */
	const [recordedBy, setRecordedBy] = useState<object | null>(null);
	const pendingPanelFocus = useRef(false);
	/** Folding the options returns focus to Customize once it renders again. */
	const pendingExpandFocus = useRef(false);
	const id = useId().replace(/:/gu, '');
	const ids = {
		panel: `inth-pc-${id}-panel`,
		title: `inth-pc-${id}-title`,
	};

	const allInOne = layout.flow === 'all-in-one';
	const bar = layout.type === 'banner' || layout.type === 'pill';
	// The exit keeps the options as they were shown, open or folded
	// (BNR-06). Recording a choice folds them in the surface session, and
	// under contract 2 it does so a moment before the banner is answered,
	// so a choice made here keeps how they stood when it was pressed.
	const liveExpanded = !allInOne && (state.expanded || reopened);
	const [heldExpanded, setHeldExpanded] = useState(liveExpanded);
	if (wantsShow && heldExpanded !== liveExpanded) {
		setHeldExpanded(liveExpanded);
	}
	// A hold belongs to the banner its choice was made on. One that shows
	// again before the exit ends (a new policy asks again), another policy's
	// banner that replaced it without leaving first, or a session that was
	// replaced, starts clean and takes input. The same banner redrawn (an
	// earlier press of it came back stale) keeps a later press's hold.
	// A hold made on the first layer gives way when settings open over it.
	if (
		choice !== null &&
		((wantsShow && phase === 'leaving') ||
			(reopened && !choice.reopened) ||
			(choice.envelope !== null &&
				(choice.envelope.controller !== liveEnvelope?.controller ||
					(liveBanner !== null &&
						choice.envelope.banner?.policy !== liveBanner.policy))))
	) {
		setChoice(null);
	}
	// What the banner draws: settings while reopened, and through the exit
	// of a choice made in them.
	const asSettings = choice?.reopened ?? reopened;
	// A session or a banner that was replaced says nothing for a press the
	// old one never answered here.
	const liveController = liveEnvelope?.controller;
	const livePolicy = liveBanner?.policy;
	const bannerLive = liveBanner !== null;
	const answeredBy = useRef({ controller: liveController, policy: livePolicy });
	useEffect(() => {
		const last = answeredBy.current;
		const replaced =
			last.controller !== liveController ||
			(bannerLive && last.policy !== livePolicy);
		answeredBy.current = {
			controller: liveController,
			// No banner showing keeps the last one's, to tell the next apart.
			policy: bannerLive ? livePolicy : last.policy,
		};
		if (replaced && committedBy.current !== null) {
			committedBy.current = null;
			committed.current = null;
		}
	}, [liveController, bannerLive, livePolicy]);
	// Held from the press until the exit ends. A contract-2 choice core
	// refuses lets go at once (`sessionAct`). Otherwise a hold has a limit,
	// so a banner never stays out of reach: contract 1 records its choice
	// as it is pressed, and a contract-2 answer that takes this long has
	// hung.
	const frozen = choice !== null && wantsShow;
	const holdLimit =
		choice?.envelope === null ? CHOICE_HOLD_MS : CHOICE_LIMIT_MS;
	useEffect(() => {
		if (!frozen) {
			return;
		}
		const timer = setTimeout(() => setChoice(null), holdLimit);
		return () => clearTimeout(timer);
	}, [frozen, holdLimit]);
	// The prompt takes no input while its choice is in flight (PERM-05).
	// One that core refused gives focus back to the button that made it.
	const pressedWith = useRef<HTMLElement | null>(null);
	useEffect(() => {
		const pressed = pressedWith.current;
		if (frozen || !pressed) {
			return;
		}
		pressedWith.current = null;
		if (!wantsShow) {
			return;
		}
		// Focus went nowhere while the prompt was out of reach: the page's
		// body, or the host of the shadow root the prompt is in.
		const scope = rootRef.current?.getRootNode();
		const active = deepActiveElement(document);
		const nowhere =
			active === null ||
			active === document.body ||
			(typeof ShadowRoot !== 'undefined' &&
				scope instanceof ShadowRoot &&
				active === scope.host);
		if (nowhere) {
			// The button, or the card when the refusal redrew it away.
			(pressed.isConnected ? pressed : cardRef.current)?.focus({
				preventScroll: true,
			});
		}
	}, [frozen, wantsShow]);
	const expanded =
		!allInOne &&
		(choice?.expanded ?? (wantsShow ? liveExpanded : heldExpanded));
	const barCollapsed = bar && !expanded;
	const showing = phase !== 'hidden';
	const blocking = layout.blocking && phase === 'shown';
	const optionsOpen = allInOne || expanded;
	const [panelWanted, setPanelWanted] = useState(allInOne);
	const wantPanel = panelWanted || optionsOpen;

	// Follow the kernel, while rendering. Any end plays the exit, unless
	// there is no motion to play.
	let nextPhase: Phase = phase;
	if (wantsShow) {
		nextPhase = 'shown';
	} else if (phase === 'shown') {
		nextPhase =
			disableAnimation === true || reducedMotion ? 'hidden' : 'leaving';
	}
	if (nextPhase !== phase) {
		setPhase(nextPhase);
	}
	// The exit is over: the next banner starts from the surface session.
	if (nextPhase === 'hidden' && choice !== null) {
		setChoice(null);
	}
	// And nothing renders the held state any more.
	if (
		nextPhase === 'hidden' &&
		!liveBanner &&
		heldEnvelope !== liveEnvelope &&
		heldEnvelope?.banner
	) {
		setHeldEnvelope(liveEnvelope);
	}

	// Before the browser paints this prompt, so it and the static banner
	// from `index.html` never show together.
	useBrowserLayoutEffect(() => {
		if (wantsShow) {
			removeStaticBanner();
		}
	}, [wantsShow]);

	const bannerController = liveEnvelope?.controller ?? null;
	const bannerShowing = phase === 'shown' && !asSettings;
	useBrowserLayoutEffect(() => {
		if (!(bannerShowing && bannerController)) {
			return;
		}
		return bannerController.mountBanner();
	}, [bannerController, bannerShowing]);

	// All-in-one has nothing to fold. An expansion left from the phone
	// Drawer would reopen when the viewport narrows again, and Escape would
	// spend a press folding it with no Customize to focus (PERM-13).
	useEffect(() => {
		if (!allInOne) {
			return;
		}
		pendingExpandFocus.current = false;
		if (state.expanded) {
			session.collapse();
		}
	}, [allInOne, state.expanded, session]);

	// Contract 2: choices shown in place are the session's settings. Showing
	// them loads the wording formatter; folding them without Save drops the
	// draft (§3.4: nothing is recorded).
	const controller = envelope?.controller;
	const confirmOpen = Boolean(liveEnvelope?.confirm);
	const choicesShown = wantsShow && optionsOpen;
	const choicesWereShown = useRef(false);
	useEffect(() => {
		if (!controller) {
			return;
		}
		if (choicesShown) {
			controller.settingsOpened();
		} else if (choicesWereShown.current && wantsShow) {
			controller.closeSettings(NO_HOST);
		}
		choicesWereShown.current = choicesShown;
	}, [controller, choicesShown, wantsShow]);

	useEffect(() => {
		if (phase !== 'leaving' || !rootRef.current) {
			return;
		}
		return afterMotion(
			rootRef.current.querySelector('*') ?? rootRef.current,
			() => setPhase('hidden'),
			{
				duration: EXIT_MS,
				reducedMotion,
			}
		);
	}, [phase, reducedMotion]);

	// After a choice: the page is released, the outcome is announced in the
	// page's status region, and focus moves to "Your Privacy Choices"
	// (BNR-06).
	useEffect(() => {
		if (
			phase === 'shown' ||
			committed.current === null ||
			// Core has not answered the press yet (the prompt left for
			// another reason): it speaks once it is recorded.
			(committedBy.current !== null && committedBy.current !== recordedBy)
		) {
			return;
		}
		const message = committed.current;
		committed.current = null;
		committedBy.current = null;
		if (message) {
			pageRegion.current?.announce(message);
		}
		const active = document.activeElement;
		if (
			!active ||
			active === document.body ||
			rootRef.current?.contains(active)
		) {
			focusReturnTarget();
		}
	}, [phase, pageRegion, recordedBy]);

	// Blocking (BNR-13): the shell, card and tag together, is the modal
	// boundary (PERM-08). Focus moves to the card and stays in the shell.
	useEffect(() => {
		const root = rootRef.current;
		const shell = shellRef.current;
		if (!(blocking && root && shell)) {
			return;
		}
		const release = attachPageBlock(root);
		const untrap = attachTopLayerTrap(shell, {
			initialFocus: cardRef.current ?? 'first-tabbable',
		});
		return () => {
			untrap();
			release();
		};
	}, [blocking]);

	// Escape folds the options or closes a confirmation, never the prompt
	// (PERM-03, PERM-15). A prompt whose choice is in flight takes no input,
	// this key included: the listener is the document's, which `inert` on
	// the prompt does not reach. It goes in the commit that holds the
	// prompt, so no key lands between the two.
	useBrowserLayoutEffect(() => {
		if (phase !== 'shown' || frozen) {
			return;
		}
		const onKeyDown = (event: KeyboardEvent) => {
			if (event.key !== 'Escape' || event.defaultPrevented) {
				return;
			}
			const shell = shellRef.current;
			const focusInside = Boolean(shell?.contains(document.activeElement));
			// Customize is still waiting for its options: Escape takes it back.
			if (pendingOpen.current && (layout.blocking || focusInside)) {
				pendingOpen.current = false;
				clearTimeout(openDeadline.current);
				event.preventDefault();
				return;
			}
			// Contract 2: the rights row's open confirmation closes first, as
			// contract 1's does (PERM-15). The lift stays unconfirmed.
			if (confirmOpen && controller && (layout.blocking || focusInside)) {
				controller.cancelLift();
				event.preventDefault();
				return;
			}
			// Reopened settings close, as the dialog did: back to the first
			// layer while a choice is still owed, else away.
			if (reopened && (layout.blocking || focusInside)) {
				closeSettingsHost?.closeSettings();
				event.preventDefault();
				return;
			}
			const outcome = session.escape({
				blocking: layout.blocking,
				focusInside,
			});
			if (outcome === 'ignore') {
				return;
			}
			event.preventDefault();
			if (outcome === 'collapse') {
				pendingExpandFocus.current = true;
			}
		};
		document.addEventListener('keydown', onKeyDown);
		return () => document.removeEventListener('keydown', onKeyDown);
	}, [
		phase,
		frozen,
		session,
		layout.blocking,
		confirmOpen,
		controller,
		reopened,
		closeSettingsHost,
	]);

	// The options load with Customize; warm them on intent and with the
	// dialog's idle warming while the prompt shows.
	useEffect(() => {
		if (phase !== 'shown' || allInOne) {
			return;
		}
		return registerDialogChunkWarmer(() => {
			void sessionPanelModule.preload();
		});
	}, [phase, allInOne]);

	// Reopened settings take focus at their first control, as the dialog's did.
	useEffect(() => {
		if (reopened) {
			pendingPanelFocus.current = true;
		}
	}, [reopened]);

	// Closed without a choice, settings give focus back as the dialog did
	// (FOC-03): to the first layer if it is still owed, else to what opened
	// them, or a Privacy Choices link or trigger. A choice made in them
	// returns focus with the prompt's exit instead.
	const settingsOpener = useRef<Element | null>(null);
	const wasReopened = useRef(false);
	useEffect(() => {
		if (reopened && !wasReopened.current) {
			settingsOpener.current = deepActiveElement(document);
		} else if (!reopened && wasReopened.current) {
			const opener = settingsOpener.current;
			settingsOpener.current = null;
			const active = deepActiveElement(document);
			const lost =
				active === null ||
				active === document.body ||
				Boolean(rootRef.current?.contains(active));
			if (lost && committed.current === null) {
				if (wantsShow) {
					cardRef.current?.focus({ preventScroll: true });
				} else {
					restoreFocus({ fallbacks: RETURN_TARGETS, opener });
				}
			}
		}
		wasReopened.current = reopened;
	}, [reopened, wantsShow]);

	// The first control of the options takes focus once they render.
	useEffect(() => {
		if (!(expanded && panelReady && pendingPanelFocus.current)) {
			return;
		}
		pendingPanelFocus.current = false;
		// The panel's own rules arrive with it, and its content becomes
		// visible as they apply; try again for a few frames until it can
		// take focus.
		let frames = 0;
		let handle = 0;
		const focusFirst = () => {
			const first = scrollRef.current
				? tabbableElements(scrollRef.current)[0]
				: undefined;
			first?.focus({ preventScroll: true });
			if (!first || document.activeElement !== first) {
				frames += 1;
				if (frames < 20) {
					handle = requestAnimationFrame(focusFirst);
				}
			}
		};
		focusFirst();
		return () => cancelAnimationFrame(handle);
	}, [expanded, panelReady]);

	useEffect(() => {
		if (!expanded && pendingExpandFocus.current) {
			pendingExpandFocus.current = false;
			expandRef.current?.focus({ preventScroll: true });
		}
	}, [expanded]);

	// Scroll-edge fades (LAY-08) on whichever scroll area shows.
	useEffect(() => {
		const area = scrollRef.current;
		if (!(area && optionsOpen && panelReady)) {
			return;
		}
		return attachScrollFades(area);
	}, [optionsOpen, panelReady]);

	const onPanelReady = useCallback(() => setPanelReady(true), []);

	const bundle = rightsBundleOf(snapshot, receiptData);
	const gpc = resolveOptOutState(snapshot).lock === 'gpc-active';
	const copy = resolvePrivacyChoicesBannerCopy(translations, {
		bundle,
		gpc,
		variant,
	});
	const saveSource = toSaveUISource(uiSource ?? 'banner');

	/** A choice was pressed: hold the prompt as it stands, and open nothing after it. */
	const hold = () => {
		pendingOpen.current = false;
		clearTimeout(openDeadline.current);
		const made = { envelope, expanded, reopened };
		setChoice(made);
		return made;
	};
	const commit = (action: BannerCommitAction, actionAt?: number) => {
		hold();
		const { plan } = commitBannerChoice(kernel, action, {
			actionAt,
			draft: action === 'save' ? draft : undefined,
			uiSource: saveSource,
		});
		let message = copy.saved;
		if (action === 'refuse') {
			message = copy.rejected;
		} else if (plan.keptOff !== null) {
			message = resolveBannerAllowedAnnouncement(translations, {
				bundle,
				gpc: plan.keptOff === 'gpc',
			});
		}
		committed.current = message;
	};
	const acknowledge = (actionAt?: number) => {
		committed.current = '';
		hold();
		session.commit();
		void dismissNotice(actionAt === undefined ? undefined : { actionAt });
	};
	const expandedText = envelope
		? envelope.slots['announce.expanded']
		: copy.expanded;
	/** Opens the options and says so. */
	const open = () => {
		// Notice delivery can transition `firstLayer` to `'none'` (and kernel
		// `activeUI` to `'none'`) while the notice banner stays on screen;
		// restore `'banner'` so `session.expand()` opens the options in place.
		if (liveBanner && kernel.getSnapshot().activeUI === 'none') {
			kernel.set.activeUI('banner');
		}
		session.expand();
		session.announce(expandedText);
	};
	const expand = () => {
		void optionsModule.preload();
		setPanelWanted(true);
		pendingPanelFocus.current = true;
		// A collapsed Banner has no folded panel: opening it swaps its row
		// for the header and the options, as before.
		if (panelReady || barCollapsed) {
			open();
			return;
		}
		// The options and the rules that fold them arrive with their chunk.
		// They open once they have rendered folded, so the height animates
		// from the folded panel to the rows; opened at once, the panel would
		// jump to its full height when the rules arrive. A load that takes
		// longer than the wait opens as it used to, so the press is answered.
		pendingOpen.current = true;
		clearTimeout(openDeadline.current);
		openDeadline.current = setTimeout(() => {
			if (pendingOpen.current) {
				pendingOpen.current = false;
				open();
			}
		}, OPEN_WAIT_MS);
	};
	// A pending open ends with the prompt: one that left, gave way to the
	// dialog or now shows its options from the start opens nothing later.
	const mayOpen = wantsShow && !allInOne && choice === null;
	useEffect(() => {
		if (!mayOpen) {
			pendingOpen.current = false;
			clearTimeout(openDeadline.current);
		}
		return () => clearTimeout(openDeadline.current);
	}, [mayOpen]);
	useBrowserLayoutEffect(() => {
		if (!(panelReady && pendingOpen.current)) {
			return;
		}
		pendingOpen.current = false;
		clearTimeout(openDeadline.current);
		if (!mayOpen) {
			return;
		}
		const folded = panelRef.current;
		// The folded panel needs a computed style before it opens, or the
		// browser has nothing to animate from.
		// oxlint-disable-next-line no-unused-expressions -- Reading the height computes the style.
		folded?.offsetHeight;
		// Its rules arrived with its rows, so the browser has just started
		// to animate from the unstyled panel to the folded one (the rows
		// fading out). End those transitions at once: the panel opens from
		// folded, its rows fading in as the height grows. Only transitions:
		// an animation a site runs inside the options is its own, and one
		// that never ends cannot be finished.
		for (const arriving of folded?.getAnimations?.({ subtree: true }) ?? []) {
			if (
				typeof CSSTransition !== 'undefined' &&
				arriving instanceof CSSTransition
			) {
				arriving.finish();
			}
		}
		if (liveBanner && kernel.getSnapshot().activeUI === 'none') {
			kernel.set.activeUI('banner');
		}
		session.expand();
		session.announce(expandedText);
	}, [panelReady, mayOpen, liveBanner, kernel, session, expandedText]);
	const warm = () => {
		void optionsModule.preload();
		warmDialogChunk();
	};
	// A tap on the server-rendered prompt before it hydrated, which the
	// inline script held. It replays through this prompt's own handlers,
	// so a choice commits through this prompt's plan and Customize opens
	// the options in place. A choice records the time of the tap.
	const replayTap = (tap: EarlyConsentTap) => {
		if (tap.action === 'accept') {
			commit('allow', tap.at);
		} else if (tap.action === 'reject') {
			commit('refuse', tap.at);
		} else if (tap.action === 'dismiss') {
			acknowledge(tap.at);
		} else if (tap.action === 'customize' && !allInOne) {
			expand();
		}
	};
	// Contract 2: Customize opens the session's settings in place.
	const inPlaceHost: SurfaceHost = {
		// The choice that closes the settings answers the banner, which
		// leaves as it is shown: nothing folds first.
		closeSettings: () => undefined,
		openSettings: () => {
			if (!allInOne) {
				expand();
			}
		},
	};
	/**
	 * Holds the prompt as it stands from a contract-2 press until core has
	 * answered it (`answer` resolves whether it was recorded). `said` is
	 * what the press announces once recorded (`''`: nothing).
	 */
	const heldUntil = (said: string, answer: () => Promise<boolean>) => {
		const made = hold();
		committed.current = said;
		committedBy.current = made;
		// The button itself, inside a shadow root too. A click that did not
		// focus its button (a pointer in Safari) has none to return to.
		const pressed = deepActiveElement(document);
		pressedWith.current =
			pressed instanceof HTMLElement && rootRef.current?.contains(pressed)
				? pressed
				: null;
		const settle = async () => {
			// Recorded, it ends the banner, which leaves as it is held. Refused
			// (the view changed under it) or failed, the banner stays, shows
			// what it has now and has nothing to announce.
			let recorded = false;
			try {
				recorded = await answer();
			} catch {
				recorded = false;
			}
			if (recorded) {
				// Answered: the prompt leaves on this press, so it says this
				// press's words, even if a later press is still in flight.
				committed.current = said;
				committedBy.current = made;
				setRecordedBy(made);
				return;
			}
			setChoice((current) => (current === made ? null : current));
			if (committedBy.current === made) {
				committedBy.current = null;
				committed.current = null;
			}
		};
		void settle();
	};
	const sessionAct = (action: SurfaceAction, layer: 'first' | 'settings') => {
		if (!envelope) {
			return;
		}
		const baseActions =
			layer === 'first'
				? (shownBanner?.actions ?? envelope.actions)
				: envelope.actions;
		// Reopened settings record as settings did, and a choice closes them.
		const actions = baseActions.as(
			toSessionSource(uiSource, reopened ? 'dialog' : 'banner')
		);
		const host =
			reopened && closeSettingsHost ? closeSettingsHost : inPlaceHost;
		if (action === 'customize') {
			actions.act(action, host);
			return;
		}
		let said = envelope.slots['announce.saved'];
		if (action === 'reject') {
			said = envelope.slots['announce.rejected'];
		} else if (action === 'dismiss') {
			said = '';
		}
		heldUntil(said, () => actions.acted(action, host));
	};
	// Contract 2: Close, only when the site's presentation asks for it. It
	// ends the prompt as the pack says closing does, with nothing to
	// announce, and the prompt leaves as it stands.
	const sessionClose = envelope ? envelope.parts.close(envelope) : null;
	const closeNow = () => {
		const actions = shownBanner?.actions;
		if (!actions) {
			return;
		}
		heldUntil('', () => actions.closed());
	};

	// The page's status region outlives the prompt, so the outcome of a
	// choice is read after the prompt leaves (BNR-06). It keeps its node.
	const pageStatus = (
		<div
			ref={pageRegionRef}
			className={surfaceStyles.visuallyHidden}
			data-testid="consent-banner-announcement"
		/>
	);
	if (!showing) {
		// The stylesheets stay, so the page status region stays visually
		// hidden while the prompt is. The region keeps its place, and so
		// its node.
		return (
			<SessionSurfaceContext.Provider value={envelope}>
				{pageStatus}
				<SurfaceStyles
					sheets={sheets}
					noStyle={noStyle}
				/>
			</SessionSurfaceContext.Provider>
		);
	}

	const rootProps = mergeSlotProps(getSlotProps(components, 'banner.root'), {
		baseClassName: [surfaceStyles.root, presentation.root],
		noStyle,
	});
	const notice = variant === 'notice';
	// Contract 2: the notice's action, labelled from the pack.
	const sessionNotice = envelope ? envelope.parts.noticeAction(envelope) : null;
	// The policy's first-layer actions, in the host's order. A notice's
	// "Your Privacy Choices" is the opt-out right, not an action, so it stays.
	const summaryGroups = actionGroups
		.map((group) =>
			group.filter(
				(action) =>
					action === 'reject' || action === 'accept' || action === 'customize'
			)
		)
		.filter((group) => group.length > 0);
	const links = legalLinks === undefined ? CARD_LINKS : legalLinks;
	const barLinks = links?.filter((key) => key === 'privacyPolicy') ?? null;

	const expandButton = (label: ReactNode, inBar: boolean) =>
		notice ? (
			// The notice's rights action reads as a link, in the
			// text-on-surface blue in both palettes (VIS-02).
			<button
				key="customize"
				ref={expandActionRef}
				type="button"
				{...mergeSlotProps(getSlotProps(components, 'banner.rightLink'), {
					baseClassName: surfaceStyles.rightLink,
					noStyle,
				})}
				aria-expanded={expanded}
				// The collapsed bar has no panel to point at (PERM-09).
				aria-controls={inBar ? undefined : ids.panel}
				// A tap before hydration replays as Customize: the options
				// expand in place.
				data-action="customize"
				data-inth-control={noticeControl}
				data-testid="consent-banner-right-link-opt-out"
				onClick={
					sessionNotice?.kind === 'settings'
						? () => sessionAct('customize', 'first')
						: expand
				}
				onFocus={warm}
				onPointerEnter={warm}
			>
				{label}
			</button>
		) : (
			<ConsentButton
				key="customize"
				ref={expandRef}
				action="custom-consent"
				performDefaultAction={false}
				consentAction="customize"
				earlyTap
				isPrimary
				aria-expanded={expanded}
				// The collapsed bar has no panel to point at (PERM-09).
				aria-controls={inBar ? undefined : ids.panel}
				data-testid="consent-banner-customize-button"
				onClick={expand}
				onWarm={warm}
			>
				{label}
			</ConsentButton>
		);
	const refuseButton = (label: ReactNode) => (
		<ConsentButton
			key="reject"
			action="custom-consent"
			performDefaultAction={false}
			consentAction="reject"
			earlyTap
			isPrimary={false}
			data-testid="consent-banner-reject-button"
			onClick={() => commit('refuse')}
		>
			{rejectButtonText ?? label}
		</ConsentButton>
	);
	const allowButton = (label: ReactNode) => (
		<ConsentButton
			key="accept"
			action="custom-consent"
			performDefaultAction={false}
			consentAction="accept"
			earlyTap
			isPrimary={false}
			data-testid="consent-banner-accept-button"
			onClick={() => commit('allow')}
		>
			{acceptButtonText ?? label}
		</ConsentButton>
	);
	const okButton = (
		<ConsentButton
			action="custom-consent"
			performDefaultAction={false}
			consentAction="dismiss"
			earlyTap
			isPrimary
			data-testid="consent-banner-dismiss-button"
			onClick={() => acknowledge()}
		>
			{dismissButtonText ?? copy.ok}
		</ConsentButton>
	);
	const saveButton = (
		<ConsentButton
			action="custom-consent"
			performDefaultAction={false}
			consentAction="save"
			isPrimary
			slotKey="banner.saveButton"
			data-testid="consent-banner-save-button"
			onClick={() => commit('save')}
		>
			{copy.save}
		</ConsentButton>
	);
	const actionGroup = (children: ReactNode, key?: string) => (
		<div
			key={key}
			{...mergeSlotProps(getSlotProps(components, 'banner.actionGroup'), {
				baseClassName: [surfaceStyles.actionGroup, presentation.actionGroup],
				noStyle,
			})}
			data-testid="consent-banner-footer-sub-group"
		>
			{children}
		</div>
	);

	const summaryButton = (action: PresentationAction, inBar: boolean) => {
		if (action === 'reject') {
			return refuseButton(copy.reject);
		}
		if (action === 'accept') {
			return allowButton(copy.accept);
		}
		return expandButton(
			customizeButtonText ?? (inBar ? copy.expandBar : copy.expand),
			inBar
		);
	};

	// Every presentation, the collapsed Banner included, keeps the host's
	// groups and their `banner.actionGroup` slot.
	const summaryRow = (inBar: boolean) =>
		summaryGroups.map((group) => {
			const buttons = group.map((action) => summaryButton(action, inBar));
			return group.length > 1
				? actionGroup(buttons, group.join('-'))
				: buttons[0];
		});

	// Contract 2: the footers come from the envelope, each button bound to
	// the control it presses; a `weight: 'equal'` group shares one look (§4.6).
	const SessionButton = envelope?.parts.ActionButton;
	const sessionGroups = (
		layer: 'first' | 'settings',
		inBar: boolean
	): ReactNode => {
		const footer =
			layer === 'first'
				? (shownBanner?.footer ?? null)
				: (envelope?.settings ?? null);
		if (!(envelope && SessionButton && footer)) {
			return null;
		}
		const weight = envelope.parts.equalWeight(footer, theme);
		const button = (action: SurfaceAction) => {
			if (action === 'customize') {
				// Customize opens the choices in place; all-in-one shows them
				// already, and a notice's is its own action.
				if (allInOne || layer === 'settings' || notice) {
					return null;
				}
				return (
					<SessionButton
						key={action}
						ref={expandRef}
						action={action}
						layer={layer}
						isPrimary={footer.primaryActions.includes(action)}
						look={weight.shared(action)}
						aria-expanded={expanded}
						// The collapsed bar has no panel to point at (PERM-09).
						aria-controls={inBar ? undefined : ids.panel}
						data-testid={ACTION_TEST_IDS[action]}
						earlyTap
						onClick={() => sessionAct(action, layer)}
						onWarm={warm}
					/>
				);
			}
			if (layer === 'first' && action === 'save') {
				return null;
			}
			return (
				<SessionButton
					key={action}
					action={action}
					layer={layer}
					isPrimary={footer.primaryActions.includes(action)}
					look={weight.shared(action)}
					slotKey={action === 'save' ? 'banner.saveButton' : undefined}
					data-testid={ACTION_TEST_IDS[action]}
					// As contract 1: every choice replays a tap made before
					// hydration, with the options open too; Save does not.
					earlyTap={action !== 'save'}
					onClick={() => sessionAct(action, layer)}
				/>
			);
		};
		return footer.actionGroups.map((group) => {
			const buttons = group.map(button).filter(Boolean);
			if (buttons.length === 0) {
				return null;
			}
			return buttons.length > 1 ? (
				<div
					key={group.join('-')}
					{...mergeSlotProps(getSlotProps(components, 'banner.actionGroup'), {
						baseClassName: [
							surfaceStyles.actionGroup,
							presentation.actionGroup,
							weight.groupClass(group),
						],
						noStyle,
					})}
					data-testid="consent-banner-footer-sub-group"
				>
					{buttons}
				</div>
			) : (
				buttons[0]
			);
		});
	};
	// The notice's action under contract 2, labelled from the pack.
	const sessionNoticeButton = (inBar: boolean) =>
		sessionNotice && !optionsOpen
			? expandButton(
					sessionNotice.label.lang ? (
						<span
							lang={sessionNotice.label.lang}
							dir={sessionNotice.label.dir}
						>
							{sessionNotice.label.text}
						</span>
					) : (
						sessionNotice.label.text
					),
					inBar
				)
			: null;
	// Contract 2: the pack's first-layer title and body, nothing else (§5).
	const titleText = envelope
		? envelope.parts.bannerText(envelope, 'title')
		: null;
	const descriptionText = envelope
		? envelope.parts.bannerText(envelope, 'body')
		: null;
	// Reopened, the banner reads as settings: the pack's settings title and
	// intro. US settings with a locked right show no intro, as the dialog's.
	const settingsEU =
		envelope?.settings?.orderedActions.includes('save') === true;
	const rightLocked =
		envelope?.rightEntries.some(
			({ control }) =>
				control.disabled === true && envelope.text.noteOf(control) !== null
		) ?? false;
	let shownTitle: ReactNode = titleText
		? titleText.content
		: (title ?? copy.title);
	if (asSettings && envelope) {
		shownTitle = envelope.slots['dialog.title'];
	}
	const shownDescription = (stock: string): ReactNode => {
		if (asSettings && envelope) {
			return !settingsEU && rightLocked ? null : envelope.slots['dialog.intro'];
		}
		return descriptionText ? descriptionText.content : (description ?? stock);
	};
	const descriptionProps =
		envelope && !asSettings
			? {
					'data-inth-carrier': carries ? 'firstLayer' : undefined,
					dir: descriptionText?.dir,
					lang: descriptionText?.lang,
					ref: firstLayerRef,
				}
			: undefined;
	const titleProps =
		envelope && !asSettings
			? { dir: titleText?.dir, lang: titleText?.lang }
			: undefined;

	const closeReopened = () => closeSettingsHost?.closeSettings();
	let footerContent: ReactNode;
	if (envelope && asSettings && !settingsEU) {
		// US settings apply as they are pressed: Done only closes.
		footerContent = (
			<ConsentButton
				action="custom-consent"
				performDefaultAction={false}
				isPrimary
				data-testid="consent-banner-done-button"
				onClick={closeReopened}
			>
				{envelope.slots['dialog.done']}
			</ConsentButton>
		);
	} else if (envelope && asSettings) {
		footerContent = sessionGroups('settings', false);
	} else if (envelope) {
		// A notice keeps its first layer's footer (OK) with its options open,
		// as contract 1 does; choices take the settings footer.
		footerContent =
			optionsOpen && !notice ? (
				sessionGroups('settings', false)
			) : (
				<>
					{sessionNoticeButton(false)}
					{sessionGroups('first', false)}
				</>
			);
	} else if (optionsOpen) {
		footerContent = notice ? (
			okButton
		) : (
			<>
				{actionGroup(
					<>
						{refuseButton(copy.rejectExpanded)}
						{allowButton(copy.acceptExpanded)}
					</>
				)}
				{saveButton}
			</>
		);
	} else if (notice) {
		footerContent = (
			<>
				{expandButton(customizeButtonText ?? copy.expand, false)}
				{okButton}
			</>
		);
	} else {
		footerContent = summaryRow(false);
	}

	const tag = hideBranding ? null : (
		<ConsentTag
			noStyle={noStyle}
			className={presentation.tag}
		/>
	);
	let panel: ReactNode = null;
	if (envelope && wantPanel) {
		panel = (
			<LazySessionPanel
				noStyle={noStyle}
				onReady={onPanelReady}
			>
				<envelope.parts.RightsRows
					surface="consent-banner"
					idPrefix={`inth-pc-${id}`}
					source={asSettings ? 'dialog' : 'banner'}
					slotKey="banner.rightsRow"
					noStyle={noStyle}
				/>
				<envelope.parts.CategoryGroup
					surface="consent-banner"
					idPrefix={`inth-pc-${id}`}
					source={asSettings ? 'dialog' : 'banner'}
					noStyle={noStyle}
					stale
				/>
			</LazySessionPanel>
		);
	}
	const scroll = (
		<div
			ref={scrollRef}
			className={cx(noStyle, expandStyles.scroll)}
			data-testid="consent-banner-body"
		>
			{panel}
		</div>
	);
	const status = (
		<output
			className={cx(noStyle, surfaceStyles.visuallyHidden)}
			aria-live="polite"
			aria-atomic="true"
			data-testid="consent-banner-status"
		>
			{announcementText(state.announcement)}
		</output>
	);

	// The × in the container's top corner: after the text in the head, and
	// at the end of a collapsed Banner's row.
	let closeButton: ReactNode = null;
	if (asSettings && envelope) {
		// Reopened settings can always close without a choice, as the dialog
		// could.
		closeButton = (
			<button
				type="button"
				className={cx(noStyle, surfaceStyles.close)}
				aria-label={envelope.slots['dialog.close']}
				data-testid="consent-banner-settings-close"
				onClick={closeReopened}
			>
				<CloseIcon />
			</button>
		);
	} else if (sessionClose) {
		closeButton = (
			<PromptCloseButton
				close={sessionClose}
				noStyle={noStyle}
				onClose={closeNow}
			/>
		);
	}

	let body: ReactNode;
	if (barCollapsed) {
		body = (
			<>
				<h2
					{...mergeSlotProps(getSlotProps(components, 'banner.title'), {
						baseClassName: surfaceStyles.visuallyHidden,
						noStyle,
					})}
					id={ids.title}
					data-testid="consent-banner-title"
					{...titleProps}
				>
					{shownTitle}
				</h2>
				<div className={cx(noStyle, presentation.row)}>
					<p
						{...mergeSlotProps(getSlotProps(components, 'description.banner'), {
							baseClassName: presentation.text,
							noStyle,
						})}
						data-testid="consent-banner-description"
						{...descriptionProps}
					>
						{shownDescription(copy.barDescription)}
						<InlineLegalLinks
							links={barLinks}
							context="banner"
							testIdPrefix="consent-banner-legal-link"
						/>
					</p>
					<div
						{...mergeSlotProps(getSlotProps(components, 'banner.footer'), {
							baseClassName: presentation.actions,
							noStyle,
						})}
						data-testid="consent-banner-footer"
					>
						{envelope ? (
							<>
								{sessionNoticeButton(true)}
								{sessionGroups('first', true)}
							</>
						) : null}
						{!envelope && notice ? (
							<>
								{expandButton(customizeButtonText ?? copy.expandBar, true)}
								{okButton}
							</>
						) : null}
						{envelope || notice ? null : summaryRow(true)}
					</div>
					{closeButton}
				</div>
				{status}
			</>
		);
	} else {
		body = (
			<>
				<div
					{...mergeSlotProps(getSlotProps(components, 'banner.header'), {
						baseClassName: [surfaceStyles.head, presentation.head],
						noStyle,
					})}
					data-testid="consent-banner-header"
				>
					<h2
						{...mergeSlotProps(getSlotProps(components, 'banner.title'), {
							baseClassName: surfaceStyles.title,
							noStyle,
						})}
						id={ids.title}
						data-testid="consent-banner-title"
						{...titleProps}
					>
						{shownTitle}
					</h2>
					<p
						{...mergeSlotProps(getSlotProps(components, 'description.banner'), {
							baseClassName: surfaceStyles.description,
							noStyle,
						})}
						data-testid="consent-banner-description"
						{...descriptionProps}
					>
						{shownDescription(copy.description)}
						<InlineLegalLinks
							links={links}
							context="banner"
							testIdPrefix="consent-banner-legal-link"
						/>
					</p>
					{closeButton}
				</div>
				{allInOne ? (
					<div
						{...mergeSlotProps(getSlotProps(components, 'banner.expand'), {
							baseClassName: presentation.body,
							noStyle,
						})}
						data-testid="consent-banner-expand-panel"
					>
						{scroll}
						{tag ? (
							<div className={cx(noStyle, presentation.tagSlot)}>{tag}</div>
						) : null}
					</div>
				) : (
					<div
						ref={panelRef}
						{...mergeSlotProps(getSlotProps(components, 'banner.expand'), {
							baseClassName: expandStyles.panel,
							noStyle,
						})}
						id={ids.panel}
						data-open={expanded}
						{...inertProps(!expanded)}
						data-testid="consent-banner-expand-panel"
					>
						<div className={cx(noStyle, expandStyles.inner)}>{scroll}</div>
					</div>
				)}
				{status}
				<div
					{...mergeSlotProps(getSlotProps(components, 'banner.footer'), {
						baseClassName: [surfaceStyles.footer, presentation.footer],
						noStyle,
					})}
					data-testid="consent-banner-footer"
				>
					{footerContent}
				</div>
			</>
		);
	}

	// The parts under the prompt read the state it renders: the held one
	// while it animates out.
	return (
		<SessionSurfaceContext.Provider value={envelope}>
			{pageStatus}
			<>
				{/* Before the buttons, so a tap on them is never missed. */}
				<EarlyTapScript
					act={replayTap}
					sessionHost={inPlaceHost}
				/>
				<SurfaceStyles
					sheets={sheets}
					noStyle={noStyle}
				/>
				<div
					ref={composedRootRef}
					{...rootProps}
					// The early-tap script records these with a tap, so a replay
					// against another model or prompt than the one the visitor
					// saw is dropped (`stillApplies` in core's `early-taps`).
					data-model={envelope ? undefined : model}
					// Under a session the early-tap script records the envelope,
					// so a tap replays only on the envelope it was made on (§2.5).
					data-prompt={
						envelope
							? shownBanner?.view.envelope.hash
							: snapshot.policyRule.prompt
					}
					// Contract 2: the container the project config chose, as placed on a desktop.
					data-container={envelope?.layout?.desktop.placement}
					data-placement={layout.placement}
					data-flow={layout.flow}
					data-edge-style={layout.edgeStyle}
					data-blocking={layout.blocking ? 'true' : undefined}
					// The envelope offers Close: the text leaves room for its ×.
					data-close={sessionClose || asSettings ? 'true' : undefined}
					data-expanded={expanded ? 'true' : undefined}
					data-reopened={asSettings ? 'true' : undefined}
					data-state={phase === 'leaving' ? 'closed' : 'open'}
					data-variant={variant}
					data-animation={disableAnimation ? 'off' : undefined}
					data-testid="consent-banner-root"
					{...{ [SURFACE_ROOT_ATTRIBUTE]: 'banner' }}
					// Contract 2: the surface is in the session's language (§5.4).
					dir={envelope ? envelope.text.dir : textDirection}
					lang={envelope?.text.language}
					// A prompt on its way out takes no input (PERM-05).
					{...inertProps(phase === 'leaving' || frozen)}
				>
					{layout.blocking ? (
						<div
							{...mergeSlotProps(getSlotProps(components, 'banner.overlay'), {
								baseClassName: surfaceStyles.scrim,
								noStyle,
							})}
							aria-hidden="true"
							data-testid="consent-banner-overlay"
						/>
					) : null}
					<div
						ref={shellRef}
						{...mergeSlotProps(getSlotProps(components, 'banner.cardShell'), {
							baseClassName: [surfaceStyles.shell, presentation.shell],
							noStyle,
						})}
						role={layout.blocking ? 'dialog' : undefined}
						aria-modal={layout.blocking ? true : undefined}
						aria-labelledby={layout.blocking ? ids.title : undefined}
						data-testid="consent-banner-shell"
					>
						{allInOne ? null : tag}
						<section
							ref={cardRef}
							{...mergeSlotProps(getSlotProps(components, 'banner.card'), {
								baseClassName: [surfaceStyles.card, presentation.card],
								noStyle,
							})}
							// Blocking moves the dialog role to the shell (PERM-08).
							role={layout.blocking ? undefined : 'region'}
							aria-labelledby={layout.blocking ? undefined : ids.title}
							tabIndex={-1}
							data-testid="consent-banner-card"
						>
							{body}
						</section>
					</div>
				</div>
			</>
		</SessionSurfaceContext.Provider>
	);
};

/**
 * The consent prompt for one container. Its own draft backs the
 * category switches, so Save records exactly what the options show.
 *
 * @internal
 */
export const PromptSurface = (props: SurfaceProps) => {
	const { noStyle, disableAnimation } = props;
	// The stock buttons read `noStyle` from here.
	const theme = useMemo(
		() => ({ disableAnimation, noStyle }),
		[disableAnimation, noStyle]
	);
	return (
		<LocalThemeContext.Provider value={theme}>
			<ConsentDraftProvider>
				<SurfaceContent {...props} />
			</ConsentDraftProvider>
		</LocalThemeContext.Provider>
	);
};
