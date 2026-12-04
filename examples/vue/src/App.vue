<!-- #region docs:app -->
<script setup lang="ts">
import { InthProvider, PrivacyChoicesLink } from '@inth/vue/vue-plugin';
</script>

<template>
	<InthProvider />
	<main>
		<h1>Inth with Vue</h1>
		<p>PostHog loads after you allow measurement.</p>
	</main>
	<footer>
		<PrivacyChoicesLink />
	</footer>
</template>
<!-- #endregion docs:app -->
