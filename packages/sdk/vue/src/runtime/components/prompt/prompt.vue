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
import { attachLiveRegion } from '@inth/sdk/ui/primitives/surface';
import type { LiveRegion } from '@inth/sdk/ui/primitives/surface';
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

import { useConsentSnapshot } from '../../composables/use-consent-kernel';
import { useResolvedPresentation } from '../../composables/use-experiment';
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
		/** Ignored on the policies session; container comes from project config. */
		container?: ConsentContainer;
		/** Ignored on the policies session; edge style comes from project config. */
		edgeStyle?: ConsentEdgeStyle;
		/**
		 * Block the page until the visitor makes a choice: backdrop, scroll
		 * lock, focus trap and no outside dismissal.
		 */
		blockUntilChoice?: boolean;
		/** Skip the enter and exit animations. Defaults to the config's. */
		disableAnimation?: boolean;
	}>(),
	{
		blockUntilChoice: undefined,
		container: undefined,
		disableAnimation: undefined,
		edgeStyle: undefined,
	}
);

/** Replaced by the app's bundler. */
declare const process: { env: { NODE_ENV?: string } };

const sessionSurface = useSessionSurface();
const hostPresentation = useResolvedPresentation();
const blockUntilChoice = computed(
	() =>
		props.blockUntilChoice ?? hostPresentation.value?.prompt?.blockUntilChoice
);
watch(
	[blockUntilChoice, () => sessionSurface.value?.controller],
	([block, controller]) =>
		controller?.setPresentation({ blockUntilChoice: block }),
	{ immediate: true }
);
let warnedLayout = false;
watch(
	() =>
		sessionSurface.value !== null &&
		(props.container !== undefined || props.edgeStyle !== undefined),
	(ignored) => {
		if (ignored && !warnedLayout && process.env.NODE_ENV !== 'production') {
			warnedLayout = true;
			console.warn(
				"@inth/vue: the policies session takes the banner's container and edge style from the project config; ConsentBanner's `container` and `edgeStyle` are ignored."
			);
		}
	},
	{ immediate: true }
);
const resolvedContainer = computed(() => sessionSurface.value?.layout ?? null);

const snapshot = useConsentSnapshot();
const owedNow = () => (sessionSurface.value?.banner ?? null) !== null;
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
	() => sessionSurface.value?.banner ?? null,
	(banner) => {
		if (banner) {
			owed.value = true;
		}
	},
	{ flush: 'sync', immediate: true }
);
watch(
	() => snapshot.value.activeUI,
	(ui) => {
		if (ui === 'banner') {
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

const mounted = useMounted();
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
		@vue:mounted="onContainerMounted"
	/>
</template>
