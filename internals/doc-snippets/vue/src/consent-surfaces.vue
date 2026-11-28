<!-- #region docs:consent-surfaces title="src/ConsentSurfaces.vue" -->
<script setup lang="ts">
import {
	ConsentBanner,
	ConsentDialogTrigger,
	ConsentDialog,
} from '@inth/vue/vue-plugin';
</script>

<template>
	<!-- Render these in place of InthProvider, not next to it. -->
	<ConsentBanner />
	<ConsentDialog />
	<ConsentDialogTrigger />
</template>
<!-- #endregion docs:consent-surfaces -->
