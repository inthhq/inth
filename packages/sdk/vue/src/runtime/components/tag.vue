<script setup lang="ts">
import { resolveBrandingTag } from '@inth/sdk/ui/utils';
import type { BrandingSurface } from '@inth/sdk/ui/utils';
import { computed, onMounted, ref } from 'vue';

import { useConsentInit } from '#inth/composables';

import PromptTag from './prompt/tag.vue';

/**
 * The floating "Consent by [INTH]" tag, with the prompt's markup and
 * classes. A `class` on it places it. Only the Inth backend hides it.
 */
defineProps<{
	/**
	 * @deprecated Every surface shows the same tag; this no longer changes
	 * it.
	 */
	surface?: BrandingSurface;
}>();

const init = useConsentInit();

// Resolved after mount so server-rendered and hydrated HTML match — reading
// window.location during hydration produces a mismatch warning.
const hostname = ref('');
onMounted(() => {
	hostname.value = window.location.hostname;
});

const tag = computed(() =>
	resolveBrandingTag({
		branding: init.value?.branding,
		hostname: hostname.value,
	})
);
</script>

<template>
	<PromptTag
		v-if="tag"
		:tag="tag"
	/>
</template>
