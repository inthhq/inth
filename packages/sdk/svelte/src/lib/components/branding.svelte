<script lang="ts">
	import styles from '@inth/sdk/ui/styles/components/branding';
	import { resolveBrandingTag } from '@inth/sdk/ui/utils';
	import type { BrandingSurface } from '@inth/sdk/ui/utils';
	import { onMount } from 'svelte';

	import { getConsentContext } from '../get-consent-context.svelte';
	import BrandMark from './icons/brand-mark.svelte';

	/**
	 * The "Consent by" tag that hangs off a stock card. Only the Inth
	 * backend hides it, with `branding: 'none'`: no prop, theme slot or
	 * `noStyle` reaches it.
	 */
	let {
		surface,
	}: {
		surface: BrandingSurface;
	} = $props();

	const consent = getConsentContext();
	const translations = $derived(consent.state.copy);

	let hostname = $state('');
	onMount(() => {
		({ hostname } = window.location);
	});
	const tag = $derived(
		resolveBrandingTag({
			branding: consent.state.branding,
			hostname,
			styles,
			surface,
		})
	);
</script>

{#if tag}
	<!-- No `dir` here: the copy follows the page direction and only the
	     wordmark below is pinned to LTR. -->
	<a
		aria-label={`${translations.common.securedBy} ${tag.brand === 'inth' ? 'Inth' : 'c15t'}`}
		class={tag.classes.root || undefined}
		href={tag.href}
	>
		<span class={tag.classes.content || undefined}>
			<span class={tag.classes.copy || undefined}>
				<span class={tag.classes.text || undefined}
					>{translations.common.securedBy}</span
				>
			</span>
			<span
				dir="ltr"
				class={tag.classes.wordmark || undefined}
			>
				{#if tag.brand === 'inth'}
					<BrandMark mark="inth" />
				{:else}
					<span class={tag.classes.mark || undefined}>
						<BrandMark mark="c15t" />
					</span>
					<span class={tag.classes.label || undefined}>c15t</span>
				{/if}
			</span>
		</span>
	</a>
{/if}
