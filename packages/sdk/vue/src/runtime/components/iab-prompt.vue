<script setup lang="ts">
import { resolveLayout } from '@inth/sdk/engine';
import type {
	ConsentContainer,
	ConsentEdgeStyle,
	Model,
	ResolvedConsentLayout,
} from '@inth/sdk/engine';
import {
	resolveIABBannerCopy,
	resolveIABBannerSummary,
} from '@inth/sdk/iab/headless';
import { SURFACE_ROOT_ATTRIBUTE } from '@inth/sdk/runtime/page-globals';
import {
	attachPageBlock,
	attachScrollFades,
	attachTopLayerTrap,
	containsComposed,
	deepActiveElement,
	focusExpandedPanel,
	readFocusModality,
	restoreFocus,
} from '@inth/sdk/ui/primitives/surface';
import type { FocusModality } from '@inth/sdk/ui/primitives/surface';

import '@inth/sdk/ui/styles/components/consent-surface.css';
import bannerPresentation from '@inth/sdk/ui/styles/components/consent-banner';

import '@inth/sdk/ui/styles/components/consent-banner.css';
import cardPresentation from '@inth/sdk/ui/styles/components/consent-card';

import '@inth/sdk/ui/styles/components/consent-card.css';
import drawerPresentation from '@inth/sdk/ui/styles/components/consent-drawer';

import '@inth/sdk/ui/styles/components/consent-drawer.css';
import expandStyles from '@inth/sdk/ui/styles/components/consent-expand';

import '@inth/sdk/ui/styles/components/consent-expand.css';
import surfaceStyles from '@inth/sdk/ui/styles/components/consent-surface';

import '@inth/sdk/ui/styles/components/iab-surface.css';
import iabStyles from '@inth/sdk/ui/styles/components/iab-surface';
import { getTextDirection, resolveBrandingTag } from '@inth/sdk/ui/utils';
import {
	computed,
	defineAsyncComponent,
	nextTick,
	onMounted,
	ref,
	Teleport,
	toValue,
	useId,
	watch,
} from 'vue';

import {
	useConsentActiveUI,
	useConsentConfig,
	useConsentIABSave,
	useConsentIABSelection,
	useConsentInit,
	useIABTranslations,
} from '#inth/composables';
import type { IABPreferenceTab } from '#inth/composables';

import {
	useConsentKernel,
	useConsentKernelContext,
	useConsentSnapshot,
	useHasConsentUI,
} from '../composables/use-consent-kernel';
import {
	useConsentPolicyActions,
	useFocusBlocking,
} from '../composables/use-consent-policy-actions';
import { useResolvedPresentation } from '../composables/use-experiment';
import { useIABPreferenceTab } from '../composables/use-iab-preference-tab';
import { useLateEntry } from '../composables/use-late-entry';
import { useMounted } from '../composables/use-mounted';
import {
	saveSessionIABSurface,
	supersedePendingIABSave,
} from '../save-session-iab';
import { useSessionSurface } from '../session-surface';
import { slotAttrs } from '../utils/slot-attrs';
import ChoiceButton from './parts/choice-button.vue';
import { usePhoneLayout } from './parts/use-phone-layout';
import { prefetchSurfaceAfterLoad } from './prefetch-surface-after-load';
import BannerTag from './prompt/tag.vue';

type IabContainerType = 'banner' | 'card' | 'drawer';

const CONTAINER_PRESENTATION: Record<
	IabContainerType,
	Readonly<Record<string, string>>
> = {
	banner: bannerPresentation,
	card: cardPresentation,
	drawer: drawerPresentation,
};

const RETURN_TARGETS = [
	'[data-testid="privacy-choices-link"]',
	'[data-testid="consent-dialog-trigger"]',
];

const loadFoldingPanel = () => import('./iab-folding-panel.vue');
const LazyIabFoldingPanel = defineAsyncComponent({
	loader: loadFoldingPanel,
	suspensible: false,
});

const props = withDefaults(
	defineProps<{
		primaryButton?: 'reject' | 'accept' | 'customize';
		disableAnimation?: boolean;
		scrollLock?: boolean;
		trapFocus?: boolean;
		container?: ConsentContainer;
		edgeStyle?: ConsentEdgeStyle;
		blockUntilChoice?: boolean;
		models?: Model[];
		initialTab?: IABPreferenceTab;
	}>(),
	{
		blockUntilChoice: undefined,
		container: undefined,
		disableAnimation: undefined,
		edgeStyle: undefined,
		initialTab: undefined,
		models: undefined,
		primaryButton: 'customize',
		scrollLock: undefined,
		trapFocus: undefined,
	}
);

const activeUI = useConsentActiveUI();
const config = useConsentConfig();
const init = useConsentInit();
const snapshot = useConsentSnapshot();
const kernelContext = useConsentKernelContext();
const preferenceTab = useIABPreferenceTab();
const iabSelection = useConsentIABSelection();
const kernel = useConsentKernel();
const saveIab = useConsentIABSave();
const resolvedPresentation = useResolvedPresentation();
const sessionSurface = useSessionSurface();
const phone = usePhoneLayout();
const mounted = useMounted();
const iabT = useIABTranslations();
const hasConsentUI = useHasConsentUI();

const save = (...args: Parameters<typeof saveIab>) =>
	saveSessionIABSurface(
		kernel,
		() => kernelContext.iabState.value?.tcString,
		() => saveIab(...args)
	);

const initValue = computed(() => toValue(init));
const textDirection = computed(() =>
	getTextDirection(initValue.value?.translations?.language)
);
const coreCommon = computed(
	() =>
		(
			initValue.value?.translations?.translations as
				| { common?: { close?: string } }
				| undefined
		)?.common
);
const iabState = computed(() => kernelContext.iabState.value);
const gvl = computed(() => iabState.value?.gvl ?? initValue.value?.gvl ?? null);
const customVendors = computed(
	() => iabState.value?.customVendors ?? initValue.value?.customVendors ?? []
);
const isLoading = computed(() => !gvl.value);

// The IAB module has to ask the visitor again: what they agreed to no longer
// stands. The session owes no first layer then. The runtime opens the active
// UI for it.
const asksAgain = computed(() => iabState.value?.askAgain === true);
const isTcfPolicy = computed(
	() =>
		snapshot.value.policy?.adapters?.some((a) => a.kind === 'iab-tcf') === true
);
const modelMatches = computed(() => {
	const allowed = props.models ?? config.value.iabBannerModels;
	return isTcfPolicy.value && (!allowed?.length || allowed.includes('iab'));
});
const isChoiceFirstLayer = computed(
	() => snapshot.value.firstLayer === 'choice'
);
const isReopened = computed(() => activeUI.value === 'dialog');

const bannerSummary = computed(() =>
	resolveIABBannerSummary({
		adTechProviders: iabState.value?.adTechProviders,
		customVendors: customVendors.value,
		gvl: gvl.value,
		gvlReference: initValue.value?.gvlReference,
	})
);

const shouldShow = computed(() => {
	const hasGvlOrRef = Boolean(gvl.value || initValue.value?.gvlReference);
	if (!(hasConsentUI.value && modelMatches.value && hasGvlOrRef)) {
		return false;
	}
	if (isReopened.value) {
		return true;
	}
	return (
		activeUI.value === 'banner' &&
		(isChoiceFirstLayer.value || asksAgain.value) &&
		bannerSummary.value.isReady
	);
});

const disableAnimation = computed(() =>
	Boolean(props.disableAnimation ?? toValue(config).disableAnimation)
);
const lateEntry = useLateEntry(shouldShow);
const entryAttribute = computed(() =>
	lateEntry.value && !disableAnimation.value ? 'late' : undefined
);

const legacyBannerBlocking = useFocusBlocking('prompt', () => ({
	scrollLock: props.scrollLock,
	trapFocus: props.trapFocus,
}));
const legacyDialogBlocking = useFocusBlocking('preferences', () => ({
	scrollLock: props.scrollLock,
	trapFocus: props.trapFocus,
}));
const policyBanner = useConsentPolicyActions('prompt', () => ({
	blockUntilChoice: props.blockUntilChoice ?? legacyBannerBlocking.value,
}));
const policyDialog = useConsentPolicyActions('preferences', () => ({
	blocking: legacyDialogBlocking.value,
}));

const resolveBaseIabLayout = (
	viewport: 'phone' | 'desktop'
): ResolvedConsentLayout & { type: IabContainerType } => {
	const hasExplicitContainer =
		props.container !== undefined || props.edgeStyle !== undefined;
	const sessionLayout = sessionSurface.value?.layout ?? null;
	if (sessionLayout && !hasExplicitContainer) {
		const picked = phone.value ? sessionLayout.phone : sessionLayout.desktop;
		if (picked.type !== 'pill') {
			return picked as ResolvedConsentLayout & { type: IabContainerType };
		}
		return resolveLayout({
			blockUntilChoice: picked.blocking,
			container: {
				edge: picked.placement === 'pill-top' ? 'top' : 'bottom',
				type: 'banner',
			},
			edgeStyle: 'inset',
			model: 'iab',
			prompt: 'choice',
			viewport,
		}) as ResolvedConsentLayout & { type: IabContainerType };
	}
	return resolveLayout({
		blockUntilChoice:
			props.blockUntilChoice ??
			resolvedPresentation.value?.prompt?.blockUntilChoice ??
			policyBanner.blocking.value,
		container: props.container ?? resolvedPresentation.value?.prompt?.container,
		edgeStyle: props.edgeStyle ?? resolvedPresentation.value?.prompt?.edgeStyle,
		model: 'iab',
		prompt: 'choice',
		viewport,
	}) as ResolvedConsentLayout & { type: IabContainerType };
};

const resolveBannerBlocking = (base: ResolvedConsentLayout): boolean => {
	const explicitPresentationBlocking =
		resolvedPresentation.value?.prompt?.blockUntilChoice;
	if (explicitPresentationBlocking !== undefined) {
		return explicitPresentationBlocking;
	}
	return props.blockUntilChoice === undefined
		? base.blocking || policyBanner.blocking.value
		: props.blockUntilChoice || base.placement === 'card-center';
};

const layout = computed<ResolvedConsentLayout & { type: IabContainerType }>(
	() => {
		const base = resolveBaseIabLayout(phone.value ? 'phone' : 'desktop');
		const blocking = resolveBannerBlocking(base);
		return blocking === base.blocking ? base : { ...base, blocking };
	}
);

const presentation = computed(() => CONTAINER_PRESENTATION[layout.value.type]);
const allInOne = computed(() => layout.value.flow === 'all-in-one');
const effectiveBlocking = computed(() =>
	isReopened.value ? policyDialog.blocking.value : layout.value.blocking
);

const expandedInBanner = ref(false);
const selectedTab = ref<IABPreferenceTab | null>(null);
const expanded = computed(
	() => allInOne.value || isReopened.value || expandedInBanner.value
);

const activeTab = computed(
	() => selectedTab.value ?? props.initialTab ?? preferenceTab.value
);

const panelWanted = ref(false);
watch(
	expanded,
	(isExpanded) => {
		if (isExpanded) {
			panelWanted.value = true;
		}
	},
	{ immediate: true }
);

let prefetched = false;
const warmFoldingPanel = async function warmFoldingPanel() {
	try {
		await loadFoldingPanel();
	} catch {
		// Warming is best-effort; expanding retries the dynamic import.
	}
};
watch(
	shouldShow,
	(visible) => {
		if (visible && !prefetched) {
			prefetched = true;
			prefetchSurfaceAfterLoad(loadFoldingPanel);
		}
	},
	{ immediate: true }
);

const bannerCopy = computed(() =>
	resolveIABBannerCopy(iabT.value, bannerSummary.value)
);

const id = useId().replace(/:/gu, '');
const titleId = `inth-iab-${id}-title`;
const descriptionId = `inth-iab-${id}-description`;
const panelId = `inth-iab-${id}-panel`;

const rootRef = ref<HTMLElement | null>(null);
const shellRef = ref<HTMLElement | null>(null);
const cardRef = ref<HTMLElement | null>(null);
const panelRef = ref<HTMLElement | null>(null);
const scrollEl = ref<HTMLElement | null>(null);
let pendingPanelFocus: FocusModality | null = null;

const onScrollEl = function onScrollEl(el: HTMLElement | null) {
	scrollEl.value = el;
};

watch(
	[scrollEl, expanded, shouldShow],
	([el, isExpanded, visible], _previous, onCleanup) => {
		if (!(el && isExpanded && visible)) {
			return;
		}
		onCleanup(attachScrollFades(el));
	},
	{ flush: 'post' }
);

watch(
	[shouldShow, effectiveBlocking, rootRef, shellRef],
	([visible, blocking, root, shell], _previous, onCleanup) => {
		if (!(visible && blocking && root && shell)) {
			return;
		}
		let cancelled = false;
		let release: (() => void) | undefined;
		let untrap: (() => void) | undefined;
		const previousFocus = deepActiveElement(document);
		onCleanup(() => {
			cancelled = true;
			release?.();
			untrap?.();
		});
		void (async () => {
			await nextTick();
			const currentRoot = rootRef.value;
			const currentShell = shellRef.value;
			if (
				cancelled ||
				!(
					shouldShow.value &&
					effectiveBlocking.value &&
					currentRoot &&
					currentShell
				)
			) {
				return;
			}
			release = attachPageBlock(currentRoot);
			untrap = attachTopLayerTrap(currentShell, {
				initialFocus: cardRef.value ?? 'first-tabbable',
				returnFocus: () =>
					previousFocus instanceof HTMLElement &&
					previousFocus.isConnected &&
					!currentRoot.contains(previousFocus)
						? previousFocus
						: null,
			});
		})();
	},
	{ flush: 'post', immediate: true }
);

const sessionClose = computed(() =>
	Boolean(sessionSurface.value?.banner?.close)
);
const showClose = computed(() => isReopened.value || sessionClose.value);

const openFold = function openFold(tab: IABPreferenceTab, event?: Event) {
	selectedTab.value = tab;
	if (!props.initialTab) {
		preferenceTab.value = tab;
	}
	pendingPanelFocus = readFocusModality(event);
	panelWanted.value = true;
	expandedInBanner.value = true;
	cardRef.value?.focus({ preventScroll: true });
};

const onSelectTab = function onSelectTab(tab: IABPreferenceTab) {
	selectedTab.value = tab;
	if (!props.initialTab) {
		preferenceTab.value = tab;
	}
};

const handleClose = function handleClose() {
	expandedInBanner.value = false;
	selectedTab.value = null;
	supersedePendingIABSave(kernel);
	activeUI.value = null;
};

const handleAction = async function handleAction(kind: 'accept' | 'reject') {
	await save(kind === 'accept' ? 'all' : 'none', activeTab.value);
	if (activeUI.value === null) {
		expandedInBanner.value = false;
	}
};

const handleSave = async function handleSave() {
	await save(
		{ ...iabSelection.value, preferenceCenterTab: activeTab.value },
		activeTab.value
	);
	if (activeUI.value === null) {
		expandedInBanner.value = false;
	}
};

// Escape closes reopened settings, or folds an expanded first-layer banner
// back down and returns focus to Customize.
const onKeyDown = function onKeyDown(event: KeyboardEvent) {
	if (event.key !== 'Escape' || event.defaultPrevented) {
		return;
	}
	const shell = shellRef.value;
	const activeEl =
		typeof document === 'undefined' ? null : deepActiveElement(document);
	const focusInside = Boolean(shell && containsComposed(shell, activeEl));
	if (!(effectiveBlocking.value || focusInside)) {
		return;
	}
	if (isReopened.value) {
		event.preventDefault();
		handleClose();
	} else if (expandedInBanner.value && !allInOne.value) {
		event.preventDefault();
		expandedInBanner.value = false;
		void (async () => {
			await nextTick();
			rootRef.value
				?.querySelector<HTMLElement>(
					'[data-testid="iab-consent-banner-customize-button"]'
				)
				?.focus({ preventScroll: true });
		})();
	}
};

watch(
	shouldShow,
	(visible, _previous, onCleanup) => {
		if (!visible) {
			expandedInBanner.value = false;
			selectedTab.value = null;
			return;
		}
		if (typeof document === 'undefined') {
			return;
		}
		document.addEventListener('keydown', onKeyDown);
		onCleanup(() => document.removeEventListener('keydown', onKeyDown));
	},
	{ immediate: true }
);

watch(isReopened, (reopened) => {
	if (reopened) {
		selectedTab.value = null;
	}
});

// Return focus to whatever opened the reopened settings when closed.
let settingsOpener: Element | null = null;
let wasReopened = false;
watch(
	isReopened,
	(reopened) => {
		if (reopened && !wasReopened) {
			settingsOpener =
				typeof document === 'undefined' ? null : deepActiveElement(document);
			pendingPanelFocus = readFocusModality();
		}
	},
	{ flush: 'sync', immediate: true }
);
watch(
	[expanded, shouldShow, scrollEl],
	([isExpanded, visible, scroll], _previous, onCleanup) => {
		const modality = pendingPanelFocus;
		if (!(isExpanded && visible && scroll && modality)) {
			return;
		}
		pendingPanelFocus = null;
		onCleanup(
			focusExpandedPanel({
				container: () => (allInOne.value ? scrollEl.value : panelRef.value),
				fallback: () => cardRef.value,
				modality,
			})
		);
	},
	{ flush: 'post', immediate: true }
);
watch(
	[isReopened, shouldShow],
	([reopened, visible]) => {
		if (!reopened && wasReopened) {
			const opener = settingsOpener;
			settingsOpener = null;
			const active =
				typeof document === 'undefined' ? null : deepActiveElement(document);
			const lost =
				active === null ||
				active === document.body ||
				Boolean(rootRef.value?.contains(active));
			if (lost) {
				if (visible) {
					cardRef.value?.focus({ preventScroll: true });
				} else {
					restoreFocus({ fallbacks: RETURN_TARGETS, opener });
				}
			}
		}
		wasReopened = reopened;
	},
	{ flush: 'post', immediate: true }
);

const hostname = ref<string | undefined>(undefined);
onMounted(() => {
	hostname.value = window.location.hostname;
});
const tag = computed(() =>
	resolveBrandingTag({
		branding: initValue.value?.branding,
		hostname: hostname.value,
	})
);

const footerSlot = computed(() => ({
	...((config.value.components?.['iab-banner']?.footer as object | undefined) ??
		{}),
	...((config.value.components?.['iab-banner']?.actions as
		| object
		| undefined) ?? {}),
}));

const legitimateInterestNoticeSlot = computed(
	() => config.value.components?.['iab-banner']?.legitimateInterestNotice
);

const headingText = computed(() =>
	isReopened.value ? iabT.value.preferenceCenter.title : iabT.value.banner.title
);
</script>

<template>
	<Teleport
		to="body"
		:disabled="!mounted"
	>
		<div
			v-if="shouldShow"
			ref="rootRef"
			v-bind="
				slotAttrs(config.components?.['iab-banner']?.root, [
					surfaceStyles.root,
					presentation.root,
					iabStyles.root,
				])
			"
			:data-animation="disableAnimation ? 'off' : undefined"
			:data-blocking="effectiveBlocking ? 'true' : undefined"
			:data-close="showClose ? 'true' : undefined"
			:data-edge-style="layout.edgeStyle"
			:data-entry="entryAttribute"
			:data-expanded="expanded ? 'true' : undefined"
			:data-flow="layout.flow"
			:data-placement="layout.placement"
			:data-reopened="isReopened ? 'true' : undefined"
			data-state="open"
			data-testid="iab-consent-banner-root"
			:[SURFACE_ROOT_ATTRIBUTE]="isReopened ? 'dialog' : 'banner'"
			:dir="textDirection"
			tabindex="-1"
		>
			<div
				v-if="effectiveBlocking"
				v-bind="
					slotAttrs(
						config.components?.['iab-banner']?.overlay,
						surfaceStyles.scrim
					)
				"
				aria-hidden="true"
				data-testid="iab-consent-banner-overlay"
			/>

			<div
				ref="shellRef"
				v-bind="
					slotAttrs(config.components?.['iab-banner']?.cardShell, [
						surfaceStyles.shell,
						presentation.shell,
						iabStyles.shell,
					])
				"
				:aria-describedby="
					isReopened || effectiveBlocking ? descriptionId : undefined
				"
				:aria-labelledby="isReopened || effectiveBlocking ? titleId : undefined"
				:aria-modal="effectiveBlocking ? 'true' : undefined"
				:role="isReopened || effectiveBlocking ? 'dialog' : undefined"
				data-testid="iab-consent-banner-shell"
			>
				<BannerTag
					v-if="tag && !allInOne"
					:tag="tag"
					:class-name="presentation.tag"
				/>

				<section
					ref="cardRef"
					v-bind="
						slotAttrs(config.components?.['iab-banner']?.card, [
							surfaceStyles.card,
							presentation.card,
						])
					"
					:aria-labelledby="
						isReopened || effectiveBlocking ? undefined : titleId
					"
					:role="isReopened || effectiveBlocking ? undefined : 'region'"
					tabindex="-1"
					data-testid="iab-consent-banner-card"
				>
					<div
						v-bind="
							slotAttrs(config.components?.['iab-banner']?.header, [
								surfaceStyles.head,
								presentation.head,
							])
						"
						data-testid="iab-consent-banner-header"
					>
						<div :class="iabStyles.titleRow">
							<h2
								:id="titleId"
								v-bind="
									slotAttrs(
										config.components?.['iab-banner']?.title,
										surfaceStyles.title
									)
								"
							>
								{{ headingText }}
							</h2>
						</div>

						<p
							v-bind="
								slotAttrs(
									config.components?.['iab-banner']?.description,
									surfaceStyles.description
								)
							"
							:id="descriptionId"
						>
							{{ bannerCopy.descriptionBefore }}
							<button
								v-bind="
									slotAttrs(
										config.components?.['iab-banner']?.partnersLink,
										iabStyles.inlineLink
									)
								"
								type="button"
								data-testid="iab-consent-banner-partners-link"
								@click="openFold('vendors', $event)"
								@focus="warmFoldingPanel"
								@pointerenter="warmFoldingPanel"
							>
								{{ bannerCopy.partnersLink }}
							</button>
							{{ bannerCopy.descriptionAfter }}
						</p>

						<div
							:class="iabStyles.previewWrap"
							:inert="expanded || undefined"
						>
							<div :class="iabStyles.previewInner">
								<ul
									v-bind="
										slotAttrs(
											config.components?.['iab-banner']?.purposeList,
											iabStyles.purposeChips
										)
									"
								>
									<li
										v-for="(name, index) in bannerSummary.displayItems"
										:key="`${name}-${index}`"
										:class="iabStyles.purposeChip"
									>
										{{ name }}
									</li>
									<li v-if="bannerSummary.remainingCount > 0">
										<button
											v-bind="
												slotAttrs(
													config.components?.['iab-banner']?.purposeMore,
													iabStyles.moreChip
												)
											"
											type="button"
											@click="openFold('purposes', $event)"
											@focus="warmFoldingPanel"
											@pointerenter="warmFoldingPanel"
										>
											+{{ bannerSummary.remainingCount }} more
										</button>
									</li>
								</ul>
								<p
									v-bind="
										slotAttrs(legitimateInterestNoticeSlot, iabStyles.legalNote)
									"
								>
									{{ iabT.banner.legitimateInterestNotice }}
									{{ iabT.banner.scopeServiceSpecific }}
								</p>
							</div>
						</div>

						<button
							v-if="showClose"
							type="button"
							:aria-label="coreCommon?.close ?? 'Close'"
							:class="surfaceStyles.close"
							data-testid="iab-consent-banner-close-button"
							@click="handleClose"
						>
							<svg
								aria-hidden="true"
								fill="none"
								height="16"
								stroke="currentColor"
								stroke-linecap="round"
								stroke-linejoin="round"
								stroke-width="2"
								viewBox="0 0 24 24"
								width="16"
							>
								<path d="M18 6 6 18M6 6l12 12" />
							</svg>
						</button>
					</div>

					<div
						v-if="allInOne"
						:id="panelId"
						:class="presentation.body"
						data-testid="iab-consent-banner-expand-panel"
					>
						<LazyIabFoldingPanel
							v-if="panelWanted"
							:active-tab="activeTab"
							:gutter-class="presentation.head"
							@select-tab="onSelectTab"
							@scroll-el="onScrollEl"
						/>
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
						:id="panelId"
						:class="expandStyles.panel"
						:data-open="expanded"
						:inert="!expanded || undefined"
						tabindex="-1"
						data-testid="iab-consent-banner-expand-panel"
					>
						<div :class="expandStyles.inner">
							<LazyIabFoldingPanel
								v-if="panelWanted"
								:active-tab="activeTab"
								:gutter-class="presentation.head"
								@select-tab="onSelectTab"
								@scroll-el="onScrollEl"
							/>
						</div>
					</div>

					<div
						v-bind="
							slotAttrs(footerSlot, [surfaceStyles.footer, presentation.footer])
						"
						data-testid="iab-consent-banner-footer"
					>
						<ChoiceButton
							v-if="!expanded"
							consent-action="customize"
							:is-primary="primaryButton === 'customize'"
							:aria-controls="panelId"
							:aria-expanded="expanded"
							data-testid="iab-consent-banner-customize-button"
							@click="openFold(props.initialTab ?? 'purposes', $event)"
							@focus="warmFoldingPanel"
							@pointerenter="warmFoldingPanel"
						>
							{{ iabT.common.customize }}
						</ChoiceButton>

						<div
							v-bind="
								slotAttrs(config.components?.['iab-banner']?.actionGroup, [
									surfaceStyles.actionGroup,
									presentation.actionGroup,
								])
							"
						>
							<ChoiceButton
								consent-action="reject"
								:is-primary="primaryButton === 'reject'"
								:disabled="!bannerSummary.isReady && !isReopened"
								data-testid="iab-consent-banner-reject-button"
								@click="handleAction('reject')"
							>
								{{ iabT.common.rejectAll }}
							</ChoiceButton>
							<ChoiceButton
								consent-action="accept"
								:is-primary="primaryButton === 'accept'"
								:disabled="!bannerSummary.isReady && !isReopened"
								data-testid="iab-consent-banner-accept-button"
								@click="handleAction('accept')"
							>
								{{ iabT.common.acceptAll }}
							</ChoiceButton>
						</div>

						<ChoiceButton
							v-if="expanded"
							consent-action="save"
							is-primary
							:disabled="isLoading"
							data-testid="iab-consent-dialog-save-button"
							@click="handleSave"
						>
							{{ iabT.common.saveSettings }}
						</ChoiceButton>
					</div>
				</section>
			</div>
		</div>
	</Teleport>
</template>
