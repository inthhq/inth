<!--
	The on-demand dialog island.

	Mounted with Svelte 5's `mount()` the first time something opens a
	dialog — never with `client:load` — so a visitor who never opens the
	preference centre downloads no framework code at all.

	The provider renders against the page's runtime rather than building one
	of its own: Astro islands cannot see each other's context, so the kernel
	has to be owned outside the component tree. The provider borrows it and
	leaves `start()`/`dispose()` to the owner.
-->
<script
	lang="ts"
	module
>
	// The dialog's body, which `ConsentDialog` imports on demand. Importing
	// it here as well puts it in this island's download, so the island and
	// the body arrive in one wave instead of the body waiting for the island
	// to run. `ConsentDialog`'s own import then finds it loaded.
	import { ConsentDialogPanel } from '@inth/svelte/dialog-panel';

	// Svelte's own `mount` and `unmount`, so the adapter mounts this island
	// with the island's download and fetches no separate chunk for them.
	export { mount, unmount } from 'svelte';

	/**
	 * The dialog's body, already in. The client asks for it once the island
	 * loads, as it does React's.
	 */
	export const preloadDialog = () => ConsentDialogPanel;
</script>

<script lang="ts">
	import type { LegalLinks } from '@inth/sdk/engine';
	import type { ConsentRuntime } from '@inth/sdk/runtime';
	// `ConsentDialog`, not the bare dialog panel: it hosts the opt-in
	// confirmation and opens the dialog on its receipt for an opt-out, which
	// the panel alone does not. The provider renders the runtime it is
	// handed and carries no code to create one, so the island downloads none
	// of the consent engine.
	import {
		ConsentDialog,
		OptOutConfirmation,
		setConsentSession,
	} from '@inth/svelte';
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
		/** Which IAB preference-centre tab to open on. */
		tab?: 'purposes' | 'vendors';
		/** Which legal links the preferences dialog shows. */
		legalLinks?: (keyof LegalLinks)[] | null;
		/** The page's consent session, for the preference dialog. */
		session?: { session: SvelteConsentSession };
	} = $props();

	if (session?.session) {
		setConsentSession(session.session);
	}

	// A page with `<OptOutConfirmation />` asks for the standalone
	// confirmation, as React's `<OptOutConfirmation />` shows it. Mounting
	// Svelte's claims the confirmation, so the dialog does not adopt it.
	const standaloneOptOut =
		typeof document !== 'undefined' &&
		document.querySelector('[data-inth-opt-out-confirmation-host]') !== null;

	// The TCF surface is the larger half of this island and only an IAB site
	// ever opens it, so it arrives on its own chunk.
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
		{#if standaloneOptOut}
			<OptOutConfirmation />
		{/if}
		<ConsentDialog {legalLinks} />
	{/if}
</ConsentRuntimeProvider>
