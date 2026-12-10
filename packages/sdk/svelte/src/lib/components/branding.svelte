<script lang="ts">
	import surfaceStyles from '@inth/sdk/ui/styles/components/consent-surface';
	import {
		brandingTagHiddenText,
		resolveBrandingTag,
	} from '@inth/sdk/ui/utils';
	import { onMount } from 'svelte';

	import { getConsentContext } from '../get-consent-context.svelte';
	import BrandMark from './icons/brand-mark.svelte';

	/**
	 * The floating "Consent by [INTH]" tag, with the prompt's markup and
	 * classes. Only the Inth backend hides it, with `branding: 'none'`: no
	 * prop, theme slot or `noStyle` reaches it.
	 */
	let {
		class: className,
	}: {
		/** The surface's own class, which places the tag. */
		class?: string;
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
		})
	);
</script>

{#if tag}
	<a
		class={[surfaceStyles.tag, className].filter(Boolean).join(' ')}
		href={tag.href}
		target="_blank"
		rel="noreferrer"
	>
		<span>{translations.common.securedBy}</span>
		<BrandMark
			mark={tag.brand}
			class={surfaceStyles.tagMark}
		/>
		<span class={surfaceStyles.visuallyHidden}>
			{brandingTagHiddenText(tag.brand, translations.common.opensInNewTab)}
		</span>
	</a>
{/if}
