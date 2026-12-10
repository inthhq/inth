<script lang="ts">
	/** One purpose, special purpose, special feature or feature row (React's `PurposeRow`). */
	import { countIABPartners } from '@inth/sdk/iab/headless';
	import type {
		HeadlessIABDisplayRow,
		HeadlessIABVendorId as VendorId,
	} from '@inth/sdk/iab/headless';
	import type { ResolvedIABCopy } from '@inth/sdk/surface-state';
	import iabStyles from '@inth/sdk/ui/styles/components/iab-surface';

	import type { SvelteIABState } from '../../consent-context.model';
	import { cx } from '../parts/surface-parts.model';
	import IABChevronIcon from './iab-chevron-icon.svelte';
	import IABPurposePartnerList from './iab-purpose-partner-list.svelte';
	import IABRowSwitch from './iab-row-switch.svelte';

	let {
		row,
		checked,
		liAllowed,
		liChecked,
		iabState,
		iabT,
		noStyle = false,
		onToggleConsent,
		onToggleLI,
		onSelectVendor,
	}: {
		row: HeadlessIABDisplayRow;
		checked: boolean;
		/** Whether a vendor processes the purpose on legitimate interest. */
		liAllowed: boolean;
		/** Whether that legitimate interest is allowed (not objected to). */
		liChecked: boolean;
		iabState: SvelteIABState;
		iabT: ResolvedIABCopy;
		noStyle?: boolean;
		onToggleConsent?: (next: boolean) => void;
		onToggleLI?: (next: boolean) => void;
		onSelectVendor?: (vendorId: VendorId) => void;
	} = $props();

	let open = $state(false);
	const partnerCount = $derived(countIABPartners([row]));
</script>

<div
	class={cx(noStyle, iabStyles.row)}
	data-testid={row.testId}
>
	<div class={cx(noStyle, iabStyles.rowMain)}>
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
			<span class={cx(noStyle, iabStyles.rowMeta)}>
				<span class={cx(noStyle, iabStyles.rowTitle)}>{row.name}</span>
				{#if partnerCount > 0}
					<span class={cx(noStyle, iabStyles.rowSub)}
						>{partnerCount}
						{partnerCount === 1
							? iabT.preferenceCenter.vendorList.partnerSingular
							: iabT.preferenceCenter.vendorList.partnerPlural}{liAllowed
							? ` · ${iabT.preferenceCenter.purposeItem.legitimateInterest}`
							: ''}</span
					>
				{/if}
			</span>
		</button>
		{#if row.locked}
			<span class={cx(noStyle, iabStyles.alwaysOn)}>{iabT.common.alwaysOn}</span
			>
		{:else if row.toggle !== 'none' && row.hasConsentBasis && onToggleConsent}
			<IABRowSwitch
				label={row.name}
				{checked}
				{noStyle}
				onCheckedChange={onToggleConsent}
			/>
		{/if}
	</div>

	<div
		class={cx(noStyle, iabStyles.details)}
		data-open={open}
		inert={!open}
	>
		<div class={cx(noStyle, iabStyles.detailsInner)}>
			<div class={cx(noStyle, iabStyles.detailsBody)}>
				{#if row.description}
					<p class={cx(noStyle, iabStyles.detailsCopy)}>{row.description}</p>
				{/if}
				{#if liAllowed && onToggleLI}
					<div class={cx(noStyle, iabStyles.liRow)}>
						<span class={cx(noStyle, iabStyles.liLabel)}>
							<span>{iabT.preferenceCenter.purposeItem.legitimateInterest}</span
							>
							<span class={cx(noStyle, iabStyles.liHint)}>
								{liChecked
									? iabT.preferenceCenter.purposeItem.rightToObject
									: iabT.preferenceCenter.purposeItem.objected}
							</span>
						</span>
						<IABRowSwitch
							label={`${row.name} — ${iabT.preferenceCenter.purposeItem.legitimateInterest}`}
							checked={liChecked}
							{noStyle}
							onCheckedChange={onToggleLI}
						/>
					</div>
				{/if}
				{#if row.illustrations && row.illustrations.length > 0}
					<ul class={cx(noStyle, iabStyles.purposeSubList)}>
						{#each row.illustrations as illustration, index (index)}
							<li>{illustration}</li>
						{/each}
					</ul>
				{/if}
				<IABPurposePartnerList
					{row}
					{iabState}
					{iabT}
					{noStyle}
					{onSelectVendor}
				/>
			</div>
		</div>
	</div>
</div>
