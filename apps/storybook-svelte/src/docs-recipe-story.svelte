<script lang="ts">
	import { ConsentBanner } from '@inth/svelte';
	import type { ConsentManagerOptions } from '@inth/svelte';
	import type { Component } from 'svelte';

	import RecipePage from './docs-recipe-page.svelte';
	import { editableConsentOptions } from './storybook-consent-fixtures';
	import StorybookConsentProvider from './storybook-consent-provider.svelte';

	let {
		recipe,
		options = {},
		settingsBanner = false,
	}: {
		recipe: Component;
		options?: Partial<ConsentManagerOptions>;
		/** A headless recipe's Preferences reopens the stock banner, which shows no prompt. */
		settingsBanner?: boolean;
	} = $props();

	const Recipe = $derived(recipe);
</script>

<StorybookConsentProvider options={{ ...editableConsentOptions, ...options }}>
	<RecipePage>
		<Recipe />
		{#if settingsBanner}
			<ConsentBanner showPrompt={false} />
		{/if}
	</RecipePage>
</StorybookConsentProvider>
