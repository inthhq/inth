<script setup lang="ts">
/**
 * Control (impl/sdk.md §4.4 level 2): binds any element to an envelope
 * control. It carries `data-inth-control`, joins the render check and
 * presses the control through the session on click, so a custom part
 * cannot bypass confirmations, signal locks or locked labels. Its role and
 * state come from the control's kind: a switch is a `switch` whose
 * `aria-checked` follows the session and the stock draft. A locked control
 * renders the pack's text; the slot and `aria-label` cannot replace it.
 */
import { isLocked } from '@inth/sdk/ui/utils/envelope-surface';
import { computed, useAttrs, useSlots } from 'vue';

import { useControl } from '../composables/session';
import { useSessionSurface } from '../session-surface';
import type { SessionSource } from '../session-surface';

defineOptions({ inheritAttrs: false });

const props = withDefaults(
	defineProps<{
		/** The envelope control id, such as `accept-all` or `purpose:marketing`. */
		control: string;
		/** The element to render. */
		as?: string;
		/** Recorded as the act's source. */
		source?: SessionSource;
	}>(),
	{ as: 'button', source: 'custom-ui' }
);

const SWITCH_KINDS = new Set([
	'purpose-switch',
	'operation-switch',
	'separate-switch',
	'consent-step',
	'objection-switch',
]);

const attrs = useAttrs();
const slots = useSlots();
const surface = useSessionSurface();
const bound = useControl(() => props.control);
const entry = computed(() => bound.value?.control);
const isSwitch = computed(
	() => entry.value !== undefined && SWITCH_KINDS.has(entry.value.kind)
);
const locked = computed(
	() =>
		entry.value !== undefined &&
		surface.value !== null &&
		isLocked(entry.value, surface.value.text)
);

const ownAttrs = computed(() => {
	const named = 'aria-label' in attrs || 'aria-labelledby' in attrs;
	const dropName = locked.value && named;
	if (dropName && entry.value) {
		surface.value?.parts.refuseOverride(entry.value, 'accessible name');
	}
	return Object.fromEntries(
		Object.entries(attrs).filter(
			([name]) =>
				name !== 'onClick' &&
				!(dropName && (name === 'aria-label' || name === 'aria-labelledby'))
		)
	);
});

const Content = () => {
	const current = surface.value;
	const control = entry.value;
	if (!(current && control && locked.value)) {
		return slots.default?.();
	}
	if (slots.default) {
		current.parts.refuseOverride(control, 'text');
	}
	return current.parts.lockedContent(current, control);
};

const onClick = function onClick(event: MouseEvent) {
	(attrs.onClick as ((event: MouseEvent) => void) | undefined)?.(event);
	if (!event.defaultPrevented) {
		bound.value?.press({ source: props.source });
	}
};
</script>

<template>
	<!-- A control the envelope does not offer renders nothing to press. -->
	<component
		:is="as"
		v-if="!(surface && !entry)"
		:type="as === 'button' ? 'button' : undefined"
		v-bind="ownAttrs"
		:ref="bound?.ref"
		:role="isSwitch ? 'switch' : undefined"
		:aria-checked="isSwitch ? bound?.checked === true : undefined"
		:disabled="entry?.disabled === true || attrs.disabled"
		:data-inth-control="control"
		@click="onClick"
	>
		<Content />
	</component>
</template>
