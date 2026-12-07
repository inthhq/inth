<script setup lang="ts">
/**
 * The category group's markup (CAT-01..10): one row per category, its name
 * and description inline and a switch named by both (SR-06), or "Always
 * on"; under it the vendor trigger and table. Contract 1 feeds it from the
 * kernel (`category-group.vue`); contract 2 from the envelope
 * (`envelopePanel`), so both draw the same DOM.
 */
import {
	revealDisclosure,
	scheduleReveal,
} from '@inth/sdk/ui/primitives/surface';
import styles from '@inth/sdk/ui/styles/components/consent-dialog';

import '@inth/sdk/ui/styles/components/consent-expand.css';
import expandStyles from '@inth/sdk/ui/styles/components/consent-expand';

import '@inth/sdk/ui/styles/components/consent-dialog.css';
import { nextTick, onBeforeUnmount, ref } from 'vue';

import { slotAttrs } from '../../utils/slot-attrs';
import type {
	CategoryGroupCopy,
	CategoryRowModel,
	PartSurface,
	VendorMode,
} from './category-group.model';
import ChoiceSwitch from './choice-switch.vue';
import { isToggleClick, vendorOpenerKey } from './toggle-click.model';
import { useSurfaceSession } from './use-surface-session';
import VendorTable from './vendor-table.vue';

const props = withDefaults(
	defineProps<{
		rows: readonly CategoryRowModel[];
		/**
		 * Prefix for the rows' element ids, one per layer, so a switch's
		 * `aria-labelledby` never resolves into another layer (SR-05).
		 */
		idPrefix: string;
		/** The surface it renders on, which prefixes its test ids. */
		testIdPrefix: PartSurface;
		copy: CategoryGroupCopy;
		vendors?: VendorMode;
		/** The `components` part that styles the group. */
		part?: object;
		/** The `components` part that styles each vendor table. */
		vendorTablePart?: object;
	}>(),
	{ part: undefined, vendorTablePart: undefined, vendors: 'accordion' }
);

const emit = defineEmits<{
	/** Opens a category's vendor sheet, for `vendors: 'sheet'`. */
	'open-vendors': [category: string, opener: string];
}>();

const { session } = useSurfaceSession();
const openVendors = ref<Record<string, boolean>>({});
const triggers = new Map<string, HTMLElement>();
const panels = new Map<string, HTMLElement>();

/** One row's view, from the row model and the open vendor tables. */
const view = (row: CategoryRowModel) => {
	const name = row.key;
	const listed = props.vendors === 'none' ? [] : row.vendors;
	const open = openVendors.value[name] === true;
	const nameId = `${props.idPrefix}-category-${name}`;
	const descriptionId = `${nameId}-description`;
	const noteId = `${nameId}-note`;
	return {
		describedBy:
			[row.description ? descriptionId : '', row.note ? noteId : '']
				.filter(Boolean)
				.join(' ') || undefined,
		descriptionId,
		listed,
		name,
		nameId,
		noteId,
		open,
		pressable: !row.alwaysOn && row.disabled !== true,
		row,
		showTrigger:
			listed.length > 0 &&
			(props.vendors === 'accordion' || props.vendors === 'sheet'),
		tablePanelId: `${props.idPrefix}-vendors-${name}`,
		trigger: props.copy.vendors({
			category: row.titleText,
			count: listed.length,
			onCount: listed.filter((vendor) => vendor.checked).length,
			open,
		}),
	};
};

const onRowClick = (
	event: MouseEvent,
	row: CategoryRowModel,
	pressable: boolean
) => {
	if (pressable && isToggleClick(event)) {
		row.onToggle(!row.checked);
	}
};

let cancelReveal: (() => void) | undefined;
let unmounted = false;
// A reveal still waiting for its frames scrolls nothing once the group is
// gone (LAY-05).
onBeforeUnmount(() => {
	unmounted = true;
	cancelReveal?.();
	cancelReveal = undefined;
});
const onTrigger = async (name: string) => {
	if (props.vendors === 'sheet') {
		emit('open-vendors', name, vendorOpenerKey(name));
		return;
	}
	const opening = openVendors.value[name] !== true;
	openVendors.value = { ...openVendors.value, [name]: opening };
	if (!opening) {
		return;
	}
	// Bring the opened table into view without scrolling its trigger out
	// (LAY-05), unless the surface moved on (PERM-16).
	await nextTick();
	cancelReveal?.();
	if (unmounted) {
		return;
	}
	const { token } = session.getState();
	cancelReveal = scheduleReveal(
		() => {
			const trigger = triggers.get(name);
			const panel = panels.get(name);
			if (trigger && panel) {
				revealDisclosure(trigger, panel);
			}
		},
		{ isCurrent: () => session.isCurrent(token) }
	);
};

const keepElement =
	(map: Map<string, HTMLElement>, name: string) => (element: unknown) => {
		if (element) {
			map.set(name, element as HTMLElement);
		} else {
			map.delete(name);
		}
	};
</script>

<template>
	<div
		v-bind="slotAttrs(part, expandStyles.group)"
		:data-testid="`${testIdPrefix}-category-group`"
	>
		<template
			v-for="item in rows.map(view)"
			:key="item.name"
		>
			<div
				:class="styles.category"
				:data-category="item.name"
			>
				<!-- A pointer shortcut like a label's; the switch stays the only keyboard and focus target (CAT-10). -->
				<div
					:class="styles.categoryRow"
					:data-row-toggle="item.pressable ? '' : undefined"
					@click="onRowClick($event, item.row, item.pressable)"
				>
					<div :class="styles.categoryText">
						<span
							:class="styles.categoryName"
							:id="item.nameId"
							:lang="item.row.title.lang"
							:dir="item.row.title.dir"
						>
							{{ item.row.title.text }}
						</span>
						<span
							v-if="item.row.description"
							:class="styles.categoryDescription"
							:id="item.descriptionId"
							:lang="item.row.description.lang"
							:dir="item.row.description.dir"
						>
							{{ item.row.description.text }}
						</span>
						<span
							v-if="item.row.note"
							:class="styles.categoryDescription"
							:id="item.noteId"
							:lang="item.row.note.lang"
							:dir="item.row.note.dir"
						>
							{{ item.row.note.text }}
						</span>
					</div>
					<span
						v-if="item.row.alwaysOn"
						:class="styles.categoryState"
					>
						{{ copy.alwaysOn }}
					</span>
					<ChoiceSwitch
						v-else
						:ref="item.row.switchRef"
						:checked="item.row.checked"
						:aria-labelledby="item.nameId"
						:aria-describedby="item.describedBy"
						v-bind="item.row.switchAttrs"
						:disabled="item.row.disabled"
						:data-testid="`${testIdPrefix}-category-switch-${item.name}`"
						@change="(next: boolean) => item.row.onToggle(next)"
					/>
				</div>
				<button
					v-if="item.showTrigger"
					:ref="keepElement(triggers, item.name)"
					type="button"
					:class="styles.vendorTrigger"
					:aria-expanded="vendors === 'accordion' ? item.open : undefined"
					:aria-controls="
						vendors === 'accordion' ? item.tablePanelId : undefined
					"
					:aria-haspopup="vendors === 'sheet' ? 'dialog' : undefined"
					:data-opener="vendorOpenerKey(item.name)"
					:data-testid="`${testIdPrefix}-vendor-trigger-${item.name}`"
					@click="onTrigger(item.name)"
				>
					<!-- The name starts with the visible text (CAT-05). -->
					<span
						>{{ item.trigger.trigger
						}}<span :class="styles.visuallyHidden">{{
							` ${item.trigger.triggerSuffix}`
						}}</span></span
					>
					<span :class="styles.vendorMeta"
						>{{ item.trigger.onCount
						}}<span
							:class="styles.chevron"
							:data-direction="vendors === 'sheet' ? 'end' : 'down'"
							><svg
								width="14"
								height="14"
								viewBox="0 0 24 24"
								fill="none"
								stroke="currentColor"
								stroke-width="2"
								stroke-linecap="round"
								stroke-linejoin="round"
								aria-hidden="true"
							>
								<path
									:d="vendors === 'sheet' ? 'm9 6 6 6-6 6' : 'm6 9 6 6 6-6'"
								/></svg></span
					></span>
				</button>
				<div
					v-if="vendors === 'accordion' && item.listed.length > 0"
					:ref="keepElement(panels, item.name)"
					:class="styles.disclosure"
					:id="item.tablePanelId"
					:data-open="item.open"
					:inert="!item.open || undefined"
				>
					<div :class="styles.disclosureInner">
						<VendorTable
							:category="item.name"
							:category-title="item.row.titleText"
							:id-prefix="idPrefix"
							:rows="item.listed"
							:copy="copy"
							:surface="testIdPrefix"
							:part="vendorTablePart"
						/>
					</div>
				</div>
				<VendorTable
					v-if="vendors === 'inline' && item.listed.length > 0"
					:category="item.name"
					:category-title="item.row.titleText"
					:id-prefix="idPrefix"
					:rows="item.listed"
					:copy="copy"
					:surface="testIdPrefix"
					:part="vendorTablePart"
				/>
			</div>
		</template>
		<!-- A row after the categories, such as the read-only advertising row. -->
		<slot name="footer" />
	</div>
</template>
