<script setup lang="ts">
/**
 * A contract-2 session's settings rows (impl/sdk.md §4.2) as the Privacy
 * Choices category group: purpose switches with their nested operation,
 * separate and step rows, then objection switches. Each row is its title,
 * its note and a switch bound to its envelope control; nested rows sit
 * under it, always visible, so the render check finds every control. Edits
 * stage in the controller's draft until Save; objection and step switches
 * press at once. Shared by the prompt's in-place options and the dialog,
 * with the shared contract-2 test ids (`session-dom-contract`).
 */
import styles from '@inth/sdk/ui/styles/components/consent-dialog';

import '@inth/sdk/ui/styles/components/consent-dialog.css';
import expandStyles from '@inth/sdk/ui/styles/components/consent-expand';

import '@inth/sdk/ui/styles/components/consent-expand.css';
import type {
	SurfaceBoundActions,
	SurfaceRowView,
} from '@inth/sdk/ui/utils/envelope-controller';
import { computed } from 'vue';

import { useSessionRefs } from '../../session-adapter';
import { useSessionSurface } from '../../session-surface';
import { slotAttrs } from '../../utils/slot-attrs';
import ChoiceSwitch from './choice-switch.vue';

defineOptions({ name: 'SessionRows' });

const props = withDefaults(
	defineProps<{
		/** The rows to render; the session's `rowViews` at the top level. */
		rows: readonly SurfaceRowView[];
		/** The bound action set the switches stage through. */
		actions: SurfaceBoundActions;
		/** Prefix for the rows' element ids, one per layer (SR-05). */
		idPrefix: string;
		/** The surface it renders on, which names the group's test id. */
		testIdPrefix: 'consent-banner' | 'consent-dialog';
		/** The group's `components` part. */
		part?: object;
		/** The parent row's id: nested rows are its group, under it. */
		nestedIn?: string;
	}>(),
	{ nestedIn: undefined, part: undefined }
);

const surface = useSessionSurface();
const refs = useSessionRefs();

/** The row title's `lang`, when it is in another language than the surface (§5.4). */
const langOf = (row: SurfaceRowView) =>
	row.lang === surface.value?.text.language ? undefined : row.lang;
const nameId = (row: SurfaceRowView) =>
	`${props.idPrefix}-row-${row.id.replace(/[^\w-]/gu, '-')}`;
const noteId = (row: SurfaceRowView) => `${nameId(row)}-note`;
const descriptionId = (row: SurfaceRowView) => `${nameId(row)}-description`;
/** `lang` for row text in another language than the surface (§5.4). */
const textLang = (lang: string | undefined) =>
	lang === undefined || lang === surface.value?.text.language
		? undefined
		: lang;
/** The row's description and note, which describe its switch. */
const describedBy = (row: SurfaceRowView) =>
	[row.description ? descriptionId(row) : '', row.note ? noteId(row) : '']
		.filter(Boolean)
		.join(' ') || undefined;
/** The surface's category group, or a row's nested group under it. */
const groupAttrs = computed(() =>
	props.nestedIn === undefined
		? {
				...slotAttrs(props.part, expandStyles.group),
				'data-testid': `${props.testIdPrefix}-category-group`,
			}
		: {
				class: expandStyles.group,
				'data-testid': `consent-widget-nested-${props.nestedIn}`,
			}
);
</script>

<template>
	<div
		v-if="nestedIn !== undefined || rows.length > 0"
		v-bind="groupAttrs"
	>
		<div
			v-for="row in rows"
			:key="row.id"
			:class="styles.category"
			:data-category="row.id"
			:data-testid="`consent-widget-accordion-item-${row.id}`"
		>
			<div :class="styles.categoryRow">
				<div :class="styles.categoryText">
					<span
						:class="styles.categoryName"
						:id="nameId(row)"
						:lang="langOf(row)"
					>
						{{ row.title }}
					</span>
					<span
						v-if="row.description"
						:class="styles.categoryDescription"
						:id="descriptionId(row)"
						:lang="textLang(row.descriptionLang)"
						:data-testid="`consent-widget-description-${row.id}`"
					>
						{{ row.description }}
					</span>
					<span
						v-if="row.note"
						:class="styles.categoryDescription"
						:id="noteId(row)"
						:lang="textLang(row.noteLang)"
						:data-testid="`consent-widget-note-${row.id}`"
					>
						{{ row.note }}
					</span>
				</div>
				<ChoiceSwitch
					:ref="refs.bind(row.id)"
					:checked="row.checked"
					:disabled="row.disabled"
					:aria-label="row.title"
					:aria-describedby="describedBy(row)"
					:data-inth-control="row.id"
					:data-testid="`consent-widget-switch-${row.id}`"
					@change="(next: boolean) => actions.toggle(row.id, next)"
				/>
			</div>
			<SessionRows
				v-if="row.children.length > 0"
				:rows="row.children"
				:actions="actions"
				:id-prefix="idPrefix"
				:test-id-prefix="testIdPrefix"
				:nested-in="row.id"
			/>
		</div>
	</div>
</template>
