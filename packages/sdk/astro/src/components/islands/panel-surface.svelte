<!--
	The on-demand Svelte dialog island.
-->
<script
	lang="ts"
	module
>
	import { ConsentDialogPanel } from '@inth/svelte/dialog-panel';

	export { mount, unmount } from 'svelte';

	export const preloadDialog = () => ConsentDialogPanel;
</script>

<script lang="ts">
	import type { LegalLinks } from '@inth/sdk/engine';
	import type { ConsentRuntime } from '@inth/sdk/runtime';
	import { ConsentDialog, setConsentSession } from '@inth/svelte';
	import type { SvelteConsentSession } from '@inth/svelte';
	import { ConsentRuntimeProvider } from '@inth/svelte/dialog-panel';
	import type { Component } from 'svelte';

	let {
		options,
		runtime,
		kind = 'preferences',
		tab,
		legalLinks,
		session,
	}: {
		options: Record<string, unknown>;
		runtime: ConsentRuntime;
		kind?: 'preferences' | 'iab';
		tab?: 'purposes' | 'vendors';
		legalLinks?: (keyof LegalLinks)[] | null;
		session?: { session: SvelteConsentSession };
	} = $props();

	if (session?.session) {
		setConsentSession(session.session);
	}

	let IABDialog = $state<Component | null>(null);

	$effect(() => {
		if (kind !== 'iab' || IABDialog) {
			return;
		}
		void (async () => {
			const module = await import('./iab-dialog-surface.svelte');
			IABDialog = module.default as Component;
		})();
	});
</script>

<ConsentRuntimeProvider
	{runtime}
	options={options as never}
>
	{#if kind === 'iab'}
		{#if IABDialog}
			<IABDialog {tab} />
		{/if}
	{:else}
		<ConsentDialog {legalLinks} />
	{/if}
</ConsentRuntimeProvider>
