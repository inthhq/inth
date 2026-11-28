<script setup lang="ts">
import type { PolicyRight } from '@inth/sdk/schema/types';
import { optOutConsentSurface } from '@inth/sdk/surface-actions';
import { resolveOptOutLink } from '@inth/sdk/surface-state';
import legalLinkStyles from '@inth/sdk/ui/styles/components/legal-links';

import '@inth/sdk/ui/styles/components/legal-links.css';
import { OPT_OUT_ICON_KIND } from '@inth/sdk/ui/utils/opt-out-icon';
import { computed, useSlots, watchEffect } from 'vue';

import {
	useConsentActiveUI,
	useConsentKernel,
	useHasConsentPreferences,
} from '../composables';
import { useResolvedPresentation } from '../composables/use-experiment';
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
const activeUI = useConsentActiveUI();
const hasConsentPreferences = useHasConsentPreferences();
const session = useSessionSurface();
const presentation = useResolvedPresentation();
const iconClass = legalLinkStyles.optOutIcon;

const isOptOut = computed(() => props.right === 'opt-out');
const optOutLink = computed(() =>
	isOptOut.value
		? resolveOptOutLink(undefined, presentation.value?.optOutLink)
		: null
);
const showOptOutIcon = computed(() => {
	if (!isOptOut.value) {
		return false;
	}
	const current = session.value;
	if (!current) {
		return optOutLink.value?.variant === 'privacy-choices';
	}
	const rights = [
		...current.persistent.rights,
		...current.rightEntries.map((entry) => entry.control),
	];
	return rights.some((control) => control.icon === OPT_OUT_ICON_KIND);
});

const label = computed(() => {
	const current = session.value;
	if (!current) {
		return '';
	}
	if (!optOutLink.value) {
		return current.slots['dialog.title'];
	}
	if (optOutLink.value.variant === 'privacy-choices') {
		return current.slots['link.privacy-choices'];
	}
	const right =
		current.persistent.rights[0] ??
		current.rightEntries.find((entry) => !entry.exercised)?.control ??
		current.rightEntries[0]?.control;
	if (right) {
		return current.text.persistentLinkLabel(right);
	}
	return current.slots['link.privacy-choices'];
});

const onClick = function onClick() {
	const current = session.value;
	if (!current) {
		activeUI.value = 'dialog';
		return;
	}
	if (
		!optOutLink.value ||
		optOutLink.value.variant === 'privacy-choices' ||
		current.rightEntries.length === 0
	) {
		current.openSettings();
		return;
	}
	void optOutConsentSurface(kernel);
};

const slots = useSlots();
watchEffect(() => {
	if (session.value) {
		ignoreHostText('ConsentDialogLink', { default: slots.default });
	}
});
</script>

<template>
	<button
		v-if="hasConsentPreferences"
		type="button"
		data-testid="consent-dialog-link"
		:data-right="right"
		@click="onClick"
	>
		<OptOutIcon
			v-if="showOptOutIcon"
			:class="iconClass"
		/>{{ label }}
	</button>
</template>
