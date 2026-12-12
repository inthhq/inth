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
	HeadlessIABDisplayStackRow,
	HeadlessIABVendorId,
	IABLegitimateInterestState,
} from '@inth/sdk/iab/headless';
import type { ResolvedIABCopy } from '@inth/sdk/surface-state';
import iabStyles from '@inth/sdk/ui/styles/components/iab-surface';
import switchStyles from '@inth/sdk/ui/styles/components/switch';

import { ChevronRightIcon } from './chevron-right-icon';
import { formatIABStackSubtitle } from './iab-copy';
import { IABPurposeItem, SWITCH } from './iab-purpose-item';
import type { IABPurposeChoice, IABVendorChoice } from './iab-purpose-item';
import type { IABAdTechProviderChoice } from './iab-vendor-list';

/**
 * One IAB stack, as React's `StackRow` draws it: a switch over the purposes
 * some vendor asks consent for, and those purposes as rows of their own.
 *
 * The component sits on the row's own `<div>`. A closed stack keeps its
 * purposes in the page, inert, so they fold open with the stock transition.
 *
 * @internal
 */
@Component({
	changeDetection: ChangeDetectionStrategy.OnPush,
	host: {
		'[attr.class]': 'cx(iabStyles.row)',
		'[attr.data-testid]': 'stack().testId',
	},
	imports: [...SWITCH, ChevronRightIcon, IABPurposeItem],
	selector: 'div[inth-iab-stack-item]',
	template: `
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
					<span [attr.class]="cx(iabStyles.rowTitle)">{{ stack().name }}</span>
					<span [attr.class]="cx(iabStyles.rowSub)">{{ subtitle() }}</span>
				</span>
			</button>
			@if (consentPurposes().length > 0) {
				<button
					inthSwitch
					[attr.aria-label]="stack().name"
					[checked]="allEnabled()"
					(checkedChange)="setStackConsent($event)"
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
			}
		</div>

		<div
			[attr.class]="cx(iabStyles.details)"
			[attr.data-open]="open() ? 'true' : 'false'"
			[attr.inert]="open() ? null : ''"
		>
			<div [attr.class]="cx(iabStyles.detailsInner)">
				<div [attr.class]="cx(iabStyles.detailsBody)">
					@if (stack().description) {
						<p [attr.class]="cx(iabStyles.detailsCopy)">
							{{ stack().description }}
						</p>
					}
					<div [attr.class]="cx(iabStyles.nestedList)">
						@for (purpose of stack().purposes; track purpose.testId) {
							<div
								inth-iab-purpose-item
								[row]="purpose"
								[checked]="consents()[purpose.id] ?? false"
								[legitimateInterest]="true"
								[vendorConsents]="vendorConsents()"
								[adTechProviderConsents]="adTechProviderConsents()"
								[legitimateInterests]="legitimateInterests()"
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
							></div>
						}
					</div>
				</div>
			</div>
		</div>
	`,
})
export class IABStackItem {
	/** The stack, from the shared display model. */
	readonly stack = input.required<HeadlessIABDisplayStackRow>();
	/** Consent per purpose. */
	readonly consents = input<Readonly<Record<number, boolean>>>({});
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

	/** A purpose's consent changed. */
	readonly purposeToggle = output<IABPurposeChoice>();
	/** A vendor's consent switch changed. */
	readonly vendorToggle = output<IABVendorChoice>();
	/** A vendor name was clicked. */
	readonly vendorClick = output<HeadlessIABVendorId>();
	/** A vendor's legitimate interest switch changed. */
	readonly vendorLegitimateInterestToggle = output<IABVendorChoice>();
	/** A purpose's legitimate interest switch changed. */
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

	/**
	 * The purposes some vendor asks consent for. A purpose whose vendors all
	 * use legitimate interest has nothing the stack switch could turn off.
	 *
	 * @internal
	 */
	protected readonly consentPurposes = computed(() =>
		this.stack().purposes.filter((p) => p.hasConsentBasis)
	);
	/** @internal */
	protected readonly allEnabled = computed(() => {
		const purposes = this.consentPurposes();
		return (
			purposes.length > 0 &&
			purposes.every((p) => this.consents()[p.id] ?? false)
		);
	});
	/** @internal */
	protected readonly subtitle = computed(() =>
		formatIABStackSubtitle(
			this.iabT(),
			this.stack().purposes.length,
			countIABPartners(this.stack().purposes)
		)
	);

	/** @internal */
	protected cx(name: string | undefined): string | null {
		return this.resolvedNoStyle() ? null : name || null;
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
