<script setup lang="ts">
/**
 * The stock consent dialog ("Your Privacy Choices"). Its chunk, with its
 * stylesheets, loads when it first opens, never with the banner. The dialog
 * follows `activeUI` itself once mounted.
 */
import { ref, watch } from 'vue';

import { useConsentActiveUI } from '../../composables';
import { defineChunkComponent } from '../parts/define-chunk-component';
import { loadConsentDialog } from './load-panel';

const props = withDefaults(
	defineProps<{
		/** Skip the enter and exit animations. Defaults to the config's. */
		disableAnimation?: boolean;
	}>(),
	{ disableAnimation: undefined }
);

const LazyConsentDialog = defineChunkComponent(
	'LazyConsentDialog',
	loadConsentDialog
);

const activeUI = useConsentActiveUI();
const needed = ref(activeUI.value === 'dialog');
watch(activeUI, (ui) => {
	if (ui === 'dialog') {
		needed.value = true;
	}
});
</script>

<template>
	<LazyConsentDialog
		v-if="needed"
		:disable-animation="props.disableAnimation"
	/>
</template>
