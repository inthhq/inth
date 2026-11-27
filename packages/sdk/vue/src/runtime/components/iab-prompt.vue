<script setup lang="ts">
import type { PresentationAction } from '@inth/sdk/engine';
import {
	resolveIABBannerCopy,
	resolveIABBannerSummary,
} from '@inth/sdk/iab/headless';
import { SURFACE_ROOT_ATTRIBUTE } from '@inth/sdk/runtime/page-globals';
import { saveIABConsentSurface } from '@inth/sdk/surface-actions';

import '@inth/sdk/ui/styles/components/iab-consent-banner.css';
import bannerStyles from '@inth/sdk/ui/styles/components/iab-consent-banner';
import { getTextDirection } from '@inth/sdk/ui/utils';
import { computed, ref, Teleport, Transition, toValue } from 'vue';

import {
	useConsentActiveUI,
	useConsentConfig,
	useConsentIabSave,
	useConsentInit,
	useIabTranslations,
} from '#inth/composables';

import {
	useConsentKernel,
	useConsentSnapshot,
	useHasConsentUi,
} from '../composables/use-consent-kernel';
import {
	useConsentPolicyActions,
	useFocusBlocking,
} from '../composables/use-consent-policy-actions';
import { useConsentScrollLock } from '../composables/use-consent-scroll-lock';
import { useIabPreferenceTab } from '../composables/use-iab-preference-tab';
import { useLateEntry } from '../composables/use-late-entry';
import { useFocusTrap } from '../primitives/use-focus-trap';
import { slotAttrs } from '../utils/slot-attrs';
import ConsentActions from './actions.vue';
import ConsentTag from './tag.vue';

const IAB_BANNER_LAYOUT: (PresentationAction | PresentationAction[])[] = [
	['reject', 'accept'],
	'customize',
];

/** Canonical contract test-ids (parity with the React/Svelte IAB banners). */
const IAB_BANNER_ACTION_TEST_IDS: Partial<Record<PresentationAction, string>> =
	{
		accept: 'iab-consent-banner-accept-button',
		customize: 'iab-consent-banner-customize-button',
		reject: 'iab-consent-banner-reject-button',
	};

const props = withDefaults(
	defineProps<{
		primaryButton?: 'reject' | 'accept' | 'customize';
		/** Skip the enter and exit animations. Defaults to the config's. */
		disableAnimation?: boolean;
		/**
		 * Locks page scroll while the banner is open. With `trapFocus`, it
		 * sets one blocking mode (backdrop, scroll lock and focus trap), and
		 * `false` in either turns blocking off. Defaults to the config's
		 * `scrollLock` and `trapFocus`, then the presentation's. An explicit
		 * `presentation.prompt.blockUntilChoice` wins over both.
		 */
		scrollLock?: boolean;
		/** Traps keyboard focus in the banner. See `scrollLock`. */
		trapFocus?: boolean;
	}>(),
	{
		disableAnimation: undefined,
		primaryButton: 'customize',
		scrollLock: undefined,
		trapFocus: undefined,
	}
);

const activeUI = useConsentActiveUI();
const config = useConsentConfig();
const init = useConsentInit();
const snapshot = useConsentSnapshot();
const preferenceTab = useIabPreferenceTab();
const kernel = useConsentKernel();
const saveIab = useConsentIabSave();
// The banner closes in the click task; see `saveIABConsentSurface`.
const save = (...args: Parameters<typeof saveIab>) =>
	saveIABConsentSurface(kernel, () => saveIab(...args));

const initValue = computed(() => toValue(init));
const textDirection = computed(() =>
	getTextDirection(initValue.value?.translations?.language)
);
const gvl = computed(() => initValue.value?.gvl ?? null);
const customVendors = computed(() => initValue.value?.customVendors ?? []);

const hasConsentUi = useHasConsentUi();
const isIabBannerPolicy = () => {
	const current = snapshot.value;
	const models = config.value.iabBannerModels;
	if (current.contract === 2) {
		return (
			current.policy?.adapters?.some((a) => a.kind === 'iab-tcf') === true &&
			current.firstLayer === 'choice' &&
			(!models?.length || models.includes('iab'))
		);
	}
	const { model } = current.policyRule;
	return (
		model === 'iab' &&
		(!models?.length || models.includes(model))
	);
};

const isOpen = computed(
	() =>
		hasConsentUi.value &&
		activeUI.value === 'banner' &&
		isIabBannerPolicy() &&
		Boolean(gvl.value || initValue.value?.gvlReference)
);
const disableAnimation = computed(() =>
	Boolean(props.disableAnimation ?? toValue(config).disableAnimation)
);

const iabT = useIabTranslations();

const labels = computed(() => ({
	accept: iabT.value.common.acceptAll,
	customize: iabT.value.common.customize,
	reject: iabT.value.common.rejectAll,
}));

// The summary — which purposes, stacks and special features the banner
// names, and how many it leaves out — comes from the shared model in
// `@inth/sdk/iab/headless`, so the four banners list the same things.
const bannerSummary = computed(() =>
	resolveIABBannerSummary({
		adTechProviders: snapshot.value.iab?.adTechProviders,
		customVendors: customVendors.value,
		gvl: gvl.value,
		gvlReference: initValue.value?.gvlReference,
	})
);

const showBanner = computed(
	() =>
		isOpen.value &&
		Boolean(gvl.value || initValue.value?.gvlReference) &&
		bannerSummary.value.isReady
);
// A banner that opens after the page painted fades in.
const lateEntry = useLateEntry(showBanner);
const entryAttribute = computed(() =>
	lateEntry.value && !disableAnimation.value ? 'late' : undefined
);

const bannerCopy = computed(() =>
	resolveIABBannerCopy(iabT.value, bannerSummary.value)
);

const onAction = async function onAction(action: PresentationAction) {
	if (action === 'customize') {
		preferenceTab.value = 'purposes';
		activeUI.value = 'dialog';
		return;
	}
	if (action === 'accept') {
		await save('all');
		return;
	}
	if (action === 'reject') {
		await save('none');
	}
};

const openVendors = function openVendors() {
	preferenceTab.value = 'vendors';
	activeUI.value = 'dialog';
};

// The footer *is* the action root, the way it is in React: one element
// carrying both class sets, not a wrapper around another one.
const footerAttrs = computed(() => ({
	...((config.value.components?.['iab-banner']?.footer as object | undefined) ??
		{}),
	...((config.value.components?.['iab-banner']?.actions as
		| object
		| undefined) ?? {}),
}));

const focusBlocking = useFocusBlocking('prompt', () => ({
	scrollLock: props.scrollLock,
	trapFocus: props.trapFocus,
}));
const { presentation } = useConsentPolicyActions('prompt', () => ({
	blockUntilChoice: focusBlocking.value,
	layout: IAB_BANNER_LAYOUT,
	primaryActions: [props.primaryButton],
}));
const blocksPage = computed(() => presentation.value.blocking);

useConsentScrollLock(computed(() => Boolean(isOpen.value && blocksPage.value)));

const shouldTrapFocus = computed(() =>
	Boolean(isOpen.value && presentation.value.blocking)
);
const bannerCard = ref<HTMLElement | null>(null);
useFocusTrap(bannerCard, () => shouldTrapFocus.value);
</script>

<template>
	<Teleport to="body">
		<Transition
			:css="!disableAnimation"
			:enter-from-class="''"
			:enter-active-class="bannerStyles.overlayVisible"
			:enter-to-class="bannerStyles.overlayVisible"
			:leave-from-class="bannerStyles.overlayVisible"
			:leave-active-class="bannerStyles.overlayHidden"
			:leave-to-class="bannerStyles.overlayHidden"
		>
			<div
				v-if="showBanner && blocksPage"
				v-bind="
					slotAttrs(config.components?.['iab-banner']?.overlay, [
						bannerStyles.overlay,
						bannerStyles.overlayVisible,
						disableAnimation ? undefined : bannerStyles.overlayEntering,
					])
				"
				aria-hidden="true"
				:data-entry="entryAttribute"
				data-testid="iab-consent-banner-overlay"
			/>
		</Transition>
		<Transition
			:css="!disableAnimation"
			:enter-from-class="''"
			:enter-active-class="bannerStyles.bannerVisible"
			:enter-to-class="bannerStyles.bannerVisible"
			:leave-from-class="bannerStyles.bannerVisible"
			:leave-active-class="bannerStyles.bannerHidden"
			:leave-to-class="bannerStyles.bannerHidden"
		>
			<div
				v-if="showBanner"
				v-bind="
					slotAttrs(config.components?.['iab-banner']?.root, [
						bannerStyles.root,
						bannerStyles.bannerVisible,
						disableAnimation ? undefined : bannerStyles.bannerEntering,
					])
				"
				data-testid="iab-consent-banner-root"
				:[SURFACE_ROOT_ATTRIBUTE]="'banner'"
				:data-entry="entryAttribute"
				data-position="bottom-left"
				:dir="textDirection"
				tabindex="-1"
			>
				<div
					v-bind="config.components?.['iab-banner']?.cardShell"
					:class="bannerStyles.cardShell"
				>
					<ConsentTag
						v-if="!config.iabBannerHideBranding"
						surface="iab-banner"
					/>
					<div
						v-bind="
							slotAttrs(
								config.components?.['iab-banner']?.card,
								bannerStyles.card
							)
						"
						ref="bannerCard"
						data-testid="iab-consent-banner-card"
						:role="shouldTrapFocus ? 'dialog' : 'region'"
						:aria-modal="shouldTrapFocus ? 'true' : undefined"
						:aria-label="iabT?.banner?.title"
					>
						<div
							v-bind="
								slotAttrs(
									config.components?.['iab-banner']?.header,
									bannerStyles.header
								)
							"
							data-testid="iab-consent-banner-header"
						>
							<h2
								v-bind="config.components?.['iab-banner']?.title"
								:class="bannerStyles.title"
							>
								{{ iabT?.banner?.title }}
							</h2>
							<p
								v-bind="config.components?.['iab-banner']?.description"
								:class="bannerStyles.description"
							>
								{{ bannerCopy.descriptionBefore }}
								<button
									v-bind="config.components?.['iab-banner']?.partnersLink"
									type="button"
									:class="bannerStyles.partnersLink"
									data-testid="iab-consent-banner-partners-link"
									@click="openVendors"
								>
									{{ bannerCopy.partnersLink }}
								</button>
								{{ bannerCopy.descriptionAfter }}
							</p>
							<ul
								v-bind="config.components?.['iab-banner']?.purposeList"
								:class="bannerStyles.purposeList"
							>
								<li
									v-for="(name, index) in bannerSummary.displayItems"
									:key="`${name}-${index}`"
								>
									{{ name }}
								</li>
								<li
									v-if="bannerCopy.andMore"
									v-bind="config.components?.['iab-banner']?.purposeMore"
									:class="bannerStyles.purposeMore"
								>
									{{ bannerCopy.andMore }}
								</li>
							</ul>
							<p
								v-bind="
									config.components?.['iab-banner']?.legitimateInterestNotice
								"
								:class="bannerStyles.legitimateInterestNotice"
							>
								{{ iabT?.banner?.legitimateInterestNotice }}
								{{ iabT?.banner?.scopeServiceSpecific }}
							</p>
						</div>
						<ConsentActions
							:action-groups="presentation.actionGroups"
							:direction="presentation.direction"
							:primary-actions="presentation.primaryActions"
							:labels="labels"
							:test-ids="IAB_BANNER_ACTION_TEST_IDS"
							primary-mode="filled"
							secondary-mode="stroke"
							root-test-id="iab-consent-banner-footer"
							:root-class="bannerStyles.footer"
							:root-attrs="footerAttrs"
							:group-attrs="
								config.components?.['iab-banner']?.actionGroup as
									| object
									| undefined
							"
							@action="onAction"
						/>
					</div>
				</div>
			</div>
		</Transition>
	</Teleport>
</template>
