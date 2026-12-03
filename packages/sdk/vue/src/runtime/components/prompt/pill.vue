<script setup lang="ts">
/**
 * The consent prompt as a Pill. Only this component imports the
 * `consent-pill` stylesheet, so a page that shows another container never
 * downloads it.
 */
import containerStyles from '@inth/sdk/ui/styles/components/consent-pill';

import '@inth/sdk/ui/styles/components/consent-surface.css';
import '@inth/sdk/ui/styles/components/consent-pill.css';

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
