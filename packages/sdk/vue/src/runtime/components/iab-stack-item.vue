<script setup lang="ts">
import { countIABPartners } from '@inth/sdk/iab/headless';
import type { IABLegitimateInterestState } from '@inth/sdk/iab/headless';

import '@inth/sdk/ui/styles/components/iab-surface.css';
import iabStyles from '@inth/sdk/ui/styles/components/iab-surface';

import '@inth/sdk/ui/styles/components/switch.css';
import switchStyles from '@inth/sdk/ui/styles/components/switch';
import { computed, ref } from 'vue';

import { useConsentConfig, useIABTranslations } from '#inth/composables';

import { SwitchRoot, SwitchThumb } from '../primitives';
import { slotAttrs } from '../utils/slot-attrs';
import type { IabProcessedPurpose, IabVendorId } from './iab-purpose-item.vue';
import IabPurposeItem from './iab-purpose-item.vue';

export interface IabProcessedStack {
	id: number;
	name: string;
	description: string;
	purposes: IabProcessedPurpose[];
}

const props = defineProps<{
	stack: IabProcessedStack;
	consents: Record<number, boolean>;
	vendorConsents: Record<string, boolean>;
	/** Draft and vendor list the legitimate interest controls read. */
	legitimateInterests?: IABLegitimateInterestState | null;
	adTechProviderConsents?: Record<string, boolean>;
}>();

const emit = defineEmits<{
	toggle: [purposeId: number, value: boolean];
	vendorToggle: [vendorId: IabVendorId, value: boolean];
	vendorClick: [vendorId: IabVendorId];
	purposeObjection: [purposeId: number, objected: boolean];
	vendorLegitimateInterestToggle: [vendorId: IabVendorId, value: boolean];
	adTechProviderToggle: [providerId: number, value: boolean];
}>();

const isExpanded = ref(false);
const config = useConsentConfig();
const iabT = useIABTranslations();

// The stack switch covers the purposes some vendor processes on consent.
// The others offer only their own objection control.
const consentPurposes = computed(() =>
	props.stack.purposes.filter((purpose) => purpose.hasConsentBasis !== false)
);

const enabledCount = computed(
	() =>
		consentPurposes.value.filter(
			(purpose) => props.consents[purpose.id] ?? false
		).length
);

const allEnabled = computed(
	() =>
		consentPurposes.value.length > 0 &&
		enabledCount.value === consentPurposes.value.length
);

const totalVendors = computed(() => countIABPartners(props.stack.purposes));

const partnerLabel = computed(() =>
	totalVendors.value === 1
		? iabT.value.preferenceCenter.vendorList.partnerSingular
		: iabT.value.preferenceCenter.vendorList.partnerPlural
);

const purposeCountLabel = computed(() =>
	iabT.value.preferenceCenter.vendorList.purposeCount.replace(
		'{count}',
		String(props.stack.purposes.length)
	)
);

const stackChecked = computed({
	get: () => allEnabled.value,
	set: (value: boolean) => {
		for (const purpose of consentPurposes.value) {
			emit('toggle', purpose.id, value);
			for (const vendor of purpose.vendors) {
				if (!vendor.usesLegitimateInterest) {
					emit('vendorToggle', vendor.id, value);
				}
			}
		}
	},
});
</script>

<template>
	<div
		v-bind="
			slotAttrs(config.components?.['iab-stack-item']?.root, iabStyles.row)
		"
		:data-testid="`stack-item-${stack.id}`"
	>
		<div
			v-bind="
				slotAttrs(
					config.components?.['iab-stack-item']?.header,
					iabStyles.rowMain
				)
			"
		>
			<button
				type="button"
				v-bind="
					slotAttrs(
						config.components?.['iab-stack-item']?.trigger,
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
					<span :class="iabStyles.rowTitle">{{ stack.name }}</span>
					<span :class="iabStyles.rowSub">
						{{ purposeCountLabel }} · {{ totalVendors }}
						{{ partnerLabel }}
					</span>
				</span>
			</button>
			<SwitchRoot
				v-if="consentPurposes.length > 0"
				v-model="stackChecked"
				v-bind="slotAttrs(config.components?.switch?.root, switchStyles.root)"
				:aria-label="stack.name"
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
				<div :class="iabStyles.detailsBody">
					<p
						v-if="stack.description"
						:class="iabStyles.detailsCopy"
					>
						{{ stack.description }}
					</p>
					<div
						v-bind="
							slotAttrs(
								config.components?.['iab-stack-item']?.content,
								iabStyles.nestedList
							)
						"
					>
						<IabPurposeItem
							v-for="purpose in stack.purposes"
							:key="purpose.id"
							:purpose="purpose"
							:is-enabled="consents[purpose.id] ?? false"
							:vendor-consents="vendorConsents"
							:legitimate-interests="legitimateInterests"
							:ad-tech-provider-consents="adTechProviderConsents"
							@toggle="(value) => emit('toggle', purpose.id, value)"
							@ad-tech-provider-toggle="
								(providerId, value) =>
									emit('adTechProviderToggle', providerId, value)
							"
							@vendor-toggle="
								(vendorId, value) => emit('vendorToggle', vendorId, value)
							"
							@vendor-click="(vendorId) => emit('vendorClick', vendorId)"
							@vendor-legitimate-interest-toggle="
								(vendorId, value) =>
									emit('vendorLegitimateInterestToggle', vendorId, value)
							"
							@purpose-objection="
								(objected) => emit('purposeObjection', purpose.id, objected)
							"
						/>
					</div>
				</div>
			</div>
		</div>
	</div>
</template>
