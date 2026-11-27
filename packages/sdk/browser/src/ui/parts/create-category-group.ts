/**
 * The cookie categories as one bordered group with inline descriptions
 * (CAT-01, CAT-06), each with its vendors (CAT-09), on a preference draft.
 * Shared by the banner's options and the dialog, as
 * `CategoryGroup` is in `@inth/react`.
 *
 * @packageDocumentation
 * @internal
 */

import type { VendorTableCopy } from '@inth/sdk-core';
import {
	revealDisclosure,
	scheduleReveal,
} from '@inth/sdk-ui/primitives/surface';

import { classes as styles } from '../../generated/ui/dialog';
import { classes as expandStyles } from '../../generated/ui/expand';
import type { BrowserSlotKey } from '../create-slot-applier';
import { chevron } from './chevron';
import { choiceSwitch } from './choice-switch';
import { cx, el, icon } from './el';
import type { PartProps } from './el';
import { isToggleClick } from './is-toggle-click';
import type { ViewEnv } from './view-env.model';

/** Surfaces that render the category group, by their test-id prefix. */
export type CategoryGroupSurface = 'consent-banner' | 'consent-dialog';

/**
 * How a category shows its vendors: an accordion row, a phone sheet, the
 * table inline (inside that sheet), or none.
 */
export type VendorMode = 'accordion' | 'sheet' | 'inline' | 'none';

/** The opener key for a category's vendor trigger, where focus returns (NEST-04). */
export const vendorOpenerKey = (category: string): string =>
	`vendors:${category}`;

/** Text a row shows, with `lang` and `dir` when it is in another language than the surface (§5.4). */
export interface RowText {
	text: string;
	lang?: string;
	dir?: string;
}

/** One vendor line of the category group's table. */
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
	/** Extra attributes for the switch (contract 2 binds it to its control). */
	switchAttrs?: PartProps;
	onToggle: (on: boolean) => void;
}

/** One category row of the category group. */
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
	switchAttrs?: PartProps;
	vendors: readonly VendorRowModel[];
	onToggle: (on: boolean) => void;
}

/** The words the group shows besides its rows'. */
export interface CategoryGroupCopy {
	alwaysOn: string;
	vendors: (input: {
		category: string;
		count: number;
		onCount: number;
		open: boolean;
	}) => Omit<VendorTableCopy, 'close'>;
}

/** What {@link createCategoryGroupView} renders each time. */
export interface CategoryGroupViewProps {
	rows: readonly CategoryRowModel[];
	idPrefix: string;
	testIdPrefix: CategoryGroupSurface;
	copy: CategoryGroupCopy;
	/** A row after the categories, such as the read-only advertising row. */
	footer?: HTMLElement | null;
	vendors?: VendorMode;
	/** Opens a category's vendor sheet, for `vendors: 'sheet'`. */
	onOpenVendors?: (category: string, opener: string) => void;
	/** Render again, after an accordion opened or closed. */
	rerender: () => void;
	slotKey?: BrowserSlotKey;
	vendorTableSlotKey?: BrowserSlotKey;
}

/** One mounted category group view: render, then run its effects. */
export interface CategoryGroupView {
	render: (env: ViewEnv, props: CategoryGroupViewProps) => HTMLElement;
	/**
	 * Reveal a vendor table that just opened, in `root`, unless the surface
	 * moved on by then (`isCurrent`).
	 */
	after: (params: {
		root: Document | ShadowRoot;
		isCurrent: () => boolean;
	}) => void;
	dispose: () => void;
}

const externalIcon = () =>
	icon(13, [
		'M15 3h6v6M10 14 21 3M21 14v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5',
	]);

/** `lang` and `dir` of a row's text, when it has them. */
const langAttrs = (text: RowText | null | undefined) => ({
	dir: text?.dir,
	lang: text?.lang,
});

interface VendorTableParams {
	env: ViewEnv;
	category: string;
	categoryTitle: string;
	idPrefix: string;
	vendors: readonly VendorRowModel[];
	copy: CategoryGroupCopy;
	testIdPrefix: CategoryGroupSurface;
	slotKey?: BrowserSlotKey;
}

/**
 * A category's vendors as a boxed table (CAT-09): one line each, the
 * purpose cut off with its full text on hover, a privacy policy link named
 * for the vendor (CAT-07), and a small switch that is never disabled
 * (CAT-03). ARIA table roles keep its table semantics over a CSS grid.
 */
const vendorTable = function vendorTable(
	params: VendorTableParams
): HTMLElement {
	const { env, category, idPrefix, vendors, testIdPrefix } = params;
	const { noStyle } = env;
	const copy = params.copy.vendors({
		category: params.categoryTitle,
		count: vendors.length,
		onCount: 0,
		open: true,
	});
	const table = el(
		'div',
		{
			'aria-label': copy.table,
			class: cx(noStyle, styles.vendorTable),
			'data-testid': `${testIdPrefix}-vendor-table-${category}`,
			role: 'table',
		},
		el(
			'div',
			{ class: cx(noStyle, styles.vendorHead), role: 'row' },
			el('span', { role: 'columnheader' }, copy.vendorColumn),
			el('span', { role: 'columnheader' }, copy.purposeColumn),
			el(
				'span',
				{ role: 'columnheader' },
				el(
					'span',
					{ class: cx(noStyle, styles.visuallyHidden) },
					copy.policyColumn
				)
			),
			el(
				'span',
				{ role: 'columnheader' },
				el(
					'span',
					{ class: cx(noStyle, styles.visuallyHidden) },
					copy.switchColumn
				)
			)
		),
		...vendors.map((vendor) => {
			const name = vendor.name.text;
			const nameId = `${idPrefix}-vendor-${category}-${vendor.id}`;
			const purposeId = `${nameId}-purpose`;
			const { toggleable, checked } = vendor;
			const pressable = toggleable && vendor.disabled !== true;
			const row = el(
				'div',
				{
					class: cx(noStyle, styles.vendorRow),
					'data-row-toggle': pressable ? '' : undefined,
					role: 'row',
				},
				el(
					'span',
					{
						class: cx(noStyle, styles.vendorName),
						id: nameId,
						role: 'cell',
						...langAttrs(vendor.name),
					},
					name
				),
				el(
					'span',
					{
						class: cx(noStyle, styles.vendorPurpose),
						id: purposeId,
						lang: vendor.descriptionLang,
						role: 'cell',
						title: vendor.description,
					},
					vendor.description
				),
				el(
					'span',
					{ role: 'cell' },
					vendor.privacyPolicyUrl
						? el(
								'a',
								{
									'aria-label': copy.policyLink(name),
									class: cx(noStyle, styles.vendorLink),
									href: vendor.privacyPolicyUrl,
									rel: 'noopener noreferrer',
									target: '_blank',
								},
								externalIcon()
							)
						: null
				),
				el(
					'span',
					{ role: 'cell' },
					toggleable
						? choiceSwitch({
								attrs: {
									'aria-describedby': vendor.description
										? purposeId
										: undefined,
									'aria-labelledby': nameId,
									'data-testid': `${testIdPrefix}-vendor-switch-${category}-${vendor.id}`,
									...vendor.switchAttrs,
									disabled: vendor.disabled === true,
								},
								checked,
								noStyle,
								onChange: (next) => vendor.onToggle(next),
								size: 'small',
								slot: env.ctx.slot,
							})
						: null
				)
			);
			row.onclick = (event) => {
				// The handler moves to the mounted row on a morph: read the row
				// from the event, since `row` may be a detached copy outside
				// the shadow root (CAT-10).
				if (
					pressable &&
					isToggleClick(event, (event.currentTarget as Element | null) ?? row)
				) {
					vendor.onToggle(!checked);
				}
			};
			return row;
		})
	);
	return params.slotKey ? env.ctx.slot(table, params.slotKey) : table;
};

/** A category's "View N vendors" row: an accordion trigger, or a sheet's opener. */
const vendorTrigger = function vendorTrigger(params: {
	category: string;
	copy: Omit<VendorTableCopy, 'close'>;
	mode: VendorMode;
	noStyle: boolean;
	onClick: () => void;
	open: boolean;
	panelId: string;
	testIdPrefix: CategoryGroupSurface;
}): HTMLElement {
	const { copy, mode, noStyle } = params;
	const accordion = mode === 'accordion';
	return el(
		'button',
		{
			'aria-controls': accordion ? params.panelId : undefined,
			'aria-expanded': accordion ? String(params.open) : undefined,
			'aria-haspopup': mode === 'sheet' ? 'dialog' : undefined,
			class: cx(noStyle, styles.vendorTrigger),
			'data-opener': vendorOpenerKey(params.category),
			'data-testid': `${params.testIdPrefix}-vendor-trigger-${params.category}`,
			on: { click: params.onClick },
			type: 'button',
		},
		// The name starts with the visible text (CAT-05).
		el(
			'span',
			{},
			copy.trigger,
			el(
				'span',
				{ class: cx(noStyle, styles.visuallyHidden) },
				` ${copy.triggerSuffix}`
			)
		),
		el(
			'span',
			{ class: cx(noStyle, styles.vendorMeta) },
			copy.onCount,
			// A sheet comes in from the end; an accordion opens downwards.
			el(
				'span',
				{
					class: cx(noStyle, styles.chevron),
					'data-direction': mode === 'sheet' ? 'end' : 'down',
				},
				chevron(mode === 'sheet' ? 'end' : 'down')
			)
		)
	);
};

/**
 * The category group's markup (CAT-01..10): one row per category, its name
 * and description inline and a switch named by both (SR-06), or "Always
 * on"; under it the vendor trigger and table. Contract 1 feeds it from the
 * kernel ({@link createCategoryGroup}); contract 2 from the envelope
 * (`envelopePanel`), so both draw the same DOM.
 */
// oxlint-disable-next-line max-lines-per-function -- The group and its vendor disclosures stay together.
export const createCategoryGroupView =
	function createCategoryGroupView(): CategoryGroupView {
		const openVendors = new Set<string>();
		let revealing: string | null = null;
		let cancelReveal: (() => void) | undefined;
		let lastIdPrefix = '';

		const render = function render(
			env: ViewEnv,
			props: CategoryGroupViewProps
		): HTMLElement {
			const { noStyle } = env;
			const {
				copy,
				idPrefix,
				testIdPrefix,
				vendors: vendorMode = 'accordion',
			} = props;
			lastIdPrefix = idPrefix;
			const group = el(
				'div',
				{
					class: cx(noStyle, expandStyles.group),
					'data-testid': `${testIdPrefix}-category-group`,
				},
				...props.rows.map((model) => {
					const name = model.key;
					const nameId = `${idPrefix}-category-${name}`;
					const descriptionId = `${nameId}-description`;
					const noteId = `${nameId}-note`;
					const required = model.alwaysOn;
					const { checked, description, note } = model;
					const pressable = !required && model.disabled !== true;
					const listed = vendorMode === 'none' ? [] : model.vendors;
					const vendorsOn = listed.filter((vendor) => vendor.checked).length;
					const open = openVendors.has(name);
					const tablePanelId = `${idPrefix}-vendors-${name}`;
					const triggerCopy = copy.vendors({
						category: model.titleText,
						count: listed.length,
						onCount: vendorsOn,
						open,
					});
					const describedBy =
						[description ? descriptionId : '', note ? noteId : '']
							.filter(Boolean)
							.join(' ') || undefined;
					const table =
						listed.length > 0
							? vendorTable({
									category: name,
									categoryTitle: model.titleText,
									copy,
									env,
									idPrefix,
									slotKey: props.vendorTableSlotKey,
									testIdPrefix,
									vendors: listed,
								})
							: null;
					const showTrigger =
						listed.length > 0 &&
						(vendorMode === 'accordion' || vendorMode === 'sheet');
					const row = el(
						'div',
						{
							class: cx(noStyle, styles.categoryRow),
							'data-row-toggle': pressable ? '' : undefined,
						},
						el(
							'div',
							{ class: cx(noStyle, styles.categoryText) },
							el(
								'span',
								{
									class: cx(noStyle, styles.categoryName),
									id: nameId,
									...langAttrs(model.title),
								},
								model.title.text
							),
							description
								? el(
										'span',
										{
											class: cx(noStyle, styles.categoryDescription),
											id: descriptionId,
											...langAttrs(description),
										},
										description.text
									)
								: null,
							note
								? el(
										'span',
										{
											class: cx(noStyle, styles.categoryDescription),
											id: noteId,
											...langAttrs(note),
										},
										note.text
									)
								: null
						),
						required
							? el(
									'span',
									{ class: cx(noStyle, styles.categoryState) },
									copy.alwaysOn
								)
							: choiceSwitch({
									attrs: {
										'aria-describedby': describedBy,
										'aria-labelledby': nameId,
										'data-testid': `${testIdPrefix}-category-switch-${name}`,
										...model.switchAttrs,
										disabled: model.disabled === true,
									},
									checked,
									noStyle,
									onChange: (next) => model.onToggle(next),
									slot: env.ctx.slot,
								})
					);
					row.onclick = (event) => {
						if (
							pressable &&
							isToggleClick(
								event,
								(event.currentTarget as Element | null) ?? row
							)
						) {
							model.onToggle(!checked);
						}
					};
					const trigger = showTrigger
						? vendorTrigger({
								category: name,
								copy: triggerCopy,
								mode: vendorMode,
								noStyle,
								onClick: () => {
									if (vendorMode === 'sheet') {
										props.onOpenVendors?.(name, vendorOpenerKey(name));
										return;
									}
									if (open) {
										openVendors.delete(name);
									} else {
										revealing = name;
										openVendors.add(name);
									}
									props.rerender();
								},
								open,
								panelId: tablePanelId,
								testIdPrefix,
							})
						: null;
					return el(
						'div',
						{ class: cx(noStyle, styles.category), 'data-category': name },
						row,
						trigger,
						vendorMode === 'accordion' && table
							? el(
									'div',
									{
										class: cx(noStyle, styles.disclosure),
										'data-open': open ? 'true' : 'false',
										id: tablePanelId,
										inert: !open,
									},
									el(
										'div',
										{ class: cx(noStyle, styles.disclosureInner) },
										table
									)
								)
							: null,
						vendorMode === 'inline' ? table : null
					);
				}),
				props.footer ?? null
			);
			return props.slotKey ? env.ctx.slot(group, props.slotKey) : group;
		};

		const after: CategoryGroupView['after'] = ({ root, isCurrent }) => {
			// Bring an opened vendor table into view without scrolling its trigger
			// out (LAY-05), unless the surface moved on (PERM-16).
			const category = revealing;
			if (!category || !openVendors.has(category)) {
				return;
			}
			revealing = null;
			cancelReveal?.();
			cancelReveal = scheduleReveal(
				() => {
					const trigger = root.querySelector(
						`[data-opener="${vendorOpenerKey(category)}"][aria-controls="${lastIdPrefix}-vendors-${category}"]`
					);
					const panel = root.querySelector(
						`[id="${lastIdPrefix}-vendors-${category}"]`
					);
					if (trigger && panel) {
						revealDisclosure(trigger, panel);
					}
				},
				{ isCurrent }
			);
		};

		return {
			after,
			dispose() {
				cancelReveal?.();
			},
			render,
		};
	};
