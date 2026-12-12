import { NgTemplateOutlet } from '@angular/common';
import {
	ChangeDetectionStrategy,
	Component,
	computed,
	input,
	output,
	signal,
} from '@angular/core';
import { ɵresolveNoStyle as resolveNoStyle } from '@inth/angular';
import {
	PreferenceItemAuxiliary,
	PreferenceItemBody,
	PreferenceItemContent,
	PreferenceItemControl,
	PreferenceItem,
	PreferenceItemHeader,
	PreferenceItemLeading,
	PreferenceItemMeta,
	PreferenceItemTitle,
	PreferenceItemTrigger,
	SwitchControl,
	Switch,
	SwitchThumb,
} from '@inth/angular/primitives';
import {
	countIABPartners,
	isLegitimateInterestAllowed,
} from '@inth/sdk/iab/headless';
import type {
	HeadlessIABDisplayRow,
	HeadlessIABVendorId,
	IABLegitimateInterestState,
} from '@inth/sdk/iab/headless';
import type { ResolvedIABCopy } from '@inth/sdk/surface-state';
import iabStyles from '@inth/sdk/ui/styles/components/iab-surface';
import switchStyles from '@inth/sdk/ui/styles/components/switch';

import { ChevronRightIcon } from './chevron-right-icon';
import type { IABAdTechProviderChoice } from './iab-vendor-list';

/** A vendor's choice, as the IAB rows emit it. */
export interface IABVendorChoice {
	readonly vendorId: HeadlessIABVendorId;
	readonly value: boolean;
}

/** A purpose's legitimate-interest choice. */
export interface IABPurposeChoice {
	readonly purposeId: number;
	readonly value: boolean;
}

/** The preference-item parts the IAB vendor list uses. @internal */
export const PREFERENCE_ITEM = [
	PreferenceItemAuxiliary,
	PreferenceItemBody,
	PreferenceItemContent,
	PreferenceItemControl,
	PreferenceItem,
	PreferenceItemHeader,
	PreferenceItemLeading,
	PreferenceItemMeta,
	PreferenceItemTitle,
	PreferenceItemTrigger,
];

/** Which choice a switch in a purpose row writes. */
type IABRowSwitch =
	| 'consent'
	| 'purpose-li'
	| 'vendor'
	| 'vendor-li'
	| 'ad-tech-provider';

/** The switch parts the IAB rows use. @internal */
export const SWITCH = [SwitchControl, Switch, SwitchThumb];

/**
 * One purpose, special purpose, special feature or feature row of the IAB
 * preference centre, as React's `PurposeRow` draws it: the consent switch,
 * then the description, the legitimate interest switch, the examples and
 * the partners using it.
 *
 * The component sits on the row's own `<div>`, so the page has no wrapper
 * element React lacks. A closed row keeps its details in the page, inert,
 * so they fold open with the stock transition.
 *
 * @internal
 */
@Component({
	changeDetection: ChangeDetectionStrategy.OnPush,
	host: {
		'[attr.class]': 'cx(iabStyles.row)',
		'[attr.data-testid]': 'row().testId',
	},
	imports: [...SWITCH, ChevronRightIcon, NgTemplateOutlet],
	selector: 'div[inth-iab-purpose-item]',
	template: `
		@let t = iabT().preferenceCenter;
		@let item = row();
		<div [attr.class]="cx(iabStyles.rowMain)">
			<button
				type="button"
				[attr.aria-expanded]="open() ? 'true' : 'false'"
				[attr.class]="cx(iabStyles.rowTrigger)"
				(click)="open.set(!open())"
			>
				<svg
					inth-chevron-right-icon
					[attr.class]="cx(iabStyles.chevron)"
					[expanded]="open()"
				></svg>
				<span [attr.class]="cx(iabStyles.rowMeta)">
					<span [attr.class]="cx(iabStyles.rowTitle)">{{ item.name }}</span>
					@if (partnerCount() > 0) {
						<span [attr.class]="cx(iabStyles.rowSub)">{{ subtitle() }}</span>
					}
				</span>
			</button>
			@if (item.locked) {
				<span [attr.class]="cx(iabStyles.alwaysOn)">{{
					iabT().common.alwaysOn
				}}</span>
			} @else if (item.toggle !== 'none' && item.hasConsentBasis) {
				<ng-container
					[ngTemplateOutlet]="switchTemplate"
					[ngTemplateOutletContext]="{
						label: item.name,
						checked: checked(),
						kind: 'consent',
						id: item.id,
					}"
				/>
			}
		</div>

		<div
			[attr.class]="cx(iabStyles.details)"
			[attr.data-open]="open() ? 'true' : 'false'"
			[attr.inert]="open() ? null : ''"
		>
			<div [attr.class]="cx(iabStyles.detailsInner)">
				<div [attr.class]="cx(iabStyles.detailsBody)">
					@if (item.description) {
						<p [attr.class]="cx(iabStyles.detailsCopy)">
							{{ item.description }}
						</p>
					}
					@if (hasLegitimateInterest()) {
						<div [attr.class]="cx(iabStyles.liRow)">
							<span [attr.class]="cx(iabStyles.liLabel)">
								<span>{{ t.purposeItem.legitimateInterest }}</span>
								<span [attr.class]="cx(iabStyles.liHint)">
									{{
										purposeLegitimateInterest()
											? t.purposeItem.rightToObject
											: t.purposeItem.objected
									}}
								</span>
							</span>
							<ng-container
								[ngTemplateOutlet]="switchTemplate"
								[ngTemplateOutletContext]="{
									label: item.name + ' — ' + t.purposeItem.legitimateInterest,
									checked: purposeLegitimateInterest(),
									kind: 'purpose-li',
									id: item.id,
								}"
							/>
						</div>
					}
					@if (item.illustrations && item.illustrations.length > 0) {
						<ul [attr.class]="cx(iabStyles.purposeSubList)">
							@for (illustration of item.illustrations; track $index) {
								<li>{{ illustration }}</li>
							}
						</ul>
					}
					@if (partnerCount() > 0) {
						<div>
							<button
								type="button"
								[attr.aria-expanded]="partnersOpen() ? 'true' : 'false'"
								[attr.class]="cx(iabStyles.rowTrigger)"
								(click)="partnersOpen.set(!partnersOpen())"
							>
								<svg
									inth-chevron-right-icon
									[attr.class]="cx(iabStyles.chevron)"
									[expanded]="partnersOpen()"
								></svg>
								<span [attr.class]="cx(iabStyles.rowSub)">
									@if (item.kind === 'feature') {
										{{ t.vendorList.iabVendorsHeading }}
										({{ item.vendors.length }})
									} @else {
										{{ t.purposeItem.partnersUsingPurpose }}
										({{ partnerCount() }})
									}
								</span>
							</button>
							@if (partnersOpen()) {
								@if (item.kind === 'feature') {
									<ul [attr.class]="cx(iabStyles.purposeSubList)">
										@for (vendor of item.vendors; track vendor.id) {
											<li>{{ vendor.name }}</li>
										}
									</ul>
								} @else {
									<div [attr.class]="cx(iabStyles.purposeVendorsList)">
										@for (vendor of item.vendors; track vendor.id) {
											<div [attr.class]="cx(iabStyles.purposeVendorRow)">
												<button
													type="button"
													[attr.class]="cx(iabStyles.purposeVendorLink)"
													(click)="vendorClick.emit(vendor.id)"
												>
													<span>{{ vendor.name }}</span>
													@if (vendor.isCustom) {
														<span [attr.class]="cx(iabStyles.customBadge)">{{
															iabT().common.customPartner
														}}</span>
													}
													@if (vendor.usesLegitimateInterest) {
														<span [attr.class]="cx(iabStyles.customBadge)">{{
															t.purposeItem.legitimateInterest
														}}</span>
													}
												</button>
												@if (!item.locked) {
													@if (vendor.usesLegitimateInterest) {
														<ng-container
															[ngTemplateOutlet]="switchTemplate"
															[ngTemplateOutletContext]="{
																label:
																	vendor.name +
																	' — ' +
																	t.purposeItem.legitimateInterest,
																checked: vendorLegitimateInterest(vendor.id),
																kind: 'vendor-li',
																id: vendor.id,
															}"
														/>
													} @else {
														<ng-container
															[ngTemplateOutlet]="switchTemplate"
															[ngTemplateOutletContext]="{
																label: vendor.name,
																checked: vendorConsent(vendor.id),
																kind: 'vendor',
																id: vendor.id,
															}"
														/>
													}
												}
											</div>
										}
										@for (provider of adTechProviders(); track provider.id) {
											<div [attr.class]="cx(iabStyles.purposeVendorRow)">
												<a
													[attr.class]="cx(iabStyles.purposeVendorLink)"
													[attr.href]="provider.policyUrl"
													rel="noopener noreferrer"
													target="_blank"
													>{{ provider.name }}</a
												>
												@if (!item.locked) {
													<ng-container
														[ngTemplateOutlet]="switchTemplate"
														[ngTemplateOutletContext]="{
															label: t.vendorList.consentFor.replace(
																'{name}',
																provider.name
															),
															checked: adTechProviderConsent(provider.id),
															kind: 'ad-tech-provider',
															id: provider.id,
														}"
													/>
												}
											</div>
										}
									</div>
								}
							}
						</div>
					}
				</div>
			</div>
		</div>

		<ng-template
			#switchTemplate
			let-label="label"
			let-checked="checked"
			let-kind="kind"
			let-id="id"
		>
			<button
				inthSwitch
				[attr.aria-label]="label"
				[checked]="checked"
				(checkedChange)="onSwitch(kind, id, $event)"
				[attr.class]="cx(switchStyles.root)"
				data-size="small"
			>
				<span
					inthSwitchControl
					[attr.class]="cx(switchStyles.track)"
				>
					<span
						inthSwitchThumb
						[attr.class]="cx(switchStyles.thumb)"
					></span>
				</span>
			</button>
		</ng-template>
	`,
})
export class IABPurposeItem {
	/** The row, from the shared display model. */
	readonly row = input.required<HeadlessIABDisplayRow>();
	/** Whether the row's consent switch is on. */
	readonly checked = input(false);
	/**
	 * Offer the purpose's legitimate interest switch when a vendor uses it.
	 * Special features, special purposes and features have none.
	 */
	readonly legitimateInterest = input(false);
	/** Consent per vendor, keyed by vendor id. */
	readonly vendorConsents = input<Readonly<Record<string, boolean>>>({});
	/** Consent per Google Ad Tech Provider, keyed by provider id. */
	readonly adTechProviderConsents = input<Readonly<Record<number, boolean>>>(
		{}
	);
	/** Draft and vendor list the legitimate interest switches read. */
	readonly legitimateInterests = input<IABLegitimateInterestState | null>(null);
	/** Drop the stock classes. */
	readonly noStyle = input<boolean | undefined>(undefined);
	/** @internal */
	protected readonly resolvedNoStyle = resolveNoStyle(this.noStyle);
	/** The IAB copy. */
	readonly iabT = input.required<ResolvedIABCopy>();

	/** The row's consent switch changed. */
	readonly purposeToggle = output<boolean>();
	/** A vendor's consent switch changed. */
	readonly vendorToggle = output<IABVendorChoice>();
	/** A vendor name was clicked: show it on the vendors tab. */
	readonly vendorClick = output<HeadlessIABVendorId>();
	/** A vendor's legitimate interest switch changed. `value` is whether it is allowed. */
	readonly vendorLegitimateInterestToggle = output<IABVendorChoice>();
	/** The purpose's legitimate interest switch changed. `value` is whether it is allowed. */
	readonly purposeLegitimateInterestToggle = output<IABPurposeChoice>();
	/** A Google Ad Tech Provider's consent switch changed. */
	readonly adTechProviderToggle = output<IABAdTechProviderChoice>();

	/** @internal */
	protected readonly iabStyles = iabStyles;
	/** @internal */
	protected readonly switchStyles = switchStyles as Record<
		string,
		string | undefined
	>;

	/** @internal */
	protected readonly open = signal(false);
	/** @internal */
	protected readonly partnersOpen = signal(false);

	/** @internal */
	protected readonly adTechProviders = computed(
		() => this.row().adTechProviders ?? []
	);
	/** @internal */
	protected readonly partnerCount = computed(() =>
		countIABPartners([this.row()])
	);
	/** @internal */
	protected readonly hasLegitimateInterest = computed(
		() =>
			this.legitimateInterest() &&
			this.row().vendors.some((vendor) => vendor.usesLegitimateInterest)
	);
	/** @internal */
	protected readonly purposeLegitimateInterest = computed(() =>
		isLegitimateInterestAllowed(
			this.legitimateInterests(),
			'purpose',
			this.row().id
		)
	);
	/** `4 partners`, and `· Legitimate Interest` when a vendor uses it. @internal */
	protected readonly subtitle = computed(() => {
		const { vendorList, purposeItem } = this.iabT().preferenceCenter;
		const count = this.partnerCount();
		const noun =
			count === 1 ? vendorList.partnerSingular : vendorList.partnerPlural;
		const suffix = this.hasLegitimateInterest()
			? ` · ${purposeItem.legitimateInterest}`
			: '';
		return `${count} ${noun}${suffix}`;
	});

	/** @internal */
	protected cx(...names: (string | undefined)[]): string | null {
		if (this.resolvedNoStyle()) {
			return null;
		}
		return (
			names.filter((name): name is string => Boolean(name)).join(' ') || null
		);
	}

	/** @internal */
	protected vendorConsent(vendorId: HeadlessIABVendorId): boolean {
		return this.vendorConsents()[String(vendorId)] ?? false;
	}

	/** @internal */
	protected adTechProviderConsent(providerId: number): boolean {
		return this.adTechProviderConsents()[providerId] ?? false;
	}

	/** @internal */
	protected vendorLegitimateInterest(vendorId: HeadlessIABVendorId): boolean {
		return isLegitimateInterestAllowed(
			this.legitimateInterests(),
			'vendor',
			vendorId
		);
	}

	/**
	 * A switch in the row changed. The row's own switch on a purpose also
	 * sets each vendor that asks for consent for it, as React's does; on a
	 * special feature it sets only the opt-in.
	 *
	 * @internal
	 */
	protected onSwitch(
		kind: IABRowSwitch,
		id: HeadlessIABVendorId,
		value: boolean
	): void {
		switch (kind) {
			case 'consent': {
				this.purposeToggle.emit(value);
				const row = this.row();
				if (row.toggle !== 'purpose') {
					return;
				}
				for (const vendor of row.vendors) {
					if (!vendor.usesLegitimateInterest) {
						this.vendorToggle.emit({ value, vendorId: vendor.id });
					}
				}
				return;
			}
			case 'purpose-li':
				this.purposeLegitimateInterestToggle.emit({
					purposeId: this.row().id,
					value,
				});
				return;
			case 'vendor':
				this.vendorToggle.emit({ value, vendorId: id });
				return;
			case 'vendor-li':
				this.vendorLegitimateInterestToggle.emit({ value, vendorId: id });
				return;
			default:
				this.adTechProviderToggle.emit({ providerId: Number(id), value });
		}
	}
}
