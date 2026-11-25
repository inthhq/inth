<script lang="ts">
	import type { Snippet } from 'svelte';

	import { getConsentContext } from '../context.svelte';
	import { getSessionSurface } from '../session-binding';
	import ConsentButton from './action-button.svelte';

	const consent = getConsentContext();
	const surface = getSessionSurface();

	let {
		children,
		noStyle = true,
		...restProps
	}: {
		children: Snippet;
		noStyle?: boolean;
		'data-testid'?: string;
		[key: string]: unknown;
	} = $props();
</script>

{#if consent.state.hasConsentPreferences || surface?.state.settings}
	<ConsentButton
		action="open-consent-dialog"
		{noStyle}
		data-testid="consent-dialog-link"
		data-inth-rights={consent.snapshot.policyRule.rights.join(' ')}
		{...restProps}
	>
		{#if children}
			{@render children()}
		{/if}
	</ConsentButton>
{/if}
