<script setup lang="ts">
import type { AdTechProvider } from '@inth/sdk/engine';
import {
	countIABPartners,
	isLegitimateInterestAllowed,
} from '@inth/sdk/iab/headless';
import type { IABLegitimateInterestState } from '@inth/sdk/iab/headless';

import '@inth/sdk/ui/styles/components/iab-surface.css';
import iabStyles from '@inth/sdk/ui/styles/components/iab-surface';

import '@inth/sdk/ui/styles/components/switch.css';
import switchStyles from '@inth/sdk/ui/styles/components/switch';
import { computed, ref } from 'vue';

import { useConsentConfig, useIABTranslations } from '#inth/composables';

import { SwitchRoot, SwitchThumb } from '../primitives';
import { slotAttrs } from '../utils/slot-attrs';

export type IabVendorId = number | string;

export interface IabProcessedVendor {
	id: IabVendorId;
	name: string;
	usesLegitimateInterest?: boolean;
	isCustom?: boolean;
	usesCookies?: boolean;
	usesNonCookieAccess?: boolean;
}

export interface IabProcessedPurpose {
	id: number;
	name: string;
	description: string;
	illustrations: string[];
	vendors: IabProcessedVendor[];
	/**
	 * The Google ad tech providers that need this purpose. They may be its
	 * only partners.
	 */
	adTechProviders?: AdTechProvider[];
	/**
	 * From the shared display model: `false` when every vendor uses
	 * legitimate interest, so only the objection control applies.
	 */
	hasConsentBasis?: boolean;
}

const props = defineProps<{
	purpose: IabProcessedPurpose;
	/**
	 * The row's `data-testid`, from the shared display model. A purpose, a
	 * special purpose and a special feature can all be numbered `1`, so the
	 * id alone does not identify the row.
	 */
	testId?: string;
	isEnabled: boolean;
	isLocked?: boolean;
	vendorConsents: Record<string, boolean>;
	/** Draft and vendor list the legitimate interest controls read. */
	legitimateInterests?: IABLegitimateInterestState | null;
	adTechProviderConsents?: Record<string, boolean>;
}>();

const emit = defineEmits<{
	toggle: [value: boolean];
	vendorToggle: [vendorId: IabVendorId, value: boolean];
	vendorClick: [vendorId: IabVendorId];
	purposeObjection: [objected: boolean];
	vendorLegitimateInterestToggle: [vendorId: IabVendorId, value: boolean];
	adTechProviderToggle: [providerId: number, value: boolean];
}>();

const config = useConsentConfig();
const iabT = useIABTranslations();
const isExpanded = ref(false);
/** The partner list folds on its own, as React's does. */
const partnersOpen = ref(false);

const legIntVendors = computed(() =>
	props.purpose.vendors.filter((vendor) => vendor.usesLegitimateInterest)
);

const consentVendors = computed(() =>
	props.purpose.vendors.filter((vendor) => !vendor.usesLegitimateInterest)
);

const adTechProviders = computed(() => props.purpose.adTechProviders ?? []);
const partnerCount = computed(() => countIABPartners([props.purpose]));

const isPurposeLiAllowed = computed(() =>
	isLegitimateInterestAllowed(
		props.legitimateInterests,
		'purpose',
		props.purpose.id
	)
);

// With no vendor on consent, a consent switch would look like an opt-out
// while every vendor kept processing; the objection control is the one
// that counts.
const showConsentSwitch = computed(
	() => !props.isLocked && props.purpose.hasConsentBasis !== false
);

const checked = computed({
	get: () => props.isEnabled,
	set: (value: boolean) => {
		emit('toggle', value);
		for (const vendor of consentVendors.value) {
			emit('vendorToggle', vendor.id, value);
		}
	},
});

const getVendorConsent = function getVendorConsent(vendorId: IabVendorId) {
	return props.vendorConsents[String(vendorId)] ?? false;
};

const getVendorLegitimateInterest = function getVendorLegitimateInterest(
	vendorId: IabVendorId
) {
	return isLegitimateInterestAllowed(
		props.legitimateInterests,
		'vendor',
		vendorId
	);
};
</script>

<template>
	<div
		v-bind="
			slotAttrs(config.components?.['iab-purpose-item']?.root, iabStyles.row)
		"
		:data-testid="testId ?? `purpose-item-${purpose.id}`"
	>
		<div
			v-bind="
				slotAttrs(
					config.components?.['iab-purpose-item']?.header,
					iabStyles.rowMain
				)
			"
		>
			<button
				type="button"
				v-bind="
					slotAttrs(
						config.components?.['iab-purpose-item']?.trigger,
						iabStyles.rowTrigger
					)
				"
				:aria-expanded="isExpanded"
				@click="isExpanded = !isExpanded"
			>
				<svg
					aria-hidden="true"
					:class="iabStyles.chevron"
					:data-open="isExpanded"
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
					<span :class="iabStyles.rowTitle">{{ purpose.name }}</span>
					<span
						v-if="partnerCount > 0"
						:class="iabStyles.rowSub"
					>
						{{ partnerCount }}
						{{
							partnerCount === 1
								? iabT.preferenceCenter.vendorList.partnerSingular
								: iabT.preferenceCenter.vendorList.partnerPlural
						}}{{
							legIntVendors.length > 0 && !isLocked
								? ` · ${iabT.preferenceCenter.purposeItem.legitimateInterest}`
								: ''
						}}
					</span>
				</span>
			</button>

			<span
				v-if="isLocked"
				:class="iabStyles.alwaysOn"
			>
				{{ iabT.common.alwaysOn }}
			</span>
			<SwitchRoot
				v-else-if="showConsentSwitch"
				v-model="checked"
				v-bind="slotAttrs(config.components?.switch?.root, switchStyles.root)"
				:aria-label="purpose.name"
				data-size="small"
			>
				<span
					v-bind="config.components?.switch?.track"
					data-slot="switch-track"
					:class="switchStyles.track"
				>
					<SwitchThumb
						v-bind="config.components?.switch?.thumb"
						:class="switchStyles.thumb"
					/>
				</span>
			</SwitchRoot>
		</div>

		<div
			:class="iabStyles.details"
			:data-open="isExpanded"
			:inert="!isExpanded || undefined"
		>
			<div :class="iabStyles.detailsInner">
				<div
					v-bind="
						slotAttrs(
							config.components?.['iab-purpose-item']?.content,
							iabStyles.detailsBody
						)
					"
				>
					<p
						v-if="purpose.description"
						:class="iabStyles.detailsCopy"
					>
						{{ purpose.description }}
					</p>

					<div
						v-if="legIntVendors.length > 0 && !isLocked"
						v-bind="
							slotAttrs(
								config.components?.['iab-purpose-item']?.legitimateInterest,
								iabStyles.liRow
							)
						"
					>
						<span :class="iabStyles.liLabel">
							<span>{{
								iabT.preferenceCenter.purposeItem.legitimateInterest
							}}</span>
							<span :class="iabStyles.liHint">
								{{
									isPurposeLiAllowed
										? iabT.preferenceCenter.purposeItem.rightToObject
										: iabT.preferenceCenter.purposeItem.objected
								}}
							</span>
						</span>
						<SwitchRoot
							:aria-label="`${purpose.name} — ${iabT.preferenceCenter.purposeItem.legitimateInterest}`"
							:model-value="isPurposeLiAllowed"
							:class="switchStyles.root"
							data-size="small"
							@update:model-value="
								(value) => emit('purposeObjection', !Boolean(value))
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

					<ul
						v-if="purpose.illustrations.length > 0"
						v-bind="config.components?.['iab-purpose-item']?.examples"
						:class="iabStyles.purposeSubList"
					>
						<li
							v-for="(illustration, index) in purpose.illustrations"
							:key="`${index}-${illustration}`"
						>
							{{ illustration }}
						</li>
					</ul>

					<div
						v-if="partnerCount > 0"
						v-bind="config.components?.['iab-purpose-item']?.vendors"
					>
						<button
							type="button"
							:class="iabStyles.rowTrigger"
							:aria-expanded="partnersOpen"
							@click="partnersOpen = !partnersOpen"
						>
							<svg
								aria-hidden="true"
								:class="iabStyles.chevron"
								:data-open="partnersOpen"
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
							<span :class="iabStyles.rowSub">
								{{ iabT.preferenceCenter.purposeItem.partnersUsingPurpose }} ({{
									partnerCount
								}})
							</span>
						</button>
						<div
							v-if="partnersOpen"
							:class="iabStyles.purposeVendorsList"
						>
							<div
								v-for="vendor in purpose.vendors"
								:key="String(vendor.id)"
								:class="iabStyles.purposeVendorRow"
							>
								<button
									type="button"
									:class="iabStyles.purposeVendorLink"
									@click="emit('vendorClick', vendor.id)"
								>
									<span>{{ vendor.name }}</span>
									<span
										v-if="vendor.isCustom"
										:class="iabStyles.customBadge"
									>
										{{ iabT.common.customPartner }}
									</span>
									<span
										v-if="vendor.usesLegitimateInterest"
										:class="iabStyles.customBadge"
									>
										{{ iabT.preferenceCenter.purposeItem.legitimateInterest }}
									</span>
								</button>
								<template v-if="!isLocked">
									<SwitchRoot
										v-if="vendor.usesLegitimateInterest"
										:aria-label="`${vendor.name} — ${iabT.preferenceCenter.purposeItem.legitimateInterest}`"
										:model-value="getVendorLegitimateInterest(vendor.id)"
										:class="switchStyles.root"
										data-size="small"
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
									<SwitchRoot
										v-else
										:aria-label="vendor.name"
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
								</template>
							</div>

							<div
								v-for="provider in adTechProviders"
								:key="`atp-${provider.id}`"
								:class="iabStyles.purposeVendorRow"
							>
								<a
									:href="provider.policyUrl"
									target="_blank"
									rel="noopener noreferrer"
									:class="iabStyles.purposeVendorLink"
								>
									{{ provider.name }}
								</a>
								<SwitchRoot
									v-if="!isLocked"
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
				</div>
			</div>
		</div>
	</div>
</template>
