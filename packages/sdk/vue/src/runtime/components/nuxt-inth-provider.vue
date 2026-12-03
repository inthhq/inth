<script lang="ts" setup>
import { computed, inject, toValue, watch } from 'vue';

import { applyRootOverrides } from '../apply-root-overrides';
import { useConsentInit, useConsentKernelContext } from '../composables';
import { useMounted } from '../composables/use-mounted';
import { consentConfigKey } from '../utils/consent-symbols.model';
import { LazyIabConsentBanner } from './lazy-iab-prompt';
import { LazyConsentDialogTrigger } from './lazy-panel-trigger';
import { ConsentBannerHost as ConsentBanner } from './prompt-host';

// The default slot renders after the surfaces, so a root that wraps the
// app keeps the app.
const props = defineProps<{
	region?: string;
	country?: string;
	language?: string;
}>();

// Read only `showTrigger` directly so the first-load chunk avoids the
// theme/experiment merge when not needed.
const configSource = inject(consentConfigKey, undefined);
const showTrigger = computed(() => Boolean(toValue(configSource)?.showTrigger));
const init = useConsentInit();
const context = useConsentKernelContext();
const { iabUnavailable } = context;
const mounted = useMounted();

const isIab = computed(() =>
	Boolean(
		init.value?.gvl || init.value?.gvlReference || context.iabState.value?.gvl
	)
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
		<LazyIabConsentBanner v-if="isIab" />
		<ConsentBanner v-else />
		<LazyConsentDialogTrigger v-if="showTrigger && mounted" />
	</template>
	<slot />
</template>
