<script lang="ts">
	import type { ConsentContainer, ConsentEdgeStyle } from '@inth/sdk/engine';
	import { ConsentBanner } from '@inth/svelte';

	import { storybookPlaceForRegion } from '../../storybook-session-policy';
	import ConsentBannerDemoPage from './consent-banner-demo-page.svelte';
	import type { StoryRegion } from './consent-story-policies';
	import { editableConsentOptions } from './storybook-consent-fixtures';
	import StorybookConsentProvider from './storybook-consent-provider.svelte';

	/**
	 * The stock `ConsentBanner` for one first layer and container.
	 */
	let {
		region = 'eu',
		container = { position: 'start', type: 'card' },
		blockUntilChoice = undefined,
		edgeStyle = undefined,
	}: {
		region?: Exclude<StoryRegion, 'us-opt-out'>;
		container?: ConsentContainer;
		blockUntilChoice?: boolean;
		edgeStyle?: ConsentEdgeStyle;
	} = $props();
</script>

<StorybookConsentProvider
	sessionOptions={{
		place: storybookPlaceForRegion(region),
		presentation: {
			block: blockUntilChoice ?? false,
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
	}}
>
	<ConsentBannerDemoPage />
	<ConsentBanner />
</StorybookConsentProvider>
