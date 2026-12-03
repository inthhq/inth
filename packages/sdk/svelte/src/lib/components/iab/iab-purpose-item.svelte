<script lang="ts">
	import {
		countIABPartners,
		isLegitimateInterestAllowed,
	} from '@inth/sdk/iab/headless';
	import type {
		IABLegitimateInterestState,
		HeadlessIABVendorId as VendorId,
		ProcessedPurpose,
	} from '@inth/sdk/iab/headless';
	import type { ResolvedIABCopy } from '@inth/sdk/surface-state';
	import iabStyles from '@inth/sdk/ui/styles/components/iab-surface';
	import switchStyles from '@inth/sdk/ui/styles/components/switch';

	import { PreferenceItem, Switch } from '../../primitives';
	import ChevronRightIcon from '../icons/chevron-right-icon.svelte';
	import { cx } from '../parts/surface-parts.model';

	const sw = switchStyles;

	let {
		purpose,
		testId,
		isEnabled,
		onToggle,
		vendorConsents,
		onVendorToggle,
		onVendorClick,
		isLocked = false,
		legitimateInterests,
		onVendorLegitimateInterestToggle,
		onPurposeObjection,
		noStyle = false,
		iabT,
	}: {
		/** A purpose, or a display-model row carrying `hasConsentBasis`. */
		purpose: ProcessedPurpose & { hasConsentBasis?: boolean };
		/**
		 * The row's `data-testid`, from the shared display model. A purpose,
		 * a special purpose and a special feature can all be numbered `1`,
		 * so the id alone does not identify the row.
		 */
		testId?: string;
		isEnabled: boolean;
		onToggle: (value: boolean) => void;
		vendorConsents: Record<string, boolean>;
		onVendorToggle: (vendorId: VendorId, value: boolean) => void;
		onVendorClick: (vendorId: VendorId) => void;
		isLocked?: boolean;
		/** Draft and vendor list the legitimate interest controls read. */
		legitimateInterests?: IABLegitimateInterestState;
		onVendorLegitimateInterestToggle?: (
			vendorId: VendorId,
			value: boolean
		) => void;
		/** Object to a purpose's legitimate interest, or withdraw the objection. */
		onPurposeObjection?: (purposeId: number, objected: boolean) => void;
		noStyle?: boolean;
		iabT: ResolvedIABCopy;
	} = $props();

	let isExpanded = $state(false);
	let showExamples = $state(false);
	let showVendors = $state(false);
	let purposeChecked = $state(false);

	// Ad tech providers can be the only partners of a purpose they need.
	const adTechProviders = $derived(purpose.adTechProviders ?? []);
	const partnerCount = $derived(countIABPartners([purpose]));

	const legIntVendors = $derived(
		purpose.vendors.filter((v) => v.usesLegitimateInterest)
	);
	const consentVendors = $derived(
		purpose.vendors.filter((v) => !v.usesLegitimateInterest)
	);

	const getVendorConsent = function getVendorConsent(
		vendorId: VendorId
	): boolean {
		return vendorConsents[String(vendorId)] ?? false;
	};

	const getVendorLegitimateInterest = function getVendorLegitimateInterest(
		vendorId: VendorId
	): boolean {
		return isLegitimateInterestAllowed(legitimateInterests, 'vendor', vendorId);
	};

	const isPurposeLIAllowed = $derived(
		isLegitimateInterestAllowed(legitimateInterests, 'purpose', purpose.id)
	);

	const handlePurposeLIObjection = function handlePurposeLIObjection() {
		onPurposeObjection?.(purpose.id, isPurposeLIAllowed);
	};

	const iabConsentVendors = $derived(consentVendors.filter((v) => !v.isCustom));
	const customConsentVendors = $derived(
		consentVendors.filter((v) => v.isCustom)
	);
	const iabLegIntVendors = $derived(legIntVendors.filter((v) => !v.isCustom));
	const customLegIntVendors = $derived(legIntVendors.filter((v) => v.isCustom));

	$effect(() => {
		purposeChecked = isEnabled;
	});

	// With no vendor on consent, a consent switch would look like an opt-out
	// while every vendor kept processing; the objection control is the one
	// that counts.
	const showConsentSwitch = $derived(
		!isLocked && (purpose.hasConsentBasis !== false || !onPurposeObjection)
	);

	const handlePurposeToggle = function handlePurposeToggle(value: boolean) {
		onToggle(value);
		for (const vendor of consentVendors) {
			onVendorToggle(vendor.id, value);
		}
	};
</script>

<PreferenceItem.Root
	bind:open={isExpanded}
	class={cx(noStyle, iabStyles.row)}
	data-testid={testId ?? `purpose-item-${purpose.id}`}
	noStyle
>
	<div class={cx(noStyle, iabStyles.rowMain)}>
		<PreferenceItem.Trigger class={cx(noStyle, iabStyles.rowTrigger)}>
			<ChevronRightIcon
				class={cx(noStyle, iabStyles.chevron)}
				width="14"
				height="14"
				aria-hidden={true}
				data-open={isExpanded}
			/>
			<span class={cx(noStyle, iabStyles.rowMeta)}>
				<span class={cx(noStyle, iabStyles.rowTitle)}>
					{purpose.name}
				</span>
				{#if partnerCount > 0 || legIntVendors.length > 0}
					<span class={cx(noStyle, iabStyles.rowSub)}>
						{iabT.preferenceCenter.purposeItem.partners.replace(
							'{count}',
							String(partnerCount)
						)}{legIntVendors.length > 0
							? ` · ${iabT.preferenceCenter.purposeItem.legitimateInterest}`
							: ''}
					</span>
				{/if}
			</span>
		</PreferenceItem.Trigger>

		{#if isLocked}
			<span class={cx(noStyle, iabStyles.alwaysOn)}>Always on</span>
		{:else if showConsentSwitch}
			<Switch.Root
				aria-label={purpose.name}
				bind:checked={purposeChecked}
				onclick={() => handlePurposeToggle(purposeChecked)}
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
		data-open={isExpanded}
		noStyle
	>
		{#if purpose.description}
			<p class={cx(noStyle, iabStyles.detailsCopy)}>
				{purpose.description}
			</p>
		{/if}

		{#if legIntVendors.length > 0 && onPurposeObjection}
			<div class={cx(noStyle, iabStyles.liRow)}>
				<span class={cx(noStyle, iabStyles.liLabel)}>
					<span>
						{iabT.preferenceCenter.purposeItem.vendorsUseLegitimateInterest.replace(
							'{count}',
							String(legIntVendors.length)
						)}
					</span>
					<span class={cx(noStyle, iabStyles.liHint)}>
						{iabT.preferenceCenter.purposeItem.rightToObject}
					</span>
				</span>
				<button
					type="button"
					onclick={handlePurposeLIObjection}
					class={cx(noStyle, iabStyles.moreChip)}
					aria-pressed={!isPurposeLIAllowed}
				>
					{isPurposeLIAllowed
						? iabT.preferenceCenter.purposeItem.objectButton
						: iabT.preferenceCenter.purposeItem.objected}
				</button>
			</div>
		{:else if legIntVendors.length > 0}
			<p class={cx(noStyle, iabStyles.detailsCopy)}>
				{iabT.preferenceCenter.purposeItem.vendorsUseLegitimateInterest.replace(
					'{count}',
					String(legIntVendors.length)
				)}
			</p>
		{/if}

		{#if purpose.illustrations && purpose.illustrations.length > 0}
			<PreferenceItem.Root
				bind:open={showExamples}
				noStyle
			>
				<PreferenceItem.Trigger class={cx(noStyle, iabStyles.rowTrigger)}>
					<ChevronRightIcon
						class={cx(noStyle, iabStyles.chevron)}
						width="12"
						height="12"
						aria-hidden={true}
						data-open={showExamples}
					/>
					<span class={cx(noStyle, iabStyles.rowSub)}>
						{iabT.preferenceCenter.purposeItem.examples} ({purpose.illustrations
							.length})
					</span>
				</PreferenceItem.Trigger>
				<PreferenceItem.Content
					class={cx(noStyle, iabStyles.details)}
					viewportClassName={cx(noStyle, iabStyles.detailsInner)}
					data-open={showExamples}
					noStyle
				>
					<ul class={cx(noStyle, iabStyles.purposeSubList)}>
						{#each purpose.illustrations as illustration (illustration)}
							<li>{illustration}</li>
						{/each}
					</ul>
				</PreferenceItem.Content>
			</PreferenceItem.Root>
		{/if}

		{#if partnerCount > 0}
			<PreferenceItem.Root
				bind:open={showVendors}
				noStyle
			>
				<PreferenceItem.Trigger class={cx(noStyle, iabStyles.rowTrigger)}>
					<ChevronRightIcon
						class={cx(noStyle, iabStyles.chevron)}
						width="12"
						height="12"
						aria-hidden={true}
						data-open={showVendors}
					/>
					<span class={cx(noStyle, iabStyles.rowSub)}>
						{iabT.preferenceCenter.purposeItem.partnersUsingPurpose} ({partnerCount})
					</span>
				</PreferenceItem.Trigger>
				<PreferenceItem.Content
					class={cx(noStyle, iabStyles.details)}
					viewportClassName={cx(noStyle, iabStyles.detailsInner)}
					data-open={showVendors}
					noStyle
				>
					{#if iabConsentVendors.length > 0}
						<p class={cx(noStyle, iabStyles.sectionHeading)}>
							{iabT.preferenceCenter.purposeItem.withYourPermission} ({iabConsentVendors.length})
						</p>
						<div class={cx(noStyle, iabStyles.purposeVendorsList)}>
							{#each iabConsentVendors as vendor (vendor.id)}
								{@const isConsented = getVendorConsent(vendor.id)}
								<div class={cx(noStyle, iabStyles.purposeVendorRow)}>
									<button
										type="button"
										onclick={() => onVendorClick(vendor.id)}
										class={cx(noStyle, iabStyles.purposeVendorLink)}
									>
										{vendor.name}
									</button>
									{#if !isLocked}
										<Switch.Root
											aria-label={vendor.name}
											checked={isConsented}
											onclick={() => onVendorToggle(vendor.id, !isConsented)}
											class={cx(noStyle, sw.root)}
											data-size="small"
										>
											<Switch.Control class={cx(noStyle, sw.track)}>
												<Switch.Thumb class={cx(noStyle, sw.thumb)} />
											</Switch.Control>
										</Switch.Root>
									{/if}
								</div>
							{/each}
						</div>
					{/if}

					{#if iabLegIntVendors.length > 0}
						<p class={cx(noStyle, iabStyles.sectionHeading)}>
							{iabT.preferenceCenter.purposeItem.legitimateInterest} ({iabLegIntVendors.length})
						</p>
						<div class={cx(noStyle, iabStyles.purposeVendorsList)}>
							{#each iabLegIntVendors as vendor (vendor.id)}
								{@const isConsented = getVendorConsent(vendor.id)}
								{@const isLIAllowed = getVendorLegitimateInterest(vendor.id)}
								{@const showLIControl = !!onVendorLegitimateInterestToggle}
								<div class={cx(noStyle, iabStyles.purposeVendorRow)}>
									<button
										type="button"
										onclick={() => onVendorClick(vendor.id)}
										class={cx(noStyle, iabStyles.purposeVendorLink)}
									>
										{vendor.name}
									</button>
									{#if !isLocked}
										{#if showLIControl}
											<button
												type="button"
												onclick={() =>
													onVendorLegitimateInterestToggle?.(
														vendor.id,
														!isLIAllowed
													)}
												class={cx(noStyle, iabStyles.moreChip)}
												aria-pressed={!isLIAllowed}
											>
												{isLIAllowed
													? iabT.preferenceCenter.purposeItem.objectButton
													: iabT.preferenceCenter.purposeItem.objected}
											</button>
										{:else}
											<Switch.Root
												aria-label={vendor.name}
												checked={isConsented}
												onclick={() => onVendorToggle(vendor.id, !isConsented)}
												class={cx(noStyle, sw.root)}
												data-size="small"
											>
												<Switch.Control class={cx(noStyle, sw.track)}>
													<Switch.Thumb class={cx(noStyle, sw.thumb)} />
												</Switch.Control>
											</Switch.Root>
										{/if}
									{/if}
								</div>
							{/each}
						</div>
					{/if}

					{#if customConsentVendors.length > 0 || customLegIntVendors.length > 0}
						<p class={cx(noStyle, iabStyles.sectionHeading)}>
							{iabT.preferenceCenter.vendorList.customVendorsHeading} ({customConsentVendors.length +
								customLegIntVendors.length})
						</p>
						<div class={cx(noStyle, iabStyles.purposeVendorsList)}>
							{#each customConsentVendors as vendor (vendor.id)}
								{@const isConsented = getVendorConsent(vendor.id)}
								<div class={cx(noStyle, iabStyles.purposeVendorRow)}>
									<button
										type="button"
										onclick={() => onVendorClick(vendor.id)}
										class={cx(noStyle, iabStyles.purposeVendorLink)}
									>
										{vendor.name}
										<span class={cx(noStyle, iabStyles.customBadge)}>
											{iabT.common.customPartner}
										</span>
									</button>
									{#if !isLocked}
										<Switch.Root
											aria-label={vendor.name}
											checked={isConsented}
											onclick={() => onVendorToggle(vendor.id, !isConsented)}
											class={cx(noStyle, sw.root)}
											data-size="small"
										>
											<Switch.Control class={cx(noStyle, sw.track)}>
												<Switch.Thumb class={cx(noStyle, sw.thumb)} />
											</Switch.Control>
										</Switch.Root>
									{/if}
								</div>
							{/each}
							{#each customLegIntVendors as vendor (vendor.id)}
								{@const isConsented = getVendorConsent(vendor.id)}
								{@const isLIAllowed = getVendorLegitimateInterest(vendor.id)}
								{@const showLIControl = !!onVendorLegitimateInterestToggle}
								<div class={cx(noStyle, iabStyles.purposeVendorRow)}>
									<button
										type="button"
										onclick={() => onVendorClick(vendor.id)}
										class={cx(noStyle, iabStyles.purposeVendorLink)}
									>
										{vendor.name}
										<span class={cx(noStyle, iabStyles.customBadge)}>
											{iabT.common.customPartner}
										</span>
									</button>
									{#if !isLocked}
										{#if showLIControl}
											<button
												type="button"
												onclick={() =>
													onVendorLegitimateInterestToggle?.(
														vendor.id,
														!isLIAllowed
													)}
												class={cx(noStyle, iabStyles.moreChip)}
												aria-pressed={!isLIAllowed}
											>
												{isLIAllowed
													? iabT.preferenceCenter.purposeItem.objectButton
													: iabT.preferenceCenter.purposeItem.objected}
											</button>
										{:else}
											<Switch.Root
												aria-label={vendor.name}
												checked={isConsented}
												onclick={() => onVendorToggle(vendor.id, !isConsented)}
												class={cx(noStyle, sw.root)}
												data-size="small"
											>
												<Switch.Control class={cx(noStyle, sw.track)}>
													<Switch.Thumb class={cx(noStyle, sw.thumb)} />
												</Switch.Control>
											</Switch.Root>
										{/if}
									{/if}
								</div>
							{/each}
						</div>
					{/if}

					{#if adTechProviders.length > 0}
						<p class={cx(noStyle, iabStyles.sectionHeading)}>
							{iabT.preferenceCenter.vendorList.adTechProvidersHeading} ({adTechProviders.length})
						</p>
						<div class={cx(noStyle, iabStyles.purposeVendorsList)}>
							{#each adTechProviders as provider (provider.id)}
								<div class={cx(noStyle, iabStyles.purposeVendorRow)}>
									<a
										href={provider.policyUrl}
										target="_blank"
										rel="noopener noreferrer"
										class={cx(noStyle, iabStyles.vendorLink)}
									>
										{provider.name}
									</a>
								</div>
							{/each}
						</div>
					{/if}
				</PreferenceItem.Content>
			</PreferenceItem.Root>
		{/if}
	</PreferenceItem.Content>
</PreferenceItem.Root>
