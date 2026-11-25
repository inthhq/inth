<script setup lang="ts" generic="T extends string">
import actionStyles from '@inth/sdk/ui/styles/components/consent-actions';

import '@inth/sdk/ui/styles/components/consent-actions.css';
import type { ButtonSize } from '@inth/sdk/ui/styles/primitives';
import { resolveActionAppearance } from '@inth/sdk/ui/theme';
import type { ConsentActionKey } from '@inth/sdk/ui/theme';
import { SAVE_CONTROL } from '@inth/sdk/ui/utils/envelope-surface';
import { computed } from 'vue';

import { useConsentConfig } from '../composables/config';
import type { EqualWeight } from '../session-parts';
import { slotAttrs } from '../utils/slot-attrs';
import ConsentButton from './button.vue';

type ConsentActionsDirection = 'row' | 'column';
type ConsentActionsProfile = 'compact' | 'balanced' | 'strict';
type ActionGroup = T | T[];

const props = withDefaults(
	defineProps<{
		actions?: T[];
		actionGroups?: T[][];
		layout?: ActionGroup[];
		direction?: ConsentActionsDirection;
		uiProfile?: ConsentActionsProfile;
		primaryActions?: T[];
		labels?: Partial<Record<T, string>>;
		testIds?: Partial<Record<T, string>>;
		/**
		 * The surface's `components` parts for the root and each group. A
		 * part with `noStyle: true` drops that element's stock classes.
		 */
		rootAttrs?: object;
		groupAttrs?: object;
		/**
		 * Test id for the action root. A surface whose footer *is* the
		 * action root — every Inth consent surface — names it after the
		 * footer, so the slot means the same element it does in React.
		 * `null` renders none, which is what the IAB dialog footer needs:
		 * React's and Svelte's carry no test id.
		 */
		rootTestId?: string | null;
		/** Test id for each action group. */
		groupTestId?: string;
		/** Extra classes for the action root, e.g. the surface's footer. */
		rootClass?: string;
		size?: ButtonSize;
		disabled?: boolean;
		disabledActions?: T[];
		primaryMode?: 'stroke' | 'filled';
		secondaryMode?: 'stroke' | 'filled';
		fill?: boolean;
		buttonSize?: 'small' | 'medium';
		/** Contract 2: the envelope control each action presses, stamped as `data-inth-control`. */
		controls?: Partial<Record<T, string>>;
		/** Contract 2: a template ref that binds a control for the render check. */
		bind?: (control: string) => ((element: unknown) => void) | undefined;
		/** Contract 2: one look and one size for a `weight: 'equal'` group (§4.6). */
		equalWeight?: EqualWeight;
	}>(),
	{
		direction: 'row',
		rootTestId: 'consent-actions',
		size: 'small',
		uiProfile: 'compact',
	}
);

const emit = defineEmits<{
	action: [action: T];
}>();

const actionGroups = computed<T[][]>(() => {
	if (props.actionGroups && props.actionGroups.length > 0) {
		return props.actionGroups;
	}
	if (props.layout && props.layout.length > 0) {
		return props.layout.map((group) =>
			Array.isArray(group) ? group : [group]
		);
	}
	if (props.actions && props.actions.length > 0) {
		return [props.actions];
	}
	return [];
});

const resolvedDirection = computed<ConsentActionsDirection>(() =>
	props.direction === 'column' ? 'column' : 'row'
);

const isSplitLayout = computed(() => actionGroups.value.length > 1);

const shouldFill = computed(() => {
	if (typeof props.fill === 'boolean') {
		return props.fill;
	}
	const groups = actionGroups.value;
	const actionCount = new Set(groups.flat()).size;
	const isColumn = resolvedDirection.value === 'column';

	if (props.uiProfile === 'strict') {
		return true;
	}
	if (props.uiProfile === 'balanced' && actionCount <= 2) {
		return true;
	}
	if (
		props.uiProfile === 'balanced' &&
		actionCount === 3 &&
		(isSplitLayout.value || isColumn)
	) {
		return true;
	}
	return false;
});

const isPrimary = function isPrimary(action: T) {
	return props.primaryActions?.includes(action) ?? false;
};

const actionLabel = function actionLabel(action: T) {
	return props.labels?.[action] ?? String(action);
};

const actionTestId = function actionTestId(action: T) {
	// A surface that names its test-ids gets exactly those: an action it
	// leaves out emits none, which is how the IAB footers match React's
	// unlabelled buttons. Only a surface that names none at all falls back.
	if (props.testIds) {
		return props.testIds[action];
	}
	return `consent-actions-${action}-button`;
};

/** Save commits the draft; it is no envelope control of its own. */
const actionControl = function actionControl(action: T) {
	const control = props.controls?.[action];
	return control === SAVE_CONTROL ? undefined : control;
};

const config = useConsentConfig();

/**
 * A surface that sets `primaryMode` or `secondaryMode`, as the IAB ones
 * do, picks the mode itself. Otherwise the theme's `consentActions` style
 * the buttons, as in the other SDKs.
 */
const appearance = function appearance(action: T) {
	const primary = isPrimary(action);
	if (props.primaryMode || props.secondaryMode) {
		return {
			mode: (primary ? props.primaryMode : props.secondaryMode) ?? 'stroke',
			variant: primary ? ('primary' as const) : ('neutral' as const),
		};
	}
	return resolveActionAppearance(
		config.value.theme,
		action as ConsentActionKey,
		primary
	);
};
</script>

<template>
	<div
		v-bind="slotAttrs(rootAttrs, [actionStyles.actionRoot, rootClass])"
		:data-testid="rootTestId ?? undefined"
		:data-direction="resolvedDirection"
		:data-fill="shouldFill ? true : undefined"
		:data-split="isSplitLayout && !shouldFill ? true : undefined"
	>
		<!-- Controls that precede the action groups, such as a notice's rights. -->
		<slot name="leading" />
		<div
			v-for="(group, groupIndex) in actionGroups"
			:key="`group-${group.join('-') || groupIndex}`"
			v-bind="slotAttrs(groupAttrs, actionStyles.actionGroup)"
			:class="equalWeight?.groupClass(group)"
			:data-testid="groupTestId"
			:data-direction="resolvedDirection"
			:data-fill="shouldFill ? true : undefined"
		>
			<ConsentButton
				v-for="action in group"
				:key="action"
				:ref="
					actionControl(action)
						? bind?.(actionControl(action) as string)
						: undefined
				"
				v-bind="equalWeight?.shared(action) ?? appearance(action)"
				:data-inth-control="actionControl(action)"
				:data-early-tap="controls ? 'off' : undefined"
				:size="buttonSize ?? size"
				:disabled="disabled || disabledActions?.includes(action)"
				:data-action="action"
				:data-testid="actionTestId(action)"
				@click="emit('action', action)"
			>
				{{ actionLabel(action) }}
			</ConsentButton>
		</div>
	</div>
</template>
