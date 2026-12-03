<script lang="ts">
	import type { ProcessedFeature } from '@inth/sdk/iab/headless';
	import type { ResolvedIABCopy } from '@inth/sdk/surface-state';
	/**
	 * One informational IAB Feature row.
	 *
	 * TCF Policies v5.0.b forbid showing Features next to a control that
	 * cannot be disabled, so this row has no switch, no lock and no
	 * per-vendor toggles. It shows the name, the description, the
	 * illustrations and the names of the vendors that use the feature.
	 */
	import iabStyles from '@inth/sdk/ui/styles/components/iab-surface';

	import { PreferenceItem } from '../../primitives';
	import ChevronRightIcon from '../icons/chevron-right-icon.svelte';
	import { cx } from '../parts/surface-parts.model';

	let {
		feature,
		testId,
		noStyle = false,
		iabT,
	}: {
		feature: ProcessedFeature;
		/** The row's `data-testid`, from the shared display model. */
		testId?: string;
		noStyle?: boolean;
		iabT: ResolvedIABCopy;
	} = $props();

	let isExpanded = $state(false);
	let showExamples = $state(false);
	let showVendors = $state(false);
</script>

<PreferenceItem.Root
	bind:open={isExpanded}
	class={cx(noStyle, iabStyles.row)}
	data-testid={testId ?? `feature-item-${feature.id}`}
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
					{feature.name}
				</span>
				<span class={cx(noStyle, iabStyles.rowSub)}>
					{iabT.preferenceCenter.purposeItem.partners.replace(
						'{count}',
						String(feature.vendors.length)
					)}
				</span>
			</span>
		</PreferenceItem.Trigger>
	</div>

	<PreferenceItem.Content
		class={cx(noStyle, iabStyles.details)}
		viewportClassName={cx(noStyle, iabStyles.detailsInner)}
		innerClassName={cx(noStyle, iabStyles.detailsBody)}
		data-open={isExpanded}
		noStyle
	>
		{#if feature.description}
			<p class={cx(noStyle, iabStyles.detailsCopy)}>
				{feature.description}
			</p>
		{/if}

		{#if feature.illustrations.length > 0}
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
						{iabT.preferenceCenter.purposeItem.examples} ({feature.illustrations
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
						{#each feature.illustrations as illustration (illustration)}
							<li>{illustration}</li>
						{/each}
					</ul>
				</PreferenceItem.Content>
			</PreferenceItem.Root>
		{/if}

		<!-- Vendors using the feature: names only, no controls -->
		{#if feature.vendors.length > 0}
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
						{iabT.preferenceCenter.vendorList.iabVendorsHeading} ({feature
							.vendors.length})
					</span>
				</PreferenceItem.Trigger>
				<PreferenceItem.Content
					class={cx(noStyle, iabStyles.details)}
					viewportClassName={cx(noStyle, iabStyles.detailsInner)}
					data-open={showVendors}
					noStyle
				>
					<ul class={cx(noStyle, iabStyles.purposeSubList)}>
						{#each feature.vendors as vendor (vendor.id)}
							<li>{vendor.name}</li>
						{/each}
					</ul>
				</PreferenceItem.Content>
			</PreferenceItem.Root>
		{/if}
	</PreferenceItem.Content>
</PreferenceItem.Root>
