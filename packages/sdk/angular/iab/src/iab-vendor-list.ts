import { isPlatformBrowser, NgTemplateOutlet } from '@angular/common';
import {
	afterNextRender,
	ChangeDetectionStrategy,
	Component,
	computed,
	DOCUMENT,
	effect,
	inject,
	Injector,
	input,
	output,
	PLATFORM_ID,
	signal,
	untracked,
} from '@angular/core';
import { ɵresolveNoStyle as resolveNoStyle } from '@inth/angular';
import { uniqueId } from '@inth/angular/primitives';
import type {
	AdTechProvider,
	GlobalVendorList,
	NonIABVendor,
} from '@inth/sdk/engine';
import {
	formatVendorMaxAge,
	isLegitimateInterestAllowed,
	mapCustomVendor,
	mapGvlVendor,
} from '@inth/sdk/iab/headless';
import type {
	HeadlessIABVendorId,
	IABLegitimateInterestState,
	ProcessedPurpose,
	ProcessedVendor,
} from '@inth/sdk/iab/headless';
import type { ResolvedIABCopy } from '@inth/sdk/surface-state';
import buttonStyles from '@inth/sdk/ui/styles/components/button';
import expandStyles from '@inth/sdk/ui/styles/components/consent-expand';
import iabStyles from '@inth/sdk/ui/styles/components/iab-surface';
import switchStyles from '@inth/sdk/ui/styles/components/switch';

import { ChevronRightIcon } from './chevron-right-icon';
import { ExternalLinkIcon } from './external-link-icon';
import { PREFERENCE_ITEM, SWITCH } from './iab-purpose-item';
import type { IABVendorChoice } from './iab-purpose-item';

/** An ad tech provider's consent choice. */
export interface IABAdTechProviderChoice {
	readonly providerId: number;
	readonly value: boolean;
}

type VendorPurposeEntry = ProcessedPurpose & {
	usesLegitimateInterest: boolean;
};

interface SimpleEntry {
	id: number;
	name: string;
	description: string;
}

/** A row's key: registered and custom vendors may share an id. */
const vendorRowKey = (vendor: {
	id: HeadlessIABVendorId;
	isCustom?: boolean;
}): string => `${vendor.isCustom ? 'custom' : 'gvl'}:${String(vendor.id)}`;

/** What one vendor row renders, computed once per vendor. */
interface VendorRow {
	vendor: ProcessedVendor;
	/** The vendor's id, as the choice maps key it. */
	id: string;
	/** `gvl:<id>` or `custom:<id>`, so the two kinds never share a row. */
	key: string;
	/** `gvl-vendor-<id>` or `custom-vendor-<id>`, for the row's element id. */
	domKey: string;
	purposes: VendorPurposeEntry[];
	specialPurposes: SimpleEntry[];
	specialFeatures: SimpleEntry[];
	features: SimpleEntry[];
	legIntCount: number;
	hasLegitimateInterest: boolean;
	maxAgeText: string | null;
	metaText: string;
}

const lookup = function lookup(
	ids: readonly number[],
	table: Record<string, { id: number; name: string; description: string }>
): SimpleEntry[] {
	const entries: SimpleEntry[] = [];
	for (const id of ids) {
		const entry = table[id];
		if (entry) {
			entries.push({
				description: entry.description,
				id: entry.id,
				name: entry.name,
			});
		}
	}
	return entries;
};

/**
 * The vendors tab of the IAB preference centre: IAB vendors, custom
 * (non-IAB) vendors and Google ad tech providers, with search.
 *
 * Sized for a full Global Vendor List: each vendor's purposes, special
 * purposes, features and badges are worked out once per list change
 * (O(vendors + purposes)), not per render, and a row's details are created
 * only when it first opens.
 *
 * @internal
 */
@Component({
	changeDetection: ChangeDetectionStrategy.OnPush,
	host: { style: 'display: contents' },
	imports: [
		...PREFERENCE_ITEM,
		...SWITCH,
		NgTemplateOutlet,
		ChevronRightIcon,
		ExternalLinkIcon,
	],
	selector: 'inth-iab-vendor-list',
	template: `
		@let t = iabT().preferenceCenter;
		<div>
			@if (selectedVendorId() !== null) {
				<div [class]="cls(iabStyles.selectedBanner)">
					<span>{{ iabT().common.showingSelectedVendor }}</span>
					<button
						type="button"
						(click)="clearSelection.emit()"
						[class]="cls(iabStyles.selectedBannerClear)"
					>
						{{ iabT().common.clearSelection }}
					</button>
				</div>
			} @else {
				<div [class]="cls(iabStyles.searchRow)">
					<input
						type="search"
						[attr.aria-label]="t.vendorList.search"
						[placeholder]="t.vendorList.search"
						[value]="searchTerm()"
						(input)="updateSearch($event)"
						[class]="cls(iabStyles.searchInput)"
					/>
					<span [class]="cls(iabStyles.searchCount)">
						{{
							t.vendorList.showingCount
								.replace('{filtered}', '' + filteredCount())
								.replace('{total}', '' + totalCount())
						}}
					</span>
				</div>
			}

			@if (filteredIABRows().length > 0) {
				<div>
					<h3 [class]="cls(iabStyles.sectionHeading)">
						{{ t.vendorList.iabVendorsHeading }}
						({{ filteredIABRows().length }})
					</h3>
					<p [class]="cls(iabStyles.legalNote)">
						{{ t.vendorList.iabVendorsNotice }}
					</p>
					<div [class]="cls(expandStyles.group, iabStyles.groupReset)">
						@for (row of filteredIABRows(); track row.key) {
							<div
								inthPreferenceItem
								[open]="expandedVendors().has(row.key)"
								(openChange)="setExpanded(row.key, $event)"
								[noStyle]="true"
								[id]="idPrefix + '-' + row.domKey"
								[class]="cls(iabStyles.row)"
							>
								<div [class]="cls(iabStyles.rowMain)">
									<button
										inthPreferenceItemTrigger
										[class]="cls(iabStyles.rowTrigger)"
									>
										<svg
											inth-chevron-right-icon
											[class]="cls(iabStyles.chevron)"
											[expanded]="expandedVendors().has(row.key)"
										></svg>
										<span [class]="cls(iabStyles.rowMeta)">
											<span [class]="cls(iabStyles.rowTitle)">
												{{ row.vendor.name }}
											</span>
											<span [class]="cls(iabStyles.rowSub)">
												{{ row.metaText }}
												@if (row.legIntCount > 0) {
													· {{ row.legIntCount }}
													{{ t.vendorList.legitimateInterest }}
												}
											</span>
										</span>
									</button>
									<ng-container
										*ngTemplateOutlet="
											consentSwitch;
											context: { $implicit: row.vendor }
										"
									/>
								</div>

								<div
									inth-preference-item-content
									[innerClassName]="cls(iabStyles.detailsBody)"
									[noStyle]="resolvedNoStyle()"
								>
									<ng-template inthPreferenceItemBody>
										<div [class]="cls(iabStyles.vendorLinks)">
											@if (row.vendor.policyUrl) {
												<ng-container
													*ngTemplateOutlet="
														vendorLink;
														context: {
															$implicit: row.vendor.policyUrl,
															label: t.vendorList.privacyPolicy,
														}
													"
												/>
											}
											@if (row.vendor.legitimateInterestUrl) {
												<ng-container
													*ngTemplateOutlet="
														vendorLink;
														context: {
															$implicit: row.vendor.legitimateInterestUrl,
															label: t.purposeItem.legitimateInterest,
														}
													"
												/>
											}
											@if (row.vendor.deviceStorageDisclosureUrl) {
												<ng-container
													*ngTemplateOutlet="
														vendorLink;
														context: {
															$implicit: row.vendor.deviceStorageDisclosureUrl,
															label: t.vendorList.storageDisclosure,
														}
													"
												/>
											}
										</div>

										<div [class]="cls(iabStyles.pills)">
											@if (row.vendor.usesCookies) {
												<span [class]="cls(iabStyles.pill)">
													{{ t.vendorList.usesCookies }}
												</span>
											}
											@if (row.vendor.usesNonCookieAccess) {
												<span [class]="cls(iabStyles.pill)">
													{{ t.vendorList.nonCookieAccess }}
												</span>
											}
											@if (row.maxAgeText) {
												<span [class]="cls(iabStyles.pill)">
													{{ row.maxAgeText }}
												</span>
											}
											@if (row.vendor.dataRetention?.stdRetention) {
												<span [class]="cls(iabStyles.pill)">
													{{
														t.vendorList.retention.replace(
															'{days}',
															'' + row.vendor.dataRetention.stdRetention
														)
													}}
												</span>
											}
										</div>

										@if (row.purposes.length > 0) {
											<div>
												<p [class]="cls(iabStyles.sectionLabel)">
													{{ t.vendorList.purposes }}
													({{ row.purposes.length }})
												</p>
												<ul [class]="cls(iabStyles.purposeSubList)">
													@for (purpose of row.purposes; track purpose.id) {
														@let retentionDays =
															row.vendor.dataRetention?.purposes?.[
																purpose.id
															] ?? row.vendor.dataRetention?.stdRetention;
														<li>
															<span>
																{{ purpose.name }}
																@if (retentionDays) {
																	<span>
																		({{
																			t.vendorList.retainedDays.replace(
																				'{days}',
																				'' + retentionDays
																			)
																		}})
																	</span>
																}
															</span>
															@if (purpose.usesLegitimateInterest) {
																<span [class]="cls(iabStyles.pill)">
																	{{ t.vendorList.legitimateInterest }}
																</span>
															}
														</li>
													}
												</ul>
											</div>
										}

										<ng-container
											*ngTemplateOutlet="liSection; context: { $implicit: row }"
										/>

										@if (row.vendor.dataDeclaration?.length) {
											<div>
												<p [class]="cls(iabStyles.sectionLabel)">
													{{ t.vendorList.dataCategories }}
													({{ row.vendor.dataDeclaration.length }})
												</p>
												<ul [class]="cls(iabStyles.purposeSubList)">
													@for (
														categoryId of row.vendor.dataDeclaration;
														track categoryId
													) {
														@let category =
															vendorData()?.dataCategories?.[categoryId];
														<li [attr.title]="category?.description">
															{{
																category?.name ||
																	t.vendorList.dataCategoryFallback.replace(
																		'{id}',
																		'' + categoryId
																	)
															}}
														</li>
													}
												</ul>
											</div>
										}

										@if (row.specialPurposes.length > 0) {
											<div>
												<p [class]="cls(iabStyles.sectionLabel)">
													{{ t.vendorList.specialPurposes }}
													({{ row.specialPurposes.length }})
												</p>
												<ul [class]="cls(iabStyles.purposeSubList)">
													@for (sp of row.specialPurposes; track sp.id) {
														@let spRetention =
															row.vendor.dataRetention?.specialPurposes?.[
																sp.id
															] ?? row.vendor.dataRetention?.stdRetention;
														<li>
															<span>
																{{ sp.name }}
																@if (spRetention) {
																	<span>
																		({{
																			t.vendorList.retainedDays.replace(
																				'{days}',
																				'' + spRetention
																			)
																		}})
																	</span>
																}
															</span>
														</li>
													}
												</ul>
												<p [class]="cls(iabStyles.detailsCopy)">
													{{ t.vendorList.requiredNotice }}
												</p>
											</div>
										}

										<ng-container
											*ngTemplateOutlet="
												featureSections;
												context: { $implicit: row }
											"
										/>
									</ng-template>
								</div>
							</div>
						}
					</div>
				</div>
			}

			@if (filteredCustomRows().length > 0) {
				<div>
					<h3 [class]="cls(iabStyles.sectionHeading)">
						{{ t.vendorList.customVendorsHeading }}
						({{ filteredCustomRows().length }})
					</h3>
					<p [class]="cls(iabStyles.legalNote)">
						{{ t.vendorList.customVendorsNotice }}
					</p>
					<div [class]="cls(expandStyles.group, iabStyles.groupReset)">
						@for (row of filteredCustomRows(); track row.key) {
							<div
								inthPreferenceItem
								[open]="expandedVendors().has(row.key)"
								(openChange)="setExpanded(row.key, $event)"
								[noStyle]="true"
								[id]="idPrefix + '-' + row.domKey"
								[class]="cls(iabStyles.row)"
							>
								<div [class]="cls(iabStyles.rowMain)">
									<button
										inthPreferenceItemTrigger
										[class]="cls(iabStyles.rowTrigger)"
									>
										<svg
											inth-chevron-right-icon
											[class]="cls(iabStyles.chevron)"
											[expanded]="expandedVendors().has(row.key)"
										></svg>
										<span [class]="cls(iabStyles.rowMeta)">
											<span [class]="cls(iabStyles.rowTitle)">
												{{ row.vendor.name }}
												<span [class]="cls(iabStyles.customBadge)">
													{{ iabT().common.customPartner }}
												</span>
											</span>
										</span>
									</button>
									<ng-container
										*ngTemplateOutlet="
											consentSwitch;
											context: { $implicit: row.vendor }
										"
									/>
								</div>

								<div
									inth-preference-item-content
									[innerClassName]="cls(iabStyles.detailsBody)"
									[noStyle]="resolvedNoStyle()"
								>
									<ng-template inthPreferenceItemBody>
										<div [class]="cls(iabStyles.vendorLinks)">
											@if (row.vendor.policyUrl) {
												<ng-container
													*ngTemplateOutlet="
														vendorLink;
														context: {
															$implicit: row.vendor.policyUrl,
															label: t.vendorList.privacyPolicy,
														}
													"
												/>
											}
										</div>

										<div [class]="cls(iabStyles.pills)">
											@if (row.vendor.usesCookies) {
												<span [class]="cls(iabStyles.pill)">{{
													t.vendorList.usesCookies
												}}</span>
											}
											@if (row.vendor.usesNonCookieAccess) {
												<span [class]="cls(iabStyles.pill)">{{
													t.vendorList.nonCookieAccess
												}}</span>
											}
											@if (row.maxAgeText) {
												<span [class]="cls(iabStyles.pill)">{{
													row.maxAgeText
												}}</span>
											}
										</div>

										@if (row.purposes.length > 0) {
											<div>
												<p [class]="cls(iabStyles.sectionLabel)">
													{{ t.vendorList.purposes }}
													({{ row.purposes.length }})
												</p>
												<ul [class]="cls(iabStyles.purposeSubList)">
													@for (purpose of row.purposes; track purpose.id) {
														<li>{{ purpose.name }}</li>
													}
												</ul>
											</div>
										}

										<ng-container
											*ngTemplateOutlet="liSection; context: { $implicit: row }"
										/>
										<ng-container
											*ngTemplateOutlet="
												featureSections;
												context: { $implicit: row }
											"
										/>
									</ng-template>
								</div>
							</div>
						}
					</div>
				</div>
			}

			@if (filteredAdTechProviders().length > 0) {
				<div>
					<h3 [class]="cls(iabStyles.sectionHeading)">
						{{ t.vendorList.adTechProvidersHeading }}
						({{ filteredAdTechProviders().length }})
					</h3>
					<p [class]="cls(iabStyles.legalNote)">
						{{ t.vendorList.adTechProvidersNotice }}
					</p>
					<div [class]="cls(expandStyles.group, iabStyles.groupReset)">
						@for (provider of filteredAdTechProviders(); track provider.id) {
							@let consented =
								adTechProviderConsents()['' + provider.id] ?? false;
							<div
								[id]="idPrefix + '-ad-tech-provider-' + provider.id"
								[class]="cls(iabStyles.row)"
							>
								<div [class]="cls(iabStyles.rowMain)">
									<div [class]="cls(iabStyles.rowMeta)">
										<span [class]="cls(iabStyles.rowTitle)">
											{{ provider.name }}
										</span>
										<div [class]="cls(iabStyles.vendorLinks)">
											<ng-container
												*ngTemplateOutlet="
													vendorLink;
													context: {
														$implicit: provider.policyUrl,
														label: t.vendorList.privacyPolicy,
													}
												"
											/>
										</div>
									</div>
									<button
										inthSwitch
										[attr.aria-label]="
											iabT().preferenceCenter.vendorList.consentFor.replace(
												'{name}',
												provider.name
											)
										"
										[checked]="consented"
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
								</div>
							</div>
						}
					</div>
				</div>
			}

			@if (filteredCount() === 0) {
				<p [class]="cls(iabStyles.emptyState)">
					{{
						t.vendorList.noVendorsFound.replace('{searchTerm}', searchTerm())
					}}
				</p>
			}
		</div>

		<ng-template
			#consentSwitch
			let-vendor
		>
			<!-- A vendor that publisher restrictions leave no consent purpose has no consent to give. -->
			@if (vendor.purposes.length > 0) {
				<button
					inthSwitch
					[attr.aria-label]="
						iabT().preferenceCenter.vendorList.consentFor.replace(
							'{name}',
							vendor.name
						)
					"
					[checked]="vendorConsents()['' + vendor.id] ?? false"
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
			}
		</ng-template>

		<ng-template
			#vendorLink
			let-href
			let-label="label"
		>
			<a
				[href]="href"
				target="_blank"
				rel="noopener noreferrer"
				[class]="cls(iabStyles.vendorLink)"
			>
				<span>{{ label }}</span>
				<svg
					inth-external-link-icon
					width="12"
					height="12"
					aria-hidden="true"
				></svg>
			</a>
		</ng-template>

		<ng-template
			#liSection
			let-row
		>
			@if (row.hasLegitimateInterest && vendorObjection()) {
				@let allowed = legitimateInterestAllowed(row.id);
				<div [class]="cls(iabStyles.liRow)">
					<span [class]="cls(iabStyles.liLabel)">
						<span>
							{{ iabT().preferenceCenter.purposeItem.legitimateInterest }}
						</span>
						<span [class]="cls(iabStyles.liHint)">
							{{ iabT().preferenceCenter.purposeItem.rightToObject }}
						</span>
					</span>
					<button
						type="button"
						(click)="
							vendorLegitimateInterestToggle.emit({
								vendorId: row.vendor.id,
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
				</div>
			}
		</ng-template>

		<ng-template
			#featureSections
			let-row
		>
			@if (row.specialFeatures.length > 0) {
				<div>
					<p [class]="cls(iabStyles.sectionLabel)">
						{{ iabT().preferenceCenter.vendorList.specialFeatures }}
						({{ row.specialFeatures.length }})
					</p>
					<ul [class]="cls(iabStyles.purposeSubList)">
						@for (sf of row.specialFeatures; track sf.id) {
							<li>{{ sf.name }}</li>
						}
					</ul>
				</div>
			}
			@if (row.features.length > 0) {
				<div>
					<p [class]="cls(iabStyles.sectionLabel)">
						{{ iabT().preferenceCenter.vendorList.features }}
						({{ row.features.length }})
					</p>
					<ul [class]="cls(iabStyles.purposeSubList)">
						@for (f of row.features; track f.id) {
							<li>
								{{ f.name }}
								@if (f.description) {
									<span [class]="cls(iabStyles.featureDesc)">
										{{ f.description }}
									</span>
								}
							</li>
						}
					</ul>
					<!-- TCF policy check 14: Features always carry the standard explanation. -->
					<p
						[class]="cls(iabStyles.detailsCopy)"
						[attr.data-testid]="
							'vendor-' + row.vendor.id + '-features-standard-text'
						"
					>
						{{ featuresStandardText() }}
					</p>
				</div>
			}
		</ng-template>
	`,
})
export class IABVendorList {
	/** Prefix for this list's row ids, unique on the page. */
	protected readonly idPrefix = uniqueId('inth-iab-partners');
	readonly #document = inject(DOCUMENT);
	readonly #browser = isPlatformBrowser(inject(PLATFORM_ID));
	readonly #injector = inject(Injector);

	/** The vendor list, after publisher restrictions. */
	readonly vendorData = input<GlobalVendorList | null>(null);
	/** The processed purposes, which name each purpose's vendors. */
	readonly purposes = input<readonly ProcessedPurpose[]>([]);
	/** Consent per vendor, keyed by vendor id. */
	readonly vendorConsents = input<Readonly<Record<string, boolean>>>({});
	/** Show only this vendor, as picked on the purposes tab. */
	readonly selectedVendorId = input<HeadlessIABVendorId | null>(null);
	/** Publisher-declared non-IAB vendors. */
	readonly customVendors = input<readonly NonIABVendor[]>([]);
	/** Draft and vendor list the legitimate interest controls read. */
	readonly legitimateInterests = input<IABLegitimateInterestState | null>(null);
	/** Offer each legitimate-interest vendor's objection button. */
	readonly vendorObjection = input(false);
	/** Google ad tech providers disclosed for Additional Consent. */
	readonly adTechProviders = input<readonly AdTechProvider[]>([]);
	/** Consent per ad tech provider, keyed by provider id. */
	readonly adTechProviderConsents = input<Readonly<Record<string, boolean>>>(
		{}
	);
	/** Drop the stock classes. */
	readonly noStyle = input<boolean | undefined>(undefined);
	/** @internal */
	protected readonly resolvedNoStyle = resolveNoStyle(this.noStyle);
	/** The IAB copy. */
	readonly iabT = input.required<ResolvedIABCopy>();
	/** The UI language, which picks each vendor's privacy links. */
	readonly language = input<string | undefined>(undefined);

	/** A vendor's consent switch changed. */
	readonly vendorToggle = output<IABVendorChoice>();
	/** A vendor's objection changed. `value` is whether LI is allowed. */
	readonly vendorLegitimateInterestToggle = output<IABVendorChoice>();
	/** An ad tech provider's consent switch changed. */
	readonly adTechProviderToggle = output<IABAdTechProviderChoice>();
	/** The visitor left the single-vendor view. */
	readonly clearSelection = output();

	/** @internal */
	protected readonly iabStyles = iabStyles;
	/** @internal */
	protected readonly expandStyles = expandStyles;
	/** @internal */
	protected readonly buttonStyles = buttonStyles;
	/** @internal */
	protected readonly switchStyles = switchStyles as Record<
		string,
		string | undefined
	>;

	/** @internal */
	protected readonly searchTerm = signal('');
	/** @internal */
	protected readonly expandedVendors = signal<ReadonlySet<string>>(new Set());

	readonly #iabVendors = computed((): ProcessedVendor[] => {
		const data = this.vendorData();
		const language = this.language();
		return data
			? Object.entries(data.vendors).map(([id, vendor]) =>
					mapGvlVendor(id, vendor, language)
				)
			: [];
	});

	readonly #customVendors = computed((): ProcessedVendor[] =>
		this.customVendors().map((vendor) => mapCustomVendor(vendor))
	);

	/**
	 * Every vendor's row data, sorted by name. Built from one pass over the
	 * purposes (O(V+P)) instead of a per-vendor scan of every purpose.
	 */
	readonly #rows = computed((): VendorRow[] => {
		const vendors = [...this.#iabVendors(), ...this.#customVendors()].sort(
			(a, b) => a.name.localeCompare(b.name)
		);
		const byVendor = new Map<string, ProcessedPurpose[]>();
		for (const purpose of this.purposes()) {
			for (const vendor of purpose.vendors) {
				const key = vendorRowKey(vendor);
				const list = byVendor.get(key);
				if (list) {
					list.push(purpose);
				} else {
					byVendor.set(key, [purpose]);
				}
			}
		}
		const data = this.vendorData();
		const t = this.iabT().preferenceCenter.vendorList;
		return vendors.map((vendor) => {
			const key = vendorRowKey(vendor);
			const kind = vendor.isCustom ? 'custom' : 'gvl';
			const purposes = (byVendor.get(key) ?? []).map((purpose) => ({
				...purpose,
				usesLegitimateInterest: vendor.legIntPurposes.includes(purpose.id),
			}));
			const specialPurposes = data
				? lookup(vendor.specialPurposes, data.specialPurposes)
				: [];
			const specialFeatures = data
				? lookup(vendor.specialFeatures, data.specialFeatures)
				: [];
			const features = data ? lookup(vendor.features || [], data.features) : [];
			const maxAgeText = formatVendorMaxAge(
				vendor.cookieMaxAgeSeconds,
				vendor.cookieRefresh,
				t
			);
			const special =
				specialPurposes.length > 0 ? `, ${specialPurposes.length} special` : '';
			const featureCount =
				specialFeatures.length > 0
					? `, ${specialFeatures.length} feature${specialFeatures.length === 1 ? '' : 's'}`
					: '';
			return {
				domKey: `${kind}-vendor-${String(vendor.id)}`,
				features,
				hasLegitimateInterest: vendor.legIntPurposes.length > 0,
				id: String(vendor.id),
				key,
				legIntCount: purposes.filter((p) => p.usesLegitimateInterest).length,
				maxAgeText,
				metaText: `${purposes.length} purpose${purposes.length === 1 ? '' : 's'}${special}${featureCount}`,
				purposes,
				specialFeatures,
				specialPurposes,
				vendor,
			};
		});
	});

	/** The search term as every group of rows matches it. */
	readonly #term = computed(() => this.searchTerm().trim().toLowerCase());

	readonly #filteredRows = computed(() => {
		const selected = this.selectedVendorId();
		const rows = this.#rows();
		if (selected !== null) {
			return rows.filter((row) => row.id === String(selected));
		}
		const term = this.#term();
		return term
			? rows.filter((row) => row.vendor.name.toLowerCase().includes(term))
			: rows;
	});

	/** @internal */
	protected readonly filteredIABRows = computed(() =>
		this.#filteredRows().filter((row) => !row.vendor.isCustom)
	);
	/** @internal */
	protected readonly filteredCustomRows = computed(() =>
		this.#filteredRows().filter((row) => row.vendor.isCustom)
	);
	/**
	 * A vendor selected from the purposes tab is never an ad tech provider:
	 * providers process no TCF purposes.
	 *
	 * @internal
	 */
	protected readonly filteredAdTechProviders = computed(() => {
		if (this.selectedVendorId() !== null) {
			return [];
		}
		const term = this.#term();
		return term
			? this.adTechProviders().filter((provider) =>
					provider.name.toLowerCase().includes(term)
				)
			: this.adTechProviders();
	});
	/** @internal */
	protected readonly totalCount = computed(
		() => this.#rows().length + this.adTechProviders().length
	);
	/** @internal */
	protected readonly filteredCount = computed(
		() => this.#filteredRows().length + this.filteredAdTechProviders().length
	);
	/** @internal */
	protected readonly featuresStandardText = computed(
		() =>
			this.vendorData()?.standardTexts?.features ||
			this.iabT().preferenceCenter.features?.description ||
			''
	);

	constructor() {
		// Open the vendor picked on the purposes tab and scroll to it.
		effect((onCleanup) => {
			const selected = this.selectedVendorId();
			if (selected === null) {
				return;
			}
			const row = untracked(this.#rows).find(
				(candidate) => candidate.id === String(selected)
			);
			if (!row) {
				return;
			}
			untracked(() => this.setExpanded(row.key, true));
			if (!this.#browser) {
				return;
			}
			// Once the expanded row has rendered.
			const scroll = afterNextRender(
				() => {
					this.#document
						.getElementById(`${this.idPrefix}-${row.domKey}`)
						?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
				},
				{ injector: this.#injector }
			);
			onCleanup(() => scroll.destroy());
		});
	}

	/** @internal */
	protected cls(...names: (string | undefined)[]): string {
		return this.resolvedNoStyle()
			? ''
			: names.filter((name): name is string => Boolean(name)).join(' ');
	}

	/** @internal */
	protected legitimateInterestAllowed(vendorId: string): boolean {
		return isLegitimateInterestAllowed(
			this.legitimateInterests(),
			'vendor',
			vendorId
		);
	}

	/** @internal */
	protected updateSearch(event: Event): void {
		this.searchTerm.set((event.target as HTMLInputElement).value);
	}

	/** @internal */
	protected setExpanded(key: string, open: boolean): void {
		this.expandedVendors.update((current) => {
			if (current.has(key) === open) {
				return current;
			}
			const next = new Set(current);
			if (open) {
				next.add(key);
			} else {
				next.delete(key);
			}
			return next;
		});
	}
}
