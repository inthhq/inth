<script setup lang="ts">
import type { CONSENT_CATEGORY } from '@inth/sdk/consent-record';
/**
 * Inline consent-management widget for settings and privacy pages.
 *
 * Renders the shared consent-widget DOM contract (see
 * `@inth/conformance` — `DOM_CONTRACT.consentWidget` and
 * `TEST_IDS.consentWidget`): a single-open category accordion with
 * per-category switches and a policy-driven action footer. The markup,
 * class names, and ARIA attributes intentionally mirror the React and
 * Svelte `ConsentWidget` implementations so the cross-framework parity
 * runner sees identical DOM.
 */
import type { PresentationAction } from '@inth/sdk/engine';
import { vendorsListedUnder } from '@inth/sdk/engine';
import { optInConsentSurface } from '@inth/sdk/surface-actions';
import {
	resolveActionLabels,
	resolveCategoryOptOutLock,
	resolveCategoryTitle,
	resolveOptOutBlockHeading,
	resolveOptOutCopy,
	resolveOptOutReceiptSentence,
} from '@inth/sdk/surface-state';
import accordionStyles from '@inth/sdk/ui/styles/components/accordion';

import '@inth/sdk/ui/styles/components/accordion.css';
import buttonStyles from '@inth/sdk/ui/styles/components/button';

import '@inth/sdk/ui/styles/components/button.css';
import actionStyles from '@inth/sdk/ui/styles/components/consent-actions';

import '@inth/sdk/ui/styles/components/consent-actions.css';
import managerStyles from '@inth/sdk/ui/styles/components/consent-manager';

import '@inth/sdk/ui/styles/components/consent-manager.css';
import optOutConfirmationStyles from '@inth/sdk/ui/styles/components/opt-out-confirmation';

import '@inth/sdk/ui/styles/components/opt-out-confirmation.css';
import { resolveActionAppearance } from '@inth/sdk/ui/theme';
import { getTextDirection } from '@inth/sdk/ui/utils/dom';
import type { SurfaceRowView } from '@inth/sdk/ui/utils/envelope-controller';
import { SAVE_CONTROL } from '@inth/sdk/ui/utils/envelope-surface';
import { computed, h, inject, mergeProps, ref, useId } from 'vue';
import type { VNode } from 'vue';

import {
	useConsentConfig,
	useConsentInit,
	useHasConsentUi,
} from '../composables';
import { useConsentDraft } from '../composables/use-consent-draft';
import {
	useConsentKernel,
	useConsentSnapshot,
	useOptInConfirmationHost,
	useOptOut,
	useOptOutState,
} from '../composables/use-consent-kernel';
import { useConsentPolicyActions } from '../composables/use-consent-policy-actions';
import { useSurfaceTranslations } from '../composables/use-surface-translations';
import { switchVariants } from '../primitives/switch-variants';
import { useSessionRefs } from '../session-adapter';
import { useSessionSurface } from '../session-surface';
import type { SessionSurface } from '../session-surface';
import { slotAttrs } from '../utils/slot-attrs';
import { LazyOptInConfirmation } from './lazy-opt-in-confirmation';
import OptOutReceiptDetails from './opt-out-receipt-details.vue';
import { consentWidgetManagerKey } from './preferences-manager-context';
import ConsentTag from './tag.vue';
import ConsentWidgetVendorList from './vendor-list.vue';

const props = withDefaults(
	defineProps<{
		/** Hide the "Consent by" branding tag. Defaults to true. */
		hideBranding?: boolean;
		/** Drop the built-in widget styling. */
		noStyle?: boolean;
		/** Language override used for text direction. */
		language?: string;
	}>(),
	{
		hideBranding: true,
		language: undefined,
		noStyle: false,
	}
);

const init = useConsentInit();
const config = useConsentConfig();
// Contract 2: the envelope's settings layer decides the rows and actions (§4.2).
const session = useSessionSurface();
const refs = useSessionRefs();
// No resolved policy means nothing to manage: render no surface at all.
const kernelHasConsentUi = useHasConsentUi();
const hasConsentUi = computed(() =>
	session.value ? session.value.settings !== null : kernelHasConsentUi.value
);

const manager = inject(consentWidgetManagerKey, null);

const sw = switchVariants();

/**
 * One stable id per mounted widget; per-category ids append the category
 * index. React/Svelte derive these from `useId()`-style auto ids — the
 * parity normalizer masks the auto suffix on both sides.
 */
const uid = useId();

const {
	presentation: surface,
	actionGroups: policyActionGroups,
	direction,
	primaryActions: policyPrimaryActions,
	shouldFillActions,
} = useConsentPolicyActions('preferences');
const actionGroups = computed(
	() => session.value?.settings?.actionGroups ?? policyActionGroups.value
);
const primaryActions = computed(
	() => session.value?.settings?.primaryActions ?? policyPrimaryActions.value
);

const textDirection = computed(() =>
	getTextDirection(props.language ?? init.value?.translations?.language)
);

const consentTypeTranslations = computed(
	() =>
		(init.value?.translations?.translations?.consentTypes ?? {}) as Record<
			string,
			{ title?: string; description?: string }
		>
);

const consentTitle = function consentTitle(category: CONSENT_CATEGORY): string {
	return resolveCategoryTitle(
		init.value?.translations?.translations as
			| Parameters<typeof resolveCategoryTitle>[0]
			| undefined,
		category
	);
};

const consentDescription = function consentDescription(
	category: CONSENT_CATEGORY
): string {
	return consentTypeTranslations.value[category]?.description ?? '';
};

/** Draft selection, saved only when the user hits the save action. */
const {
	values: draft,
	displayedCategories: draftCategories,
	isStale,
	reset: resetDraft,
	save: saveDraft,
	setVendor,
	vendors: draftVendors,
} = manager?.draft ?? useConsentDraft();
const categories = draftCategories;

/** Vendors to list under each category; none under an `iab` policy. */
const kernel = useConsentKernel();
const snapshot = useConsentSnapshot();
const translations = useSurfaceTranslations();
const optOutState = useOptOutState();
const optOut = useOptOut();
const optInConfirmationActive = useOptInConfirmationHost();
const optOutCopy = computed(() => resolveOptOutCopy(translations.value));
const optOutHeadingId = `inth-opt-out-heading-${uid}`;
const optOutBlockHeading = computed(() =>
	resolveOptOutBlockHeading(
		translations.value,
		optOutState.value,
		surface.value.optOutLink
	)
);
const optOutReceiptSentence = computed(() =>
	resolveOptOutReceiptSentence(translations.value, optOutState.value)
);
const optOutStatusText = computed(() =>
	optOutState.value.via === 'signal'
		? optOutCopy.value.statusSignal
		: optOutCopy.value.statusRequest
);
const uiSource = manager ? 'dialog' : 'widget';
const onOptOutClick = function onOptOutClick() {
	void optOut({ uiSource });
};
const onOptInClick = function onOptInClick() {
	optInConsentSurface(kernel, { uiSource });
};
const displayedVendors = function displayedVendors(category: CONSENT_CATEGORY) {
	return vendorsListedUnder(snapshot.value, category);
};

const isGpcLocked = function isGpcLocked(category: CONSENT_CATEGORY): boolean {
	return resolveCategoryOptOutLock(snapshot.value, category) === 'gpc-active';
};

const isDisabled = function isDisabled(category: CONSENT_CATEGORY): boolean {
	return category === 'necessary' || isGpcLocked(category);
};

const restrictionReason = function restrictionReason(
	category: CONSENT_CATEGORY
): string | null {
	if (category === 'necessary') {
		return null;
	}
	const lock = resolveCategoryOptOutLock(snapshot.value, category);
	if (lock === 'gpc-active') {
		return optOutCopy.value.lockedByGpc;
	}
	if (lock === 'held-by-account') {
		return optOutCopy.value.lockedByAccount;
	}
	const decision = snapshot.value.explicitChoice?.categories[category];
	const reasons = snapshot.value.restrictions[category];
	if (
		decision?.value === true &&
		reasons?.some((reason) => reason !== 'opt-out')
	) {
		return 'Your saved choice is restricted by the current privacy settings.';
	}
	return null;
};

const restrictionId = function restrictionId(
	category: CONSENT_CATEGORY
): string {
	return `inth-restriction-${uid}-${category}`;
};

/** Single-open accordion state (opening one category closes the rest). */
const openItems = ref<Record<string, boolean>>({});

const isOpen = function isOpen(category: CONSENT_CATEGORY): boolean {
	return openItems.value[category] ?? false;
};

/**
 * Categories opened at least once. A collapsed body, with its vendor list,
 * mounts on first open and then stays, so the close transition keeps its
 * content. The React and Svelte primitives do the same.
 */
const openedItems = ref<ReadonlySet<string>>(new Set());

const hasOpened = function hasOpened(category: CONSENT_CATEGORY): boolean {
	return openedItems.value.has(category);
};

const toggleOpenItem = function toggleOpenItem(category: CONSENT_CATEGORY) {
	const nextOpen = !isOpen(category);
	openItems.value = Object.fromEntries(
		categories.value.map((current) => [
			current,
			nextOpen && current === category,
		])
	);
	if (nextOpen && !hasOpened(category)) {
		openedItems.value = new Set([...openedItems.value, category]);
	}
};

const toggleConsent = function toggleConsent(category: CONSENT_CATEGORY) {
	if (isDisabled(category)) {
		return;
	}
	draft.value = {
		...draft.value,
		[category]: !(draft.value[category] ?? false),
	};
};

const triggerId = function triggerId(index: number): string {
	return `inth-preference-item-trigger-${uid}-${index}`;
};

const contentId = function contentId(index: number): string {
	return `inth-preference-item-content-${uid}-${index}`;
};

// Contract 2: every label is the pack's; a slot it lacks renders empty
// and the controller reports it.
const labels = computed<Partial<Record<PresentationAction, string>>>(() =>
	session.value
		? session.value.labels
		: resolveActionLabels(
				init.value?.translations?.translations as
					| Parameters<typeof resolveActionLabels>[0]
					| undefined
			)
);

/** The envelope control a footer action presses; Save commits the draft and is none. */
const actionControl = function actionControl(action: PresentationAction) {
	const control = session.value?.settings?.controls[action];
	return control === SAVE_CONTROL ? undefined : control;
};

/** The envelope's links in settings (§4.2): each right separately, with its lift. */
const SessionLinks = () =>
	session.value?.parts.links(
		{
			components: config.value.components,
			refs,
			rights: snapshot.value.policyRule.rights,
			surface: session.value,
		},
		'settings'
	) ?? null;

const equalWeight = computed(() =>
	session.value?.parts.equalWeight(session.value.settings, config.value.theme)
);

const sessionStyle = (name: string | undefined) =>
	props.noStyle ? undefined : name;

/** An envelope row's switch, in the category switch's markup. */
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

/**
 * An envelope row in the category row's markup. Its note and nested
 * operation, separate and step rows sit under the switch row, always
 * visible, so the render check finds every control.
 */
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
	/** `lang` for row text in another language than the surface (§5.4). */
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

const onAction = async function onAction(action: PresentationAction) {
	if (session.value) {
		session.value.actions.act(action, session.value.host);
		return;
	}
	if (manager) {
		await manager.onAction(action);
		return;
	}
	if (action === 'accept' || action === 'reject') {
		await saveDraft({ input: action === 'accept' ? 'all' : 'none' });
	} else if (action === 'save') {
		await saveDraft();
	}
};
</script>

<template>
	<LazyOptInConfirmation
		v-if="hasConsentUi && optInConfirmationActive"
		:no-style="noStyle"
	/>
	<div
		v-if="hasConsentUi && isStale && !manager && !session"
		role="status"
	>
		Privacy choices have changed.
		<button
			type="button"
			@click="resetDraft"
		>
			Review updated choices
		</button>
	</div>
	<div
		v-if="hasConsentUi"
		v-bind="
			slotAttrs(
				config.components?.manager?.root,
				noStyle ? undefined : managerStyles.manager
			)
		"
		:ref="refs.bind('surface')"
		:dir="session ? session.text.dir : textDirection"
		:lang="session?.text.language"
		data-testid="consent-widget-root"
		:data-disable-animation="config.disableAnimation ? true : undefined"
	>
		<section
			v-if="optOutState.available"
			v-bind="
				slotAttrs(
					config.components?.manager?.optOut,
					noStyle ? undefined : managerStyles.optOut
				)
			"
			:aria-labelledby="optOutHeadingId"
			data-testid="consent-widget-opt-out"
		>
			<h3
				:id="optOutHeadingId"
				:class="noStyle ? undefined : managerStyles.optOutHeading"
				data-testid="consent-widget-opt-out-heading"
			>
				{{ optOutBlockHeading }}
			</h3>
			<template v-if="optOutState.honored">
				<p
					v-bind="
						slotAttrs(
							config.components?.manager?.optOutStatus,
							noStyle ? undefined : managerStyles.optOutStatus
						)
					"
					data-testid="consent-widget-opt-out-status"
					role="status"
				>
					{{ optOutStatusText }}
				</p>
				<p
					:class="noStyle ? undefined : optOutConfirmationStyles.description"
					data-testid="consent-widget-opt-out-description"
				>
					{{ optOutReceiptSentence }}
				</p>
				<OptOutReceiptDetails
					:no-style="noStyle"
					recorded-at-test-id="consent-widget-opt-out-recorded-at"
					reference-test-id="consent-widget-opt-out-reference"
					test-id="consent-widget-opt-out-receipt"
				/>
				<button
					v-if="optOutState.lock !== 'gpc-active'"
					type="button"
					:class="noStyle ? undefined : managerStyles.optInLink"
					data-testid="consent-widget-opt-in-link"
					@click="onOptInClick"
				>
					{{ optOutCopy.optInLink }}
				</button>
			</template>
			<template v-else>
				<p
					:class="noStyle ? undefined : managerStyles.optOutDescription"
					data-testid="consent-widget-opt-out-description"
				>
					{{ optOutCopy.notOptedOut }}
				</p>
				<div :class="noStyle ? undefined : managerStyles.optOutActions">
					<button
						type="button"
						:data-mode="noStyle ? undefined : 'filled'"
						:data-size="noStyle ? undefined : 'small'"
						:data-variant="noStyle ? undefined : 'primary'"
						v-bind="
							slotAttrs(
								config.components?.button?.primary,
								noStyle ? undefined : buttonStyles.button
							)
						"
						data-testid="consent-widget-opt-out-button"
						@click="onOptOutClick"
					>
						{{ optOutCopy.action }}
					</button>
				</div>
			</template>
		</section>
		<p
			v-else-if="optOutState.honored"
			v-bind="
				slotAttrs(
					config.components?.manager?.optOutStatus,
					noStyle ? undefined : managerStyles.optOutStatus
				)
			"
			data-testid="consent-widget-opt-out-status"
			role="status"
		>
			{{ optOutStatusText }}
		</p>
		<div
			v-bind="
				slotAttrs(
					config.components?.accordion?.root,
					noStyle ? undefined : accordionStyles.list
				)
			"
			data-testid="consent-widget-accordion"
		>
			<SessionRows v-if="session" />
			<div
				v-for="(category, index) in session ? [] : categories"
				:key="category"
				v-bind="config.components?.['accordion-item']?.root"
				:class="noStyle ? undefined : accordionStyles.item"
				data-slot="preference-item-root"
				:data-state="isOpen(category) ? 'open' : 'closed'"
				:data-testid="`consent-widget-accordion-item-${category}`"
			>
				<div
					v-bind="config.components?.accordion?.triggerRow"
					:class="noStyle ? undefined : accordionStyles.triggerRow"
				>
					<button
						:id="triggerId(index)"
						type="button"
						:aria-controls="contentId(index)"
						:aria-expanded="isOpen(category) ? 'true' : 'false'"
						v-bind="config.components?.['accordion-item']?.trigger"
						:class="noStyle ? undefined : accordionStyles.trigger"
						data-slot="preference-item-trigger"
						:data-state="isOpen(category) ? 'open' : 'closed'"
						:data-testid="`consent-widget-accordion-trigger-${category}`"
						@click="toggleOpenItem(category)"
					>
						<div
							v-bind="config.components?.accordion?.arrow"
							:class="noStyle ? undefined : accordionStyles.arrow"
							data-slot="preference-item-leading"
							:data-testid="`consent-widget-accordion-arrow-${category}`"
						>
							<svg
								fill="none"
								height="16"
								width="16"
								stroke="currentColor"
								stroke-linecap="round"
								stroke-linejoin="round"
								stroke-width="2"
								viewBox="0 0 24 24"
								aria-hidden="true"
							>
								<path :d="isOpen(category) ? 'M5 12h14' : 'M5 12h14M12 5v14'" />
							</svg>
						</div>
						<div
							v-bind="config.components?.accordion?.header"
							data-slot="preference-item-header"
						>
							<h3
								v-bind="config.components?.accordion?.title"
								:class="noStyle ? undefined : accordionStyles.title"
								data-slot="preference-item-title"
							>
								{{ consentTitle(category) }}
							</h3>
						</div>
					</button>
					<div
						v-bind="config.components?.accordion?.control"
						:class="noStyle ? undefined : accordionStyles.control"
						data-slot="preference-item-control"
					>
						<button
							type="button"
							role="switch"
							:aria-checked="draft[category] ? 'true' : 'false'"
							:aria-describedby="
								restrictionReason(category)
									? restrictionId(category)
									: undefined
							"
							:aria-label="consentTitle(category)"
							v-bind="
								slotAttrs(
									config.components?.switch?.root,
									noStyle ? undefined : sw.root()
								)
							"
							:data-disabled="isDisabled(category) ? '' : undefined"
							:data-size="noStyle ? undefined : 'small'"
							data-slot="switch"
							:data-state="draft[category] ? 'checked' : 'unchecked'"
							:data-testid="`consent-widget-switch-${category}`"
							:disabled="isDisabled(category)"
							@click="toggleConsent(category)"
						>
							<span
								:class="noStyle ? undefined : sw.track()"
								v-bind="config.components?.switch?.track"
								data-slot="switch-track"
							>
								<span
									:class="noStyle ? undefined : sw.thumb()"
									v-bind="config.components?.switch?.thumb"
									data-slot="switch-thumb"
								/>
							</span>
						</button>
					</div>
				</div>
				<output
					v-if="restrictionReason(category)"
					:id="restrictionId(category)"
					:class="noStyle ? undefined : accordionStyles.restriction"
					:data-testid="`consent-widget-restriction-${category}`"
				>
					{{ restrictionReason(category) }}
				</output>
				<div
					v-bind="config.components?.['accordion-item']?.content"
					:id="contentId(index)"
					:aria-hidden="isOpen(category) ? 'false' : 'true'"
					:aria-labelledby="triggerId(index)"
					:class="noStyle ? undefined : accordionStyles.content"
					data-slot="preference-item-content"
					:data-state="isOpen(category) ? 'open' : 'closed'"
					:data-testid="`consent-widget-accordion-content-${category}`"
					:inert="!isOpen(category)"
				>
					<div
						:class="noStyle ? undefined : accordionStyles.contentViewport"
						v-bind="config.components?.accordion?.contentViewport"
						data-slot="preference-item-content-viewport"
					>
						<div
							:class="noStyle ? undefined : accordionStyles.contentInner"
							v-bind="config.components?.accordion?.contentInner"
							data-slot="preference-item-content-inner"
						>
							<template v-if="hasOpened(category)">
								{{ consentDescription(category) }}
								<ConsentWidgetVendorList
									v-if="displayedVendors(category).length > 0"
									:category="category"
									:category-on="draft[category] === true"
									:granted="draftVendors"
									:hide-hint="isGpcLocked(category)"
									:no-style="noStyle"
									:vendors="displayedVendors(category)"
									@toggle="setVendor"
								/>
							</template>
						</div>
					</div>
				</div>
			</div>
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
			<SessionLinks v-if="session" />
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
					:disabled="isStale && !session"
					:data-action="action"
					:data-inth-control="actionControl(action)"
					:data-early-tap="session ? 'off' : undefined"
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
		<ConsentTag
			v-if="!hideBranding"
			surface="widget"
		/>
	</div>
</template>
