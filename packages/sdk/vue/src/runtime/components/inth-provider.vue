<script lang="ts" setup>
import { computed, inject, ref, toValue, watch } from 'vue';

import { applyRootOverrides } from '../apply-root-overrides';
import { useConsentActiveUI } from '../composables/use-consent-active-ui';
import { useConsentKernelContext } from '../composables/use-consent-context';
import { useConsentInit } from '../composables/use-consent-init';
import { useMounted } from '../composables/use-mounted';
import { useSessionSurface } from '../session-surface';
import { consentConfigKey } from '../utils/consent-symbols.model';
import { LazyIabConsentBanner } from './lazy-iab-prompt';
import { LazyConsentBannerTrigger } from './lazy-panel-trigger';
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
const hasSession = computed(() => Boolean(session.value?.controller));
const init = useConsentInit();
const rawConfig = inject(consentConfigKey, undefined);
const showTrigger = computed(() => Boolean(toValue(rawConfig)?.showTrigger));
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
		<LazyConsentBannerTrigger v-if="showTrigger && mounted" />
	</template>
	<slot />
</template>
