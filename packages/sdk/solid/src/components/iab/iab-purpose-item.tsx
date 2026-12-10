import type { AdTechProvider } from '@inth/sdk/engine';
import {
	countIABPartners,
	isLegitimateInterestAllowed,
} from '@inth/sdk/iab/headless';
import type {
	HeadlessIABDisplayRow,
	HeadlessIABProcessedVendor,
} from '@inth/sdk/iab/headless';
import iabStyles from '@inth/sdk/ui/styles/components/iab-surface';
import { createSignal, For, Show } from 'solid-js';
import type { Component } from 'solid-js';

import { ariaBoolean } from '../../primitives/dom-props';
import { useIABPanel } from './iab-panel-context';
import { ChevronIcon, IABSwitch } from './iab-parts';

const EMPTY_AD_TECH_PROVIDERS: readonly AdTechProvider[] = [];

/** Props for {@link IABPurposeItem}. */
export interface IABPurposeItemProps {
	/** The purpose, special purpose, feature or special feature to show. */
	row: HeadlessIABDisplayRow;
	/** Whether the row's consent switch is on. */
	checked: boolean;
	/** Whether a vendor processes the purpose on legitimate interest. */
	hasLegitimateInterest: boolean;
	/** Whether legitimate interest is allowed: the visitor has not objected. */
	legitimateInterestAllowed: boolean;
	/** Called with the next state of the consent switch; without it, no switch. */
	onToggleConsent?: (next: boolean) => void;
	/** Called with the next state of the objection switch; without it, no switch. */
	onToggleLegitimateInterest?: (next: boolean) => void;
}

/**
 * Sets a purpose's consent together with the consent of each vendor that
 * processes it on consent.
 *
 * @internal
 */
export const togglePurposeAndVendors = function togglePurposeAndVendors(
	panel: ReturnType<typeof useIABPanel>,
	row: HeadlessIABDisplayRow,
	next: boolean
): void {
	panel.controls.setPurposeConsent(row.id, next);
	for (const vendor of row.vendors) {
		if (!vendor.usesLegitimateInterest) {
			panel.controls.setVendorConsent(vendor.id, next);
		}
	}
};

const PartnerToggle: Component<{ vendor: HeadlessIABProcessedVendor }> = (
	props
) => {
	const panel = useIABPanel();
	return (
		<Show
			when={props.vendor.usesLegitimateInterest}
			fallback={
				<IABSwitch
					label={props.vendor.name}
					checked={
						panel.state()?.vendorConsents[String(props.vendor.id)] ?? false
					}
					onChange={(next) =>
						panel.controls.setVendorConsent(props.vendor.id, next)
					}
				/>
			}
		>
			<IABSwitch
				label={`${props.vendor.name} — ${panel.copy().preferenceCenter.purposeItem.legitimateInterest}`}
				checked={isLegitimateInterestAllowed(
					panel.state(),
					'vendor',
					props.vendor.id
				)}
				onChange={(next) =>
					panel.controls.setVendorLegitimateInterest(props.vendor.id, next)
				}
			/>
		</Show>
	);
};

const PartnerList: Component<{ row: HeadlessIABDisplayRow }> = (props) => {
	const panel = useIABPanel();
	const [open, setOpen] = createSignal(false);
	const partnerCount = () => countIABPartners([props.row]);
	const isFeature = () => props.row.kind === 'feature';
	const heading = () => {
		const copy = panel.copy().preferenceCenter;
		// TCF Policies v5.0.b: Features are informational, so they list
		// vendor names and never a control.
		return isFeature()
			? `${copy.vendorList.iabVendorsHeading} (${props.row.vendors.length})`
			: `${copy.purposeItem.partnersUsingPurpose} (${partnerCount()})`;
	};

	return (
		<Show when={partnerCount() > 0}>
			<div {...panel.slot('iab-purpose-item.vendors')}>
				<button
					aria-expanded={ariaBoolean(open())}
					class={panel.cls(iabStyles.rowTrigger)}
					onClick={() => setOpen((value) => !value)}
					type="button"
				>
					<ChevronIcon
						class={panel.cls(iabStyles.chevron)}
						open={open()}
					/>
					<span class={panel.cls(iabStyles.rowSub)}>{heading()}</span>
				</button>
				<Show when={open()}>
					<Show
						when={!isFeature()}
						fallback={
							<ul class={panel.cls(iabStyles.purposeSubList)}>
								<For each={props.row.vendors}>
									{(vendor) => <li>{vendor.name}</li>}
								</For>
							</ul>
						}
					>
						<div class={panel.cls(iabStyles.purposeVendorsList)}>
							<For each={props.row.vendors}>
								{(vendor) => (
									<div class={panel.cls(iabStyles.purposeVendorRow)}>
										<button
											class={panel.cls(iabStyles.purposeVendorLink)}
											onClick={() => panel.selectVendor(vendor.id)}
											type="button"
										>
											<span>{vendor.name}</span>
											<Show when={vendor.isCustom}>
												<span class={panel.cls(iabStyles.customBadge)}>
													{panel.copy().common.customPartner}
												</span>
											</Show>
											<Show when={vendor.usesLegitimateInterest}>
												<span class={panel.cls(iabStyles.customBadge)}>
													{
														panel.copy().preferenceCenter.purposeItem
															.legitimateInterest
													}
												</span>
											</Show>
										</button>
										<Show when={!props.row.locked}>
											<PartnerToggle vendor={vendor} />
										</Show>
									</div>
								)}
							</For>
							<For each={props.row.adTechProviders ?? EMPTY_AD_TECH_PROVIDERS}>
								{(provider) => (
									<div class={panel.cls(iabStyles.purposeVendorRow)}>
										<a
											class={panel.cls(iabStyles.purposeVendorLink)}
											href={provider.policyUrl}
											rel="noopener noreferrer"
											target="_blank"
										>
											{provider.name}
										</a>
										<Show when={!props.row.locked}>
											<IABSwitch
												label={panel
													.copy()
													.preferenceCenter.vendorList.consentFor.replace(
														'{name}',
														provider.name
													)}
												checked={
													panel.state()?.adTechProviderConsents?.[
														String(provider.id)
													] ?? false
												}
												onChange={(next) =>
													panel.controls.setAdTechProviderConsent(
														provider.id,
														next
													)
												}
											/>
										</Show>
									</div>
								)}
							</For>
						</div>
					</Show>
				</Show>
			</div>
		</Show>
	);
};

/**
 * One row of the IAB preference centre: a purpose, a special purpose, a
 * feature or a special feature. It folds open to its description, its
 * examples and the partners that use it.
 *
 * A special purpose is locked and shows "Always on". A feature is
 * informational and shows no control. A purpose every vendor processes on
 * legitimate interest shows only the objection switch.
 *
 * It needs an `IABFoldingPanel` above it.
 *
 * @internal
 */
export const IABPurposeItem: Component<IABPurposeItemProps> = (props) => {
	const panel = useIABPanel();
	const [open, setOpen] = createSignal(false);
	const partnerCount = () => countIABPartners([props.row]);
	const partnerSummary = () => {
		const copy = panel.copy().preferenceCenter;
		const label =
			partnerCount() === 1
				? copy.vendorList.partnerSingular
				: copy.vendorList.partnerPlural;
		const basis = props.hasLegitimateInterest
			? ` · ${copy.purposeItem.legitimateInterest}`
			: '';
		return `${partnerCount()} ${label}${basis}`;
	};

	return (
		<div
			{...panel.slot('iab-purpose-item.root', iabStyles.row)}
			data-testid={props.row.testId}
		>
			<div {...panel.slot('iab-purpose-item.header', iabStyles.rowMain)}>
				<button
					{...panel.slot('iab-purpose-item.trigger', iabStyles.rowTrigger)}
					aria-expanded={ariaBoolean(open())}
					onClick={() => setOpen((value) => !value)}
					type="button"
				>
					<ChevronIcon
						class={panel.cls(iabStyles.chevron)}
						open={open()}
					/>
					<span class={panel.cls(iabStyles.rowMeta)}>
						<span class={panel.cls(iabStyles.rowTitle)}>{props.row.name}</span>
						<Show when={partnerCount() > 0}>
							<span class={panel.cls(iabStyles.rowSub)}>
								{partnerSummary()}
							</span>
						</Show>
					</span>
				</button>
				<Show
					when={!props.row.locked}
					fallback={
						<span class={panel.cls(iabStyles.alwaysOn)}>
							{panel.copy().common.alwaysOn}
						</span>
					}
				>
					<Show
						when={
							props.row.toggle !== 'none' &&
							props.row.hasConsentBasis &&
							props.onToggleConsent
						}
					>
						<IABSwitch
							label={props.row.name}
							checked={props.checked}
							onChange={(next) => props.onToggleConsent?.(next)}
						/>
					</Show>
				</Show>
			</div>

			<div
				class={panel.cls(iabStyles.details)}
				data-open={ariaBoolean(open())}
				inert={!open()}
			>
				<div class={panel.cls(iabStyles.detailsInner)}>
					<div
						{...panel.slot('iab-purpose-item.content', iabStyles.detailsBody)}
					>
						<Show when={props.row.description}>
							<p class={panel.cls(iabStyles.detailsCopy)}>
								{props.row.description}
							</p>
						</Show>
						<Show
							when={
								props.hasLegitimateInterest && props.onToggleLegitimateInterest
							}
						>
							<div
								{...panel.slot(
									'iab-purpose-item.legitimateInterest',
									iabStyles.liRow
								)}
							>
								<span class={panel.cls(iabStyles.liLabel)}>
									<span>
										{
											panel.copy().preferenceCenter.purposeItem
												.legitimateInterest
										}
									</span>
									<span class={panel.cls(iabStyles.liHint)}>
										{props.legitimateInterestAllowed
											? panel.copy().preferenceCenter.purposeItem.rightToObject
											: panel.copy().preferenceCenter.purposeItem.objected}
									</span>
								</span>
								<IABSwitch
									label={`${props.row.name} — ${panel.copy().preferenceCenter.purposeItem.legitimateInterest}`}
									checked={props.legitimateInterestAllowed}
									onChange={(next) => props.onToggleLegitimateInterest?.(next)}
								/>
							</div>
						</Show>
						<Show when={props.row.illustrations.length > 0}>
							<ul
								{...panel.slot(
									'iab-purpose-item.examples',
									iabStyles.purposeSubList
								)}
							>
								<For each={props.row.illustrations}>
									{(example) => <li>{example}</li>}
								</For>
							</ul>
						</Show>
						<PartnerList row={props.row} />
					</div>
				</div>
			</div>
		</div>
	);
};
