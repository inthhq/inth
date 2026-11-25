/**
 * The Privacy Choices rows as markup only: the category group with its
 * vendor tables, and the rights row with its confirmation. Contract 1
 * feeds them from the kernel (`./create-prompt-panel.ts`); contract 2 from
 * the envelope (`./session-panel.ts`, through `envelopePanel`), so both
 * draw the same DOM, classes and test ids, as React's `CategoryGroupView`
 * and `RightsRowView` do.
 *
 * @internal
 */

import type { Theme } from '@inth/sdk/ui/theme';

import { resolveSlotBinding } from '../banner/theme-slots.model';
import { h, raw } from '../parts/vnode.model';
import type { VAttributes, VChild, VElement } from '../parts/vnode.model';
import type { PromptClassNames } from './prompt-class-names';

export const CHECK_PATH = '<path d="M20 6 9 17l-5-5"></path>';
export const CHEVRON_DOWN = '<path d="m6 9 6 6 6-6"></path>';
export const EXTERNAL_PATH =
	'<path d="M15 3h6v6M10 14 21 3M21 14v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5"></path>';

/** A stroked 24px icon, as the React rows draw them. */
export const icon = function icon(
	size: number,
	strokeWidth: string,
	paths: string
): VElement {
	return raw(
		'svg',
		{
			'aria-hidden': 'true',
			fill: 'none',
			height: String(size),
			stroke: 'currentColor',
			'stroke-linecap': 'round',
			'stroke-linejoin': 'round',
			'stroke-width': strokeWidth,
			viewBox: '0 0 24 24',
			width: String(size),
		},
		paths
	);
};

export const bool = (value: boolean): string => (value ? 'true' : 'false');
export const flag = (value: boolean): string | undefined =>
	value ? '' : undefined;

/** What every view reads besides its rows: the class maps, `noStyle` and the theme's slots. */
export interface ViewEnv {
	classNames: PromptClassNames;
	noStyle: boolean;
	theme: Theme | undefined;
}

/** Text a row shows, with `lang` and `dir` when it is in another language than the surface (§5.4). */
export interface RowText {
	text: string;
	lang?: string;
	dir?: 'ltr' | 'rtl';
}

const cls = (env: ViewEnv, ...names: (string | undefined)[]) =>
	env.noStyle ? undefined : names.filter(Boolean).join(' ') || undefined;

const langAttrs = (text: RowText | null | undefined): VAttributes => ({
	dir: text?.dir,
	lang: text?.lang,
});

/** Surfaces that render the rows, by their test-id prefix. */
export type RowsSurface = 'consent-banner' | 'consent-dialog';

/**
 * A `role="switch"` button named and described by its row (SR-06). Takes
 * the `toggle` theme slot, as the `ConsentWidget` switch does. `extra`
 * carries contract 2's control binding.
 */
export const choiceSwitch = function choiceSwitch(
	env: ViewEnv,
	checked: boolean,
	attrs: VAttributes,
	options: { small?: boolean; disabled?: boolean; extra?: VAttributes } = {}
): VElement {
	const slot = resolveSlotBinding(
		env.theme,
		'toggle',
		env.noStyle ? '' : (env.classNames.dialog.switch ?? '')
	);
	return h('button', {
		...attrs,
		'aria-checked': bool(checked),
		class: slot.class || undefined,
		'data-size': options.small ? 'small' : undefined,
		'data-state': checked ? 'checked' : 'unchecked',
		role: 'switch',
		style: slot.style,
		type: 'button',
		...(options.disabled ? { disabled: '' } : undefined),
		...options.extra,
	});
};

/** One vendor line of a category's table. */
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
	switchAttrs?: VAttributes;
}

/** One category row. */
export interface CategoryRowModel {
	/** Its key in element ids, test ids and `data-category`. */
	key: string;
	title: RowText;
	/** A note under the description (contract 2: why a row is locked). */
	description?: RowText | null;
	note?: RowText | null;
	/** Shows "Always on" instead of a switch. */
	alwaysOn: boolean;
	checked: boolean;
	disabled?: boolean;
	switchAttrs?: VAttributes;
	vendors: readonly VendorRowModel[];
}

/** The vendor table's words for one category. */
export interface VendorCopy {
	trigger: string;
	triggerSuffix: string;
	onCount: string;
	table: string;
	vendorColumn: string;
	purposeColumn: string;
	policyColumn: string;
	switchColumn: string;
	policyLink: (vendor: string) => string;
}

/** The group's words besides its rows'. */
export interface CategoryGroupCopy {
	alwaysOn: string;
	vendors: (input: {
		category: string;
		count: number;
		onCount: number;
		open: boolean;
	}) => VendorCopy;
}

/** What {@link categoryGroupView} draws. */
export interface CategoryGroupViewParams {
	rows: readonly CategoryRowModel[];
	idPrefix: string;
	testIdPrefix: RowsSurface;
	copy: CategoryGroupCopy;
	/** Which categories have their vendor table open. */
	isOpen: (category: string) => boolean;
	/** A row after the categories, such as the read-only advertising row. */
	footer?: VChild;
}

/** A category's vendors as a boxed table (CAT-09). */
const vendorTable = function vendorTable(
	env: ViewEnv,
	params: CategoryGroupViewParams,
	row: CategoryRowModel
): VElement {
	const { classNames } = env;
	const choices = classNames.dialog;
	const { idPrefix, testIdPrefix } = params;
	const category = row.key;
	const { vendors } = row;
	const copy = params.copy.vendors({
		category: row.title.text,
		count: vendors.length,
		onCount: 0,
		open: true,
	});
	return h(
		'div',
		{
			'aria-label': copy.table,
			class: cls(env, choices.vendorTable),
			'data-testid': `${testIdPrefix}-vendor-table-${category}`,
			role: 'table',
		},
		h(
			'div',
			{ class: cls(env, choices.vendorHead), role: 'row' },
			h('span', { role: 'columnheader' }, copy.vendorColumn),
			h('span', { role: 'columnheader' }, copy.purposeColumn),
			h(
				'span',
				{ role: 'columnheader' },
				h(
					'span',
					{ class: cls(env, choices.visuallyHidden) },
					copy.policyColumn
				)
			),
			h(
				'span',
				{ role: 'columnheader' },
				h(
					'span',
					{ class: cls(env, choices.visuallyHidden) },
					copy.switchColumn
				)
			)
		),
		vendors.map((vendor) => {
			const nameId = `${idPrefix}-vendor-${category}-${vendor.id}`;
			const purposeId = `${nameId}-purpose`;
			const pressable = vendor.toggleable && vendor.disabled !== true;
			return h(
				'div',
				{
					class: cls(env, choices.vendorRow),
					'data-row-toggle': pressable ? '' : undefined,
					role: 'row',
				},
				h(
					'span',
					{
						class: cls(env, choices.vendorName),
						id: nameId,
						role: 'cell',
						...langAttrs(vendor.name),
					},
					vendor.name.text
				),
				h(
					'span',
					{
						class: cls(env, choices.vendorPurpose),
						id: purposeId,
						lang: vendor.descriptionLang,
						role: 'cell',
						title: vendor.description,
					},
					vendor.description
				),
				h(
					'span',
					{ role: 'cell' },
					vendor.privacyPolicyUrl
						? h(
								'a',
								{
									'aria-label': copy.policyLink(vendor.name.text || vendor.id),
									class: cls(env, choices.vendorLink),
									href: vendor.privacyPolicyUrl,
									rel: 'noopener noreferrer',
									target: '_blank',
								},
								icon(13, '2', EXTERNAL_PATH)
							)
						: null
				),
				h(
					'span',
					{ role: 'cell' },
					vendor.toggleable
						? choiceSwitch(
								env,
								vendor.checked,
								{
									'aria-describedby': vendor.description
										? purposeId
										: undefined,
									'aria-labelledby': nameId,
									'data-testid': `${testIdPrefix}-vendor-switch-${category}-${vendor.id}`,
								},
								{
									disabled: vendor.disabled,
									extra: vendor.switchAttrs,
									small: true,
								}
							)
						: null
				)
			);
		})
	);
};

/**
 * The cookie categories as one bordered group (CAT-01, CAT-06): each row
 * its name and description inline and a switch named by both (SR-06), or
 * "Always on"; its vendors behind an accordion (CAT-09). Banner panels
 * always use accordions, never sheets (PERM-01).
 */
export const categoryGroupView = function categoryGroupView(
	env: ViewEnv,
	params: CategoryGroupViewParams
): VElement {
	const { classNames } = env;
	const choices = classNames.dialog;
	const { idPrefix, testIdPrefix, copy } = params;
	return h(
		'div',
		{
			class: cls(env, classNames.expand.group),
			'data-testid': `${testIdPrefix}-category-group`,
		},
		params.rows.map((row) => {
			const name = row.key;
			const nameId = `${idPrefix}-category-${name}`;
			const descriptionId = `${nameId}-description`;
			const noteId = `${nameId}-note`;
			const required = row.alwaysOn;
			const pressable = !required && row.disabled !== true;
			const listed = row.vendors;
			const vendorsOn = listed.filter((vendor) => vendor.checked).length;
			const open = params.isOpen(name);
			const tablePanelId = `${idPrefix}-vendors-${name}`;
			const triggerCopy = copy.vendors({
				category: row.title.text,
				count: listed.length,
				onCount: vendorsOn,
				open,
			});
			const describedBy =
				[row.description ? descriptionId : '', row.note ? noteId : '']
					.filter(Boolean)
					.join(' ') || undefined;
			return h(
				'div',
				{ class: cls(env, choices.category), 'data-category': name },
				h(
					'div',
					{
						class: cls(env, choices.categoryRow),
						'data-row-toggle': pressable ? '' : undefined,
					},
					h(
						'div',
						{ class: cls(env, choices.categoryText) },
						h(
							'span',
							{
								class: cls(env, choices.categoryName),
								id: nameId,
								...langAttrs(row.title),
							},
							row.title.text
						),
						row.description
							? h(
									'span',
									{
										class: cls(env, choices.categoryDescription),
										id: descriptionId,
										...langAttrs(row.description),
									},
									row.description.text
								)
							: null,
						row.note
							? h(
									'span',
									{
										class: cls(env, choices.categoryDescription),
										id: noteId,
										...langAttrs(row.note),
									},
									row.note.text
								)
							: null
					),
					required
						? h(
								'span',
								{ class: cls(env, choices.categoryState) },
								copy.alwaysOn
							)
						: choiceSwitch(
								env,
								row.checked,
								{
									'aria-describedby': describedBy,
									'aria-labelledby': nameId,
									'data-testid': `${testIdPrefix}-category-switch-${name}`,
								},
								{ disabled: row.disabled, extra: row.switchAttrs }
							)
				),
				listed.length > 0
					? h(
							'button',
							{
								'aria-controls': tablePanelId,
								'aria-expanded': bool(open),
								class: cls(env, choices.vendorTrigger),
								'data-opener': `vendors:${name}`,
								'data-testid': `${testIdPrefix}-vendor-trigger-${name}`,
								type: 'button',
							},
							// The name starts with the visible text (CAT-05).
							h(
								'span',
								{},
								triggerCopy.trigger,
								h(
									'span',
									{ class: cls(env, choices.visuallyHidden) },
									` ${triggerCopy.triggerSuffix}`
								)
							),
							h(
								'span',
								{ class: cls(env, choices.vendorMeta) },
								triggerCopy.onCount,
								h(
									'span',
									{
										class: cls(env, choices.chevron),
										// Banner panels open accordions downwards (PERM-01).
										'data-direction': 'down',
									},
									icon(14, '2', CHEVRON_DOWN)
								)
							)
						)
					: null,
				listed.length > 0
					? h(
							'div',
							{
								class: cls(env, choices.disclosure),
								'data-open': bool(open),
								id: tablePanelId,
								inert: flag(!open),
							},
							h(
								'div',
								{ class: cls(env, choices.disclosureInner) },
								vendorTable(env, params, row)
							)
						)
					: null
			);
		}),
		params.footer
	);
};

/** The rights row's test ids: the contract-1 sale row's, or one right's under contract 2. */
export interface RightsRowTestIds {
	row: string;
	protect: string;
	allow: string;
	confirm: string;
	confirmAllow: string;
	confirmCancel: string;
}

/** The test ids of the row for `right` on `surface` (`sale` for contract 1's sale row). */
export const rightsRowTestIds = (
	surface: RowsSurface,
	right: string
): RightsRowTestIds => ({
	allow: `${surface}-right-option-${right}-allow`,
	confirm: `${surface}-confirm`,
	confirmAllow: `${surface}-confirm-allow`,
	confirmCancel: `${surface}-confirm-cancel`,
	protect: `${surface}-right-option-${right}-protect`,
	row: `${surface}-rights-row-${right}`,
});

/** What {@link rightsRowView} draws. */
export interface RightsRowViewParams {
	/** Prefix for the row's element ids, one per layer (SR-05). */
	idPrefix: string;
	/** The right's key in element ids: `sale` for contract 1's row. */
	idKey: string;
	testIds: RightsRowTestIds;
	title: RowText;
	/** Under the title, or in the note box while locked. */
	description: RowText | null;
	/** Only the selected option can be chosen (GPC-03). */
	locked: boolean;
	selected: 'protect' | 'allow';
	/** The options group's accessible name. */
	groupLabel: string;
	protectLabel: string;
	allowLabel: string;
	confirm: {
		open: boolean;
		nudges: number;
		title: string;
		description?: string;
		cancel: string;
		allow: string;
	};
	/** Contract 2: binds the row to its right's control. */
	rowAttrs?: VAttributes;
}

/** A stock consent button with an explicit neutral stroke, as the confirmation uses. */
const neutralButton = function neutralButton(
	env: ViewEnv,
	label: string,
	attrs: VAttributes
): VElement {
	const slot = resolveSlotBinding(
		env.theme,
		'buttonSecondary',
		env.noStyle ? '' : (env.classNames.button.button ?? '')
	);
	return h(
		'button',
		{
			class: slot.class || undefined,
			'data-mode': env.noStyle ? undefined : 'stroke',
			'data-size': env.noStyle ? undefined : 'small',
			'data-variant': env.noStyle ? undefined : 'neutral',
			style: slot.style,
			type: 'button',
			...attrs,
		},
		label
	);
};

/**
 * The rights row (LAW-01, RIGHT-01..06): the title, a segmented control of
 * Opt out and Allow, and the confirmation that opting back in needs, in
 * place.
 */
export const rightsRowView = function rightsRowView(
	env: ViewEnv,
	params: RightsRowViewParams
): VElement {
	const choices = env.classNames.dialog;
	const { expand } = env.classNames;
	const { idPrefix, idKey, testIds, description, locked, selected, confirm } =
		params;
	const ids = {
		cancel: `${idPrefix}-${idKey}-confirm-cancel`,
		confirmDescription: `${idPrefix}-${idKey}-confirm-description`,
		confirmTitle: `${idPrefix}-${idKey}-confirm-title`,
		description: `${idPrefix}-${idKey}-description`,
		panel: `${idPrefix}-${idKey}-confirm`,
		title: `${idPrefix}-${idKey}-title`,
	};
	const binding = resolveSlotBinding(
		env.theme,
		'consentBannerRightsRow',
		env.noStyle ? '' : (choices.right ?? '')
	);
	const hasConfirmDescription =
		confirm.description !== undefined && confirm.description !== '';
	const options = ['protect', 'allow'] as const;
	return h(
		'section',
		{
			'aria-labelledby': ids.title,
			class: binding.class || undefined,
			'data-testid': testIds.row,
			style: binding.style,
			...params.rowAttrs,
		},
		h(
			'div',
			{},
			h(
				'h3',
				{
					class: cls(env, choices.rightTitle),
					id: ids.title,
					...langAttrs(params.title),
				},
				params.title.text
			),
			locked || !description
				? null
				: h(
						'p',
						{
							class: cls(env, choices.rightDescription),
							id: ids.description,
							...langAttrs(description),
						},
						description.text
					)
		),
		locked && description
			? h(
					'div',
					{
						class: cls(env, choices.note),
						id: ids.description,
						...langAttrs(description),
					},
					h('span', {}, description.text)
				)
			: null,
		h(
			'div',
			{
				'aria-describedby': description ? ids.description : undefined,
				'aria-label': params.groupLabel,
				class: cls(env, choices.segmented),
				'data-selected': selected === 'protect' ? '0' : '1',
				role: 'group',
			},
			h('span', {
				'aria-hidden': 'true',
				class: cls(env, choices.segmentedThumb),
			}),
			options.map((option) => {
				const pressed = selected === option;
				return h(
					'button',
					{
						// Under GPC only the unselected option is disabled (GPC-03).
						'aria-disabled': locked && !pressed ? 'true' : undefined,
						'aria-pressed': bool(pressed),
						class: cls(env, choices.segmentedOption),
						'data-right-option': option,
						'data-testid': testIds[option],
						type: 'button',
					},
					h(
						'span',
						{ 'aria-hidden': 'true', class: cls(env, choices.segmentedCheck) },
						icon(13, '2.5', CHECK_PATH)
					),
					option === 'protect' ? params.protectLabel : params.allowLabel
				);
			})
		),
		h(
			'div',
			{
				class: cls(env, expand.panel, choices.bleed),
				'data-open': bool(confirm.open),
				id: ids.panel,
				inert: flag(!confirm.open),
			},
			h(
				'div',
				{ class: cls(env, expand.inner) },
				h(
					'div',
					{
						'aria-describedby': hasConfirmDescription
							? ids.confirmDescription
							: undefined,
						'aria-labelledby': ids.confirmTitle,
						class: cls(env, choices.confirm),
						'data-nudged': bool(confirm.nudges > 0),
						'data-testid': testIds.confirm,
						role: 'group',
					},
					h(
						'p',
						{ class: cls(env, choices.confirmTitle), id: ids.confirmTitle },
						confirm.title
					),
					hasConfirmDescription
						? h(
								'p',
								{
									class: cls(env, choices.confirmDescription),
									id: ids.confirmDescription,
								},
								confirm.description
							)
						: null,
					h(
						'div',
						{ class: cls(env, choices.confirmActions) },
						neutralButton(env, confirm.cancel, {
							'data-testid': testIds.confirmCancel,
							id: ids.cancel,
						}),
						neutralButton(env, confirm.allow, {
							'data-testid': testIds.confirmAllow,
						})
					)
				)
			)
		)
	);
};

/**
 * After a render: focus and nudge the rights row's confirmation, as the
 * contract-1 row does (RIGHT-04, RIGHT-06). Returns the next memory.
 */
export const followConfirmation = function followConfirmation(
	root: HTMLElement,
	testIds: Pick<RightsRowTestIds, 'confirm' | 'confirmCancel' | 'allow'>,
	state: { open: boolean; nudges: number },
	memory: { wasOpen: boolean; nudges: number },
	reveal: (confirm: HTMLElement) => void
): { wasOpen: boolean; nudges: number } {
	const { open, nudges } = state;
	const confirm = root.querySelector<HTMLElement>(
		`[data-testid="${testIds.confirm}"]`
	);
	const cancel = root.querySelector<HTMLElement>(
		`[data-testid="${testIds.confirmCancel}"]`
	);
	// Focus follows the confirmation: Cancel when it opens (RIGHT-06), the
	// invoking Allow when it closes from inside it.
	if (open && !memory.wasOpen) {
		cancel?.focus({ preventScroll: true });
		if (confirm) {
			reveal(confirm);
		}
	} else if (
		!open &&
		memory.wasOpen &&
		confirm &&
		(confirm.contains(document.activeElement) ||
			document.activeElement === document.body)
	) {
		root
			.querySelector<HTMLElement>(`[data-testid="${testIds.allow}"]`)
			?.focus({ preventScroll: true });
	}
	// Replay the shake on every nudge; the red ring stays until it closes.
	if (confirm && nudges > 0 && nudges !== memory.nudges) {
		confirm.dataset.nudged = 'false';
		void confirm.offsetWidth;
		confirm.dataset.nudged = 'true';
		cancel?.focus({ preventScroll: true });
	}
	return { nudges, wasOpen: open };
};
