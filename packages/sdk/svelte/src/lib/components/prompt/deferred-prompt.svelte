<script lang="ts">
	/**
	 * Lightweight `ConsentBanner` shell swapped in by `@inth/svelte/vite` for
	 * static-banner SPA builds. Renders nothing (and keeps `prompt.svelte` /
	 * `surface.svelte` out of the first-load bundle) while the build-time static
	 * banner stands in, then dynamically imports `./prompt.svelte` once the live
	 * consent engine attaches.
	 */
	import type { LegalLinks as LegalLinksType } from '@inth/sdk/engine';
	import { removeStaticBannerFromDom } from '@inth/sdk/runtime/deferred-boot';
	import { importChunk } from '@inth/sdk/runtime/import-chunk';
	import { onDestroy } from 'svelte';
	import type { Component } from 'svelte';

	import { getRawConsentContext as getConsentContext } from '../../consent-context-key';
	import { getDeferredSessionHolder } from '../../deferred-session-holder';
	import { getSessionStore } from '../../session-binding';
	import type PromptComponent from './prompt.svelte';
	import SessionStoreBridge from './session-store-bridge.svelte';

	let props: {
		noStyle?: boolean;
		disableAnimation?: boolean;
		legalLinks?: (keyof LegalLinksType)[] | null;
		showPrompt?: boolean;
		class?: string;
	} = $props();

	const consent = getConsentContext();
	const existingStore = getSessionStore();
	const holder = getDeferredSessionHolder();
	const store = $derived(holder ? holder.current : existingStore);

	const wantsBanner = $derived(
		Boolean(
			store &&
			(store.state.banner !== null || consent.snapshot.activeUI === 'dialog')
		)
	);

	let Prompt = $state.raw<Component<typeof props> | null>(null);
	let loading = false;

	let alive = true;
	onDestroy(() => {
		alive = false;
	});

	$effect(() => {
		if (props.showPrompt === false && holder && !holder.current) {
			removeStaticBannerFromDom();
			holder.wake?.();
		}
	});

	$effect(() => {
		if (!wantsBanner || Prompt || loading) {
			return;
		}
		loading = true;
		void (async () => {
			try {
				const loaded = await importChunk(
					() => import('./prompt.svelte'),
					(mod) =>
						typeof mod.default === 'function'
							? (mod.default as unknown as typeof PromptComponent)
							: undefined
				);
				if (alive) {
					Prompt = loaded as unknown as Component<typeof props>;
				}
			} catch {
				// Retry on next reactive check.
			} finally {
				loading = false;
			}
		})();
	});
</script>

{#if Prompt && !holder && existingStore}
	<Prompt {...props} />
{:else if Prompt && store}
	<SessionStoreBridge {store}>
		<Prompt {...props} />
	</SessionStoreBridge>
{/if}
