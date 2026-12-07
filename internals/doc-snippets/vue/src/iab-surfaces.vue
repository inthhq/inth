<!-- #region docs:iab-surfaces title="src/IabSurfaces.vue" -->
<script setup lang="ts">
import { IABConsentBanner } from '@inth/vue/vue-plugin';
</script>

<template>
	<!-- Only for sites where every policy uses IAB TCF. InthProvider
	     switches between the IAB and standard surfaces for you. -->
	<IABConsentBanner initial-tab="purposes" />
</template>
<!-- #endregion docs:iab-surfaces -->
