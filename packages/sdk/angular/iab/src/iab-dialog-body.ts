import { isPlatformBrowser } from '@angular/common';
import type { ElementRef } from '@angular/core';
import {
	afterRenderEffect,
	ChangeDetectionStrategy,
	Component,
	computed,
	effect,
	inject,
	input,
	output,
	PLATFORM_ID,
	signal,
	viewChild,
} from '@angular/core';
import {
	ConsentManager,
	ConsentStyles,
	SURFACE_SCOPES,
	ɵNoStyleScope as NoStyleScope,
	ɵresolveNoStyle as resolveNoStyle,
} from '@inth/angular';
import {
	Tabs,
	TabsContent,
	TabsList,
	TabsTrigger,
} from '@inth/angular/primitives';
import {
	applyPublisherRestrictionsToGVL,
	formatIABConsentStorage,
	resolveIABDialogDisplayModel,
} from '@inth/sdk/iab/headless';
import type { HeadlessIABVendorId } from '@inth/sdk/iab/headless';
import { resolveIABCopy } from '@inth/sdk/surface-state';
import { attachScrollFades } from '@inth/sdk/ui/primitives/surface';
import expandStyles from '@inth/sdk/ui/styles/components/consent-expand';
import iabStyles from '@inth/sdk/ui/styles/components/iab-surface';
import * as widgetSheet from '@inth/sdk/ui/styles/sheets/widget-deferred';

import { ChevronRightIcon } from './chevron-right-icon';
import { IABFeatureItem } from './iab-feature-item';
import { IABPurposeItem } from './iab-purpose-item';
import type { IABPurposeChoice, IABVendorChoice } from './iab-purpose-item';
import { IABStackItem } from './iab-stack-item';
import { IABVendorList } from './iab-vendor-list';
import type { IABAdTechProviderChoice } from './iab-vendor-list';

/** A tab of the IAB preference centre. */
export type IABPreferenceTab = 'purposes' | 'vendors';

const FOLDING_SHEETS = [widgetSheet] as const;

/**
 * The expanded Purposes & Vendors preference centre, imported on demand by
 * `<inth-iab-consent-banner>` so its code and switch/vendor-list rules stay
 * out of the initial load.
 *
 * @internal
 */
@Component({
	changeDetection: ChangeDetectionStrategy.OnPush,
	host: { style: 'display: contents' },
	imports: [
		ChevronRightIcon,
		IABFeatureItem,
		IABPurposeItem,
		IABStackItem,
		IABVendorList,
		Tabs,
		TabsContent,
		TabsList,
		TabsTrigger,
	],
	providers: [NoStyleScope],
	selector: 'inth-iab-folding-body',
	template: `
		@let iabT = translations();
		@let pc = iabT.preferenceCenter;
		@let state = iab();
		<div
			inthTabs
			[value]="activeTab()"
			(valueChange)="selectTab($event)"
			style="display: contents"
		>
			<div [attr.class]="cx(gutterClass(), iabStyles.tabBarWrap)">
				<div
					inthTabsList
					[attr.aria-label]="pc.title"
					[attr.class]="cx(iabStyles.tabBar)"
				>
					<button
						inthTabsTrigger
						value="purposes"
						[attr.class]="cx(iabStyles.tab)"
						data-testid="iab-folding-tab-purposes"
					>
						<span>{{ pc.tabs.purposes }}</span>
						@if (!isLoading()) {
							<span [attr.class]="cx(iabStyles.tabCount)">
								({{ display().purposeTabCount }})
							</span>
						}
					</button>
					<button
						inthTabsTrigger
						value="vendors"
						[attr.class]="cx(iabStyles.tab)"
						data-testid="iab-folding-tab-vendors"
					>
						<span>{{ pc.tabs.vendors }}</span>
						@if (!isLoading()) {
							<span [attr.class]="cx(iabStyles.tabCount)">
								({{ display().vendorTabCount }})
							</span>
						}
					</button>
				</div>
			</div>

			<div
				#scroll
				[attr.class]="cx(expandStyles.scroll)"
				tabindex="-1"
			>
				<div
					inthTabsContent
					value="purposes"
				>
					@if (isLoading()) {
						<div [attr.class]="cx(iabStyles.loadingState)">
							<p>{{ iabT.common.loading }}</p>
						</div>
					} @else if (display().isReady && state) {
						<div [attr.class]="cx(iabStyles.sectionStack)">
							<div [attr.class]="cx(expandStyles.group, iabStyles.groupReset)">
								@for (row of display().consentRows; track row.testId) {
									@if (row.kind === 'stack') {
										<inth-iab-stack-item
											[stack]="row"
											[consents]="state.purposeConsents"
											[vendorConsents]="state.vendorConsents"
											[adTechProviderConsents]="
												state.adTechProviderConsents ?? {}
											"
											[legitimateInterests]="state"
											[purposeObjection]="true"
											[vendorObjection]="true"
											[noStyle]="resolvedNoStyle()"
											[iabT]="iabT"
											(purposeToggle)="setPurposeConsent($event)"
											(vendorToggle)="setVendorConsent($event)"
											(vendorClick)="showVendor($event)"
											(vendorLegitimateInterestToggle)="
												setVendorLegitimateInterest($event)
											"
											(purposeLegitimateInterestToggle)="
												setPurposeObjection($event)
											"
											(adTechProviderToggle)="setAdTechProviderConsent($event)"
										/>
									} @else if (row.toggle === 'special-feature') {
										<inth-iab-purpose-item
											[purpose]="row"
											[testId]="row.testId"
											[isEnabled]="state.specialFeatureOptIns[row.id] ?? false"
											[vendorConsents]="state.vendorConsents"
											[adTechProviderConsents]="
												state.adTechProviderConsents ?? {}
											"
											[legitimateInterests]="state"
											[vendorObjection]="true"
											[noStyle]="resolvedNoStyle()"
											[iabT]="iabT"
											(purposeToggle)="setSpecialFeatureOptIn(row.id, $event)"
											(vendorToggle)="setVendorConsent($event)"
											(vendorClick)="showVendor($event)"
											(vendorLegitimateInterestToggle)="
												setVendorLegitimateInterest($event)
											"
											(adTechProviderToggle)="setAdTechProviderConsent($event)"
										/>
									} @else {
										<inth-iab-purpose-item
											[purpose]="row"
											[testId]="row.testId"
											[isEnabled]="state.purposeConsents[row.id] ?? false"
											[vendorConsents]="state.vendorConsents"
											[adTechProviderConsents]="
												state.adTechProviderConsents ?? {}
											"
											[legitimateInterests]="state"
											[purposeObjection]="true"
											[vendorObjection]="true"
											[noStyle]="resolvedNoStyle()"
											[iabT]="iabT"
											(purposeToggle)="
												setPurposeConsent({
													purposeId: row.id,
													value: $event,
												})
											"
											(vendorToggle)="setVendorConsent($event)"
											(vendorClick)="showVendor($event)"
											(vendorLegitimateInterestToggle)="
												setVendorLegitimateInterest($event)
											"
											(purposeLegitimateInterestToggle)="
												setPurposeObjection($event)
											"
											(adTechProviderToggle)="setAdTechProviderConsent($event)"
										/>
									}
								}
							</div>

							@if (display().essentialRows.length > 0) {
								<div [attr.class]="cx(iabStyles.secondarySection)">
									<button
										type="button"
										[attr.aria-expanded]="specialPurposesExpanded()"
										[attr.class]="cx(iabStyles.secondaryTrigger)"
										(click)="toggleSpecialPurposes()"
									>
										<span>
											{{ pc.specialPurposes.title }}
											({{ display().essentialRows.length }}) ·
											{{ iabT.common.alwaysOn }}
										</span>
										<svg
											inth-chevron-right-icon
											[attr.class]="cx(iabStyles.chevron)"
											[expanded]="specialPurposesExpanded()"
										></svg>
									</button>

									@if (specialPurposesExpanded()) {
										<div [attr.class]="cx(iabStyles.secondaryBody)">
											@for (row of display().essentialRows; track row.testId) {
												<inth-iab-purpose-item
													[purpose]="row"
													[testId]="row.testId"
													[isEnabled]="true"
													[isLocked]="true"
													[vendorConsents]="state.vendorConsents"
													[noStyle]="resolvedNoStyle()"
													[iabT]="iabT"
													(vendorToggle)="setVendorConsent($event)"
													(vendorClick)="showVendor($event)"
												/>
											}
										</div>
									}
								</div>
							}

							<!-- Features: informational, no controls (TCF Policies v5.0.b) -->
							@if (display().featureRows.length > 0) {
								<section
									[attr.aria-label]="pc.features.title"
									[attr.class]="cx(iabStyles.secondarySection)"
									data-testid="iab-consent-dialog-features"
								>
									<p [attr.class]="cx(iabStyles.featuresCopy)">
										{{
											display().featuresStandardText ?? pc.features.description
										}}
									</p>
									<div [attr.class]="cx(iabStyles.secondaryBody)">
										@for (row of display().featureRows; track row.testId) {
											<inth-iab-feature-item
												[feature]="row"
												[testId]="row.testId"
												[noStyle]="resolvedNoStyle()"
												[iabT]="iabT"
											/>
										}
									</div>
								</section>
							}

							@if (consentStorage(); as storage) {
								<p [attr.class]="cx(iabStyles.consentNotice)">
									{{ storage }}
								</p>
							}
						</div>
					}
				</div>

				<div
					inthTabsContent
					value="vendors"
				>
					@if (state && vendorsVisited()) {
						<inth-iab-vendor-list
							[vendorData]="vendorData()"
							[purposes]="display().data.purposes"
							[vendorConsents]="state.vendorConsents"
							[selectedVendorId]="selectedVendorId()"
							[customVendors]="state.nonIABVendors"
							[legitimateInterests]="state"
							[vendorObjection]="true"
							[adTechProviders]="state.adTechProviders ?? []"
							[adTechProviderConsents]="state.adTechProviderConsents ?? {}"
							[noStyle]="resolvedNoStyle()"
							[iabT]="iabT"
							[language]="language()"
							(vendorToggle)="setVendorConsent($event)"
							(vendorLegitimateInterestToggle)="
								setVendorLegitimateInterest($event)
							"
							(adTechProviderToggle)="setAdTechProviderConsent($event)"
							(clearSelection)="selectedVendorId.set(null)"
						/>
					}
				</div>
			</div>
		</div>
	`,
})
export class IABFoldingBody {
	readonly #consent = inject(ConsentManager);
	readonly #styles = inject(ConsentStyles);
	readonly #browser = isPlatformBrowser(inject(PLATFORM_ID));

	/** Active tab (`'purposes'` or `'vendors'`). */
	readonly activeTab = input<IABPreferenceTab>('purposes');
	/** Emits when the visitor switches tabs or clicks a vendor link. */
	readonly activeTabChange = output<IABPreferenceTab>();
	/** Drop the stock classes. */
	readonly noStyle = input<boolean | undefined>(undefined);
	/** Container header gutter class so the tab bar aligns with the header. */
	readonly gutterClass = input<string | undefined>(undefined);

	/** @internal */
	protected readonly iabStyles = iabStyles;
	/** @internal */
	protected readonly expandStyles = expandStyles;

	/** @internal */
	protected readonly iab = this.#consent.iab;
	/** @internal */
	protected readonly resolvedNoStyle = resolveNoStyle(this.noStyle);
	/** @internal */
	protected readonly translations = computed(() =>
		resolveIABCopy(this.#consent.copy())
	);
	/** @internal */
	protected readonly language = computed(() => {
		const wording = this.#consent.wording() as { language?: string } | null;
		return (
			wording?.language ??
			this.#consent.overrides().language ??
			this.#consent.options().i18n?.locale ??
			this.#consent.translations()?.language
		);
	});

	/** @internal */
	protected readonly selectedVendorId = signal<HeadlessIABVendorId | null>(
		null
	);
	/** @internal */
	protected readonly specialPurposesExpanded = signal(false);

	/**
	 * The vendor list renders from the first time its tab shows, so opening
	 * preferences does not build a row per vendor of a full GVL up front.
	 *
	 * @internal
	 */
	protected readonly vendorsVisited = computed(() => {
		if (this.activeTab() === 'vendors') {
			this.#vendorsVisited = true;
		}
		return this.#vendorsVisited;
	});
	#vendorsVisited = false;

	/** The rows this surface renders, from the shared display model. @internal */
	protected readonly display = computed(() => {
		const state = this.iab();
		return resolveIABDialogDisplayModel(
			state
				? {
						adTechProviders: state.adTechProviders,
						customVendors: state.nonIABVendors ?? [],
						gvl: state.gvl,
						isLoadingGVL: state.isLoadingGVL,
						publisherRestrictions: state.publisherRestrictions,
					}
				: null
		);
	});

	/** Formatted consent-storage disclosure for the active policy. @internal */
	protected readonly consentStorage = computed(() =>
		formatIABConsentStorage(
			this.translations().preferenceCenter.footer?.consentStorage,
			this.iab()?.consentMaxDays
		)
	);

	/**
	 * The vendor tab reads declarations directly, so give it the ones
	 * publisher restrictions leave.
	 *
	 * @internal
	 */
	protected readonly vendorData = computed(() => {
		const state = this.iab();
		return state?.gvl
			? applyPublisherRestrictionsToGVL(state.gvl, state.publisherRestrictions)
			: null;
	});

	/** @internal */
	protected readonly isLoading = computed(() => {
		const state = this.iab();
		return Boolean(state?.isLoadingGVL || !state?.gvl);
	});

	private readonly scroll = viewChild<ElementRef<HTMLElement>>('scroll');

	constructor() {
		effect(() => {
			this.#styles.ensure(
				FOLDING_SHEETS,
				this.resolvedNoStyle(),
				SURFACE_SCOPES.iabBanner
			);
		});
		if (this.#browser) {
			afterRenderEffect((onCleanup) => {
				const area = this.scroll()?.nativeElement;
				if (!area) {
					return;
				}
				const fades = attachScrollFades(area);
				onCleanup(() => fades());
			});
		}
	}

	/** @internal */
	protected cx(...names: (string | undefined)[]): string | null {
		if (this.resolvedNoStyle()) {
			return null;
		}
		const joined = names
			.filter((name): name is string => Boolean(name))
			.join(' ');
		return joined || null;
	}

	/** @internal */
	protected selectTab(tab: string | null): void {
		if (tab === 'purposes' || tab === 'vendors') {
			this.selectedVendorId.set(null);
			this.activeTabChange.emit(tab);
		}
	}

	/** @internal */
	protected toggleSpecialPurposes(): void {
		this.specialPurposesExpanded.update((open) => !open);
	}

	/** @internal */
	protected setPurposeConsent({ purposeId, value }: IABPurposeChoice): void {
		this.iab()?.setPurposeConsent(purposeId, value);
	}

	/** @internal */
	protected setSpecialFeatureOptIn(featureId: number, value: boolean): void {
		this.iab()?.setSpecialFeatureOptIn(featureId, value);
	}

	/** @internal */
	protected setVendorConsent({ vendorId, value }: IABVendorChoice): void {
		this.iab()?.setVendorConsent(vendorId, value);
	}

	/** @internal */
	protected setAdTechProviderConsent({
		providerId,
		value,
	}: IABAdTechProviderChoice): void {
		this.iab()?.setAdTechProviderConsent(providerId, value);
	}

	/** @internal */
	protected setVendorLegitimateInterest({
		vendorId,
		value,
	}: IABVendorChoice): void {
		this.iab()?.setVendorLegitimateInterest(vendorId, value);
	}

	/** @internal */
	protected setPurposeObjection({ purposeId, value }: IABPurposeChoice): void {
		this.iab()?.setPurposeObjection(purposeId, !value);
	}

	/** @internal */
	protected showVendor(vendorId: HeadlessIABVendorId): void {
		this.selectedVendorId.set(vendorId);
		this.activeTabChange.emit('vendors');
	}
}
