<script setup lang="ts">
/**
 * The cookie categories as one bordered group with inline descriptions
 * (CAT-01, CAT-06), each with its vendors (CAT-09), on a preference draft.
 * Shared by the prompt's in-place options and the dialog. The markup is
 * `category-group-view.vue`, which contract 2 draws from the envelope.
 */
import {
	applyDialogCategories,
	planCategorySwitch,
	planVendorSwitch,
	vendorsListedUnder,
} from '@inth/sdk/engine';
import type {
	AllConsentNames,
	CategorySwitchPlan,
	ResolvedVendor,
	SaveUISource,
} from '@inth/sdk/engine';
import {
	consentTypes,
	resolveCategoryTitle,
	resolvePrivacyChoicesCopy,
	resolveSwitchAnnouncement,
	resolveVendorTableCopy,
} from '@inth/sdk/surface-state';
import { computed } from 'vue';

import {
	useConsentKernel,
	useConsentSnapshot,
} from '../../composables/use-consent-kernel';
import { useSurfaceTranslations } from '../../composables/use-surface-translations';
import CategoryGroupView from './category-group-view.vue';
import type {
	CategoryGroupCopy,
	CategoryRowModel,
	VendorMode,
} from './category-group.model';
import { useChoiceDraft } from './use-choice-draft';
import { useSurfaceSession } from './use-surface-session';

/**
 * One row per displayed category: its name and one-sentence description
 * inline, and a switch named by both (SR-06). `necessary` shows "Always
 * on". The switches stage into the surface's draft, or apply at once in
 * the US dialog.
 *
 * A category's switch gates its vendors (CAT-02): turning it on with no
 * vendor on turns them all on, and turning off its last vendor turns it
 * off. A vendor switch is never disabled: turning one on under an off
 * category turns the category on with only that vendor (CAT-03). Changes
 * the visitor did not press are announced (CAT-04).
 */
const props = withDefaults(
	defineProps<{
		/**
		 * Prefix for the rows' element ids, one per layer, so a switch's
		 * `aria-labelledby` never resolves into another layer (SR-05).
		 */
		idPrefix: string;
		/** The surface it renders on, which prefixes its test ids. */
		testIdPrefix: 'consent-banner' | 'consent-dialog';
		/**
		 * Categories to leave out, such as the one that decides sale in the
		 * US, which follows the rights row instead (LAW-05, CAT-08).
		 */
		exclude?: readonly AllConsentNames[];
		/** Show only this category, as a vendor sheet does (NEST-07). */
		only?: AllConsentNames;
		/**
		 * `'draft'` stages each switch until a Save (EU, every banner panel).
		 * `'immediate'` applies each switch at once, as the US dialog does
		 * (LAW-04).
		 */
		apply?: 'draft' | 'immediate';
		/** Surface to attribute an immediate change to. */
		uiSource?: SaveUISource;
		vendors?: VendorMode;
		/** The `components` part that styles the group. */
		part?: object;
		/** The `components` part that styles each vendor table. */
		vendorTablePart?: object;
	}>(),
	{
		apply: 'draft',
		exclude: () => [],
		only: undefined,
		part: undefined,
		uiSource: undefined,
		vendorTablePart: undefined,
		vendors: 'accordion',
	}
);

const emit = defineEmits<{
	/** Opens a category's vendor sheet, for `vendors: 'sheet'`. */
	'open-vendors': [category: AllConsentNames, opener: string];
	/** After an immediate change applied, for the dialog's "Saved" cue. */
	applied: [];
}>();

const kernel = useConsentKernel();
const snapshot = useConsentSnapshot();
const translations = useSurfaceTranslations();
const { session } = useSurfaceSession();
const { draft, state: draftState } = useChoiceDraft();

const titleOf = (category: AllConsentNames) =>
	resolveCategoryTitle(translations.value, category);
const descriptionOf = (category: AllConsentNames) =>
	translations.value.consentTypes[category]?.description ??
	consentTypes.find((type) => type.name === category)?.description;
const vendorsOf = (category: AllConsentNames): ResolvedVendor[] =>
	props.vendors === 'none'
		? []
		: vendorsListedUnder(
				{
					model: snapshot.value.model,
					vendorChoice: snapshot.value.vendorChoice,
					vendors: snapshot.value.vendors,
				},
				category
			);
const granted = (vendor: ResolvedVendor) =>
	draftState.value.vendors[vendor.id] ?? true;

/** Stage a plan, apply it in the US dialog, and announce it. */
const commit = (
	category: AllConsentNames,
	plan: CategorySwitchPlan,
	changes: { name: string; on: boolean }[]
) => {
	draft.set(category, plan.on);
	for (const [id, value] of Object.entries(plan.vendors)) {
		draft.setVendor(id, value);
	}
	const applied = props.apply === 'immediate';
	if (applied) {
		void applyDialogCategories(kernel, draft, [category], {
			uiSource: props.uiSource,
		});
		emit('applied');
	}
	if (applied || changes.length > 1) {
		session.announce(
			resolveSwitchAnnouncement(translations.value, { applied, changes })
		);
	}
};

const stateOf = (category: AllConsentNames, listed: ResolvedVendor[]) => ({
	on: draftState.value.values[category] === true,
	vendors: Object.fromEntries(
		listed
			.filter((vendor) => vendor.disabled !== true)
			.map((vendor) => [vendor.id, granted(vendor)])
	),
});

const toggleCategory = (
	category: AllConsentNames,
	listed: ResolvedVendor[],
	on: boolean
) => {
	const plan = planCategorySwitch(stateOf(category, listed), on);
	commit(category, plan, [{ name: titleOf(category), on }]);
};

const toggleVendor = (
	category: AllConsentNames,
	listed: ResolvedVendor[],
	vendor: ResolvedVendor,
	on: boolean
) => {
	const plan = planVendorSwitch(stateOf(category, listed), vendor.id, on);
	const changes = [{ name: vendor.name ?? vendor.id, on }];
	if (plan.categoryChanged) {
		changes.push({ name: titleOf(category), on: plan.on });
	}
	commit(category, plan, changes);
};

const rows = computed(() =>
	draftState.value.displayedCategories
		.filter(
			(name) =>
				!props.exclude.includes(name) &&
				(props.only === undefined || name === props.only)
		)
		.map((name): CategoryRowModel => {
			const required = name === 'necessary';
			const checked = required || draftState.value.values[name] === true;
			const description = descriptionOf(name);
			const listed = vendorsOf(name);
			return {
				alwaysOn: required,
				checked,
				description: description ? { text: description } : null,
				key: name,
				onToggle: (on) => toggleCategory(name, listed, on),
				title: { text: titleOf(name) },
				titleText: titleOf(name),
				vendors: listed.map((vendor) => ({
					checked: checked && granted(vendor),
					description: vendor.description,
					id: vendor.id,
					name: { text: vendor.name ?? vendor.id },
					onToggle: (on) => toggleVendor(name, listed, vendor, on),
					privacyPolicyUrl: vendor.privacyPolicyUrl,
					toggleable: vendor.disabled !== true,
				})),
			};
		})
);
const copy = computed<CategoryGroupCopy>(() => ({
	alwaysOn: resolvePrivacyChoicesCopy(translations.value).alwaysOn,
	vendors: (input) => resolveVendorTableCopy(translations.value, input),
}));
</script>

<template>
	<CategoryGroupView
		:rows="rows"
		:id-prefix="idPrefix"
		:test-id-prefix="testIdPrefix"
		:copy="copy"
		:vendors="vendors"
		:part="part"
		:vendor-table-part="vendorTablePart"
		@open-vendors="
			(category, opener) =>
				emit('open-vendors', category as AllConsentNames, opener)
		"
	>
		<template #footer>
			<slot name="footer" />
		</template>
	</CategoryGroupView>
</template>
