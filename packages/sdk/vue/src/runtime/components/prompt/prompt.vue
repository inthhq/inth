<script setup lang="ts">
/**
 * The stock consent banner: a Card, Banner or Drawer, rendered from the
 * policies session's envelope. Loads the container chunk once a first layer
 * is owed, and keeps it mounted after so its exit, announcement, and focus
 * return outlive the prompt.
 */
import type { ConsentContainer, ConsentEdgeStyle } from '@inth/sdk/engine';
import {
	EARLY_TAP_NOTIFY_KEY,
	EARLY_TAP_ROOT,
	EARLY_TAP_STYLE_ID,
	earlyTapQueue,
} from '@inth/sdk/runtime/page-globals';
import { isSessionIABPolicy } from '@inth/sdk/session';
import { showConsentSurface } from '@inth/sdk/surface-actions';
import { attachLiveRegion } from '@inth/sdk/ui/primitives/surface';
import type { LiveRegion } from '@inth/sdk/ui/primitives/surface';
import { warnIgnoredPresentation } from '@inth/sdk/ui/utils/envelope-controller';
import {
	computed,
	inject,
	nextTick,
	onScopeDispose,
	provide,
	ref,
	shallowRef,
	Teleport,
	watch,
} from 'vue';

import { useConsentConfig } from '../../composables/config';
import {
	useConsentKernel,
	useConsentSnapshot,
	useHasOptOutConfirmationHost,
	useOptOutConfirmationOpen,
} from '../../composables/use-consent-kernel';
import { useMounted } from '../../composables/use-mounted';
import { useSessionSurface } from '../../session-surface';
import { symbolSessionPromptPending } from '../../utils/consent-symbols.model';
import { importComponent } from '../parts/import-component';
import { useHydrationHold } from '../parts/use-hydration-hold';
import { useRetryableComponent } from '../parts/use-retryable-component';
import type { RetryableComponent } from '../parts/use-retryable-component';
import { bannerPageRegionKey } from './banner-page-region-key';
import { promptContainers, promptContainersKey } from './prompt-containers';
import type { PromptContainers } from './prompt-containers';

const props = withDefaults(
	defineProps<{
		/** @deprecated Ignored on the policies session; container comes from the policy. */
		container?: ConsentContainer;
		/** @deprecated Ignored on the policies session; edge style comes from the policy. */
		edgeStyle?: ConsentEdgeStyle;
		/**
		 * @deprecated Ignored on the policies session: set page blocking with
		 * the policy's scroll lock, per region or as the site default.
		 */
		blockUntilChoice?: boolean;
		/** Skip the enter and exit animations. Defaults to the config's. */
		disableAnimation?: boolean;
		/**
		 * Show the first layer when the policy owes a choice. Set `false` when
		 * your own headless prompt asks first: the banner then shows only when
		 * a link, the trigger, a ConsentGate or `openDialog()` reopens it.
		 */
		showPrompt?: boolean;
	}>(),
	{
		blockUntilChoice: undefined,
		container: undefined,
		disableAnimation: undefined,
		edgeStyle: undefined,
		showPrompt: true,
	}
);

const sessionSurface = useSessionSurface();
const consentConfig = useConsentConfig();
const kernel = useConsentKernel();
const mounted = useMounted();
watch(
	() =>
		sessionSurface.value !== null && {
			blockUntilChoice:
				props.blockUntilChoice ??
				consentConfig.value.presentation?.prompt?.blockUntilChoice,
			container:
				props.container ?? consentConfig.value.presentation?.prompt?.container,
			edgeStyle:
				props.edgeStyle ?? consentConfig.value.presentation?.prompt?.edgeStyle,
		},
	(ignored) => {
		if (ignored) {
			warnIgnoredPresentation(ignored);
		}
	},
	{ immediate: true }
);
const resolvedContainer = computed(() => sessionSurface.value?.layout ?? null);

const snapshot = useConsentSnapshot();
const isIab = computed(() => isSessionIABPolicy(snapshot.value));

// The banner confirms an opt-out in its settings, as the dialog did: the
// opt-out confirmation (after a revocation reload, or from a one-click
// opt-out link) reopens the banner. A standalone `OptOutConfirmation` the
// host mounted still shows it itself.
const confirmationOpen = useOptOutConfirmationOpen();
const hasStandaloneConfirmation = useHasOptOutConfirmationHost();
const adoptConfirmation = computed(
	() =>
		confirmationOpen.value && !hasStandaloneConfirmation.value && !isIab.value
);
watch(
	[mounted, adoptConfirmation],
	([isMounted, adopt]) => {
		if (isMounted && adopt) {
			showConsentSurface(kernel, 'dialog');
		}
	},
	{ flush: 'post', immediate: true }
);

const owedNow = () =>
	!isIab.value &&
	sessionSurface.value !== null &&
	((props.showPrompt && (sessionSurface.value.banner ?? null) !== null) ||
		snapshot.value.activeUI === 'dialog');
const owed = ref(owedNow());

const releaseHydration = owed.value ? useHydrationHold() : () => undefined;

const loaders = inject(promptContainersKey, promptContainers);
const type = computed<keyof PromptContainers>(
	() => resolvedContainer.value?.desktop.type ?? 'card'
);
let serverPrompt: Element[] = [];
let containerMounted = false;
let stopTapRetry: (() => void) | undefined;

const containerPlaced = ref(false);

const onContainerMounted = () => {
	void (async () => {
		await nextTick();
		containerPlaced.value = true;
	})();
	releaseHydration();
	containerMounted = true;
	stopTapRetry?.();
	for (const element of serverPrompt.splice(0)) {
		element.remove();
	}
};

const loads: Partial<Record<keyof PromptContainers, RetryableComponent>> = {};

const onFailed = () => {
	releaseHydration();
	if (typeof document === 'undefined') {
		return;
	}
	if (!containerMounted) {
		serverPrompt = [...document.querySelectorAll(EARLY_TAP_ROOT)];
	}
	document.getElementById(EARLY_TAP_STYLE_ID)?.remove();
	const queue = earlyTapQueue();
	if (!queue?.taps || stopTapRetry) {
		return;
	}
	const previous = queue[EARLY_TAP_NOTIFY_KEY];
	const notify = () => {
		previous?.();
		loads[type.value]?.retry();
	};
	queue[EARLY_TAP_NOTIFY_KEY] = notify;
	stopTapRetry = () => {
		stopTapRetry = undefined;
		if (queue[EARLY_TAP_NOTIFY_KEY] === notify) {
			queue[EARLY_TAP_NOTIFY_KEY] = previous;
		}
	};
};
onScopeDispose(() => stopTapRetry?.());

const load = (name: keyof PromptContainers): RetryableComponent => {
	loads[name] ??= useRetryableComponent(
		() => importComponent(loaders[name]),
		onFailed
	);
	return loads[name];
};
const current = shallowRef(load(type.value));
watch(type, (name) => {
	current.value = load(name);
});

const retry = () => {
	if (owedNow()) {
		current.value.retry();
	}
};
watch(
	owedNow,
	(due) => {
		if (due) {
			owed.value = true;
		}
	},
	{ flush: 'sync', immediate: true }
);
watch(
	() => snapshot.value.activeUI,
	(ui) => {
		if (ui === 'banner' || ui === 'dialog') {
			retry();
		}
	}
);

const promptPending = inject(symbolSessionPromptPending, null);
if (promptPending) {
	watch(
		() =>
			sessionSurface.value !== null &&
			owed.value &&
			Boolean(resolvedContainer.value) &&
			!containerPlaced.value &&
			!current.value.failed.value,
		(pending) => {
			promptPending.value = pending;
		},
		{ flush: 'sync', immediate: true }
	);
	onScopeDispose(() => {
		promptPending.value = false;
	});
}

const regionRef = ref<HTMLElement | null>(null);
const regionClass = ref<string | undefined>(undefined);
let region: LiveRegion | null = null;
watch(
	regionRef,
	(element, _previous, onCleanup) => {
		if (!element) {
			return;
		}
		const live = attachLiveRegion(element);
		region = live;
		onCleanup(() => {
			live();
			if (region === live) {
				region = null;
			}
		});
	},
	{ flush: 'post' }
);
provide(bannerPageRegionKey, {
	announce: (message) => region?.announce(message),
	hide: (className) => {
		regionClass.value = className;
	},
});
</script>

<template>
	<Teleport
		v-if="owed"
		to="body"
		:disabled="!mounted"
	>
		<div
			ref="regionRef"
			:class="regionClass"
			data-testid="consent-banner-announcement"
		/>
	</Teleport>
	<component
		:is="current.component.value"
		v-if="resolvedContainer && owed && !current.failed.value"
		:container="resolvedContainer"
		:disable-animation="props.disableAnimation"
		:show-prompt="props.showPrompt"
		@vue:mounted="onContainerMounted"
	/>
</template>
