'use client';

/**
 * The cookie categories as one bordered group with inline descriptions
 * (CAT-01, CAT-06), each with its vendors (CAT-09), on a preference draft.
 * Shared by the Privacy Choices banner panels and the dialog.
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
import type { ConsentComponentSlotKey } from '@inth/sdk/schema/config';
import {
	consentTypes,
	resolveAdvertisingRowCopy,
	resolveCategoryTitle,
	resolvePrivacyChoicesCopy,
	resolveSwitchAnnouncement,
	resolveVendorTableCopy,
} from '@inth/sdk/surface-state';
import styles from '@inth/sdk/ui/styles/components/consent-dialog';
import type { ReactNode } from 'react';

import { useTranslations } from '~/component-hooks/use-translations';
import { useConsentDraftSlice, useConsentDraftStore } from '~/draft';
import { useKernel } from '~/use-kernel';
import { useKernelSelector } from '~/use-kernel-selector';

import { CategoryGroupView, vendorOpenerKey } from './category-group-view';
import type {
	CategoryGroupCopy,
	CategoryGroupSurface,
	CategoryGroupViewProps,
	CategoryRowModel,
	RowText,
	VendorMode,
	VendorRowModel,
} from './category-group-view';
import { useSurfaceSession } from './use-surface-session-store';

export { CategoryGroupView, vendorOpenerKey };
export type {
	CategoryGroupCopy,
	CategoryGroupSurface,
	CategoryGroupViewProps,
	CategoryRowModel,
	RowText,
	VendorMode,
	VendorRowModel,
};

/** Props for {@link CategoryGroup}. */
export interface CategoryGroupProps {
	/**
	 * Prefix for the rows' element ids, one per layer, so a switch's
	 * `aria-labelledby` never resolves into another layer (SR-05).
	 */
	idPrefix: string;
	/** The surface it renders on, which prefixes its test ids. */
	testIdPrefix: CategoryGroupSurface;
	/**
	 * Categories to leave out, such as the one that decides sale in the US,
	 * which follows the rights row instead (LAW-05, CAT-08).
	 */
	exclude?: readonly AllConsentNames[];
	/** Show only this category, as a vendor sheet does (NEST-07). */
	only?: AllConsentNames;
	/** A row after the categories, such as the read-only advertising row. */
	footer?: ReactNode;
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
	/** The `components` part that styles the group. */
	slotKey?: ConsentComponentSlotKey;
	/** The `components` part that styles each vendor table. */
	vendorTableSlotKey?: ConsentComponentSlotKey;
}

const NO_CATEGORIES: readonly AllConsentNames[] = [];

const cx = (noStyle: boolean | undefined, ...names: (string | undefined)[]) =>
	noStyle ? undefined : names.filter(Boolean).join(' ') || undefined;

/** The read-only US advertising row: it follows the sale choice (LAW-05, CAT-08). */
export const AdvertisingRow = ({
	on,
	idPrefix,
	noStyle,
	testId,
}: {
	on: boolean;
	idPrefix: string;
	noStyle?: boolean;
	testId?: 'consent-dialog-advertising-row';
}) => {
	const translations = useTranslations();
	const copy = resolveAdvertisingRowCopy(translations, on);
	return (
		<div
			className={cx(noStyle, styles.category)}
			data-category="advertising"
			data-testid={testId}
		>
			<div className={cx(noStyle, styles.categoryRow)}>
				<div className={cx(noStyle, styles.categoryText)}>
					<span
						className={cx(noStyle, styles.categoryName)}
						id={`${idPrefix}-advertising`}
					>
						{copy.title}
					</span>
					<span
						className={cx(noStyle, styles.categoryDescription)}
						id={`${idPrefix}-advertising-description`}
					>
						{copy.description}
					</span>
				</div>
				<span
					className={cx(noStyle, styles.categoryState)}
					aria-describedby={`${idPrefix}-advertising-description`}
				>
					{copy.state}
				</span>
			</div>
		</div>
	);
};

/**
 * One row per displayed category: its name and one-sentence description
 * inline, and a switch named by both (SR-06). `necessary` shows "Always
 * on". The switches stage into the nearest consent draft, or apply at once
 * in the US dialog.
 *
 * A category's switch gates its vendors (CAT-02): turning it on with no
 * vendor on turns them all on, and turning off its last vendor turns it
 * off. A vendor switch is never disabled: turning one on under an off
 * category turns the category on with only that vendor (CAT-03). Changes
 * the visitor did not press are announced (CAT-04).
 *
 * @internal
 */
export const CategoryGroup = ({
	idPrefix,
	testIdPrefix,
	exclude = NO_CATEGORIES,
	only,
	footer,
	noStyle,
	apply = 'draft',
	uiSource,
	vendors: vendorMode = 'accordion',
	onOpenVendors,
	onApplied,
	slotKey,
	vendorTableSlotKey,
}: CategoryGroupProps) => {
	const kernel = useKernel();
	const translations = useTranslations();
	const { session } = useSurfaceSession();
	const draft = useConsentDraftStore();
	const displayed = useConsentDraftSlice(
		draft,
		(state) => state.displayedCategories
	);
	const values = useConsentDraftSlice(draft, (state) => state.values);
	const grants = useConsentDraftSlice(draft, (state) => state.vendors);
	const model = useKernelSelector((snapshot) => snapshot.model);
	const declared = useKernelSelector((snapshot) => snapshot.vendors);
	const vendorChoice = useKernelSelector((snapshot) => snapshot.vendorChoice);
	const names = displayed.filter(
		(name) => !exclude.includes(name) && (only === undefined || name === only)
	);
	const { alwaysOn } = resolvePrivacyChoicesCopy(translations);

	const vendorsOf = (category: AllConsentNames): ResolvedVendor[] =>
		vendorMode === 'none'
			? []
			: vendorsListedUnder(
					{ model, vendorChoice, vendors: declared },
					category
				);
	const titleOf = (category: AllConsentNames) =>
		resolveCategoryTitle(translations, category);
	const granted = (vendor: ResolvedVendor) => grants[vendor.id] ?? true;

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
		const applied = apply === 'immediate';
		if (applied) {
			void applyDialogCategories(kernel, draft, [category], { uiSource });
			onApplied?.();
		}
		if (applied || changes.length > 1) {
			session.announce(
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

	const rows = names.map((name): CategoryRowModel => {
		const required = name === 'necessary';
		const checked = required || values[name] === true;
		const description =
			translations.consentTypes[name]?.description ??
			consentTypes.find((type) => type.name === name)?.description;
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
	});

	return (
		<CategoryGroupView
			rows={rows}
			idPrefix={idPrefix}
			testIdPrefix={testIdPrefix}
			copy={{
				alwaysOn,
				vendors: (input) => resolveVendorTableCopy(translations, input),
			}}
			footer={footer}
			noStyle={noStyle}
			vendors={vendorMode}
			onOpenVendors={
				onOpenVendors
					? (category, opener) =>
							onOpenVendors(category as AllConsentNames, opener)
					: undefined
			}
			slotKey={slotKey}
			vendorTableSlotKey={vendorTableSlotKey}
		/>
	);
};
