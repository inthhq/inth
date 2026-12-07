/**
 * The options a contract-2 prompt shows in place: contract 1's rights rows
 * and category group (`./privacy-choices-views.ts`) drawn from the
 * envelope (`envelopePanel`), so a contract-2 banner has contract 1's DOM,
 * classes and test ids, as React's `SessionRightsRows` and
 * `SessionCategoryGroup` draw them. Every word is the pack's.
 *
 * @internal
 */

import type { SurfaceState } from '@inth/sdk/ui/utils/envelope-controller';
import { envelopePanel } from '@inth/sdk/ui/utils/envelope-primitives';
import type {
	EnvelopePanel,
	PanelCategory,
	PanelRight,
	PanelText,
} from '@inth/sdk/ui/utils/envelope-primitives';

import { h } from '../parts/vnode.model';
import type { VChild } from '../parts/vnode.model';
import {
	categoryGroupView,
	rightsRowTestIds,
	rightsRowView,
} from './privacy-choices-views';
import type {
	CategoryRowModel,
	RightsRowTestIds,
	RowText,
	ViewEnv,
} from './privacy-choices-views';

/** The banner's options, from the envelope. */
export const SESSION_PANEL_SURFACE = 'consent-banner';

const rowText = (text: PanelText | null): RowText | null =>
	text ? { dir: text.dir, lang: text.lang, text: text.text } : null;

/** A right's key in element ids, as React's `idKey`. */
const idKeyOf = (right: PanelRight): string =>
	`right-${right.key}`.replaceAll(/[^\w-]/gu, '-');

/** The test ids of a right's row on the banner. */
export const sessionRightTestIds = (right: PanelRight): RightsRowTestIds =>
	rightsRowTestIds(SESSION_PANEL_SURFACE, right.key);

/** The banner's panel inputs for `state`. */
export const sessionPanelOf = (
	state: SurfaceState,
	surface: 'banner' | 'dialog' = 'banner'
): EnvelopePanel => envelopePanel(state, surface);

/** Whether `control` is one of the banner's first-layer objections, which press on its own view. */
export const isFirstLayerObjection = (
	panel: EnvelopePanel,
	control: string
): boolean => panel.firstLayerObjections.some((c) => c.control?.id === control);

const categoryRow = function categoryRow(
	panel: EnvelopePanel,
	category: PanelCategory
): CategoryRowModel {
	const id = category.control?.id;
	const carries = id !== undefined && isFirstLayerObjection(panel, id);
	return {
		alwaysOn: category.alwaysOn,
		checked: category.checked,
		description: rowText(category.description),
		disabled: category.disabled,
		key: category.key,
		note: rowText(category.note),
		switchAttrs:
			id === undefined
				? undefined
				: {
						'data-inth-carrier': carries ? `objection:${id}` : undefined,
						'data-inth-control': id,
					},
		title: rowText(category.title) ?? { text: '' },
		vendors: category.vendors.map((vendor) => ({
			checked: vendor.checked,
			description: vendor.purpose?.text,
			descriptionLang: vendor.purpose?.lang,
			disabled: vendor.disabled,
			id: vendor.key,
			name: rowText(vendor.name) ?? { text: '' },
			privacyPolicyUrl: vendor.policyUrl,
			switchAttrs: { 'data-inth-control': vendor.control.id },
			toggleable: true,
		})),
	};
};

/** What {@link renderSessionPanel} draws. */
export interface SessionPanelParams {
	/** Prefix for the rows' element ids (SR-05). */
	idPrefix: string;
	/** Which categories have their vendor table open. */
	isOpen: (category: string) => boolean;
	/** `'dialog'` when reopened as settings, `'banner'` when expanded from first layer. */
	source?: 'banner' | 'dialog';
}

/**
 * The rights rows, then the stale note and the category group with its
 * vendor tables, as React's prompt renders them in its options.
 */
export const renderSessionPanel = function renderSessionPanel(
	env: ViewEnv,
	state: SurfaceState,
	params: SessionPanelParams
): VChild[] {
	const panel = sessionPanelOf(state, params.source ?? 'banner');
	const { copy } = panel;
	const rights = panel.rights.map((right) =>
		rightsRowView(env, {
			allowLabel: copy.allow,
			confirm: {
				allow: copy.confirmAllow,
				cancel: copy.confirmCancel,
				description: copy.confirmDescription,
				nudges: right.nudges,
				open: right.confirming,
				title: copy.confirmTitle,
			},
			description:
				rowText(right.note) ??
				rowText(right.description) ??
				(right.selected === 'protect' ? { text: state.exercisedText } : null),
			groupLabel: right.title.text,
			idKey: idKeyOf(right),
			idPrefix: params.idPrefix,
			locked: right.locked,
			protectLabel: copy.protect,
			rowAttrs: { 'data-inth-control': right.control.id },
			selected: right.selected,
			testIds: sessionRightTestIds(right),
			title: rowText(right.title) ?? { text: '' },
		})
	);
	const note = state.staleNote
		? h(
				'output',
				{
					class: env.noStyle ? undefined : env.classNames.dialog.note,
					'data-testid': 'consent-banner-stale',
				},
				state.staleNote
			)
		: null;
	const rows = panel.categories.map((category) => categoryRow(panel, category));
	const group =
		rows.length > 0
			? categoryGroupView(env, {
					copy: { alwaysOn: copy.alwaysOn, vendors: copy.vendors },
					idPrefix: params.idPrefix,
					isOpen: params.isOpen,
					rows,
					testIdPrefix: SESSION_PANEL_SURFACE,
				})
			: null;
	return [...rights, note, group];
};
