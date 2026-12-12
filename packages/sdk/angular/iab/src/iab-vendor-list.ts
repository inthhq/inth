import { isPlatformBrowser, NgTemplateOutlet } from '@angular/common';
import {
	afterNextRender,
	ChangeDetectionStrategy,
	Component,
	computed,
	effect,
	ElementRef,
	inject,
	Injector,
	input,
	output,
	PLATFORM_ID,
	signal,
	untracked,
} from '@angular/core';
import { ɵresolveNoStyle as resolveNoStyle } from '@inth/angular';
import type {
	AdTechProvider,
	GlobalVendorList,
	NonIABVendor,
} from '@inth/sdk/engine';
import {
	formatVendorMaxAge,
	formatVendorSubtitle,
	isLegitimateInterestAllowed,
	mapCustomVendor,
	mapGvlVendor,
} from '@inth/sdk/iab/headless';
import type {
	HeadlessIABVendorId,
	IABLegitimateInterestState,
	ProcessedVendor,
} from '@inth/sdk/iab/headless';
import type { ResolvedIABCopy } from '@inth/sdk/surface-state';
import expandStyles from '@inth/sdk/ui/styles/components/consent-expand';
import iabStyles from '@inth/sdk/ui/styles/components/iab-surface';
import switchStyles from '@inth/sdk/ui/styles/components/switch';

import { ChevronRightIcon } from './chevron-right-icon';
import { SWITCH } from './iab-purpose-item';
import type { IABVendorChoice } from './iab-purpose-item';

/** An ad tech provider's consent choice. */
export interface IABAdTechProviderChoice {
	readonly providerId: number;
	readonly value: boolean;
}

/** A labelled entry of a vendor's details, its text worked out once. */
interface DetailEntry {
	readonly id: number;
	readonly text: string;
	readonly title?: string;
	readonly description?: string;
}

/** What one vendor row renders, computed once per vendor. */
interface VendorRow {
	vendor: ProcessedVendor;
	/** The vendor's id, as the choice maps key it. */
	id: string;
	/** `gvl:<id>` or `custom:<id>`: registered and custom vendors may share an id. */
	key: string;
	/** The row's element id, as React's: `vendor-<id>`. */
	domId: string;
	subtitle: string;
	pills: string[];
	purposes: DetailEntry[];
	legitimateInterestPurposes: DetailEntry[];
	dataCategories: DetailEntry[];
	specialPurposes: DetailEntry[];
	specialFeatures: DetailEntry[];
	features: DetailEntry[];
}

/** A row's key: registered and custom vendors may share an id. */
const vendorRowKey = (vendor: {
	id: HeadlessIABVendorId;
	isCustom?: boolean;
}): string => `${vendor.isCustom ? 'custom' : 'gvl'}:${String(vendor.id)}`;

/**
 * The Vendors tab of the IAB preference centre, as React's
 * `VendorsTabPanel` draws it: a search field and count, then the IAB
 * registered vendors, the publisher's own vendors and the Google ad tech
 * providers, each group under its heading and the notice that says what
 * the group is. Each vendor row folds open to its disclosures; a closed
 * row keeps them in the page, inert, so they fold open with the stock
 * transition.
 *
 * The component sits on the tab panel's own `<div>`, so the page has no
 * wrapper element React lacks.
 *
 * @internal
 */
@Component({
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [...SWITCH, NgTemplateOutlet, ChevronRightIcon],
	selector: 'div[inth-iab-vendor-list]',
	template: `
		@let t = iabT().preferenceCenter;
		@if (selectedVendorId() !== null) {
			<div [attr.class]="cx(iabStyles.selectedBanner)">
				<span>{{ iabT().common.showingSelectedVendor }}</span>
				<button
					type="button"
					[attr.class]="cx(iabStyles.selectedBannerClear)"
					(click)="clearSelection.emit()"
				>
					{{ iabT().common.clearSelection }}
				</button>
			</div>
		} @else {
			<div [attr.class]="cx(iabStyles.searchRow)">
				<input
					type="search"
					[attr.aria-label]="t.vendorList.search"
					[attr.class]="cx(iabStyles.searchInput)"
					[placeholder]="t.vendorList.search"
					[value]="searchTerm()"
					(input)="updateSearch($event)"
				/>
				<span [attr.class]="cx(iabStyles.searchCount)"
					>{{ filteredCount() }}/{{ totalCount() }}</span
				>
			</div>
		}

		@if (filteredCount() === 0) {
			<div [attr.class]="cx(expandStyles.group, iabStyles.groupReset)">
				<p [attr.class]="cx(iabStyles.emptyState)">
					{{
						t.vendorList.noVendorsFound.replace('{searchTerm}', searchTerm())
					}}
				</p>
			</div>
		} @else {
			@if (filteredIABRows().length > 0) {
				<ng-container
					*ngTemplateOutlet="
						vendorGroup;
						context: {
							heading: t.vendorList.iabVendorsHeading,
							notice: t.vendorList.iabVendorsNotice,
							rows: filteredIABRows(),
						}
					"
				/>
			}
			@if (filteredCustomRows().length > 0) {
				<ng-container
					*ngTemplateOutlet="
						vendorGroup;
						context: {
							heading: t.vendorList.customVendorsHeading,
							notice: t.vendorList.customVendorsNotice,
							rows: filteredCustomRows(),
						}
					"
				/>
			}
			@if (filteredAdTechProviders().length > 0) {
				<div>
					<p [attr.class]="cx(iabStyles.sectionHeading)">
						{{ t.vendorList.adTechProvidersHeading }} ({{
							filteredAdTechProviders().length
						}})
					</p>
					@if (t.vendorList.adTechProvidersNotice) {
						<p [attr.class]="cx(iabStyles.legalNote)">
							{{ t.vendorList.adTechProvidersNotice }}
						</p>
					}
					<div [attr.class]="cx(expandStyles.group, iabStyles.groupReset)">
						@for (provider of filteredAdTechProviders(); track provider.id) {
							<div
								[attr.class]="cx(iabStyles.row)"
								[attr.data-testid]="'iab-ad-tech-provider-' + provider.id"
								[attr.id]="'ad-tech-provider-' + provider.id"
							>
								<div [attr.class]="cx(iabStyles.rowMain)">
									<div [attr.class]="cx(iabStyles.rowMeta)">
										<span [attr.class]="cx(iabStyles.rowTitle)">{{
											provider.name
										}}</span>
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
									<ng-container
										*ngTemplateOutlet="
											switchTemplate;
											context: {
												label: t.vendorList.consentFor.replace(
													'{name}',
													provider.name
												),
												checked:
													adTechProviderConsents()['' + provider.id] ?? false,
												kind: 'ad-tech-provider',
												id: provider.id,
											}
										"
									/>
								</div>
							</div>
						}
					</div>
				</div>
			}
		}

		<ng-template
			#vendorGroup
			let-heading="heading"
			let-notice="notice"
			let-rows="rows"
		>
			<div>
				<p [attr.class]="cx(iabStyles.sectionHeading)">
					{{ heading }} ({{ rows.length }})
				</p>
				@if (notice) {
					<p [attr.class]="cx(iabStyles.legalNote)">{{ notice }}</p>
				}
				<div [attr.class]="cx(expandStyles.group, iabStyles.groupReset)">
					@for (row of rows; track row.key) {
						<ng-container
							*ngTemplateOutlet="vendorRow; context: { $implicit: row }"
						/>
					}
				</div>
			</div>
		</ng-template>

		<ng-template
			#vendorRow
			let-row
		>
			@let open = expandedVendors().has(row.key);
			@let vendor = row.vendor;
			<div
				[attr.class]="cx(iabStyles.row)"
				[attr.data-testid]="'iab-vendor-' + row.id"
				[attr.id]="row.domId"
			>
				<div [attr.class]="cx(iabStyles.rowMain)">
					<button
						type="button"
						[attr.aria-expanded]="open ? 'true' : 'false'"
						[attr.class]="cx(iabStyles.rowTrigger)"
						(click)="setExpanded(row.key, !open)"
					>
						<svg
							inth-chevron-right-icon
							[attr.class]="cx(iabStyles.chevron)"
							[expanded]="open"
						></svg>
						<span [attr.class]="cx(iabStyles.rowMeta)">
							<span [attr.class]="cx(iabStyles.rowTitle)"
								>{{ vendor.name }}
								@if (vendor.isCustom) {
									<span [attr.class]="cx(iabStyles.customBadge)">{{
										iabT().common.customPartner
									}}</span>
								}
							</span>
							<span [attr.class]="cx(iabStyles.rowSub)">{{
								row.subtitle
							}}</span>
						</span>
					</button>
					<!-- A vendor that publisher restrictions leave no consent purpose has no consent to give. -->
					@if (vendor.purposes.length > 0) {
						<ng-container
							*ngTemplateOutlet="
								switchTemplate;
								context: {
									label: t.vendorList.consentFor.replace('{name}', vendor.name),
									checked: vendorConsents()[row.id] ?? false,
									kind: 'vendor',
									id: vendor.id,
								}
							"
						/>
					}
				</div>

				<div
					[attr.class]="cx(iabStyles.details)"
					[attr.data-open]="open ? 'true' : 'false'"
					[attr.inert]="open ? null : ''"
				>
					<div [attr.class]="cx(iabStyles.detailsInner)">
						<div [attr.class]="cx(iabStyles.detailsBody)">
							@if (row.pills.length > 0) {
								<div [attr.class]="cx(iabStyles.pills)">
									@for (pill of row.pills; track $index) {
										<span [attr.class]="cx(iabStyles.pill)">{{ pill }}</span>
									}
								</div>
							}

							@if (
								vendor.policyUrl ||
								vendor.legitimateInterestUrl ||
								vendor.deviceStorageDisclosureUrl
							) {
								<div [attr.class]="cx(iabStyles.vendorLinks)">
									<ng-container
										*ngTemplateOutlet="
											vendorLink;
											context: {
												$implicit: vendor.policyUrl,
												label: t.vendorList.privacyPolicy,
											}
										"
									/>
									<ng-container
										*ngTemplateOutlet="
											vendorLink;
											context: {
												$implicit: vendor.legitimateInterestUrl,
												label: t.purposeItem.legitimateInterest,
											}
										"
									/>
									<ng-container
										*ngTemplateOutlet="
											vendorLink;
											context: {
												$implicit: vendor.deviceStorageDisclosureUrl,
												label: t.vendorList.storageDisclosure,
											}
										"
									/>
								</div>
							}

							@if (vendor.legIntPurposes.length > 0) {
								@let allowed = legitimateInterestAllowed(row.id);
								<div [attr.class]="cx(iabStyles.liRow)">
									<span [attr.class]="cx(iabStyles.liLabel)">
										<span>{{ t.purposeItem.legitimateInterest }}</span>
										<span [attr.class]="cx(iabStyles.liHint)">{{
											allowed
												? t.purposeItem.rightToObject
												: t.purposeItem.objected
										}}</span>
									</span>
									<ng-container
										*ngTemplateOutlet="
											switchTemplate;
											context: {
												label:
													vendor.name +
													' — ' +
													t.purposeItem.legitimateInterest,
												checked: allowed,
												kind: 'vendor-li',
												id: vendor.id,
											}
										"
									/>
								</div>
							}

							<ng-container
								*ngTemplateOutlet="
									detailSection;
									context: {
										label: t.vendorList.purposes,
										entries: row.purposes,
									}
								"
							/>
							<ng-container
								*ngTemplateOutlet="
									detailSection;
									context: {
										label: t.vendorList.legitimateInterest,
										entries: row.legitimateInterestPurposes,
									}
								"
							/>
							<ng-container
								*ngTemplateOutlet="
									detailSection;
									context: {
										label: t.vendorList.dataCategories,
										entries: row.dataCategories,
									}
								"
							/>
							@if (row.specialPurposes.length > 0) {
								<div>
									<p [attr.class]="cx(iabStyles.sectionLabel)">
										{{ t.vendorList.specialPurposes }} ({{
											row.specialPurposes.length
										}})
									</p>
									<ul [attr.class]="cx(iabStyles.purposeSubList)">
										@for (entry of row.specialPurposes; track entry.id) {
											<li>{{ entry.text }}</li>
										}
									</ul>
									@if (t.vendorList.requiredNotice) {
										<p [attr.class]="cx(iabStyles.detailsCopy)">
											{{ t.vendorList.requiredNotice }}
										</p>
									}
								</div>
							}
							<ng-container
								*ngTemplateOutlet="
									detailSection;
									context: {
										label: t.vendorList.specialFeatures,
										entries: row.specialFeatures,
									}
								"
							/>
							@if (row.features.length > 0) {
								<div>
									<p [attr.class]="cx(iabStyles.sectionLabel)">
										{{ t.vendorList.features }} ({{ row.features.length }})
									</p>
									<ul [attr.class]="cx(iabStyles.purposeSubList)">
										@for (feature of row.features; track feature.id) {
											<li>
												{{ feature.text }}
												@if (feature.description) {
													<span [attr.class]="cx(iabStyles.featureDesc)">
														{{ feature.description }}</span
													>
												}
											</li>
										}
									</ul>
									<!-- TCF policy check 14: Features always carry the standard explanation. -->
									<p
										[attr.class]="cx(iabStyles.detailsCopy)"
										[attr.data-testid]="
											'vendor-' + row.id + '-features-standard-text'
										"
									>
										{{ resolvedFeaturesStandardText() }}
									</p>
								</div>
							}
						</div>
					</div>
				</div>
			</div>
		</ng-template>

		<ng-template
			#detailSection
			let-label="label"
			let-entries="entries"
		>
			@if (entries.length > 0) {
				<div>
					<p [attr.class]="cx(iabStyles.sectionLabel)">
						{{ label }} ({{ entries.length }})
					</p>
					<ul [attr.class]="cx(iabStyles.purposeSubList)">
						@for (entry of entries; track entry.id) {
							<li [attr.title]="entry.title ?? null">{{ entry.text }}</li>
						}
					</ul>
				</div>
			}
		</ng-template>

		<ng-template
			#vendorLink
			let-href
			let-label="label"
		>
			@if (href) {
				<a
					[attr.class]="cx(iabStyles.vendorLink)"
					[attr.href]="href"
					rel="noopener noreferrer"
					target="_blank"
				>
					<span>{{ label }}</span>
					<svg
						aria-hidden="true"
						fill="none"
						height="12"
						stroke="currentColor"
						stroke-linecap="round"
						stroke-linejoin="round"
						stroke-width="2"
						viewBox="0 0 24 24"
						width="12"
					>
						<path d="M15 3h6v6" />
						<path d="M10 14 21 3" />
						<path
							d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"
						/>
					</svg>
				</a>
			}
		</ng-template>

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
export class IABVendorList {
	readonly #host = inject<ElementRef<HTMLElement>>(ElementRef);
	readonly #browser = isPlatformBrowser(inject(PLATFORM_ID));
	readonly #injector = inject(Injector);

	/** The vendor list, after publisher restrictions. */
	readonly vendorData = input<GlobalVendorList | null>(null);
	/** Consent per vendor, keyed by vendor id. */
	readonly vendorConsents = input<Readonly<Record<string, boolean>>>({});
	/** Show only this vendor, as picked on the purposes tab. */
	readonly selectedVendorId = input<HeadlessIABVendorId | null>(null);
	/** Publisher-declared non-IAB vendors. */
	readonly customVendors = input<readonly NonIABVendor[]>([]);
	/** Draft and vendor list the legitimate interest switches read. */
	readonly legitimateInterests = input<IABLegitimateInterestState | null>(null);
	/** Google ad tech providers disclosed for Additional Consent. */
	readonly adTechProviders = input<readonly AdTechProvider[]>([]);
	/** Consent per ad tech provider, keyed by provider id. */
	readonly adTechProviderConsents = input<Readonly<Record<string, boolean>>>(
		{}
	);
	/** The IAB standard text under a vendor's Features, when the dialog has one. */
	readonly featuresStandardText = input<string | undefined>(undefined);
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
	/** A vendor's legitimate interest switch changed. `value` is whether LI is allowed. */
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

	/** Every vendor's row data, sorted by name, worked out once per list change. */
	readonly #rows = computed((): VendorRow[] => {
		const registered = this.#iabVendors();
		const registeredIds = new Set(
			registered.map((vendor) => String(vendor.id))
		);
		const vendors = [...registered, ...this.#customVendors()].sort((a, b) =>
			a.name.localeCompare(b.name)
		);
		const data = this.vendorData();
		const t = this.iabT().preferenceCenter.vendorList;
		const retained = (days: number | undefined): string =>
			days
				? ` (${(t.retainedDays ?? t.retention).replace('{days}', String(days))})`
				: '';
		const purposeName = (id: number): string =>
			data?.purposes?.[id]?.name ??
			t.purposeFallback.replace('{id}', String(id));
		return vendors.map((vendor) => {
			const id = String(vendor.id);
			const standardRetention = vendor.dataRetention?.stdRetention;
			const purposeEntry = (purposeId: number): DetailEntry => ({
				id: purposeId,
				text:
					purposeName(purposeId) +
					retained(
						vendor.dataRetention?.purposes?.[purposeId] ?? standardRetention
					),
			});
			const maxAge = formatVendorMaxAge(
				vendor.cookieMaxAgeSeconds,
				vendor.cookieRefresh,
				t
			);
			const pills = [
				vendor.usesCookies ? t.usesCookies : '',
				vendor.usesNonCookieAccess ? t.nonCookieAccess : '',
				maxAge ?? '',
				standardRetention
					? t.retention.replace('{days}', String(standardRetention))
					: '',
			].filter(Boolean);
			return {
				dataCategories: (vendor.dataDeclaration ?? []).map((categoryId) => {
					const category = data?.dataCategories?.[categoryId];
					return {
						id: categoryId,
						text:
							category?.name ??
							t.dataCategoryFallback.replace('{id}', String(categoryId)),
						title: category?.description,
					};
				}),
				// A custom vendor that shares a registered vendor's id keeps a row
				// of its own.
				domId:
					vendor.isCustom && registeredIds.has(id)
						? `vendor-custom-${id}`
						: `vendor-${id}`,
				features: (vendor.features ?? []).flatMap((featureId) => {
					const feature = data?.features?.[featureId];
					return feature
						? [
								{
									description: feature.description,
									id: feature.id,
									text: feature.name,
								},
							]
						: [];
				}),
				id,
				key: vendorRowKey(vendor),
				legitimateInterestPurposes: vendor.legIntPurposes.map(purposeEntry),
				pills,
				purposes: vendor.purposes.map(purposeEntry),
				specialFeatures: vendor.specialFeatures.flatMap((featureId) => {
					const feature = data?.specialFeatures?.[featureId];
					return feature ? [{ id: feature.id, text: feature.name }] : [];
				}),
				specialPurposes: vendor.specialPurposes.flatMap((purposeId) => {
					const purpose = data?.specialPurposes?.[purposeId];
					return purpose
						? [
								{
									id: purpose.id,
									text:
										purpose.name +
										retained(
											vendor.dataRetention?.specialPurposes?.[purpose.id] ??
												standardRetention
										),
								},
							]
						: [];
				}),
				subtitle: formatVendorSubtitle(
					vendor.purposes.length,
					vendor.legIntPurposes.length,
					t
				),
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
	protected readonly resolvedFeaturesStandardText = computed(
		() =>
			this.featuresStandardText() ??
			this.vendorData()?.standardTexts?.features ??
			this.iabT().preferenceCenter.features?.description ??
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
					this.#host.nativeElement
						.querySelector(`[id="${row.domId}"]`)
						?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
				},
				{ injector: this.#injector }
			);
			onCleanup(() => scroll.destroy());
		});
	}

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
	protected legitimateInterestAllowed(vendorId: string): boolean {
		return isLegitimateInterestAllowed(
			this.legitimateInterests(),
			'vendor',
			vendorId
		);
	}

	/** @internal */
	protected onSwitch(
		kind: 'vendor' | 'vendor-li' | 'ad-tech-provider',
		id: HeadlessIABVendorId,
		value: boolean
	): void {
		if (kind === 'vendor') {
			this.vendorToggle.emit({ value, vendorId: id });
		} else if (kind === 'vendor-li') {
			this.vendorLegitimateInterestToggle.emit({ value, vendorId: id });
		} else {
			this.adTechProviderToggle.emit({ providerId: Number(id), value });
		}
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
