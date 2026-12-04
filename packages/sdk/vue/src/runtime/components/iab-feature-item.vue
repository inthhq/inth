<script setup lang="ts">
/**
 * One informational IAB Feature row.
 *
 * TCF Policies v5.0.b forbid showing Features next to a control that cannot
 * be disabled, so this row has no switch, no lock and no per-vendor toggles.
 * It shows the name, the description, the illustrations and the names of
 * the vendors that use the feature.
 */
import '@inth/sdk/ui/styles/components/iab-surface.css';
import iabStyles from '@inth/sdk/ui/styles/components/iab-surface';
import { ref } from 'vue';

import { useConsentConfig, useIabTranslations } from '#inth/composables';

import { slotAttrs } from '../utils/slot-attrs';
import type { IabProcessedPurpose } from './iab-purpose-item.vue';

defineProps<{
	feature: IabProcessedPurpose;
	/** The row's `data-testid`, from the shared display model. */
	testId?: string;
}>();

const config = useConsentConfig();
const iabT = useIabTranslations();
const isExpanded = ref(false);
const vendorsOpen = ref(false);
</script>

<template>
	<div
		v-bind="
			slotAttrs(config.components?.['iab-purpose-item']?.root, iabStyles.row)
		"
		:data-testid="testId ?? `feature-item-${feature.id}`"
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
					<span :class="iabStyles.rowTitle">{{ feature.name }}</span>
					<span
						v-if="feature.vendors.length > 0"
						:class="iabStyles.rowSub"
					>
						{{ feature.vendors.length }}
						{{
							feature.vendors.length === 1
								? iabT.preferenceCenter.vendorList.partnerSingular
								: iabT.preferenceCenter.vendorList.partnerPlural
						}}
					</span>
				</span>
			</button>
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
						v-if="feature.description"
						:class="iabStyles.detailsCopy"
					>
						{{ feature.description }}
					</p>

					<ul
						v-if="feature.illustrations.length > 0"
						v-bind="config.components?.['iab-purpose-item']?.examples"
						:class="iabStyles.purposeSubList"
					>
						<li
							v-for="(illustration, index) in feature.illustrations"
							:key="`${index}-${illustration}`"
						>
							{{ illustration }}
						</li>
					</ul>

					<!-- Vendors using the feature: names only, no controls (TCF Policies v5.0.b) -->
					<div
						v-if="feature.vendors.length > 0"
						v-bind="config.components?.['iab-purpose-item']?.vendors"
					>
						<button
							type="button"
							:class="iabStyles.rowTrigger"
							:aria-expanded="vendorsOpen"
							@click="vendorsOpen = !vendorsOpen"
						>
							<svg
								aria-hidden="true"
								:class="iabStyles.chevron"
								:data-open="vendorsOpen"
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
								{{ iabT.preferenceCenter.vendorList.iabVendorsHeading }} ({{
									feature.vendors.length
								}})
							</span>
						</button>
						<ul
							v-if="vendorsOpen"
							:class="iabStyles.purposeSubList"
						>
							<li
								v-for="vendor in feature.vendors"
								:key="vendor.id"
							>
								{{ vendor.name }}
							</li>
						</ul>
					</div>
				</div>
			</div>
		</div>
	</div>
</template>
