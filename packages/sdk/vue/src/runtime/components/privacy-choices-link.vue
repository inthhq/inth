<script setup lang="ts">
/**
 * The "Your Privacy Choices" footer link, rendered from the policies
 * session's settings layer and rights. When it shows a right's title, such
 * as California's "Do Not Sell or Share My Personal Information", a press
 * exercises that right as the persistent link does and shows its status.
 * Otherwise it opens the preference dialog.
 */
import { showsOptOutIcon } from '@inth/sdk/surface-actions';
import legalLinkStyles from '@inth/sdk/ui/styles/components/legal-links';

import '@inth/sdk/ui/styles/components/legal-links.css';
import { rightExercised } from '@inth/sdk/ui/utils/envelope-surface';
import { OPT_OUT_ICON_KIND } from '@inth/sdk/ui/utils/opt-out-icon';
import { getTextDirection } from '@inth/sdk/ui/utils/text-direction';
import { computed } from 'vue';

import { useSessionRefs } from '../session-adapter';
import { useSessionSurface } from '../session-surface';
import NoticeAtCollectionLink from './notice-at-collection-link.vue';
import OptOutIcon from './opt-out-icon.vue';
import PrivacyChoicesIcon from './privacy-choices-icon.vue';

// The status and notice links follow the button, so attributes go to the button only.
defineOptions({ inheritAttrs: false });

const session = useSessionSurface();
const refs = useSessionRefs();
// Choicemark leads the label. The California mark follows it.
const iconClass = legalLinkStyles.optOutIcon;
const choicesIconClass = legalLinkStyles.privacyChoicesIcon;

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
	const rightLabel = primaryRight
		? current.text.persistentLinkLabel(primaryRight)
		: '';
	return {
		icon: showsOptOutIcon(marked !== undefined, current.appearance),
		label:
			rightLabel ||
			current.slots[
				rights.length ? 'link.privacy-choices' : 'settingsLink.label'
			],
		// The right the label names: the link exercises it, as the persistent
		// link with the same title does.
		right: rightLabel === '' ? undefined : primaryRight,
	};
});

const signal = computed(() => session.value?.persistent.signalStatus ?? null);

const signalLabel = computed(() => {
	const current = session.value;
	const control = signal.value;
	if (!(current && control)) {
		return null;
	}
	return current.text.labelOf(control);
});

const signalLabelSpan = computed(() => {
	const current = session.value;
	const own = signalLabel.value;
	if (!(current && own) || own.lang === current.text.language) {
		return null;
	}
	return { dir: getTextDirection(own.lang), lang: own.lang, text: own.text };
});

const signalRef = computed(() => {
	const control = signal.value;
	return control ? refs.bind(control.id) : undefined;
});

const onClick = function onClick() {
	const current = session.value;
	const right = link.value?.right;
	if (current && right) {
		current.persistent.actions.pressRight(right.id, current.host);
		return;
	}
	current?.openSettings();
};
</script>

<template>
	<button
		v-if="link"
		v-bind="$attrs"
		type="button"
		data-testid="privacy-choices-link"
		@click="onClick"
	>
		<PrivacyChoicesIcon
			v-if="!link.icon"
			:class="choicesIconClass"
			data-testid="privacy-choices-icon"
			:height="18"
			:width="18"
		/>{{ link.label
		}}<OptOutIcon
			v-if="link.icon"
			:class="iconClass"
		/>
	</button>
	<output
		v-if="link?.right && rightExercised(link.right)"
		data-testid="privacy-choices-link-status"
		>{{ ` ${session?.exercisedText ?? ''}` }}</output
	>
	<NoticeAtCollectionLink :class="$attrs.class" />
	<output
		v-if="signal"
		:ref="signalRef"
		:data-inth-control="signal.id"
		data-testid="consent-control-signal-status"
	>
		<span
			v-if="signalLabelSpan"
			:lang="signalLabelSpan.lang"
			:dir="signalLabelSpan.dir"
			>{{ signalLabelSpan.text }}</span
		><template v-else>{{ signalLabel?.text ?? '' }}</template>
	</output>
</template>
