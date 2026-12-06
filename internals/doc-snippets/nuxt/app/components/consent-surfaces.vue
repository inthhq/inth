<!-- #region docs:consent-surfaces title="app/components/ConsentSurfaces.vue" -->
<script setup lang="ts">
// The module registers ConsentBannerTrigger globally. It does not register
// the banner, so import it.
import ConsentBanner from '@inth/nuxt/components/consent-banner';
</script>

<template>
	<!-- Render these in app.vue in place of InthProvider, not next to it. -->
	<ConsentBanner />
	<ConsentBannerTrigger />
</template>
<!-- #endregion docs:consent-surfaces -->
