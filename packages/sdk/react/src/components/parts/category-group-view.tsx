'use client';

/**
 * Pure view for the cookie category group and vendor table (CAT-01..10).
 * Kept separate from contract-1 `CategoryGroup` and `AdvertisingRow` so
 * contract-2 surfaces do not pull in `consent-copy`, `preference-draft`,
 * `draft`, or `vendor-listing`.
 */

import type { ConsentComponentSlotKey } from '@inth/sdk/schema/config';
import type { VendorTableCopy } from '@inth/sdk/surface-state';
import {
	revealDisclosure,
	scheduleReveal,
} from '@inth/sdk/ui/primitives/surface';
import styles from '@inth/sdk/ui/styles/components/consent-dialog';
import expandStyles from '@inth/sdk/ui/styles/components/consent-expand';
import {
	isToggleClick as isToggleClickBase,
	vendorOpenerKey,
} from '@inth/sdk/ui/utils/surface-parts';
import { useEffect, useRef, useState } from 'react';
import type { MouseEvent, ReactNode, Ref } from 'react';

import { useTheme } from '~/hooks/use-theme';
import { useUIConfig } from '~/use-ui-config';
import { inertProps } from '~/utils/inert-props';
import { getSlotProps, mergeSlotProps } from '~/utils/merge-slot-props';

import { ChoiceSwitch } from './choice-switch';
import { useSurfaceSession } from './use-surface-session-store';

/** Surfaces that render the category group, by their test-id prefix. */
export type CategoryGroupSurface = 'consent-banner' | 'consent-dialog';

/**
 * The group's test ids on each surface, spelled out so each one matches
 * `internals/conformance/src/contract/test-ids.ts`. A switch's id is the
 * prefix plus its category; a vendor switch's, the prefix plus
 * `<category>-<vendor id>`.
 */
const GROUP_TEST_IDS = {
	'consent-banner': {
		group: 'consent-banner-category-group',
		switchPrefix: 'consent-banner-category-switch-',
		vendorTablePrefix: 'consent-banner-vendor-table-',
		vendorTriggerPrefix: 'consent-banner-vendor-trigger-',
	},
	'consent-dialog': {
		group: 'consent-dialog-category-group',
		switchPrefix: 'consent-dialog-category-switch-',
		vendorTablePrefix: 'consent-dialog-vendor-table-',
		vendorTriggerPrefix: 'consent-dialog-vendor-trigger-',
	},
} as const satisfies Record<CategoryGroupSurface, Record<string, string>>;

/**
 * How a category shows its vendors:
 *
 * - `'accordion'`: a "View N vendors" row that expands the table in place
 *   (desktop, every banner panel, the US preferences sheet).
 * - `'sheet'`: the same row opens a phone sheet (EU phone, NEST-02).
 * - `'inline'`: the table always shows (inside that sheet).
 * - `'none'`: no vendors.
 */
export type VendorMode = 'accordion' | 'sheet' | 'inline' | 'none';

const cx = (noStyle: boolean | undefined, ...names: (string | undefined)[]) =>
	noStyle ? undefined : names.filter(Boolean).join(' ') || undefined;

const isToggleClick = (event: MouseEvent<HTMLElement>): boolean =>
	isToggleClickBase(event.nativeEvent, event.currentTarget);

const Chevron = ({ direction }: { direction: 'down' | 'end' }) => (
	<svg
		width="14"
		height="14"
		viewBox="0 0 24 24"
		fill="none"
		stroke="currentColor"
		strokeWidth="2"
		strokeLinecap="round"
		strokeLinejoin="round"
		aria-hidden="true"
	>
		<path d={direction === 'down' ? 'm6 9 6 6 6-6' : 'm9 6 6 6-6 6'} />
	</svg>
);

const ExternalIcon = () => (
	<svg
		width="13"
		height="13"
		viewBox="0 0 24 24"
		fill="none"
		stroke="currentColor"
		strokeWidth="2"
		strokeLinecap="round"
		strokeLinejoin="round"
		aria-hidden="true"
	>
		<path d="M15 3h6v6M10 14 21 3M21 14v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5" />
	</svg>
);

export { vendorOpenerKey };

/** Text a row shows, with `lang` and `dir` when it is in another language than the surface (§5.4). */
export interface RowText {
	text: ReactNode;
	lang?: string;
	dir?: 'ltr' | 'rtl';
}

/** One vendor line of {@link CategoryGroupView}'s table. */
export interface VendorRowModel {
	/** Its key in element and test ids. */
	id: string;
	name: RowText;
	/** The purpose column, cut off with its full text on hover. */
	description?: string;
	descriptionLang?: string;
	privacyPolicyUrl?: string;
	checked: boolean;
	/** A line with no switch at all. */
	toggleable: boolean;
	/** A switch that shows but cannot change (contract 2: a guardian step). */
	disabled?: boolean;
	/** Extra attributes and ref for the switch (contract 2 binds it to its control). */
	switchProps?: Readonly<Record<string, string | undefined>>;
	switchRef?: Ref<HTMLButtonElement>;
	onToggle: (on: boolean) => void;
}

/** One category row of {@link CategoryGroupView}. */
export interface CategoryRowModel {
	/** Its key in element ids, test ids and `data-category`. */
	key: string;
	title: RowText;
	/** The title as plain text, for the vendor table's words. */
	titleText: string;
	description?: RowText | null;
	/** A note under the description (contract 2: why a row is locked). */
	note?: RowText | null;
	/** Shows "Always on" instead of a switch. */
	alwaysOn: boolean;
	checked: boolean;
	disabled?: boolean;
	switchProps?: Readonly<Record<string, string | undefined>>;
	switchRef?: Ref<HTMLButtonElement>;
	vendors: readonly VendorRowModel[];
	onToggle: (on: boolean) => void;
}

/** The words the group shows besides its rows'. */
export interface CategoryGroupCopy {
	alwaysOn: ReactNode;
	vendors: (input: {
		category: string;
		count: number;
		onCount: number;
		open: boolean;
	}) => Omit<VendorTableCopy, 'close'>;
}

interface VendorTableProps {
	category: string;
	categoryTitle: string;
	idPrefix: string;
	vendors: readonly VendorRowModel[];
	copy: CategoryGroupCopy;
	testIds: (typeof GROUP_TEST_IDS)[CategoryGroupSurface];
	noStyle?: boolean;
	slotKey?: ConsentComponentSlotKey;
}

/* oxlint-disable jsx-a11y/prefer-tag-over-role -- The vendor table lays out as a CSS grid of 40px lines; ARIA table roles keep its table semantics, which some engines drop from a <table> restyled as a grid. */
/**
 * A category's vendors as a boxed table (CAT-09): one 40px line each, the
 * purpose cut off with its full text on hover, a privacy policy link named
 * for the vendor (CAT-07), and a small switch that is never disabled
 * (CAT-03).
 */
const VendorTable = ({
	category,
	categoryTitle,
	idPrefix,
	vendors,
	copy: groupCopy,
	testIds,
	noStyle,
	slotKey,
}: VendorTableProps) => {
	const { components } = useUIConfig();
	const copy = groupCopy.vendors({
		category: categoryTitle,
		count: vendors.length,
		onCount: 0,
		open: true,
	});
	const tableProps = mergeSlotProps(getSlotProps(components, slotKey), {
		baseClassName: styles.vendorTable,
		noStyle,
	});
	return (
		<div
			{...tableProps}
			role="table"
			aria-label={copy.table}
			data-testid={testIds.vendorTablePrefix + category}
		>
			<div
				className={cx(noStyle, styles.vendorHead)}
				role="row"
			>
				<span role="columnheader">{copy.vendorColumn}</span>
				<span role="columnheader">{copy.purposeColumn}</span>
				<span role="columnheader">
					<span className={cx(noStyle, styles.visuallyHidden)}>
						{copy.policyColumn}
					</span>
				</span>
				<span role="columnheader">
					<span className={cx(noStyle, styles.visuallyHidden)}>
						{copy.switchColumn}
					</span>
				</span>
			</div>
			{vendors.map((vendor) => {
				const nameId = `${idPrefix}-vendor-${category}-${vendor.id}`;
				const purposeId = `${nameId}-purpose`;
				const { toggleable, checked } = vendor;
				const pressable = toggleable && vendor.disabled !== true;
				return (
					// oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions -- A pointer shortcut like a label's; the switch stays the only keyboard and focus target (CAT-10).
					<div
						key={vendor.id}
						className={cx(noStyle, styles.vendorRow)}
						role="row"
						data-row-toggle={pressable ? '' : undefined}
						onClick={(event) => {
							if (pressable && isToggleClick(event)) {
								vendor.onToggle(!checked);
							}
						}}
					>
						<span
							className={cx(noStyle, styles.vendorName)}
							role="cell"
							id={nameId}
							lang={vendor.name.lang}
							dir={vendor.name.dir}
						>
							{vendor.name.text}
						</span>
						<span
							className={cx(noStyle, styles.vendorPurpose)}
							role="cell"
							id={purposeId}
							title={vendor.description}
							lang={vendor.descriptionLang}
						>
							{vendor.description}
						</span>
						<span role="cell">
							{vendor.privacyPolicyUrl ? (
								<a
									className={cx(noStyle, styles.vendorLink)}
									href={vendor.privacyPolicyUrl}
									target="_blank"
									rel="noopener noreferrer"
									aria-label={copy.policyLink(
										typeof vendor.name.text === 'string'
											? vendor.name.text
											: vendor.id
									)}
								>
									<ExternalIcon />
								</a>
							) : null}
						</span>
						<span role="cell">
							{toggleable ? (
								<ChoiceSwitch
									ref={vendor.switchRef}
									{...vendor.switchProps}
									checked={checked}
									disabled={vendor.disabled}
									size="small"
									noStyle={noStyle}
									aria-labelledby={nameId}
									aria-describedby={vendor.description ? purposeId : undefined}
									data-testid={
										testIds.group === 'consent-dialog-category-group'
											? `consent-dialog-vendor-switch-${category}-${vendor.id}`
											: `consent-banner-vendor-switch-${category}-${vendor.id}`
									}
									onCheckedChange={(next) => vendor.onToggle(next)}
								/>
							) : null}
						</span>
					</div>
				);
			})}
		</div>
	);
};

/* oxlint-enable jsx-a11y/prefer-tag-over-role */

/** Props for {@link CategoryGroupView}. */
export interface CategoryGroupViewProps {
	rows: readonly CategoryRowModel[];
	idPrefix: string;
	testIdPrefix: CategoryGroupSurface;
	copy: CategoryGroupCopy;
	footer?: ReactNode;
	noStyle?: boolean;
	vendors?: VendorMode;
	onOpenVendors?: (category: string, opener: string) => void;
	slotKey?: ConsentComponentSlotKey;
	vendorTableSlotKey?: ConsentComponentSlotKey;
}

/**
 * The category group's markup (CAT-01..10): one row per category, its
 * name and description inline and a switch named by both (SR-06), or
 * "Always on"; under it the vendor trigger and table. Contract 1 feeds it
 * from the kernel (`CategoryGroup`); contract 2 from the envelope
 * (`envelopePanel`), so both draw the same DOM.
 *
 * @internal
 */
// oxlint-disable-next-line max-lines-per-function -- The group and its vendor disclosures stay together.
export const CategoryGroupView = ({
	rows,
	idPrefix,
	testIdPrefix,
	copy,
	footer,
	noStyle: localNoStyle,
	vendors: vendorMode = 'accordion',
	onOpenVendors,
	slotKey,
	vendorTableSlotKey,
}: CategoryGroupViewProps) => {
	const { components } = useUIConfig();
	const { session } = useSurfaceSession();
	const { noStyle: themeNoStyle } = useTheme();
	const noStyle = localNoStyle ?? themeNoStyle;
	const [openVendors, setOpenVendors] = useState<Record<string, boolean>>({});
	const triggerRefs = useRef(new Map<string, HTMLButtonElement>());
	const panelRefs = useRef(new Map<string, HTMLDivElement>());
	const revealing = useRef<string | null>(null);
	const testIds = GROUP_TEST_IDS[testIdPrefix];

	// Bring an opened vendor table into view without scrolling its trigger
	// out (LAY-05), unless the surface moved on (PERM-16).
	useEffect(() => {
		const category = revealing.current;
		if (!category || !openVendors[category]) {
			return;
		}
		revealing.current = null;
		const { token } = session.getState();
		return scheduleReveal(
			() => {
				const trigger = triggerRefs.current.get(category);
				const panel = panelRefs.current.get(category);
				if (trigger && panel) {
					revealDisclosure(trigger, panel);
				}
			},
			{ isCurrent: () => session.isCurrent(token) }
		);
	}, [openVendors, session]);

	const groupProps = mergeSlotProps(getSlotProps(components, slotKey), {
		baseClassName: expandStyles.group,
		noStyle,
	});

	// A sheet comes in from the end; an accordion opens downwards.
	const chevronDirection = vendorMode === 'sheet' ? 'end' : 'down';

	return (
		<div
			{...groupProps}
			data-testid={testIds.group}
		>
			{rows.map((row) => {
				const name = row.key;
				const nameId = `${idPrefix}-category-${name}`;
				const descriptionId = `${nameId}-description`;
				const noteId = `${nameId}-note`;
				const required = row.alwaysOn;
				const { checked } = row;
				const pressable = !required && row.disabled !== true;
				const listed = vendorMode === 'none' ? [] : row.vendors;
				const vendorsOn = listed.filter((vendor) => vendor.checked).length;
				const open = openVendors[name] === true;
				const tablePanelId = `${idPrefix}-vendors-${name}`;
				const triggerCopy = copy.vendors({
					category: row.titleText,
					count: listed.length,
					onCount: vendorsOn,
					open,
				});
				const describedBy =
					[row.description ? descriptionId : '', row.note ? noteId : '']
						.filter(Boolean)
						.join(' ') || undefined;
				const table =
					listed.length > 0 ? (
						<VendorTable
							category={name}
							categoryTitle={row.titleText}
							idPrefix={idPrefix}
							vendors={listed}
							copy={copy}
							testIds={testIds}
							noStyle={noStyle}
							slotKey={vendorTableSlotKey}
						/>
					) : null;
				const showTrigger =
					listed.length > 0 &&
					(vendorMode === 'accordion' || vendorMode === 'sheet');
				return (
					<div
						key={name}
						className={cx(noStyle, styles.category)}
						data-category={name}
					>
						{/* oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions -- A pointer shortcut like a label's; the switch stays the only keyboard and focus target (CAT-10). */}
						<div
							className={cx(noStyle, styles.categoryRow)}
							data-row-toggle={pressable ? '' : undefined}
							onClick={(event) => {
								if (pressable && isToggleClick(event)) {
									row.onToggle(!checked);
								}
							}}
						>
							<div className={cx(noStyle, styles.categoryText)}>
								<span
									className={cx(noStyle, styles.categoryName)}
									id={nameId}
									lang={row.title.lang}
									dir={row.title.dir}
								>
									{row.title.text}
								</span>
								{row.description ? (
									<span
										className={cx(noStyle, styles.categoryDescription)}
										id={descriptionId}
										lang={row.description.lang}
										dir={row.description.dir}
									>
										{row.description.text}
									</span>
								) : null}
								{row.note ? (
									<span
										className={cx(noStyle, styles.categoryDescription)}
										id={noteId}
										lang={row.note.lang}
										dir={row.note.dir}
									>
										{row.note.text}
									</span>
								) : null}
							</div>
							{required ? (
								<span className={cx(noStyle, styles.categoryState)}>
									{copy.alwaysOn}
								</span>
							) : (
								<ChoiceSwitch
									ref={row.switchRef}
									{...row.switchProps}
									checked={checked}
									disabled={row.disabled}
									noStyle={noStyle}
									aria-labelledby={nameId}
									aria-describedby={describedBy}
									data-testid={testIds.switchPrefix + name}
									onCheckedChange={(next) => row.onToggle(next)}
								/>
							)}
						</div>
						{showTrigger ? (
							<button
								ref={(element) => {
									if (element) {
										triggerRefs.current.set(name, element);
									} else {
										triggerRefs.current.delete(name);
									}
								}}
								type="button"
								className={cx(noStyle, styles.vendorTrigger)}
								aria-expanded={vendorMode === 'accordion' ? open : undefined}
								aria-controls={
									vendorMode === 'accordion' ? tablePanelId : undefined
								}
								aria-haspopup={vendorMode === 'sheet' ? 'dialog' : undefined}
								data-opener={vendorOpenerKey(name)}
								data-testid={testIds.vendorTriggerPrefix + name}
								onClick={() => {
									if (vendorMode === 'sheet') {
										onOpenVendors?.(name, vendorOpenerKey(name));
										return;
									}
									if (!open) {
										revealing.current = name;
									}
									setOpenVendors((state) => ({ ...state, [name]: !open }));
								}}
							>
								{/* The name starts with the visible text (CAT-05). */}
								<span>
									{triggerCopy.trigger}
									<span className={cx(noStyle, styles.visuallyHidden)}>
										{` ${triggerCopy.triggerSuffix}`}
									</span>
								</span>
								<span className={cx(noStyle, styles.vendorMeta)}>
									{triggerCopy.onCount}
									<span
										className={cx(noStyle, styles.chevron)}
										data-direction={chevronDirection}
									>
										<Chevron direction={chevronDirection} />
									</span>
								</span>
							</button>
						) : null}
						{vendorMode === 'accordion' && table ? (
							<div
								ref={(element) => {
									if (element) {
										panelRefs.current.set(name, element);
									} else {
										panelRefs.current.delete(name);
									}
								}}
								className={cx(noStyle, styles.disclosure)}
								id={tablePanelId}
								data-open={open}
								{...inertProps(!open)}
							>
								<div className={cx(noStyle, styles.disclosureInner)}>
									{table}
								</div>
							</div>
						) : null}
						{vendorMode === 'inline' ? table : null}
					</div>
				);
			})}
			{footer}
		</div>
	);
};
