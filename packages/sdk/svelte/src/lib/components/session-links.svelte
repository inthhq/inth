<!--
	@component
	The envelope's links on a surface (impl/sdk.md §4.2), composed from the
	banner's right-link button. The banner shows its first-layer rights,
	objection switches and close; settings list each right with its status,
	a separate "allow again" and the two-step confirmation. The links
	required on every page are the provider's own region.

	@internal
-->
<script
	lang="ts"
	module
>
	import { SESSION_CLASSES } from '@inth/sdk/ui/utils/envelope-styles';
	import type {
		SurfaceControl,
		SurfaceText,
	} from '@inth/sdk/ui/utils/envelope-surface';
	import {
		OPT_OUT_ICON,
		OPT_OUT_ICON_KIND,
	} from '@inth/sdk/ui/utils/opt-out-icon';
	import { getTextDirection } from '@inth/sdk/ui/utils/text-direction';

	// oxlint-disable-next-line no-use-before-define -- Declared in the markup below.
	export { controlLabel, optOutIcon };
</script>

<script lang="ts">
	import styles from '@inth/sdk/ui/styles/components/consent-banner';
	import switchStyles from '@inth/sdk/ui/styles/components/switch';
	import { resolveStyles, toStyleAttributeValue } from '@inth/sdk/ui/utils';

	import { getConsentContext, getThemeContext } from '../context.svelte';
	import { Switch } from '../primitives/switch';
	import { sessionControl } from '../session-binding';
	import type { SessionSurface } from '../session-binding';

	let {
		surface,
		layer,
	}: {
		surface: SessionSurface;
		layer: 'first' | 'settings';
	} = $props();

	const consent = getConsentContext();
	const theme = getThemeContext();
	const noStyle = $derived(theme.noStyle ?? false);
	const state = $derived(surface.state);
	const source = $derived(layer === 'first' ? 'banner' : 'dialog');
	const stale = $derived(layer === 'settings' ? state.staleNote : undefined);
	const shown = $derived(layer === 'first' ? state.banner : null);
	const rights = $derived(
		layer === 'first'
			? (shown?.rights ?? []).map((control) => ({
					control,
					exercised: (control.exercised?.length ?? 0) > 0,
					right: undefined,
				}))
			: state.rightEntries
	);
	const objections = $derived(shown?.objections ?? []);
	const close = $derived(shown?.close);
	const rightsStyle = $derived(
		resolveStyles(
			'consentBannerRights',
			theme.theme,
			{ baseClassName: styles.rights, noStyle },
			noStyle
		)
	);
	const rightLinkStyle = $derived(
		resolveStyles(
			'consentBannerRightLink',
			theme.theme,
			{ baseClassName: styles.rightLink, noStyle },
			noStyle
		)
	);
	const toggleStyle = $derived(
		resolveStyles(
			'toggle',
			theme.theme,
			{ baseClassName: switchStyles.root, noStyle },
			noStyle
		)
	);
	const rightsOfPolicy = $derived(consent.snapshot.policyRule.rights.join(' '));
	// The banner keeps showing what it opened with after delivery ends the first layer.
	const current = (id: string) =>
		state.envelope?.controls.find((c) => c.id === id) ??
		state.banner?.view.envelope.controls.find((c) => c.id === id);
	const confirmDeadline = $derived(
		state.confirm ? new Date(state.confirm.deadline) : null
	);
</script>

<!-- A control's label, with `lang` and `dir` when it is in another language than the surface (§5.4). -->
{#snippet controlLabel(
	text: SurfaceText,
	control: SurfaceControl,
	fallback?: string
)}
	{@const label = text.labelOf(control, fallback)}
	{#if label && label.lang === text.language}
		{label.text}
	{:else if label}
		<span
			lang={label.lang}
			dir={getTextDirection(label.lang)}>{label.text}</span
		>
	{/if}
{/snippet}

<!-- The CPPA opt-out icon in its official colours, for right links that ask for it (§4.6 icon). -->
{#snippet optOutIcon(control: SurfaceControl)}
	{#if control.icon === OPT_OUT_ICON_KIND}
		<svg
			aria-hidden="true"
			focusable="false"
			class={SESSION_CLASSES.optOutIcon}
			data-testid="consent-opt-out-icon"
			viewBox={OPT_OUT_ICON.viewBox}
			width={OPT_OUT_ICON.width}
			height={OPT_OUT_ICON.height}
		>
			{#each OPT_OUT_ICON.paths as { d, fill } (d)}
				<path
					{d}
					{fill}
				/>
			{/each}
		</svg>
	{/if}
{/snippet}

<!-- A right link or close, bound to its envelope control. A locked control
     renders the pack's text (§4.2 locked controls). -->
{#snippet rightLink(id: string, controlRight: string | undefined)}
	{@const entry = current(id)}
	{#if entry}
		{@const groupLabel = state.rightEntries.find(
			(e) => e.control.id === id && e.right === controlRight
		)?.label}
		<button
			type="button"
			class={rightLinkStyle.className || ''}
			style={toStyleAttributeValue(rightLinkStyle.style)}
			data-action="right"
			data-inth-control={entry.id}
			data-inth-rights={rightsOfPolicy}
			data-testid={`consent-banner-right-link-${entry.id}`}
			use:sessionControl={{ control: entry.id, surface }}
			onclick={() => {
				const actions = surface.actions(source);
				if (entry.kind === 'right-link') {
					actions.pressRight(entry.id, surface.host, controlRight);
				} else if (entry.kind === 'close') {
					actions.close();
				} else {
					void actions.press(entry.id);
				}
			}}
		>
			{#if groupLabel === undefined}
				{@render controlLabel(
					state.text,
					entry,
					entry.kind === 'close' ? state.closeText : undefined
				)}{@render optOutIcon(entry)}
			{:else}
				{groupLabel}
			{/if}
		</button>
	{/if}
{/snippet}

{#if stale}
	<output data-testid="consent-dialog-stale">{stale}</output>
{/if}
{#if rights.length + objections.length > 0 || close || state.confirm}
	<div
		class={rightsStyle.className || ''}
		style={toStyleAttributeValue(rightsStyle.style)}
		data-testid={`consent-${layer === 'first' ? 'banner' : 'dialog'}-links`}
	>
		{#each rights as { control: c, right, exercised } (`${c.id}:${right ?? ''}`)}
			<span>
				{@render rightLink(c.id, right)}{#if exercised}<output
						data-testid={`consent-control-status-${c.id}`}
						>{' '}{state.exercisedText}</output
					>{/if}{#if exercised && layer === 'settings'}<button
						type="button"
						data-testid={`consent-control-lift-${right ?? c.id}`}
						onclick={() => surface.actions('dialog').lift(c.id, right)}
					>
						{state.liftText}
					</button>{/if}
			</span>
		{/each}
		{#each objections as c (c.id)}
			<Switch.Root
				aria-label={state.text.label(c)}
				checked={c.value === true}
				class={toggleStyle.className || ''}
				style={toStyleAttributeValue(toggleStyle.style)}
				data-size={noStyle ? undefined : 'small'}
				data-inth-carrier={`objection:${c.id}`}
				data-inth-control={c.id}
				data-testid={`consent-banner-objection-${c.id}`}
				disabled={c.disabled === true}
				onclick={() =>
					surface.actions('banner').press(c.id, { value: c.value !== true })}
				action={[
					sessionControl,
					{ carrier: `objection:${c.id}` as const, control: c.id, surface },
				]}
			>
				<Switch.Control class={noStyle ? '' : switchStyles.track}>
					<Switch.Thumb class={noStyle ? '' : switchStyles.thumb} />
				</Switch.Control>
			</Switch.Root>
		{/each}
		{#if close}
			{@render rightLink(close.id, undefined)}
		{/if}
		{#if layer === 'settings' && state.confirm && confirmDeadline}
			<output
				role="alert"
				data-deadline={confirmDeadline.toISOString()}
				data-testid="consent-widget-confirm-lift"
			>
				{state.confirmText}{' '}
				<time datetime={confirmDeadline.toISOString()}>
					{confirmDeadline.toLocaleTimeString(state.text.language, {
						hour: '2-digit',
						minute: '2-digit',
					})}
				</time>
				<button
					type="button"
					data-testid="consent-widget-confirm-lift-yes"
					onclick={() => surface.confirmLift()}
				>
					{state.confirmYesText}
				</button>
				<button
					type="button"
					data-testid="consent-widget-confirm-lift-cancel"
					onclick={() => surface.cancelLift()}
				>
					{state.cancelText}
				</button>
			</output>
		{/if}
	</div>
{/if}
