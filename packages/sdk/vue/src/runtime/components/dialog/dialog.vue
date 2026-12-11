<script setup lang="ts">
/**
 * The consent dialog ("Your Privacy Choices") rendered purely from the
 * policies session's envelope: statutory rights rows, category group with
 * vendor tables, staged Save / Accept / Reject footer, and phone nested
 * vendor sheets.
 */
import { MAIN_LAYER } from '@inth/sdk/engine';
import type { AllConsentNames } from '@inth/sdk/engine';
import { SURFACE_ROOT_ATTRIBUTE } from '@inth/sdk/runtime/page-globals';
import type { ConsentLegalLinkKey } from '@inth/sdk/schema/config';
import { showConsentSurface } from '@inth/sdk/surface-actions';
import { announcementText } from '@inth/sdk/surface-state';
import {
	attachBackdropGuard,
	attachPageBlock,
	attachScrollFades,
	attachTopLayerTrap,
	deepActiveElement,
	restoreFocus,
} from '@inth/sdk/ui/primitives/surface';
import styles from '@inth/sdk/ui/styles/components/consent-dialog';

import '@inth/sdk/ui/styles/components/consent-dialog.css';
import {
	legalLinkNewTabCue,
	resolveLegalLinkEntries,
} from '@inth/sdk/ui/utils';
import type { SurfaceAction } from '@inth/sdk/ui/utils/envelope-surface';
import { prefersReducedMotion } from '@inth/sdk/ui/utils/reduced-motion';
import {
	computed,
	h,
	mergeProps,
	onBeforeUnmount,
	ref,
	Teleport,
	useId,
	watch,
} from 'vue';

import { useConsentConfig } from '../../composables/config';
import {
	useConsentKernel,
	useConsentSnapshot,
} from '../../composables/use-consent-kernel';
import { useMounted } from '../../composables/use-mounted';
import { useSurfaceTranslations } from '../../composables/use-surface-translations';
import { useSessionRefs } from '../../session-adapter';
import { useSessionSurface } from '../../session-surface';
import { slotAttrs } from '../../utils/slot-attrs';
import ChoiceButton from '../parts/choice-button.vue';
import SessionCategoryGroup from '../parts/session-category-group.vue';
import SessionRightsRows from '../parts/session-rights-rows.vue';
import { usePhoneLayout } from '../parts/use-phone-layout';
import { useSurfaceSession } from '../parts/use-surface-session';
import DoneButton from './done-button.vue';
import Layer from './layer.vue';

const CUE_MS = 1700;
const SHEET_EXIT_MS = 160;
const VENDOR_SHEET_PREFIX = 'vendors:';
const BANNER_RETURN_FRAMES = 60;
const RETURN_TARGETS = [
	'[data-testid="privacy-choices-link"]',
	'[data-testid="consent-dialog-trigger"]',
];

const props = withDefaults(
	defineProps<{
		/** Skip the sheet exits. Defaults to the config's. */
		disableAnimation?: boolean;
		/** Control the open state. Omitted, it follows `activeUI === 'dialog'`. */
		open?: boolean;
	}>(),
	{
		disableAnimation: undefined,
		open: undefined,
	}
);

const kernel = useConsentKernel();
const snapshot = useConsentSnapshot();
const config = useConsentConfig();
const translations = useSurfaceTranslations();
const sessionSurface = useSessionSurface();
const refs = useSessionRefs();
const textDirection = computed(() => sessionSurface.value?.text.dir ?? 'ltr');
const { session, state } = useSurfaceSession();
const phone = usePhoneLayout();
const mounted = useMounted();
const prefix = `inth-dialog-${useId().replace(/:/gu, '')}`;
const disableAnimation = computed(() =>
	Boolean(props.disableAnimation ?? config.value.disableAnimation)
);
const reducedMotion = computed(
	() => disableAnimation.value || prefersReducedMotion()
);

type LayerInstance = {
	element: HTMLElement | null;
	title: HTMLElement | null;
	body: HTMLElement | null;
} | null;
const backdropRef = ref<HTMLElement | null>(null);
const mainRef = ref<LayerInstance>(null);
const sheetRef = ref<LayerInstance>(null);
let opener: Element | null = null;

const eu = computed(
	() => sessionSurface.value?.settings?.orderedActions.includes('save') === true
);
const activeUI = computed(() => snapshot.value.activeUI ?? 'none');
const canShow = computed(() => sessionSurface.value !== null);

let openRequested = false;
watch(
	[() => props.open, canShow],
	() => {
		if (props.open !== true) {
			openRequested = false;
			return;
		}
		if (openRequested || !canShow.value) {
			return;
		}
		openRequested = true;
		if (kernel.getSnapshot().activeUI !== 'dialog') {
			showConsentSurface(kernel, 'dialog');
		}
	},
	{ immediate: true }
);
const open = computed(
	() => props.open !== false && activeUI.value === 'dialog' && canShow.value
);
const edgeStyle = computed(
	() => sessionSurface.value?.layout?.phone.edgeStyle ?? 'inset'
);

const mainText = computed(() => {
	const slots = sessionSurface.value?.slots;
	return {
		close: slots?.['dialog.close'] ?? '',
		done: slots?.['dialog.done'] ?? '',
		savedCue: slots?.['dialog.saved-cue'] ?? '',
		title: slots?.['dialog.title'] ?? '',
	};
});

const cue = ref(0);
let cueCount = 0;
const showCue = () => {
	cueCount += 1;
	cue.value = cueCount;
};
watch(cue, (value, _previous, onCleanup) => {
	if (value === 0) {
		return;
	}
	const timer = setTimeout(() => {
		cue.value = 0;
	}, CUE_MS);
	onCleanup(() => clearTimeout(timer));
});

const shownSheet = ref<{ id: string; closing: boolean } | null>(null);
const exitsAtOnce = computed(
	() => reducedMotion.value || !phone.value || !open.value
);
watch(
	[
		() => state.value.sheets[state.value.sheets.length - 1] ?? null,
		exitsAtOnce,
	],
	([topSheet, atOnce]) => {
		const shown = shownSheet.value;
		if (topSheet && (shown?.id !== topSheet.id || shown.closing)) {
			shownSheet.value = { closing: false, id: topSheet.id };
		} else if (!topSheet && shown && (atOnce || !shown.closing)) {
			shownSheet.value = atOnce ? null : { ...shown, closing: true };
		}
	},
	{ flush: 'sync', immediate: true }
);
watch(shownSheet, (sheet, _previous, onCleanup) => {
	if (!sheet?.closing) {
		return;
	}
	const timer = setTimeout(() => {
		if (shownSheet.value === sheet) {
			shownSheet.value = null;
		}
	}, SHEET_EXIT_MS);
	onCleanup(() => clearTimeout(timer));
});
const sheetOpen = computed(() =>
	Boolean(shownSheet.value && !shownSheet.value.closing)
);

watch([phone, () => state.value.sheets.length], ([isPhone, count]) => {
	if (!isPhone && count > 0) {
		session.popSheet();
	}
});

let bannerFrame = 0;
onBeforeUnmount(() => cancelAnimationFrame(bannerFrame));
const focusReturningBanner = () => {
	cancelAnimationFrame(bannerFrame);
	let frames = 0;
	const attempt = () => {
		const card = document.querySelector<HTMLElement>(
			'[data-testid="consent-banner-card"]'
		);
		if (card) {
			card.focus({ preventScroll: true });
			return;
		}
		frames += 1;
		if (frames < BANNER_RETURN_FRAMES) {
			bannerFrame = requestAnimationFrame(attempt);
		}
	};
	bannerFrame = requestAnimationFrame(attempt);
};

watch(open, (isOpen, wasOpen) => {
	if (
		isOpen ||
		!wasOpen ||
		props.open !== false ||
		kernel.getSnapshot().activeUI !== 'dialog'
	) {
		return;
	}
	showConsentSurface(kernel, 'none');
	if (kernel.getSnapshot().activeUI === 'banner') {
		focusReturningBanner();
	}
});

watch(
	[open, mounted],
	(_value, _previous, onCleanup) => {
		const backdrop = backdropRef.value;
		const main = mainRef.value?.element;
		if (!(open.value && mounted.value && backdrop && main)) {
			return;
		}
		opener = deepActiveElement(document);
		const release = attachPageBlock(backdrop);
		const untrap = attachTopLayerTrap(main, {
			initialFocus: mainRef.value?.title ?? null,
			returnFocus: () => {
				const target = opener;
				opener = null;
				if (kernel.getSnapshot().activeUI === 'banner') {
					focusReturningBanner();
				}
				return restoreFocus({
					fallbacks: RETURN_TARGETS,
					opener: target,
					root: main,
				});
			},
		});
		onCleanup(() => {
			release();
			untrap();
		});
	},
	{ flush: 'post', immediate: true }
);

watch(
	[open, sheetOpen],
	(_value, _previous, onCleanup) => {
		const sheet = sheetRef.value?.element;
		if (!(open.value && sheetOpen.value && sheet)) {
			return;
		}
		const { sheets } = session.getState();
		const openerKey = sheets[sheets.length - 1]?.opener ?? '';
		onCleanup(
			attachTopLayerTrap(sheet, {
				initialFocus: sheetRef.value?.title ?? null,
				returnFocus: () =>
					mainRef.value?.element?.querySelector<HTMLElement>(
						`[data-opener="${openerKey}"]`
					) ??
					mainRef.value?.title ??
					null,
			})
		);
	},
	{ flush: 'post' }
);

const onKeyDown = (event: KeyboardEvent) => {
	if (event.key !== 'Escape' || event.defaultPrevented) {
		return;
	}
	const current = sessionSurface.value;
	if (current?.confirm && session.getState().sheets.length === 0) {
		current.controller.cancelOptBackIn();
		event.preventDefault();
		return;
	}
	const outcome = session.escape({ blocking: true, focusInside: true });
	if (outcome !== 'ignore') {
		event.preventDefault();
	}
};
watch(
	open,
	(value, _previous, onCleanup) => {
		if (!value || typeof document === 'undefined') {
			return;
		}
		document.addEventListener('keydown', onKeyDown);
		onCleanup(() => document.removeEventListener('keydown', onKeyDown));
	},
	{ immediate: true }
);

watch(
	[open, mounted],
	(_value, _previous, onCleanup) => {
		const backdrop = backdropRef.value;
		if (!(open.value && backdrop)) {
			return;
		}
		onCleanup(
			attachBackdropGuard(backdrop, {
				isBackdrop: (target) =>
					session.getState().sheets.length > 0 &&
					!(sheetRef.value?.element?.contains(target) ?? false),
				onBackdrop: () => {
					session.popSheet();
				},
			})
		);
	},
	{ flush: 'post', immediate: true }
);

watch(
	[open, mounted],
	(_value, _previous, onCleanup) => {
		const body = mainRef.value?.body;
		if (open.value && body) {
			onCleanup(attachScrollFades(body));
		}
	},
	{ flush: 'post', immediate: true }
);
watch(
	[open, shownSheet],
	(_value, _previous, onCleanup) => {
		const body = sheetRef.value?.body;
		if (open.value && shownSheet.value && body) {
			onCleanup(attachScrollFades(body));
		}
	},
	{ flush: 'post' }
);

const close = () => showConsentSurface(kernel, 'none');
const popSheet = () => {
	session.popSheet();
};
const pushSheet = (sheet: string, openerKey: string) => {
	session.pushSheet(sheet, openerKey);
};

const legal = computed(() => {
	const current = sessionSurface.value;
	if (!current) {
		return undefined;
	}
	const key: ConsentLegalLinkKey = eu.value ? 'cookiePolicy' : 'privacyPolicy';
	const chosen = config.value.dialogLegalLinks;
	const keys = chosen ? chosen.filter((link) => link === key) : [key];
	const link = config.value.legalLinks?.[key];
	const label =
		current.slots[
			key === 'cookiePolicy' ? 'link.cookie-policy' : 'link.privacy-policy'
		];
	const urls = current.session.view?.legalLinks ?? {};
	const href = urls[key] ?? link?.href;
	return resolveLegalLinkEntries(
		href ? { [key]: { ...link, href, label: undefined } } : undefined,
		keys,
		{ [key]: label }
	)[0];
});

const rootAttrs = computed(() => {
	type Part = { noStyle?: unknown } | undefined;
	const root = config.value.components?.dialog?.root as Part;
	const container = config.value.components?.dialog?.container as Part;
	const overlay = config.value.components?.dialog?.overlay as Part;
	const noStyle =
		root?.noStyle === true ||
		container?.noStyle === true ||
		overlay?.noStyle === true;
	return mergeProps(
		slotAttrs(root, noStyle ? undefined : styles.backdrop),
		slotAttrs(overlay),
		slotAttrs(container)
	);
});

const sheetPrefix = `${prefix}-sheet`;
const vendorCategory = computed(() =>
	shownSheet.value?.id.startsWith(VENDOR_SHEET_PREFIX)
		? (shownSheet.value.id.slice(VENDOR_SHEET_PREFIX.length) as AllConsentNames)
		: null
);
const sheetTitles = computed(() => {
	const category = vendorCategory.value;
	const current = sessionSurface.value;
	if (category && current) {
		const sheetCopy = current.parts.vendorSheet(current, category);
		return {
			close: sheetCopy.close,
			done: current.slots['dialog.done'],
			intro: sheetCopy.intro,
			note: sheetCopy.note,
			savedCue: current.slots['dialog.saved-cue'],
			title: sheetCopy.title,
		};
	}
	return {
		close: mainText.value.close,
		done: mainText.value.done,
		intro: '',
		note: '',
		savedCue: mainText.value.savedCue,
		title: mainText.value.title,
	};
});
const sheetStatus = computed(() =>
	state.value.announcement &&
	state.value.announcement.layer === shownSheet.value?.id
		? announcementText(state.value.announcement)
		: ''
);
const mainStatus = computed(() =>
	state.value.announcement?.layer === MAIN_LAYER &&
	state.value.sheets.length === 0
		? announcementText(state.value.announcement)
		: ''
);

const intro = computed(() => {
	const current = sessionSurface.value;
	if (!current) {
		return null;
	}
	const rightLocked = current.rightEntries.some(
		({ control }) =>
			control.disabled === true && current.text.noteOf(control) !== null
	);
	return !eu.value && rightLocked ? null : current.slots['dialog.intro'];
});

watch(
	[backdropRef, () => sessionSurface.value?.controller],
	([backdrop]) => {
		refs.bind('surface')?.(backdrop);
	},
	{ flush: 'post', immediate: true }
);

const SessionHeading = (headingProps: { section: 'rights' | 'choices' }) => {
	const current = sessionSurface.value;
	if (
		!current ||
		current.rightEntries.length === 0 ||
		current.rowViews.length === 0
	) {
		return null;
	}
	return h(
		'h3',
		{
			class: styles.rightTitle,
			'data-testid': `consent-dialog-heading-${headingProps.section}`,
		},
		current.slots[`dialog.heading.${headingProps.section}`]
	);
};
SessionHeading.props = ['section'];

const SESSION_FOOTER_ACTIONS = new Set<string>(['accept', 'reject', 'save']);
const SESSION_TEST_IDS: Partial<Record<string, string>> = {
	accept: 'consent-dialog-accept-all',
	reject: 'consent-dialog-reject-all',
	save: 'consent-dialog-save-button',
};

const SessionFooter = () => {
	const current = sessionSurface.value;
	const footer = current?.settings;
	if (!(current && footer)) {
		return null;
	}
	const equal = current.parts.equalWeight(footer, config.value.theme);
	const button = (action: SurfaceAction) => {
		const control = footer.controls[action];
		const bound = control === 'save' ? undefined : control;
		const look =
			equal.shared(action) ??
			(action === 'save'
				? undefined
				: { mode: 'stroke' as const, variant: 'neutral' as const });
		return h(
			ChoiceButton,
			{
				consentAction: action,
				'data-inth-control': bound,
				'data-testid': SESSION_TEST_IDS[action],
				disabled: action === 'save' ? !current.canSave : undefined,
				isPrimary: action === 'save',
				key: action,
				mode: look?.mode,
				onClick: () => current.actions.act(action, current.host),
				part:
					action === 'save'
						? config.value.components?.dialog?.saveButton
						: undefined,
				ref: bound ? refs.bind(bound) : undefined,
				variant: look?.variant,
			},
			() => {
				const entry = bound
					? current.envelope?.controls.find((c) => c.id === bound)
					: undefined;
				return entry
					? current.parts.controlLabel(current, entry)
					: (current.labels[action] ?? '');
			}
		);
	};
	return footer.actionGroups.map((group) => {
		const buttons = group
			.filter((action) => SESSION_FOOTER_ACTIONS.has(action))
			.map(button);
		const groupClass = equal.groupClass(group);
		return groupClass && buttons.length > 1
			? h(
					'div',
					{
						class: [styles.footerActions, groupClass],
						key: group.join('-'),
					},
					buttons
				)
			: buttons;
	});
};
</script>

<template>
	<Teleport
		to="body"
		:disabled="!mounted"
	>
		<div
			v-if="open && sessionSurface"
			ref="backdropRef"
			v-bind="rootAttrs"
			:[SURFACE_ROOT_ATTRIBUTE]="'dialog'"
			:data-animation="disableAnimation ? 'off' : undefined"
			:data-edge-style="edgeStyle"
			:data-regime="eu ? 'eu' : 'us'"
			:data-layout="phone ? 'phone' : 'desktop'"
			data-testid="consent-dialog-root"
			:dir="textDirection"
			:lang="sessionSurface.text.language"
		>
			<Layer
				ref="mainRef"
				:id-prefix="`${prefix}-main`"
				:title="mainText.title"
				:intro="intro"
				:close-label="mainText.close"
				:status="mainStatus"
				:nested="false"
				:top="!sheetOpen"
				:depth="sheetOpen ? 1 : 0"
				:eu="eu"
				:part="config.components?.dialog?.card"
				@close="close"
			>
				<SessionHeading section="rights" />
				<SessionRightsRows
					surface="consent-dialog"
					:id-prefix="`${prefix}-main`"
					:part="config.components?.dialog?.rightsRow"
					@recorded="showCue"
				/>
				<SessionHeading section="choices" />
				<SessionCategoryGroup
					surface="consent-dialog"
					:id-prefix="`${prefix}-main`"
					stale
					:vendors="phone ? 'sheet' : 'accordion'"
					:part="config.components?.dialog?.categoryGroup"
					:vendor-table-part="config.components?.dialog?.vendorTable"
					@open-vendors="
						(category, openerKey) =>
							pushSheet(`${VENDOR_SHEET_PREFIX}${category}`, openerKey)
					"
				/>
				<template #footer>
					<a
						v-if="legal"
						:class="styles.quietLink"
						:href="legal.href"
						:target="legal.target"
						:rel="legal.rel"
						:data-testid="
							eu
								? 'consent-dialog-legal-link-cookiePolicy'
								: 'consent-dialog-legal-link-privacyPolicy'
						"
						>{{ legal.label
						}}<span
							v-if="legal.opensInNewTab"
							:class="styles.visuallyHidden"
							>{{
								legalLinkNewTabCue(legal, translations.common.opensInNewTab)
							}}</span
						></a
					>
					<span v-else />
					<div
						v-if="eu"
						:class="styles.footerActions"
					>
						<SessionFooter />
					</div>
					<div
						v-else
						:class="styles.footerActions"
					>
						<DoneButton
							:cue="shownSheet ? 0 : cue"
							:label="mainText.done"
							:cue-label="mainText.savedCue"
							test-id="consent-dialog-done"
							@click="close"
						/>
					</div>
				</template>
			</Layer>
			<Layer
				v-if="shownSheet && vendorCategory"
				ref="sheetRef"
				:id-prefix="sheetPrefix"
				:title="sheetTitles.title"
				:intro="sheetTitles.intro"
				:close-label="sheetTitles.close"
				:status="sheetStatus"
				:nested="true"
				:top="true"
				:closing="shownSheet.closing"
				:depth="0"
				:eu="eu"
				:sheet-id="shownSheet.id"
				:part="config.components?.dialog?.sheet"
				@close="popSheet"
			>
				<SessionCategoryGroup
					surface="consent-dialog"
					:id-prefix="sheetPrefix"
					:only="vendorCategory"
					vendors="inline"
					:part="config.components?.dialog?.categoryGroup"
					:vendor-table-part="config.components?.dialog?.vendorTable"
				/>
				<template #footer>
					<span :class="styles.footerNote">{{ sheetTitles.note }}</span>
					<div :class="styles.footerActions">
						<DoneButton
							:cue="eu ? 0 : cue"
							:label="sheetTitles.done"
							:cue-label="sheetTitles.savedCue"
							test-id="consent-dialog-sheet-done"
							@click="popSheet"
						/>
					</div>
				</template>
			</Layer>
		</div>
	</Teleport>
</template>
