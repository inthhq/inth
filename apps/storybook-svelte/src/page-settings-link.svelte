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
	style="background: none; border: 0; color: inherit; cursor: pointer; font: inherit; padding: 0; text-decoration: underline"
	onclick={() => consent.setActiveUI('dialog')}
>
	Privacy settings
</button>
