<!-- #region docs:floating-trigger title="src/lib/privacy-trigger.svelte" -->
<script lang="ts">
	import { ConsentBanner, ConsentBannerTrigger } from '@inth/svelte';
</script>

<!-- A floating button in the bottom-left corner that opens preferences.
     Visitors can drag it to another corner; inth remembers where. -->
<ConsentBannerTrigger
	defaultPosition="bottom-left"
	size="sm"
/>
<ConsentBanner />
<!-- #endregion docs:floating-trigger -->
