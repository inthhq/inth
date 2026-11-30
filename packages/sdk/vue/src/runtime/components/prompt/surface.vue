<script setup lang="ts">
/**
 * The consent prompt: a Card, Banner or Drawer rendered purely from the
 * policies session's envelope. The entry components beside this file
 * (`card.vue`, `strip.vue`, `drawer.vue`) import one container stylesheet
 * each and pass its class names.
 */
import type { ResolvedConsentLayout } from '@inth/sdk/engine';
import { SURFACE_ROOT_ATTRIBUTE } from '@inth/sdk/runtime/page-globals';
import type { ConsentLegalLinkKey } from '@inth/sdk/schema/config';
import { announcementText } from '@inth/sdk/surface-state';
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
import { resolveBrandingTag, tabbableElements } from '@inth/sdk/ui/utils';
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
	nextTick,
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
import { useConsentSnapshot } from '../../composables/use-consent-kernel';
import { useMounted } from '../../composables/use-mounted';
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
import { useHydrationHold } from '../parts/use-hydration-hold';
import { usePhoneLayout } from '../parts/use-phone-layout';
import { useRetryableComponent } from '../parts/use-retryable-component';
import { useSurfaceSession } from '../parts/use-surface-session';
import { bannerPageRegionKey } from './banner-page-region-key';
import EarlyTapScript from './early-tap-script';
import PromptCloseButton from './prompt-close-button.vue';
import type { ContainerStyles, PromptContainer } from './prompt.model';
import BannerTag from './tag.vue';

/** The options, loaded when Customize first opens them, or at once in a side Drawer. */
const loadPanel = () => importComponent(() => import('./panel.vue'));

const EXIT_MS = 160;
const OPEN_WAIT_MS = 200;
const CHOICE_LIMIT_MS = 5000;

const ACTION_TEST_IDS: Record<SurfaceAction, string> = {
	accept: 'consent-banner-accept-button',
	customize: 'consent-banner-customize-button',
	dismiss: 'consent-banner-dismiss-button',
	reject: 'consent-banner-reject-button',
	save: 'consent-banner-save-button',
};
const EXPAND_CONTROL =
	'[data-testid="consent-banner-customize-button"], [data-testid="consent-banner-right-link-opt-out"]';
const CARD_LINKS: ConsentLegalLinkKey[] = ['privacyPolicy', 'cookiePolicy'];
const RETURN_TARGETS = [
	'[data-testid="privacy-choices-link"]',
	'[data-testid="consent-dialog-trigger"]',
	'[data-testid="consent-dialog-link"]',
];

const props = defineProps<{
	container: PromptContainer;
	presentation: ContainerStyles;
	disableAnimation?: boolean;
}>();

type Phase = 'hidden' | 'shown' | 'leaving';

const snapshot = useConsentSnapshot();
const config = useConsentConfig();
const init = useConsentInit();
const { session, state } = useSurfaceSession();
const phone = usePhoneLayout();
const mounted = useMounted();
const id = useId().replace(/:/gu, '');
const ids = {
	panel: `inth-pc-${id}-panel`,
	prefix: `inth-pc-${id}`,
	title: `inth-pc-${id}-title`,
};

const liveEnvelope = useSessionSurface();
const refs = useSessionRefs();
const liveBanner = computed(() => liveEnvelope.value?.banner ?? null);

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

interface Choice {
	envelope: SessionSurface | null;
	expanded: boolean;
}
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

const sessionSurface = computed<SessionSurface | null>(() => {
	const live = liveEnvelope.value;
	const made = choice.value;
	return live && made?.envelope?.controller === live.controller
		? made.envelope
		: held.value;
});
const sessionBanner = computed(() => sessionSurface.value?.banner ?? null);
provide(symbolSessionSurface, sessionSurface);

const shownContainer = computed(() =>
	sessionSurface.value !== liveEnvelope.value && sessionSurface.value?.layout
		? sessionSurface.value.layout
		: props.container
);
const layout = computed<ResolvedConsentLayout>(() =>
	phone.value ? shownContainer.value.phone : shownContainer.value.desktop
);

const variant = computed(() =>
	(sessionBanner.value?.view.envelope ?? sessionSurface.value?.envelope)
		?.firstLayer === 'notice'
		? 'notice'
		: 'choice'
);
const activeUI = computed(() => snapshot.value.activeUI ?? 'none');
const disableAnimation = computed(() =>
	Boolean(props.disableAnimation ?? config.value.disableAnimation)
);
const wantsShow = computed(
	() => liveBanner.value !== null && activeUI.value !== 'dialog'
);

const phase = ref<Phase>(wantsShow.value ? 'shown' : 'hidden');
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

watch(
	[() => phase.value === 'shown', () => liveEnvelope.value?.controller],
	([open, controller], _previous, onCleanup) => {
		if (open && controller) {
			onCleanup(controller.mountBanner());
		}
	},
	{ immediate: true }
);

const rootRef = ref<HTMLElement | null>(null);
const shellRef = ref<HTMLElement | null>(null);
const cardRef = ref<HTMLElement | null>(null);
const panelRef = ref<HTMLElement | null>(null);
const scrollRef = ref<HTMLElement | null>(null);
const pageRegion = inject(bannerPageRegionKey, null);
pageRegion?.hide(surfaceStyles.visuallyHidden);

let committed: string | null = null;
let committedBy: object | null = null;
const recordedBy = shallowRef<object | null>(null);
let pressedWith: HTMLElement | null = null;
let pendingOpen = false;
let openDeadline: ReturnType<typeof setTimeout> | undefined;
let pendingPanelFocus = false;
let pendingExpandFocus = false;
const panelReady = ref(false);

const allInOne = computed(() => layout.value.flow === 'all-in-one');
const bar = computed(
	() => layout.value.type === 'banner' || layout.value.type === 'pill'
);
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
			policy: banner === null ? last.policy : banner.policy,
		};
		if (replaced && committedBy !== null) {
			committedBy = null;
			committed = null;
		}
	}
);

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
		const scope = rootRef.value?.getRootNode();
		const active = deepActiveElement(document);
		const nowhere =
			active === null ||
			active === document.body ||
			(typeof ShadowRoot !== 'undefined' &&
				scope instanceof ShadowRoot &&
				active === scope.host);
		if (nowhere) {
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
const releasePanelHydration =
	showing.value && wantPanel.value ? useHydrationHold() : () => undefined;
const panel = useRetryableComponent(loadPanel, releasePanelHydration);
watch(snapshot, () => panel.retry());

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

const focusReturnTarget = () => {
	restoreFocus({ fallbacks: RETURN_TARGETS });
};

watch(
	[phase, activeUI, recordedBy],
	() => {
		if (
			phase.value === 'shown' ||
			committed === null ||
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

watch(
	[blocking, mounted, rootRef, shellRef],
	(_value, _previous, onCleanup) => {
		if (!(blocking.value && mounted.value)) {
			return;
		}
		let cancelled = false;
		let release: (() => void) | undefined;
		let untrap: (() => void) | undefined;
		onCleanup(() => {
			cancelled = true;
			untrap?.();
			release?.();
		});
		void (async () => {
			await nextTick();
			const root = rootRef.value;
			const shell = shellRef.value;
			if (cancelled || !(blocking.value && root && shell)) {
				return;
			}
			release = attachPageBlock(root);
			untrap = attachTopLayerTrap(shell, {
				initialFocus: cardRef.value ?? 'first-tabbable',
			});
		})();
	},
	{ flush: 'post', immediate: true }
);

const onKeyDown = (event: KeyboardEvent) => {
	if (event.key !== 'Escape' || event.defaultPrevented || frozen.value) {
		return;
	}
	const focusInside = Boolean(shellRef.value?.contains(document.activeElement));
	const reach = layout.value.blocking || focusInside;
	if (pendingOpen && reach) {
		pendingOpen = false;
		clearTimeout(openDeadline);
		event.preventDefault();
		return;
	}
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

watch(
	[expanded, panelReady],
	(_value, _previous, onCleanup) => {
		if (!(expanded.value && panelReady.value && pendingPanelFocus)) {
			return;
		}
		pendingPanelFocus = false;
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

const slotText = (slot: SurfaceSlot): string =>
	sessionSurface.value?.slots[slot] ?? '';

const sessionTitle = computed(() => {
	const current = sessionSurface.value;
	return current ? current.parts.bannerText(current, 'title') : null;
});
const sessionBody = computed(() => {
	const current = sessionSurface.value;
	return current ? current.parts.bannerText(current, 'body') : null;
});
const titleText = computed(() => sessionTitle.value?.content ?? '');
const bodyText = computed(() => sessionBody.value?.content ?? '');
const sessionTextAttrs = (which: 'title' | 'body') => {
	const shown = which === 'title' ? sessionTitle.value : sessionBody.value;
	return shown?.lang ? { dir: shown.dir, lang: shown.lang } : {};
};
const descriptionAttrs = computed(() =>
	sessionBanner.value?.body
		? { ...sessionTextAttrs('body'), 'data-inth-carrier': 'firstLayer' }
		: sessionTextAttrs('body')
);
const titleAttrs = computed(() => sessionTextAttrs('title'));
const descriptionRef = computed(() =>
	sessionBanner.value?.body ? refs.carrier('firstLayer') : undefined
);

const preload = async (load: () => Promise<unknown>) => {
	try {
		await load();
	} catch {
		// The part's own load retries and reports it.
	}
};
const openOptions = () => {
	session.expand();
	session.announce(slotText('announce.expanded'));
};
const expand = () => {
	panel.retry();
	void preload(loadPanel);
	panelWanted.value = true;
	pendingPanelFocus = true;
	if (panelReady.value || barCollapsed.value) {
		openOptions();
		return;
	}
	pendingOpen = true;
	clearTimeout(openDeadline);
	openDeadline = setTimeout(() => {
		if (pendingOpen) {
			pendingOpen = false;
			openOptions();
		}
	}, OPEN_WAIT_MS);
};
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
	// oxlint-disable-next-line no-unused-expressions -- Reading the height computes the style.
	folded?.offsetHeight;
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

const bannerHost: SurfaceHost = {
	closeSettings: () => undefined,
	openSettings: () => {
		if (!allInOne.value) {
			expand();
		}
	},
};

const nonce = computed(() => (config.value as RuntimeConsentConfig).nonce);
let stopEarlyTaps: (() => void) | undefined;
watch(
	[mounted, () => sessionSurface.value],
	([isMounted, current]) => {
		if (
			!isMounted ||
			!current ||
			current.session.view === null ||
			stopEarlyTaps
		) {
			return;
		}
		stopEarlyTaps = replayEarlyTaps(current.controller, bannerHost);
	},
	{ immediate: true }
);
onBeforeUnmount(() => stopEarlyTaps?.());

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
const groupAttrs = () => ({
	...slotAttrs(config.value.components?.banner?.actionGroup, [
		surfaceStyles.actionGroup,
		props.presentation.actionGroup,
	]),
	'data-testid': 'consent-banner-footer-sub-group',
});

const links = computed<readonly ConsentLegalLinkKey[]>(
	() => config.value.bannerLegalLinks ?? CARD_LINKS
);
const barLinks = computed(() =>
	links.value.filter((key) => key === 'privacyPolicy')
);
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

const hold = (): Choice => {
	pendingOpen = false;
	clearTimeout(openDeadline);
	const made = { envelope: sessionSurface.value, expanded: expanded.value };
	choice.value = made;
	return made;
};
const heldUntil = (said: string, answer: () => Promise<boolean>) => {
	const made = hold();
	committed = said;
	committedBy = made;
	const pressed = deepActiveElement(document);
	pressedWith =
		pressed instanceof HTMLElement && rootRef.value?.contains(pressed)
			? pressed
			: null;
	const settle = async () => {
		let recorded = false;
		try {
			recorded = await answer();
		} catch {
			recorded = false;
		}
		if (recorded) {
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
	let said = slotText('announce.saved');
	if (action === 'reject') {
		said = slotText('announce.rejected');
	} else if (action === 'dismiss') {
		said = '';
	}
	heldUntil(said, () => actions.acted(action, bannerHost));
};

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
const sessionNotice = computed(() => {
	const current = sessionSurface.value;
	return current ? current.parts.noticeAction(current) : null;
});
const sessionControl = (actions: SurfaceActions, action: SurfaceAction) => {
	const control = actions.controls[action];
	return control === 'save' ? undefined : control;
};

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
		if (
			(isCustomize &&
				(allInOne.value || layer === 'settings' || notice.value)) ||
			(layer === 'first' && action === 'save')
		) {
			return null;
		}
		const control = sessionControl(footer, action);
		const shared = equal.shared(action);
		const intent = isCustomize ? warm : undefined;
		return h(
			ChoiceButton,
			{
				'aria-controls': isCustomize && !inBar ? ids.panel : undefined,
				'aria-expanded': isCustomize ? expanded.value : undefined,
				consentAction: action,
				'data-inth-control': control,
				'data-testid': ACTION_TEST_IDS[action],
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
			v-if="showing && sessionSurface"
			ref="rootRef"
			v-bind="
				slotAttrs(config.components?.banner?.root, [
					surfaceStyles.root,
					presentation.root,
				])
			"
			:data-prompt="sessionBanner?.view.envelope.hash"
			:data-container="sessionSurface.layout?.desktop.placement"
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
			:dir="sessionSurface.text.dir"
			:lang="sessionSurface.text.language"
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
								{{ bodyText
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
								<SessionNoticeButton :in-bar="true" />
								<SessionActionRow
									layer="first"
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
									:id-prefix="ids.prefix"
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
										:id-prefix="ids.prefix"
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
								v-if="optionsOpen && !notice"
								layer="settings"
								:in-bar="false"
							/>
							<template v-else>
								<SessionNoticeButton :in-bar="false" />
								<SessionActionRow
									layer="first"
									:in-bar="false"
								/>
							</template>
						</div>
					</template>
				</section>
			</div>
		</div>
	</Teleport>
</template>
