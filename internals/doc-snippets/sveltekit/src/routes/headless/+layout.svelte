<!-- #region docs:headless-layout title="src/routes/+layout.svelte" -->
<script lang="ts">
	import {
		ConsentBanner,
		ConsentDialogLink,
		InthProvider,
		hosted,
	} from '@inth/svelte';

	import CustomConsentBanner from '#lib/custom-consent-banner.svelte';
	import { scripts } from '#lib/scripts.js';

	let { children } = $props();

	const projectUrl = 'https://your-project.inth.app';
</script>

<InthProvider
	{projectUrl}
	{scripts}
>
	{@render children()}
	<footer>
		<ConsentDialogLink>Privacy settings</ConsentDialogLink>
	</footer>
	<CustomConsentBanner />
	<ConsentBanner showPrompt={false} />
</InthProvider>
<!-- #endregion docs:headless-layout -->
