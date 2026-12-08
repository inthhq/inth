/**
 * The parts the Privacy Choices prompt and dialog render from the envelope
 * controller: the category group and the rights rows, drawn by
 * `CategoryGroupView` and `RightsRowView` from `envelopePanel`, so they
 * carry React's DOM, classes and test ids.
 */
import type { RightOption } from '@inth/sdk/engine';
import type { ConsentComponentSlotKey } from '@inth/sdk/schema/config';
import styles from '@inth/sdk/ui/styles/components/consent-dialog';
import type { SurfaceSource } from '@inth/sdk/ui/utils/envelope-controller';
import {
	envelopePanel,
	pressPanelRight,
} from '@inth/sdk/ui/utils/envelope-primitives';
import type {
	PanelRight,
	PanelText,
} from '@inth/sdk/ui/utils/envelope-primitives';
import { createMemo, For, Show } from 'solid-js';
import type { Component } from 'solid-js';

import { CategoryGroupView } from '../components/parts/category-group-view';
import {
	GROUP_TEST_IDS,
	rightsRowTestIds,
} from '../components/parts/category-group.model';
import type {
	CategoryGroupCopy,
	CategoryRowModel,
	PartSurface,
	RowText,
	VendorMode,
} from '../components/parts/category-group.model';
import { RightsRowView } from '../components/parts/rights-row-view';
import { useSurfaceSession } from '../components/parts/use-surface-session';
import { useSessionSurface } from '../hooks';
import { useTheme } from '../hooks/use-theme';

const rowText = function rowText(text: PanelText | null): RowText | null {
	return text ? { dir: text.dir, lang: text.lang, text: text.text } : null;
};

/** Props for {@link SessionCategoryGroup}. */
export interface SessionCategoryGroupProps {
	/** The surface whose test ids and look the group takes. */
	surface: PartSurface;
	/** Prefix for element ids inside the group. */
	idPrefix: string;
	/** Records under this source; settings record `dialog`. */
	source?: SurfaceSource;
	/** Drop the stock classes. Defaults to the provider's `noStyle`. */
	noStyle?: boolean;
	/**
	 * Show the note core's refusal of a stale view leaves (`staleNote`)
	 * above the group.
	 */
	stale?: boolean;
	/**
	 * `settings` (default): the always-on row, purpose rows with their
	 * vendor tables, then objection rows. `first-layer`: the banner's own
	 * objection switches.
	 */
	rows?: 'settings' | 'first-layer';
	/** How each category shows its vendors. Defaults to `accordion`. */
	vendors?: VendorMode;
	/** Show only this category (its `PanelCategory.key`), as a vendor sheet does. */
	only?: string;
	/** Opens a category's vendor sheet, for `vendors: 'sheet'`. */
	onOpenVendors?: (category: string, opener: string) => void;
	/** The `components` part that styles the group. */
	slotKey?: ConsentComponentSlotKey;
	/** The `components` part that styles each vendor table. */
	vendorTableSlotKey?: ConsentComponentSlotKey;
}

/**
 * The envelope's settings rows as the Privacy Choices category group: the
 * always-on row, each purpose switch with its operation, separate and step
 * switches in its vendor table, then the objection switches. Edits stage
 * in the controller's draft until Save; objection and step switches press
 * at once. A first-layer objection delivers its objection route once
 * visible. With `rows="first-layer"`, only the banner's own objection
 * switches.
 *
 * It needs an `InthProvider` above it.
 *
 * @example
 * ```tsx
 * <SessionCategoryGroup surface="consent-dialog" idPrefix={id} stale />
 * ```
 */
export const SessionCategoryGroup: Component<SessionCategoryGroupProps> = (
	props
) => {
	const surface = useSessionSurface();
	const theme = useTheme();
	const noStyle = () => props.noStyle ?? theme().noStyle;
	const group = createMemo(() => {
		const current = surface();
		if (!current) {
			return null;
		}
		const panel = envelopePanel(
			current,
			props.surface === 'consent-banner' ? 'banner' : 'dialog'
		);
		const actions = props.source
			? current.actions.as(props.source)
			: current.actions;
		const listed =
			props.rows === 'first-layer'
				? panel.firstLayerObjections
				: panel.categories;
		const shown =
			props.only === undefined
				? listed
				: listed.filter((category) => category.key === props.only);
		// A first-layer objection presses on the banner's own view.
		const firstLayer = new Set(
			panel.firstLayerObjections.flatMap((category) =>
				category.control ? [category.control.id] : []
			)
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
			return {
				alwaysOn: category.alwaysOn,
				carries: id !== undefined && firstLayer.has(id),
				checked: category.checked,
				control: id,
				description: rowText(category.description),
				disabled: category.disabled,
				key: category.key,
				note: rowText(category.note),
				onToggle: (on) => {
					if (id !== undefined) {
						toggle(id, on);
					}
				},
				title: rowText(category.title) ?? { text: '' },
				titleText: category.title.text,
				vendors: category.vendors.map((vendor) => ({
					checked: vendor.checked,
					control: vendor.control.id,
					description: vendor.purpose?.text,
					descriptionLang: vendor.purpose?.lang,
					disabled: vendor.disabled,
					id: vendor.key,
					name: rowText(vendor.name) ?? { text: '' },
					onToggle: (on) => toggle(vendor.control.id, on),
					privacyPolicyUrl: vendor.policyUrl,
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

	return (
		<Show when={group()}>
			{(current) => (
				<>
					<Show when={current().note}>
						<output
							class={noStyle() ? undefined : styles.note}
							data-testid={GROUP_TEST_IDS[props.surface].stale}
						>
							{current().note}
						</output>
					</Show>
					<Show when={current().rows.length > 0}>
						<CategoryGroupView
							rows={current().rows}
							idPrefix={props.idPrefix}
							testIdPrefix={props.surface}
							copy={current().copy}
							noStyle={props.noStyle}
							vendors={props.vendors}
							onOpenVendors={props.onOpenVendors}
							slotKey={props.slotKey}
							vendorTableSlotKey={props.vendorTableSlotKey}
						/>
					</Show>
				</>
			)}
		</Show>
	);
};

/** Props for {@link SessionRightsRows}. */
export interface SessionRightsRowsProps {
	/** The surface whose test ids and look the rows take. */
	surface: PartSurface;
	/** Prefix for element ids inside the rows. */
	idPrefix: string;
	/** Records under this source; settings record `dialog`. */
	source?: SurfaceSource;
	/** Drop the stock classes. Defaults to the provider's `noStyle`. */
	noStyle?: boolean;
	/** The `components` part that styles each row. */
	slotKey?: ConsentComponentSlotKey;
	/** Called once a press recorded, for the dialog's "Saved" cue. */
	onRecorded?: () => void;
}

/**
 * The envelope's right links as Privacy Choices rights rows: Opt out
 * exercises the right at once; Allow on an exercised right asks for the
 * two-step lift, whose confirmation opens in the row. Pressing Allow again
 * while it is open nudges it, and each recorded choice is announced.
 *
 * It needs an `InthProvider` above it.
 *
 * @example
 * ```tsx
 * <SessionRightsRows surface="consent-dialog" idPrefix={id} />
 * ```
 */
export const SessionRightsRows: Component<SessionRightsRowsProps> = (props) => {
	const surface = useSessionSurface();
	const theme = useTheme();
	const { session: layer } = useSurfaceSession();
	const noStyle = () => props.noStyle ?? theme().noStyle;
	const panel = createMemo(() => {
		const current = surface();
		return current
			? envelopePanel(
					current,
					props.surface === 'consent-banner' ? 'banner' : 'dialog'
				)
			: null;
	});

	/** Say what was recorded, and show the dialog's "Saved" cue. */
	const recorded = (): void => {
		const current = surface();
		if (current) {
			layer.announce(current.slots['announce.saved']);
		}
		props.onRecorded?.();
	};

	const press = async (right: PanelRight, option: RightOption) => {
		const current = surface();
		const copy = panel()?.copy;
		if (!(current && copy)) {
			return;
		}
		const actions = props.source
			? current.actions.as(props.source)
			: current.actions;
		const asked = right.confirming;
		const pressed = pressPanelRight(actions, right, option);
		if (pressed.outcome === 'cancel') {
			// Opt out with the question open: it stays opted out.
			current.controller.cancelOptBackIn();
			return;
		}
		if (pressed.outcome === 'confirm' && asked) {
			// Asked again with the question open: say it again.
			layer.announce(copy.confirmTitle);
		}
		// Say "saved" once core has recorded the opt-out, never for a press
		// it refused.
		if (pressed.recorded && (await pressed.recorded)) {
			recorded();
		}
	};

	const confirmAllow = async () => {
		const result = await surface()?.controller.confirmOptBackIn(
			props.source ?? 'dialog'
		);
		if (result?.ok) {
			recorded();
		}
	};

	return (
		<Show when={panel()}>
			{(shown) => (
				<For
					each={shown().rights}
					keyed={(right) => `${right.control.id}:${right.key}`}
				>
					{(right) => (
						<RightsRowView
							idPrefix={props.idPrefix}
							idKey={`right-${right().key}`.replace(/[^\w-]/gu, '-')}
							testIds={rightsRowTestIds(props.surface, right().key)}
							title={rowText(right().title) ?? { text: '' }}
							description={
								rowText(right().note) ??
								rowText(right().description) ??
								(right().selected === 'protect'
									? { text: surface()?.exercisedText ?? '' }
									: null)
							}
							locked={right().locked}
							selected={right().selected}
							groupLabel={right().title.text}
							protectLabel={shown().copy.protect}
							allowLabel={shown().copy.allow}
							confirm={{
								allow: shown().copy.confirmAllow,
								cancel: shown().copy.confirmCancel,
								description: shown().copy.confirmDescription,
								nudges: right().nudges,
								onAllow: confirmAllow,
								onCancel: () => surface()?.controller.cancelOptBackIn(),
								open: right().confirming,
								title: shown().copy.confirmTitle,
							}}
							onPress={(option) => press(right(), option)}
							// Each row binds its own element: the rows of a multi-right
							// control bind the same control.
							control={right().control.id}
							slotKey={props.slotKey}
							noStyle={noStyle()}
						/>
					)}
				</For>
			)}
		</Show>
	);
};
