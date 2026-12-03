<script lang="ts">
	import { countIABPartners } from '@inth/sdk/iab/headless';
	import type {
		HeadlessIABVendorId as VendorId,
		IABLegitimateInterestState,
		ProcessedStack,
	} from '@inth/sdk/iab/headless';
	import type { ResolvedIABCopy } from '@inth/sdk/surface-state';
	import iabStyles from '@inth/sdk/ui/styles/components/iab-surface';
	import switchStyles from '@inth/sdk/ui/styles/components/switch';

	import { PreferenceItem, Switch } from '../../primitives';
	import ChevronRightIcon from '../icons/chevron-right-icon.svelte';
	import { cx } from '../parts/surface-parts.model';
	import IABPurposeItem from './iab-purpose-item.svelte';

	const sw = switchStyles;

	let {
		stack,
		testId,
		consents,
		onToggle,
		vendorConsents,
		onVendorToggle,
		onVendorClick,
		legitimateInterests,
		onVendorLegitimateInterestToggle,
		onPurposeObjection,
		noStyle = false,
		iabT,
	}: {
		/** A stack, or a display-model row whose purposes carry `hasConsentBasis`. */
		stack: Omit<ProcessedStack, 'purposes'> & {
			purposes: (ProcessedStack['purposes'][number] & {
				hasConsentBasis?: boolean;
				testId?: string;
			})[];
		};
		testId?: string;
		consents: Record<number, boolean>;
		onToggle: (purposeId: number, value: boolean) => void;
		vendorConsents: Record<string, boolean>;
		onVendorToggle: (vendorId: VendorId, value: boolean) => void;
		onVendorClick: (vendorId: VendorId) => void;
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
	let stackChecked = $state(false);

	// The stack switch covers the purposes some vendor processes on consent.
	// The others offer only their own objection control; without one, the
	// rows keep their consent switch and the stack covers them too.
	const consentPurposes = $derived(
		stack.purposes.filter(
			(p) => p.hasConsentBasis !== false || !onPurposeObjection
		)
	);
	const allEnabled = $derived(
		consentPurposes.length > 0 &&
			consentPurposes.every((p) => consents[p.id] ?? false)
	);
	const enabledCount = $derived(
		consentPurposes.filter((p) => consents[p.id] ?? false).length
	);

	$effect(() => {
		stackChecked = allEnabled;
	});

	const handleStackToggle = function handleStackToggle(value: boolean) {
		for (const purpose of consentPurposes) {
			onToggle(purpose.id, value);
			for (const vendor of purpose.vendors) {
				if (!vendor.usesLegitimateInterest) {
					onVendorToggle(vendor.id, value);
				}
			}
		}
	};

	const totalVendors = $derived(countIABPartners(stack.purposes));
</script>

<PreferenceItem.Root
	bind:open={isExpanded}
	class={cx(noStyle, iabStyles.row)}
	data-testid={testId ?? `stack-item-${stack.id}`}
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
					{stack.name}
				</span>
				<span class={cx(noStyle, iabStyles.rowSub)}>
					{stack.purposes.length} purposes · {enabledCount} on · {totalVendors}
					{totalVendors === 1
						? iabT.preferenceCenter.vendorList.partnerSingular
						: iabT.preferenceCenter.vendorList.partnerPlural}
				</span>
			</span>
		</PreferenceItem.Trigger>

		{#if consentPurposes.length > 0}
			<Switch.Root
				aria-label={stack.name}
				bind:checked={stackChecked}
				onclick={() => handleStackToggle(stackChecked)}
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
		{#if stack.description}
			<p class={cx(noStyle, iabStyles.detailsCopy)}>{stack.description}</p>
		{/if}
		<div class={cx(noStyle, iabStyles.nestedList)}>
			{#each stack.purposes as purpose (purpose.id)}
				<IABPurposeItem
					{purpose}
					testId={purpose.testId}
					isEnabled={consents[purpose.id] ?? false}
					onToggle={(value) => onToggle(purpose.id, value)}
					{vendorConsents}
					{onVendorToggle}
					{onVendorClick}
					{legitimateInterests}
					{onVendorLegitimateInterestToggle}
					{onPurposeObjection}
					{noStyle}
					{iabT}
				/>
			{/each}
		</div>
	</PreferenceItem.Content>
</PreferenceItem.Root>
