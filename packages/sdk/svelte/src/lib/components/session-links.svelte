<!--
	@component
	The envelope's links on a surface (impl/sdk.md §4.2), in the Privacy
	Choices surfaces' right-link look. The banner shows its first-layer
	rights and objection switches (never Close: the stock first layer ends
	with its decision or acknowledgement); settings list each right with its
	status and a separate "allow again", whose two-step confirmation the
	required-links region shows. The links required on every page are the
	provider's own region.

	@internal
-->
<script
	lang="ts"
	module
>
	import { SESSION_CLASSES } from '@inth/sdk/ui/utils/envelope-styles';
	import type {
		SurfaceControl,
		SurfaceLabel,
		SurfaceText,
	} from '@inth/sdk/ui/utils/envelope-surface';
	import { isLocked } from '@inth/sdk/ui/utils/envelope-surface';
	import {
		OPT_OUT_ICON,
		OPT_OUT_ICON_KIND,
	} from '@inth/sdk/ui/utils/opt-out-icon';
	import { getTextDirection } from '@inth/sdk/ui/utils/text-direction';

	// oxlint-disable-next-line no-use-before-define -- Declared in the markup below.
	export { controlLabel, optOutIcon };
</script>

<script lang="ts">
	import buttonStyles from '@inth/sdk/ui/styles/components/button';
	import dialogStyles from '@inth/sdk/ui/styles/components/consent-dialog';
	import surfaceStyles from '@inth/sdk/ui/styles/components/consent-surface';
	import confirmStyles from '@inth/sdk/ui/styles/components/opt-out-confirmation';
	import switchStyles from '@inth/sdk/ui/styles/components/switch';

	import { getConsentContext } from '../get-consent-context.svelte';
	import { getThemeContext } from '../get-theme-context';
	import { sessionControl } from '../session-binding';
	import type { SessionSurface } from '../session-binding';
	import { WIDGET_SHEETS } from '../widget-sheets';
	import { cx, part } from './parts/surface-parts.model';
	import SurfaceStyles from './surface-styles.svelte';

	let {
		surface,
		layer,
		source = 'dialog',
	}: {
		surface: SessionSurface;
		layer: 'first' | 'settings';
		/** Settings' acts are recorded as `dialog` unless the widget shows them. */
		source?: 'dialog' | 'widget';
	} = $props();

	const consent = getConsentContext();
	const theme = getThemeContext();
	const noStyle = $derived(theme.noStyle ?? false);
	const state = $derived(surface.state);
	const actions = () => surface.actions(layer === 'first' ? 'banner' : source);
	const stale = $derived(layer === 'settings' ? state.staleNote : undefined);
	const shown = $derived(layer === 'first' ? state.banner : null);
	const rights = $derived(
		layer === 'first'
			? (shown?.rights ?? []).map((control) => ({
					control,
					exercised: (control.exercised?.length ?? 0) > 0,
					liftNote: undefined,
					right: undefined,
				}))
			: state.rightEntries
	);
	const objections = $derived(shown?.objections ?? []);
	const rightLinkPart = $derived(
		part(
			'consentBannerRightLink',
			theme.theme,
			surfaceStyles.rightLink,
			noStyle
		)
	);
	const buttonPart = $derived(
		part('buttonSecondary', theme.theme, buttonStyles.button, noStyle)
	);
	const confirmDeadline = $derived(
		state.confirm ? new Date(state.confirm.deadline) : null
	);
	const rightsOfPolicy = $derived(
		(surface.session.view?.policy.rights ?? [])
			.map((right) => right.id)
			.join(' ')
	);
	// The banner keeps showing what it opened with after delivery ends the first layer.
	const current = (id: string) =>
		state.envelope?.controls.find((c) => c.id === id) ??
		state.banner?.view.envelope.controls.find((c) => c.id === id);
</script>

<!-- A control's label, with `lang` and `dir` when it is in another language than the surface (§5.4). -->
{#snippet controlLabel(
	text: SurfaceText,
	control: SurfaceControl,
	resolved?: SurfaceLabel | null
)}
	{@const label = resolved === undefined ? text.labelOf(control) : resolved}
	{#if label && label.lang === text.language}
		{label.text}
	{:else if label}
		<span
			lang={label.lang}
			dir={getTextDirection(label.lang)}>{label.text}</span
		>
	{/if}
{/snippet}

<!-- The CPPA opt-out icon, as `PrivacyChoicesLink` shows it, for right links that ask for it (§4.6 icon).
     `always` shows it on any right link, as a persistent privacy link does in every region. -->
{#snippet optOutIcon(control: SurfaceControl, always = false)}
	{#if (always && control.kind === 'right-link') || control.icon === OPT_OUT_ICON_KIND}
		<svg
			aria-hidden="true"
			focusable="false"
			class={SESSION_CLASSES.optOutIcon}
			data-testid="consent-opt-out-icon"
			viewBox={OPT_OUT_ICON.viewBox}
			width={OPT_OUT_ICON.width}
			height={OPT_OUT_ICON.height}
		>
			{#each OPT_OUT_ICON.paths as path (path.d)}
				<path
					d={path.d}
					fill={path.fill}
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
			class={rightLinkPart.class}
			style={rightLinkPart.style}
			data-action="right"
			data-inth-control={entry.id}
			data-inth-rights={rightsOfPolicy}
			data-testid={`consent-banner-right-link-${entry.id}`}
			use:sessionControl={{ control: entry.id, surface }}
			onclick={() => {
				const bound = actions();
				if (entry.kind === 'right-link') {
					bound.pressRight(entry.id, surface.host, controlRight);
				} else if (entry.kind === 'close') {
					bound.close();
				} else {
					void bound.press(entry.id);
				}
			}}
		>
			{#if groupLabel === undefined || isLocked(entry, state.text)}
				{@render controlLabel(state.text, entry)}{@render optOutIcon(entry)}
			{:else}
				{groupLabel}
			{/if}
		</button>
	{/if}
{/snippet}

{#if stale}
	<output
		class={noStyle ? undefined : dialogStyles.note}
		data-testid="consent-dialog-stale">{stale}</output
	>
{/if}
{#if objections.length > 0 || (layer === 'settings' && state.confirm)}
	<!-- The switch's and confirmation's rules ship with these sheets. -->
	<SurfaceStyles
		sheets={WIDGET_SHEETS}
		{noStyle}
	/>
{/if}
{#if rights.length + objections.length > 0 || (layer === 'settings' && state.confirm)}
	<div data-testid={`consent-${layer === 'first' ? 'banner' : 'dialog'}-links`}>
		{#each rights as { control: c, right, exercised, liftNote } (`${c.id}:${right ?? ''}`)}
			<span
				class={layer === 'settings' && !noStyle
					? dialogStyles.right
					: undefined}
			>
				{@render rightLink(c.id, right)}{#if exercised}<output
						data-testid={`consent-control-status-${c.id}`}
						>{' '}{state.exercisedText}</output
					>{/if}{#if exercised && layer === 'settings'}<button
						type="button"
						class={noStyle ? undefined : dialogStyles.textButton}
						data-testid={`consent-control-lift-${right ?? c.id}`}
						aria-disabled={liftNote ? true : undefined}
						aria-describedby={liftNote
							? `consent-lift-note-${right ?? c.id}`
							: undefined}
						onclick={() => actions().lift(c.id, right)}
					>
						{state.liftText}
					</button>{/if}{#if exercised && layer === 'settings' && liftNote}<!-- Held by a live signal: shown, not pressable, and it says why. --><span
						id={`consent-lift-note-${right ?? c.id}`}
						class={noStyle ? undefined : dialogStyles.note}
						data-testid={`consent-control-lift-note-${right ?? c.id}`}
						>{' '}{liftNote}</span
					>{/if}
			</span>
		{/each}
		{#each objections as c (c.id)}
			<!-- The stock switch, small, as React's first layer renders it. -->
			<button
				type="button"
				role="switch"
				aria-checked={c.value === true}
				aria-label={state.text.label(c)}
				class={noStyle ? undefined : switchStyles.root}
				data-size={noStyle ? undefined : 'small'}
				data-slot="switch"
				data-state={c.value === true ? 'checked' : 'unchecked'}
				data-disabled={c.disabled === true ? '' : undefined}
				data-inth-carrier={`objection:${c.id}`}
				data-inth-control={c.id}
				data-testid={`consent-banner-objection-${c.id}`}
				disabled={c.disabled === true}
				use:sessionControl={{
					carrier: `objection:${c.id}` as const,
					control: c.id,
					surface,
				}}
				onclick={() =>
					surface.actions('banner').press(c.id, { value: c.value !== true })}
				><span
					class={noStyle ? undefined : switchStyles.track}
					data-slot="switch-track"
					><span
						class={noStyle ? undefined : switchStyles.thumb}
						data-slot="switch-thumb"
					></span></span
				></button
			>
		{/each}
		<!-- The two-step lift's confirmation, in the opt-in confirmation's look:
		     Confirm sends step 2 under step 1's request before core's deadline. -->
		{#if layer === 'settings' && state.confirm && confirmDeadline}
			<output
				role="alert"
				class={cx(noStyle, confirmStyles.card)}
				data-deadline={confirmDeadline.toISOString()}
				data-testid="consent-widget-confirm-lift"
			>
				<span class={cx(noStyle, confirmStyles.description)}>
					{state.confirmText}{' '}
					<time datetime={confirmDeadline.toISOString()}>
						{confirmDeadline.toLocaleTimeString(state.text.language, {
							hour: '2-digit',
							minute: '2-digit',
						})}
					</time>
				</span>
				<span class={cx(noStyle, confirmStyles.footer)}>
					<button
						type="button"
						data-mode={noStyle ? undefined : 'stroke'}
						data-size={noStyle ? undefined : 'small'}
						data-variant={noStyle ? undefined : 'neutral'}
						class={buttonPart.class}
						style={buttonPart.style}
						data-testid="consent-widget-confirm-lift-cancel"
						onclick={() => surface.cancelLift()}
					>
						{state.cancelText}
					</button>
					<button
						type="button"
						data-mode={noStyle ? undefined : 'stroke'}
						data-size={noStyle ? undefined : 'small'}
						data-variant={noStyle ? undefined : 'neutral'}
						class={buttonPart.class}
						style={buttonPart.style}
						data-testid="consent-widget-confirm-lift-yes"
						onclick={() => surface.confirmLift()}
					>
						{state.confirmYesText}
					</button>
				</span>
			</output>
		{/if}
	</div>
{/if}
