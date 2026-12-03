<script setup lang="ts">
/**
 * The consent prompt as a Card. Only this component imports the
 * `consent-card` stylesheet, so a page that shows another container never
 * downloads it.
 */
import containerStyles from '@inth/sdk/ui/styles/components/consent-card';

import '@inth/sdk/ui/styles/components/consent-surface.css';
import '@inth/sdk/ui/styles/components/consent-card.css';

import type { PromptContainer } from './prompt.model';
import PromptSurface from './surface.vue';

defineProps<{
	container: PromptContainer;
	disableAnimation?: boolean;
	showPrompt?: boolean;
}>();
</script>

<template>
	<PromptSurface
		:container="container"
		:presentation="containerStyles"
		:disable-animation="disableAnimation"
		:show-prompt="showPrompt"
	/>
</template>
