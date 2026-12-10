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
	HeadlessIABVendorId,
	IABLegitimateInterestState,
	ProcessedPurpose,
} from '@inth/sdk/iab/headless';
import type { ResolvedIABCopy } from '@inth/sdk/surface-state';
import buttonStyles from '@inth/sdk/ui/styles/components/button';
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

/** A purpose, or a display-model row carrying `hasConsentBasis`. */
export type IABPurposeRow = ProcessedPurpose & { hasConsentBasis?: boolean };

/** The preference-item parts the IAB rows use. @internal */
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

/** The switch parts the IAB rows use. @internal */
export const SWITCH = [SwitchControl, Switch, SwitchThumb];

/**
 * One purpose (or special purpose, or special feature) row of the IAB
 * preference centre: a consent switch, the description, the legitimate
 * interest objection, examples and the partners using it.
 *
 * Everything under the row's header is created when the row first opens,
 * so a closed row costs only its header.
 *
 * @internal
 */
@Component({
	changeDetection: ChangeDetectionStrategy.OnPush,
	host: { style: 'display: contents' },
	imports: [...PREFERENCE_ITEM, ...SWITCH, NgTemplateOutlet, ChevronRightIcon],
	selector: 'inth-iab-purpose-item',
	template: `
		@let t = iabT().preferenceCenter;
		<div
			inthPreferenceItem
			[(open)]="isExpanded"
			[noStyle]="true"
			[class]="cls(iabStyles.row)"
			[attr.data-testid]="testId() ?? 'purpose-item-' + purpose().id"
		>
			<div [class]="cls(iabStyles.rowMain)">
				<button
					inthPreferenceItemTrigger
					[class]="cls(iabStyles.rowTrigger)"
				>
					<span inthPreferenceItemLeading>
						<svg
							inth-chevron-right-icon
							[class]="cls(iabStyles.chevron)"
							[expanded]="isExpanded()"
						></svg>
					</span>
					<span
						inthPreferenceItemHeader
						[class]="cls(iabStyles.rowMeta)"
					>
						<span
							inthPreferenceItemTitle
							[class]="cls(iabStyles.rowTitle)"
						>
							{{ purpose().name }}
						</span>
						<span
							inthPreferenceItemMeta
							[class]="cls(iabStyles.rowSub)"
						>
							{{
								t.purposeItem.partners.replace('{count}', '' + partnerCount())
							}}
							@if (legIntVendors().length > 0) {
								· {{ liCountText() }}
							}
						</span>
					</span>
				</button>
				@if (isLocked()) {
					<span [class]="cls(iabStyles.alwaysOn)">{{
						iabT().common.alwaysOn
					}}</span>
				} @else if (showConsentSwitch()) {
					<div inthPreferenceItemControl>
						<button
							inthSwitch
							[attr.aria-label]="purpose().name"
							[checked]="isEnabled()"
							(checkedChange)="setPurposeConsent($event)"
							[class]="cls(switchStyles.root)"
							data-size="small"
						>
							<span
								inthSwitchControl
								[class]="cls(switchStyles.track)"
							>
								<span
									inthSwitchThumb
									[class]="cls(switchStyles.thumb)"
								></span>
							</span>
						</button>
					</div>
				}
			</div>

			<div
				inth-preference-item-content
				[innerClassName]="cls(iabStyles.detailsBody)"
				[noStyle]="resolvedNoStyle()"
			>
				<ng-template inthPreferenceItemBody>
					<p [class]="cls(iabStyles.detailsCopy)">
						{{ purpose().description }}
					</p>

					@if (legIntVendors().length > 0 && purposeObjection()) {
						<div [class]="cls(iabStyles.liRow)">
							<span [class]="cls(iabStyles.liLabel)">
								<span>{{ liCountText() }}</span>
								<span [class]="cls(iabStyles.liHint)">
									{{ t.purposeItem.rightToObject }}
								</span>
							</span>
							<button
								type="button"
								(click)="toggleObjection()"
								[class]="cls(buttonStyles.button)"
								data-size="xxsmall"
								[attr.data-mode]="isPurposeLIAllowed() ? 'stroke' : 'filled'"
								[attr.data-variant]="
									isPurposeLIAllowed() ? 'neutral' : 'primary'
								"
								[attr.aria-pressed]="!isPurposeLIAllowed()"
							>
								{{
									isPurposeLIAllowed()
										? t.purposeItem.objectButton
										: t.purposeItem.objected
								}}
							</button>
						</div>
					}

					@if (legIntVendors().length > 0 && !purposeObjection()) {
						<div [class]="cls(iabStyles.rowSub)">
							{{ liCountText() }}
						</div>
					}

					@if (purpose().illustrations.length > 0) {
						<div>
							<div
								inthPreferenceItem
								[(open)]="showExamples"
								[noStyle]="true"
							>
								<button
									inthPreferenceItemTrigger
									[class]="cls(iabStyles.rowTrigger)"
								>
									<svg
										inth-chevron-right-icon
										[class]="cls(iabStyles.chevron)"
										[expanded]="showExamples()"
									></svg>
									<span [class]="cls(iabStyles.rowTitle)">
										{{ t.purposeItem.examples }}
										({{ purpose().illustrations.length }})
									</span>
								</button>
								<div
									inth-preference-item-content
									[noStyle]="resolvedNoStyle()"
								>
									<ng-template inthPreferenceItemBody>
										<ul [class]="cls(iabStyles.purposeSubList)">
											@for (
												illustration of purpose().illustrations;
												track illustration
											) {
												<li>{{ illustration }}</li>
											}
										</ul>
									</ng-template>
								</div>
							</div>
						</div>
					}

					<div>
						<div
							inthPreferenceItem
							[(open)]="showVendors"
							[noStyle]="true"
						>
							<button
								inthPreferenceItemTrigger
								[class]="cls(iabStyles.rowTrigger)"
							>
								<svg
									inth-chevron-right-icon
									[class]="cls(iabStyles.chevron)"
									[expanded]="showVendors()"
								></svg>
								<span [class]="cls(iabStyles.rowTitle)">
									{{ t.purposeItem.partnersUsingPurpose }}
									({{ partnerCount() }})
								</span>
							</button>
							<div
								inth-preference-item-content
								[noStyle]="resolvedNoStyle()"
							>
								<ng-template inthPreferenceItemBody>
									@if (iabConsentVendors().length > 0) {
										<h3 [class]="cls(iabStyles.sectionHeading)">
											{{ t.purposeItem.withYourPermission }}
											({{ iabConsentVendors().length }})
										</h3>
										<div [class]="cls(iabStyles.purposeVendorsList)">
											@for (vendor of iabConsentVendors(); track vendor.id) {
												<div [class]="cls(iabStyles.purposeVendorRow)">
													<div [class]="cls(iabStyles.rowMeta)">
														<button
															type="button"
															(click)="vendorClick.emit(vendor.id)"
															[class]="cls(iabStyles.purposeVendorLink)"
														>
															<span>{{ vendor.name }}</span>
														</button>
														@if (
															vendor.usesCookies || vendor.usesNonCookieAccess
														) {
															<div [class]="cls(iabStyles.pills)">
																@if (vendor.usesCookies) {
																	<span [class]="cls(iabStyles.pill)">
																		{{ t.vendorList.usesCookies }}
																	</span>
																}
																@if (vendor.usesNonCookieAccess) {
																	<span [class]="cls(iabStyles.pill)">
																		{{ t.vendorList.nonCookieAccess }}
																	</span>
																}
															</div>
														}
													</div>
													@if (!isLocked()) {
														<ng-container
															*ngTemplateOutlet="
																vendorSwitch;
																context: { $implicit: vendor }
															"
														/>
													}
												</div>
											}
										</div>
									}

									@if (iabLegIntVendors().length > 0) {
										<h3 [class]="cls(iabStyles.sectionHeading)">
											{{ t.purposeItem.legitimateInterest }}
											({{ iabLegIntVendors().length }})
										</h3>
										<p [class]="cls(iabStyles.detailsCopy)">
											{{ t.purposeItem.rightToObject }}
										</p>
										<div [class]="cls(iabStyles.purposeVendorsList)">
											@for (vendor of iabLegIntVendors(); track vendor.id) {
												<div [class]="cls(iabStyles.purposeVendorRow)">
													<div [class]="cls(iabStyles.rowMeta)">
														<button
															type="button"
															(click)="vendorClick.emit(vendor.id)"
															[class]="cls(iabStyles.purposeVendorLink)"
														>
															<span>{{ vendor.name }}</span>
														</button>
														<div [class]="cls(iabStyles.pills)">
															<span [class]="cls(iabStyles.pill)">
																{{ t.purposeItem.legitimateInterest }}
															</span>
															@if (vendor.usesCookies) {
																<span [class]="cls(iabStyles.pill)">
																	{{ t.vendorList.usesCookies }}
																</span>
															}
														</div>
													</div>
													@if (!isLocked()) {
														<ng-container
															*ngTemplateOutlet="
																liControl;
																context: { $implicit: vendor }
															"
														/>
													}
												</div>
											}
										</div>
									}

									@if (
										customConsentVendors().length > 0 ||
										customLegIntVendors().length > 0
									) {
										<h3 [class]="cls(iabStyles.sectionHeading)">
											{{ t.vendorList.customVendorsHeading }}
											({{
												customConsentVendors().length +
													customLegIntVendors().length
											}})
										</h3>
										<div [class]="cls(iabStyles.purposeVendorsList)">
											@for (vendor of customConsentVendors(); track vendor.id) {
												<div [class]="cls(iabStyles.purposeVendorRow)">
													<ng-container
														*ngTemplateOutlet="
															customName;
															context: { $implicit: vendor }
														"
													/>
													@if (!isLocked()) {
														<ng-container
															*ngTemplateOutlet="
																vendorSwitch;
																context: { $implicit: vendor }
															"
														/>
													}
												</div>
											}
											@for (vendor of customLegIntVendors(); track vendor.id) {
												<div [class]="cls(iabStyles.purposeVendorRow)">
													<ng-container
														*ngTemplateOutlet="
															customName;
															context: { $implicit: vendor }
														"
													/>
													@if (!isLocked()) {
														<ng-container
															*ngTemplateOutlet="
																liControl;
																context: { $implicit: vendor }
															"
														/>
													}
												</div>
											}
										</div>
									}

									@if (adTechProviders().length > 0) {
										<h3 [class]="cls(iabStyles.sectionHeading)">
											{{ t.vendorList.adTechProvidersHeading }}
											({{ adTechProviders().length }})
										</h3>
										<div [class]="cls(iabStyles.purposeVendorsList)">
											@for (provider of adTechProviders(); track provider.id) {
												<div [class]="cls(iabStyles.purposeVendorRow)">
													<a
														[href]="provider.policyUrl"
														target="_blank"
														rel="noopener noreferrer"
														[class]="cls(iabStyles.vendorLink)"
													>
														{{ provider.name }}
													</a>
													@if (!isLocked()) {
														<button
															inthSwitch
															[attr.aria-label]="provider.name"
															[checked]="adTechProviderConsent(provider.id)"
															(checkedChange)="
																adTechProviderToggle.emit({
																	providerId: provider.id,
																	value: $event,
																})
															"
															[class]="cls(switchStyles.root)"
															data-size="small"
														>
															<span
																inthSwitchControl
																[class]="cls(switchStyles.track)"
															>
																<span
																	inthSwitchThumb
																	[class]="cls(switchStyles.thumb)"
																></span>
															</span>
														</button>
													}
												</div>
											}
										</div>
									}
								</ng-template>
							</div>
						</div>
					</div>
				</ng-template>
			</div>
		</div>

		<ng-template
			#vendorSwitch
			let-vendor
		>
			<button
				inthSwitch
				[attr.aria-label]="vendor.name"
				[checked]="vendorConsent(vendor.id)"
				(checkedChange)="
					vendorToggle.emit({ vendorId: vendor.id, value: $event })
				"
				[class]="cls(switchStyles.root)"
				data-size="small"
			>
				<span
					inthSwitchControl
					[class]="cls(switchStyles.track)"
				>
					<span
						inthSwitchThumb
						[class]="cls(switchStyles.thumb)"
					></span>
				</span>
			</button>
		</ng-template>

		<ng-template
			#liControl
			let-vendor
		>
			@if (vendorObjection()) {
				@let allowed = vendorLegitimateInterest(vendor.id);
				<button
					type="button"
					(click)="
						vendorLegitimateInterestToggle.emit({
							vendorId: vendor.id,
							value: !allowed,
						})
					"
					[class]="cls(buttonStyles.button)"
					data-size="xxsmall"
					[attr.data-mode]="allowed ? 'stroke' : 'filled'"
					[attr.data-variant]="allowed ? 'neutral' : 'primary'"
					[attr.aria-pressed]="!allowed"
				>
					{{
						allowed
							? iabT().preferenceCenter.purposeItem.objectButton
							: iabT().preferenceCenter.purposeItem.objected
					}}
				</button>
			} @else {
				<ng-container
					*ngTemplateOutlet="vendorSwitch; context: { $implicit: vendor }"
				/>
			}
		</ng-template>

		<ng-template
			#customName
			let-vendor
		>
			<div [class]="cls(iabStyles.rowMeta)">
				<button
					type="button"
					(click)="vendorClick.emit(vendor.id)"
					[class]="cls(iabStyles.purposeVendorLink)"
				>
					<span>{{ vendor.name }}</span>
					<span [class]="cls(iabStyles.customBadge)">
						{{ iabT().common.customPartner }}
					</span>
				</button>
			</div>
		</ng-template>
	`,
})
export class IABPurposeItem {
	/** The purpose, or a display-model row. */
	readonly purpose = input.required<IABPurposeRow>();
	/**
	 * The row's `data-testid`, from the shared display model. A purpose, a
	 * special purpose and a special feature can all be numbered `1`, so the
	 * id alone does not identify the row.
	 */
	readonly testId = input<string | undefined>(undefined);
	/** Whether the purpose's consent switch is on. */
	readonly isEnabled = input(false);
	/** Consent per vendor, keyed by vendor id. */
	readonly vendorConsents = input<Readonly<Record<string, boolean>>>({});
	/** Consent per Google Ad Tech Provider, keyed by provider id. */
	readonly adTechProviderConsents = input<Readonly<Record<number, boolean>>>(
		{}
	);
	/** Shows a locked row: always on, no consent control. */
	readonly isLocked = input(false);
	/** Draft and vendor list the legitimate interest controls read. */
	readonly legitimateInterests = input<IABLegitimateInterestState | null>(null);
	/**
	 * Offer the purpose-level objection. Without it, a purpose whose vendors
	 * all use legitimate interest keeps its consent switch.
	 */
	readonly purposeObjection = input(false);
	/** Offer each legitimate-interest vendor's own objection button. */
	readonly vendorObjection = input(false);
	/** Drop the stock classes. */
	readonly noStyle = input<boolean | undefined>(undefined);
	/** @internal */
	protected readonly resolvedNoStyle = resolveNoStyle(this.noStyle);
	/** The IAB copy. */
	readonly iabT = input.required<ResolvedIABCopy>();

	/** The consent switch changed. */
	readonly purposeToggle = output<boolean>();
	/** A vendor's consent switch changed. */
	readonly vendorToggle = output<IABVendorChoice>();
	/** A vendor name was clicked: show it on the vendors tab. */
	readonly vendorClick = output<HeadlessIABVendorId>();
	/** A vendor's objection changed. `value` is whether LI is allowed. */
	readonly vendorLegitimateInterestToggle = output<IABVendorChoice>();
	/** The purpose's objection changed. `value` is whether LI is allowed. */
	readonly purposeLegitimateInterestToggle = output<IABPurposeChoice>();
	/** A Google Ad Tech Provider's consent switch changed. */
	readonly adTechProviderToggle = output<IABAdTechProviderChoice>();

	/** @internal */
	protected readonly iabStyles = iabStyles;
	/** @internal */
	protected readonly buttonStyles = buttonStyles;
	/** @internal */
	protected readonly switchStyles = switchStyles as Record<
		string,
		string | undefined
	>;

	/** @internal */
	protected readonly isExpanded = signal(false);
	/** @internal */
	protected readonly showExamples = signal(false);
	/** @internal */
	protected readonly showVendors = signal(false);

	/** @internal */
	protected readonly adTechProviders = computed(
		() => this.purpose().adTechProviders ?? []
	);
	/** @internal */
	protected readonly partnerCount = computed(() =>
		countIABPartners([this.purpose()])
	);
	/** @internal */
	protected readonly legIntVendors = computed(() =>
		this.purpose().vendors.filter((v) => v.usesLegitimateInterest)
	);
	readonly #consentVendors = computed(() =>
		this.purpose().vendors.filter((v) => !v.usesLegitimateInterest)
	);
	/** @internal */
	protected readonly iabConsentVendors = computed(() =>
		this.#consentVendors().filter((v) => !v.isCustom)
	);
	/** @internal */
	protected readonly customConsentVendors = computed(() =>
		this.#consentVendors().filter((v) => v.isCustom)
	);
	/** @internal */
	protected readonly iabLegIntVendors = computed(() =>
		this.legIntVendors().filter((v) => !v.isCustom)
	);
	/** @internal */
	protected readonly customLegIntVendors = computed(() =>
		this.legIntVendors().filter((v) => v.isCustom)
	);
	/** @internal */
	protected readonly isPurposeLIAllowed = computed(() =>
		isLegitimateInterestAllowed(
			this.legitimateInterests(),
			'purpose',
			this.purpose().id
		)
	);
	/**
	 * With no vendor on consent, a consent switch would look like an opt-out
	 * while every vendor kept processing; the objection control is the one
	 * that counts.
	 *
	 * @internal
	 */
	protected readonly showConsentSwitch = computed(
		() => this.purpose().hasConsentBasis !== false || !this.purposeObjection()
	);
	/** @internal */
	protected readonly liCountText = computed(() =>
		this.iabT().preferenceCenter.purposeItem.vendorsUseLegitimateInterest.replace(
			'{count}',
			String(this.legIntVendors().length)
		)
	);

	/** @internal */
	protected cls(...names: (string | undefined)[]): string {
		return this.resolvedNoStyle()
			? ''
			: names.filter((name): name is string => Boolean(name)).join(' ');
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

	/** The purpose switch also sets every consent-based vendor. @internal */
	protected setPurposeConsent(value: boolean): void {
		this.purposeToggle.emit(value);
		for (const vendor of this.#consentVendors()) {
			this.vendorToggle.emit({ value, vendorId: vendor.id });
		}
	}

	/** @internal */
	protected toggleObjection(): void {
		this.purposeLegitimateInterestToggle.emit({
			purposeId: this.purpose().id,
			value: !this.isPurposeLIAllowed(),
		});
	}
}
