<!--
	@component
	Contract 2: the envelope's switch rows (impl/sdk.md §4.2) in the
	category group's look, for the banner's in-place choices and the
	Privacy Choices dialog's Preferences. A row's note and its nested
	operation, separate and step rows sit under it, always shown, so the
	render check finds every control; each switch is bound to its control.
	Test ids and roles follow the shared contract-2 DOM contract.

	@internal
-->
<script lang="ts">
	import styles from '@inth/sdk/ui/styles/components/consent-dialog';
	import expandStyles from '@inth/sdk/ui/styles/components/consent-expand';
	import type {
		SurfaceBoundActions,
		SurfaceRowView,
	} from '@inth/sdk/ui/utils/envelope-controller';
	import { getTextDirection } from '@inth/sdk/ui/utils/text-direction';

	import { getThemeContext } from '../../get-theme-context';
	import { sessionControl } from '../../session-binding';
	import type { SessionSurface } from '../../session-binding';
	import { cx, part } from './surface-parts.model';

	let {
		surface,
		rows,
		actions,
		idPrefix,
		testIdPrefix,
		noStyle = false,
	}: {
		surface: SessionSurface;
		rows: readonly SurfaceRowView[];
		/** The settings actions, recorded under the surface's source. */
		actions: () => SurfaceBoundActions;
		idPrefix: string;
		/** The surface the rows sit on, for the group's test id. */
		testIdPrefix: 'consent-banner' | 'consent-dialog';
		noStyle?: boolean;
	} = $props();

	const theme = getThemeContext();
	const switchPart = $derived(
		part('toggle', theme.theme, styles.switch, noStyle)
	);
	const language = $derived(surface.state.text.language);
</script>

{#snippet row(view: SurfaceRowView)}
	{@const nameId = `${idPrefix}-row-${view.id.replaceAll(/[^\w-]/gu, '-')}`}
	{@const noteId = `${nameId}-note`}
	{@const lang = view.lang === language ? undefined : view.lang}
	<div
		class={cx(noStyle, styles.category)}
		data-category={view.id}
		data-testid={`consent-widget-accordion-item-${view.id}`}
	>
		<div class={cx(noStyle, styles.categoryRow)}>
			<div class={cx(noStyle, styles.categoryText)}>
				<span
					class={cx(noStyle, styles.categoryName)}
					id={nameId}
					{...lang ? { dir: getTextDirection(lang), lang } : {}}
				>
					{view.title}
				</span>
				{#if view.note}
					<span
						class={cx(noStyle, styles.categoryDescription)}
						id={noteId}
					>
						{view.note}
					</span>
				{/if}
			</div>
			<button
				type="button"
				role="switch"
				aria-checked={view.checked}
				aria-label={view.title}
				aria-describedby={view.note ? noteId : undefined}
				disabled={view.disabled}
				class={switchPart.class}
				style={switchPart.style}
				data-state={view.checked ? 'checked' : 'unchecked'}
				data-inth-control={view.id}
				data-testid={`consent-widget-switch-${view.id}`}
				use:sessionControl={{ control: view.id, surface }}
				onclick={() => actions().toggle(view.id, !view.checked)}
			></button>
		</div>
		{#if view.children.length > 0}
			<div
				class={cx(noStyle, expandStyles.group)}
				data-testid={`consent-widget-nested-${view.id}`}
			>
				{#each view.children as child (child.id)}
					{@render row(child)}
				{/each}
			</div>
		{/if}
	</div>
{/snippet}

<div
	class={cx(noStyle, expandStyles.group)}
	data-testid={testIdPrefix === 'consent-banner'
		? 'consent-banner-category-group'
		: 'consent-dialog-category-group'}
>
	{#each rows as view (view.id)}
		{@render row(view)}
	{/each}
</div>
