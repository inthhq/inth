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
		formatIABConsentStorage,
		isLegitimateInterestAllowed,
		resolveIABDialogDisplayModel,
	} from '@inth/sdk/iab/headless';
	import type {
		HeadlessIABPreferenceTab,
		HeadlessIABVendorId as VendorId,
	} from '@inth/sdk/iab/headless';
	import type { ResolvedIABCopy } from '@inth/sdk/surface-state';
	import {
		getRovingTabKeyResult,
		resolveTabDirection,
	} from '@inth/sdk/ui/primitives/tabs';
	import expandStyles from '@inth/sdk/ui/styles/components/consent-expand';
	import iabStyles from '@inth/sdk/ui/styles/components/iab-surface';
	import * as expand from '@inth/sdk/ui/styles/sheets/expand';
	import * as widget from '@inth/sdk/ui/styles/sheets/widget';
	import { onMount } from 'svelte';

	import type { SvelteIABState } from '../../consent-context.model';
	import type { SurfaceStyleSheet } from '../../surface-styles';
	import { cx } from '../parts/surface-parts.model';
	import SurfaceStyles from '../surface-styles.svelte';
	import IABChevronIcon from './iab-chevron-icon.svelte';
	import IABPurposeItem from './iab-purpose-item.svelte';
	import { togglePurposeAndVendors } from './iab-purpose-toggle';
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
	const featuresText = $derived(
		display.featuresStandardText ?? iabT.preferenceCenter.features?.description
	);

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

	const uid = $props.id();
	const purposesTabId = `inth-iab-${uid}-tab-purposes`;
	const vendorsTabId = `inth-iab-${uid}-tab-vendors`;
	const purposesPanelId = `inth-iab-${uid}-panel-purposes`;
	const vendorsPanelId = `inth-iab-${uid}-panel-vendors`;
	let purposesTabEl = $state<HTMLButtonElement | null>(null);
	let vendorsTabEl = $state<HTMLButtonElement | null>(null);

	const handleTabKeyDown = function handleTabKeyDown(
		event: KeyboardEvent,
		currentTab: HeadlessIABPreferenceTab
	) {
		const nextTab = getRovingTabKeyResult({
			currentValue: currentTab,
			dir: resolveTabDirection(event.currentTarget as Element | null),
			key: event.key,
			triggerValues: ['purposes', 'vendors'] as const,
		});
		if (!nextTab) {
			return;
		}
		event.preventDefault();
		handleTabSelect(nextTab);
		if (nextTab === 'purposes') {
			purposesTabEl?.focus();
		} else {
			vendorsTabEl?.focus();
		}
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
			bind:this={purposesTabEl}
			aria-controls={purposesPanelId}
			aria-selected={activeTab === 'purposes'}
			class={cx(noStyle, iabStyles.tab)}
			data-state={activeTab === 'purposes' ? 'active' : 'inactive'}
			data-testid="iab-folding-tab-purposes"
			id={purposesTabId}
			onclick={() => handleTabSelect('purposes')}
			onkeydown={(event) => handleTabKeyDown(event, 'purposes')}
			role="tab"
			tabindex={activeTab === 'purposes' ? 0 : -1}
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
			bind:this={vendorsTabEl}
			aria-controls={vendorsPanelId}
			aria-selected={activeTab === 'vendors'}
			class={cx(noStyle, iabStyles.tab)}
			data-state={activeTab === 'vendors' ? 'active' : 'inactive'}
			data-testid="iab-folding-tab-vendors"
			id={vendorsTabId}
			onclick={() => handleTabSelect('vendors')}
			onkeydown={(event) => handleTabKeyDown(event, 'vendors')}
			role="tab"
			tabindex={activeTab === 'vendors' ? 0 : -1}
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
	tabindex="-1"
>
	{#if activeTab === 'purposes'}
		<div
			aria-labelledby={purposesTabId}
			class={cx(noStyle, iabStyles.sectionStack)}
			id={purposesPanelId}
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
								{iabState}
								{iabT}
								{noStyle}
								onSelectVendor={handleVendorClick}
							/>
						{:else if row.kind === 'special-feature'}
							<IABPurposeItem
								{row}
								checked={iabState.specialFeatureOptIns[row.id] ?? false}
								liAllowed={false}
								liChecked={false}
								{iabState}
								{iabT}
								{noStyle}
								onSelectVendor={handleVendorClick}
								onToggleConsent={(next) =>
									iabState.setSpecialFeatureOptIn(row.id, next)}
							/>
						{:else}
							{@const hasLI = row.vendors.some((v) => v.usesLegitimateInterest)}
							<IABPurposeItem
								{row}
								checked={iabState.purposeConsents[row.id] ?? false}
								liAllowed={hasLI}
								liChecked={isLegitimateInterestAllowed(
									iabState,
									'purpose',
									row.id
								)}
								{iabState}
								{iabT}
								{noStyle}
								onSelectVendor={handleVendorClick}
								onToggleConsent={(next) =>
									togglePurposeAndVendors(iabState, row, next)}
								onToggleLI={hasLI
									? (next) => iabState.setPurposeObjection(row.id, !next)
									: undefined}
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
							<span
								>{iabT.preferenceCenter.specialPurposes.title} ({display
									.essentialRows.length}) · {iabT.common.alwaysOn}</span
							>
							<IABChevronIcon
								class={cx(noStyle, iabStyles.chevron)}
								open={specialPurposesExpanded}
							/>
						</button>
						{#if specialPurposesExpanded}
							<div class={cx(noStyle, iabStyles.secondaryBody)}>
								{#each display.essentialRows as row (row.testId)}
									<IABPurposeItem
										{row}
										checked
										liAllowed={false}
										liChecked={false}
										{iabState}
										{iabT}
										{noStyle}
										onSelectVendor={handleVendorClick}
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
							{#if featuresText}
								<p class={cx(noStyle, iabStyles.featuresCopy)}>
									{featuresText}
								</p>
							{/if}
							{#each display.featureRows as row (row.testId)}
								<IABPurposeItem
									{row}
									checked={false}
									liAllowed={false}
									liChecked={false}
									{iabState}
									{iabT}
									{noStyle}
								/>
							{/each}
						</div>
					</section>
				{/if}

				{@const consentStorage = formatIABConsentStorage(
					iabT.preferenceCenter.footer?.consentStorage,
					iabState.consentMaxDays
				)}
				{#if consentStorage}
					<p class={cx(noStyle, iabStyles.consentNotice)}>
						{consentStorage}
					</p>
				{/if}
			{/if}
		</div>
	{:else}
		<div
			aria-labelledby={vendorsTabId}
			id={vendorsPanelId}
			role="tabpanel"
		>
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
