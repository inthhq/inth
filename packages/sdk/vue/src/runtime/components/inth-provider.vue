<script lang="ts" setup>
import { computed, onMounted, provide, ref, watch } from 'vue';

import { applyRootOverrides } from '../apply-root-overrides';
import {
	useConsentActiveUI,
	useConsentInit,
	useConsentKernelContext,
} from '../composables';
import { useConsentConfig } from '../composables/config';
import {
	useConsentKernel,
	useHasOptOutConfirmationHost,
	useOptOutConfirmationOpen,
} from '../composables/use-consent-kernel';
import { useMounted } from '../composables/use-mounted';
import { useSessionSurface } from '../session-surface';
import { symbolConfirmationHosted } from '../utils/consent-symbols.model';
import { LazyIabConsentDialog } from './lazy-iab-panel';
import { LazyIabConsentBanner } from './lazy-iab-prompt';
import { LazyConsentDialog } from './lazy-manager';
import { LazyConsentDialogTrigger } from './lazy-panel-trigger';
import { OptInConfirmationHost } from './opt-in-confirmation-host';
import { useAdoptOptOutConfirmation } from './parts/use-adopt-opt-out-confirmation';
import { prefetchIabConsentDialog } from './prefetch-iab-panel';
import ConsentBanner from './prompt/prompt.vue';

// The default slot renders after the surfaces, so a root that wraps the
// app the way a React provider does keeps the app.
const props = defineProps<{
	region?: string;
	country?: string;
	language?: string;
}>();

const activeUI = useConsentActiveUI();
// A contract-2 session from `provideConsentSession()` in a parent. Under it
// the banner decides when it shows, from the first time a first layer is
// due until the person answers it, so it stays mounted.
const session = useSessionSurface();
const hasSession = computed(() => session.value !== null);
const init = useConsentInit();
const config = useConsentConfig();
const context = useConsentKernelContext();
const confirmationOpen = useOptOutConfirmationOpen();
const hasStandaloneConfirmation = useHasOptOutConfirmationHost();
provide(symbolConfirmationHosted, true);
// An `iab` policy without `iab` has no surface to show; the context reports
// the error instead.
const { iabUnavailable } = context;
// The trigger shows only after mount, so its chunk loads after mount too.
const mounted = useMounted();
const isIab = () => Boolean(init.value?.gvl || init.value?.gvlReference);
// The dialog confirms an opt-out on its receipt, unless a standalone
// `OptOutConfirmation` shows it.
useAdoptOptOutConfirmation(
	useConsentKernel(),
	() => !isIab() && confirmationOpen.value && !hasStandaloneConfirmation.value
);
// The banner stays mounted once shown, so its exit, the page announcement
// and the focus return outlive the prompt (BNR-06).
const bannerShown = ref(activeUI.value === 'banner');
watch(activeUI, (ui) => {
	if (ui === 'banner') {
		bannerShown.value = true;
	}
});

onMounted(() => {
	// Warm the IAB dialog chunk during idle so the first open is instant.
	// The consent dialog warms on intent, from the banner.
	if (isIab()) {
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
		<LazyIabConsentBanner
			v-if="(init?.gvl || init?.gvlReference) && activeUI === 'banner'"
		/>
		<LazyIabConsentDialog
			v-else-if="(init?.gvl || init?.gvlReference) && activeUI === 'dialog'"
		/>
		<template v-else-if="!(init?.gvl || init?.gvlReference)">
			<ConsentBanner
				v-if="hasSession || activeUI === 'banner' || bannerShown"
			/>
			<LazyConsentDialog v-if="activeUI === 'dialog'" />
			<!-- The banner and the dialog each host the opt-in confirmation.
			     With neither on the page, the root hosts it. -->
			<OptInConfirmationHost v-else-if="!(bannerShown || hasSession)" />
		</template>
		<LazyConsentDialogTrigger v-if="config.showTrigger && mounted" />
	</template>
	<slot />
</template>
