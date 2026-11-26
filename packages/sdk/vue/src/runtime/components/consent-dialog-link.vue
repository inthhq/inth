<script setup lang="ts">
import type { PolicyRight } from '@inth/sdk/schema/types';
import { activateOptOutLink } from '@inth/sdk/surface-actions';
import { resolveOptOutLink } from '@inth/sdk/surface-state';
import legalLinkStyles from '@inth/sdk/ui/styles/components/legal-links';

import '@inth/sdk/ui/styles/components/legal-links.css';
import { computed, useSlots, watchEffect } from 'vue';

import {
	useConsentActiveUI,
	useConsentKernel,
	useHasConsentPreferences,
	usePolicyRule,
} from '../composables';
import { useResolvedPresentation } from '../composables/use-experiment';
import { useSurfaceTranslations } from '../composables/use-surface-translations';
import { ignoreHostText, useSessionSurface } from '../session-surface';
import OptOutIcon from './opt-out-icon.vue';

const props = defineProps<{
	/**
	 * Persistent right this link exercises. Set to `'opt-out'` for a
	 * "Do Not Sell or Share" or "Your Privacy Choices" link.
	 */
	right?: Exclude<PolicyRight, 'disclosure'>;
}>();

const kernel = useConsentKernel();
const policy = usePolicyRule();
const activeUI = useConsentActiveUI();
const hasConsentPreferences = useHasConsentPreferences();
const session = useSessionSurface();
const hasConsentUi = computed(
	() => hasConsentPreferences.value || Boolean(session.value?.settings)
);
const translations = useSurfaceTranslations();
const presentation = useResolvedPresentation();

const isOptOut = computed(() => props.right === 'opt-out');
const optOutLink = computed(() =>
	isOptOut.value
		? resolveOptOutLink(translations.value, presentation.value?.optOutLink)
		: null
);
const showOptOutIcon = computed(
	() => optOutLink.value?.variant === 'privacy-choices'
);
// Names what the link opens, in the visitor's language. Under a session,
// every word is the pack's (§5): the dialog's title, "Your Privacy
// Choices", or the right an opt-out presses.
const label = computed(() => {
	const current = session.value;
	if (!current) {
		return optOutLink.value
			? optOutLink.value.label
			: translations.value.consentManagerDialog.title;
	}
	if (!optOutLink.value) {
		return current.slots['dialog.title'];
	}
	if (optOutLink.value.variant === 'privacy-choices') {
		return current.slots['link.privacy-choices'];
	}
	return (
		current.rightEntries.find((entry) => !entry.exercised)?.label ??
		current.rightEntries[0]?.label ??
		current.slots['link.privacy-choices']
	);
});

const onClick = function onClick() {
	const current = session.value;
	// Contract 2: an opt-out presses the envelope's right links the person
	// has not used yet, so the session records it (impl/sdk.md §4.2); the
	// snapshot holds no opt-out of its own.
	if (current && optOutLink.value?.variant !== 'privacy-choices') {
		if (!optOutLink.value) {
			current.openSettings();
			return;
		}
		for (const entry of current.rightEntries) {
			if (!entry.exercised) {
				current.persistent.actions.pressRight(
					entry.control.id,
					current.host,
					entry.right
				);
			}
		}
		return;
	}
	if (optOutLink.value) {
		void activateOptOutLink(kernel, optOutLink.value.variant);
		return;
	}
	activeUI.value = 'dialog';
};
// Contract 2: slot text never replaces the pack's (§5).
const slots = useSlots();
watchEffect(() => {
	if (session.value) {
		ignoreHostText('ConsentDialogLink', { default: slots.default });
	}
});
</script>

<template>
	<button
		v-if="hasConsentUi"
		type="button"
		data-testid="consent-dialog-link"
		:data-inth-rights="policy.rights.join(' ')"
		:data-right="right"
		:data-opt-out-variant="optOutLink?.variant"
		@click="onClick"
	>
		<OptOutIcon
			v-if="showOptOutIcon"
			:class="legalLinkStyles.optOutIcon"
		/>
		<template v-if="session">{{ label }}</template>
		<slot v-else>{{ label }}</slot>
	</button>
</template>
