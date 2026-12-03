<script lang="ts" setup>
import { computed, ref, watch } from 'vue';

import { applyRootOverrides } from '../apply-root-overrides';
import {
	useConsentActiveUI,
	useConsentInit,
	useConsentKernelContext,
} from '../composables';
import { useConsentConfig } from '../composables/config';
import { useMounted } from '../composables/use-mounted';
import { useSessionSurface } from '../session-surface';
import { LazyIabConsentBanner } from './lazy-iab-prompt';
import { LazyConsentDialogTrigger } from './lazy-panel-trigger';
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

// Mount the folding IAB banner once first needed, then keep it mounted so
// reopened settings and focus return work after the first layer closes.
const iabBannerNeeded = ref(false);
watch(
	[isIab, activeUI],
	([iab, ui]) => {
		if (iab && (ui === 'banner' || ui === 'dialog')) {
			iabBannerNeeded.value = true;
		}
	},
	{ immediate: true }
);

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
		<LazyIabConsentBanner v-if="isIab && iabBannerNeeded" />
		<template v-else-if="!isIab">
			<ConsentBanner v-if="hasSession" />
		</template>
		<LazyConsentDialogTrigger v-if="config.showTrigger && mounted" />
	</template>
	<slot />
</template>
