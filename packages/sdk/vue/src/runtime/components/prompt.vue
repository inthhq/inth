<script setup lang="ts">
import type {
	PresentationAction,
	PromptPosition,
	PromptVariant,
} from '@inth/sdk/engine';
import { SURFACE_ROOT_ATTRIBUTE } from '@inth/sdk/runtime/page-globals';
import { replayEarlyConsentTaps } from '@inth/sdk/surface-actions';
import {
	resolveActionLabels,
	resolvePreferenceControlLabels,
	resolvePromptCopy,
} from '@inth/sdk/surface-state';

import '@inth/sdk/ui/styles/components/consent-banner.css';
import bannerStyles from '@inth/sdk/ui/styles/components/consent-banner';
import { getTextDirection } from '@inth/sdk/ui/utils';
import { replayEarlyTaps } from '@inth/sdk/ui/utils/envelope-early-taps';
import {
	computed,
	mergeProps,
	onBeforeUnmount,
	onMounted,
	ref,
	Teleport,
	Transition,
} from 'vue';

import {
	useConsentActiveUI,
	useConsentConfig,
	useConsentInit,
	useConsentSave,
	useConsentKernel,
	useConsentKernelContext,
	useConsentSnapshot,
	useHasConsentUi,
} from '../composables';
import { useConsentPolicyActions } from '../composables/use-consent-policy-actions';
import { useConsentScrollLock } from '../composables/use-consent-scroll-lock';
import { useLateEntry } from '../composables/use-late-entry';
import { useMounted } from '../composables/use-mounted';
import { useSurfaceTranslations } from '../composables/use-surface-translations';
import type { RuntimeConsentConfig } from '../kernel';
import { useFocusTrap } from '../primitives/use-focus-trap';
import { useSessionRefs } from '../session-adapter';
import { useSessionSurface } from '../session-surface';
import { slotAttrs } from '../utils/slot-attrs';
import ConsentActions from './actions.vue';
import DescriptionContent from './description-content.vue';
import EarlyTapScript from './early-tap-script';
import ConsentSwitch from './switch.vue';
import ConsentTag from './tag.vue';

/**
 * Local overrides for the surface shape. Each one beats the host
 * `presentation.prompt` value; leave them unset to follow the policy
 * defaults (every prompt renders as a floating card unless the host
 * chooses otherwise).
 * `blocking` defaults to `undefined` on purpose: Vue would otherwise cast
 * an absent boolean prop to `false` and override the host value.
 */
const props = withDefaults(
	defineProps<{
		/** Surface shape: `floating`, `bar`, `widget` or `wall`. */
		variant?: PromptVariant;
		/** Position, validated against the resolved variant. */
		position?: PromptPosition;
		/** Backdrop, scroll lock, focus trap and no outside dismissal. */
		blocking?: boolean;
		/** Skip the enter and exit animations. Defaults to the config's. */
		disableAnimation?: boolean;
	}>(),
	{
		blocking: undefined,
		disableAnimation: undefined,
		position: undefined,
		variant: undefined,
	}
);

const mounted = useMounted();
const activeUI = useConsentActiveUI();
const config = useConsentConfig();
const init = useConsentInit();
const textDirection = computed(() =>
	getTextDirection(init.value?.translations?.language)
);
const save = useConsentSave();
const kernel = useConsentKernel();
const snapshot = useConsentSnapshot();

const transitionStyles = bannerStyles as Record<string, string>;
// Contract 2: the envelope decides the actions, copy and container (§4.2).
const session = useSessionSurface();
const refs = useSessionRefs();

// A tap on the server-rendered banner before this component hydrated is
// held by the inline script. From here the banner's own handlers work: stop
// the script and record the tap once the runtime has started. The runtime
// is read when asked: under the deferred context it attaches later.
const context = useConsentKernelContext();
// The plugin provides the runtime config, which carries the CSP nonce.
const nonce = computed(() => (config.value as RuntimeConsentConfig).nonce);
let stopEarlyTaps: (() => void) | undefined;
onMounted(() => {
	// Under a session a tap replays only on the banner of the envelope it was made on (§2.5 rule 2).
	stopEarlyTaps = session.value
		? replayEarlyTaps(session.value.controller, session.value.host)
		: replayEarlyConsentTaps(kernel, {
				started: () => context.runtime?.started ?? false,
			});
});
onBeforeUnmount(() => stopEarlyTaps?.());

const {
	presentation: surface,
	actionGroups: policyActionGroups,
	blocking,
	direction,
	position,
	primaryActions: policyPrimaryActions,
	shouldFillActions,
	preferenceControls,
	variant,
} = useConsentPolicyActions('prompt', () => ({
	...session.value?.layout,
	...(session.value ? { blocking: session.value.blocking } : undefined),
	...Object.fromEntries(
		Object.entries({
			blocking: props.blocking,
			position: props.position,
			variant: props.variant,
		}).filter(([, value]) => value !== undefined)
	),
}));

// No footer while the banner is not open.
const sessionActions = computed(() =>
	session.value
		? (session.value.banner?.footer ?? { actionGroups: [], primaryActions: [] })
		: null
);
const equalWeight = computed(() =>
	session.value?.parts.equalWeight(
		session.value.banner?.footer,
		config.value.theme
	)
);
const actionGroups = computed(
	() => sessionActions.value?.actionGroups ?? policyActionGroups.value
);
const primaryActions = computed(
	() => sessionActions.value?.primaryActions ?? policyPrimaryActions.value
);
const translations = useSurfaceTranslations();
// The banner's own view: delivery that ends the first layer does not change it.
const promptKind = computed(
	() =>
		(session.value?.banner?.view.envelope ?? session.value?.envelope)
			?.firstLayer ?? snapshot.value.policyRule.prompt
);

const hasConsentUi = useHasConsentUi();
const isOpen = computed(() => {
	if (session.value) {
		return session.value.banner !== null && activeUI.value !== 'manager';
	}
	if (!hasConsentUi.value) {
		return false;
	}
	const { model } = snapshot.value.policyRule;
	const models = config.value.bannerModels ?? config.value.models;
	const matchesModel =
		!models?.length ||
		(model !== undefined && model !== 'none' && models.includes(model));
	return (
		activeUI.value === 'banner' &&
		matchesModel &&
		!snapshot.value.policyPending &&
		snapshot.value.promptRequirement.kind !== 'none'
	);
});

const disableAnimation = computed(() =>
	Boolean(props.disableAnimation ?? config.value.disableAnimation)
);

const scrollLock = computed(() => surface.value.scrollLock);
// A banner that opens after the page painted fades in.
const lateEntry = useLateEntry(isOpen);
const entryAttribute = computed(() =>
	lateEntry.value && !disableAnimation.value ? 'late' : undefined
);
useConsentScrollLock(computed(() => isOpen.value && scrollLock.value));

const shouldTrapFocus = computed(() =>
	Boolean(isOpen.value && surface.value.trapFocus)
);
const card = ref<HTMLElement | null>(null);
useFocusTrap(card, () => shouldTrapFocus.value);

const promptCopy = computed(() =>
	resolvePromptCopy(translations.value, promptKind.value)
);
const bannerTitle = computed(
	() => session.value?.title ?? promptCopy.value.title
);
const sessionDescription = computed(
	() => session.value?.description ?? promptCopy.value.description
);

/** `lang` and `dir` for first-layer text kept in another language (§5.4). */
const bannerTextAttrs = function bannerTextAttrs(which: 'title' | 'body'): {
	dir?: 'ltr' | 'rtl';
	lang?: string;
} {
	const shown = session.value?.banner?.[which];
	return shown && shown.lang !== session.value?.text.language
		? { dir: getTextDirection(shown.lang), lang: shown.lang }
		: {};
};

/** The first layer's notice text is what delivers its notice (§4.6). */
const descriptionAttrs = computed(() =>
	session.value?.banner?.body
		? {
				...bannerTextAttrs('body'),
				'data-inth-carrier': 'firstLayer',
			}
		: bannerTextAttrs('body')
);

const labels = computed(() => ({
	...resolveActionLabels(translations.value),
	...session.value?.labels,
}));

const rightLabels = computed(() =>
	resolvePreferenceControlLabels(translations.value)
);

const onRight = function onRight() {
	activeUI.value = 'manager';
};

/** The envelope's first-layer links (§4.2), in the right-link markup. */
const SessionLinks = () =>
	session.value?.parts.links(
		{
			Switch: ConsentSwitch,
			components: config.value.components,
			refs,
			rights: snapshot.value.policyRule.rights,
			surface: session.value,
		},
		'first'
	) ?? null;

const actionTestIds = {
	accept: 'consent-banner-accept-button',
	customize: 'consent-banner-customize-button',
	dismiss: 'consent-banner-dismiss-button',
	reject: 'consent-banner-reject-button',
} as const;

const onAction = function onAction(action: PresentationAction) {
	if (session.value) {
		session.value.banner?.actions.act(action, session.value.host);
		return;
	}
	if (action === 'dismiss') {
		void kernel.commands.dismissNotice();
		return;
	}
	if (action === 'customize') {
		activeUI.value = 'manager';
		return;
	}
	if (action === 'accept') {
		save('all');
		return;
	}
	if (action === 'reject') {
		save('none');
	}
};
</script>

<template>
	<Teleport
		to="body"
		:disabled="!mounted"
	>
		<EarlyTapScript
			v-if="isOpen"
			:nonce="nonce"
		/>
		<Transition
			:css="!disableAnimation"
			:enter-from-class="''"
			:enter-active-class="transitionStyles.overlayVisible"
			:enter-to-class="transitionStyles.overlayVisible"
			:leave-from-class="transitionStyles.overlayVisible"
			:leave-active-class="transitionStyles.overlayHidden"
			:leave-to-class="transitionStyles.overlayHidden"
		>
			<div
				v-if="isOpen && scrollLock"
				v-bind="
					slotAttrs(config.components?.banner?.overlay, [
						bannerStyles.overlay,
						disableAnimation ? undefined : bannerStyles.overlayVisible,
						disableAnimation ? undefined : bannerStyles.overlayEntering,
					])
				"
				aria-hidden="true"
				:data-entry="entryAttribute"
				data-testid="consent-banner-overlay"
			/>
		</Transition>
		<Transition
			:css="!disableAnimation"
			:enter-from-class="''"
			:enter-active-class="transitionStyles.bannerVisible"
			:enter-to-class="transitionStyles.bannerVisible"
			:leave-from-class="transitionStyles.bannerVisible"
			:leave-active-class="transitionStyles.bannerHidden"
			:leave-to-class="transitionStyles.bannerHidden"
		>
			<div
				v-if="isOpen"
				:ref="refs.bind('surface')"
				v-bind="
					slotAttrs(config.components?.banner?.root, [
						bannerStyles.root,
						bannerStyles.bannerVisible,
						disableAnimation ? undefined : bannerStyles.bannerEntering,
					])
				"
				data-testid="consent-banner-root"
				:[SURFACE_ROOT_ATTRIBUTE]="'banner'"
				:data-entry="entryAttribute"
				:data-variant="variant"
				:data-position="position"
				:data-blocking="blocking ? 'true' : undefined"
				:data-container="session?.container ?? undefined"
				:data-prompt="
					session?.banner?.view.envelope.hash ?? snapshot.policyRule.prompt
				"
				:data-model="snapshot.policyRule.model"
				:dir="textDirection"
			>
				<div
					v-bind="config.components?.banner?.cardShell"
					:class="bannerStyles.cardShell"
				>
					<ConsentTag
						v-if="!(config.bannerHideBranding ?? config.hideBranding)"
						surface="banner"
					/>
					<div
						ref="card"
						v-bind="
							slotAttrs(config.components?.banner?.card, bannerStyles.card)
						"
						data-testid="consent-banner-card"
						:role="blocking ? 'dialog' : 'region'"
						:aria-modal="blocking ? 'true' : undefined"
						:aria-label="bannerTitle"
						tabindex="-1"
					>
						<div
							v-bind="
								slotAttrs(
									config.components?.banner?.header,
									bannerStyles.header
								)
							"
							data-testid="consent-banner-header"
						>
							<h2
								v-bind="
									slotAttrs(
										config.components?.banner?.title,
										bannerStyles.title
									)
								"
								data-testid="consent-banner-title"
								:lang="bannerTextAttrs('title').lang"
								:dir="bannerTextAttrs('title').dir"
							>
								{{ bannerTitle }}
							</h2>
							<DescriptionContent
								:ref="
									session?.banner?.body ? refs.carrier('firstLayer') : undefined
								"
								v-bind="descriptionAttrs"
								context="banner"
								:description-class="bannerStyles.description"
							>
								<template
									v-if="session"
									#default
								>
									{{ sessionDescription }}
								</template>
							</DescriptionContent>
						</div>
						<ConsentActions
							data-testid="consent-banner-footer"
							:root-class="bannerStyles.footer"
							button-size="small"
							group-test-id="consent-banner-footer-sub-group"
							:action-groups="actionGroups"
							:direction="direction"
							:ui-profile="surface?.uiProfile"
							:primary-actions="primaryActions"
							:fill="shouldFillActions"
							:labels="labels"
							:test-ids="actionTestIds"
							:controls="session?.banner?.footer.controls"
							:bind="refs.bind"
							:equal-weight="equalWeight"
							:root-attrs="
								mergeProps(
									{ ...config.components?.banner?.footer },
									{ ...config.components?.banner?.actions }
								)
							"
							:group-attrs="{
								...config.components?.banner?.actionGroup,
							}"
							@action="onAction"
						>
							<template #leading>
								<SessionLinks v-if="session" />
								<div
									v-else-if="preferenceControls.length > 0"
									v-bind="
										slotAttrs(
											config.components?.banner?.rights,
											bannerStyles.rights
										)
									"
									data-testid="consent-banner-rights"
								>
									<button
										v-for="right in preferenceControls"
										:key="right"
										v-bind="
											slotAttrs(
												config.components?.banner?.rightLink,
												bannerStyles.rightLink
											)
										"
										type="button"
										data-action="right"
										:data-inth-rights="snapshot.policyRule.rights.join(' ')"
										:data-right="right"
										:data-testid="`consent-banner-right-link-${right}`"
										@click="onRight"
									>
										{{ rightLabels[right] }}
									</button>
								</div>
							</template>
						</ConsentActions>
					</div>
				</div>
			</div>
		</Transition>
	</Teleport>
</template>
