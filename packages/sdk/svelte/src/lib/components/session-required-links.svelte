<!--
	@component
	The links the envelope requires on every page (impl/sdk.md §4.2): the
	settings link carrying an objectable notice, rights placed as persistent
	links with their status, the notice at collection and the signal line.
	The provider renders it after its children, so no banner, dialog or
	trigger setting can remove it. It also adds the session's stylesheet
	and opens settings in the provider's dialog.

	@internal
-->
<script lang="ts">
	import surfaceStyles from '@inth/sdk/ui/styles/components/consent-surface';
	import {
		BANNER_OPEN_ATTRIBUTE,
		SESSION_CLASSES,
		SESSION_CSS,
	} from '@inth/sdk/ui/utils/envelope-styles';
	import type {
		CarrierId,
		SurfaceControl,
	} from '@inth/sdk/ui/utils/envelope-surface';
	import { untrack } from 'svelte';

	import { portal } from '../actions/portal';
	import { getConsentContext } from '../get-consent-context.svelte';
	import { getThemeContext } from '../get-theme-context';
	import { sessionControl, sessionSurface } from '../session-binding';
	import type { SessionStore } from '../session-binding';
	import { controlLabel, optOutIcon } from './session-links.svelte';

	let { store }: { store: SessionStore } = $props();

	const consent = getConsentContext();
	const theme = getThemeContext();
	const surface = $derived(sessionSurface(store));
	untrack(() => {
		store.host = {
			closeSettings: () => consent.state.setActiveUI('none'),
			openSettings: () => consent.state.setActiveUI('dialog'),
		};
	});

	// Opening settings loads the wording formatter (§2.5); leaving them by
	// any way but Save drops the draft (§3.4: nothing is recorded).
	let settingsOpen = false;
	$effect(() => {
		const open = consent.state.activeUI === 'dialog';
		if (open) {
			untrack(() => store.controller.settingsOpened());
		} else if (settingsOpen) {
			untrack(() =>
				store.controller.closeSettings({
					closeSettings: () => undefined,
					openSettings: () => undefined,
				})
			);
		}
		settingsOpen = open;
	});

	const noStyle = $derived(theme.noStyle ?? false);
	const linkClass = $derived(noStyle ? undefined : surfaceStyles.rightLink);
	const state = $derived(surface.state);
	const persistent = $derived(state.persistent);
	const styleMarkup = $derived(
		`<style${
			theme.nonce ? ` nonce="${theme.nonce.replaceAll('"', '&quot;')}"` : ''
		}>${SESSION_CSS}</${'style'}>`
	);
</script>

<!-- One link of the region, bound and, with a carrier, delivering (§4.6). -->
{#snippet sessionLink(
	control: SurfaceControl,
	carrier: CarrierId | undefined,
	href: string | undefined,
	onclick: () => void
)}
	{#if href === undefined}
		<button
			type="button"
			class={linkClass}
			data-inth-carrier={carrier}
			data-inth-control={control.id}
			data-testid={`consent-control-${control.id}`}
			use:sessionControl={{ carrier, control: control.id, surface }}
			{onclick}
		>
			{@render controlLabel(state.text, control)}{@render optOutIcon(control)}
		</button>
	{:else}
		<a
			{href}
			class={linkClass}
			data-inth-carrier={carrier}
			data-inth-control={control.id}
			data-testid={`consent-control-${control.id}`}
			use:sessionControl={{ carrier, control: control.id, surface }}
			{onclick}
		>
			{@render controlLabel(state.text, control)}{@render optOutIcon(control)}
		</a>
	{/if}
{/snippet}

{@html styleMarkup}
{#if persistent.settings || persistent.noticeAtCollection || persistent.signalStatus || persistent.rights.length > 0}
	<nav
		use:portal
		aria-label={persistent.label}
		class={noStyle ? undefined : SESSION_CLASSES.persistentLinks}
		data-testid="consent-persistent-links"
		dir={state.text.dir}
		lang={state.text.language}
		{...{ [BANNER_OPEN_ATTRIBUTE]: state.banner === null ? undefined : '' }}
	>
		{#if persistent.settings}
			{@render sessionLink(persistent.settings, 'settingsLink', undefined, () =>
				surface.openSettings()
			)}
		{/if}
		{#each persistent.rights as right (right.id)}
			<span>
				{@render sessionLink(right, undefined, undefined, () =>
					surface.actions('persistent').pressRight(right.id, surface.host)
				)}{#if (right.exercised?.length ?? 0) > 0}<output
						data-testid={`consent-control-status-${right.id}`}
						>{' '}{state.exercisedText}</output
					>{/if}
			</span>
		{/each}
		{#if persistent.noticeAtCollection}
			{@const nac = persistent.noticeAtCollection}
			{@render sessionLink(
				nac,
				'noticeAtCollection',
				state.noticeHref,
				() => void surface.actions('persistent').press(nac.id)
			)}
		{/if}
		{#if persistent.signalStatus}
			<output
				data-inth-control={persistent.signalStatus.id}
				data-testid="consent-control-signal-status"
				use:sessionControl={{ control: persistent.signalStatus.id, surface }}
			>
				{@render controlLabel(state.text, persistent.signalStatus)}
			</output>
		{/if}
	</nav>
{/if}
