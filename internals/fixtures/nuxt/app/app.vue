<script setup lang="ts">
// A dynamic name uses Vue's global registry. The video placeholder uses a static tag.
const footerLink = 'PrivacyChoicesLink';
</script>

<template>
	<InthProvider />
	<NuxtPage />
	<footer>
		<component :is="footerLink" />
	</footer>
</template>
