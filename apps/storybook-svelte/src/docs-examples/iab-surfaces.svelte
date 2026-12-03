<!-- #region docs:iab-surfaces title="src/lib/consent-surfaces.svelte" -->
<script lang="ts">
	import {
		ConsentBanner,
		IABConsentBanner,
		IABConsentDialog,
	} from '@inth/svelte';
</script>

<!-- Visitors whose policy is not IAB get the standard banner and settings. -->
<ConsentBanner />
<!-- Visitors under an IAB policy get the TCF banner and preference center. -->
<IABConsentBanner />
<IABConsentDialog />
<!-- #endregion docs:iab-surfaces -->
