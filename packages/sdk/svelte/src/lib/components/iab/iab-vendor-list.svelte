<script lang="ts">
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
		HeadlessIABVendorId as VendorId,
		IABLegitimateInterestState,
		ProcessedPurpose,
		ProcessedVendor,
	} from '@inth/sdk/iab/headless';
	import type { ResolvedIABCopy } from '@inth/sdk/surface-state';
	import expandStyles from '@inth/sdk/ui/styles/components/consent-expand';
	import iabStyles from '@inth/sdk/ui/styles/components/iab-surface';
	import switchStyles from '@inth/sdk/ui/styles/components/switch';
	import { tick, untrack } from 'svelte';
	import { SvelteMap, SvelteSet } from 'svelte/reactivity';

	import { PreferenceItem, Switch } from '../../primitives';
	import ChevronRightIcon from '../icons/chevron-right-icon.svelte';
	import ExternalLinkIcon from '../icons/external-link-icon.svelte';
	import { cx } from '../parts/surface-parts.model';

	const sw = switchStyles;

	let {
		vendorData,
		purposes,
		vendorConsents,
		onVendorToggle,
		selectedVendorId,
		onClearSelection,
		customVendors = [],
		legitimateInterests,
		onVendorLegitimateInterestToggle,
		adTechProviders = [],
		adTechProviderConsents = {},
		onAdTechProviderToggle,
		noStyle = false,
		iabT,
		language,
	}: {
		vendorData: GlobalVendorList | null;
		purposes: ProcessedPurpose[];
		vendorConsents: Record<string, boolean>;
		onVendorToggle: (vendorId: VendorId, value: boolean) => void;
		selectedVendorId: VendorId | null;
		onClearSelection: () => void;
		customVendors?: NonIABVendor[];
		/** Draft and vendor list the legitimate interest controls read. */
		legitimateInterests?: IABLegitimateInterestState;
		onVendorLegitimateInterestToggle?: (
			vendorId: VendorId,
			value: boolean
		) => void;
		/** Google ad tech providers disclosed for Additional Consent. */
		adTechProviders?: AdTechProvider[];
		/** Consent switches for those providers, keyed by provider ID. */
		adTechProviderConsents?: Record<string, boolean>;
		onAdTechProviderToggle?: (providerId: number, value: boolean) => void;
		noStyle?: boolean;
		iabT: ResolvedIABCopy;
		/** The UI language, which picks each vendor's privacy links. */
		language?: string;
	} = $props();

	let searchTerm = $state('');
	let expandedVendors = new SvelteSet<VendorId>();

	const iabVendors = $derived(
		vendorData
			? Object.entries(vendorData.vendors).map(([id, vendor]) =>
					mapGvlVendor(id, vendor, language)
				)
			: []
	);
	const mappedCustomVendors = $derived(
		customVendors.map((vendor) => mapCustomVendor(vendor))
	);

	const vendors = $derived(
		[...iabVendors, ...mappedCustomVendors].sort((a, b) =>
			a.name.localeCompare(b.name)
		)
	);

	// Expand the selected vendor, then scroll to it once the expanded row
	// has rendered. `untrack` keeps the write from re-running this effect.
	$effect(() => {
		if (selectedVendorId === null) {
			return;
		}
		const id = selectedVendorId;
		untrack(() => {
			expandedVendors.add(id);
		});
		let current = true;
		const scrollToVendor = async () => {
			await tick();
			if (current) {
				document
					.getElementById(`vendor-${String(id)}`)
					?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
			}
		};
		void scrollToVendor();
		return () => {
			current = false;
		};
	});

	const filteredVendors = $derived.by(() => {
		if (selectedVendorId !== null) {
			return vendors.filter((v) => String(v.id) === String(selectedVendorId));
		}
		const query = searchTerm.trim().toLowerCase();
		if (!query) {
			return vendors;
		}
		return vendors.filter((vendor) =>
			vendor.name.toLowerCase().includes(query)
		);
	});

	const filteredIABVendors = $derived(
		filteredVendors.filter((v) => !v.isCustom)
	);
	const filteredCustomVendors = $derived(
		filteredVendors.filter((v) => v.isCustom)
	);
	// A vendor selected from the Purposes tab is never an ad tech provider:
	// providers process no TCF purposes.
	const filteredAdTechProviders = $derived(
		selectedVendorId === null
			? adTechProviders.filter((provider) =>
					provider.name.toLowerCase().includes(searchTerm.trim().toLowerCase())
				)
			: []
	);
	const totalCount = $derived(vendors.length + adTechProviders.length);
	const filteredCount = $derived(
		filteredVendors.length + filteredAdTechProviders.length
	);

	const handleVendorOpenChange = function handleVendorOpenChange(
		vendorId: VendorId,
		open: boolean
	) {
		if (open) {
			expandedVendors.add(vendorId);
		} else {
			expandedVendors.delete(vendorId);
		}
	};

	type VendorPurposeEntry = ProcessedPurpose & {
		usesLegitimateInterest: boolean;
	};
	interface SimpleEntry {
		id: number;
		name: string;
		description: string;
	}

	const vendorPurposesMap = $derived.by(() => {
		const map = new SvelteMap<string, VendorPurposeEntry[]>();
		for (const vendor of vendors) {
			const key = String(vendor.id);
			const matched = purposes
				.filter((purpose) => purpose.vendors.some((v) => String(v.id) === key))
				.map((purpose) => ({
					...purpose,
					usesLegitimateInterest: vendor.legIntPurposes.includes(purpose.id),
				}));
			map.set(key, matched);
		}
		return map;
	});

	const vendorSpecialPurposesMap = $derived.by(() => {
		const map = new SvelteMap<string, SimpleEntry[]>();
		if (!vendorData) {
			return map;
		}
		for (const vendor of vendors) {
			const entries = vendor.specialPurposes
				.map((id) => vendorData.specialPurposes[id])
				.filter(
					(sp): sp is NonNullable<typeof sp> => sp !== null && sp !== undefined
				)
				.map((sp) => ({
					description: sp.description,
					id: sp.id,
					name: sp.name,
				}));
			map.set(String(vendor.id), entries);
		}
		return map;
	});

	const vendorSpecialFeaturesMap = $derived.by(() => {
		const map = new SvelteMap<string, SimpleEntry[]>();
		if (!vendorData) {
			return map;
		}
		for (const vendor of vendors) {
			const entries = vendor.specialFeatures
				.map((id) => vendorData.specialFeatures[id])
				.filter(
					(sf): sf is NonNullable<typeof sf> => sf !== null && sf !== undefined
				)
				.map((sf) => ({
					description: sf.description,
					id: sf.id,
					name: sf.name,
				}));
			map.set(String(vendor.id), entries);
		}
		return map;
	});

	const vendorFeaturesMap = $derived.by(() => {
		const map = new SvelteMap<string, SimpleEntry[]>();
		if (!vendorData) {
			return map;
		}
		for (const vendor of vendors) {
			const entries = (vendor.features || [])
				.map((id) => vendorData.features[id])
				.filter(
					(f): f is NonNullable<typeof f> => f !== null && f !== undefined
				)
				.map((f) => ({ description: f.description, id: f.id, name: f.name }));
			map.set(String(vendor.id), entries);
		}
		return map;
	});

	const getVendorPurposes = function getVendorPurposes(vendorId: VendorId) {
		return vendorPurposesMap.get(String(vendorId)) ?? [];
	};

	const getVendorSpecialPurposes = function getVendorSpecialPurposes(
		vendorId: VendorId
	) {
		return vendorSpecialPurposesMap.get(String(vendorId)) ?? [];
	};

	const getVendorSpecialFeatures = function getVendorSpecialFeatures(
		vendorId: VendorId
	) {
		return vendorSpecialFeaturesMap.get(String(vendorId)) ?? [];
	};

	const getVendorFeatures = function getVendorFeatures(vendorId: VendorId) {
		return vendorFeaturesMap.get(String(vendorId)) ?? [];
	};

	const getMaxAgeText = function getMaxAgeText(
		vendor: ProcessedVendor
	): string | null {
		return formatVendorMaxAge(
			vendor.cookieMaxAgeSeconds,
			vendor.cookieRefresh,
			iabT.preferenceCenter.vendorList
		);
	};
</script>

<div class={cx(noStyle, iabStyles.sectionStack)}>
	{#if selectedVendorId !== null}
		<div class={cx(noStyle, iabStyles.selectedBanner)}>
			<span>{iabT.common.showingSelectedVendor}</span>
			<button
				type="button"
				onclick={onClearSelection}
				class={cx(noStyle, iabStyles.selectedBannerClear)}
			>
				{iabT.common.clearSelection}
			</button>
		</div>
	{:else}
		<div class={cx(noStyle, iabStyles.searchRow)}>
			<input
				type="search"
				aria-label={iabT.preferenceCenter.vendorList.search}
				placeholder={iabT.preferenceCenter.vendorList.search}
				bind:value={searchTerm}
				class={cx(noStyle, iabStyles.searchInput)}
			/>
			<span class={cx(noStyle, iabStyles.searchCount)}>
				{filteredCount}/{totalCount}
			</span>
		</div>
	{/if}

	{#if filteredIABVendors.length > 0}
		<div>
			<h3 class={cx(noStyle, iabStyles.sectionHeading)}>
				{iabT.preferenceCenter.vendorList.iabVendorsHeading} ({filteredIABVendors.length})
			</h3>
			<p class={cx(noStyle, iabStyles.detailsCopy)}>
				{iabT.preferenceCenter.vendorList.iabVendorsNotice}
			</p>
			<div class={cx(noStyle, expandStyles.group, iabStyles.groupReset)}>
				{#each filteredIABVendors as vendor (vendor.id)}
					{@const vendorKey = String(vendor.id)}
					{@const vendorPurposes = getVendorPurposes(vendor.id)}
					{@const vendorSpecialPurposes = getVendorSpecialPurposes(vendor.id)}
					{@const vendorSpecialFeatures = getVendorSpecialFeatures(vendor.id)}
					{@const vendorFeatures = getVendorFeatures(vendor.id)}
					{@const legIntCount = vendorPurposes.filter(
						(p) => p.usesLegitimateInterest
					).length}
					{@const hasLegitimateInterest = vendor.legIntPurposes.length > 0}
					{@const liAllowed = isLegitimateInterestAllowed(
						legitimateInterests,
						'vendor',
						vendor.id
					)}
					{@const standardRetentionDays = vendor.dataRetention?.stdRetention}
					{@const maxAgeText = getMaxAgeText(vendor)}
					{@const isOpen = expandedVendors.has(vendor.id)}

					<PreferenceItem.Root
						open={isOpen}
						id={`vendor-${vendorKey}`}
						data-testid={`iab-vendor-${vendorKey}`}
						class={cx(noStyle, iabStyles.row)}
						noStyle
					>
						<div class={cx(noStyle, iabStyles.rowMain)}>
							<PreferenceItem.Trigger
								class={cx(noStyle, iabStyles.rowTrigger)}
								onclick={() => handleVendorOpenChange(vendor.id, !isOpen)}
							>
								<ChevronRightIcon
									class={cx(noStyle, iabStyles.chevron)}
									width="14"
									height="14"
									aria-hidden={true}
									data-open={isOpen}
								/>
								<span class={cx(noStyle, iabStyles.rowMeta)}>
									<span class={cx(noStyle, iabStyles.rowTitle)}>
										{vendor.name}
									</span>
									<span class={cx(noStyle, iabStyles.rowSub)}>
										{vendorPurposes.length} purpose{vendorPurposes.length === 1
											? ''
											: 's'}{vendorSpecialPurposes.length > 0
											? `, ${vendorSpecialPurposes.length} special`
											: ''}{vendorSpecialFeatures.length > 0
											? `, ${vendorSpecialFeatures.length} feature${vendorSpecialFeatures.length === 1 ? '' : 's'}`
											: ''}{legIntCount > 0
											? ` · ${legIntCount} ${iabT.preferenceCenter.vendorList.legitimateInterest}`
											: ''}
									</span>
								</span>
							</PreferenceItem.Trigger>

							<!-- A vendor that publisher restrictions leave no consent purpose has no consent to give. -->
							{#if vendor.purposes.length > 0}
								<Switch.Root
									aria-label={iabT.preferenceCenter.vendorList.consentFor.replace(
										'{name}',
										vendor.name
									)}
									checked={vendorConsents[vendorKey] ?? false}
									onclick={() =>
										onVendorToggle(
											vendor.id,
											!(vendorConsents[vendorKey] ?? false)
										)}
									class={cx(noStyle, sw.root)}
									data-size="small"
								>
									<Switch.Control class={cx(noStyle, sw.track)}>
										<Switch.Thumb class={cx(noStyle, sw.thumb)} />
									</Switch.Control>
								</Switch.Root>
							{/if}
						</div>

						<PreferenceItem.Content
							class={cx(noStyle, iabStyles.details)}
							viewportClassName={cx(noStyle, iabStyles.detailsInner)}
							innerClassName={cx(noStyle, iabStyles.detailsBody)}
							data-open={isOpen}
							noStyle
						>
							{#if vendor.policyUrl || vendor.legitimateInterestUrl || vendor.deviceStorageDisclosureUrl}
								<div class={cx(noStyle, iabStyles.vendorLinks)}>
									{#if vendor.policyUrl}
										<a
											href={vendor.policyUrl}
											target="_blank"
											rel="noopener noreferrer"
											class={cx(noStyle, iabStyles.vendorLink)}
										>
											<span
												>{iabT.preferenceCenter.vendorList.privacyPolicy}</span
											>
											<ExternalLinkIcon
												width="12"
												height="12"
												aria-hidden={true}
											/>
										</a>
									{/if}
									{#if vendor.legitimateInterestUrl}
										<a
											href={vendor.legitimateInterestUrl}
											target="_blank"
											rel="noopener noreferrer"
											class={cx(noStyle, iabStyles.vendorLink)}
										>
											<span
												>{iabT.preferenceCenter.purposeItem
													.legitimateInterest}</span
											>
											<ExternalLinkIcon
												width="12"
												height="12"
												aria-hidden={true}
											/>
										</a>
									{/if}
									{#if vendor.deviceStorageDisclosureUrl}
										<a
											href={vendor.deviceStorageDisclosureUrl}
											target="_blank"
											rel="noopener noreferrer"
											class={cx(noStyle, iabStyles.vendorLink)}
										>
											<span
												>{iabT.preferenceCenter.vendorList
													.storageDisclosure}</span
											>
											<ExternalLinkIcon
												width="12"
												height="12"
												aria-hidden={true}
											/>
										</a>
									{/if}
								</div>
							{/if}

							{#if vendor.usesCookies || vendor.usesNonCookieAccess || maxAgeText || standardRetentionDays}
								<div class={cx(noStyle, iabStyles.pills)}>
									{#if vendor.usesCookies}
										<span class={cx(noStyle, iabStyles.pill)}>
											{iabT.preferenceCenter.vendorList.usesCookies}
										</span>
									{/if}
									{#if vendor.usesNonCookieAccess}
										<span class={cx(noStyle, iabStyles.pill)}>
											{iabT.preferenceCenter.vendorList.nonCookieAccess}
										</span>
									{/if}
									{#if maxAgeText}
										<span class={cx(noStyle, iabStyles.pill)}>
											{maxAgeText}
										</span>
									{/if}
									{#if standardRetentionDays}
										<span class={cx(noStyle, iabStyles.pill)}>
											{iabT.preferenceCenter.vendorList.retention.replace(
												'{days}',
												String(standardRetentionDays)
											)}
										</span>
									{/if}
								</div>
							{/if}

							{#if vendorPurposes.length > 0}
								<div>
									<p class={cx(noStyle, iabStyles.sectionLabel)}>
										{iabT.preferenceCenter.vendorList.purposes} ({vendorPurposes.length})
									</p>
									<ul class={cx(noStyle, iabStyles.purposeSubList)}>
										{#each vendorPurposes as purpose (purpose.id)}
											{@const retentionDays =
												vendor.dataRetention?.purposes?.[purpose.id] ??
												vendor.dataRetention?.stdRetention}
											<li>
												{purpose.name}{#if retentionDays}{' '}({iabT.preferenceCenter.vendorList.retainedDays.replace(
														'{days}',
														String(retentionDays)
													)}){/if}{#if purpose.usesLegitimateInterest}{' '}· {iabT
														.preferenceCenter.vendorList
														.legitimateInterest}{/if}
											</li>
										{/each}
									</ul>
								</div>
							{/if}

							{#if hasLegitimateInterest && onVendorLegitimateInterestToggle}
								<div class={cx(noStyle, iabStyles.liRow)}>
									<span class={cx(noStyle, iabStyles.liLabel)}>
										<span>
											{iabT.preferenceCenter.purposeItem.legitimateInterest}
										</span>
										<span class={cx(noStyle, iabStyles.liHint)}>
											{iabT.preferenceCenter.purposeItem.rightToObject}
										</span>
									</span>
									<button
										type="button"
										onclick={() =>
											onVendorLegitimateInterestToggle?.(vendor.id, !liAllowed)}
										class={cx(noStyle, iabStyles.moreChip)}
										aria-pressed={!liAllowed}
									>
										{liAllowed
											? iabT.preferenceCenter.purposeItem.objectButton
											: iabT.preferenceCenter.purposeItem.objected}
									</button>
								</div>
							{/if}

							{#if vendor.dataDeclaration && vendor.dataDeclaration.length > 0}
								<div>
									<p class={cx(noStyle, iabStyles.sectionLabel)}>
										{iabT.preferenceCenter.vendorList.dataCategories} ({vendor
											.dataDeclaration.length})
									</p>
									<ul class={cx(noStyle, iabStyles.purposeSubList)}>
										{#each vendor.dataDeclaration as categoryId (categoryId)}
											{@const category =
												vendorData?.dataCategories?.[categoryId]}
											<li title={category?.description}>
												{category?.name ||
													iabT.preferenceCenter.vendorList.dataCategoryFallback.replace(
														'{id}',
														String(categoryId)
													)}
											</li>
										{/each}
									</ul>
								</div>
							{/if}

							{#if vendorSpecialPurposes.length > 0}
								<div>
									<p class={cx(noStyle, iabStyles.sectionLabel)}>
										{iabT.preferenceCenter.vendorList.specialPurposes} ({vendorSpecialPurposes.length})
									</p>
									<ul class={cx(noStyle, iabStyles.purposeSubList)}>
										{#each vendorSpecialPurposes as sp (sp.id)}
											{@const retentionDays =
												vendor.dataRetention?.specialPurposes?.[sp.id] ??
												vendor.dataRetention?.stdRetention}
											<li>
												{sp.name}{#if retentionDays}{' '}({iabT.preferenceCenter.vendorList.retainedDays.replace(
														'{days}',
														String(retentionDays)
													)}){/if}
											</li>
										{/each}
									</ul>
									<p class={cx(noStyle, iabStyles.detailsCopy)}>
										{iabT.preferenceCenter.vendorList.requiredNotice}
									</p>
								</div>
							{/if}

							{#if vendorSpecialFeatures.length > 0}
								<div>
									<p class={cx(noStyle, iabStyles.sectionLabel)}>
										{iabT.preferenceCenter.vendorList.specialFeatures} ({vendorSpecialFeatures.length})
									</p>
									<ul class={cx(noStyle, iabStyles.purposeSubList)}>
										{#each vendorSpecialFeatures as sf (sf.id)}
											<li>{sf.name}</li>
										{/each}
									</ul>
								</div>
							{/if}

							{#if vendorFeatures.length > 0}
								<div>
									<p class={cx(noStyle, iabStyles.sectionLabel)}>
										{iabT.preferenceCenter.vendorList.features} ({vendorFeatures.length})
									</p>
									<ul class={cx(noStyle, iabStyles.purposeSubList)}>
										{#each vendorFeatures as f (f.id)}
											<li>
												{f.name}
												{#if f.description}
													<span class={cx(noStyle, iabStyles.featureDesc)}>
														{f.description}
													</span>
												{/if}
											</li>
										{/each}
									</ul>
									<!-- TCF policy check 14: Features always carry the standard explanation. -->
									<p
										class={cx(noStyle, iabStyles.detailsCopy)}
										data-testid={`vendor-${vendor.id}-features-standard-text`}
									>
										{vendorData?.standardTexts?.features ||
											iabT.preferenceCenter.features?.description ||
											''}
									</p>
								</div>
							{/if}
						</PreferenceItem.Content>
					</PreferenceItem.Root>
				{/each}
			</div>
		</div>
	{/if}

	{#if filteredCustomVendors.length > 0}
		<div>
			<h3 class={cx(noStyle, iabStyles.sectionHeading)}>
				{iabT.preferenceCenter.vendorList.customVendorsHeading} ({filteredCustomVendors.length})
			</h3>
			<p class={cx(noStyle, iabStyles.detailsCopy)}>
				{iabT.preferenceCenter.vendorList.customVendorsNotice}
			</p>
			<div class={cx(noStyle, expandStyles.group, iabStyles.groupReset)}>
				{#each filteredCustomVendors as vendor (vendor.id)}
					{@const vendorKey = String(vendor.id)}
					{@const vendorPurposes = getVendorPurposes(vendor.id)}
					{@const vendorSpecialFeatures = getVendorSpecialFeatures(vendor.id)}
					{@const vendorFeatures = getVendorFeatures(vendor.id)}
					{@const hasLegitimateInterest = vendor.legIntPurposes.length > 0}
					{@const liAllowed = isLegitimateInterestAllowed(
						legitimateInterests,
						'vendor',
						vendor.id
					)}
					{@const maxAgeText = getMaxAgeText(vendor)}
					{@const isOpen = expandedVendors.has(vendor.id)}

					<PreferenceItem.Root
						open={isOpen}
						id={`vendor-${vendorKey}`}
						data-testid={`iab-vendor-${vendorKey}`}
						class={cx(noStyle, iabStyles.row)}
						noStyle
					>
						<div class={cx(noStyle, iabStyles.rowMain)}>
							<PreferenceItem.Trigger
								class={cx(noStyle, iabStyles.rowTrigger)}
								onclick={() => handleVendorOpenChange(vendor.id, !isOpen)}
							>
								<ChevronRightIcon
									class={cx(noStyle, iabStyles.chevron)}
									width="14"
									height="14"
									aria-hidden={true}
									data-open={isOpen}
								/>
								<span class={cx(noStyle, iabStyles.rowMeta)}>
									<span class={cx(noStyle, iabStyles.rowTitle)}>
										{vendor.name}
										<span class={cx(noStyle, iabStyles.customBadge)}>
											{iabT.common.customPartner}
										</span>
									</span>
								</span>
							</PreferenceItem.Trigger>

							<!-- A vendor that publisher restrictions leave no consent purpose has no consent to give. -->
							{#if vendor.purposes.length > 0}
								<Switch.Root
									aria-label={iabT.preferenceCenter.vendorList.consentFor.replace(
										'{name}',
										vendor.name
									)}
									checked={vendorConsents[vendorKey] ?? false}
									onclick={() =>
										onVendorToggle(
											vendor.id,
											!(vendorConsents[vendorKey] ?? false)
										)}
									class={cx(noStyle, sw.root)}
									data-size="small"
								>
									<Switch.Control class={cx(noStyle, sw.track)}>
										<Switch.Thumb class={cx(noStyle, sw.thumb)} />
									</Switch.Control>
								</Switch.Root>
							{/if}
						</div>

						<PreferenceItem.Content
							class={cx(noStyle, iabStyles.details)}
							viewportClassName={cx(noStyle, iabStyles.detailsInner)}
							innerClassName={cx(noStyle, iabStyles.detailsBody)}
							data-open={isOpen}
							noStyle
						>
							{#if vendor.policyUrl}
								<div class={cx(noStyle, iabStyles.vendorLinks)}>
									<a
										href={vendor.policyUrl}
										target="_blank"
										rel="noopener noreferrer"
										class={cx(noStyle, iabStyles.vendorLink)}
									>
										<span>{iabT.preferenceCenter.vendorList.privacyPolicy}</span
										>
										<ExternalLinkIcon
											width="12"
											height="12"
											aria-hidden={true}
										/>
									</a>
								</div>
							{/if}

							{#if vendor.usesCookies || vendor.usesNonCookieAccess || maxAgeText}
								<div class={cx(noStyle, iabStyles.pills)}>
									{#if vendor.usesCookies}
										<span class={cx(noStyle, iabStyles.pill)}>
											{iabT.preferenceCenter.vendorList.usesCookies}
										</span>
									{/if}
									{#if vendor.usesNonCookieAccess}
										<span class={cx(noStyle, iabStyles.pill)}>
											{iabT.preferenceCenter.vendorList.nonCookieAccess}
										</span>
									{/if}
									{#if maxAgeText}
										<span class={cx(noStyle, iabStyles.pill)}>
											{maxAgeText}
										</span>
									{/if}
								</div>
							{/if}

							{#if vendorPurposes.length > 0}
								<div>
									<p class={cx(noStyle, iabStyles.sectionLabel)}>
										{iabT.preferenceCenter.vendorList.purposes} ({vendorPurposes.length})
									</p>
									<ul class={cx(noStyle, iabStyles.purposeSubList)}>
										{#each vendorPurposes as purpose (purpose.id)}
											<li>{purpose.name}</li>
										{/each}
									</ul>
								</div>
							{/if}

							{#if hasLegitimateInterest && onVendorLegitimateInterestToggle}
								<div class={cx(noStyle, iabStyles.liRow)}>
									<span class={cx(noStyle, iabStyles.liLabel)}>
										<span>
											{iabT.preferenceCenter.purposeItem.legitimateInterest}
										</span>
										<span class={cx(noStyle, iabStyles.liHint)}>
											{iabT.preferenceCenter.purposeItem.rightToObject}
										</span>
									</span>
									<button
										type="button"
										onclick={() =>
											onVendorLegitimateInterestToggle?.(vendor.id, !liAllowed)}
										class={cx(noStyle, iabStyles.moreChip)}
										aria-pressed={!liAllowed}
									>
										{liAllowed
											? iabT.preferenceCenter.purposeItem.objectButton
											: iabT.preferenceCenter.purposeItem.objected}
									</button>
								</div>
							{/if}

							{#if vendorSpecialFeatures.length > 0}
								<div>
									<p class={cx(noStyle, iabStyles.sectionLabel)}>
										{iabT.preferenceCenter.vendorList.specialFeatures} ({vendorSpecialFeatures.length})
									</p>
									<ul class={cx(noStyle, iabStyles.purposeSubList)}>
										{#each vendorSpecialFeatures as sf (sf.id)}
											<li>{sf.name}</li>
										{/each}
									</ul>
								</div>
							{/if}

							{#if vendorFeatures.length > 0}
								<div>
									<p class={cx(noStyle, iabStyles.sectionLabel)}>
										{iabT.preferenceCenter.vendorList.features} ({vendorFeatures.length})
									</p>
									<ul class={cx(noStyle, iabStyles.purposeSubList)}>
										{#each vendorFeatures as f (f.id)}
											<li>
												{f.name}
												{#if f.description}
													<span class={cx(noStyle, iabStyles.featureDesc)}>
														{f.description}
													</span>
												{/if}
											</li>
										{/each}
									</ul>
									<!-- TCF policy check 14: Features always carry the standard explanation. -->
									<p
										class={cx(noStyle, iabStyles.detailsCopy)}
										data-testid={`vendor-${vendor.id}-features-standard-text`}
									>
										{vendorData?.standardTexts?.features ||
											iabT.preferenceCenter.features?.description ||
											''}
									</p>
								</div>
							{/if}
						</PreferenceItem.Content>
					</PreferenceItem.Root>
				{/each}
			</div>
		</div>
	{/if}

	<!-- Google Additional Consent providers -->
	{#if filteredAdTechProviders.length > 0}
		<div>
			<h3 class={cx(noStyle, iabStyles.sectionHeading)}>
				{iabT.preferenceCenter.vendorList.adTechProvidersHeading} ({filteredAdTechProviders.length})
			</h3>
			<p class={cx(noStyle, iabStyles.detailsCopy)}>
				{iabT.preferenceCenter.vendorList.adTechProvidersNotice}
			</p>
			<div class={cx(noStyle, expandStyles.group, iabStyles.groupReset)}>
				{#each filteredAdTechProviders as provider (provider.id)}
					{@const providerKey = String(provider.id)}
					<div
						id={`ad-tech-provider-${providerKey}`}
						class={cx(noStyle, iabStyles.row)}
					>
						<div class={cx(noStyle, iabStyles.rowMain)}>
							<span class={cx(noStyle, iabStyles.rowMeta)}>
								<span class={cx(noStyle, iabStyles.rowTitle)}>
									{provider.name}
								</span>
								{#if provider.policyUrl}
									<a
										href={provider.policyUrl}
										target="_blank"
										rel="noopener noreferrer"
										class={cx(noStyle, iabStyles.vendorLink)}
									>
										<span>{iabT.preferenceCenter.vendorList.privacyPolicy}</span
										>
										<ExternalLinkIcon
											width="12"
											height="12"
											aria-hidden={true}
										/>
									</a>
								{/if}
							</span>

							<Switch.Root
								aria-label={iabT.preferenceCenter.vendorList.consentFor.replace(
									'{name}',
									provider.name
								)}
								checked={adTechProviderConsents[providerKey] ?? false}
								onclick={() =>
									onAdTechProviderToggle?.(
										provider.id,
										!(adTechProviderConsents[providerKey] ?? false)
									)}
								class={cx(noStyle, sw.root)}
								data-size="small"
							>
								<Switch.Control class={cx(noStyle, sw.track)}>
									<Switch.Thumb class={cx(noStyle, sw.thumb)} />
								</Switch.Control>
							</Switch.Root>
						</div>
					</div>
				{/each}
			</div>
		</div>
	{/if}

	{#if filteredCount === 0}
		<p class={cx(noStyle, iabStyles.emptyState)}>
			{iabT.preferenceCenter.vendorList.noVendorsFound.replace(
				'{searchTerm}',
				searchTerm
			)}
		</p>
	{/if}
</div>
