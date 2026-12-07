import {
	ChangeDetectionStrategy,
	Component,
	input,
	signal,
} from '@angular/core';
import { ɵresolveNoStyle as resolveNoStyle } from '@inth/angular';
import type { ProcessedFeature } from '@inth/sdk/iab/headless';
import type { ResolvedIABCopy } from '@inth/sdk/surface-state';
import iabStyles from '@inth/sdk/ui/styles/components/iab-surface';

import { ChevronRightIcon } from './chevron-right-icon';
import { PREFERENCE_ITEM } from './iab-purpose-item';

/**
 * One informational IAB Feature row.
 *
 * TCF Policies v5.0.b forbid showing Features next to a control that cannot
 * be disabled, so this row has no switch, no lock and no per-vendor
 * toggles. It shows the name, the description, the illustrations and the
 * names of the vendors that use the feature.
 *
 * @internal
 */
@Component({
	changeDetection: ChangeDetectionStrategy.OnPush,
	host: { style: 'display: contents' },
	imports: [...PREFERENCE_ITEM, ChevronRightIcon],
	selector: 'inth-iab-feature-item',
	template: `
		@let t = iabT().preferenceCenter;
		<div
			inthPreferenceItem
			[(open)]="isExpanded"
			[noStyle]="true"
			[class]="cls(iabStyles.row)"
			[attr.data-testid]="testId() ?? 'feature-item-' + feature().id"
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
							{{ feature().name }}
						</span>
						<span
							inthPreferenceItemMeta
							[class]="cls(iabStyles.rowSub)"
						>
							{{
								t.purposeItem.partners.replace(
									'{count}',
									'' + feature().vendors.length
								)
							}}
						</span>
					</span>
				</button>
			</div>

			<div
				inth-preference-item-content
				[innerClassName]="cls(iabStyles.detailsBody)"
				[noStyle]="resolvedNoStyle()"
			>
				<ng-template inthPreferenceItemBody>
					<p [class]="cls(iabStyles.detailsCopy, iabStyles.featureDesc)">
						{{ feature().description }}
					</p>

					@if (feature().illustrations.length > 0) {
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
										({{ feature().illustrations.length }})
									</span>
								</button>
								<div
									inth-preference-item-content
									[noStyle]="resolvedNoStyle()"
								>
									<ng-template inthPreferenceItemBody>
										<ul [class]="cls(iabStyles.purposeSubList)">
											@for (
												illustration of feature().illustrations;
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

					@if (feature().vendors.length > 0) {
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
										{{ t.vendorList.iabVendorsHeading }}
										({{ feature().vendors.length }})
									</span>
								</button>
								<div
									inth-preference-item-content
									[noStyle]="resolvedNoStyle()"
								>
									<ng-template inthPreferenceItemBody>
										<ul [class]="cls(iabStyles.purposeSubList)">
											@for (vendor of feature().vendors; track vendor.id) {
												<li>{{ vendor.name }}</li>
											}
										</ul>
									</ng-template>
								</div>
							</div>
						</div>
					}
				</ng-template>
			</div>
		</div>
	`,
})
export class IABFeatureItem {
	readonly feature = input.required<ProcessedFeature>();
	/** The row's `data-testid`, from the shared display model. */
	readonly testId = input<string | undefined>(undefined);
	/** Drop the stock classes. */
	readonly noStyle = input<boolean | undefined>(undefined);
	/** @internal */
	protected readonly resolvedNoStyle = resolveNoStyle(this.noStyle);
	/** The IAB copy. */
	readonly iabT = input.required<ResolvedIABCopy>();

	/** @internal */
	protected readonly iabStyles = iabStyles;
	/** @internal */
	protected readonly isExpanded = signal(false);
	/** @internal */
	protected readonly showExamples = signal(false);
	/** @internal */
	protected readonly showVendors = signal(false);

	/** @internal */
	protected cls(...names: (string | undefined)[]): string {
		return this.resolvedNoStyle()
			? ''
			: names.filter((name): name is string => Boolean(name)).join(' ');
	}
}
