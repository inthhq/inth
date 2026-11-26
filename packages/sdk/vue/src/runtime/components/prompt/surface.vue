<script setup lang="ts">
/**
 * The consent prompt: a Card, Banner or Drawer that shows the same
 * content, copy and decisions in every container. The entry components
 * beside this file (`card.vue`, `strip.vue` for the Banner, and
 * `drawer.vue`) import the stylesheet of one container each and pass its
 * class names, so a page downloads only the container it renders.
 *
 * The in-place options load with `panel.vue`, which brings the `expand`
 * stylesheet; this file reads only its class names.
 */
import { commitBannerChoice, resolveOptOutState } from '@inth/sdk/engine';
import type {
	BannerCommitAction,
	PresentationAction,
	ResolvedConsentLayout,
} from '@inth/sdk/engine';
import { SURFACE_ROOT_ATTRIBUTE } from '@inth/sdk/runtime/page-globals';
import type { EarlyConsentTap } from '@inth/sdk/runtime/page-globals';
import type { ConsentLegalLinkKey } from '@inth/sdk/schema/config';
import { replayEarlyConsentTaps } from '@inth/sdk/surface-actions';
import {
	announcementText,
	resolveBannerAllowedAnnouncement,
	resolvePrivacyChoicesBannerCopy,
	resolvePrivacyChoicesVariant,
} from '@inth/sdk/surface-state';
import {
	afterMotion,
	attachPageBlock,
	attachScrollFades,
	attachTopLayerTrap,
	deepActiveElement,
	restoreFocus,
} from '@inth/sdk/ui/primitives/surface';
import expandStyles from '@inth/sdk/ui/styles/components/consent-expand';
import surfaceStyles from '@inth/sdk/ui/styles/components/consent-surface';

import '@inth/sdk/ui/styles/components/consent-surface.css';
import {
	getTextDirection,
	resolveBrandingTag,
	tabbableElements,
} from '@inth/sdk/ui/utils';
import type { SurfaceHost } from '@inth/sdk/ui/utils/envelope-controller';
import { replayEarlyTaps } from '@inth/sdk/ui/utils/envelope-early-taps';
import type {
	SurfaceAction,
	SurfaceActions,
} from '@inth/sdk/ui/utils/envelope-surface';
import { prefersReducedMotion } from '@inth/sdk/ui/utils/reduced-motion';
import type { SurfaceSlot } from '@inth/sdk/ui/utils/surface-slots';
import {
	computed,
	h,
	inject,
	onBeforeUnmount,
	onMounted,
	provide,
	ref,
	shallowRef,
	Teleport,
	useId,
	watch,
} from 'vue';

import { useConsentConfig } from '../../composables/config';
import { useConsentInit } from '../../composables/use-consent-init';
import {
	useConsentKernel,
	useConsentKernelContext,
	useConsentSnapshot,
	useHasConsentUi,
} from '../../composables/use-consent-kernel';
import { useMounted } from '../../composables/use-mounted';
import { useSurfaceTranslations } from '../../composables/use-surface-translations';
import { useSessionRefs } from '../../session-adapter';
import { useSessionSurface } from '../../session-surface';
import type { SessionSurface } from '../../session-surface';
import { symbolSessionSurface } from '../../utils/consent-symbols.model';
import { slotAttrs } from '../../utils/slot-attrs';
import type { RuntimeConsentConfig } from '../../vue-consent-kernel-context.model';
import { loadConsentDialog } from '../dialog/load-panel';
import ChoiceButton from '../parts/choice-button.vue';
import { importComponent } from '../parts/import-component';
import InlineLegalLinks from '../parts/inline-legal-links.vue';
import { provideChoiceDraft } from '../parts/use-choice-draft';
import { useHydrationHold } from '../parts/use-hydration-hold';
import { usePhoneLayout } from '../parts/use-phone-layout';
import { useRetryableComponent } from '../parts/use-retryable-component';
import {
	rightsBundleOf,
	useOptOutReceiptData,
	useSurfaceSession,
} from '../parts/use-surface-session';
import { bannerPageRegionKey } from './banner-page-region-key';
import EarlyTapScript from './early-tap-script';
import PromptCloseButton from './prompt-close-button.vue';
import type {
	ActionGroups,
	ContainerStyles,
	PromptContainer,
} from './prompt.model';
import BannerTag from './tag.vue';

/** The options, loaded when Customize first opens them, or at once in a side Drawer. */
const loadPanel = () => importComponent(() => import('./panel.vue'));

/** Exits are 160ms; the controllers add their own slack. */
const EXIT_MS = 160;
/**
 * How long Customize waits for its options to render folded before it
 * opens without them. Longer than a warm or local load takes, short enough
 * that a slow one still answers the press.
 */
const OPEN_WAIT_MS = 200;
/**
 * The longest a contract-2 choice keeps the prompt held and out of reach
 * while core answers. Core answers at once unless it has to refresh or
 * send earlier acts first; past this the banner takes input again.
 */
const CHOICE_LIMIT_MS = 5000;
/** The stock test id of each footer action on the prompt. */
const ACTION_TEST_IDS: Record<SurfaceAction, string> = {
	accept: 'consent-banner-accept-button',
	customize: 'consent-banner-customize-button',
	dismiss: 'consent-banner-dismiss-button',
	reject: 'consent-banner-reject-button',
	save: 'consent-banner-save-button',
};
const DEFAULT_MODELS = ['opt-in', 'opt-out'];
const DEFAULT_ACTION_GROUPS: ActionGroups = [
	['reject', 'accept'],
	['customize'],
];
/** The customize control: Customize, or a notice's rights link. */
const EXPAND_CONTROL =
	'[data-testid="consent-banner-customize-button"], [data-testid="consent-banner-right-link-opt-out"]';
const CARD_LINKS: ConsentLegalLinkKey[] = ['privacyPolicy', 'cookiePolicy'];
/**
 * Where focus goes after a choice (BNR-06, ARCH-03): React's targets, then
 * Vue's `ConsentDialogLink`, which stands in for its "Your Privacy
 * Choices" link.
 */
const RETURN_TARGETS = [
	'[data-testid="privacy-choices-link"]',
	'[data-testid="consent-dialog-trigger"]',
	'[data-testid="consent-dialog-link"]',
];

const props = defineProps<{
	container: PromptContainer;
	/**
	 * The first-layer actions the policy allows, in the host's order and
	 * groups. Absent, every action shows in the default order.
	 */
	actionGroups?: ActionGroups;
	/** Class names of this container's sheet. */
	presentation: ContainerStyles;
	/** Skip the exit. Defaults to the config's. */
	disableAnimation?: boolean;
}>();

type Phase = 'hidden' | 'shown' | 'leaving';

const kernel = useConsentKernel();
const snapshot = useConsentSnapshot();
const config = useConsentConfig();
const init = useConsentInit();
const hasConsentUi = useHasConsentUi();
const translations = useSurfaceTranslations();
const textDirection = computed(() =>
	getTextDirection(init.value?.translations?.language)
);
const { session, state } = useSurfaceSession();
const receiptData = useOptOutReceiptData();
const { draft } = provideChoiceDraft();
const phone = usePhoneLayout();
const mounted = useMounted();
const id = useId().replace(/:/gu, '');
const ids = {
	panel: `inth-pc-${id}-panel`,
	prefix: `inth-pc-${id}`,
	title: `inth-pc-${id}-title`,
};

// Contract 2: a session's envelope decides whether the prompt shows, its
// copy, its actions and its in-place options (impl/sdk.md §4.2). Its
// layout comes in through `container`.
const liveEnvelope = useSessionSurface();
const refs = useSessionRefs();
const liveBanner = computed(() => liveEnvelope.value?.banner ?? null);
// The prompt keeps what it shows while it animates out, as contract 1's
// does (BNR-06). The controller drops its banner the moment the first
// layer is answered, so the exit renders the last state that had one.
const heldEnvelope = shallowRef<SessionSurface | null>(liveEnvelope.value);
watch(
	liveEnvelope,
	(live) => {
		if (live?.banner) {
			heldEnvelope.value = live;
		}
	},
	{ flush: 'sync' }
);
/** A choice made here, and how the prompt stood when it was pressed. */
interface Choice {
	envelope: SessionSurface | null;
	expanded: boolean;
}
// A choice made here freezes the prompt as it stood when it was pressed:
// recording it changes the envelope (its Reject and Accept go) and folds
// the options a moment before the banner is answered, and the prompt must
// not redraw itself on its way out.
const choice = shallowRef<Choice | null>(null);
const held = computed(() => {
	const live = liveEnvelope.value;
	const kept = heldEnvelope.value;
	return !liveBanner.value &&
		kept?.banner &&
		kept.controller === live?.controller
		? kept
		: live;
});
/** The session state the prompt renders: the live one, or the one it holds. */
const sessionSurface = computed<SessionSurface | null>(() => {
	const live = liveEnvelope.value;
	const made = choice.value;
	return live && made?.envelope?.controller === live.controller
		? made.envelope
		: held.value;
});
const sessionBanner = computed(() => sessionSurface.value?.banner ?? null);
// The parts under the prompt read the state it renders: the held one while
// it animates out.
provide(symbolSessionSurface, sessionSurface);

// The exit keeps the layout it showed with, too: an answered first layer
// resolves another (a notice never blocks; what follows it may).
const shownContainer = computed(() =>
	sessionSurface.value !== liveEnvelope.value && sessionSurface.value?.layout
		? sessionSurface.value.layout
		: props.container
);
const layout = computed<ResolvedConsentLayout>(() =>
	phone.value ? shownContainer.value.phone : shownContainer.value.desktop
);
// The effective model: an `iab` rule whose vendor list is unavailable
// falls back to the standard opt-in prompt.
const model = computed(() =>
	snapshot.value.resolution.status === 'matched'
		? snapshot.value.model
		: 'opt-in'
);
const variant = computed(() => {
	if (sessionSurface.value) {
		// The banner keeps the first layer it opened with after delivery ends it.
		return (sessionBanner.value?.view.envelope ?? sessionSurface.value.envelope)
			?.firstLayer === 'notice'
			? 'notice'
			: 'choice';
	}
	return resolvePrivacyChoicesVariant({
		...snapshot.value.policyRule,
		model: model.value,
	});
});
const activeUI = computed(() => snapshot.value.activeUI ?? 'none');
const disableAnimation = computed(() =>
	Boolean(props.disableAnimation ?? config.value.disableAnimation)
);
const wantsShow = computed(() => {
	if (sessionSurface.value) {
		return liveBanner.value !== null && activeUI.value !== 'dialog';
	}
	const configured = config.value.bannerModels ?? config.value.models;
	const models = configured?.length ? configured : DEFAULT_MODELS;
	return (
		hasConsentUi.value &&
		activeUI.value === 'banner' &&
		models.includes(model.value) &&
		variant.value !== 'none'
	);
});

const phase = ref<Phase>(wantsShow.value ? 'shown' : 'hidden');
// Follow the kernel. Opening the dialog removes the prompt at once, even
// mid-exit (PERM-05); any other end plays the exit, unless there is no
// motion to play.
watch(
	[wantsShow, activeUI],
	() => {
		if (wantsShow.value) {
			phase.value = 'shown';
		} else if (phase.value === 'shown') {
			phase.value =
				activeUI.value === 'dialog' ||
				disableAnimation.value ||
				prefersReducedMotion()
					? 'hidden'
					: 'leaving';
		} else if (phase.value === 'leaving' && activeUI.value === 'dialog') {
			phase.value = 'hidden';
		}
	},
	{ flush: 'sync' }
);
// The exit is over: the next banner starts from the surface session, and
// nothing renders the held state any more.
watch(
	phase,
	(value) => {
		if (value !== 'hidden') {
			return;
		}
		choice.value = null;
		if (!liveBanner.value && heldEnvelope.value?.banner) {
			heldEnvelope.value = liveEnvelope.value;
		}
	},
	{ flush: 'sync' }
);

const rootRef = ref<HTMLElement | null>(null);
const shellRef = ref<HTMLElement | null>(null);
const cardRef = ref<HTMLElement | null>(null);
const panelRef = ref<HTMLElement | null>(null);
const scrollRef = ref<HTMLElement | null>(null);
// The page's status region is the banner's (`prompt.vue`), so it is on the
// page before this chunk arrives; its class comes with this stylesheet.
const pageRegion = inject(bannerPageRegionKey, null);
pageRegion?.hide(surfaceStyles.visuallyHidden);

/** A choice was made here: release, announce and return focus as the prompt leaves. */
let committed: string | null = null;
/**
 * The hold of the contract-2 press `committed` speaks for, until core has
 * answered it. A press core refuses takes back only its own announcement,
 * never a later press's with the same words; one still unanswered
 * announces nothing, however the prompt came to leave.
 */
let committedBy: object | null = null;
/** The hold of the last press core recorded: its announcement may run. */
const recordedBy = shallowRef<object | null>(null);
/** The button a contract-2 choice was pressed with, for focus after a refusal. */
let pressedWith: HTMLElement | null = null;
/** Customize was pressed before its options rendered: they open once they have. */
let pendingOpen = false;
/** Opens them anyway once the wait is over, so a slow load still answers the press. */
let openDeadline: ReturnType<typeof setTimeout> | undefined;
let pendingPanelFocus = false;
/** Folding the options returns focus to Customize once it renders again. */
let pendingExpandFocus = false;
const panelReady = ref(false);

const allInOne = computed(() => layout.value.flow === 'all-in-one');
const bar = computed(() => layout.value.type === 'banner');
// The exit keeps the options as they were shown, open or folded (BNR-06).
// Recording a choice folds them in the surface session, and under contract
// 2 it does so a moment before the banner is answered, so a choice made
// here keeps how they stood when it was pressed.
const liveExpanded = computed(() => !allInOne.value && state.value.expanded);
const heldExpanded = ref(liveExpanded.value);
watch(
	[wantsShow, liveExpanded],
	([shows, live]) => {
		if (shows) {
			heldExpanded.value = live;
		}
	},
	{ flush: 'sync' }
);
const expanded = computed(
	() =>
		!allInOne.value &&
		(choice.value?.expanded ??
			(wantsShow.value ? liveExpanded.value : heldExpanded.value))
);
const barCollapsed = computed(() => bar.value && !expanded.value);
// A hold belongs to the banner its choice was made on. One that shows again
// before the exit ends (a new policy asks again), another policy's banner
// that replaced it without leaving first, or a session that was replaced,
// starts clean and takes input. The same banner redrawn (an earlier press
// of it came back stale) keeps a later press's hold.
watch(
	[choice, wantsShow, phase, liveEnvelope],
	() => {
		const made = choice.value;
		if (made === null) {
			return;
		}
		const live = liveEnvelope.value;
		const banner = liveBanner.value;
		if (
			(wantsShow.value && phase.value === 'leaving') ||
			(made.envelope !== null &&
				(made.envelope.controller !== live?.controller ||
					(banner !== null && made.envelope.banner?.policy !== banner.policy)))
		) {
			choice.value = null;
		}
	},
	{ flush: 'sync' }
);
// A session or a banner that was replaced says nothing for a press the old
// one never answered here.
let answeredBy = {
	controller: liveEnvelope.value?.controller,
	policy: liveBanner.value?.policy,
};
watch(
	[() => liveEnvelope.value?.controller, liveBanner],
	([controller, banner]) => {
		const last = answeredBy;
		const replaced =
			last.controller !== controller ||
			(banner !== null && last.policy !== banner.policy);
		answeredBy = {
			controller,
			// No banner showing keeps the last one's, to tell the next apart.
			policy: banner === null ? last.policy : banner.policy,
		};
		if (replaced && committedBy !== null) {
			committedBy = null;
			committed = null;
		}
	}
);
// Held from the press until the exit ends. A contract-2 choice core refuses
// lets go at once (`heldUntil`). Otherwise a hold has a limit, so a banner
// never stays out of reach: an answer that takes this long has hung.
const frozen = computed(() => choice.value !== null && wantsShow.value);
watch(frozen, (value, _previous, onCleanup) => {
	if (!value) {
		return;
	}
	const timer = setTimeout(() => {
		choice.value = null;
	}, CHOICE_LIMIT_MS);
	onCleanup(() => clearTimeout(timer));
});
// The prompt takes no input while its choice is in flight (PERM-05). One
// that core refused gives focus back to the button that made it.
watch(
	[frozen, wantsShow],
	() => {
		const pressed = pressedWith;
		if (frozen.value || !pressed) {
			return;
		}
		pressedWith = null;
		if (!wantsShow.value) {
			return;
		}
		// Focus went nowhere while the prompt was out of reach: the page's
		// body, or the host of the shadow root the prompt is in.
		const scope = rootRef.value?.getRootNode();
		const active = deepActiveElement(document);
		const nowhere =
			active === null ||
			active === document.body ||
			(typeof ShadowRoot !== 'undefined' &&
				scope instanceof ShadowRoot &&
				active === scope.host);
		if (nowhere) {
			// The button, or the card when the refusal redrew it away.
			(pressed.isConnected ? pressed : cardRef.value)?.focus({
				preventScroll: true,
			});
		}
	},
	{ flush: 'post' }
);
const showing = computed(() => phase.value !== 'hidden');
const blocking = computed(
	() => layout.value.blocking && phase.value === 'shown'
);
const optionsOpen = computed(() => allInOne.value || expanded.value);
const panelWanted = ref(allInOne.value);
const wantPanel = computed(() => panelWanted.value || optionsOpen.value);
// Options the server rendered (all-in-one) hydrate once their chunk
// arrives; the deferred banner keeps the server's snapshot until then.
const releasePanelHydration =
	showing.value && wantPanel.value ? useHydrationHold() : () => undefined;
// A failed chunk loads again on the next Customize or snapshot.
const panel = useRetryableComponent(loadPanel, releasePanelHydration);
watch(snapshot, () => panel.retry());

// All-in-one has nothing to fold. An expansion left from the phone Drawer
// would reopen when the viewport narrows again, and Escape would spend a
// press folding it with no Customize to focus (PERM-13).
watch(
	[allInOne, () => state.value.expanded],
	([isAllInOne, isExpanded]) => {
		if (!isAllInOne) {
			return;
		}
		pendingExpandFocus = false;
		if (isExpanded) {
			session.collapse();
		}
	},
	{ immediate: true }
);

watch(
	phase,
	(value, _previous, onCleanup) => {
		const root = rootRef.value;
		if (value !== 'leaving' || !root) {
			return;
		}
		onCleanup(
			afterMotion(
				root.querySelector('*') ?? root,
				() => {
					phase.value = 'hidden';
				},
				{ duration: EXIT_MS, reducedMotion: prefersReducedMotion() }
			)
		);
	},
	{ flush: 'post' }
);

/** Move focus to "Your Privacy Choices", or leave it where it is. */
const focusReturnTarget = () => {
	restoreFocus({ fallbacks: RETURN_TARGETS });
};

// After a choice: the page is released, the outcome is announced in the
// page's status region, and focus moves to "Your Privacy Choices"
// (BNR-06). Not when the dialog took over.
watch(
	[phase, activeUI, recordedBy],
	() => {
		if (
			phase.value === 'shown' ||
			committed === null ||
			// Core has not answered the press yet (the prompt left for another
			// reason): it speaks once it is recorded.
			(committedBy !== null && committedBy !== recordedBy.value)
		) {
			return;
		}
		const message = committed;
		committed = null;
		committedBy = null;
		if (activeUI.value === 'dialog') {
			return;
		}
		if (message) {
			pageRegion?.announce(message);
		}
		const active = document.activeElement;
		if (
			!active ||
			active === document.body ||
			rootRef.value?.contains(active)
		) {
			focusReturnTarget();
		}
	},
	{ flush: 'post' }
);

// Blocking (BNR-13): the shell, card and tag together, is the modal
// boundary (PERM-08). Focus moves to the card and stays in the shell.
watch(
	[blocking, rootRef, shellRef],
	(_value, _previous, onCleanup) => {
		const root = rootRef.value;
		const shell = shellRef.value;
		if (!(blocking.value && root && shell)) {
			return;
		}
		const release = attachPageBlock(root);
		const untrap = attachTopLayerTrap(shell, {
			initialFocus: cardRef.value ?? 'first-tabbable',
		});
		onCleanup(() => {
			untrap();
			release();
		});
	},
	{ flush: 'post', immediate: true }
);

// Escape folds the options or closes a confirmation, never the prompt
// (PERM-03, PERM-15). A prompt whose choice is in flight takes no input,
// this key included: the listener is the document's, which `inert` on the
// prompt does not reach.
const onKeyDown = (event: KeyboardEvent) => {
	if (event.key !== 'Escape' || event.defaultPrevented || frozen.value) {
		return;
	}
	const focusInside = Boolean(shellRef.value?.contains(document.activeElement));
	const reach = layout.value.blocking || focusInside;
	// Customize is still waiting for its options: Escape takes it back.
	if (pendingOpen && reach) {
		pendingOpen = false;
		clearTimeout(openDeadline);
		event.preventDefault();
		return;
	}
	// Contract 2: the rights row's open confirmation closes first, as
	// contract 1's does (PERM-15). The lift stays unconfirmed.
	const controller = sessionSurface.value?.controller;
	if (liveEnvelope.value?.confirm && controller && reach) {
		controller.cancelLift();
		event.preventDefault();
		return;
	}
	const outcome = session.escape({
		blocking: layout.value.blocking,
		focusInside,
	});
	if (outcome === 'ignore') {
		return;
	}
	event.preventDefault();
	if (outcome === 'collapse') {
		pendingExpandFocus = true;
	}
};
watch(
	phase,
	(value, _previous, onCleanup) => {
		if (value !== 'shown' || typeof document === 'undefined') {
			return;
		}
		document.addEventListener('keydown', onKeyDown);
		onCleanup(() => document.removeEventListener('keydown', onKeyDown));
	},
	{ immediate: true }
);

// The options load with Customize, and warm on intent (`warm`). Unlike
// React's warming, importing the chunk applies its stylesheet, so it
// never loads in idle time: the folded panel keeps its unstyled box until
// the visitor reaches for the options, as React's does.

// The first control of the options takes focus once they render.
watch(
	[expanded, panelReady],
	(_value, _previous, onCleanup) => {
		if (!(expanded.value && panelReady.value && pendingPanelFocus)) {
			return;
		}
		pendingPanelFocus = false;
		// The panel's own rules arrive with it, and its content becomes
		// visible as they apply; try again for a few frames until it can
		// take focus.
		let frames = 0;
		let handle = 0;
		const focusFirst = () => {
			const first = scrollRef.value
				? tabbableElements(scrollRef.value)[0]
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
		onCleanup(() => cancelAnimationFrame(handle));
	},
	{ flush: 'post' }
);

watch(
	expanded,
	(value) => {
		if (!value && pendingExpandFocus) {
			pendingExpandFocus = false;
			rootRef.value
				?.querySelector<HTMLElement>(EXPAND_CONTROL)
				?.focus({ preventScroll: true });
		}
	},
	{ flush: 'post' }
);

// Scroll-edge fades (LAY-08) on whichever scroll area shows.
watch(
	[optionsOpen, panelReady, scrollRef],
	(_value, _previous, onCleanup) => {
		const area = scrollRef.value;
		if (!(area && optionsOpen.value && panelReady.value)) {
			return;
		}
		onCleanup(attachScrollFades(area));
	},
	{ flush: 'post' }
);

const bundle = computed(() =>
	rightsBundleOf(snapshot.value, receiptData.value)
);
const gpc = computed(
	() => resolveOptOutState(snapshot.value).lock === 'gpc-active'
);
/** Contract 1's copy. A session's surface reads none of it. */
const copy = computed(() =>
	resolvePrivacyChoicesBannerCopy(translations.value, {
		bundle: bundle.value,
		gpc: gpc.value,
		variant: variant.value,
	})
);
/**
 * Every word a session's surface shows is the pack's (§4.2): a slot the
 * pack lacks renders empty, and the controller reports it.
 */
const slotText = (slot: SurfaceSlot): string =>
	sessionSurface.value?.slots[slot] ?? '';
// Contract 2: the pack's first-layer title and body, nothing else (§5).
// The banner keeps the first layer's text it opened with after delivery
// ends the first layer.
const sessionTitle = computed(() => {
	const current = sessionSurface.value;
	return current ? current.parts.bannerText(current, 'title') : null;
});
const sessionBody = computed(() => {
	const current = sessionSurface.value;
	return current ? current.parts.bannerText(current, 'body') : null;
});
const titleText = computed(() =>
	sessionTitle.value ? sessionTitle.value.content : copy.value.title
);
const bodyText = computed(() =>
	sessionBody.value ? sessionBody.value.content : copy.value.description
);
const barBodyText = computed(() =>
	sessionBody.value ? sessionBody.value.content : copy.value.barDescription
);
/** `lang` and `dir` for first-layer text kept in another language (§5.4). */
const sessionTextAttrs = (which: 'title' | 'body') => {
	const shown = which === 'title' ? sessionTitle.value : sessionBody.value;
	return shown?.lang ? { dir: shown.dir, lang: shown.lang } : {};
};
/** The first layer's notice text is what delivers its notice (§4.6). */
const descriptionAttrs = computed(() =>
	sessionBanner.value?.body
		? { ...sessionTextAttrs('body'), 'data-inth-carrier': 'firstLayer' }
		: sessionTextAttrs('body')
);
const titleAttrs = computed(() => sessionTextAttrs('title'));
const descriptionRef = computed(() =>
	sessionBanner.value?.body ? refs.carrier('firstLayer') : undefined
);

const commit = (action: BannerCommitAction, actionAt?: number) => {
	const { plan } = commitBannerChoice(kernel, action, {
		actionAt,
		draft: action === 'save' ? draft : undefined,
		uiSource: 'banner',
	});
	let message = copy.value.saved;
	if (action === 'refuse') {
		message = copy.value.rejected;
	} else if (plan.keptOff !== null) {
		message = resolveBannerAllowedAnnouncement(translations.value, {
			bundle: bundle.value,
			gpc: plan.keptOff === 'gpc',
		});
	}
	committed = message;
};
const acknowledge = (actionAt?: number) => {
	committed = '';
	session.commit();
	void kernel.commands.dismissNotice(
		actionAt === undefined ? undefined : { actionAt }
	);
};
/** Start a chunk early. A failed load shows when the part renders. */
const preload = async (load: () => Promise<unknown>) => {
	try {
		await load();
	} catch {
		// The part's own load retries and reports it.
	}
};
/** Opens the options and says so. */
const openOptions = () => {
	session.expand();
	session.announce(
		sessionSurface.value ? slotText('announce.expanded') : copy.value.expanded
	);
};
const expand = () => {
	panel.retry();
	void preload(loadPanel);
	panelWanted.value = true;
	pendingPanelFocus = true;
	// A collapsed Banner has no folded panel: opening it swaps its row for
	// the header and the options, as before.
	if (panelReady.value || barCollapsed.value) {
		openOptions();
		return;
	}
	// The options and the rules that fold them arrive with their chunk. They
	// open once they have rendered folded, so the height animates from the
	// folded panel to the rows; opened at once, the panel would jump to its
	// full height when the rules arrive. A load that takes longer than the
	// wait opens as it used to, so the press is answered.
	pendingOpen = true;
	clearTimeout(openDeadline);
	openDeadline = setTimeout(() => {
		if (pendingOpen) {
			pendingOpen = false;
			openOptions();
		}
	}, OPEN_WAIT_MS);
};
// A pending open ends with the prompt: one that left, gave way to the
// dialog or now shows its options from the start opens nothing later.
const mayOpen = computed(
	() => wantsShow.value && !allInOne.value && choice.value === null
);
watch(mayOpen, (may) => {
	if (!may) {
		pendingOpen = false;
		clearTimeout(openDeadline);
	}
});
onBeforeUnmount(() => clearTimeout(openDeadline));
/**
 * The options rendered folded, with their rules in the page: open them now,
 * so the height animates from the folded panel.
 */
const openFromFolded = () => {
	if (!pendingOpen) {
		return;
	}
	pendingOpen = false;
	clearTimeout(openDeadline);
	if (!mayOpen.value) {
		return;
	}
	const folded = panelRef.value;
	// The folded panel needs a computed style before it opens, or the
	// browser has nothing to animate from.
	// oxlint-disable-next-line no-unused-expressions -- Reading the height computes the style.
	folded?.offsetHeight;
	// Its rules arrived with its rows, so the browser has just started to
	// animate from the unstyled panel to the folded one (the rows fading
	// out). End those transitions at once: the panel opens from folded, its
	// rows fading in as the height grows. Only transitions: an animation a
	// site runs inside the options is its own, and one that never ends
	// cannot be finished.
	for (const arriving of folded?.getAnimations?.({ subtree: true }) ?? []) {
		if (
			typeof CSSTransition !== 'undefined' &&
			arriving instanceof CSSTransition
		) {
			arriving.finish();
		}
	}
	openOptions();
};
const warm = () => {
	void preload(loadPanel);
	void preload(loadConsentDialog);
};

/**
 * Contract 2: Customize opens the choices in place, as the stock prompt
 * does; settings links and rights that need a choice open the dialog.
 */
const bannerHost: SurfaceHost = {
	// The choice that closes the settings answers the banner, which leaves
	// as it is shown: nothing folds first.
	closeSettings: () => undefined,
	openSettings: () => {
		if (!allInOne.value) {
			expand();
		}
	},
};

// A tap on the server-rendered prompt before it hydrated is held by the
// inline script (`EarlyTapScript`). From here the prompt's own handlers
// work: stop the script and replay the tap through them once the runtime
// has started, so it commits through this prompt's plan and Customize
// opens the options in place. A choice records the time of the tap. The
// runtime is read when asked: under the deferred context it attaches later.
const kernelContext = useConsentKernelContext();
const nonce = computed(() => (config.value as RuntimeConsentConfig).nonce);
const replayTap = (tap: EarlyConsentTap) => {
	if (tap.action === 'accept') {
		commit('allow', tap.at);
	} else if (tap.action === 'reject') {
		commit('refuse', tap.at);
	} else if (tap.action === 'dismiss') {
		acknowledge(tap.at);
	} else if (tap.action === 'customize' && !allInOne.value) {
		expand();
	}
};
let stopEarlyTaps: (() => void) | undefined;
onMounted(() => {
	// Under a session a tap replays only on the banner of the envelope it
	// was made on (§2.5 rule 2).
	const current = sessionSurface.value;
	stopEarlyTaps = current
		? replayEarlyTaps(current.controller, bannerHost)
		: replayEarlyConsentTaps(kernel, {
				act: replayTap,
				started: () => kernelContext.runtime?.started ?? false,
			});
});
onBeforeUnmount(() => stopEarlyTaps?.());

// The "Consent by [INTH]" tag (BNR-11, §5). The hostname is read after
// mount, so server-rendered and hydrated HTML match.
const hostname = ref<string | undefined>(undefined);
onMounted(() => {
	hostname.value = window.location.hostname;
});
const hideBranding = computed(() =>
	Boolean(config.value.bannerHideBranding ?? config.value.hideBranding)
);
const tag = computed(() =>
	hideBranding.value
		? null
		: resolveBrandingTag({
				branding: init.value?.branding,
				hostname: hostname.value,
				noStyle: true,
				styles: {},
				surface: 'banner',
			})
);

const notice = computed(() => variant.value === 'notice');
// The policy's first-layer actions, in the host's order (BNR-15). A
// notice's "Your Privacy Choices" is the opt-out right, not an action, so
// it stays.
const summaryGroups = computed(() =>
	(props.actionGroups ?? DEFAULT_ACTION_GROUPS)
		.map((group) =>
			group.filter(
				(action) =>
					action === 'reject' || action === 'accept' || action === 'customize'
			)
		)
		.filter((group) => group.length > 0)
);

/** One summary button, so every container renders the same three. */
const SummaryButton = (buttonProps: {
	action: PresentationAction;
	label: string;
	expanded: boolean;
	inBar: boolean;
}) => {
	if (buttonProps.action === 'reject') {
		return h(
			ChoiceButton,
			{
				consentAction: 'reject',
				'data-testid': 'consent-banner-reject-button',
				earlyTap: true,
				onClick: () => commit('refuse'),
			},
			() => buttonProps.label
		);
	}
	if (buttonProps.action === 'accept') {
		return h(
			ChoiceButton,
			{
				consentAction: 'accept',
				'data-testid': 'consent-banner-accept-button',
				earlyTap: true,
				onClick: () => commit('allow'),
			},
			() => buttonProps.label
		);
	}
	return h(
		ChoiceButton,
		{
			'aria-controls': buttonProps.inBar ? undefined : ids.panel,
			'aria-expanded': buttonProps.expanded,
			consentAction: 'customize',
			'data-testid': 'consent-banner-customize-button',
			earlyTap: true,
			isPrimary: true,
			onClick: expand,
			onFocus: warm,
			onPointerenter: warm,
		},
		() => buttonProps.label
	);
};
SummaryButton.props = ['action', 'label', 'expanded', 'inBar'];
const summaryLabel = (action: PresentationAction, inBar: boolean): string => {
	if (action === 'reject') {
		return copy.value.reject;
	}
	if (action === 'accept') {
		return copy.value.accept;
	}
	return inBar ? copy.value.expandBar : copy.value.expand;
};
/** The host's group wrapper and its `banner.actionGroup` part. */
const groupAttrs = () => ({
	...slotAttrs(config.value.components?.banner?.actionGroup, [
		surfaceStyles.actionGroup,
		props.presentation.actionGroup,
	]),
	'data-testid': 'consent-banner-footer-sub-group',
});
/**
 * The summary in the host's groups. Every container, the collapsed
 * Banner included, keeps the groups and their `banner.actionGroup` part.
 */
const SummaryRow = (rowProps: { inBar: boolean }) =>
	summaryGroups.value.map((group) => {
		const buttons = group.map((action) =>
			h(SummaryButton, {
				action,
				expanded: expanded.value,
				inBar: rowProps.inBar,
				key: action,
				label: summaryLabel(action, rowProps.inBar),
			})
		);
		return group.length > 1
			? h('div', { ...groupAttrs(), key: group.join('-') }, buttons)
			: buttons[0];
	});
SummaryRow.props = ['inBar'];
/**
 * `bannerLegalLinks` picks the policy links, as React's `legalLinks` prop
 * does: unset shows the stock pair, and an empty list shows none. The
 * config's defaults fill a `null`, so it reads as unset. The collapsed
 * Banner keeps to the privacy policy, so its text stays on one line.
 */
const links = computed<readonly ConsentLegalLinkKey[]>(
	() => config.value.bannerLegalLinks ?? CARD_LINKS
);
const barLinks = computed(() =>
	links.value.filter((key) => key === 'privacyPolicy')
);
/**
 * Contract 2: the policy links labelled from the pack (`link.*`), at the
 * URLs the session's `/init` gives, else the host's.
 */
const sessionLinkEntries = (keys: readonly ConsentLegalLinkKey[]) => {
	const current = sessionSurface.value;
	return current
		? current.parts.legalLinks(current, config.value.legalLinks, keys)
		: undefined;
};
const onPanelReady = () => {
	panelReady.value = true;
	releasePanelHydration();
	openFromFolded();
};

// The in-place choices are the settings layer: opening them loads the
// wording formatter, and folding them without Save drops the draft (§3.4).
const choicesShown = computed(() => wantsShow.value && optionsOpen.value);
watch(
	[choicesShown, () => sessionSurface.value?.controller],
	([shown, controller], previous) => {
		if (!controller) {
			return;
		}
		const wasShown = previous?.[0] === true;
		if (shown) {
			controller.settingsOpened();
		} else if (wasShown && wantsShow.value) {
			controller.closeSettings({
				closeSettings: () => undefined,
				openSettings: () => undefined,
			});
		}
	},
	{ immediate: true }
);
/** A choice was pressed: hold the prompt as it stands, and open nothing after it. */
const hold = (): Choice => {
	pendingOpen = false;
	clearTimeout(openDeadline);
	const made = { envelope: sessionSurface.value, expanded: expanded.value };
	choice.value = made;
	return made;
};
/**
 * Holds the prompt as it stands from a contract-2 press until core has
 * answered it (`answer` resolves whether it was recorded). `said` is what
 * the press announces once recorded (`''`: nothing).
 */
const heldUntil = (said: string, answer: () => Promise<boolean>) => {
	const made = hold();
	committed = said;
	committedBy = made;
	// The button itself, inside a shadow root too. A click that did not
	// focus its button (a pointer in Safari) has none to return to.
	const pressed = deepActiveElement(document);
	pressedWith =
		pressed instanceof HTMLElement && rootRef.value?.contains(pressed)
			? pressed
			: null;
	const settle = async () => {
		// Recorded, it ends the banner, which leaves as it is held. Refused
		// (the view changed under it) or failed, the banner stays, shows what
		// it has now and has nothing to announce.
		let recorded = false;
		try {
			recorded = await answer();
		} catch {
			recorded = false;
		}
		if (recorded) {
			// Answered: the prompt leaves on this press, so it says this
			// press's words, even if a later press is still in flight.
			committed = said;
			committedBy = made;
			recordedBy.value = made;
			return;
		}
		if (choice.value === made) {
			choice.value = null;
		}
		if (committedBy === made) {
			committedBy = null;
			committed = null;
		}
	};
	void settle();
};
const sessionAct = (action: SurfaceAction, layer: 'first' | 'settings') => {
	const current = sessionSurface.value;
	if (!current) {
		return;
	}
	const actions =
		layer === 'first'
			? (current.banner?.actions ?? current.actions)
			: current.actions.as('banner');
	if (action === 'customize') {
		actions.act(action, bannerHost);
		return;
	}
	// The outcome is announced as the prompt leaves (BNR-06), once core has
	// recorded it.
	let said = slotText('announce.saved');
	if (action === 'reject') {
		said = slotText('announce.rejected');
	} else if (action === 'dismiss') {
		said = '';
	}
	heldUntil(said, () => actions.acted(action, bannerHost));
};
// Contract 2: Close, only when the site's presentation asks for it. It
// ends the prompt as the pack says closing does, with nothing to announce,
// and the prompt leaves as it stands. Its × is the header's last child, or
// ends a collapsed Banner's row, with no wrapper around it.
const sessionClose = computed(() => {
	const current = sessionSurface.value;
	return current ? current.parts.close(current) : null;
});
const closeNow = () => {
	const actions = sessionBanner.value?.actions;
	if (actions) {
		heldUntil('', () => actions.closed());
	}
};
// Contract 2: a notice's own action, contract 1's "Do not sell or share"
// link: its first-layer right link, else its settings link. It opens the
// rights in place and is bound to its control for the render check.
const sessionNotice = computed(() => {
	const current = sessionSurface.value;
	return current ? current.parts.noticeAction(current) : null;
});
/** Save commits the draft; it is no envelope control of its own. */
const sessionControl = (actions: SurfaceActions, action: SurfaceAction) => {
	const control = actions.controls[action];
	return control === 'save' ? undefined : control;
};
/**
 * The envelope's actions in its groups, each button bound to its control.
 * A `weight: 'equal'` group renders with one look and one size (§4.6). A
 * notice keeps its first layer's footer (OK) with its options open, as
 * contract 1 does; choices take the settings footer.
 */
const SessionActionRow = (rowProps: {
	layer: 'first' | 'settings';
	inBar: boolean;
}) => {
	const current = sessionSurface.value;
	const { layer, inBar } = rowProps;
	const footer =
		layer === 'first' ? (current?.banner?.footer ?? null) : current?.settings;
	if (!(current && footer)) {
		return null;
	}
	const equal = current.parts.equalWeight(footer, config.value.theme);
	const shownIn =
		layer === 'first' ? current.banner?.view.envelope : current.envelope;
	const button = (action: SurfaceAction) => {
		const isCustomize = action === 'customize';
		// Customize opens the choices in place; all-in-one shows them
		// already, and a notice's is its own action. The first layer's Save
		// is the settings layer's.
		if (
			(isCustomize &&
				(allInOne.value || layer === 'settings' || notice.value)) ||
			(layer === 'first' && action === 'save')
		) {
			return null;
		}
		const control = sessionControl(footer, action);
		const shared = equal.shared(action);
		// Customize warms the options and the dialog on intent.
		const intent = isCustomize ? warm : undefined;
		return h(
			ChoiceButton,
			{
				'aria-controls': isCustomize && !inBar ? ids.panel : undefined,
				'aria-expanded': isCustomize ? expanded.value : undefined,
				consentAction: action,
				'data-inth-control': control,
				'data-testid': ACTION_TEST_IDS[action],
				// As contract 1: every choice replays a tap made before
				// hydration, with the options open too; Save does not.
				earlyTap: action !== 'save',
				isPrimary: footer.primaryActions.includes(action),
				key: action,
				mode: shared?.mode,
				onClick: () => sessionAct(action, layer),
				onFocus: intent,
				onPointerenter: intent,
				part:
					action === 'save'
						? config.value.components?.banner?.saveButton
						: undefined,
				ref: control ? refs.bind(control) : undefined,
				variant: shared?.variant,
			},
			() => {
				// The control's pack text, in its own language (§5.4); Save,
				// no envelope control, reads `control.save`.
				const entry = control
					? shownIn?.controls.find((c) => c.id === control)
					: undefined;
				return entry
					? current.parts.controlLabel(current, entry)
					: (current.labels[action] ?? '');
			}
		);
	};
	return footer.actionGroups.map((group) => {
		const buttons = group.map(button).filter((b) => b !== null);
		if (buttons.length < 2) {
			return buttons[0] ?? null;
		}
		const attrs: Record<string, unknown> = groupAttrs();
		return h(
			'div',
			{
				...attrs,
				class: [attrs.class, equal.groupClass(group)],
				key: group.join('-'),
			},
			buttons
		);
	});
};
SessionActionRow.props = ['layer', 'inBar'];
/**
 * The notice's action under contract 2 (contract 1's "Do not sell or
 * share" link), labelled from the pack. It reads as a link, in the
 * text-on-surface blue in both palettes (VIS-02), and opens the rights in
 * place; a settings link also records its own press. It goes once the
 * options are open.
 */
const SessionNoticeButton = (buttonProps: { inBar: boolean }) => {
	const action = sessionNotice.value;
	if (!action || optionsOpen.value) {
		return null;
	}
	const { label } = action;
	return h(
		'button',
		{
			type: 'button',
			...slotAttrs(
				config.value.components?.banner?.rightLink,
				surfaceStyles.rightLink
			),
			'aria-controls': buttonProps.inBar ? undefined : ids.panel,
			'aria-expanded': expanded.value,
			// A tap before hydration replays as Customize: the options
			// expand in place.
			'data-action': 'customize',
			'data-inth-control': action.control.id,
			'data-testid': 'consent-banner-right-link-opt-out',
			onClick:
				action.kind === 'settings'
					? () => sessionAct('customize', 'first')
					: expand,
			onFocus: warm,
			onPointerenter: warm,
			ref: refs.bind(action.control.id),
		},
		label.lang
			? h('span', { dir: label.dir, lang: label.lang }, label.text)
			: label.text
	);
};
SessionNoticeButton.props = ['inBar'];
// The prompt's root joins the render check (§4.6).
watch(
	[rootRef, () => sessionSurface.value?.controller],
	([root]) => {
		refs.bind('surface')?.(root);
	},
	{ flush: 'post', immediate: true }
);
</script>

<template>
	<Teleport
		to="body"
		:disabled="!mounted"
	>
		<EarlyTapScript
			v-if="showing"
			:nonce="nonce"
		/>
		<div
			v-if="showing"
			ref="rootRef"
			v-bind="
				slotAttrs(config.components?.banner?.root, [
					surfaceStyles.root,
					presentation.root,
				])
			"
			:data-model="sessionSurface ? undefined : model"
			:data-prompt="
				sessionBanner
					? sessionBanner.view.envelope.hash
					: snapshot.policyRule.prompt
			"
			:data-container="sessionSurface?.layout?.desktop.placement"
			:data-placement="layout.placement"
			:data-flow="layout.flow"
			:data-edge-style="layout.edgeStyle"
			:data-blocking="layout.blocking ? 'true' : undefined"
			:data-close="sessionClose ? 'true' : undefined"
			:data-expanded="expanded ? 'true' : undefined"
			:data-state="phase === 'leaving' ? 'closed' : 'open'"
			:data-variant="variant"
			:data-animation="disableAnimation ? 'off' : undefined"
			data-testid="consent-banner-root"
			:[SURFACE_ROOT_ATTRIBUTE]="'banner'"
			:dir="sessionSurface ? sessionSurface.text.dir : textDirection"
			:lang="sessionSurface?.text.language"
			:inert="phase === 'leaving' || frozen || undefined"
		>
			<div
				v-if="layout.blocking"
				v-bind="
					slotAttrs(config.components?.banner?.overlay, surfaceStyles.scrim)
				"
				aria-hidden="true"
				data-testid="consent-banner-overlay"
			/>
			<div
				ref="shellRef"
				v-bind="
					slotAttrs(config.components?.banner?.cardShell, [
						surfaceStyles.shell,
						presentation.shell,
					])
				"
				:role="layout.blocking ? 'dialog' : undefined"
				:aria-modal="layout.blocking ? true : undefined"
				:aria-labelledby="layout.blocking ? ids.title : undefined"
				data-testid="consent-banner-shell"
			>
				<BannerTag
					v-if="tag && !allInOne"
					:tag="tag"
					:class-name="presentation.tag"
				/>
				<section
					ref="cardRef"
					v-bind="
						slotAttrs(config.components?.banner?.card, [
							surfaceStyles.card,
							presentation.card,
						])
					"
					:role="layout.blocking ? undefined : 'region'"
					:aria-labelledby="layout.blocking ? undefined : ids.title"
					tabindex="-1"
					data-testid="consent-banner-card"
				>
					<template v-if="barCollapsed">
						<h2
							v-bind="{
								...slotAttrs(
									config.components?.banner?.title,
									surfaceStyles.visuallyHidden
								),
								...titleAttrs,
							}"
							:id="ids.title"
							data-testid="consent-banner-title"
						>
							{{ titleText }}
						</h2>
						<div :class="presentation.row">
							<p
								v-bind="{
									...slotAttrs(
										config.components?.description?.banner,
										presentation.text
									),
									...descriptionAttrs,
								}"
								:ref="descriptionRef"
								data-testid="consent-banner-description"
							>
								{{ barBodyText
								}}<InlineLegalLinks
									:links="barLinks"
									:entries="sessionLinkEntries(barLinks)"
								/>
							</p>
							<div
								v-bind="
									slotAttrs(
										config.components?.banner?.footer,
										presentation.actions
									)
								"
								data-testid="consent-banner-footer"
							>
								<template v-if="sessionSurface">
									<SessionNoticeButton :in-bar="true" />
									<SessionActionRow
										layer="first"
										:in-bar="true"
									/>
								</template>
								<template v-else-if="notice">
									<!-- The collapsed bar has no panel to point at (PERM-09). -->
									<button
										type="button"
										v-bind="
											slotAttrs(
												config.components?.banner?.rightLink,
												surfaceStyles.rightLink
											)
										"
										:aria-expanded="expanded"
										data-action="customize"
										data-testid="consent-banner-right-link-opt-out"
										@click="expand"
										@focus="warm"
										@pointerenter="warm"
									>
										{{ copy.expandBar }}
									</button>
									<ChoiceButton
										consent-action="dismiss"
										is-primary
										early-tap
										data-testid="consent-banner-dismiss-button"
										@click="acknowledge()"
									>
										{{ copy.ok }}
									</ChoiceButton>
								</template>
								<SummaryRow
									v-else
									:in-bar="true"
								/>
							</div>
							<PromptCloseButton
								v-if="sessionClose"
								:close="sessionClose"
								:bind-ref="refs.bind(sessionClose.control.id)"
								@close="closeNow"
							/>
						</div>
						<output
							:class="surfaceStyles.visuallyHidden"
							aria-live="polite"
							aria-atomic="true"
							data-testid="consent-banner-status"
							>{{ announcementText(state.announcement) }}</output
						>
					</template>
					<template v-else>
						<div
							v-bind="
								slotAttrs(config.components?.banner?.header, [
									surfaceStyles.head,
									presentation.head,
								])
							"
							data-testid="consent-banner-header"
						>
							<h2
								v-bind="{
									...slotAttrs(
										config.components?.banner?.title,
										surfaceStyles.title
									),
									...titleAttrs,
								}"
								:id="ids.title"
								data-testid="consent-banner-title"
							>
								{{ titleText }}
							</h2>
							<p
								v-bind="{
									...slotAttrs(
										config.components?.description?.banner,
										surfaceStyles.description
									),
									...descriptionAttrs,
								}"
								:ref="descriptionRef"
								data-testid="consent-banner-description"
							>
								{{ bodyText
								}}<InlineLegalLinks
									:links="links"
									:entries="sessionLinkEntries(links)"
								/>
							</p>
							<PromptCloseButton
								v-if="sessionClose"
								:close="sessionClose"
								:bind-ref="refs.bind(sessionClose.control.id)"
								@close="closeNow"
							/>
						</div>
						<div
							v-if="allInOne"
							v-bind="
								slotAttrs(config.components?.banner?.expand, presentation.body)
							"
							data-testid="consent-banner-expand-panel"
						>
							<div
								ref="scrollRef"
								:class="expandStyles.scroll"
								data-testid="consent-banner-body"
							>
								<component
									:is="panel.component.value"
									v-if="wantPanel && !panel.failed.value"
									:variant="variant"
									:id-prefix="ids.prefix"
									ui-source="banner"
									@ready="onPanelReady"
								/>
							</div>
							<div
								v-if="tag"
								:class="presentation.tagSlot"
							>
								<BannerTag
									:tag="tag"
									:class-name="presentation.tag"
								/>
							</div>
						</div>
						<div
							v-else
							ref="panelRef"
							v-bind="
								slotAttrs(config.components?.banner?.expand, expandStyles.panel)
							"
							:id="ids.panel"
							:data-open="expanded"
							:inert="!expanded || undefined"
							data-testid="consent-banner-expand-panel"
						>
							<div :class="expandStyles.inner">
								<div
									ref="scrollRef"
									:class="expandStyles.scroll"
									data-testid="consent-banner-body"
								>
									<component
										:is="panel.component.value"
										v-if="wantPanel && !panel.failed.value"
										:variant="variant"
										:id-prefix="ids.prefix"
										ui-source="banner"
										@ready="onPanelReady"
									/>
								</div>
							</div>
						</div>
						<output
							:class="surfaceStyles.visuallyHidden"
							aria-live="polite"
							aria-atomic="true"
							data-testid="consent-banner-status"
							>{{ announcementText(state.announcement) }}</output
						>
						<div
							v-bind="
								slotAttrs(config.components?.banner?.footer, [
									surfaceStyles.footer,
									presentation.footer,
								])
							"
							data-testid="consent-banner-footer"
						>
							<SessionActionRow
								v-if="sessionSurface && optionsOpen && !notice"
								layer="settings"
								:in-bar="false"
							/>
							<template v-else-if="sessionSurface">
								<SessionNoticeButton :in-bar="false" />
								<SessionActionRow
									layer="first"
									:in-bar="false"
								/>
							</template>
							<template v-else-if="optionsOpen">
								<ChoiceButton
									v-if="notice"
									consent-action="dismiss"
									is-primary
									early-tap
									data-testid="consent-banner-dismiss-button"
									@click="acknowledge()"
								>
									{{ copy.ok }}
								</ChoiceButton>
								<template v-else>
									<div v-bind="groupAttrs()">
										<ChoiceButton
											consent-action="reject"
											early-tap
											data-testid="consent-banner-reject-button"
											@click="commit('refuse')"
										>
											{{ copy.rejectExpanded }}
										</ChoiceButton>
										<ChoiceButton
											consent-action="accept"
											early-tap
											data-testid="consent-banner-accept-button"
											@click="commit('allow')"
										>
											{{ copy.acceptExpanded }}
										</ChoiceButton>
									</div>
									<ChoiceButton
										consent-action="save"
										is-primary
										:part="config.components?.banner?.saveButton"
										data-testid="consent-banner-save-button"
										@click="commit('save')"
									>
										{{ copy.save }}
									</ChoiceButton>
								</template>
							</template>
							<template v-else-if="notice">
								<!-- The notice's rights action reads as a link, in the
								     text-on-surface blue in both palettes (VIS-02). -->
								<button
									type="button"
									v-bind="
										slotAttrs(
											config.components?.banner?.rightLink,
											surfaceStyles.rightLink
										)
									"
									:aria-expanded="expanded"
									:aria-controls="ids.panel"
									data-action="customize"
									data-testid="consent-banner-right-link-opt-out"
									@click="expand"
									@focus="warm"
									@pointerenter="warm"
								>
									{{ copy.expand }}
								</button>
								<ChoiceButton
									consent-action="dismiss"
									is-primary
									early-tap
									data-testid="consent-banner-dismiss-button"
									@click="acknowledge()"
								>
									{{ copy.ok }}
								</ChoiceButton>
							</template>
							<SummaryRow
								v-else
								:in-bar="false"
							/>
						</div>
					</template>
				</section>
			</div>
		</div>
	</Teleport>
</template>
