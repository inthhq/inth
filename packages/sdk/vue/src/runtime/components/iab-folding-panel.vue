<script setup lang="ts">
import {
	applyPublisherRestrictionsToGVL,
	formatIABConsentStorage,
	resolveIABDialogDisplayModel,
} from '@inth/sdk/iab/headless';
import type {
	HeadlessIABDisplayRow,
	HeadlessIABDisplayStackRow,
} from '@inth/sdk/iab/headless';
import {
	getRovingTabKeyResult,
	resolveTabDirection,
} from '@inth/sdk/ui/primitives/tabs';

import '@inth/sdk/ui/styles/components/consent-expand.css';
import expandStyles from '@inth/sdk/ui/styles/components/consent-expand';

import '@inth/sdk/ui/styles/components/iab-surface.css';
import iabStyles from '@inth/sdk/ui/styles/components/iab-surface';
import { computed, onBeforeUnmount, ref, toValue, useId, watch } from 'vue';

import {
	useConsentIABSelection,
	useConsentInit,
	useIABTranslations,
} from '#inth/composables';
import type { IABPreferenceTab } from '#inth/composables';

import { useConsentKernelContext } from '../composables/use-consent-kernel';
import IabFeatureItem from './iab-feature-item.vue';
import type { IabVendorId } from './iab-purpose-item.vue';
import IabPurposeItem from './iab-purpose-item.vue';
import IabStackItem from './iab-stack-item.vue';
import IabVendorList from './iab-vendor-list.vue';

const props = defineProps<{
	activeTab: IABPreferenceTab;
	gutterClass?: string;
}>();

const emit = defineEmits<{
	selectTab: [tab: IABPreferenceTab];
	scrollEl: [el: HTMLElement | null];
}>();

const init = useConsentInit();
const kernelContext = useConsentKernelContext();
const iabSelection = useConsentIABSelection();
const iabT = useIABTranslations();

const initValue = computed(() => toValue(init));
const iabState = computed(() => kernelContext.iabState.value);
const gvl = computed(() => iabState.value?.gvl ?? initValue.value?.gvl ?? null);
const customVendors = computed(
	() => iabState.value?.customVendors ?? initValue.value?.customVendors ?? []
);
const publisherRestrictions = computed(
	() => iabState.value?.publisherRestrictions
);
const adTechProviders = computed(() => iabState.value?.adTechProviders);
const adTechProviderConsents = computed(
	() => iabState.value?.adTechProviderConsents
);
const consentStorage = computed(() =>
	formatIABConsentStorage(
		iabT.value.preferenceCenter.footer?.consentStorage,
		iabState.value?.consentMaxDays
	)
);

const isLoading = computed(() => !gvl.value);
const display = computed(() =>
	resolveIABDialogDisplayModel(
		gvl.value
			? {
					adTechProviders: adTechProviders.value,
					customVendors: customVendors.value,
					gvl: gvl.value,
					publisherRestrictions: publisherRestrictions.value,
				}
			: null
	)
);
const vendorData = computed(() =>
	gvl.value
		? applyPublisherRestrictionsToGVL(gvl.value, publisherRestrictions.value)
		: null
);

const isStackRow = function isStackRow(
	row: HeadlessIABDisplayRow | HeadlessIABDisplayStackRow
): row is HeadlessIABDisplayStackRow {
	return row.kind === 'stack';
};

const selectedVendorId = ref<IabVendorId | null>(null);
const essentialOpen = ref(false);
const scrollRef = ref<HTMLElement | null>(null);

watch(
	scrollRef,
	(el) => {
		emit('scrollEl', el);
	},
	{ flush: 'post', immediate: true }
);
onBeforeUnmount(() => emit('scrollEl', null));

const setPurposeConsent = function setPurposeConsent(
	purposeId: number,
	value: boolean
) {
	kernelContext.iab?.setPurposeConsent(purposeId, value);
};

const setPurposeObjection = function setPurposeObjection(
	purposeId: number,
	objected: boolean
) {
	kernelContext.iab?.setPurposeObjection(purposeId, objected);
};

const setVendorConsent = function setVendorConsent(
	vendorId: IabVendorId,
	value: boolean
) {
	kernelContext.iab?.setVendorConsent(vendorId, value);
};

const setVendorLegitimateInterest = function setVendorLegitimateInterest(
	vendorId: IabVendorId,
	value: boolean
) {
	kernelContext.iab?.setVendorLegitimateInterest(vendorId, value);
};

const setAdTechProviderConsent = function setAdTechProviderConsent(
	providerId: number,
	value: boolean
) {
	kernelContext.iab?.setAdTechProviderConsent?.(providerId, value);
};

const setSpecialFeatureOptIn = function setSpecialFeatureOptIn(
	featureId: number,
	value: boolean
) {
	kernelContext.iab?.setSpecialFeatureOptIn(featureId, value);
};

const handleVendorClick = function handleVendorClick(vendorId: IabVendorId) {
	selectedVendorId.value = vendorId;
	emit('selectTab', 'vendors');
};

const handleTabClick = function handleTabClick(tab: IABPreferenceTab) {
	if (tab === 'purposes') {
		selectedVendorId.value = null;
	}
	emit('selectTab', tab);
};

const idPrefix = useId().replace(/:/gu, '');
const purposesTabId = `inth-iab-${idPrefix}-tab-purposes`;
const vendorsTabId = `inth-iab-${idPrefix}-tab-vendors`;
const purposesPanelId = `inth-iab-${idPrefix}-panel-purposes`;
const vendorsPanelId = `inth-iab-${idPrefix}-panel-vendors`;
const purposesTabRef = ref<HTMLButtonElement | null>(null);
const vendorsTabRef = ref<HTMLButtonElement | null>(null);

const handleTabKeyDown = function handleTabKeyDown(
	event: KeyboardEvent,
	currentTab: IABPreferenceTab
) {
	const nextTab = getRovingTabKeyResult({
		currentValue: currentTab,
		dir: resolveTabDirection(event.currentTarget as Element | null),
		key: event.key,
		triggerValues: ['purposes', 'vendors'] as const,
	});
	if (!nextTab) {
		return;
	}
	event.preventDefault();
	handleTabClick(nextTab);
	if (nextTab === 'purposes') {
		purposesTabRef.value?.focus();
	} else {
		vendorsTabRef.value?.focus();
	}
};
</script>

<template>
	<div :class="[gutterClass, iabStyles.tabBarWrap]">
		<div
			:aria-label="iabT.preferenceCenter.title"
			:class="iabStyles.tabBar"
			role="tablist"
		>
			<button
				:id="purposesTabId"
				ref="purposesTabRef"
				type="button"
				:aria-controls="purposesPanelId"
				:aria-selected="activeTab === 'purposes'"
				:class="iabStyles.tab"
				:data-state="activeTab === 'purposes' ? 'active' : 'inactive'"
				data-testid="iab-folding-tab-purposes"
				role="tab"
				:tabindex="activeTab === 'purposes' ? 0 : -1"
				@click="handleTabClick('purposes')"
				@keydown="handleTabKeyDown($event, 'purposes')"
			>
				<span>{{ iabT.preferenceCenter.tabs.purposes }}</span>
				<span
					v-if="!isLoading"
					:class="iabStyles.tabCount"
				>
					({{ display.purposeTabCount }})
				</span>
			</button>
			<button
				:id="vendorsTabId"
				ref="vendorsTabRef"
				type="button"
				:aria-controls="vendorsPanelId"
				:aria-selected="activeTab === 'vendors'"
				:class="iabStyles.tab"
				:data-state="activeTab === 'vendors' ? 'active' : 'inactive'"
				data-testid="iab-folding-tab-vendors"
				role="tab"
				:tabindex="activeTab === 'vendors' ? 0 : -1"
				@click="handleTabClick('vendors')"
				@keydown="handleTabKeyDown($event, 'vendors')"
			>
				<span>{{ iabT.preferenceCenter.tabs.vendors }}</span>
				<span
					v-if="!isLoading"
					:class="iabStyles.tabCount"
				>
					({{ display.vendorTabCount }})
				</span>
			</button>
		</div>
	</div>

	<div
		ref="scrollRef"
		:class="expandStyles.scroll"
		tabindex="-1"
	>
		<div
			v-if="isLoading"
			:id="activeTab === 'purposes' ? purposesPanelId : vendorsPanelId"
			:aria-labelledby="activeTab === 'purposes' ? purposesTabId : vendorsTabId"
			:class="iabStyles.loadingState"
			role="tabpanel"
		>
			{{ iabT.common.loading }}
		</div>

		<div
			v-else-if="props.activeTab === 'purposes'"
			:id="purposesPanelId"
			:aria-labelledby="purposesTabId"
			:class="iabStyles.sectionStack"
			role="tabpanel"
		>
			<div :class="[expandStyles.group, iabStyles.groupReset]">
				<template
					v-for="row in display.consentRows"
					:key="row.testId"
				>
					<IabStackItem
						v-if="isStackRow(row)"
						:stack="row"
						:consents="iabSelection.purposeConsents"
						:vendor-consents="iabSelection.vendorConsents"
						:legitimate-interests="iabState"
						:ad-tech-provider-consents="adTechProviderConsents"
						@ad-tech-provider-toggle="
							(providerId, value) => setAdTechProviderConsent(providerId, value)
						"
						@toggle="(purposeId, value) => setPurposeConsent(purposeId, value)"
						@vendor-toggle="
							(vendorId, value) => setVendorConsent(vendorId, value)
						"
						@vendor-click="handleVendorClick"
						@vendor-legitimate-interest-toggle="
							(vendorId, value) => setVendorLegitimateInterest(vendorId, value)
						"
						@purpose-objection="
							(purposeId, objected) => setPurposeObjection(purposeId, objected)
						"
					/>
					<IabPurposeItem
						v-else-if="row.toggle === 'special-feature'"
						:purpose="row"
						:test-id="row.testId"
						:is-enabled="iabSelection.specialFeatureOptIns[row.id] ?? false"
						:vendor-consents="iabSelection.vendorConsents"
						:legitimate-interests="iabState"
						:ad-tech-provider-consents="adTechProviderConsents"
						@ad-tech-provider-toggle="
							(providerId, value) => setAdTechProviderConsent(providerId, value)
						"
						@toggle="(value) => setSpecialFeatureOptIn(row.id, value)"
						@vendor-toggle="
							(vendorId, value) => setVendorConsent(vendorId, value)
						"
						@vendor-click="handleVendorClick"
						@vendor-legitimate-interest-toggle="
							(vendorId, value) => setVendorLegitimateInterest(vendorId, value)
						"
					/>
					<IabPurposeItem
						v-else
						:purpose="row"
						:test-id="row.testId"
						:is-enabled="iabSelection.purposeConsents[row.id] ?? false"
						:vendor-consents="iabSelection.vendorConsents"
						:legitimate-interests="iabState"
						:ad-tech-provider-consents="adTechProviderConsents"
						@ad-tech-provider-toggle="
							(providerId, value) => setAdTechProviderConsent(providerId, value)
						"
						@toggle="(value) => setPurposeConsent(row.id, value)"
						@vendor-toggle="
							(vendorId, value) => setVendorConsent(vendorId, value)
						"
						@vendor-click="handleVendorClick"
						@vendor-legitimate-interest-toggle="
							(vendorId, value) => setVendorLegitimateInterest(vendorId, value)
						"
						@purpose-objection="
							(objected) => setPurposeObjection(row.id, objected)
						"
					/>
				</template>
			</div>

			<div
				v-if="display.essentialRows.length > 0"
				:class="iabStyles.secondarySection"
			>
				<button
					type="button"
					:aria-expanded="essentialOpen"
					:class="iabStyles.secondaryTrigger"
					@click="essentialOpen = !essentialOpen"
				>
					<span>
						{{ iabT.preferenceCenter.specialPurposes.title }}
						({{ display.essentialRows.length }}) · {{ iabT.common.alwaysOn }}
					</span>
					<svg
						aria-hidden="true"
						:class="iabStyles.chevron"
						:data-open="essentialOpen"
						fill="none"
						height="14"
						stroke="currentColor"
						stroke-linecap="round"
						stroke-linejoin="round"
						stroke-width="2"
						viewBox="0 0 24 24"
						width="14"
					>
						<path d="m9 18 6-6-6-6" />
					</svg>
				</button>
				<div
					v-if="essentialOpen"
					:class="iabStyles.secondaryBody"
				>
					<IabPurposeItem
						v-for="row in display.essentialRows"
						:key="row.testId"
						:purpose="row"
						:test-id="row.testId"
						:is-enabled="true"
						is-locked
						:vendor-consents="iabSelection.vendorConsents"
						@vendor-toggle="
							(vendorId, value) => setVendorConsent(vendorId, value)
						"
						@vendor-click="handleVendorClick"
						@vendor-legitimate-interest-toggle="
							(vendorId, value) => setVendorLegitimateInterest(vendorId, value)
						"
					/>
				</div>
			</div>

			<section
				v-if="display.featureRows.length > 0"
				:aria-label="iabT.preferenceCenter.features.title"
				:class="iabStyles.secondarySection"
				data-testid="iab-consent-dialog-features"
			>
				<div :class="iabStyles.secondaryTrigger">
					<span>
						{{ iabT.preferenceCenter.features.title }}
						({{ display.featureRows.length }})
					</span>
				</div>
				<div :class="iabStyles.secondaryBody">
					<p :class="iabStyles.featuresCopy">
						{{
							display.featuresStandardText ??
							iabT.preferenceCenter.features.description
						}}
					</p>
					<IabFeatureItem
						v-for="row in display.featureRows"
						:key="row.testId"
						:feature="row"
						:test-id="row.testId"
					/>
				</div>
			</section>

			<p
				v-if="consentStorage"
				:class="iabStyles.consentNotice"
			>
				{{ consentStorage }}
			</p>
		</div>

		<div
			v-else
			:id="vendorsPanelId"
			:aria-labelledby="vendorsTabId"
			role="tabpanel"
		>
			<IabVendorList
				:vendor-data="vendorData"
				:purposes="display.data.purposes"
				:vendor-consents="iabSelection.vendorConsents"
				:selected-vendor-id="selectedVendorId"
				:custom-vendors="customVendors"
				:legitimate-interests="iabState"
				:ad-tech-providers="adTechProviders"
				:ad-tech-provider-consents="adTechProviderConsents"
				@vendor-toggle="(vendorId, value) => setVendorConsent(vendorId, value)"
				@vendor-legitimate-interest-toggle="
					(vendorId, value) => setVendorLegitimateInterest(vendorId, value)
				"
				@ad-tech-provider-toggle="
					(providerId, value) => setAdTechProviderConsent(providerId, value)
				"
				@clear-selection="selectedVendorId = null"
			/>
		</div>
	</div>
</template>
