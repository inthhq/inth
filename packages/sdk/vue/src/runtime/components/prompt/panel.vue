<script setup lang="ts">
/**
 * The options the consent prompt shows in place, drawn from the policies
 * session's envelope: rights rows first, then the category group with its
 * vendor tables, staged in the session's draft until Save.
 */
import '@inth/sdk/ui/styles/components/consent-expand.css';
import '@inth/sdk/ui/styles/components/consent-dialog.css';
import type { SurfaceSource } from '@inth/sdk/ui/utils/envelope-controller';
import { onMounted } from 'vue';

import { useConsentConfig } from '../../composables/config';
import SessionCategoryGroup from '../parts/session-category-group.vue';
import SessionRightsRows from '../parts/session-rights-rows.vue';

withDefaults(
	defineProps<{
		/** Prefix for element ids inside the panel. */
		idPrefix: string;
		/** Records under this source; reopened settings record `dialog`. */
		source?: SurfaceSource;
	}>(),
	{ source: 'banner' }
);

const emit = defineEmits<{
	/** The options rendered, so the prompt can focus the first one. */
	ready: [];
}>();
onMounted(() => emit('ready'));

const config = useConsentConfig();
</script>

<template>
	<SessionRightsRows
		surface="consent-banner"
		:id-prefix="idPrefix"
		:source="source"
		:part="config.components?.banner?.rightsRow"
	/>
	<SessionCategoryGroup
		surface="consent-banner"
		:id-prefix="idPrefix"
		:source="source"
		stale
	/>
</template>
