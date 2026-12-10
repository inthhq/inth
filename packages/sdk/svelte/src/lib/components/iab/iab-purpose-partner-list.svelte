<script lang="ts">
	/** The partners a purpose row lists, folded until asked for (React's `PurposePartnerList`). */
	import {
		countIABPartners,
		isLegitimateInterestAllowed,
	} from '@inth/sdk/iab/headless';
	import type {
		HeadlessIABDisplayRow,
		HeadlessIABVendorId as VendorId,
	} from '@inth/sdk/iab/headless';
	import type { ResolvedIABCopy } from '@inth/sdk/surface-state';
	import iabStyles from '@inth/sdk/ui/styles/components/iab-surface';

	import type { SvelteIABState } from '../../consent-context.model';
	import { cx } from '../parts/surface-parts.model';
	import IABChevronIcon from './iab-chevron-icon.svelte';
	import IABRowSwitch from './iab-row-switch.svelte';

	let {
		row,
		iabState,
		iabT,
		noStyle = false,
		onSelectVendor,
	}: {
		row: HeadlessIABDisplayRow;
		iabState: SvelteIABState;
		iabT: ResolvedIABCopy;
		noStyle?: boolean;
		onSelectVendor?: (vendorId: VendorId) => void;
	} = $props();

	let open = $state(false);
	const adTechProviders = $derived(row.adTechProviders ?? []);
	const partnerCount = $derived(countIABPartners([row]));
</script>

{#if partnerCount > 0}
	<div>
		<button
			aria-expanded={open}
			class={cx(noStyle, iabStyles.rowTrigger)}
			onclick={() => (open = !open)}
			type="button"
		>
			<IABChevronIcon
				class={cx(noStyle, iabStyles.chevron)}
				{open}
			/>
			<span class={cx(noStyle, iabStyles.rowSub)}>
				{#if row.kind === 'feature'}
					{iabT.preferenceCenter.vendorList.iabVendorsHeading} ({row.vendors
						.length})
				{:else}
					{iabT.preferenceCenter.purposeItem.partnersUsingPurpose} ({partnerCount})
				{/if}
			</span>
		</button>
		{#if open}
			{#if row.kind === 'feature'}
				<!-- TCF Policies v5.0.b: features are informational and show no controls. -->
				<ul class={cx(noStyle, iabStyles.purposeSubList)}>
					{#each row.vendors as vendor (vendor.id)}
						<li>{vendor.name}</li>
					{/each}
				</ul>
			{:else}
				<div class={cx(noStyle, iabStyles.purposeVendorsList)}>
					{#each row.vendors as vendor (vendor.id)}
						{@const isLI = Boolean(vendor.usesLegitimateInterest)}
						<div class={cx(noStyle, iabStyles.purposeVendorRow)}>
							<button
								class={cx(noStyle, iabStyles.purposeVendorLink)}
								onclick={() => onSelectVendor?.(vendor.id)}
								type="button"
							>
								<span>{vendor.name}</span>
								{#if vendor.isCustom}
									<span class={cx(noStyle, iabStyles.customBadge)}>
										{iabT.common.customPartner}
									</span>
								{/if}
								{#if isLI}
									<span class={cx(noStyle, iabStyles.customBadge)}>
										{iabT.preferenceCenter.purposeItem.legitimateInterest}
									</span>
								{/if}
							</button>
							{#if !row.locked}
								{#if isLI}
									<IABRowSwitch
										label={`${vendor.name} — ${iabT.preferenceCenter.purposeItem.legitimateInterest}`}
										checked={isLegitimateInterestAllowed(
											iabState,
											'vendor',
											vendor.id
										)}
										{noStyle}
										onCheckedChange={(next) =>
											iabState.setVendorLegitimateInterest(vendor.id, next)}
									/>
								{:else}
									<IABRowSwitch
										label={vendor.name}
										checked={iabState.vendorConsents[String(vendor.id)] ??
											false}
										{noStyle}
										onCheckedChange={(next) =>
											iabState.setVendorConsent(vendor.id, next)}
									/>
								{/if}
							{/if}
						</div>
					{/each}
					{#each adTechProviders as provider (provider.id)}
						<div class={cx(noStyle, iabStyles.purposeVendorRow)}>
							<a
								class={cx(noStyle, iabStyles.purposeVendorLink)}
								href={provider.policyUrl}
								rel="noopener noreferrer"
								target="_blank"
							>
								{provider.name}
							</a>
							{#if !row.locked}
								<IABRowSwitch
									label={iabT.preferenceCenter.vendorList.consentFor.replace(
										'{name}',
										provider.name
									)}
									checked={iabState.adTechProviderConsents?.[
										String(provider.id)
									] ?? false}
									{noStyle}
									onCheckedChange={(next) =>
										iabState.setAdTechProviderConsent(provider.id, next)}
								/>
							{/if}
						</div>
					{/each}
				</div>
			{/if}
		{/if}
	</div>
{/if}
