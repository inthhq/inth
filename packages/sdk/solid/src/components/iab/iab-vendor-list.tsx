import type { AdTechProvider, GlobalVendorList } from '@inth/sdk/engine';
import {
	formatVendorMaxAge,
	formatVendorSubtitle,
	isLegitimateInterestAllowed,
} from '@inth/sdk/iab/headless';
import type {
	HeadlessIABProcessedVendor,
	HeadlessIABVendorId,
} from '@inth/sdk/iab/headless';
import expandStyles from '@inth/sdk/ui/styles/components/consent-expand';
import iabStyles from '@inth/sdk/ui/styles/components/iab-surface';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, For, Show } from 'solid-js';
import type { Component } from 'solid-js';

import { ariaBoolean } from '../../primitives/dom-props';
import { useIABPanel } from './iab-panel-context';
import { ChevronIcon, IABSwitch, VendorExternalLink } from './iab-parts';

const EMPTY_AD_TECH_PROVIDERS: readonly AdTechProvider[] = [];

interface NamedEntry {
	id: number;
	name: string;
	description?: string;
}

/** The entries of one GVL table that a vendor declares, in its order. */
const declared = function declared(
	table: Record<number, NamedEntry> | undefined,
	ids: readonly number[] | undefined
): NamedEntry[] {
	return (ids ?? [])
		.map((id) => table?.[id])
		.filter((entry): entry is NamedEntry => Boolean(entry));
};

const VendorSection: Component<{
	label: string;
	count: number;
	children: JSX.Element;
}> = (props) => {
	const panel = useIABPanel();
	return (
		<div>
			<p class={panel.cls(iabStyles.sectionLabel)}>
				{`${props.label} (${props.count})`}
			</p>
			{props.children}
		</div>
	);
};

const VendorItem: Component<{
	vendor: HeadlessIABProcessedVendor;
	gvl: GlobalVendorList | null;
	featuresStandardText: string | undefined;
	purposeNames: Record<number, string>;
	defaultOpen: boolean;
}> = (props) => {
	const panel = useIABPanel();
	// A vendor picked on the Purposes tab opens; closing it by hand sticks.
	const [open, setOpen] = createSignal<boolean>((previous) =>
		props.defaultOpen ? true : (previous ?? false)
	);
	const vendorList = () => panel.copy().preferenceCenter.vendorList;
	const purposeItem = () => panel.copy().preferenceCenter.purposeItem;
	const key = () => String(props.vendor.id);
	const hasLegitimateInterest = () => props.vendor.legIntPurposes.length > 0;
	const legitimateInterestAllowed = () =>
		isLegitimateInterestAllowed(panel.state(), 'vendor', props.vendor.id);
	const maxAge = () =>
		formatVendorMaxAge(
			props.vendor.cookieMaxAgeSeconds,
			props.vendor.cookieRefresh,
			vendorList()
		);
	const standardRetention = () => props.vendor.dataRetention?.stdRetention;
	const retained = (days: number | undefined): string =>
		days
			? ` (${vendorList().retainedDays.replace('{days}', String(days))})`
			: '';
	const purposeLabel = (purposeId: number): string =>
		(props.purposeNames[purposeId] ??
			vendorList().purposeFallback.replace('{id}', String(purposeId))) +
		retained(
			props.vendor.dataRetention?.purposes?.[purposeId] ?? standardRetention()
		);
	const specialPurposes = () =>
		declared(props.gvl?.specialPurposes, props.vendor.specialPurposes);
	const specialFeatures = () =>
		declared(props.gvl?.specialFeatures, props.vendor.specialFeatures);
	const features = () => declared(props.gvl?.features, props.vendor.features);
	const dataDeclaration = () => props.vendor.dataDeclaration ?? [];

	return (
		<div
			{...panel.slot('iab-vendor-list.row', iabStyles.row)}
			data-testid={`iab-vendor-${props.vendor.id}`}
			id={`vendor-${key()}`}
		>
			<div {...panel.slot('iab-vendor-list.rowHeader', iabStyles.rowMain)}>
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
					<span class={panel.cls(iabStyles.rowMeta)}>
						<span class={panel.cls(iabStyles.rowTitle)}>
							{props.vendor.name}
							<Show when={props.vendor.isCustom}>
								<span class={panel.cls(iabStyles.customBadge)}>
									{panel.copy().common.customPartner}
								</span>
							</Show>
						</span>
						<span class={panel.cls(iabStyles.rowSub)}>
							{formatVendorSubtitle(
								props.vendor.purposes.length,
								props.vendor.legIntPurposes.length,
								vendorList()
							)}
						</span>
					</span>
				</button>
				<Show when={props.vendor.purposes.length > 0}>
					<IABSwitch
						label={panel
							.copy()
							.preferenceCenter.vendorList.consentFor.replace(
								'{name}',
								props.vendor.name
							)}
						checked={panel.state()?.vendorConsents[key()] ?? false}
						onChange={(next) =>
							panel.controls.setVendorConsent(props.vendor.id, next)
						}
					/>
				</Show>
			</div>

			<div
				class={panel.cls(iabStyles.details)}
				data-open={ariaBoolean(open())}
				inert={!open()}
			>
				<div class={panel.cls(iabStyles.detailsInner)}>
					<div
						{...panel.slot('iab-vendor-list.rowContent', iabStyles.detailsBody)}
					>
						<Show
							when={
								props.vendor.usesCookies ||
								props.vendor.usesNonCookieAccess ||
								maxAge() ||
								standardRetention()
							}
						>
							<div class={panel.cls(iabStyles.pills)}>
								<Show when={props.vendor.usesCookies}>
									<span class={panel.cls(iabStyles.pill)}>
										{vendorList().usesCookies}
									</span>
								</Show>
								<Show when={props.vendor.usesNonCookieAccess}>
									<span class={panel.cls(iabStyles.pill)}>
										{vendorList().nonCookieAccess}
									</span>
								</Show>
								<Show when={maxAge()}>
									<span class={panel.cls(iabStyles.pill)}>{maxAge()}</span>
								</Show>
								<Show when={standardRetention()}>
									<span class={panel.cls(iabStyles.pill)}>
										{vendorList().retention.replace(
											'{days}',
											String(standardRetention())
										)}
									</span>
								</Show>
							</div>
						</Show>

						<Show
							when={
								props.vendor.policyUrl ||
								props.vendor.legitimateInterestUrl ||
								props.vendor.deviceStorageDisclosureUrl
							}
						>
							<div class={panel.cls(iabStyles.vendorLinks)}>
								<VendorExternalLink
									href={props.vendor.policyUrl}
									label={vendorList().privacyPolicy}
								/>
								<VendorExternalLink
									href={props.vendor.legitimateInterestUrl}
									label={purposeItem().legitimateInterest}
								/>
								<VendorExternalLink
									href={props.vendor.deviceStorageDisclosureUrl}
									label={vendorList().storageDisclosure}
								/>
							</div>
						</Show>

						<Show when={hasLegitimateInterest()}>
							<div class={panel.cls(iabStyles.liRow)}>
								<span class={panel.cls(iabStyles.liLabel)}>
									<span>{purposeItem().legitimateInterest}</span>
									<span class={panel.cls(iabStyles.liHint)}>
										{legitimateInterestAllowed()
											? purposeItem().rightToObject
											: purposeItem().objected}
									</span>
								</span>
								<IABSwitch
									label={`${props.vendor.name} — ${purposeItem().legitimateInterest}`}
									checked={legitimateInterestAllowed()}
									onChange={(next) =>
										panel.controls.setVendorLegitimateInterest(
											props.vendor.id,
											next
										)
									}
								/>
							</div>
						</Show>

						<Show when={props.vendor.purposes.length > 0}>
							<VendorSection
								label={vendorList().purposes}
								count={props.vendor.purposes.length}
							>
								<ul class={panel.cls(iabStyles.purposeSubList)}>
									<For each={props.vendor.purposes}>
										{(purposeId) => <li>{purposeLabel(purposeId)}</li>}
									</For>
								</ul>
							</VendorSection>
						</Show>

						<Show when={hasLegitimateInterest()}>
							<VendorSection
								label={vendorList().legitimateInterest}
								count={props.vendor.legIntPurposes.length}
							>
								<ul class={panel.cls(iabStyles.purposeSubList)}>
									<For each={props.vendor.legIntPurposes}>
										{(purposeId) => <li>{purposeLabel(purposeId)}</li>}
									</For>
								</ul>
							</VendorSection>
						</Show>

						<Show when={dataDeclaration().length > 0}>
							<VendorSection
								label={vendorList().dataCategories}
								count={dataDeclaration().length}
							>
								<ul class={panel.cls(iabStyles.purposeSubList)}>
									<For each={dataDeclaration()}>
										{(categoryId) => (
											<li
												title={
													props.gvl?.dataCategories?.[categoryId]?.description
												}
											>
												{props.gvl?.dataCategories?.[categoryId]?.name ??
													vendorList().dataCategoryFallback.replace(
														'{id}',
														String(categoryId)
													)}
											</li>
										)}
									</For>
								</ul>
							</VendorSection>
						</Show>

						<Show when={specialPurposes().length > 0}>
							<VendorSection
								label={vendorList().specialPurposes}
								count={specialPurposes().length}
							>
								<ul class={panel.cls(iabStyles.purposeSubList)}>
									<For each={specialPurposes()}>
										{(purpose) => (
											<li>
												{purpose.name +
													retained(
														props.vendor.dataRetention?.specialPurposes?.[
															purpose.id
														] ?? standardRetention()
													)}
											</li>
										)}
									</For>
								</ul>
								<Show when={vendorList().requiredNotice}>
									<p class={panel.cls(iabStyles.detailsCopy)}>
										{vendorList().requiredNotice}
									</p>
								</Show>
							</VendorSection>
						</Show>

						<Show when={specialFeatures().length > 0}>
							<VendorSection
								label={vendorList().specialFeatures}
								count={specialFeatures().length}
							>
								<ul class={panel.cls(iabStyles.purposeSubList)}>
									<For each={specialFeatures()}>
										{(feature) => <li>{feature.name}</li>}
									</For>
								</ul>
							</VendorSection>
						</Show>

						<Show when={features().length > 0}>
							<VendorSection
								label={vendorList().features}
								count={features().length}
							>
								<ul class={panel.cls(iabStyles.purposeSubList)}>
									<For each={features()}>
										{(feature) => (
											<li>
												{feature.name}
												<Show when={feature.description}>
													<span class={panel.cls(iabStyles.featureDesc)}>
														{` ${feature.description}`}
													</span>
												</Show>
											</li>
										)}
									</For>
								</ul>
								<p
									class={panel.cls(iabStyles.detailsCopy)}
									data-testid={`vendor-${key()}-features-standard-text`}
								>
									{props.featuresStandardText}
								</p>
							</VendorSection>
						</Show>
					</div>
				</div>
			</div>
		</div>
	);
};

const AdTechProviderItem: Component<{ provider: AdTechProvider }> = (props) => {
	const panel = useIABPanel();
	return (
		<div
			{...panel.slot('iab-vendor-list.row', iabStyles.row)}
			data-testid={`iab-ad-tech-provider-${props.provider.id}`}
			id={`ad-tech-provider-${props.provider.id}`}
		>
			<div {...panel.slot('iab-vendor-list.rowHeader', iabStyles.rowMain)}>
				<div class={panel.cls(iabStyles.rowMeta)}>
					<span class={panel.cls(iabStyles.rowTitle)}>
						{props.provider.name}
					</span>
					<VendorExternalLink
						href={props.provider.policyUrl}
						label={panel.copy().preferenceCenter.vendorList.privacyPolicy}
					/>
				</div>
				<IABSwitch
					label={panel
						.copy()
						.preferenceCenter.vendorList.consentFor.replace(
							'{name}',
							props.provider.name
						)}
					checked={
						panel.state()?.adTechProviderConsents?.[
							String(props.provider.id)
						] ?? false
					}
					onChange={(next) =>
						panel.controls.setAdTechProviderConsent(props.provider.id, next)
					}
				/>
			</div>
		</div>
	);
};

/** Props for {@link IABVendorList}. */
export interface IABVendorListProps {
	/** The tab panel's `id`, which its tab names in `aria-controls`. */
	id: string;
	/** The `id` of the tab that labels the panel. */
	labelledBy: string;
	/** GVL and custom vendors, sorted by name. */
	vendors: readonly HeadlessIABProcessedVendor[];
	/** The vendor list after publisher restrictions, for the vendors' tables. */
	gvl: GlobalVendorList | null;
	/** The IAB standard text under a vendor's Features. */
	featuresStandardText: string | undefined;
	/** Purpose names by id. */
	purposeNames: Record<number, string>;
	/** The vendor picked on the Purposes tab; the list shows only it. */
	selectedVendorId: HeadlessIABVendorId | null;
	/** Called when the visitor clears that pick. */
	onClearSelectedVendor: () => void;
}

/**
 * The Vendors tab of the IAB preference centre: a search field, then the
 * IAB vendors, the publisher's own vendors and the Google ad tech
 * providers, each a row that folds open to its disclosures.
 *
 * It needs an `IABFoldingPanel` above it.
 *
 * @internal
 */
export const IABVendorList: Component<IABVendorListProps> = (props) => {
	const panel = useIABPanel();
	const [query, setQuery] = createSignal('');
	const vendorList = () => panel.copy().preferenceCenter.vendorList;
	const adTechProviders = createMemo(
		() => panel.state()?.adTechProviders ?? EMPTY_AD_TECH_PROVIDERS
	);
	const search = () => query().trim().toLowerCase();

	const filteredVendors = createMemo(() => {
		const selected = props.selectedVendorId;
		if (selected !== null) {
			return props.vendors.filter(
				(vendor) => String(vendor.id) === String(selected)
			);
		}
		const term = search();
		return term
			? props.vendors.filter((vendor) =>
					vendor.name.toLowerCase().includes(term)
				)
			: props.vendors;
	});
	// A vendor picked on the Purposes tab is never an ad tech provider:
	// providers process no TCF purposes.
	const filteredProviders = createMemo(() => {
		if (props.selectedVendorId !== null) {
			return EMPTY_AD_TECH_PROVIDERS;
		}
		const term = search();
		return term
			? adTechProviders().filter((provider) =>
					provider.name.toLowerCase().includes(term)
				)
			: adTechProviders();
	});
	const iabVendors = createMemo(() =>
		filteredVendors().filter((vendor) => !vendor.isCustom)
	);
	const customVendors = createMemo(() =>
		filteredVendors().filter((vendor) => vendor.isCustom)
	);
	const totalCount = () => props.vendors.length + adTechProviders().length;
	const filteredCount = () =>
		filteredVendors().length + filteredProviders().length;

	const vendorGroup = (
		heading: () => string,
		notice: () => string | undefined,
		vendors: () => HeadlessIABProcessedVendor[]
	) => (
		<Show when={vendors().length > 0}>
			<div>
				<p class={panel.cls(iabStyles.sectionHeading)}>
					{`${heading()} (${vendors().length})`}
				</p>
				<Show when={notice()}>
					<p class={panel.cls(iabStyles.legalNote)}>{notice()}</p>
				</Show>
				<div class={panel.cls(expandStyles.group, iabStyles.groupReset)}>
					<For
						each={vendors()}
						keyed={(vendor) => String(vendor.id)}
					>
						{(vendor) => (
							<VendorItem
								vendor={vendor()}
								gvl={props.gvl}
								featuresStandardText={props.featuresStandardText}
								purposeNames={props.purposeNames}
								defaultOpen={
									props.selectedVendorId !== null &&
									String(vendor().id) === String(props.selectedVendorId)
								}
							/>
						)}
					</For>
				</div>
			</div>
		</Show>
	);

	return (
		<div
			{...panel.slot('iab-vendor-list.root')}
			aria-labelledby={props.labelledBy}
			id={props.id}
			role="tabpanel"
		>
			<Show
				when={props.selectedVendorId === null}
				fallback={
					<div
						{...panel.slot(
							'iab-vendor-list.selectedVendor',
							iabStyles.selectedBanner
						)}
					>
						<span>{panel.copy().common.showingSelectedVendor}</span>
						<button
							class={panel.cls(iabStyles.selectedBannerClear)}
							onClick={() => props.onClearSelectedVendor()}
							type="button"
						>
							{panel.copy().common.clearSelection}
						</button>
					</div>
				}
			>
				<div {...panel.slot('iab-vendor-list.header', iabStyles.searchRow)}>
					<input
						{...panel.slot('iab-vendor-list.search', iabStyles.searchInput)}
						aria-label={vendorList().search}
						onInput={(event) => setQuery(event.currentTarget.value)}
						placeholder={vendorList().search}
						type="search"
						value={query()}
					/>
					<span class={panel.cls(iabStyles.searchCount)}>
						{`${filteredCount()}/${totalCount()}`}
					</span>
				</div>
			</Show>

			<Show
				when={filteredCount() > 0}
				fallback={
					<div class={panel.cls(expandStyles.group, iabStyles.groupReset)}>
						<p class={panel.cls(iabStyles.emptyState)}>
							{vendorList().noVendorsFound.replace('{searchTerm}', query())}
						</p>
					</div>
				}
			>
				{vendorGroup(
					() => vendorList().iabVendorsHeading,
					() => vendorList().iabVendorsNotice,
					iabVendors
				)}
				{vendorGroup(
					() => vendorList().customVendorsHeading,
					() => vendorList().customVendorsNotice,
					customVendors
				)}
				<Show when={filteredProviders().length > 0}>
					<div>
						<p class={panel.cls(iabStyles.sectionHeading)}>
							{`${vendorList().adTechProvidersHeading} (${filteredProviders().length})`}
						</p>
						<Show when={vendorList().adTechProvidersNotice}>
							<p class={panel.cls(iabStyles.legalNote)}>
								{vendorList().adTechProvidersNotice}
							</p>
						</Show>
						<div class={panel.cls(expandStyles.group, iabStyles.groupReset)}>
							<For
								each={filteredProviders()}
								keyed={(provider) => provider.id}
							>
								{(provider) => <AdTechProviderItem provider={provider()} />}
							</For>
						</div>
					</div>
				</Show>
			</Show>
		</div>
	);
};
