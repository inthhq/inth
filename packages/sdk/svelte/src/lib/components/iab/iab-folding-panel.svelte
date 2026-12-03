<script lang="ts">
	/**
	 * The lazily-loaded IAB TCF 2.4 folding preference centre body:
	 * Purposes (purposes, stacks, special features, essential/special purposes,
	 * informational features with standard text, consent storage notice) and
	 * Vendors (IAB vendors, custom vendors, Google Ad Tech Providers, search,
	 * legitimate interest controls, and click-to-jump from purpose to vendor).
	 */
	import {
		applyPublisherRestrictionsToGVL,
		resolveIABDialogDisplayModel,
	} from '@inth/sdk/iab/headless';
	import type {
		HeadlessIABPreferenceTab,
		HeadlessIABVendorId as VendorId,
	} from '@inth/sdk/iab/headless';
	import type { ResolvedIABCopy } from '@inth/sdk/surface-state';
	import expandStyles from '@inth/sdk/ui/styles/components/consent-expand';
	import iabStyles from '@inth/sdk/ui/styles/components/iab-surface';
	import * as expand from '@inth/sdk/ui/styles/sheets/expand';
	import * as widget from '@inth/sdk/ui/styles/sheets/widget';
	import { onMount } from 'svelte';

	import type { SvelteIABState } from '../../consent-context.model';
	import type { SurfaceStyleSheet } from '../../surface-styles';
	import ChevronRightIcon from '../icons/chevron-right-icon.svelte';
	import { cx } from '../parts/surface-parts.model';
	import SurfaceStyles from '../surface-styles.svelte';
	import IABFeatureItem from './iab-feature-item.svelte';
	import IABPurposeItem from './iab-purpose-item.svelte';
	import IABStackItem from './iab-stack-item.svelte';
	import IABVendorList from './iab-vendor-list.svelte';

	/** The folding body's sheets: expansion rules and switch/row rules. */
	const IAB_FOLDING_PANEL_SHEETS: readonly SurfaceStyleSheet[] = [
		expand,
		widget,
	];

	let {
		activeTab,
		gutterClassName,
		iabState,
		iabT,
		language,
		noStyle = false,
		onReady,
		onScrollEl,
		onSelectTab,
	}: {
		activeTab: HeadlessIABPreferenceTab;
		gutterClassName?: string;
		iabState: SvelteIABState;
		iabT: ResolvedIABCopy;
		language?: string;
		noStyle?: boolean;
		onReady?: () => void;
		onScrollEl?: (element: HTMLDivElement | null) => void;
		onSelectTab: (tab: HeadlessIABPreferenceTab) => void;
	} = $props();

	let selectedVendorId = $state<VendorId | null>(null);
	let specialPurposesExpanded = $state(false);
	let scrollEl = $state<HTMLDivElement | null>(null);

	$effect(() => {
		onScrollEl?.(scrollEl);
		return () => {
			onScrollEl?.(null);
		};
	});

	onMount(() => {
		onReady?.();
	});

	// The rows this surface renders, from the shared display model.
	const display = $derived(
		resolveIABDialogDisplayModel({
			adTechProviders: iabState.adTechProviders,
			customVendors: iabState.nonIABVendors ?? [],
			gvl: iabState.gvl,
			isLoadingGVL: iabState.isLoadingGVL,
			publisherRestrictions: iabState.publisherRestrictions,
		})
	);

	// The vendor tab reads declarations directly, so give it the ones
	// publisher restrictions leave.
	const vendorData = $derived(
		iabState.gvl
			? applyPublisherRestrictionsToGVL(
					iabState.gvl,
					iabState.publisherRestrictions
				)
			: null
	);

	const isLoading = $derived(iabState.isLoadingGVL || !iabState.gvl);

	const handlePurposeToggle = function handlePurposeToggle(
		purposeId: number,
		value: boolean
	) {
		iabState.setPurposeConsent(purposeId, value);
	};

	const handleSpecialFeatureToggle = function handleSpecialFeatureToggle(
		featureId: number,
		value: boolean
	) {
		iabState.setSpecialFeatureOptIn(featureId, value);
	};

	const handleVendorToggle = function handleVendorToggle(
		vendorId: VendorId,
		value: boolean
	) {
		iabState.setVendorConsent(vendorId, value);
	};

	const handleAdTechProviderToggle = function handleAdTechProviderToggle(
		providerId: number,
		value: boolean
	) {
		iabState.setAdTechProviderConsent(providerId, value);
	};

	const handleVendorLegitimateInterestToggle =
		function handleVendorLegitimateInterestToggle(
			vendorId: VendorId,
			value: boolean
		) {
			iabState.setVendorLegitimateInterest(vendorId, value);
		};

	const handlePurposeObjection = function handlePurposeObjection(
		purposeId: number,
		objected: boolean
	) {
		iabState.setPurposeObjection(purposeId, objected);
	};

	const handleVendorClick = function handleVendorClick(vendorId: VendorId) {
		selectedVendorId = vendorId;
		onSelectTab('vendors');
	};

	const handleTabSelect = function handleTabSelect(
		tab: HeadlessIABPreferenceTab
	) {
		selectedVendorId = null;
		onSelectTab(tab);
	};
</script>

<SurfaceStyles
	sheets={IAB_FOLDING_PANEL_SHEETS}
	{noStyle}
/>

<div class={cx(noStyle, gutterClassName, iabStyles.tabBarWrap)}>
	<div
		aria-label={iabT.preferenceCenter.title}
		class={cx(noStyle, iabStyles.tabBar)}
		role="tablist"
	>
		<button
			aria-selected={activeTab === 'purposes'}
			class={cx(noStyle, iabStyles.tab)}
			data-testid="iab-folding-tab-purposes"
			onclick={() => handleTabSelect('purposes')}
			role="tab"
			type="button"
		>
			<span>{iabT.preferenceCenter.tabs.purposes}</span>
			{#if !isLoading}
				<span class={cx(noStyle, iabStyles.tabCount)}>
					({display.purposeTabCount})
				</span>
			{/if}
		</button>
		<button
			aria-selected={activeTab === 'vendors'}
			class={cx(noStyle, iabStyles.tab)}
			data-testid="iab-folding-tab-vendors"
			onclick={() => handleTabSelect('vendors')}
			role="tab"
			type="button"
		>
			<span>{iabT.preferenceCenter.tabs.vendors}</span>
			{#if !isLoading}
				<span class={cx(noStyle, iabStyles.tabCount)}>
					({display.vendorTabCount})
				</span>
			{/if}
		</button>
	</div>
</div>

<div
	bind:this={scrollEl}
	class={cx(noStyle, expandStyles.scroll)}
>
	{#if activeTab === 'purposes'}
		<div
			class={cx(noStyle, iabStyles.sectionStack)}
			role="tabpanel"
		>
			{#if isLoading}
				<div class={cx(noStyle, iabStyles.loadingState)}>
					<span>{iabT.common.loading}</span>
				</div>
			{:else if display.isReady}
				<div class={cx(noStyle, expandStyles.group, iabStyles.groupReset)}>
					{#each display.consentRows as row (row.testId)}
						{#if row.kind === 'stack'}
							<IABStackItem
								stack={row}
								testId={row.testId}
								consents={iabState.purposeConsents}
								onToggle={handlePurposeToggle}
								vendorConsents={iabState.vendorConsents}
								onVendorToggle={handleVendorToggle}
								onVendorClick={handleVendorClick}
								legitimateInterests={iabState}
								onVendorLegitimateInterestToggle={handleVendorLegitimateInterestToggle}
								onPurposeObjection={handlePurposeObjection}
								{noStyle}
								{iabT}
							/>
						{:else if row.toggle === 'special-feature'}
							<IABPurposeItem
								purpose={row}
								testId={row.testId}
								isEnabled={iabState.specialFeatureOptIns[row.id] ?? false}
								onToggle={(value) => handleSpecialFeatureToggle(row.id, value)}
								vendorConsents={iabState.vendorConsents}
								onVendorToggle={handleVendorToggle}
								onVendorClick={handleVendorClick}
								legitimateInterests={iabState}
								onVendorLegitimateInterestToggle={handleVendorLegitimateInterestToggle}
								{noStyle}
								{iabT}
							/>
						{:else}
							<IABPurposeItem
								purpose={row}
								testId={row.testId}
								isEnabled={iabState.purposeConsents[row.id] ?? false}
								onToggle={(value) => handlePurposeToggle(row.id, value)}
								vendorConsents={iabState.vendorConsents}
								onVendorToggle={handleVendorToggle}
								onVendorClick={handleVendorClick}
								legitimateInterests={iabState}
								onVendorLegitimateInterestToggle={handleVendorLegitimateInterestToggle}
								onPurposeObjection={handlePurposeObjection}
								{noStyle}
								{iabT}
							/>
						{/if}
					{/each}
				</div>

				<!-- Essential Functions: Special Purposes (locked, always on) -->
				{#if display.essentialRows.length > 0}
					<div class={cx(noStyle, iabStyles.secondarySection)}>
						<button
							type="button"
							aria-expanded={specialPurposesExpanded}
							class={cx(noStyle, iabStyles.secondaryTrigger)}
							onclick={() =>
								(specialPurposesExpanded = !specialPurposesExpanded)}
						>
							<span>
								{iabT.preferenceCenter.specialPurposes.title} ({display
									.essentialRows.length}) · {display.essentialPartnerCount}
								{display.essentialPartnerCount === 1
									? iabT.preferenceCenter.vendorList.partnerSingular
									: iabT.preferenceCenter.vendorList.partnerPlural}
							</span>
							<ChevronRightIcon
								class={cx(noStyle, iabStyles.chevron)}
								width="14"
								height="14"
								aria-hidden={true}
								data-open={specialPurposesExpanded}
							/>
						</button>
						{#if specialPurposesExpanded}
							<div class={cx(noStyle, iabStyles.secondaryBody)}>
								{#each display.essentialRows as row (row.testId)}
									<IABPurposeItem
										purpose={row}
										testId={row.testId}
										isEnabled={true}
										onToggle={() => {}}
										vendorConsents={iabState.vendorConsents}
										onVendorToggle={handleVendorToggle}
										onVendorClick={handleVendorClick}
										isLocked={true}
										{noStyle}
										{iabT}
									/>
								{/each}
							</div>
						{/if}
					</div>
				{/if}

				<!-- Features: informational, no controls (TCF Policies v5.0.b) -->
				{#if display.featureRows.length > 0}
					<section
						aria-label={iabT.preferenceCenter.features.title}
						class={cx(noStyle, iabStyles.secondarySection)}
						data-testid="iab-consent-dialog-features"
					>
						<div class={cx(noStyle, iabStyles.secondaryTrigger)}>
							<span>
								{iabT.preferenceCenter.features.title} ({display.featureRows
									.length})
							</span>
						</div>
						<div class={cx(noStyle, iabStyles.secondaryBody)}>
							<p class={cx(noStyle, iabStyles.featuresCopy)}>
								{display.featuresStandardText ??
									iabT.preferenceCenter.features.description}
							</p>
							{#each display.featureRows as row (row.testId)}
								<IABFeatureItem
									feature={row}
									testId={row.testId}
									{noStyle}
									{iabT}
								/>
							{/each}
						</div>
					</section>
				{/if}

				<p class={cx(noStyle, iabStyles.consentNotice)}>
					{iabT.preferenceCenter.footer.consentStorage}
				</p>
			{/if}
		</div>
	{:else}
		<div role="tabpanel">
			<IABVendorList
				{vendorData}
				purposes={display.data.purposes}
				vendorConsents={iabState.vendorConsents}
				onVendorToggle={handleVendorToggle}
				{selectedVendorId}
				onClearSelection={() => (selectedVendorId = null)}
				customVendors={iabState.nonIABVendors}
				legitimateInterests={iabState}
				onVendorLegitimateInterestToggle={handleVendorLegitimateInterestToggle}
				adTechProviders={iabState.adTechProviders}
				adTechProviderConsents={iabState.adTechProviderConsents}
				onAdTechProviderToggle={handleAdTechProviderToggle}
				{noStyle}
				{iabT}
				{language}
			/>
		</div>
	{/if}
</div>
