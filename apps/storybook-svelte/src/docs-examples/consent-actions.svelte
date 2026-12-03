<!-- #region docs:consent-actions title="src/lib/cookie-choices.svelte" -->
<script lang="ts">
	import { ConsentBanner, ConsentButton } from '@inth/svelte';
</script>

<section aria-labelledby="cookie-choices">
	<h2 id="cookie-choices">Cookie choices</h2>
	<ConsentButton
		action="accept-consent"
		variant="primary"
		mode="filled"
	>
		Accept all
	</ConsentButton>
	<ConsentButton action="reject-consent">Reject optional</ConsentButton>
	<ConsentButton
		action="open-consent-dialog"
		mode="ghost"
	>
		Choose cookies
	</ConsentButton>
</section>
<ConsentBanner showPrompt={false} />
<!-- #endregion docs:consent-actions -->
