<script setup lang="ts">
import type { PolicyRight } from '@inth/sdk/schema/types';
import { resolveOptOutLink } from '@inth/sdk/surface-state';
import legalLinkStyles from '@inth/sdk/ui/styles/components/legal-links';

import '@inth/sdk/ui/styles/components/legal-links.css';
import { computed, useSlots, watchEffect } from 'vue';

import { useConsentActiveUI, useHasConsentPreferences } from '../composables';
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

const activeUI = useConsentActiveUI();
const hasConsentPreferences = useHasConsentPreferences();
const session = useSessionSurface();
const presentation = useResolvedPresentation();

const isOptOut = computed(() => props.right === 'opt-out');
const optOutLink = computed(() =>
	isOptOut.value
		? resolveOptOutLink(undefined, presentation.value?.optOutLink)
		: null
);
const showOptOutIcon = computed(
	() => optOutLink.value?.variant === 'privacy-choices'
);
const rightsAttr = computed(() =>
	(session.value?.rightEntries ?? []).map((entry) => entry.right).join(' ')
);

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
	return (
		current.rightEntries.find((entry) => !entry.exercised)?.label ??
		current.rightEntries[0]?.label ??
		current.slots['link.privacy-choices']
	);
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
	for (const entry of current.rightEntries) {
		if (!entry.exercised) {
			current.persistent.actions.pressRight(
				entry.control.id,
				current.host,
				entry.right
			);
		}
	}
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
		:data-inth-rights="rightsAttr"
		:data-right="right"
		:data-opt-out-variant="optOutLink?.variant"
		@click="onClick"
	>
		<OptOutIcon
			v-if="showOptOutIcon"
			:class="legalLinkStyles.optOutIcon"
		/>
		{{ label }}
	</button>
</template>
