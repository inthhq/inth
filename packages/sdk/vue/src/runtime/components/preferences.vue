<script setup lang="ts">
/**
 * Inline consent-management widget for settings and privacy pages, rendered
 * purely from the policies session's envelope.
 */
import type { PresentationAction } from '@inth/sdk/engine';
import accordionStyles from '@inth/sdk/ui/styles/components/accordion';

import '@inth/sdk/ui/styles/components/accordion.css';
import brandingStyles from '@inth/sdk/ui/styles/components/branding';

import '@inth/sdk/ui/styles/components/branding.css';
import buttonStyles from '@inth/sdk/ui/styles/components/button';

import '@inth/sdk/ui/styles/components/button.css';
import actionStyles from '@inth/sdk/ui/styles/components/consent-actions';

import '@inth/sdk/ui/styles/components/consent-actions.css';
import dialogStyles from '@inth/sdk/ui/styles/components/consent-dialog';

import '@inth/sdk/ui/styles/components/consent-dialog.css';
import managerStyles from '@inth/sdk/ui/styles/components/consent-widget';

import '@inth/sdk/ui/styles/components/consent-widget.css';
import { resolveActionAppearance } from '@inth/sdk/ui/theme';
import type { SurfaceRowView } from '@inth/sdk/ui/utils/envelope-controller';
import { SAVE_CONTROL } from '@inth/sdk/ui/utils/envelope-surface';
import { computed, h, mergeProps } from 'vue';
import type { VNode } from 'vue';

import { useConsentConfig } from '../composables';
import { useConsentPolicyActions } from '../composables/use-consent-policy-actions';
import { switchVariants } from '../primitives/switch-variants';
import { useSessionRefs } from '../session-adapter';
import { useSessionSurface } from '../session-surface';
import type { SessionSurface } from '../session-surface';
import { slotAttrs } from '../utils/slot-attrs';
import ConsentTag from './tag.vue';
import WidgetOptOut from './widget-opt-out.vue';

const props = withDefaults(
	defineProps<{
		/** Drop the built-in widget styling. */
		noStyle?: boolean;
	}>(),
	{
		noStyle: false,
	}
);

const config = useConsentConfig();
const session = useSessionSurface();
const refs = useSessionRefs();
const hasConsentUI = computed(
	() => session.value?.settings !== null && session.value !== null
);

const sw = switchVariants();

const { direction, shouldFillActions } = useConsentPolicyActions('preferences');
const actionGroups = computed<PresentationAction[][]>(
	() => (session.value?.settings?.actionGroups as PresentationAction[][]) ?? []
);
const primaryActions = computed<PresentationAction[]>(
	() => (session.value?.settings?.primaryActions as PresentationAction[]) ?? []
);

const labels = computed<Partial<Record<PresentationAction, string>>>(
	() => session.value?.labels ?? {}
);

const actionControl = function actionControl(action: PresentationAction) {
	const control = session.value?.settings?.controls[action];
	return control === SAVE_CONTROL ? undefined : control;
};

const SessionLinks = () =>
	session.value?.parts.links(
		{
			// React's widget lists its rights in the dialog's rows.
			classes: props.noStyle
				? undefined
				: {
						confirm: dialogStyles.confirm,
						note: dialogStyles.note,
						right: dialogStyles.right,
						textButton: dialogStyles.textButton,
					},
			components: config.value.components,
			refs,
			rights: session.value.rightEntries.map((entry) => entry.right),
			surface: session.value,
		},
		'settings'
	) ?? null;

const equalWeight = computed(() =>
	session.value?.parts.equalWeight(session.value.settings, config.value.theme)
);

const sessionStyle = (name: string | undefined) =>
	props.noStyle ? undefined : name;

const sessionSwitch = function sessionSwitch(
	current: SessionSurface,
	row: SurfaceRowView
): VNode {
	const { components } = config.value;
	return h(
		'button',
		mergeProps(slotAttrs(components?.switch?.root, sessionStyle(sw.root())), {
			'aria-checked': row.checked ? 'true' : 'false',
			'aria-label': row.title,
			'data-disabled': row.disabled ? '' : undefined,
			'data-inth-control': row.id,
			'data-size': sessionStyle('small'),
			'data-slot': 'switch',
			'data-state': row.checked ? 'checked' : 'unchecked',
			'data-testid': `consent-widget-switch-${row.id}`,
			disabled: row.disabled,
			onClick: () => current.actions.toggle(row.id, !row.checked),
			ref: refs.bind(row.id),
			role: 'switch',
			type: 'button',
		}),
		[
			h(
				'span',
				mergeProps(
					{ class: sessionStyle(sw.track()) },
					{ ...components?.switch?.track },
					{ 'data-slot': 'switch-track' }
				),
				[
					h(
						'span',
						mergeProps(
							{ class: sessionStyle(sw.thumb()) },
							{ ...components?.switch?.thumb },
							{ 'data-slot': 'switch-thumb' }
						)
					),
				]
			),
		]
	);
};

const sessionRow = function sessionRow(row: SurfaceRowView): VNode | null {
	const current = session.value;
	if (!current) {
		return null;
	}
	const { components } = config.value;
	const nested =
		row.description !== undefined ||
		row.note !== undefined ||
		row.children.length > 0;
	const textLang = (lang: string | undefined) =>
		lang === undefined || lang === current.text.language ? undefined : lang;
	return h(
		'div',
		mergeProps(
			{ ...components?.['accordion-item']?.root },
			{
				class: sessionStyle(accordionStyles.item),
				'data-disabled': row.disabled ? '' : undefined,
				'data-slot': 'preference-item-root',
				'data-state': 'closed',
				'data-testid': `consent-widget-accordion-item-${row.id}`,
				key: row.id,
			}
		),
		[
			h(
				'div',
				mergeProps(
					{ ...components?.accordion?.triggerRow },
					{ class: sessionStyle(accordionStyles.triggerRow) }
				),
				[
					h(
						'div',
						mergeProps(
							{ ...components?.accordion?.header },
							{ 'data-slot': 'preference-item-header' }
						),
						[
							h(
								'h3',
								mergeProps(
									{ ...components?.accordion?.title },
									{
										class: sessionStyle(accordionStyles.title),
										'data-slot': 'preference-item-title',
										lang:
											row.lang === current.text.language ? undefined : row.lang,
									}
								),
								row.title
							),
						]
					),
					h(
						'div',
						mergeProps(
							{ ...components?.accordion?.control },
							{
								class: sessionStyle(accordionStyles.control),
								'data-slot': 'preference-item-control',
							}
						),
						[sessionSwitch(current, row)]
					),
				]
			),
			nested
				? h(
						'div',
						{
							class: sessionStyle(accordionStyles.list),
							'data-testid': `consent-widget-nested-${row.id}`,
						},
						[
							row.description === undefined
								? null
								: h(
										'p',
										{
											'data-testid': `consent-widget-description-${row.id}`,
											lang: textLang(row.descriptionLang),
										},
										row.description
									),
							row.note === undefined
								? null
								: h(
										'p',
										{
											'data-testid': `consent-widget-note-${row.id}`,
											lang: textLang(row.noteLang),
										},
										row.note
									),
							...row.children.map(sessionRow),
						]
					)
				: null,
		]
	);
};

const SessionRows = () => session.value?.rowViews.map(sessionRow) ?? [];

const ACTION_TEST_IDS: Partial<Record<PresentationAction, string>> = {
	accept: 'consent-widget-footer-accept-all-button',
	reject: 'consent-widget-reject-button',
	save: 'consent-widget-footer-save-button',
};

const actionClass = function actionClass(): string | undefined {
	if (props.noStyle) {
		return undefined;
	}
	return buttonStyles.button;
};

const actionAppearance = function actionAppearance(action: PresentationAction) {
	const equal = equalWeight.value?.shared(action);
	if (equal) {
		return equal;
	}
	return resolveActionAppearance(
		config.value.theme,
		action,
		primaryActions.value.includes(action)
	);
};

const isSplitLayout = computed(() => actionGroups.value.length > 1);

const footerClass = computed(() =>
	props.noStyle
		? undefined
		: `${managerStyles.footer} ${actionStyles.actionRoot}`
);

const footerSubGroupClass = computed(() =>
	props.noStyle ? undefined : actionStyles.actionGroup
);

const onAction = function onAction(action: PresentationAction) {
	session.value?.actions.act(action, session.value.host);
};
</script>

<template>
	<div
		v-if="hasConsentUI && session"
		v-bind="
			slotAttrs(
				config.components?.manager?.root,
				noStyle ? undefined : managerStyles.manager
			)
		"
		:ref="refs.bind('surface')"
		:dir="session.text.dir"
		:lang="session.text.language"
		data-testid="consent-widget-root"
		:data-disable-animation="config.disableAnimation ? true : undefined"
	>
		<WidgetOptOut :no-style="noStyle" />
		<div
			v-bind="
				slotAttrs(
					config.components?.accordion?.root,
					noStyle ? undefined : accordionStyles.list
				)
			"
			data-testid="consent-widget-accordion"
		>
			<SessionRows />
		</div>
		<div
			v-bind="
				slotAttrs(
					mergeProps(
						{ ...config.components?.manager?.footer },
						{ ...config.components?.manager?.actions }
					),
					footerClass
				)
			"
			data-testid="consent-widget-footer"
			:data-direction="direction"
			:data-fill="shouldFillActions ? true : undefined"
			:data-split="isSplitLayout && !shouldFillActions ? true : undefined"
		>
			<SessionLinks />
			<div
				v-for="(group, groupIndex) in actionGroups"
				:key="`group-${group.join('-') || groupIndex}`"
				v-bind="
					slotAttrs(
						config.components?.manager?.actionGroup,
						footerSubGroupClass
					)
				"
				:class="equalWeight?.groupClass(group)"
				data-testid="consent-widget-footer-sub-group"
				:data-direction="direction"
				:data-fill="shouldFillActions ? true : undefined"
			>
				<button
					v-for="action in group"
					:key="action"
					:ref="
						actionControl(action)
							? refs.bind(actionControl(action) as string)
							: undefined
					"
					type="button"
					v-bind="
						slotAttrs(
							actionAppearance(action).variant === 'primary'
								? config.components?.button?.primary
								: config.components?.button?.secondary,
							actionClass()
						)
					"
					:data-action="action"
					:data-inth-control="actionControl(action)"
					data-early-tap="off"
					:data-mode="noStyle ? undefined : actionAppearance(action).mode"
					:data-size="noStyle ? undefined : 'small'"
					:data-testid="ACTION_TEST_IDS[action]"
					:data-variant="noStyle ? undefined : actionAppearance(action).variant"
					@click="onAction(action)"
				>
					{{ labels[action] }}
				</button>
			</div>
		</div>
		<ConsentTag :class="brandingStyles.widgetTag" />
	</div>
</template>
