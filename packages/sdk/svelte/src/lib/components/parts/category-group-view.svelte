<script
	lang="ts"
	module
>
	import type { CategoryGroupSurface } from './category-group.model';

	/**
	 * The group's test ids on each surface, spelled out so each one matches
	 * `internals/conformance/src/contract/test-ids.ts`. A switch's id is the
	 * prefix plus its category; a vendor switch's, the prefix plus
	 * `<category>-<vendor id>`.
	 */
	const GROUP_TEST_IDS = {
		'consent-banner': {
			group: 'consent-banner-category-group',
			switchPrefix: 'consent-banner-category-switch-',
			vendorSwitchPrefix: 'consent-banner-vendor-switch-',
			vendorTablePrefix: 'consent-banner-vendor-table-',
			vendorTriggerPrefix: 'consent-banner-vendor-trigger-',
		},
		'consent-dialog': {
			group: 'consent-dialog-category-group',
			switchPrefix: 'consent-dialog-category-switch-',
			vendorSwitchPrefix: 'consent-dialog-vendor-switch-',
			vendorTablePrefix: 'consent-dialog-vendor-table-',
			vendorTriggerPrefix: 'consent-dialog-vendor-trigger-',
		},
	} as const satisfies Record<CategoryGroupSurface, Record<string, string>>;

	/**
	 * Whether a click on a row's text should toggle its switch (CAT-10): not
	 * on a link or control, nor while the visitor selected text.
	 */
	const isToggleClick = function isToggleClick(
		event: MouseEvent & { currentTarget: HTMLElement }
	): boolean {
		const target = event.target as Element | null;
		if (target?.closest('a, button, input')) {
			return false;
		}
		const selection = event.currentTarget.ownerDocument.getSelection();
		return !selection || selection.isCollapsed;
	};
</script>

<script lang="ts">
	/**
	 * The category group's markup (CAT-01..10): one row per category, its
	 * name and description inline and a switch named by both (SR-06), or
	 * "Always on"; under it the vendor trigger and table. Contract 1 feeds it
	 * from the kernel (`category-group.svelte`); contract 2 from the envelope
	 * (`envelopePanel`), so both draw the same DOM. (The description's and
	 * the note's blocks are joined, so a contract-1 row holds no text node
	 * more than it did before the note.)
	 *
	 * @internal
	 */
	import {
		revealDisclosure,
		scheduleReveal,
	} from '@inth/sdk/ui/primitives/surface';
	import styles from '@inth/sdk/ui/styles/components/consent-dialog';
	import expandStyles from '@inth/sdk/ui/styles/components/consent-expand';
	import type { AllThemeKeys } from '@inth/sdk/ui/theme';
	import type { Snippet } from 'svelte';
	import { tick } from 'svelte';
	import { SvelteMap } from 'svelte/reactivity';

	import { getThemeContext } from '../../get-theme-context';
	import { textAttributes, vendorOpenerKey } from './category-group.model';
	import type {
		CategoryGroupCopy,
		CategoryRowModel,
		VendorMode,
		VendorRowModel,
	} from './category-group.model';
	import ChoiceSwitch from './choice-switch.svelte';
	import Icon from './icon.svelte';
	import { cx, part } from './surface-parts.model';
	import { useSurfaceSession } from './use-surface-session.svelte';

	let {
		rows,
		idPrefix,
		testIdPrefix,
		copy,
		footer,
		noStyle = false,
		vendors: vendorMode = 'accordion',
		onOpenVendors,
		themeKey,
		vendorTableThemeKey,
	}: {
		rows: readonly CategoryRowModel[];
		/**
		 * Prefix for the rows' element ids, one per layer, so a switch's
		 * `aria-labelledby` never resolves into another layer (SR-05).
		 */
		idPrefix: string;
		/** The surface it renders on, which prefixes its test ids. */
		testIdPrefix: CategoryGroupSurface;
		copy: CategoryGroupCopy;
		/** A row after the categories, such as the read-only advertising row. */
		footer?: Snippet;
		noStyle?: boolean;
		vendors?: VendorMode;
		/** Opens a category's vendor sheet, for `vendors: 'sheet'`. */
		onOpenVendors?: (category: string, opener: string) => void;
		/** The `theme.slots` key that styles the group. */
		themeKey?: AllThemeKeys;
		/** The `theme.slots` key that styles each vendor table. */
		vendorTableThemeKey?: AllThemeKeys;
	} = $props();

	const theme = getThemeContext();
	const surface = useSurfaceSession();

	const testIds = $derived(GROUP_TEST_IDS[testIdPrefix]);
	const groupPart = $derived(
		part(themeKey, theme.theme, expandStyles.group, noStyle)
	);
	const tablePart = $derived(
		part(vendorTableThemeKey, theme.theme, styles.vendorTable, noStyle)
	);

	const openVendors = new SvelteMap<string, boolean>();
	const triggers: Partial<Record<string, HTMLButtonElement>> = $state({});
	const panels: Partial<Record<string, HTMLDivElement>> = $state({});

	/**
	 * Bring an opened vendor table into view without scrolling its trigger
	 * out (LAY-05), unless the surface moved on (PERM-16).
	 */
	let cancelReveal: (() => void) | undefined;
	let destroyed = false;
	const reveal = async function reveal(category: string) {
		await tick();
		cancelReveal?.();
		cancelReveal = undefined;
		// Unmounted while the table rendered: nothing is left to reveal, and
		// a reveal scheduled now would outlive the component.
		if (destroyed) {
			return;
		}
		const { session } = surface;
		const { token } = session.getState();
		cancelReveal = scheduleReveal(
			() => {
				const trigger = triggers[category];
				const panel = panels[category];
				if (trigger && panel) {
					revealDisclosure(trigger, panel);
				}
			},
			{ isCurrent: () => session.isCurrent(token) }
		);
	};
	$effect(() => () => {
		destroyed = true;
		cancelReveal?.();
	});

	const onTrigger = function onTrigger(category: string) {
		if (vendorMode === 'sheet') {
			onOpenVendors?.(category, vendorOpenerKey(category));
			return;
		}
		const open = openVendors.get(category) === true;
		openVendors.set(category, !open);
		if (!open) {
			void reveal(category);
		}
	};
</script>

{#snippet vendorTable(
	category: string,
	categoryTitle: string,
	listed: readonly VendorRowModel[]
)}
	{@const tableCopy = copy.vendors({
		category: categoryTitle,
		count: listed.length,
		onCount: 0,
		open: true,
	})}
	<!-- The vendor table lays out as a CSS grid of 40px lines; ARIA table
	     roles keep its table semantics, which some engines drop from a
	     <table> restyled as a grid. -->
	<div
		class={tablePart.class}
		style={tablePart.style}
		role="table"
		aria-label={tableCopy.table}
		data-testid={testIds.vendorTablePrefix + category}
	>
		<div
			class={cx(noStyle, styles.vendorHead)}
			role="row"
		>
			<span role="columnheader">{tableCopy.vendorColumn}</span>
			<span role="columnheader">{tableCopy.purposeColumn}</span>
			<span role="columnheader">
				<span class={cx(noStyle, styles.visuallyHidden)}>
					{tableCopy.policyColumn}
				</span>
			</span>
			<span role="columnheader">
				<span class={cx(noStyle, styles.visuallyHidden)}>
					{tableCopy.switchColumn}
				</span>
			</span>
		</div>
		{#each listed as vendor (vendor.id)}
			{@const nameId = `${idPrefix}-vendor-${category}-${vendor.id}`}
			{@const purposeId = `${nameId}-purpose`}
			{@const pressable = vendor.toggleable && vendor.disabled !== true}
			<!-- A pointer shortcut like a label's; the switch stays the only
			     keyboard and focus target (CAT-10). -->
			<!-- svelte-ignore a11y_click_events_have_key_events, a11y_interactive_supports_focus -->
			<div
				class={cx(noStyle, styles.vendorRow)}
				role="row"
				data-row-toggle={pressable ? '' : undefined}
				onclick={(event) => {
					if (pressable && isToggleClick(event)) {
						vendor.onToggle(!vendor.checked);
					}
				}}
			>
				<span
					role="cell"
					class={cx(noStyle, styles.vendorName)}
					id={nameId}
					{...textAttributes(vendor.name)}
				>
					{vendor.name.text}
				</span>
				<span
					role="cell"
					class={cx(noStyle, styles.vendorPurpose)}
					id={purposeId}
					title={vendor.description}
					{...textAttributes({ lang: vendor.descriptionLang })}
				>
					{vendor.description}
				</span>
				<span role="cell">
					{#if vendor.privacyPolicyUrl}
						<a
							class={cx(noStyle, styles.vendorLink)}
							href={vendor.privacyPolicyUrl}
							target="_blank"
							rel="noopener noreferrer"
							aria-label={tableCopy.policyLink(vendor.name.text)}
						>
							<Icon
								name="external"
								size={13}
							/>
						</a>
					{/if}
				</span>
				<span role="cell">
					{#if vendor.toggleable}
						<ChoiceSwitch
							checked={vendor.checked}
							disabled={vendor.disabled}
							size="small"
							{noStyle}
							labelledby={nameId}
							describedby={vendor.description ? purposeId : undefined}
							testId={`${testIds.vendorSwitchPrefix}${category}-${vendor.id}`}
							attributes={vendor.switchAttributes}
							control={vendor.switchControl}
							onCheckedChange={(next) => vendor.onToggle(next)}
						/>
					{/if}
				</span>
			</div>
		{/each}
	</div>
{/snippet}

<div
	class={groupPart.class}
	style={groupPart.style}
	data-testid={testIds.group}
>
	{#each rows as row (row.key)}
		{@const name = row.key}
		{@const nameId = `${idPrefix}-category-${name}`}
		{@const descriptionId = `${nameId}-description`}
		{@const noteId = `${nameId}-note`}
		{@const pressable = !row.alwaysOn && row.disabled !== true}
		{@const listed = vendorMode === 'none' ? [] : row.vendors}
		{@const vendorsOn = listed.filter((vendor) => vendor.checked).length}
		{@const open = openVendors.get(name) === true}
		{@const tablePanelId = `${idPrefix}-vendors-${name}`}
		{@const triggerCopy = copy.vendors({
			category: row.titleText,
			count: listed.length,
			onCount: vendorsOn,
			open,
		})}
		{@const describedBy =
			[row.description ? descriptionId : '', row.note ? noteId : '']
				.filter(Boolean)
				.join(' ') || undefined}
		{@const showTrigger =
			listed.length > 0 &&
			(vendorMode === 'accordion' || vendorMode === 'sheet')}
		<div
			class={cx(noStyle, styles.category)}
			data-category={name}
		>
			<!-- A pointer shortcut like a label's; the switch stays the only
			     keyboard and focus target (CAT-10). -->
			<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
			<div
				class={cx(noStyle, styles.categoryRow)}
				data-row-toggle={pressable ? '' : undefined}
				onclick={(event) => {
					if (pressable && isToggleClick(event)) {
						row.onToggle(!row.checked);
					}
				}}
			>
				<div class={cx(noStyle, styles.categoryText)}>
					<span
						class={cx(noStyle, styles.categoryName)}
						id={nameId}
						{...textAttributes(row.title)}
					>
						{row.title.text}
					</span>
					{#if row.description}
						<span
							class={cx(noStyle, styles.categoryDescription)}
							id={descriptionId}
							{...textAttributes(row.description)}
						>
							{row.description.text}
						</span>
					{/if}{#if row.note}
						<span
							class={cx(noStyle, styles.categoryDescription)}
							id={noteId}
							{...textAttributes(row.note)}
						>
							{row.note.text}
						</span>
					{/if}
				</div>
				{#if row.alwaysOn}
					<span class={cx(noStyle, styles.categoryState)}>{copy.alwaysOn}</span>
				{:else}
					<ChoiceSwitch
						checked={row.checked}
						disabled={row.disabled}
						{noStyle}
						labelledby={nameId}
						describedby={describedBy}
						testId={testIds.switchPrefix + name}
						attributes={row.switchAttributes}
						control={row.switchControl}
						onCheckedChange={(next) => row.onToggle(next)}
					/>
				{/if}
			</div>
			{#if showTrigger}
				<button
					bind:this={triggers[name]}
					type="button"
					class={cx(noStyle, styles.vendorTrigger)}
					aria-expanded={vendorMode === 'accordion' ? open : undefined}
					aria-controls={vendorMode === 'accordion' ? tablePanelId : undefined}
					aria-haspopup={vendorMode === 'sheet' ? 'dialog' : undefined}
					data-opener={vendorOpenerKey(name)}
					data-testid={testIds.vendorTriggerPrefix + name}
					onclick={() => onTrigger(name)}
				>
					<!-- The name starts with the visible text (CAT-05). -->
					<span>
						{triggerCopy.trigger}<span
							class={cx(noStyle, styles.visuallyHidden)}
							>{` ${triggerCopy.triggerSuffix}`}</span
						>
					</span>
					<span class={cx(noStyle, styles.vendorMeta)}>
						{triggerCopy.onCount}
						<!-- A sheet comes in from the end; an accordion opens downwards. -->
						<span
							class={cx(noStyle, styles.chevron)}
							data-direction={vendorMode === 'sheet' ? 'end' : 'down'}
						>
							<Icon
								name={vendorMode === 'sheet' ? 'chevron-end' : 'chevron-down'}
							/>
						</span>
					</span>
				</button>
			{/if}
			{#if vendorMode === 'accordion' && listed.length > 0}
				<div
					bind:this={panels[name]}
					class={cx(noStyle, styles.disclosure)}
					id={tablePanelId}
					data-open={open}
					inert={!open}
				>
					<div class={cx(noStyle, styles.disclosureInner)}>
						{@render vendorTable(name, row.titleText, listed)}
					</div>
				</div>
			{/if}
			{#if vendorMode === 'inline' && listed.length > 0}
				{@render vendorTable(name, row.titleText, listed)}
			{/if}
		</div>
	{/each}
	{@render footer?.()}
</div>
