/**
 * The browser-rendered unified folding IAB TCF banner.
 *
 * Loaded only when a page owes an IAB banner the server did not render (for
 * example a prerendered page or a vendor list that arrives from
 * `createSessionIAB`), or when preferences are reopened on a page whose
 * banner was not rendered on first paint.
 */

import {
	applyExperimentAssignment,
	applyExperimentTheme,
	PHONE_LAYOUT_QUERY,
} from '@inth/sdk/engine';
import type {
	ConsentExperiment,
	ConsentPresentation,
	ConsentSnapshot,
	KernelIABState,
} from '@inth/sdk/engine';
import { SURFACE_ROOT_ATTRIBUTE } from '@inth/sdk/runtime/page-globals';
import { mergePolicyAppearanceTheme } from '@inth/sdk/ui/theme';
import type { PolicyAppearance, Theme } from '@inth/sdk/ui/theme';

import type { IABPromptClassNames } from '../banner/banner-class-names.model';
import { resolveIABPromptModel } from '../banner/iab-prompt.model';
import type {
	IABPromptButton,
	IABPromptModel,
	IABPromptProps,
} from '../banner/iab-prompt.model';
import { IAB_PROMPT_SLOT_ATTRIBUTE } from '../banner/prompt-slot.model';
import { isIabPolicy } from '../libs/iab-unavailable.model';
import { createElement } from './create-element';
import { setIABOverlayMeta } from './iab-overlay-meta';
import { readSpot } from './read-spot';
import { renderBrandingTag } from './render-branding-tag';

/** Site options the IAB banner reads. */
export interface RenderIABPromptOptions {
	experiment?: ConsentExperiment;
	presentation?: ConsentPresentation;
	theme?: Theme;
	disableAnimation?: boolean;
}

/** What `<IABConsentBanner />` leaves in its spot. */
export interface IABPromptSlotData {
	props: IABPromptProps;
	classNames: IABPromptClassNames;
}

const EMPTY_CLASS_NAMES: IABPromptClassNames = {
	banner: {},
	button: {},
	card: {},
	drawer: {},
	expand: {},
	iabSurface: {},
	surface: {},
};

const readSlot = function readSlot(
	slot: HTMLElement | null
): IABPromptSlotData {
	if (!slot) {
		return { classNames: EMPTY_CLASS_NAMES, props: {} };
	}
	const parsed = readSpot(
		slot,
		IAB_PROMPT_SLOT_ATTRIBUTE
	) as Partial<IABPromptSlotData> | null;
	return {
		classNames: { ...EMPTY_CLASS_NAMES, ...parsed?.classNames },
		props: parsed?.props ?? {},
	};
};

const renderButton = function renderButton(
	props: IABPromptProps,
	button: IABPromptButton,
	testId: string,
	extra: Record<string, string | undefined> = {}
): HTMLElement {
	return createElement(
		'button',
		{
			class: button.className,
			'data-action': button.action,
			'data-inth-action': button.action,
			'data-mode': button.mode,
			'data-size': props.noStyle ? undefined : 'small',
			'data-testid': testId,
			'data-variant': button.variant,
			style: button.style,
			type: 'button',
			...extra,
		},
		[button.label]
	);
};

const createCloseButton = function createCloseButton(
	model: IABPromptModel
): HTMLElement {
	const button = createElement('button', {
		'aria-label': model.copy.closeLabel,
		class: model.classes.close,
		'data-inth-action': 'close',
		'data-testid': 'iab-consent-banner-close-button',
		type: 'button',
	});
	button.hidden = true;
	button.innerHTML =
		'<svg aria-hidden="true" fill="none" height="16" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2" viewBox="0 0 24 24" width="16"><path d="M18 6 6 18M6 6l12 12"/></svg>';
	return button;
};

const renderHeader = function renderHeader(model: IABPromptModel): HTMLElement {
	const items: HTMLElement[] = model.displayItems.map((name) =>
		createElement('li', { class: model.classes.purposeChip }, [name])
	);
	if (model.copy.remainingCount > 0) {
		items.push(
			createElement('li', {}, [
				createElement(
					'button',
					{
						class: model.classes.moreChip,
						'data-inth-action': 'customize',
						'data-inth-dialog': 'iab',
						'data-inth-tab': 'purposes',
						type: 'button',
					},
					[`+${model.copy.remainingCount} more`]
				),
			])
		);
	}
	return createElement(
		'div',
		{
			class: model.classes.header,
			'data-testid': 'iab-consent-banner-header',
			style: model.styles.header,
		},
		[
			createElement('div', { class: model.classes.titleRow }, [
				createElement(
					'h2',
					{ class: model.classes.title, id: 'iab-consent-banner-title' },
					[model.copy.title]
				),
			]),
			createElement(
				'p',
				{
					class: model.classes.description,
					id: 'iab-consent-banner-description',
				},
				[
					model.copy.descriptionBefore,
					createElement(
						'button',
						{
							class: model.classes.partnersLink,
							'data-inth-action': 'customize',
							'data-inth-dialog': 'iab',
							'data-inth-tab': 'vendors',
							'data-testid': 'iab-consent-banner-partners-link',
							type: 'button',
						},
						[model.copy.partnersLink]
					),
					model.copy.descriptionAfter,
				]
			),
			createElement(
				'div',
				{ class: model.classes.previewWrap, 'data-inth-iab-preview': '' },
				[
					createElement('div', { class: model.classes.previewInner }, [
						createElement('ul', { class: model.classes.purposeChips }, items),
						createElement('p', { class: model.classes.notice }, [
							model.copy.notice,
						]),
					]),
				]
			),
			createCloseButton(model),
		]
	);
};

const renderExpandPanel = function renderExpandPanel(
	model: IABPromptModel,
	allInOne: boolean,
	branding: HTMLElement | null
): HTMLElement {
	if (allInOne) {
		const inner = createElement('div', {
			'data-inth-iab-expand-inner': '',
			'data-inth-iab-gutter': model.classes.gutter || undefined,
		});
		const children: HTMLElement[] = [inner];
		if (branding) {
			children.push(
				createElement('div', { class: model.classes.tagSlot }, [branding])
			);
		}
		return createElement(
			'div',
			{
				class: model.classes.body,
				'data-testid': 'iab-consent-banner-expand-panel',
				id: 'iab-consent-banner-panel',
			},
			children
		);
	}
	const expandPanel = createElement(
		'div',
		{
			class: model.classes.expandPanel,
			'data-open': 'false',
			'data-testid': 'iab-consent-banner-expand-panel',
			id: 'iab-consent-banner-panel',
			tabindex: '-1',
		},
		[
			createElement('div', {
				class: model.classes.expandInner,
				'data-inth-iab-expand-inner': '',
				'data-inth-iab-gutter': model.classes.gutter || undefined,
			}),
		]
	);
	expandPanel.setAttribute('inert', '');
	return expandPanel;
};

const renderFooter = function renderFooter(
	props: IABPromptProps,
	model: IABPromptModel,
	allInOne: boolean
): HTMLElement {
	const customizeButton = renderButton(
		props,
		model.customizeButton,
		'iab-consent-banner-customize-button',
		{
			'aria-controls': 'iab-consent-banner-panel',
			'aria-expanded': 'false',
			'data-inth-dialog': 'iab',
			'data-inth-tab': 'purposes',
		}
	);
	if (allInOne) {
		customizeButton.hidden = true;
	}

	const saveButton = renderButton(
		props,
		model.saveButton,
		'iab-consent-dialog-save-button',
		{ 'data-inth-dialog': 'iab' }
	);
	if (!allInOne) {
		saveButton.hidden = true;
	}

	return createElement(
		'div',
		{
			class: model.classes.footer,
			'data-testid': 'iab-consent-banner-footer',
			style: model.styles.footer,
		},
		[
			customizeButton,
			createElement(
				'div',
				{ class: model.classes.actionGroup },
				model.choiceButtons.map((button) =>
					renderButton(
						props,
						button,
						`iab-consent-banner-${button.action}-button`
					)
				)
			),
			saveButton,
		]
	);
};

const renderIABShell = (
	model: IABPromptModel,
	allInOne: boolean,
	branding: HTMLElement | null,
	expandPanel: HTMLElement | null,
	footer: HTMLElement
): HTMLElement => {
	const card = createElement(
		'section',
		model.blocking
			? {
					class: model.classes.card,
					'data-testid': 'iab-consent-banner-card',
					style: model.styles.card,
					tabindex: '-1',
				}
			: {
					'aria-labelledby': 'iab-consent-banner-title',
					class: model.classes.card,
					'data-testid': 'iab-consent-banner-card',
					role: 'region',
					style: model.styles.card,
					tabindex: '-1',
				},
		[renderHeader(model), ...(expandPanel ? [expandPanel] : []), footer]
	);
	return createElement(
		'div',
		model.blocking
			? {
					'aria-describedby': 'iab-consent-banner-description',
					'aria-labelledby': 'iab-consent-banner-title',
					'aria-modal': 'true',
					class: model.classes.shell,
					'data-testid': 'iab-consent-banner-shell',
					role: 'dialog',
				}
			: {
					class: model.classes.shell,
					'data-testid': 'iab-consent-banner-shell',
				},
		!allInOne && branding ? [branding, card] : [card]
	);
};

/**
 * Build the unified folding IAB banner for a session snapshot and TCF store state.
 */
export const buildIABPrompt = function buildIABPrompt(
	snapshot: ConsentSnapshot,
	iabState: Readonly<KernelIABState> | null,
	slot: IABPromptSlotData,
	options: RenderIABPromptOptions
): HTMLElement[] {
	const { props } = slot;
	const theme = applyExperimentTheme(
		options.theme,
		options.experiment,
		snapshot.experiment
	);
	const isPhone =
		typeof window !== 'undefined' &&
		typeof window.matchMedia === 'function' &&
		window.matchMedia(PHONE_LAYOUT_QUERY).matches;
	const model = resolveIABPromptModel({
		classNames: slot.classNames,
		disableAnimation: options.disableAnimation,
		iabState,
		isIabPolicy: isIabPolicy(snapshot),
		language:
			(snapshot.wording as { language?: string } | null | undefined)
				?.language ??
			snapshot.overrides.language ??
			snapshot.translations?.language,
		presentation: applyExperimentAssignment(
			options.presentation,
			options.experiment,
			snapshot.experiment
		),
		props,
		theme: mergePolicyAppearanceTheme(
			theme,
			snapshot.policy?.appearance as PolicyAppearance | undefined
		),
		viewport: isPhone ? 'phone' : 'desktop',
	});
	if (!model.canRender) {
		return [];
	}
	const allInOne = model.layout.flow === 'all-in-one';

	const footer = renderFooter(props, model, allInOne);

	const branding = renderBrandingTag(
		{ branding: snapshot.branding },
		model.copy.securedBy,
		model.textDirection,
		model.classes
	);

	const expandPanel = renderExpandPanel(model, allInOne, branding);

	const shell = renderIABShell(model, allInOne, branding, expandPanel, footer);

	const rootChildren: HTMLElement[] = [];
	if (model.blocking) {
		const overlay = createElement('div', {
			'aria-hidden': 'true',
			class: model.classes.overlay,
			'data-testid': 'iab-consent-banner-overlay',
			style: model.styles.overlay,
		});
		overlay.hidden = true;
		rootChildren.push(overlay);
	}
	rootChildren.push(shell);

	const root = createElement(
		'div',
		{
			[SURFACE_ROOT_ATTRIBUTE]: 'banner',
			class: model.classes.root,
			'data-animation': model.disableAnimation ? 'off' : undefined,
			'data-blocking': model.blocking ? 'true' : undefined,
			'data-edge-style': model.layout.edgeStyle,
			'data-flow': model.layout.flow,
			'data-placement': model.layout.placement,
			'data-state': 'open',
			'data-testid': 'iab-consent-banner-root',
			dir: model.textDirection,
			lang: model.language,
			style: model.styles.root,
			tabindex: '-1',
		},
		rootChildren
	);
	if (!model.blocking) {
		setIABOverlayMeta(root, {
			class: model.classes.overlay || undefined,
			style: model.styles.overlay,
		});
	}
	root.hidden = true;
	root.setAttribute('data-inth-visible', 'false');
	return [root];
};

/**
 * Render the IAB banner beside the spot `<IABConsentBanner />` left for it,
 * keeping the spot in place so reopened preferences can always read its props.
 */
export const renderIABPromptIntoSlot = function renderIABPromptIntoSlot(
	snapshot: ConsentSnapshot,
	iabState: Readonly<KernelIABState> | null,
	options: RenderIABPromptOptions
): boolean {
	const slot = document.querySelector<HTMLElement>(
		`[${IAB_PROMPT_SLOT_ATTRIBUTE}]`
	);
	if (!slot) {
		return false;
	}
	const nodes = buildIABPrompt(snapshot, iabState, readSlot(slot), options);
	if (nodes.length === 0) {
		return false;
	}
	slot.after(...nodes);
	return true;
};

/**
 * Ensure a unified folding IAB banner element exists in the DOM (used when
 * reopening preferences on a page whose banner did not render at first paint).
 */
export const ensureIABPromptElement = async function ensureIABPromptElement(
	snapshot: ConsentSnapshot,
	iabState: Readonly<KernelIABState> | null,
	options: RenderIABPromptOptions
): Promise<HTMLElement | null> {
	const existing = document.querySelector<HTMLElement>(
		'[data-testid="iab-consent-banner-root"]'
	);
	if (existing) {
		return existing;
	}
	const slot = document.querySelector<HTMLElement>(
		`[${IAB_PROMPT_SLOT_ATTRIBUTE}]`
	);
	let slotData = readSlot(slot);
	if (!slot) {
		const { iabPromptClassNames } = await import('../parts/iab-class-names');
		slotData = { classNames: iabPromptClassNames, props: {} };
	}
	const nodes = buildIABPrompt(snapshot, iabState, slotData, options);
	const root = nodes[0] ?? null;
	if (!root) {
		return null;
	}
	if (slot) {
		slot.after(root);
	} else {
		document.body.append(root);
	}
	return root;
};
