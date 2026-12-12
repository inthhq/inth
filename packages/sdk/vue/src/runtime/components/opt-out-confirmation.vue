<script setup lang="ts">
import { SURFACE_ROOT_ATTRIBUTE } from '@inth/sdk/runtime/page-globals';
import { isSessionIABPolicy } from '@inth/sdk/session';
import {
	claimOptOutConfirmationHost,
	closeOptOutConfirmation,
	showConsentSurface,
	takeOptOutConfirmationOpener,
} from '@inth/sdk/surface-actions';
import {
	resolveOptOutCopy,
	resolveOptOutLink,
	resolveOptOutReceiptSentence,
	resolvePreferenceControlLabels,
} from '@inth/sdk/surface-state';

import '@inth/sdk/ui/styles/components/button.css';
import buttonStyles from '@inth/sdk/ui/styles/components/button';

import '@inth/sdk/ui/styles/components/opt-out-confirmation.css';
import styles from '@inth/sdk/ui/styles/components/opt-out-confirmation';
import {
	getTextDirection,
	resolveOptOutConfirmationOpen,
	resolveOptOutStatusText,
	restoreOptOutConfirmationOpener,
} from '@inth/sdk/ui/utils';
import { computed, mergeProps, onBeforeUnmount, onMounted, watch } from 'vue';

import {
	useConsentActiveUI,
	useConsentConfig,
	useConsentInit,
	useConsentKernel,
	useConsentSnapshot,
} from '../composables';
import {
	useOptOutConfirmationOpen,
	useOptOutState,
} from '../composables/use-consent-kernel';
import { useConsentScrollLock } from '../composables/use-consent-scroll-lock';
import { useResolvedPresentation } from '../composables/use-experiment';
import { useSurfaceTranslations } from '../composables/use-surface-translations';
import {
	DialogContent,
	DialogOverlay,
	DialogPortal,
	DialogRoot,
} from '../primitives';
import { slotAttrs } from '../utils/slot-attrs';
import OptOutReceiptDetails from './opt-out-receipt-details.vue';

const props = withDefaults(
	defineProps<{
		/** Explicitly control visibility. Defaults to the opt-out confirmation state. */
		open?: boolean;
		/** Skip enter and exit animations. Defaults to the config's. */
		disableAnimation?: boolean;
		/**
		 * Marks an embedded host inside `InthProvider` or `ConsentDialog`.
		 *
		 * @internal
		 */
		embedded?: boolean;
	}>(),
	{
		disableAnimation: undefined,
		embedded: false,
		open: undefined,
	}
);

const emit = defineEmits<{
	/** Once on Done, Escape or the preferences link. */
	close: [];
}>();

const kernel = useConsentKernel();
const snapshot = useConsentSnapshot();
const activeUI = useConsentActiveUI();
const config = useConsentConfig();
const init = useConsentInit();
const presentation = useResolvedPresentation();
const translations = useSurfaceTranslations();
const confirmationOpen = useOptOutConfirmationOpen();
const optOutState = useOptOutState();

let releaseHost: (() => void) | undefined;
let restoreTimer: ReturnType<typeof setTimeout> | undefined;
onMounted(() => {
	if (!props.embedded) {
		releaseHost = claimOptOutConfirmationHost(
			kernel,
			Symbol('OptOutConfirmation')
		);
	}
});
onBeforeUnmount(() => {
	releaseHost?.();
	clearTimeout(restoreTimer);
});

const optOutCopy = computed(() => resolveOptOutCopy(translations.value));
const optOutLink = computed(() =>
	resolveOptOutLink(translations.value, presentation.value?.optOutLink)
);
const receiptSentence = computed(() =>
	resolveOptOutReceiptSentence(translations.value, optOutState.value)
);
const controls = computed(() =>
	resolvePreferenceControlLabels(translations.value)
);
const statusText = computed(() =>
	resolveOptOutStatusText(optOutCopy.value, optOutState.value.via)
);
const language = computed(() => init.value?.translations?.language);
const textDirection = computed(() => getTextDirection(language.value));
const disableAnimation = computed(() =>
	Boolean(props.disableAnimation ?? config.value.disableAnimation)
);

const isOpen = computed(() =>
	resolveOptOutConfirmationOpen({
		activeUI: activeUI.value,
		confirmationOpen: confirmationOpen.value,
		honored: optOutState.value.honored,
		isIab: isSessionIABPolicy(snapshot.value),
		openProp: props.open,
	})
);

let opener: HTMLElement | null = null;
watch(
	isOpen,
	(open) => {
		if (open) {
			const captured = takeOptOutConfirmationOpener(kernel);
			if (captured) {
				opener = captured;
			}
			return;
		}
		if (!opener) {
			return;
		}
		const previous = opener;
		opener = null;
		clearTimeout(restoreTimer);
		restoreTimer = restoreOptOutConfirmationOpener(kernel, previous);
	},
	{ immediate: true }
);

useConsentScrollLock(isOpen);

const close = function close() {
	closeOptOutConfirmation(kernel);
	emit('close');
};

const openPreferences = function openPreferences(event: MouseEvent) {
	event.preventDefault();
	// Open the settings first, so the confirmation does not hand focus back
	// to its opener on the way out.
	showConsentSurface(kernel, 'dialog');
	close();
};

const doneButtonAttrs = computed(() =>
	mergeProps(
		slotAttrs(config.value.components?.button?.primary, buttonStyles.button),
		slotAttrs(
			config.value.components?.['opt-out-confirmation']?.doneButton,
			undefined
		)
	)
);
const preferencesLinkAttrs = computed(() =>
	slotAttrs(
		config.value.components?.['opt-out-confirmation']?.preferencesLink,
		styles.preferencesLink
	)
);
</script>

<template>
	<DialogRoot
		:open="isOpen"
		:modal="true"
		@update:open="(open) => !open && close()"
	>
		<DialogPortal>
			<DialogOverlay
				v-bind="
					slotAttrs(config.components?.['opt-out-confirmation']?.overlay, [
						styles.overlay,
						disableAnimation
							? undefined
							: isOpen
								? styles.overlayVisible
								: styles.overlayHidden,
					])
				"
				data-testid="opt-out-confirmation-overlay"
				:data-disable-animation="disableAnimation ? '' : undefined"
			/>
			<div
				:class="[
					styles.root,
					disableAnimation
						? undefined
						: isOpen
							? styles.dialogVisible
							: styles.dialogHidden,
				]"
				:data-disable-animation="disableAnimation ? '' : undefined"
				:data-state="isOpen ? 'open' : 'closed'"
				:dir="textDirection"
			>
				<DialogContent
					v-bind="
						slotAttrs(config.components?.['opt-out-confirmation']?.root, [
							styles.container,
							disableAnimation
								? undefined
								: isOpen
									? styles.contentVisible
									: styles.contentHidden,
						])
					"
					aria-describedby="opt-out-confirmation-description"
					aria-labelledby="opt-out-confirmation-title"
					data-testid="opt-out-confirmation-root"
					:[SURFACE_ROOT_ATTRIBUTE]="'dialog'"
					:dir="textDirection"
					:lang="language"
				>
					<div
						v-bind="
							slotAttrs(
								config.components?.['opt-out-confirmation']?.card,
								styles.card
							)
						"
						data-testid="opt-out-confirmation-card"
						tabindex="-1"
					>
						<div
							v-bind="
								slotAttrs(
									config.components?.['opt-out-confirmation']?.header,
									styles.header
								)
							"
							data-testid="opt-out-confirmation-header"
						>
							<h2
								v-bind="
									slotAttrs(
										config.components?.['opt-out-confirmation']?.title,
										styles.title
									)
								"
								id="opt-out-confirmation-title"
								data-testid="opt-out-confirmation-title"
							>
								{{ optOutLink.label }}
							</h2>
						</div>
						<p
							v-bind="
								slotAttrs(
									config.components?.['opt-out-confirmation']?.status,
									styles.status
								)
							"
							role="status"
							data-testid="opt-out-confirmation-status"
						>
							{{ statusText }}
						</p>
						<p
							v-bind="
								slotAttrs(
									config.components?.['opt-out-confirmation']?.description,
									styles.description
								)
							"
							id="opt-out-confirmation-description"
							data-testid="opt-out-confirmation-description"
						>
							{{ receiptSentence }}
						</p>
						<OptOutReceiptDetails />
						<div
							v-bind="
								slotAttrs(
									config.components?.['opt-out-confirmation']?.footer,
									styles.footer
								)
							"
							data-testid="opt-out-confirmation-footer"
						>
							<button
								v-bind="doneButtonAttrs"
								type="button"
								data-mode="filled"
								data-size="small"
								data-variant="primary"
								data-testid="opt-out-confirmation-done-button"
								@click="close"
							>
								{{ optOutCopy.done }}
							</button>
							<a
								v-bind="preferencesLinkAttrs"
								href="#inth-preferences"
								data-testid="opt-out-confirmation-preferences-link"
								@click="openPreferences"
							>
								{{ controls.preferences }}
							</a>
						</div>
					</div>
				</DialogContent>
			</div>
		</DialogPortal>
	</DialogRoot>
</template>
