<script setup lang="ts">
/**
 * Contract 2: the envelope's right links as Privacy Choices rights rows
 * (§4.2, §10.7), drawn by the view contract 1's sale row uses
 * (`rights-row-view.vue`): Opt out exercises the right at once; Allow on
 * an exercised right asks for the two-step lift, whose confirmation opens
 * in the row. Pressing Allow again while it is open nudges it, and each
 * recorded choice is announced, as contract 1's row does (RIGHT-04,
 * LAW-04).
 */
import type { RightOption } from '@inth/sdk/engine';
import type { SurfaceSource } from '@inth/sdk/ui/utils/envelope-controller';
import type {
	PanelRight,
	PanelText,
} from '@inth/sdk/ui/utils/envelope-primitives';
import { computed } from 'vue';

import { useSessionRefs } from '../../session-adapter';
import { useSessionSurface } from '../../session-surface';
import { rightsRowTestIds } from './category-group.model';
import type { PartSurface, RowText } from './category-group.model';
import RightsRowView from './rights-row-view.vue';
import { useSurfaceSession } from './use-surface-session';

const props = withDefaults(
	defineProps<{
		surface: PartSurface;
		idPrefix: string;
		/** Records under this source; settings record `dialog`. */
		source?: SurfaceSource;
		/** The `components` part that styles each row. */
		part?: object;
	}>(),
	{ part: undefined, source: undefined }
);

const emit = defineEmits<{
	/** A press recorded, for the dialog's "Saved" cue. */
	recorded: [];
}>();

const sessionSurface = useSessionSurface();
const refs = useSessionRefs();
const { session: layer } = useSurfaceSession();

const rowText = (text: PanelText | null): RowText | null =>
	text ? { dir: text.dir, lang: text.lang, text: text.text } : null;

const panel = computed(() => {
	const current = sessionSurface.value;
	return current
		? current.parts.panel(
				current,
				props.surface === 'consent-banner' ? 'banner' : 'dialog'
			)
		: null;
});

/** Say what was recorded, and show the dialog's "Saved" cue. */
const recorded = () => {
	const current = sessionSurface.value;
	if (current) {
		layer.announce(current.slots['announce.saved']);
	}
	emit('recorded');
};

const press = async (right: PanelRight, option: RightOption) => {
	const current = sessionSurface.value;
	const copy = panel.value?.copy;
	if (!(current && copy)) {
		return;
	}
	const actions = props.source
		? current.actions.as(props.source)
		: current.actions;
	const asked = right.confirming;
	const pressed = current.parts.pressRight(actions, right, option);
	if (pressed.outcome === 'cancel') {
		// Opt out with the question open: it stays opted out.
		current.controller.cancelOptBackIn();
		return;
	}
	if (pressed.outcome === 'confirm' && asked) {
		// Asked again with the question open: say it again.
		layer.announce(copy.confirmTitle);
	}
	// Say "saved" once core has recorded the opt-out, never for a press it
	// refused.
	if (pressed.recorded && (await pressed.recorded)) {
		recorded();
	}
};

const confirmAllow = async () => {
	const current = sessionSurface.value;
	if (!current) {
		return;
	}
	const result = await current.controller.confirmOptBackIn(
		props.source ?? 'dialog'
	);
	if (result.ok) {
		recorded();
	}
};

const rows = computed(() => {
	const current = sessionSurface.value;
	const shown = panel.value;
	if (!(current && shown)) {
		return [];
	}
	const { copy } = shown;
	return shown.rights.map((right) => ({
		confirm: {
			allow: copy.confirmAllow,
			cancel: copy.confirmCancel,
			description: copy.confirmDescription,
			nudges: right.nudges,
			open: right.confirming,
			title: copy.confirmTitle,
		},
		copy,
		description:
			rowText(right.note) ??
			rowText(right.description) ??
			(right.selected === 'protect' ? { text: current.exercisedText } : null),
		idKey: `right-${right.key}`.replace(/[^\w-]/gu, '-'),
		key: `${right.control.id}:${right.key}`,
		right,
		// One ref per row: the rows of a multi-right control bind the same
		// control, each with its own element.
		rowRef: refs.bind(
			right.control.id,
			`${props.surface}:${props.idPrefix}:right:${right.key}`
		),
		testIds: rightsRowTestIds(props.surface, right.key),
		title: rowText(right.title) ?? { text: '' },
	}));
});
</script>

<template>
	<RightsRowView
		v-for="row in rows"
		:key="row.key"
		:id-prefix="idPrefix"
		:id-key="row.idKey"
		:test-ids="row.testIds"
		:title="row.title"
		:description="row.description"
		:locked="row.right.locked"
		:selected="row.right.selected"
		:group-label="row.right.title.text"
		:protect-label="row.copy.protect"
		:allow-label="row.copy.allow"
		:confirm="row.confirm"
		:row-ref="row.rowRef"
		:row-attrs="{ 'data-inth-control': row.right.control.id }"
		:part="part"
		@press="(option: RightOption) => press(row.right, option)"
		@confirm-cancel="sessionSurface?.controller.cancelOptBackIn()"
		@confirm-allow="confirmAllow"
	/>
</template>
