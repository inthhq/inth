/**
 * The server half of the consent prompt: its first-paint stylesheets and its
 * session markup as HTML. Only the server render imports it.
 *
 * @internal
 */

import { STATIC_BANNER_ATTR } from '@inth/sdk/runtime/page-globals';
import * as bannerSheet from '@inth/sdk/ui/styles/sheets/banner';
import * as buttonSheet from '@inth/sdk/ui/styles/sheets/button';
import * as cardSheet from '@inth/sdk/ui/styles/sheets/card';
import * as gateSheet from '@inth/sdk/ui/styles/sheets/consent-gate';
import * as drawerSheet from '@inth/sdk/ui/styles/sheets/drawer';
import * as linksSheet from '@inth/sdk/ui/styles/sheets/links';
import * as pillSheet from '@inth/sdk/ui/styles/sheets/pill';
import * as surfaceSheet from '@inth/sdk/ui/styles/sheets/surface';
import * as tokensSheet from '@inth/sdk/ui/styles/sheets/tokens';
import * as triggerSheet from '@inth/sdk/ui/styles/sheets/trigger';

import type { StyleSheet } from '../parts/insert-sheets';
import { toHTML } from '../parts/vnode.model';
import type { VElement } from '../parts/vnode.model';
import type { PromptContainerType } from './prompt.model';
import {
	PROMPT_ID_PREFIX,
	promptIds,
	renderPageStatus,
	renderPrompt,
	renderRequiredLinks,
} from './render-prompt';
import type { SessionPromptModel } from './session-prompt.model';

const CONTAINERS: Record<PromptContainerType, StyleSheet> = {
	banner: bannerSheet,
	card: cardSheet,
	drawer: drawerSheet,
	pill: pillSheet,
};

/**
 * Lets the `hidden` attribute hide a prerendered prompt, whose own `display`
 * would otherwise beat the user-agent rule.
 */
const HIDDEN_SHEET: StyleSheet = {
	css: '[data-testid=consent-banner-root][hidden],[data-testid=iab-consent-banner-root][hidden],[data-testid=iab-consent-banner-overlay][hidden]{display:none!important}',
	id: 'inth-astro-hidden-banner',
};

/**
 * The sheets a page inlines once it knows the prompt's container.
 */
export const promptFirstPaintSheets = function promptFirstPaintSheets(
	container: PromptContainerType
): StyleSheet[] {
	return [
		tokensSheet,
		buttonSheet,
		triggerSheet,
		gateSheet,
		surfaceSheet,
		CONTAINERS[container],
		HIDDEN_SHEET,
	];
};

/**
 * The minimal sheets a build-time static banner needs at first paint:
 * tokens, buttons, shell, its own container, and the hidden rule (matching
 * `CONTAINER_SHEET_IDS` and React's `staticBannerSheets`, omitting trigger
 * and consent-gate rules that are only loaded if those surfaces render).
 */
export const staticBannerFirstPaintSheets =
	function staticBannerFirstPaintSheets(
		container: PromptContainerType
	): StyleSheet[] {
		return [
			tokensSheet,
			buttonSheet,
			surfaceSheet,
			CONTAINERS[container],
			HIDDEN_SHEET,
		];
	};

/**
 * The sheets a session page with no banner inlines for its required links and
 * page status region: only the theme tokens and the link/hidden rules.
 */
export const sessionLinksSheets = function sessionLinksSheets(): StyleSheet[] {
	return [tokensSheet, linksSheet];
};

/**
 * A policies session's first paint as HTML: the page status region, the banner
 * on its desktop layout while a first layer is open, and the links the
 * envelope requires on every page.
 *
 * @param model - From `resolveSessionPromptModel`.
 * @param hidden - Ship the banner hidden on prerendered pages so returning
 *   visitors never see a flash before the reveal script / client runs.
 */
export const renderSessionPromptHTML = function renderSessionPromptHTML(
	model: SessionPromptModel,
	hidden = false,
	options?: { promptHash?: string; staticBanner?: boolean }
): string {
	let banner: VElement | null = model.session.banner
		? renderPrompt(model, {
				expanded: false,
				ids: promptIds(PROMPT_ID_PREFIX),
				layout: model.container.desktop,
				panel: null,
				status: '',
			})
		: null;
	if (banner && (hidden || options?.staticBanner)) {
		const nextAttrs = { ...banner.attrs };
		if (hidden) {
			nextAttrs['data-inth-visible'] = 'false';
			nextAttrs.hidden = '';
		}
		if (options?.staticBanner) {
			nextAttrs[STATIC_BANNER_ATTR] = '';
		}
		if (options?.promptHash) {
			nextAttrs['data-prompt'] = options.promptHash;
		}
		banner = { ...banner, attrs: nextAttrs };
	}
	const required = options?.staticBanner ? null : renderRequiredLinks(model);
	return toHTML([
		renderPageStatus(model),
		...(banner ? [banner] : []),
		...(required ? [required] : []),
	]);
};
