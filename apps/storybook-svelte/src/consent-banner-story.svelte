<script lang="ts">
	import type { OptOutLinkVariant } from '@inth/sdk/engine';
	import { ConsentBanner, ConsentDialog } from '@inth/svelte';

	import { editableConsentOptions } from './storybook-consent-fixtures';
	import StorybookConsentProvider from './storybook-consent-provider.svelte';

	let {
		includeDialog = false,
		blockUntilChoice = undefined,
		notice = false,
		optOutLink = undefined,
		disableAnimation = undefined,
	}: {
		includeDialog?: boolean;
		blockUntilChoice?: boolean;
		notice?: boolean;
		optOutLink?: OptOutLinkVariant;
		disableAnimation?: boolean;
	} = $props();
</script>

<StorybookConsentProvider
	sessionOptions={{
		place: notice ? 'US-CA' : 'DE',
		presentation: blockUntilChoice
			? {
					block: true,
					close: false,
					container: { position: 'start', type: 'card' },
					edgeStyle: 'inset',
				}
			: undefined,
	}}
	options={{
		...editableConsentOptions,
		...(optOutLink ? { presentation: { optOutLink } } : {}),
	}}
>
	<ConsentBanner
		{disableAnimation}
		{blockUntilChoice}
	/>
	{#if includeDialog || notice}
		<ConsentDialog {disableAnimation} />
	{/if}
</StorybookConsentProvider>
