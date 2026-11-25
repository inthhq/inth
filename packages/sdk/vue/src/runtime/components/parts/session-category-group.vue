<script setup lang="ts">
/**
 * Contract 2: the envelope's settings rows as the Privacy Choices category
 * group (impl/sdk.md §4.2), drawn by the same view contract 1 uses
 * (`category-group-view.vue`) from `envelopePanel`: the always-on row,
 * each purpose switch with its operation, separate and step switches in
 * its vendor table, then the objection switches. Edits stage in the
 * controller's draft until Save; objection and step switches press at
 * once. A first-layer objection delivers its objection route once visible
 * (§4.6).
 */
import styles from '@inth/sdk/ui/styles/components/consent-dialog';

import '@inth/sdk/ui/styles/components/consent-dialog.css';
import type { SurfaceSource } from '@inth/sdk/ui/utils/envelope-controller';
import type {
	PanelCategory,
	PanelText,
} from '@inth/sdk/ui/utils/envelope-primitives';
import { computed } from 'vue';

import { useSessionRefs } from '../../session-adapter';
import { useSessionSurface } from '../../session-surface';
import CategoryGroupView from './category-group-view.vue';
import type {
	CategoryGroupCopy,
	CategoryRowModel,
	PartSurface,
	RowText,
	VendorMode,
} from './category-group.model';

const props = withDefaults(
	defineProps<{
		/** The surface whose test ids and look the group takes. */
		surface: PartSurface;
		/** Prefix for element ids inside the group. */
		idPrefix: string;
		/** Records under this source; settings record `dialog`. */
		source?: SurfaceSource;
		/** Show the note core's refusal of a stale view leaves above the group. */
		stale?: boolean;
		vendors?: VendorMode;
		/** Show only this category (its `PanelCategory.key`), as a vendor sheet does. */
		only?: string;
		/** The `components` part that styles the group. */
		part?: object;
		/** The `components` part that styles each vendor table. */
		vendorTablePart?: object;
	}>(),
	{
		only: undefined,
		part: undefined,
		source: undefined,
		stale: false,
		vendorTablePart: undefined,
		vendors: 'accordion',
	}
);

const emit = defineEmits<{
	/** Opens a category's vendor sheet, for `vendors: 'sheet'`. */
	'open-vendors': [category: string, opener: string];
}>();

const sessionSurface = useSessionSurface();
const refs = useSessionRefs();

const rowText = (text: PanelText | null): RowText | null =>
	text ? { dir: text.dir, lang: text.lang, text: text.text } : null;

const group = computed(() => {
	const current = sessionSurface.value;
	if (!current) {
		return null;
	}
	// One set of refs per place the group renders in: the banner, the
	// dialog, and the dialog's vendor sheet.
	const place = `${props.surface}:${props.idPrefix}`;
	const panel = current.parts.panel(
		current,
		props.surface === 'consent-banner' ? 'banner' : 'dialog'
	);
	const actions = props.source
		? current.actions.as(props.source)
		: current.actions;
	const shown: readonly PanelCategory[] =
		props.only === undefined
			? panel.categories
			: panel.categories.filter((c) => c.key === props.only);
	// A first-layer objection presses on the banner's own view.
	const firstLayer = new Set(
		panel.firstLayerObjections.flatMap((c) => (c.control ? [c.control.id] : []))
	);
	const toggle = (control: string, on: boolean) => {
		if (firstLayer.has(control)) {
			void current.banner?.actions.press(control, { value: on });
		} else {
			actions.toggle(control, on);
		}
	};
	const rows = shown.map((category): CategoryRowModel => {
		const id = category.control?.id;
		const carries = id !== undefined && firstLayer.has(id);
		let switchRef: CategoryRowModel['switchRef'];
		if (id !== undefined) {
			switchRef = carries
				? refs.carrier(`objection:${id}`, id)
				: refs.bind(id, `${place}:${id}`);
		}
		return {
			alwaysOn: category.alwaysOn,
			checked: category.checked,
			description: rowText(category.description),
			disabled: category.disabled,
			key: category.key,
			note: rowText(category.note),
			onToggle: (on) => {
				if (id !== undefined) {
					toggle(id, on);
				}
			},
			switchAttrs:
				id === undefined
					? undefined
					: {
							'data-inth-carrier': carries ? `objection:${id}` : undefined,
							'data-inth-control': id,
						},
			switchRef,
			title: rowText(category.title) ?? { text: '' },
			titleText: category.title.text,
			vendors: category.vendors.map((vendor) => ({
				checked: vendor.checked,
				description: vendor.purpose?.text,
				descriptionLang: vendor.purpose?.lang,
				disabled: vendor.disabled,
				id: vendor.key,
				name: rowText(vendor.name) ?? { text: '' },
				onToggle: (on) => toggle(vendor.control.id, on),
				privacyPolicyUrl: vendor.policyUrl,
				switchAttrs: { 'data-inth-control': vendor.control.id },
				switchRef: refs.bind(
					vendor.control.id,
					`${place}:${vendor.control.id}`
				),
				toggleable: true,
			})),
		};
	});
	const copy: CategoryGroupCopy = {
		alwaysOn: panel.copy.alwaysOn,
		vendors: panel.copy.vendors,
	};
	return {
		copy,
		note: props.stale ? current.staleNote : undefined,
		rows,
	};
});
</script>

<template>
	<template v-if="group">
		<output
			v-if="group.note"
			:class="styles.note"
			:data-testid="`${surface}-stale`"
		>
			{{ group.note }}
		</output>
		<CategoryGroupView
			v-if="group.rows.length > 0"
			:rows="group.rows"
			:id-prefix="idPrefix"
			:test-id-prefix="surface"
			:copy="group.copy"
			:vendors="vendors"
			:part="part"
			:vendor-table-part="vendorTablePart"
			@open-vendors="
				(category, opener) => emit('open-vendors', category, opener)
			"
		/>
	</template>
</template>
