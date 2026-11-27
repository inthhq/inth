<script lang="ts" setup>
import { computed, inject, onMounted, ref, toValue, watch } from 'vue';

import { applyRootOverrides } from '../apply-root-overrides';
import {
	useConsentActiveUI,
	useConsentInit,
	useConsentKernelContext,
} from '../composables';
import { useMounted } from '../composables/use-mounted';
import { consentConfigKey } from '../utils/consent-symbols.model';
import { LazyIabConsentDialog } from './lazy-iab-panel';
import { LazyIabConsentBanner } from './lazy-iab-prompt';
import { LazyConsentDialog } from './lazy-manager';
import { LazyConsentDialogTrigger } from './lazy-panel-trigger';
import { prefetchIabConsentDialog } from './prefetch-iab-panel';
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
const activeUI = useConsentActiveUI();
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

// Mount dialog surfaces once first needed, then keep them mounted.
const managerNeeded = ref(false);
const iabDialogNeeded = ref(false);
watch(
	activeUI,
	(ui) => {
		if (ui === 'dialog') {
			if (isIab.value) {
				iabDialogNeeded.value = true;
			} else {
				managerNeeded.value = true;
			}
		}
	},
	{ immediate: true }
);
onMounted(() => {
	if (isIab.value) {
		prefetchIabConsentDialog();
	}
});
</script>

<template>
	<template v-if="!iabUnavailable">
		<LazyIabConsentBanner v-if="isIab" />
		<ConsentBanner v-else />
		<LazyIabConsentDialog v-if="isIab && iabDialogNeeded" />
		<LazyConsentDialog v-else-if="!isIab && managerNeeded" />
		<LazyConsentDialogTrigger v-if="showTrigger && mounted" />
	</template>
	<slot />
</template>
