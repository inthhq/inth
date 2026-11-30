/**
 * The browser-rendered IAB TCF banner.
 *
 * Loaded only when a page owes an IAB banner the server did not render (for
 * example a prerendered page or a vendor list that arrives from
 * `createSessionIAB`).
 */

import {
	applyExperimentAssignment,
	applyExperimentTheme,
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
import { readSpot } from './read-spot';
import { renderBrandingTag } from './render-branding-tag';

const hiddenBanner = function hiddenBanner(
	root: HTMLElement,
	overlay: HTMLElement | null
): HTMLElement[] {
	root.hidden = true;
	root.setAttribute('data-inth-visible', 'false');
	if (!overlay) {
		return [root];
	}
	overlay.hidden = true;
	return [overlay, root];
};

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
	actions: {},
	branding: {},
	button: {},
	iabBanner: {},
};

const readSlot = function readSlot(slot: HTMLElement): IABPromptSlotData {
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
	extra: Record<string, string> = {}
): HTMLElement {
	return createElement(
		'button',
		{
			class: button.className,
			'data-action': button.action,
			'data-inth-action': button.action,
			...extra,
			'data-mode': button.mode,
			'data-size': props.noStyle ? undefined : 'small',
			'data-testid': `iab-consent-banner-${button.action}-button`,
			'data-variant': button.variant,
			style: button.style,
			type: 'button',
		},
		[button.label]
	);
};

const renderHeader = function renderHeader(model: IABPromptModel): HTMLElement {
	const items: HTMLElement[] = model.displayItems.map((name) =>
		createElement('li', {}, [name])
	);
	if (model.copy.andMore) {
		items.push(
			createElement('li', { class: model.classes.purposeMore }, [
				model.copy.andMore,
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
			createElement('h2', { class: model.classes.title }, [model.copy.title]),
			createElement('p', { class: model.classes.description }, [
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
			]),
			createElement('ul', { class: model.classes.purposeList }, items),
			createElement('p', { class: model.classes.notice }, [model.copy.notice]),
		]
	);
};

/**
 * Build the IAB banner for a session snapshot and TCF store state.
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
		// The published policy's button style, under the site's own, as on
		// the standard banner.
		theme: mergePolicyAppearanceTheme(
			theme,
			snapshot.policy?.appearance as PolicyAppearance | undefined
		),
	});
	if (!model.canRender) {
		return [];
	}
	const footer = createElement(
		'div',
		{
			class: model.classes.footer,
			'data-direction': 'row',
			'data-split': 'true',
			'data-testid': 'iab-consent-banner-footer',
			style: model.styles.footer,
		},
		// Customize comes first, as on the standard banner, with Reject and
		// Accept together at the far end.
		[
			createElement(
				'div',
				{ class: model.classes.actionGroup, 'data-direction': 'row' },
				[
					renderButton(props, model.customizeButton, {
						'data-inth-dialog': 'iab',
					}),
				]
			),
			createElement(
				'div',
				{ class: model.classes.actionGroup, 'data-direction': 'row' },
				model.choiceButtons.map((button) => renderButton(props, button))
			),
		]
	);
	const card = createElement(
		'div',
		{
			'aria-label': model.copy.title,
			'aria-modal': model.blocking ? 'true' : undefined,
			class: model.classes.card,
			'data-testid': 'iab-consent-banner-card',
			role: model.blocking ? 'dialog' : 'region',
			style: model.styles.card,
		},
		[renderHeader(model), footer]
	);
	const branding = renderBrandingTag(
		{
			branding: snapshot.branding,
			hide: props.hideBranding,
			noStyle: props.noStyle,
			styles: slot.classNames.branding,
			surface: 'iab-banner',
			theme,
		},
		model.copy.securedBy
	);
	const root = createElement(
		'div',
		{
			[SURFACE_ROOT_ATTRIBUTE]: 'banner',
			class: model.classes.root,
			'data-blocking': model.blocking ? 'true' : undefined,
			'data-position': model.position,
			'data-testid': 'iab-consent-banner-root',
			dir: model.textDirection,
			lang: model.language,
			style: model.styles.root,
			tabindex: '-1',
		},
		[
			createElement(
				'div',
				{ class: model.classes.cardShell },
				branding ? [branding, card] : [card]
			),
		]
	);
	return hiddenBanner(
		root,
		model.blocking
			? createElement('div', {
					'aria-hidden': 'true',
					class: model.classes.overlay,
					'data-testid': 'iab-consent-banner-overlay',
					style: model.styles.overlay,
				})
			: null
	);
};

/**
 * Render the IAB banner into the spot `<IABConsentBanner />` left for it.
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
	slot.replaceWith(...nodes);
	return true;
};
