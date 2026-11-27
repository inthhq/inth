<!--
	The on-demand Vue dialog island.
-->
<script setup lang="ts">
import { provideConsentSession } from '@inth/vue';
import type { VueConsentSession } from '@inth/vue';
import ConsentDialog from '@inth/vue/runtime/components/consent-dialog.vue';
import { defineAsyncComponent } from 'vue';

const props = withDefaults(
	defineProps<{
		kind?: 'preferences' | 'iab';
		tab?: 'purposes' | 'vendors';
		session?: VueConsentSession;
	}>(),
	{ kind: 'preferences', session: undefined, tab: undefined }
);

if (props.session) {
	provideConsentSession(() => props.session);
}

const IABDialogSurface = defineAsyncComponent(
	() => import('./iab-dialog-surface.vue')
);
</script>

<template>
	<IABDialogSurface
		v-if="kind === 'iab'"
		:tab="tab"
	/>
	<ConsentDialog v-else />
</template>
