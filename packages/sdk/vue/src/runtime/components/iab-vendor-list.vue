<script setup lang="ts">
import type { AdTechProvider } from '@inth/sdk/engine';
import {
	formatVendorMaxAge,
	isLegitimateInterestAllowed,
	mapCustomVendor,
	mapGvlVendor,
} from '@inth/sdk/iab/headless';
import type {
	HeadlessIABProcessedVendor,
	IABLegitimateInterestState,
} from '@inth/sdk/iab/headless';
import type { GlobalVendorList, NonIABVendor } from '@inth/sdk/schema/types';

import '@inth/sdk/ui/styles/components/consent-expand.css';
import expandStyles from '@inth/sdk/ui/styles/components/consent-expand';

import '@inth/sdk/ui/styles/components/iab-surface.css';
import iabStyles from '@inth/sdk/ui/styles/components/iab-surface';

import '@inth/sdk/ui/styles/components/switch.css';
import switchStyles from '@inth/sdk/ui/styles/components/switch';
import { computed, ref, toValue, watch } from 'vue';

import {
	useConsentConfig,
	useConsentInit,
	useIABTranslations,
} from '#inth/composables';

import { SwitchRoot, SwitchThumb } from '../primitives';
import { slotAttrs } from '../utils/slot-attrs';
import type { IabProcessedPurpose, IabVendorId } from './iab-purpose-item.vue';

const props = defineProps<{
	vendorData: GlobalVendorList | null;
	purposes: IabProcessedPurpose[];
	vendorConsents: Record<string, boolean>;
	selectedVendorId: IabVendorId | null;
	customVendors?: NonIABVendor[];
	/** Draft and vendor list the legitimate interest controls read. */
	legitimateInterests?: IABLegitimateInterestState | null;
	/** Google ad tech providers disclosed for Additional Consent. */
	adTechProviders?: AdTechProvider[];
	/** Consent switches for those providers, keyed by provider ID. */
	adTechProviderConsents?: Record<string, boolean>;
}>();

const emit = defineEmits<{
	vendorToggle: [vendorId: IabVendorId, value: boolean];
	vendorLegitimateInterestToggle: [vendorId: IabVendorId, value: boolean];
	adTechProviderToggle: [providerId: number, value: boolean];
	clearSelection: [];
}>();

const init = useConsentInit();
const config = useConsentConfig();
const iabT = useIABTranslations();
const searchTerm = ref('');
const expandedVendors = ref<Record<string, boolean>>({});

const purposeNames = computed(() => {
	const map: Record<number, string> = {};
	for (const p of props.purposes) {
		map[p.id] = p.name;
	}
	if (props.vendorData?.purposes) {
		for (const [idStr, p] of Object.entries(props.vendorData.purposes)) {
			map[Number(idStr)] ??= p.name;
		}
	}
	return map;
});

/** A row lists the legal bases the vendor uses on any purpose. */
const toItem = function toItem(vendor: HeadlessIABProcessedVendor) {
	return {
		...vendor,
		usesConsent: vendor.purposes.length > 0,
		usesLegitimateInterest: vendor.legIntPurposes.length > 0,
	};
};

const iabVendors = computed(() => {
	if (!props.vendorData) {
		return [];
	}

	// Declarations arrive after publisher restrictions, so these are the
	// legal bases each vendor actually uses.
	const language = toValue(init)?.translations?.language;
	return Object.entries(props.vendorData.vendors)
		.map(([id, vendor]) => toItem(mapGvlVendor(id, vendor, language)))
		.toSorted((a, b) => a.name.localeCompare(b.name));
});

const customVendorItems = computed(() =>
	(props.customVendors ?? [])
		.map((vendor) => toItem(mapCustomVendor(vendor)))
		.toSorted((a, b) => a.name.localeCompare(b.name))
);

const filteredIabVendors = computed(() => {
	if (props.selectedVendorId !== null) {
		return iabVendors.value.filter(
			(vendor) => String(vendor.id) === String(props.selectedVendorId)
		);
	}

	const query = searchTerm.value.trim().toLowerCase();
	if (!query) {
		return iabVendors.value;
	}

	return iabVendors.value.filter((vendor) =>
		vendor.name.toLowerCase().includes(query)
	);
});

const filteredCustomVendors = computed(() => {
	if (props.selectedVendorId !== null) {
		return customVendorItems.value.filter(
			(vendor) => String(vendor.id) === String(props.selectedVendorId)
		);
	}

	const query = searchTerm.value.trim().toLowerCase();
	if (!query) {
		return customVendorItems.value;
	}

	return customVendorItems.value.filter((vendor) =>
		vendor.name.toLowerCase().includes(query)
	);
});

// A vendor selected from the Purposes tab is never an ad tech provider:
// providers process no TCF purposes.
const filteredAdTechProviders = computed(() => {
	if (props.selectedVendorId !== null) {
		return [];
	}
	const providers = props.adTechProviders ?? [];
	const query = searchTerm.value.trim().toLowerCase();
	return query
		? providers.filter((provider) =>
				provider.name.toLowerCase().includes(query)
			)
		: providers;
});

const totalCount = computed(
	() =>
		iabVendors.value.length +
		customVendorItems.value.length +
		(props.adTechProviders?.length ?? 0)
);

const filteredCount = computed(
	() =>
		filteredIabVendors.value.length +
		filteredCustomVendors.value.length +
		filteredAdTechProviders.value.length
);

const getVendorConsent = function getVendorConsent(vendorId: IabVendorId) {
	return props.vendorConsents[String(vendorId)] ?? false;
};

const legitimateInterestAllowed = function legitimateInterestAllowed(
	vendorId: IabVendorId
) {
	return isLegitimateInterestAllowed(
		props.legitimateInterests,
		'vendor',
		vendorId
	);
};

const isVendorExpanded = function isVendorExpanded(vendorId: IabVendorId) {
	const key = String(vendorId);
	if (
		props.selectedVendorId !== null &&
		String(props.selectedVendorId) === key
	) {
		return true;
	}
	return Boolean(expandedVendors.value[key]);
};

const toggleVendorExpanded = function toggleVendorExpanded(
	vendorId: IabVendorId
) {
	const key = String(vendorId);
	expandedVendors.value = {
		...expandedVendors.value,
		[key]: !isVendorExpanded(vendorId),
	};
};

const vendorMaxAge = function vendorMaxAge(vendor: HeadlessIABProcessedVendor) {
	return formatVendorMaxAge(
		vendor.cookieMaxAgeSeconds,
		vendor.cookieRefresh,
		iabT.value.preferenceCenter.vendorList
	);
};

// After the render that filters the list to the selected vendor's row.
watch(
	() => props.selectedVendorId,
	(vendorId) => {
		if (vendorId === null) {
			return;
		}
		document
			.getElementById(`vendor-${String(vendorId)}`)
			?.scrollIntoView({ behavior: 'smooth', block: 'start' });
	},
	{ flush: 'post' }
);
</script>

<template>
	<div v-bind="config.components?.['iab-vendor-list']?.root">
		<div
			v-bind="
				slotAttrs(
					config.components?.['iab-vendor-list']?.header,
					iabStyles.searchRow
				)
			"
		>
			<input
				v-bind="
					slotAttrs(
						config.components?.['iab-vendor-list']?.search,
						iabStyles.searchInput
					)
				"
				:aria-label="iabT.preferenceCenter.vendorList.search"
				:disabled="selectedVendorId !== null"
				:placeholder="iabT.preferenceCenter.vendorList.search"
				type="search"
				:value="searchTerm"
				@input="
					(event) => (searchTerm = (event.target as HTMLInputElement).value)
				"
			/>
			<span :class="iabStyles.searchCount">
				{{ filteredCount }}/{{ totalCount }}
			</span>
		</div>

		<div
			v-if="selectedVendorId !== null"
			v-bind="
				slotAttrs(
					config.components?.['iab-vendor-list']?.selectedVendor,
					iabStyles.selectedBanner
				)
			"
		>
			<span>{{ iabT.common.showingSelectedVendor }}</span>
			<button
				type="button"
				:class="iabStyles.selectedBannerClear"
				@click="emit('clearSelection')"
			>
				{{ iabT.common.clearSelection }}
			</button>
		</div>

		<p
			v-if="filteredCount === 0"
			:class="iabStyles.emptyState"
		>
			{{
				iabT.preferenceCenter.vendorList.noVendorsFound.replace(
					'{searchTerm}',
					searchTerm
				)
			}}
		</p>

		<section v-if="filteredIabVendors.length > 0">
			<h3 :class="iabStyles.sectionHeading">
				{{ iabT.preferenceCenter.vendorList.iabVendorsHeading }}
			</h3>
			<div :class="[expandStyles.group, iabStyles.groupReset]">
				<div
					v-for="vendor in filteredIabVendors"
					:id="`vendor-${String(vendor.id)}`"
					:key="String(vendor.id)"
					v-bind="
						slotAttrs(
							config.components?.['iab-vendor-list']?.row,
							iabStyles.row
						)
					"
					:data-testid="`iab-vendor-${vendor.id}`"
				>
					<div
						v-bind="
							slotAttrs(
								config.components?.['iab-vendor-list']?.rowHeader,
								iabStyles.rowMain
							)
						"
					>
						<button
							type="button"
							:aria-expanded="isVendorExpanded(vendor.id)"
							:class="iabStyles.rowTrigger"
							@click="toggleVendorExpanded(vendor.id)"
						>
							<svg
								aria-hidden="true"
								:class="iabStyles.chevron"
								:data-open="isVendorExpanded(vendor.id)"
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
							<span :class="iabStyles.rowMeta">
								<span :class="iabStyles.rowTitle">{{ vendor.name }}</span>
								<span :class="iabStyles.rowSub">
									{{ vendor.purposes.length }} consent{{
										vendor.usesLegitimateInterest
											? ` · ${vendor.legIntPurposes.length} LI`
											: ''
									}}
								</span>
							</span>
						</button>

						<SwitchRoot
							v-if="vendor.usesConsent"
							:aria-label="
								iabT.preferenceCenter.vendorList.consentFor.replace(
									'{name}',
									vendor.name
								)
							"
							:model-value="getVendorConsent(vendor.id)"
							:class="switchStyles.root"
							data-size="small"
							@update:model-value="
								(value) => emit('vendorToggle', vendor.id, Boolean(value))
							"
						>
							<span
								data-slot="switch-track"
								:class="switchStyles.track"
							>
								<SwitchThumb :class="switchStyles.thumb" />
							</span>
						</SwitchRoot>
					</div>

					<div
						:class="iabStyles.details"
						:data-open="isVendorExpanded(vendor.id)"
						:inert="!isVendorExpanded(vendor.id) || undefined"
					>
						<div :class="iabStyles.detailsInner">
							<div
								v-bind="
									slotAttrs(
										config.components?.['iab-vendor-list']?.rowContent,
										iabStyles.detailsBody
									)
								"
							>
								<div
									v-if="
										vendor.usesCookies ||
										vendor.usesNonCookieAccess ||
										vendorMaxAge(vendor)
									"
									:class="iabStyles.pills"
								>
									<span
										v-if="vendor.usesCookies"
										:class="iabStyles.pill"
									>
										{{ iabT.preferenceCenter.vendorList.usesCookies }}
									</span>
									<span
										v-if="vendor.usesNonCookieAccess"
										:class="iabStyles.pill"
									>
										{{ iabT.preferenceCenter.vendorList.nonCookieAccess }}
									</span>
									<span
										v-if="vendorMaxAge(vendor)"
										:class="iabStyles.pill"
									>
										{{ iabT.preferenceCenter.vendorList.maxAge }}:
										{{ vendorMaxAge(vendor) }}
									</span>
								</div>

								<div
									v-if="
										vendor.policyUrl ||
										vendor.legitimateInterestUrl ||
										vendor.deviceStorageDisclosureUrl
									"
									:class="iabStyles.vendorLinks"
								>
									<a
										v-if="vendor.policyUrl"
										:href="vendor.policyUrl"
										target="_blank"
										rel="noopener noreferrer"
										:class="iabStyles.vendorLink"
									>
										{{ iabT.preferenceCenter.vendorList.privacyPolicy }}
									</a>
									<a
										v-if="vendor.legitimateInterestUrl"
										:href="vendor.legitimateInterestUrl"
										target="_blank"
										rel="noopener noreferrer"
										:class="iabStyles.vendorLink"
									>
										{{ iabT.preferenceCenter.vendorList.legitimateInterest }}
									</a>
									<a
										v-if="vendor.deviceStorageDisclosureUrl"
										:href="vendor.deviceStorageDisclosureUrl"
										target="_blank"
										rel="noopener noreferrer"
										:class="iabStyles.vendorLink"
									>
										{{ iabT.preferenceCenter.vendorList.storageDisclosure }}
									</a>
								</div>

								<div
									v-if="vendor.usesLegitimateInterest"
									:class="iabStyles.liRow"
								>
									<span :class="iabStyles.liLabel">
										<span>{{
											iabT.preferenceCenter.purposeItem.legitimateInterest
										}}</span>
										<span :class="iabStyles.liHint">
											{{
												legitimateInterestAllowed(vendor.id)
													? iabT.preferenceCenter.purposeItem.rightToObject
													: iabT.preferenceCenter.purposeItem.objected
											}}
										</span>
									</span>
									<SwitchRoot
										:aria-label="`${vendor.name} — ${iabT.preferenceCenter.purposeItem.legitimateInterest}`"
										:model-value="legitimateInterestAllowed(vendor.id)"
										:class="switchStyles.root"
										data-size="small"
										data-li-toggle="vendor"
										@update:model-value="
											(value) =>
												emit(
													'vendorLegitimateInterestToggle',
													vendor.id,
													Boolean(value)
												)
										"
									>
										<span
											data-slot="switch-track"
											:class="switchStyles.track"
										>
											<SwitchThumb :class="switchStyles.thumb" />
										</span>
									</SwitchRoot>
								</div>

								<div v-if="vendor.purposes.length > 0">
									<p :class="iabStyles.sectionLabel">
										{{ iabT.preferenceCenter.vendorList.purposes }}
									</p>
									<ul :class="iabStyles.purposeSubList">
										<li
											v-for="pid in vendor.purposes"
											:key="pid"
										>
											{{
												purposeNames[pid] ??
												iabT.preferenceCenter.vendorList.purposeFallback.replace(
													'{id}',
													String(pid)
												)
											}}
										</li>
									</ul>
								</div>
							</div>
						</div>
					</div>
				</div>
			</div>
		</section>

		<section v-if="filteredCustomVendors.length > 0">
			<h3 :class="iabStyles.sectionHeading">
				{{ iabT.preferenceCenter.vendorList.customVendorsHeading }}
			</h3>
			<div :class="[expandStyles.group, iabStyles.groupReset]">
				<div
					v-for="vendor in filteredCustomVendors"
					:id="`vendor-${String(vendor.id)}`"
					:key="String(vendor.id)"
					v-bind="
						slotAttrs(
							config.components?.['iab-vendor-list']?.row,
							iabStyles.row
						)
					"
					:data-testid="`iab-vendor-${vendor.id}`"
				>
					<div
						v-bind="
							slotAttrs(
								config.components?.['iab-vendor-list']?.rowHeader,
								iabStyles.rowMain
							)
						"
					>
						<button
							type="button"
							:aria-expanded="isVendorExpanded(vendor.id)"
							:class="iabStyles.rowTrigger"
							@click="toggleVendorExpanded(vendor.id)"
						>
							<svg
								aria-hidden="true"
								:class="iabStyles.chevron"
								:data-open="isVendorExpanded(vendor.id)"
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
							<span :class="iabStyles.rowMeta">
								<span :class="iabStyles.rowTitle">
									{{ vendor.name }}
									<span :class="iabStyles.customBadge">
										{{ iabT.common.customPartner }}
									</span>
								</span>
								<span :class="iabStyles.rowSub">
									{{ vendor.purposes.length }} consent{{
										vendor.usesLegitimateInterest
											? ` · ${vendor.legIntPurposes.length} LI`
											: ''
									}}
								</span>
							</span>
						</button>

						<SwitchRoot
							v-if="vendor.usesConsent"
							:aria-label="
								iabT.preferenceCenter.vendorList.consentFor.replace(
									'{name}',
									vendor.name
								)
							"
							:model-value="getVendorConsent(vendor.id)"
							:class="switchStyles.root"
							data-size="small"
							@update:model-value="
								(value) => emit('vendorToggle', vendor.id, Boolean(value))
							"
						>
							<span
								data-slot="switch-track"
								:class="switchStyles.track"
							>
								<SwitchThumb :class="switchStyles.thumb" />
							</span>
						</SwitchRoot>
					</div>

					<div
						:class="iabStyles.details"
						:data-open="isVendorExpanded(vendor.id)"
						:inert="!isVendorExpanded(vendor.id) || undefined"
					>
						<div :class="iabStyles.detailsInner">
							<div
								v-bind="
									slotAttrs(
										config.components?.['iab-vendor-list']?.rowContent,
										iabStyles.detailsBody
									)
								"
							>
								<div
									v-if="vendor.policyUrl"
									:class="iabStyles.vendorLinks"
								>
									<a
										:href="vendor.policyUrl"
										target="_blank"
										rel="noopener noreferrer"
										:class="iabStyles.vendorLink"
									>
										{{ iabT.preferenceCenter.vendorList.privacyPolicy }}
									</a>
								</div>

								<div
									v-if="vendor.usesLegitimateInterest"
									:class="iabStyles.liRow"
								>
									<span :class="iabStyles.liLabel">
										<span>{{
											iabT.preferenceCenter.purposeItem.legitimateInterest
										}}</span>
										<span :class="iabStyles.liHint">
											{{
												legitimateInterestAllowed(vendor.id)
													? iabT.preferenceCenter.purposeItem.rightToObject
													: iabT.preferenceCenter.purposeItem.objected
											}}
										</span>
									</span>
									<SwitchRoot
										:aria-label="`${vendor.name} — ${iabT.preferenceCenter.purposeItem.legitimateInterest}`"
										:model-value="legitimateInterestAllowed(vendor.id)"
										:class="switchStyles.root"
										data-size="small"
										data-li-toggle="vendor"
										@update:model-value="
											(value) =>
												emit(
													'vendorLegitimateInterestToggle',
													vendor.id,
													Boolean(value)
												)
										"
									>
										<span
											data-slot="switch-track"
											:class="switchStyles.track"
										>
											<SwitchThumb :class="switchStyles.thumb" />
										</span>
									</SwitchRoot>
								</div>

								<div v-if="vendor.purposes.length > 0">
									<p :class="iabStyles.sectionLabel">
										{{ iabT.preferenceCenter.vendorList.purposes }}
									</p>
									<ul :class="iabStyles.purposeSubList">
										<li
											v-for="pid in vendor.purposes"
											:key="pid"
										>
											{{
												purposeNames[pid] ??
												iabT.preferenceCenter.vendorList.purposeFallback.replace(
													'{id}',
													String(pid)
												)
											}}
										</li>
									</ul>
								</div>
							</div>
						</div>
					</div>
				</div>
			</div>
		</section>

		<section v-if="filteredAdTechProviders.length > 0">
			<h3 :class="iabStyles.sectionHeading">
				{{ iabT.preferenceCenter.vendorList.adTechProvidersHeading }}
				({{ filteredAdTechProviders.length }})
			</h3>
			<p
				v-if="iabT.preferenceCenter.vendorList.adTechProvidersNotice"
				:class="iabStyles.detailsCopy"
			>
				{{ iabT.preferenceCenter.vendorList.adTechProvidersNotice }}
			</p>
			<div :class="[expandStyles.group, iabStyles.groupReset]">
				<div
					v-for="provider in filteredAdTechProviders"
					:id="`ad-tech-provider-${String(provider.id)}`"
					:key="String(provider.id)"
					v-bind="
						slotAttrs(
							config.components?.['iab-vendor-list']?.row,
							iabStyles.row
						)
					"
				>
					<div
						v-bind="
							slotAttrs(
								config.components?.['iab-vendor-list']?.rowHeader,
								iabStyles.rowMain
							)
						"
					>
						<span
							:class="iabStyles.rowMeta"
							style="flex: 1 1 auto"
						>
							<span :class="iabStyles.rowTitle">{{ provider.name }}</span>
							<a
								v-if="provider.policyUrl"
								:href="provider.policyUrl"
								target="_blank"
								rel="noopener noreferrer"
								:class="iabStyles.vendorLink"
							>
								{{ iabT.preferenceCenter.vendorList.privacyPolicy }}
							</a>
						</span>
						<SwitchRoot
							:aria-label="
								iabT.preferenceCenter.vendorList.consentFor.replace(
									'{name}',
									provider.name
								)
							"
							:model-value="
								adTechProviderConsents?.[String(provider.id)] ?? false
							"
							:class="switchStyles.root"
							data-size="small"
							@update:model-value="
								(value) =>
									emit('adTechProviderToggle', provider.id, Boolean(value))
							"
						>
							<span
								data-slot="switch-track"
								:class="switchStyles.track"
							>
								<SwitchThumb :class="switchStyles.thumb" />
							</span>
						</SwitchRoot>
					</div>
				</div>
			</div>
		</section>
	</div>
</template>
