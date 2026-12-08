import type { ConsentComponentSlotKey } from '@inth/sdk/schema/config';
import {
	revealDisclosure,
	scheduleReveal,
} from '@inth/sdk/ui/primitives/surface';
import styles from '@inth/sdk/ui/styles/components/consent-dialog';
import expandStyles from '@inth/sdk/ui/styles/components/consent-expand';
import {
	isToggleClick,
	vendorOpenerKey,
} from '@inth/sdk/ui/utils/surface-parts';
import type { JSX } from '@solidjs/web';
import { createSignal, flush, For, onSettled, Show } from 'solid-js';
import type { Component } from 'solid-js';

import { useSlotProps } from '../../hooks/use-slot-props';
import { useTheme } from '../../hooks/use-theme';
import { ariaBoolean } from '../../primitives/dom-props';
import { useSessionRefs } from '../../session/element-refs';
import { GROUP_TEST_IDS } from './category-group.model';
import type {
	CategoryGroupCopy,
	CategoryRowModel,
	PartSurface,
	VendorMode,
} from './category-group.model';
import { ChoiceSwitch } from './choice-switch';
import { useSurfaceSession } from './use-surface-session';
import { VendorTable } from './vendor-table';

/** Props for {@link CategoryGroupView}. */
export interface CategoryGroupViewProps {
	rows: readonly CategoryRowModel[];
	/**
	 * Prefix for the rows' element ids, one per layer, so a switch's
	 * `aria-labelledby` never resolves into another layer.
	 */
	idPrefix: string;
	/** The surface it renders on, which prefixes its test ids. */
	testIdPrefix: PartSurface;
	copy: CategoryGroupCopy;
	/** A row after the categories, such as a read-only advertising row. */
	footer?: JSX.Element;
	/** Drop the stock classes. Defaults to the provider's `noStyle`. */
	noStyle?: boolean | undefined;
	/** How each category shows its vendors. Defaults to `accordion`. */
	vendors?: VendorMode | undefined;
	/** Opens a category's vendor sheet, for `vendors: 'sheet'`. */
	onOpenVendors?: ((category: string, opener: string) => void) | undefined;
	/** The `components` part that styles the group. */
	slotKey?: ConsentComponentSlotKey | undefined;
	/** The `components` part that styles each vendor table. */
	vendorTableSlotKey?: ConsentComponentSlotKey | undefined;
}

interface CategoryRowProps {
	row: CategoryRowModel;
	idPrefix: string;
	testIdPrefix: PartSurface;
	copy: CategoryGroupCopy;
	noStyle: boolean | undefined;
	vendors: VendorMode;
	onOpenVendors?: ((category: string, opener: string) => void) | undefined;
	vendorTableSlotKey?: ConsentComponentSlotKey | undefined;
}

const CategoryRow: Component<CategoryRowProps> = (props) => {
	const { session } = useSurfaceSession();
	const refs = useSessionRefs();
	const carrier = () =>
		props.row.carries && props.row.control !== undefined
			? (`objection:${props.row.control}` as const)
			: undefined;
	const bindSwitch = refs.carrier(carrier, () => props.row.control);
	const [open, setOpen] = createSignal(false);
	let trigger: HTMLButtonElement | undefined;
	let panel: HTMLDivElement | undefined;
	let cancelReveal: (() => void) | undefined;
	// A reveal still waiting for its frames scrolls nothing once the row is
	// gone.
	onSettled(() => () => cancelReveal?.());

	const name = () => props.row.key;
	const nameId = () => `${props.idPrefix}-category-${name()}`;
	const descriptionId = () => `${nameId()}-description`;
	const noteId = () => `${nameId()}-note`;
	const tablePanelId = () => `${props.idPrefix}-vendors-${name()}`;
	const pressable = () => !props.row.alwaysOn && props.row.disabled !== true;
	const listed = () => (props.vendors === 'none' ? [] : props.row.vendors);
	const triggerCopy = () =>
		props.copy.vendors({
			category: props.row.titleText,
			count: listed().length,
			onCount: listed().filter((vendor) => vendor.checked).length,
			open: open(),
		});
	const describedBy = () =>
		[
			props.row.description ? descriptionId() : '',
			props.row.note ? noteId() : '',
		]
			.filter(Boolean)
			.join(' ') || undefined;
	const showTrigger = () =>
		listed().length > 0 &&
		(props.vendors === 'accordion' || props.vendors === 'sheet');
	// A sheet comes in from the end; an accordion opens downwards.
	const chevron = () => (props.vendors === 'sheet' ? 'end' : 'down');
	const cx = (...names: (string | undefined)[]) =>
		props.noStyle ? undefined : names.filter(Boolean).join(' ') || undefined;

	const pressTrigger = (): void => {
		if (props.vendors === 'sheet') {
			props.onOpenVendors?.(name(), vendorOpenerKey(name()));
			return;
		}
		const opening = !open();
		setOpen(opening);
		if (!opening) {
			return;
		}
		// Bring the opened table into view without scrolling its trigger
		// out, unless the surface moved on.
		flush();
		cancelReveal?.();
		const { token } = session.getState();
		cancelReveal = scheduleReveal(
			() => {
				if (trigger && panel) {
					revealDisclosure(trigger, panel);
				}
			},
			{ isCurrent: () => session.isCurrent(token) }
		);
	};

	const table = () => (
		<VendorTable
			category={name()}
			categoryTitle={props.row.titleText}
			idPrefix={props.idPrefix}
			rows={listed()}
			copy={props.copy}
			surface={props.testIdPrefix}
			noStyle={props.noStyle}
			slotKey={props.vendorTableSlotKey}
		/>
	);

	return (
		<div
			class={cx(styles.category)}
			data-category={name()}
		>
			{/* A pointer shortcut like a label's; the switch stays the only keyboard and focus target. */}
			{/* oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions -- See above. */}
			<div
				class={cx(styles.categoryRow)}
				data-row-toggle={pressable() ? '' : undefined}
				onClick={(event) => {
					if (pressable() && isToggleClick(event, event.currentTarget)) {
						props.row.onToggle(!props.row.checked);
					}
				}}
			>
				<div class={cx(styles.categoryText)}>
					<span
						class={cx(styles.categoryName)}
						id={nameId()}
						lang={props.row.title.lang}
						dir={props.row.title.dir}
					>
						{props.row.title.text}
					</span>
					<Show when={props.row.description}>
						{(description) => (
							<span
								class={cx(styles.categoryDescription)}
								id={descriptionId()}
								lang={description().lang}
								dir={description().dir}
							>
								{description().text}
							</span>
						)}
					</Show>
					<Show when={props.row.note}>
						{(note) => (
							<span
								class={cx(styles.categoryDescription)}
								id={noteId()}
								lang={note().lang}
								dir={note().dir}
							>
								{note().text}
							</span>
						)}
					</Show>
				</div>
				<Show
					when={!props.row.alwaysOn}
					fallback={
						<span class={cx(styles.categoryState)}>{props.copy.alwaysOn}</span>
					}
				>
					<ChoiceSwitch
						ref={bindSwitch}
						data-inth-carrier={carrier()}
						data-inth-control={props.row.control}
						checked={props.row.checked}
						disabled={props.row.disabled}
						noStyle={props.noStyle}
						aria-labelledby={nameId()}
						aria-describedby={describedBy()}
						data-testid={
							GROUP_TEST_IDS[props.testIdPrefix].switchPrefix + name()
						}
						onCheckedChange={(next) => props.row.onToggle(next)}
					/>
				</Show>
			</div>
			<Show when={showTrigger()}>
				<button
					ref={(node) => {
						trigger = node;
					}}
					type="button"
					class={cx(styles.vendorTrigger)}
					aria-expanded={
						props.vendors === 'accordion' ? ariaBoolean(open()) : undefined
					}
					aria-controls={
						props.vendors === 'accordion' ? tablePanelId() : undefined
					}
					aria-haspopup={props.vendors === 'sheet' ? 'dialog' : undefined}
					data-opener={vendorOpenerKey(name())}
					data-testid={
						GROUP_TEST_IDS[props.testIdPrefix].vendorTriggerPrefix + name()
					}
					onClick={pressTrigger}
				>
					{/* The name starts with the visible text. */}
					<span>
						{triggerCopy().trigger}
						<span class={cx(styles.visuallyHidden)}>
							{` ${triggerCopy().triggerSuffix}`}
						</span>
					</span>
					<span class={cx(styles.vendorMeta)}>
						{triggerCopy().onCount}
						<span
							class={cx(styles.chevron)}
							data-direction={chevron()}
						>
							<svg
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
									d={chevron() === 'down' ? 'm6 9 6 6 6-6' : 'm9 6 6 6-6 6'}
								/>
							</svg>
						</span>
					</span>
				</button>
			</Show>
			<Show when={props.vendors === 'accordion' && listed().length > 0}>
				<div
					ref={(node) => {
						panel = node;
					}}
					class={cx(styles.disclosure)}
					id={tablePanelId()}
					data-open={String(open())}
					inert={!open()}
				>
					<div class={cx(styles.disclosureInner)}>{table()}</div>
				</div>
			</Show>
			<Show when={props.vendors === 'inline' && listed().length > 0}>
				{table()}
			</Show>
		</div>
	);
};

/**
 * The category group's markup: one row per category, its name and
 * description inline and a switch named by both, or "Always on"; under it
 * the vendor trigger and table. The session's category group feeds it from
 * the envelope (`envelopePanel`).
 *
 * It needs an `InthProvider` above it.
 *
 * @internal
 */
export const CategoryGroupView: Component<CategoryGroupViewProps> = (props) => {
	const theme = useTheme();
	const noStyle = () => props.noStyle ?? theme().noStyle;
	const group = useSlotProps(
		() => props.slotKey,
		() => ({ baseClass: expandStyles.group, noStyle: noStyle() })
	);

	return (
		<div
			{...group()}
			data-testid={GROUP_TEST_IDS[props.testIdPrefix].group}
		>
			<For
				each={props.rows}
				keyed={(row) => row.key}
			>
				{(row) => (
					<CategoryRow
						row={row()}
						idPrefix={props.idPrefix}
						testIdPrefix={props.testIdPrefix}
						copy={props.copy}
						noStyle={noStyle()}
						vendors={props.vendors ?? 'accordion'}
						onOpenVendors={props.onOpenVendors}
						vendorTableSlotKey={props.vendorTableSlotKey}
					/>
				)}
			</For>
			{props.footer}
		</div>
	);
};
