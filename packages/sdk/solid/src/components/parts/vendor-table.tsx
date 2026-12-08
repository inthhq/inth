/* oxlint-disable jsx-a11y/prefer-tag-over-role -- The vendor table lays out as a CSS grid of 40px lines; ARIA table roles keep its table semantics, which some engines drop from a <table> restyled as a grid. */
import type { ConsentComponentSlotKey } from '@inth/sdk/schema/config';
import styles from '@inth/sdk/ui/styles/components/consent-dialog';
import { isToggleClick } from '@inth/sdk/ui/utils/surface-parts';
import { For, Show } from 'solid-js';
import type { Component } from 'solid-js';

import { useSlotProps } from '../../hooks/use-slot-props';
import { useSessionRefs } from '../../session/element-refs';
import { GROUP_TEST_IDS } from './category-group.model';
import type {
	CategoryGroupCopy,
	PartSurface,
	VendorRowModel,
} from './category-group.model';
import { ChoiceSwitch } from './choice-switch';

/** Props for {@link VendorTable}. */
export interface VendorTableProps {
	/** The category's key, in element and test ids. */
	category: string;
	/** The category's title, for the table's words. */
	categoryTitle: string;
	/** Prefix for element ids inside the table. */
	idPrefix: string;
	rows: readonly VendorRowModel[];
	copy: CategoryGroupCopy;
	/** The surface it renders on, which prefixes its test ids. */
	surface: PartSurface;
	/** Drop the stock classes. */
	noStyle?: boolean | undefined;
	/** The `components` part that styles the table. */
	slotKey?: ConsentComponentSlotKey | undefined;
}

interface VendorRowProps {
	vendor: VendorRowModel;
	category: string;
	idPrefix: string;
	surface: PartSurface;
	noStyle?: boolean | undefined;
	policyLink: (vendor: string) => string;
}

const VendorRow: Component<VendorRowProps> = (props) => {
	const refs = useSessionRefs();
	const bindSwitch = refs.bind(() => props.vendor.control);
	const nameId = () =>
		`${props.idPrefix}-vendor-${props.category}-${props.vendor.id}`;
	const purposeId = () => `${nameId()}-purpose`;
	const pressable = () =>
		props.vendor.toggleable && props.vendor.disabled !== true;
	const cx = (name: string | undefined) => (props.noStyle ? undefined : name);

	return (
		// A pointer shortcut like a label's; the switch stays the only
		// keyboard and focus target.
		// oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions -- See above.
		<div
			class={cx(styles.vendorRow)}
			role="row"
			data-row-toggle={pressable() ? '' : undefined}
			onClick={(event) => {
				if (pressable() && isToggleClick(event, event.currentTarget)) {
					props.vendor.onToggle(!props.vendor.checked);
				}
			}}
		>
			<span
				class={cx(styles.vendorName)}
				role="cell"
				id={nameId()}
				lang={props.vendor.name.lang}
				dir={props.vendor.name.dir}
			>
				{props.vendor.name.text}
			</span>
			<span
				class={cx(styles.vendorPurpose)}
				role="cell"
				id={purposeId()}
				title={props.vendor.description}
				lang={props.vendor.descriptionLang}
			>
				{props.vendor.description}
			</span>
			<span role="cell">
				<Show when={props.vendor.privacyPolicyUrl}>
					<a
						class={cx(styles.vendorLink)}
						href={props.vendor.privacyPolicyUrl}
						target="_blank"
						rel="noopener noreferrer"
						aria-label={props.policyLink(props.vendor.name.text)}
					>
						<svg
							width="13"
							height="13"
							viewBox="0 0 24 24"
							fill="none"
							stroke="currentColor"
							stroke-width="2"
							stroke-linecap="round"
							stroke-linejoin="round"
							aria-hidden="true"
						>
							<path d="M15 3h6v6M10 14 21 3M21 14v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5" />
						</svg>
					</a>
				</Show>
			</span>
			<span role="cell">
				<Show when={props.vendor.toggleable}>
					<ChoiceSwitch
						ref={bindSwitch}
						data-inth-control={props.vendor.control}
						checked={props.vendor.checked}
						disabled={props.vendor.disabled}
						size="small"
						noStyle={props.noStyle}
						aria-labelledby={nameId()}
						aria-describedby={
							props.vendor.description ? purposeId() : undefined
						}
						data-testid={`${GROUP_TEST_IDS[props.surface].vendorSwitchPrefix}${props.category}-${props.vendor.id}`}
						onCheckedChange={(next) => props.vendor.onToggle(next)}
					/>
				</Show>
			</span>
		</div>
	);
};

/**
 * A category's vendors as a boxed table: one 40px line each, the purpose
 * cut off with its full text on hover, a privacy policy link named for the
 * vendor, and a small switch that is never disabled for a vendor. Each
 * switch binds to its envelope control, and a guardian step shows a switch
 * that cannot change.
 *
 * The table lays out as a CSS grid; ARIA table roles keep its table
 * semantics, which some engines drop from a `<table>` restyled as a grid.
 *
 * @internal
 */
export const VendorTable: Component<VendorTableProps> = (props) => {
	const copy = () =>
		props.copy.vendors({
			category: props.categoryTitle,
			count: props.rows.length,
			onCount: 0,
			open: true,
		});
	const table = useSlotProps(
		() => props.slotKey,
		() => ({ baseClass: styles.vendorTable, noStyle: props.noStyle })
	);
	const cx = (name: string | undefined) => (props.noStyle ? undefined : name);

	return (
		<div
			{...table()}
			role="table"
			aria-label={copy().table}
			data-testid={
				GROUP_TEST_IDS[props.surface].vendorTablePrefix + props.category
			}
		>
			<div
				class={cx(styles.vendorHead)}
				role="row"
			>
				<span role="columnheader">{copy().vendorColumn}</span>
				<span role="columnheader">{copy().purposeColumn}</span>
				<span role="columnheader">
					<span class={cx(styles.visuallyHidden)}>{copy().policyColumn}</span>
				</span>
				<span role="columnheader">
					<span class={cx(styles.visuallyHidden)}>{copy().switchColumn}</span>
				</span>
			</div>
			<For
				each={props.rows}
				keyed={(vendor) => vendor.id}
			>
				{(vendor) => (
					<VendorRow
						vendor={vendor()}
						category={props.category}
						idPrefix={props.idPrefix}
						surface={props.surface}
						noStyle={props.noStyle}
						policyLink={(name) => copy().policyLink(name)}
					/>
				)}
			</For>
		</div>
	);
};
