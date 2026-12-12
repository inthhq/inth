import {
	countIABPartners,
	isLegitimateInterestAllowed,
} from '@inth/sdk/iab/headless';
import type {
	HeadlessIABDisplayRow,
	HeadlessIABDisplayStackRow,
} from '@inth/sdk/iab/headless';
import iabStyles from '@inth/sdk/ui/styles/components/iab-surface';
import { createSignal, For, Show } from 'solid-js';
import type { Component } from 'solid-js';

import { ariaBoolean } from '../../primitives/dom-props';
import { useIABPanel } from './iab-panel-context';
import { ChevronIcon, IABSwitch } from './iab-parts';
import { IABPurposeItem, togglePurposeAndVendors } from './iab-purpose-item';

const usesLegitimateInterest = (row: HeadlessIABDisplayRow): boolean =>
	row.vendors.some((vendor) => vendor.usesLegitimateInterest);

/**
 * A purpose row with its consent and objection switches bound to the CMP.
 *
 * @internal
 */
export const IABConsentPurposeItem: Component<{
	row: HeadlessIABDisplayRow;
}> = (props) => {
	const panel = useIABPanel();
	return (
		<IABPurposeItem
			row={props.row}
			checked={panel.state()?.purposeConsents[props.row.id] ?? false}
			hasLegitimateInterest={usesLegitimateInterest(props.row)}
			legitimateInterestAllowed={isLegitimateInterestAllowed(
				panel.state(),
				'purpose',
				props.row.id
			)}
			onToggleConsent={(next) =>
				togglePurposeAndVendors(panel, props.row, next)
			}
			onToggleLegitimateInterest={
				usesLegitimateInterest(props.row)
					? (next) => panel.controls.setPurposeObjection(props.row.id, !next)
					: undefined
			}
		/>
	);
};

/**
 * One stack of the IAB preference centre: a switch over the purposes some
 * vendor processes on consent, folding open to those purposes as rows of
 * their own. A purpose on legitimate interest only keeps its own objection
 * switch.
 *
 * It needs an `IABFoldingPanel` above it.
 *
 * @internal
 */
export const IABStackItem: Component<{ stack: HeadlessIABDisplayStackRow }> = (
	props
) => {
	const panel = useIABPanel();
	const [open, setOpen] = createSignal(false);
	const consentPurposes = () =>
		props.stack.purposes.filter((purpose) => purpose.hasConsentBasis);
	const allEnabled = () => {
		const purposes = consentPurposes();
		const consents = panel.state()?.purposeConsents;
		return (
			purposes.length > 0 &&
			purposes.every((purpose) => consents?.[purpose.id] ?? false)
		);
	};
	const summary = () => {
		const partnerCount = countIABPartners(props.stack.purposes);
		const { vendorList } = panel.copy().preferenceCenter;
		const label =
			partnerCount === 1
				? vendorList.partnerSingular
				: vendorList.partnerPlural;
		const purposes = vendorList.purposeCount.replace(
			'{count}',
			String(props.stack.purposes.length)
		);
		return `${purposes} · ${partnerCount} ${label}`;
	};

	return (
		<div
			{...panel.slot('iab-stack-item.root', iabStyles.row)}
			data-testid={props.stack.testId}
		>
			<div {...panel.slot('iab-stack-item.header', iabStyles.rowMain)}>
				<button
					{...panel.slot('iab-stack-item.trigger', iabStyles.rowTrigger)}
					aria-expanded={ariaBoolean(open())}
					onClick={() => setOpen((value) => !value)}
					type="button"
				>
					<ChevronIcon
						class={panel.cls(iabStyles.chevron)}
						open={open()}
					/>
					<span class={panel.cls(iabStyles.rowMeta)}>
						<span class={panel.cls(iabStyles.rowTitle)}>
							{props.stack.name}
						</span>
						<span class={panel.cls(iabStyles.rowSub)}>{summary()}</span>
					</span>
				</button>
				<Show when={consentPurposes().length > 0}>
					<IABSwitch
						label={props.stack.name}
						checked={allEnabled()}
						onChange={(next) => {
							for (const purpose of consentPurposes()) {
								togglePurposeAndVendors(panel, purpose, next);
							}
						}}
					/>
				</Show>
			</div>

			<div
				class={panel.cls(iabStyles.details)}
				data-open={ariaBoolean(open())}
				inert={!open()}
			>
				<div class={panel.cls(iabStyles.detailsInner)}>
					<div class={panel.cls(iabStyles.detailsBody)}>
						<Show when={props.stack.description}>
							<p class={panel.cls(iabStyles.detailsCopy)}>
								{props.stack.description}
							</p>
						</Show>
						<div
							{...panel.slot('iab-stack-item.content', iabStyles.nestedList)}
						>
							<For
								each={props.stack.purposes}
								keyed={(purpose) => purpose.testId}
							>
								{(purpose) => <IABConsentPurposeItem row={purpose()} />}
							</For>
						</div>
					</div>
				</div>
			</div>
		</div>
	);
};
