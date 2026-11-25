<script
	lang="ts"
	module
>
	import type { AllConsentNames } from '@inth/sdk/engine';

	export type {
		CategoryGroupSurface,
		VendorMode,
	} from './category-group.model';
	export { vendorOpenerKey } from './category-group.model';

	const NO_CATEGORIES: readonly AllConsentNames[] = [];
</script>

<script lang="ts">
	/**
	 * The cookie categories as one bordered group with inline descriptions
	 * (CAT-01, CAT-06), each with its vendors (CAT-09), on the surface's
	 * draft. One row per displayed category: its name and one-sentence
	 * description inline, and a switch named by both (SR-06). `necessary`
	 * shows "Always on". The switches stage into the draft, or apply at
	 * once in the US dialog.
	 *
	 * A category's switch gates its vendors (CAT-02): turning it on with no
	 * vendor on turns them all on, and turning off its last vendor turns it
	 * off. A vendor switch is never disabled: turning one on under an off
	 * category turns the category on with only that vendor (CAT-03). Changes
	 * the visitor did not press are announced (CAT-04).
	 *
	 * The markup is {@link CategoryGroupView}'s, which contract 2 draws from
	 * the envelope too.
	 */
	import {
		applyDialogCategories,
		planCategorySwitch,
		planVendorSwitch,
		vendorsListedUnder,
	} from '@inth/sdk/engine';
	import type {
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
	import type { AllThemeKeys } from '@inth/sdk/ui/theme';
	import type { Snippet } from 'svelte';

	import { getConsentContext } from '../../get-consent-context.svelte';
	import CategoryGroupView from './category-group-view.svelte';
	import type {
		CategoryGroupCopy,
		CategoryGroupSurface,
		CategoryRowModel,
		VendorMode,
	} from './category-group.model';
	import { getSurfaceDraft } from './create-surface-draft.svelte';
	import { useSurfaceSession } from './use-surface-session.svelte';

	let {
		idPrefix,
		testIdPrefix,
		exclude = NO_CATEGORIES,
		only,
		footer,
		noStyle = false,
		apply = 'draft',
		uiSource,
		vendors: vendorMode = 'accordion',
		onOpenVendors,
		onApplied,
		themeKey,
		vendorTableThemeKey,
	}: {
		/**
		 * Prefix for the rows' element ids, one per layer, so a switch's
		 * `aria-labelledby` never resolves into another layer (SR-05).
		 */
		idPrefix: string;
		/** The surface it renders on, which prefixes its test ids. */
		testIdPrefix: CategoryGroupSurface;
		/**
		 * Categories to leave out, such as the one that decides sale in the
		 * US, which follows the rights row instead (LAW-05, CAT-08).
		 */
		exclude?: readonly AllConsentNames[];
		/** Show only this category, as a vendor sheet does (NEST-07). */
		only?: AllConsentNames;
		/** A row after the categories, such as the read-only advertising row. */
		footer?: Snippet;
		noStyle?: boolean;
		/**
		 * `'draft'` stages each switch until a Save (EU, every banner panel).
		 * `'immediate'` applies each switch at once, as the US dialog does
		 * (LAW-04).
		 */
		apply?: 'draft' | 'immediate';
		/** Surface to attribute an immediate change to. */
		uiSource?: SaveUISource;
		vendors?: VendorMode;
		/** Opens a category's vendor sheet, for `vendors: 'sheet'`. */
		onOpenVendors?: (category: AllConsentNames, opener: string) => void;
		/** Called after an immediate change applied, for the dialog's "Saved" cue. */
		onApplied?: () => void;
		/** The `theme.slots` key that styles the group. */
		themeKey?: AllThemeKeys;
		/** The `theme.slots` key that styles each vendor table. */
		vendorTableThemeKey?: AllThemeKeys;
	} = $props();

	const consent = getConsentContext();
	const surface = useSurfaceSession();
	const surfaceDraft = getSurfaceDraft();

	const translations = $derived(consent.state.copy);
	const draftState = $derived(surfaceDraft.state);
	const displayed = $derived(draftState?.displayedCategories ?? []);
	const values: Partial<Record<AllConsentNames, boolean>> = $derived(
		draftState?.values ?? {}
	);
	const grants: Readonly<Record<string, boolean>> = $derived(
		draftState?.vendors ?? {}
	);
	const names = $derived(
		displayed.filter(
			(name) => !exclude.includes(name) && (only === undefined || name === only)
		)
	);

	const vendorsOf = (category: AllConsentNames): ResolvedVendor[] =>
		vendorMode === 'none' ? [] : vendorsListedUnder(consent.snapshot, category);
	const titleOf = (category: AllConsentNames) =>
		resolveCategoryTitle(translations, category);
	const granted = (vendor: ResolvedVendor) => grants[vendor.id] ?? true;
	const descriptionOf = (name: AllConsentNames) =>
		translations.consentTypes[name]?.description ??
		consentTypes.find((type) => type.name === name)?.description;

	/** Stage a plan, apply it in the US dialog, and announce it. */
	const commit = function commit(
		category: AllConsentNames,
		plan: CategorySwitchPlan,
		changes: { name: string; on: boolean }[]
	) {
		const { draft } = surfaceDraft;
		if (!draft) {
			return;
		}
		draft.set(category, plan.on);
		for (const [id, value] of Object.entries(plan.vendors)) {
			draft.setVendor(id, value);
		}
		const applied = apply === 'immediate';
		if (applied) {
			void applyDialogCategories(consent.kernel, draft, [category], {
				uiSource,
			});
			onApplied?.();
		}
		if (applied || changes.length > 1) {
			surface.session.announce(
				resolveSwitchAnnouncement(translations, { applied, changes })
			);
		}
	};

	const stateOf = (category: AllConsentNames, listed: ResolvedVendor[]) => ({
		on: values[category] === true,
		vendors: Object.fromEntries(
			listed
				.filter((vendor) => vendor.disabled !== true)
				.map((vendor) => [vendor.id, granted(vendor)])
		),
	});

	const toggleCategory = function toggleCategory(
		category: AllConsentNames,
		listed: ResolvedVendor[],
		on: boolean
	) {
		const plan = planCategorySwitch(stateOf(category, listed), on);
		commit(category, plan, [{ name: titleOf(category), on }]);
	};

	const toggleVendor = function toggleVendor(
		category: AllConsentNames,
		listed: ResolvedVendor[],
		vendor: ResolvedVendor,
		on: boolean
	) {
		const plan = planVendorSwitch(stateOf(category, listed), vendor.id, on);
		const changes = [{ name: vendor.name ?? vendor.id, on }];
		if (plan.categoryChanged) {
			changes.push({ name: titleOf(category), on: plan.on });
		}
		commit(category, plan, changes);
	};

	const copy: CategoryGroupCopy = $derived({
		alwaysOn: resolvePrivacyChoicesCopy(translations).alwaysOn,
		vendors: (input) => resolveVendorTableCopy(translations, input),
	});

	const rows: readonly CategoryRowModel[] = $derived(
		names.map((name): CategoryRowModel => {
			const required = name === 'necessary';
			const checked = required || values[name] === true;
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
					onToggle: (on: boolean) => toggleVendor(name, listed, vendor, on),
					privacyPolicyUrl: vendor.privacyPolicyUrl,
					toggleable: vendor.disabled !== true,
				})),
			};
		})
	);
</script>

<CategoryGroupView
	{rows}
	{idPrefix}
	{testIdPrefix}
	{copy}
	{footer}
	{noStyle}
	vendors={vendorMode}
	onOpenVendors={onOpenVendors
		? (category, opener) => onOpenVendors(category as AllConsentNames, opener)
		: undefined}
	{themeKey}
	{vendorTableThemeKey}
/>
