import {
	ChangeDetectionStrategy,
	Component,
	computed,
	input,
	output,
	signal,
} from '@angular/core';
import { ɵresolveNoStyle as resolveNoStyle } from '@inth/angular';
import { countIABPartners } from '@inth/sdk/iab/headless';
import type {
	HeadlessIABVendorId,
	IABLegitimateInterestState,
	ProcessedStack,
} from '@inth/sdk/iab/headless';
import type { ResolvedIABCopy } from '@inth/sdk/surface-state';
import iabStyles from '@inth/sdk/ui/styles/components/iab-surface';
import switchStyles from '@inth/sdk/ui/styles/components/switch';

import { ChevronRightIcon } from './chevron-right-icon';
import { IABPurposeItem, PREFERENCE_ITEM, SWITCH } from './iab-purpose-item';
import type {
	IABPurposeChoice,
	IABPurposeRow,
	IABVendorChoice,
} from './iab-purpose-item';
import type { IABAdTechProviderChoice } from './iab-vendor-list';

/** A stack, or a display-model row whose purposes carry `hasConsentBasis`. */
export type IABStackRow = Omit<ProcessedStack, 'purposes'> & {
	purposes: IABPurposeRow[];
};

/**
 * One IAB stack: a switch over the purposes it covers, and those purposes
 * as rows of their own once it opens.
 *
 * @internal
 */
@Component({
	changeDetection: ChangeDetectionStrategy.OnPush,
	host: { style: 'display: contents' },
	imports: [...PREFERENCE_ITEM, ...SWITCH, ChevronRightIcon, IABPurposeItem],
	selector: 'inth-iab-stack-item',
	template: `
		<div
			inthPreferenceItem
			[(open)]="isExpanded"
			[noStyle]="true"
			[class]="cls(iabStyles.row)"
			[attr.data-testid]="'stack-item-' + stack().id"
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
							{{ stack().name }}
						</span>
						<span
							inthPreferenceItemMeta
							[class]="cls(iabStyles.rowSub)"
						>
							{{ stack().purposes.length }} purposes · {{ totalVendors() }}
							{{
								totalVendors() === 1
									? iabT().preferenceCenter.vendorList.partnerSingular
									: iabT().preferenceCenter.vendorList.partnerPlural
							}}
						</span>
					</span>
				</button>
				@if (consentPurposes().length > 0) {
					<div inthPreferenceItemControl>
						<button
							inthSwitch
							[attr.aria-label]="stack().name"
							[checked]="allEnabled()"
							(checkedChange)="setStackConsent($event)"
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
					@if (stack().description) {
						<p [class]="cls(iabStyles.detailsCopy)">
							{{ stack().description }}
						</p>
					}
					<div [class]="cls(iabStyles.nestedList)">
						@for (purpose of stack().purposes; track purpose.id) {
							<inth-iab-purpose-item
								[purpose]="purpose"
								[isEnabled]="consents()[purpose.id] ?? false"
								[vendorConsents]="vendorConsents()"
								[adTechProviderConsents]="adTechProviderConsents()"
								[legitimateInterests]="legitimateInterests()"
								[purposeObjection]="purposeObjection()"
								[vendorObjection]="vendorObjection()"
								[noStyle]="resolvedNoStyle()"
								[iabT]="iabT()"
								(purposeToggle)="
									purposeToggle.emit({ purposeId: purpose.id, value: $event })
								"
								(vendorToggle)="vendorToggle.emit($event)"
								(vendorClick)="vendorClick.emit($event)"
								(vendorLegitimateInterestToggle)="
									vendorLegitimateInterestToggle.emit($event)
								"
								(purposeLegitimateInterestToggle)="
									purposeLegitimateInterestToggle.emit($event)
								"
								(adTechProviderToggle)="adTechProviderToggle.emit($event)"
							/>
						}
					</div>
				</ng-template>
			</div>
		</div>
	`,
})
export class IABStackItem {
	readonly stack = input.required<IABStackRow>();
	/** Consent per purpose. */
	readonly consents = input<Readonly<Record<number, boolean>>>({});
	/** Consent per vendor, keyed by vendor id. */
	readonly vendorConsents = input<Readonly<Record<string, boolean>>>({});
	/** Consent per Google Ad Tech Provider, keyed by provider id. */
	readonly adTechProviderConsents = input<Readonly<Record<number, boolean>>>(
		{}
	);
	/** Draft and vendor list the legitimate interest controls read. */
	readonly legitimateInterests = input<IABLegitimateInterestState | null>(null);
	/**
	 * Offer the purpose-level objection. Purposes with no vendor on consent
	 * then leave the stack switch, which would change nothing for them.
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

	/** A purpose's consent changed. */
	readonly purposeToggle = output<IABPurposeChoice>();
	/** A vendor's consent switch changed. */
	readonly vendorToggle = output<IABVendorChoice>();
	/** A vendor name was clicked. */
	readonly vendorClick = output<HeadlessIABVendorId>();
	/** A vendor's objection changed. */
	readonly vendorLegitimateInterestToggle = output<IABVendorChoice>();
	/** A purpose's objection changed. */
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
	protected readonly isExpanded = signal(false);

	/**
	 * The purposes some vendor processes on consent. The others offer only
	 * their own objection control; without one, the rows keep their consent
	 * switch and the stack covers them too.
	 *
	 * @internal
	 */
	protected readonly consentPurposes = computed(() =>
		this.stack().purposes.filter(
			(p) => p.hasConsentBasis !== false || !this.purposeObjection()
		)
	);
	/** @internal */
	protected readonly allEnabled = computed(() =>
		this.consentPurposes().every((p) => this.consents()[p.id] ?? false)
	);
	/** @internal */
	protected readonly totalVendors = computed(() =>
		countIABPartners(this.stack().purposes)
	);

	/** @internal */
	protected cls(name: string | undefined): string {
		return this.resolvedNoStyle() ? '' : name || '';
	}

	/** @internal */
	protected setStackConsent(value: boolean): void {
		for (const purpose of this.consentPurposes()) {
			this.purposeToggle.emit({ purposeId: purpose.id, value });
			for (const vendor of purpose.vendors) {
				if (!vendor.usesLegitimateInterest) {
					this.vendorToggle.emit({ value, vendorId: vendor.id });
				}
			}
		}
	}
}
