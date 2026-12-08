<script lang="ts">
	import { getConsentManager } from '@inth/svelte';

	/**
	 * The site's own link to settings. The stock footer link exercises the
	 * opt-out right it is named after instead.
	 */
	const consent = getConsentManager();
</script>

<button
	type="button"
	data-testid="consent-dialog-trigger"
	onclick={() => consent.setActiveUI('dialog')}
>
	Privacy settings
</button>
