<script lang="ts">
	/** A stack and the purposes it covers (React's `StackRow`). */
	import {
		countIABPartners,
		isLegitimateInterestAllowed,
	} from '@inth/sdk/iab/headless';
	import type {
		HeadlessIABDisplayStackRow,
		HeadlessIABVendorId as VendorId,
	} from '@inth/sdk/iab/headless';
	import type { ResolvedIABCopy } from '@inth/sdk/surface-state';
	import iabStyles from '@inth/sdk/ui/styles/components/iab-surface';

	import type { SvelteIABState } from '../../consent-context.model';
	import { cx } from '../parts/surface-parts.model';
	import IABChevronIcon from './iab-chevron-icon.svelte';
	import IABPurposeItem from './iab-purpose-item.svelte';
	import { togglePurposeAndVendors } from './iab-purpose-toggle';
	import IABRowSwitch from './iab-row-switch.svelte';

	let {
		stack,
		iabState,
		iabT,
		noStyle = false,
		onSelectVendor,
	}: {
		stack: HeadlessIABDisplayStackRow;
		iabState: SvelteIABState;
		iabT: ResolvedIABCopy;
		noStyle?: boolean;
		onSelectVendor: (vendorId: VendorId) => void;
	} = $props();

	let open = $state(false);
	const consentPurposes = $derived(
		stack.purposes.filter((p) => p.hasConsentBasis)
	);
	const allEnabled = $derived(
		consentPurposes.length > 0 &&
			consentPurposes.every((p) => iabState.purposeConsents[p.id] ?? false)
	);
	const partnerCount = $derived(countIABPartners(stack.purposes));

	const toggleStack = function toggleStack(next: boolean) {
		for (const purpose of consentPurposes) {
			togglePurposeAndVendors(iabState, purpose, next);
		}
	};
</script>

<div
	class={cx(noStyle, iabStyles.row)}
	data-testid={stack.testId}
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
				<span class={cx(noStyle, iabStyles.rowTitle)}>{stack.name}</span>
				<span class={cx(noStyle, iabStyles.rowSub)}
					>{iabT.preferenceCenter.vendorList.purposeCount.replace(
						'{count}',
						String(stack.purposes.length)
					)} · {partnerCount}
					{partnerCount === 1
						? iabT.preferenceCenter.vendorList.partnerSingular
						: iabT.preferenceCenter.vendorList.partnerPlural}</span
				>
			</span>
		</button>
		{#if consentPurposes.length > 0}
			<IABRowSwitch
				label={stack.name}
				checked={allEnabled}
				{noStyle}
				onCheckedChange={toggleStack}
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
				{#if stack.description}
					<p class={cx(noStyle, iabStyles.detailsCopy)}>{stack.description}</p>
				{/if}
				<div class={cx(noStyle, iabStyles.nestedList)}>
					{#each stack.purposes as purpose (purpose.testId)}
						{@const hasLI = purpose.vendors.some(
							(v) => v.usesLegitimateInterest
						)}
						<IABPurposeItem
							row={purpose}
							checked={iabState.purposeConsents[purpose.id] ?? false}
							liAllowed={hasLI}
							liChecked={isLegitimateInterestAllowed(
								iabState,
								'purpose',
								purpose.id
							)}
							{iabState}
							{iabT}
							{noStyle}
							{onSelectVendor}
							onToggleConsent={(next) =>
								togglePurposeAndVendors(iabState, purpose, next)}
							onToggleLI={hasLI
								? (next) => iabState.setPurposeObjection(purpose.id, !next)
								: undefined}
						/>
					{/each}
				</div>
			</div>
		</div>
	</div>
</div>
