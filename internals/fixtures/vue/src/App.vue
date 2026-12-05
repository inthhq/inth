<script setup lang="ts">
import { InthProvider, PrivacyChoicesLink } from '@inth/vue/vue-plugin';

import HomePage from './home-page.vue';
</script>

<template>
	<InthProvider />
	<HomePage />
	<footer>
		<PrivacyChoicesLink />
	</footer>
</template>
