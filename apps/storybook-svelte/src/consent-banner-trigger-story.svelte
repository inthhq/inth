<script lang="ts">
	import { ConsentBanner, ConsentBannerTrigger } from '@inth/svelte';

	import {
		editableConsentOptions,
		editableStoredConsent,
	} from './storybook-consent-fixtures';
	import StorybookConsentProvider from './storybook-consent-provider.svelte';

	let {
		defaultPosition = 'bottom-right',
		size = 'md',
		showWhen = 'always',
	}: {
		defaultPosition?: 'bottom-right' | 'bottom-left' | 'top-right' | 'top-left';
		size?: 'sm' | 'md' | 'lg';
		showWhen?: 'always' | 'after-consent' | 'never';
	} = $props();
</script>

<StorybookConsentProvider
	options={editableConsentOptions}
	storedConsent={editableStoredConsent}
>
	<ConsentBanner />
	<ConsentBannerTrigger
		{defaultPosition}
		{showWhen}
		{size}
	/>
</StorybookConsentProvider>
