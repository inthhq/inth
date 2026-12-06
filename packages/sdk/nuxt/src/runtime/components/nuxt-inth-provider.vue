<script lang="ts" setup>
import { applyRootOverrides } from '@inth/vue/runtime/apply-root-overrides.js';
import { LazyIabConsentBanner } from '@inth/vue/runtime/components/lazy-iab-prompt.js';
import { LazyConsentBannerTrigger } from '@inth/vue/runtime/components/lazy-panel-trigger.js';
import { ConsentBannerHost as ConsentBanner } from '@inth/vue/runtime/components/prompt-host.js';
import { useConsentInit } from '@inth/vue/runtime/composables/use-consent-init.js';
import { useConsentKernelContext } from '@inth/vue/runtime/composables/use-consent-kernel.js';
import { useMounted } from '@inth/vue/runtime/composables/use-mounted.js';
import { consentConfigKey } from '@inth/vue/runtime/utils/consent-symbols.model.js';
import { computed, inject, toValue, watch } from 'vue';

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
		<LazyConsentBannerTrigger v-if="showTrigger && mounted" />
	</template>
	<slot />
</template>
