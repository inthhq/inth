<script setup lang="ts">
/*
 * The vendor table lays out as a CSS grid of 40px lines; ARIA table roles
 * keep its table semantics, which some engines drop from a <table>
 * restyled as a grid.
 */
import styles from '@inth/sdk/ui/styles/components/consent-dialog';

import '@inth/sdk/ui/styles/components/consent-dialog.css';
import { computed } from 'vue';

import { slotAttrs } from '../../utils/slot-attrs';
import type {
	CategoryGroupCopy,
	PartSurface,
	VendorRowModel,
} from './category-group.model';
import ChoiceSwitch from './choice-switch.vue';
import { isToggleClick } from './toggle-click.model';

/**
 * A category's vendors as a boxed table (CAT-09): one 40px line each, the
 * purpose cut off with its full text on hover, a privacy policy link named
 * for the vendor (CAT-07), and a small switch that is never disabled
 * (CAT-03). Contract 2 binds each switch to its envelope control, and a
 * guardian step shows a switch that cannot change.
 */
const props = defineProps<{
	category: string;
	categoryTitle: string;
	idPrefix: string;
	rows: readonly VendorRowModel[];
	copy: CategoryGroupCopy;
	surface: PartSurface;
	/** The `components` part that styles the table. */
	part?: object;
}>();

const copy = computed(() =>
	props.copy.vendors({
		category: props.categoryTitle,
		count: props.rows.length,
		onCount: 0,
		open: true,
	})
);
const nameId = (vendor: VendorRowModel) =>
	`${props.idPrefix}-vendor-${props.category}-${vendor.id}`;
const pressable = (vendor: VendorRowModel) =>
	vendor.toggleable && vendor.disabled !== true;
const onRowClick = (event: MouseEvent, vendor: VendorRowModel) => {
	if (pressable(vendor) && isToggleClick(event)) {
		vendor.onToggle(!vendor.checked);
	}
};
</script>

<template>
	<div
		v-bind="slotAttrs(part, styles.vendorTable)"
		role="table"
		:aria-label="copy.table"
		:data-testid="`${surface}-vendor-table-${category}`"
	>
		<div
			:class="styles.vendorHead"
			role="row"
		>
			<span role="columnheader">{{ copy.vendorColumn }}</span>
			<span role="columnheader">{{ copy.purposeColumn }}</span>
			<span role="columnheader">
				<span :class="styles.visuallyHidden">{{ copy.policyColumn }}</span>
			</span>
			<span role="columnheader">
				<span :class="styles.visuallyHidden">{{ copy.switchColumn }}</span>
			</span>
		</div>
		<!-- A pointer shortcut like a label's; the switch stays the only keyboard and focus target (CAT-10). -->
		<div
			v-for="vendor in rows"
			:key="vendor.id"
			:class="styles.vendorRow"
			role="row"
			:data-row-toggle="pressable(vendor) ? '' : undefined"
			@click="onRowClick($event, vendor)"
		>
			<span
				:class="styles.vendorName"
				role="cell"
				:id="nameId(vendor)"
				:lang="vendor.name.lang"
				:dir="vendor.name.dir"
			>
				{{ vendor.name.text }}
			</span>
			<span
				:class="styles.vendorPurpose"
				role="cell"
				:id="`${nameId(vendor)}-purpose`"
				:title="vendor.description"
				:lang="vendor.descriptionLang"
			>
				{{ vendor.description }}
			</span>
			<span role="cell">
				<a
					v-if="vendor.privacyPolicyUrl"
					:class="styles.vendorLink"
					:href="vendor.privacyPolicyUrl"
					target="_blank"
					rel="noopener noreferrer"
					:aria-label="copy.policyLink(vendor.name.text)"
				>
					<svg
						width="13"
						height="13"
						viewBox="0 0 24 24"
						fill="none"
						stroke="currentColor"
						stroke-width="2"
						stroke-linecap="round"
						stroke-linejoin="round"
						aria-hidden="true"
					>
						<path
							d="M15 3h6v6M10 14 21 3M21 14v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5"
						/>
					</svg>
				</a>
			</span>
			<span role="cell">
				<ChoiceSwitch
					v-if="vendor.toggleable"
					:ref="vendor.switchRef"
					:checked="vendor.checked"
					size="small"
					:aria-labelledby="nameId(vendor)"
					:aria-describedby="
						vendor.description ? `${nameId(vendor)}-purpose` : undefined
					"
					v-bind="vendor.switchAttrs"
					:disabled="vendor.disabled"
					:data-testid="`${surface}-vendor-switch-${category}-${vendor.id}`"
					@change="(next: boolean) => vendor.onToggle(next)"
				/>
			</span>
		</div>
	</div>
</template>
