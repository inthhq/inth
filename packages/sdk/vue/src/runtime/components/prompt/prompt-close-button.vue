<script setup lang="ts">
/**
 * The consent prompt's Close under a contract-2 session whose envelope
 * offers one (the site's presentation asks for it): the Privacy Choices
 * dialog's ×, in the top corner of the Card, Banner or Drawer. It shows no
 * text; its name is the pack's `control.close`. It renders the `<button>`
 * alone, no wrapper, so the Banner's row and the header place it as their
 * own child.
 */
import surfaceStyles from '@inth/sdk/ui/styles/components/consent-surface';

import '@inth/sdk/ui/styles/components/consent-surface.css';
import type { PanelClose } from '@inth/sdk/ui/utils/envelope-primitives';

import type { SessionRef } from '../../session-surface';

defineProps<{
	close: PanelClose;
	/** Binds the button to its control for the render check. */
	bindRef?: SessionRef;
}>();

const emit = defineEmits<{ close: [] }>();
</script>

<template>
	<button
		:ref="bindRef"
		type="button"
		:class="surfaceStyles.close"
		:aria-label="close.label.text"
		:lang="close.label.lang"
		:dir="close.label.dir"
		:data-inth-control="close.control.id"
		data-testid="consent-banner-close"
		@click="emit('close')"
	>
		<svg
			width="16"
			height="16"
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			stroke-width="2"
			stroke-linecap="round"
			stroke-linejoin="round"
			aria-hidden="true"
		>
			<path d="M18 6 6 18M6 6l12 12" />
		</svg>
	</button>
</template>
