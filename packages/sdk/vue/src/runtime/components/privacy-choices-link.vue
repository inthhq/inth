<script setup lang="ts">
/**
 * The "Your Privacy Choices" footer link, rendered from the policies
 * session's settings layer and rights. Activating it always opens the
 * preference dialog and never records an opt-out on its own.
 */
import legalLinkStyles from '@inth/sdk/ui/styles/components/legal-links';

import '@inth/sdk/ui/styles/components/legal-links.css';
import { OPT_OUT_ICON_KIND } from '@inth/sdk/ui/utils/opt-out-icon';
import { computed } from 'vue';

import { useSessionSurface } from '../session-surface';
import OptOutIcon from './opt-out-icon.vue';

const session = useSessionSurface();
const iconClass = legalLinkStyles.optOutIcon;

const link = computed(() => {
	const current = session.value;
	if (!current) {
		return null;
	}
	const persistentRights = current.persistent.rights;
	const entryRights = current.rightEntries.map((entry) => entry.control);
	const rights = [...persistentRights, ...entryRights];
	// Settings with nothing to show would not reopen the banner, so the link
	// would open nothing.
	const settingsHaveContent =
		(current.settings?.orderedActions.length ?? 0) > 0 ||
		current.rowViews.length > 0;
	if (!settingsHaveContent && current.rightEntries.length === 0) {
		return null;
	}
	const marked = rights.find((right) => right.icon === OPT_OUT_ICON_KIND);
	let primaryRight = marked;
	if (primaryRight === undefined) {
		if (persistentRights.length === 1) {
			[primaryRight] = persistentRights;
		} else if (persistentRights.length === 0 && entryRights.length === 1) {
			[primaryRight] = entryRights;
		}
	}
	return {
		icon: marked !== undefined,
		label:
			(primaryRight ? current.text.persistentLinkLabel(primaryRight) : '') ||
			current.slots['link.privacy-choices'],
	};
});

const onClick = function onClick() {
	session.value?.openSettings();
};
</script>

<template>
	<button
		v-if="link"
		type="button"
		data-testid="privacy-choices-link"
		@click="onClick"
	>
		{{ link.label
		}}<OptOutIcon
			v-if="link.icon"
			:class="iconClass"
		/>
	</button>
</template>
