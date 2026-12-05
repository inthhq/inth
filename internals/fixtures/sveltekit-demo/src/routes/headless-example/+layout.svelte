<script lang="ts">
	import {
		ConsentBanner,
		InthProvider,
		PrivacyChoicesLink,
		hosted,
	} from '@inth/svelte';

	import CustomConsentBanner from '#lib/custom-consent-banner.svelte';
	import { scripts } from '#lib/example-scripts.js';
	import { testBackend } from '#lib/test-backend.js';

	let { children } = $props();

	const backend = {
		projectUrl: 'https://your-project.inth.app',
		...testBackend('projectUrl'),
	};
</script>

<InthProvider
	{...backend}
	{scripts}
>
	{@render children()}
	<footer>
		<PrivacyChoicesLink />
	</footer>
	<CustomConsentBanner />
	<ConsentBanner showPrompt={false} />
</InthProvider>
