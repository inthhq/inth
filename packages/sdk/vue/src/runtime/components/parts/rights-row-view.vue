<script setup lang="ts">
/**
 * The rights row's markup (LAW-01, RIGHT-01..06): the title, a segmented
 * control of Opt out and Allow, and the confirmation that opting back in
 * needs, in place. Contract 1 feeds it from the kernel (`rights-row.vue`);
 * contract 2 from the envelope (`envelopePanel`), so both draw the same
 * DOM.
 */
import type { RightOption } from '@inth/sdk/engine';
import {
	revealInScrollBody,
	scheduleReveal,
} from '@inth/sdk/ui/primitives/surface';
import styles from '@inth/sdk/ui/styles/components/consent-dialog';

import '@inth/sdk/ui/styles/components/consent-expand.css';
import expandStyles from '@inth/sdk/ui/styles/components/consent-expand';

import '@inth/sdk/ui/styles/components/consent-dialog.css';
import { computed, ref, watch } from 'vue';

import type { SessionRef } from '../../session-surface';
import { slotAttrs } from '../../utils/slot-attrs';
import type {
	ControlAttrs,
	RightsRowConfirm,
	RightsRowTestIds,
	RowText,
} from './category-group.model';
import ChoiceButton from './choice-button.vue';
import { useSurfaceSession } from './use-surface-session';

const OPTIONS: readonly RightOption[] = ['protect', 'allow'];

const props = defineProps<{
	/** Prefix for the row's element ids, one per layer (SR-05). */
	idPrefix: string;
	/** The right's key in element ids: `sale` for contract 1's row. */
	idKey: string;
	testIds: RightsRowTestIds;
	title: RowText;
	/** Under the title, or in the note box while locked. */
	description?: RowText | null;
	/** Only the selected option can be chosen (GPC-03). */
	locked: boolean;
	selected: RightOption;
	/** The options group's accessible name. */
	groupLabel: string;
	protectLabel: string;
	allowLabel: string;
	confirm: RightsRowConfirm;
	/** Contract 2: binds the row to the right's control for the render check. */
	rowRef?: SessionRef;
	rowAttrs?: ControlAttrs;
	/** The `components` part that styles the row. */
	part?: object;
}>();

const emit = defineEmits<{
	press: [option: RightOption];
	'confirm-cancel': [];
	'confirm-allow': [];
}>();

const { session } = useSurfaceSession();
const confirmRef = ref<HTMLElement | null>(null);
const cancelRef = ref<InstanceType<typeof ChoiceButton> | null>(null);
const allowRef = ref<HTMLButtonElement | null>(null);
const open = computed(() => props.confirm.open);
const nudges = computed(() => props.confirm.nudges);

const focusCancel = () =>
	cancelRef.value?.element?.focus({ preventScroll: true });

// Focus follows the confirmation: Cancel when it opens (RIGHT-06), the
// invoking Allow when it closes from inside it.
watch(
	open,
	(now, was, onCleanup) => {
		const confirm = confirmRef.value;
		if (now && !was) {
			focusCancel();
			// Bring the question into view in the scroll body only, once it
			// has started to open, unless the surface moved on (RIGHT-07,
			// LAY-05, PERM-16).
			const { token } = session.getState();
			onCleanup(
				scheduleReveal(
					() => {
						if (confirm) {
							revealInScrollBody(confirm);
						}
					},
					{ isCurrent: () => session.isCurrent(token) }
				)
			);
		} else if (
			!now &&
			was &&
			confirm &&
			(confirm.contains(document.activeElement) ||
				document.activeElement === document.body)
		) {
			allowRef.value?.focus({ preventScroll: true });
		}
	},
	{ flush: 'post' }
);

// Replay the shake on every nudge; the red ring stays until it closes.
watch(
	nudges,
	(count) => {
		const confirm = confirmRef.value;
		if (!confirm || count === 0) {
			return;
		}
		confirm.dataset.nudged = 'false';
		void confirm.offsetWidth;
		confirm.dataset.nudged = 'true';
		focusCancel();
	},
	{ flush: 'post' }
);

const ids = computed(() => ({
	cancel: `${props.idPrefix}-${props.idKey}-confirm-cancel`,
	confirmDescription: `${props.idPrefix}-${props.idKey}-confirm-description`,
	confirmTitle: `${props.idPrefix}-${props.idKey}-confirm-title`,
	description: `${props.idPrefix}-${props.idKey}-description`,
	panel: `${props.idPrefix}-${props.idKey}-confirm`,
	title: `${props.idPrefix}-${props.idKey}-title`,
}));
const hasConfirmDescription = computed(
	() =>
		props.confirm.description !== undefined && props.confirm.description !== ''
);
const setAllowRef = (option: RightOption) =>
	option === 'allow'
		? (element: unknown) => {
				allowRef.value = element as HTMLButtonElement | null;
			}
		: undefined;
</script>

<template>
	<section
		:ref="rowRef"
		v-bind="{ ...slotAttrs(part, styles.right), ...rowAttrs }"
		:aria-labelledby="ids.title"
		:data-testid="testIds.row"
	>
		<div>
			<h3
				:class="styles.rightTitle"
				:id="ids.title"
				:lang="title.lang"
				:dir="title.dir"
			>
				{{ title.text }}
			</h3>
			<p
				v-if="!locked && description"
				:class="styles.rightDescription"
				:id="ids.description"
				:lang="description.lang"
				:dir="description.dir"
			>
				{{ description.text }}
			</p>
		</div>
		<div
			v-if="locked && description"
			:class="styles.note"
			:id="ids.description"
			:lang="description.lang"
			:dir="description.dir"
		>
			<span>{{ description.text }}</span>
		</div>
		<!-- Pressed buttons in a group, never radios (RIGHT-01); a fieldset would bring its own border and legend. -->
		<div
			:class="styles.segmented"
			role="group"
			:aria-label="groupLabel"
			:aria-describedby="description ? ids.description : undefined"
			:data-selected="selected === 'protect' ? '0' : '1'"
		>
			<span
				:class="styles.segmentedThumb"
				aria-hidden="true"
			/>
			<button
				v-for="option in OPTIONS"
				:key="option"
				:ref="setAllowRef(option)"
				type="button"
				:class="styles.segmentedOption"
				:aria-pressed="selected === option"
				:aria-disabled="locked && selected !== option ? true : undefined"
				:data-right-option="option"
				:data-testid="testIds[option]"
				@click="emit('press', option)"
			>
				<span
					:class="styles.segmentedCheck"
					aria-hidden="true"
				>
					<svg
						width="13"
						height="13"
						viewBox="0 0 24 24"
						fill="none"
						stroke="currentColor"
						stroke-width="2.5"
						stroke-linecap="round"
						stroke-linejoin="round"
						aria-hidden="true"
					>
						<path d="M20 6 9 17l-5-5" />
					</svg>
				</span>
				{{ option === 'protect' ? protectLabel : allowLabel }}
			</button>
		</div>
		<div
			:class="[expandStyles.panel, styles.bleed]"
			:id="ids.panel"
			:data-open="open"
			:inert="!open || undefined"
		>
			<div :class="expandStyles.inner">
				<!-- A labelled group, as the dialog's confirmation is; a fieldset would bring its own border and legend. -->
				<div
					ref="confirmRef"
					:class="styles.confirm"
					role="group"
					:aria-labelledby="ids.confirmTitle"
					:aria-describedby="
						hasConfirmDescription ? ids.confirmDescription : undefined
					"
					:data-nudged="nudges > 0"
					:data-testid="testIds.confirm"
				>
					<p
						:class="styles.confirmTitle"
						:id="ids.confirmTitle"
					>
						{{ confirm.title }}
					</p>
					<p
						v-if="hasConfirmDescription"
						:class="styles.confirmDescription"
						:id="ids.confirmDescription"
					>
						{{ confirm.description }}
					</p>
					<div :class="styles.confirmActions">
						<ChoiceButton
							ref="cancelRef"
							variant="neutral"
							mode="stroke"
							:id="ids.cancel"
							:data-testid="testIds.confirmCancel"
							@click="emit('confirm-cancel')"
						>
							{{ confirm.cancel }}
						</ChoiceButton>
						<ChoiceButton
							variant="neutral"
							mode="stroke"
							:data-testid="testIds.confirmAllow"
							@click="emit('confirm-allow')"
						>
							{{ confirm.allow }}
						</ChoiceButton>
					</div>
				</div>
			</div>
		</div>
	</section>
</template>
