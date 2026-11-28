<script setup lang="ts">
/**
 * The "Your Privacy Choices" footer link, rendered from the policies
 * session's settings layer and rights. Activating it always opens the
 * preference dialog and never records an opt-out on its own.
 */
import type { OptOutLinkVariant } from '@inth/sdk/surface-state';
import legalLinkStyles from '@inth/sdk/ui/styles/components/legal-links';

import '@inth/sdk/ui/styles/components/legal-links.css';
import { OPT_OUT_ICON_KIND } from '@inth/sdk/ui/utils/opt-out-icon';
import { warnIgnoredPrivacyChoicesLinkProps } from '@inth/sdk/ui/utils/privacy-choices-link-warning';
import { computed, useSlots, watchEffect } from 'vue';

import { useSessionSurface } from '../session-surface';
import OptOutIcon from './opt-out-icon.vue';

const props = defineProps<{
	/**
	 * @deprecated Ignored on the policies session: the active policy decides
	 * the link's label and icon.
	 */
	children?: unknown;
	/**
	 * @deprecated Ignored on the policies session: the active policy decides
	 * the link's label and icon.
	 */
	variant?: OptOutLinkVariant;
}>();

defineSlots<{
	/**
	 * @deprecated Ignored on the policies session: the active policy decides
	 * the link's label and icon.
	 */
	default?: () => unknown;
}>();

const session = useSessionSurface();

const link = computed(() => {
	const current = session.value;
	if (!current || current.settings === null) {
		return null;
	}
	const rights = [
		...current.persistent.rights,
		...current.rightEntries.map((entry) => entry.control),
	];
	const marked = rights.find((right) => right.icon === OPT_OUT_ICON_KIND);
	return {
		icon: marked !== undefined,
		label: marked
			? current.text.label(marked)
			: current.slots['link.privacy-choices'],
		rights: current.rightEntries.map((entry) => entry.right),
	};
});

const onClick = function onClick() {
	session.value?.openSettings();
};

const slots = useSlots();
watchEffect(() => {
	if (session.value) {
		warnIgnoredPrivacyChoicesLinkProps({
			children: slots.default !== undefined || props.children !== undefined,
			variant: props.variant !== undefined,
		});
	}
});
</script>

<template>
	<button
		v-if="link"
		type="button"
		data-testid="privacy-choices-link"
		:data-inth-rights="link.rights.join(' ')"
		@click="onClick"
	>
		<OptOutIcon
			v-if="link.icon"
			:class="legalLinkStyles.optOutIcon"
		/>
		{{ link.label }}
	</button>
</template>
