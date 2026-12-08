<script lang="ts">
	import type { ConsentContainer } from '@inth/sdk/engine';
	import { ConsentBanner } from '@inth/svelte';

	import { storybookVendors } from '../../storybook-consent-policy';
	import { storybookPlaceForRegion } from '../../storybook-session-policy';
	import ConsentDialogDemoPage from './consent-dialog-demo-page.svelte';
	import type { StoryRegion } from './consent-story-policies';
	import OpenDialogOnMount from './open-dialog-on-mount.svelte';
	import { editableConsentOptions } from './storybook-consent-fixtures';
	import StorybookConsentProvider from './storybook-consent-provider.svelte';

	let {
		region = 'us-opt-out',
		flow = false,
		container = { position: 'start', type: 'card' },
		edgeStyle = undefined,
		gpc = false,
	}: {
		region?: StoryRegion;
		/** Start on the first layer instead of open settings. */
		flow?: boolean;
		container?: ConsentContainer;
		edgeStyle?: 'inset' | 'flush';
		gpc?: boolean;
	} = $props();
</script>

<StorybookConsentProvider
	sessionOptions={{
		gpc,
		place: storybookPlaceForRegion(region),
		presentation: {
			block: false,
			close: false,
			container,
			edgeStyle: edgeStyle ?? 'inset',
		},
	}}
	options={{
		...editableConsentOptions,
		legalLinks: {
			cookiePolicy: { href: '#cookies' },
			privacyPolicy: { href: '#privacy' },
		},
		vendors: storybookVendors,
	}}
>
	<ConsentDialogDemoPage
		{region}
		settings={flow}
	/>
	<ConsentBanner />
	{#if !flow}
		<OpenDialogOnMount />
	{/if}
</StorybookConsentProvider>
