<!-- #region docs:iab-surfaces title="app/components/IabSurfaces.vue" -->
<script setup lang="ts">
import IABConsentBanner from '@inth/nuxt/components/iab-consent-banner';
</script>

<template>
	<!-- Only for sites where every policy uses IAB TCF. InthProvider
	     switches between the IAB and standard surfaces for you. -->
	<IABConsentBanner initial-tab="purposes" />
</template>
<!-- #endregion docs:iab-surfaces -->
