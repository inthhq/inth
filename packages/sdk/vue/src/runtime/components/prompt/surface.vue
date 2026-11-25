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
import type { SurfaceActions } from '@inth/sdk/ui/utils/envelope-surface';
import { prefersReducedMotion } from '@inth/sdk/ui/utils/reduced-motion';
import type { SurfaceSlot } from '@inth/sdk/ui/utils/surface-slots';
import {
	computed,
	h,
	inject,
	onBeforeUnmount,
	onMounted,
	ref,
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
import ConsentSwitch from '../switch.vue';
import { bannerPageRegionKey } from './banner-page-region-key';
import EarlyTapScript from './early-tap-script';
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
const sessionSurface = useSessionSurface();
const refs = useSessionRefs();
const sessionBanner = computed(() => sessionSurface.value?.banner ?? null);

const layout = computed<ResolvedConsentLayout>(() =>
	phone.value ? props.container.phone : props.container.desktop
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
		return sessionBanner.value?.view.envelope.firstLayer === 'notice'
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
		return sessionBanner.value !== null && activeUI.value !== 'dialog';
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

const rootRef = ref<HTMLElement | null>(null);
const shellRef = ref<HTMLElement | null>(null);
const cardRef = ref<HTMLElement | null>(null);
const scrollRef = ref<HTMLElement | null>(null);
// The page's status region is the banner's (`prompt.vue`), so it is on the
// page before this chunk arrives; its class comes with this stylesheet.
const pageRegion = inject(bannerPageRegionKey, null);
pageRegion?.hide(surfaceStyles.visuallyHidden);

/** A choice was made here: release, announce and return focus as the prompt leaves. */
let committed: string | null = null;
let pendingPanelFocus = false;
/** Folding the options returns focus to Customize once it renders again. */
let pendingExpandFocus = false;
const panelReady = ref(false);

const allInOne = computed(() => layout.value.flow === 'all-in-one');
const bar = computed(() => layout.value.type === 'banner');
const expanded = computed(() => !allInOne.value && state.value.expanded);
const barCollapsed = computed(() => bar.value && !expanded.value);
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
	[phase, activeUI],
	() => {
		if (phase.value === 'shown' || committed === null) {
			return;
		}
		const message = committed;
		committed = null;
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
// (PERM-03, PERM-15).
const onKeyDown = (event: KeyboardEvent) => {
	if (event.key !== 'Escape' || event.defaultPrevented) {
		return;
	}
	const outcome = session.escape({
		blocking: layout.value.blocking,
		focusInside: Boolean(shellRef.value?.contains(document.activeElement)),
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
// The banner keeps the first layer's text it opened with after delivery
// ends the first layer.
const titleText = computed(() => {
	const current = sessionSurface.value;
	return current
		? (sessionBanner.value?.title?.text ?? current.title ?? '')
		: copy.value.title;
});
const bodyText = computed(() => {
	const current = sessionSurface.value;
	return current
		? (sessionBanner.value?.body?.text ?? current.description ?? '')
		: copy.value.description;
});
const barBodyText = computed(() =>
	sessionSurface.value ? bodyText.value : copy.value.barDescription
);
/** The policy links' labels under a session: the pack's, for the links it names. */
const sessionLinkLabels = computed(() =>
	sessionSurface.value
		? {
				cookiePolicy: slotText('link.cookie-policy'),
				privacyPolicy: slotText('link.privacy-policy'),
			}
		: undefined
);
/** `lang` and `dir` for first-layer text kept in another language (§5.4). */
const sessionTextAttrs = (which: 'title' | 'body') => {
	const shown = sessionBanner.value?.[which];
	return shown && shown.lang !== sessionSurface.value?.text.language
		? { dir: getTextDirection(shown.lang), lang: shown.lang }
		: {};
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
const expand = () => {
	panel.retry();
	void preload(loadPanel);
	panelWanted.value = true;
	pendingPanelFocus = true;
	session.expand();
	session.announce(
		sessionSurface.value ? slotText('announce.expanded') : copy.value.expanded
	);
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
	closeSettings: () => {
		session.collapse();
	},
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
const onPanelReady = () => {
	panelReady.value = true;
	releasePanelHydration();
};

// The in-place choices are the settings layer: opening them loads the
// wording formatter, and folding them without Save drops the draft (§3.4).
watch(
	optionsOpen,
	(open, wasOpen) => {
		const controller = sessionSurface.value?.controller;
		if (!controller || !showing.value) {
			return;
		}
		if (open) {
			controller.settingsOpened();
		} else if (wasOpen) {
			controller.closeSettings({
				closeSettings: () => undefined,
				openSettings: () => undefined,
			});
		}
	},
	{ immediate: true }
);
const sessionAct = (
	action: PresentationAction,
	layer: 'first' | 'settings'
) => {
	const current = sessionSurface.value;
	if (!current) {
		return;
	}
	// The outcome is announced as the prompt leaves (BNR-06).
	if (action === 'reject') {
		committed = slotText('announce.rejected');
	} else if (action === 'dismiss') {
		committed = '';
	} else if (action !== 'customize') {
		committed = slotText('announce.saved');
	}
	const actions =
		layer === 'first'
			? (current.banner?.actions ?? current.actions)
			: current.actions.as('banner');
	actions.act(action, bannerHost);
};
/** Save commits the draft; it is no envelope control of its own. */
const sessionControl = (
	actions: SurfaceActions,
	action: PresentationAction
) => {
	const control = actions.controls[action];
	return control === 'save' ? undefined : control;
};
/**
 * The envelope's actions in its groups, each button bound to its control.
 * A `weight: 'equal'` group renders with one look and one size (§4.6).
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
	const button = (action: PresentationAction) => {
		const isCustomize = action === 'customize';
		// Customize opens the choices in place; all-in-one shows them
		// already, and the first layer's Save is the settings layer's.
		if (
			(isCustomize && (allInOne.value || layer === 'settings')) ||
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
				'data-testid': `consent-banner-${action}-button`,
				earlyTap: layer === 'first',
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
/** The first layer's rights, objection switches and Close (§4.2). */
const SessionLinks = () => {
	const current = sessionSurface.value;
	return current
		? current.parts.links(
				{
					Switch: ConsentSwitch,
					components: config.value.components,
					refs,
					rights: snapshot.value.policyRule.rights,
					surface: current,
				},
				'first'
			)
		: null;
};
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
			:data-expanded="expanded ? 'true' : undefined"
			:data-state="phase === 'leaving' ? 'closed' : 'open'"
			:data-variant="variant"
			:data-animation="disableAnimation ? 'off' : undefined"
			data-testid="consent-banner-root"
			:[SURFACE_ROOT_ATTRIBUTE]="'banner'"
			:dir="sessionSurface ? sessionSurface.text.dir : textDirection"
			:lang="sessionSurface?.text.language"
			:inert="phase === 'leaving' || undefined"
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
									:labels="sessionLinkLabels"
								/>
							</p>
							<SessionLinks v-if="sessionSurface" />
							<div
								v-bind="
									slotAttrs(
										config.components?.banner?.footer,
										presentation.actions
									)
								"
								data-testid="consent-banner-footer"
							>
								<SessionActionRow
									v-if="sessionSurface"
									layer="first"
									:in-bar="true"
								/>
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
									:labels="sessionLinkLabels"
								/>
							</p>
							<SessionLinks v-if="sessionSurface" />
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
								v-if="sessionSurface"
								:layer="optionsOpen ? 'settings' : 'first'"
								:in-bar="false"
							/>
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
