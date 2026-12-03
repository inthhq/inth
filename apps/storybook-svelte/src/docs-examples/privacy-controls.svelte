<!-- #region docs:privacy-controls title="src/lib/privacy-controls.svelte" -->
<script lang="ts">
	import {
		ConsentBanner,
		getConsentKernel,
		getConsentManager,
	} from '@inth/svelte';

	const consent = getConsentManager();
	const kernel = getConsentKernel();

	// Record one category from your own button through the policies session.
	const allowAnalytics = async () => {
		await kernel.commands.save({ measurement: true });
	};
</script>

<button
	type="button"
	onclick={() => consent.setActiveUI('dialog')}
>
	Privacy settings
</button>
<button
	type="button"
	onclick={allowAnalytics}
>
	Allow analytics
</button>
<ConsentBanner showPrompt={false} />
<!-- #endregion docs:privacy-controls -->
