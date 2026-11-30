<script lang="ts" setup>
import { computed, onMounted, watch } from 'vue';

import { applyRootOverrides } from '../apply-root-overrides';
import {
	useConsentActiveUI,
	useConsentInit,
	useConsentKernelContext,
} from '../composables';
import { useConsentConfig } from '../composables/config';
import { useMounted } from '../composables/use-mounted';
import { useSessionSurface } from '../session-surface';
import { LazyIabConsentDialog } from './lazy-iab-panel';
import { LazyIabConsentBanner } from './lazy-iab-prompt';
import { LazyConsentDialog } from './lazy-manager';
import { LazyConsentDialogTrigger } from './lazy-panel-trigger';
import { prefetchIabConsentDialog } from './prefetch-iab-panel';
import ConsentBanner from './prompt/prompt.vue';

// The default slot renders after the surfaces, so a root that wraps the
// app keeps the app.
const props = defineProps<{
	region?: string;
	country?: string;
	language?: string;
}>();

const activeUI = useConsentActiveUI();
const session = useSessionSurface();
const hasSession = computed(() => session.value !== null);
const init = useConsentInit();
const config = useConsentConfig();
const context = useConsentKernelContext();
const { iabUnavailable } = context;
const mounted = useMounted();

const isIab = computed(() =>
	Boolean(
		init.value?.gvl || init.value?.gvlReference || context.iabState.value?.gvl
	)
);

onMounted(() => {
	if (isIab.value) {
		prefetchIabConsentDialog();
	}
});

watch(
	() => ({
		country: props.country,
		language: props.language,
		region: props.region,
	}),
	(next, previous) => applyRootOverrides(context, next, previous),
	{ immediate: true }
);
</script>

<template>
	<template v-if="!iabUnavailable">
		<LazyIabConsentBanner v-if="isIab && activeUI === 'banner'" />
		<LazyIabConsentDialog v-else-if="isIab && activeUI === 'dialog'" />
		<template v-else-if="!isIab">
			<ConsentBanner v-if="hasSession" />
			<LazyConsentDialog v-if="activeUI === 'dialog'" />
		</template>
		<LazyConsentDialogTrigger v-if="config.showTrigger && mounted" />
	</template>
	<slot />
</template>
