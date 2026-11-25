/**
 * The server half of the consent prompt: its first-paint
 * stylesheets and its markup as HTML. Only the server render imports it.
 *
 * @internal
 */

import * as bannerSheet from '@inth/sdk/ui/styles/sheets/banner';
import * as buttonSheet from '@inth/sdk/ui/styles/sheets/button';
import * as cardSheet from '@inth/sdk/ui/styles/sheets/card';
import * as gateSheet from '@inth/sdk/ui/styles/sheets/consent-gate';
import * as drawerSheet from '@inth/sdk/ui/styles/sheets/drawer';
import * as surfaceSheet from '@inth/sdk/ui/styles/sheets/surface';
import * as tokensSheet from '@inth/sdk/ui/styles/sheets/tokens';
import * as triggerSheet from '@inth/sdk/ui/styles/sheets/trigger';
import * as widgetSheet from '@inth/sdk/ui/styles/sheets/widget';

import type { StyleSheet } from '../parts/insert-sheets';
import { toHTML } from '../parts/vnode.model';
import type { VElement } from '../parts/vnode.model';
import type { PromptContainerType, PromptModel } from './prompt.model';
import {
	PROMPT_ID_PREFIX,
	promptIds,
	renderPageStatus,
	renderPrompt,
	renderRequiredLinks,
	renderSessionRows,
} from './render-prompt';
import type { SessionPromptModel } from './session-prompt.model';

const CONTAINERS: Record<PromptContainerType, StyleSheet> = {
	banner: bannerSheet,
	card: cardSheet,
	drawer: drawerSheet,
};

/**
 * Lets the `hidden` attribute hide a prerendered prompt, whose own
 * `display` would otherwise beat the user-agent rule.
 */
const HIDDEN_SHEET: StyleSheet = {
	css: '[data-testid=consent-banner-root][hidden]{display:none!important}',
	id: 'inth-astro-hidden-banner',
};

/**
 * The sheets a page inlines once it knows the prompt's container, in
 * cascade order: the tokens, the buttons, the dialog trigger and the
 * ConsentGate placeholder (which a page may also render), the prompt's
 * shell, and the one container it shows. Never another container's.
 *
 * @param container - The desktop layout's container.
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

/** The sheets {@link sessionSwitchSheets} adds, for the CSP's hashes. */
export const SESSION_SWITCH_SHEETS: readonly StyleSheet[] = [widgetSheet];

/**
 * The sheets a contract-2 first paint adds for the open first layer's
 * objection switches, after {@link promptFirstPaintSheets}: `widget`,
 * which holds the switch rules. The browser loads the same sheet for
 * them (`../browser/session-surfaces.ts`) and skips it once the page
 * holds it, so the switches paint styled instead of flashing bare until
 * the chunk lands. None without a switch, without a banner or under
 * `noStyle`, so no other page carries the rules.
 *
 * @param model - From `resolveSessionPromptModel`.
 */
export const sessionSwitchSheets = function sessionSwitchSheets(
	model: SessionPromptModel
): readonly StyleSheet[] {
	return model.session.banner &&
		model.session.switches.length > 0 &&
		!model.noStyle
		? SESSION_SWITCH_SHEETS
		: [];
};

/**
 * The page status region and the collapsed prompt on its desktop layout,
 * as HTML.
 *
 * @param model - From `resolvePromptModel`.
 * @param hidden - Ship it hidden, for a page every visitor shares.
 */
export const renderPromptHTML = function renderPromptHTML(
	model: PromptModel,
	hidden: boolean
): string {
	const tree = renderPrompt(model, {
		expanded: false,
		ids: promptIds(PROMPT_ID_PREFIX),
		layout: model.container.desktop,
		panel: null,
		phase: 'shown',
		status: '',
	});
	const root: VElement = hidden
		? {
				...tree,
				attrs: { ...tree.attrs, 'data-inth-visible': 'false', hidden: '' },
			}
		: tree;
	return toHTML([renderPageStatus(model), root]);
};

/**
 * A contract-2 session's first paint as HTML: the page status region, the
 * banner on its desktop layout while a first layer is open, and the links
 * the envelope requires on every page.
 *
 * @param model - From `resolveSessionPromptModel`.
 */
export const renderSessionPromptHTML = function renderSessionPromptHTML(
	model: SessionPromptModel
): string {
	const layout = model.container.desktop;
	// All-in-one shows the session's settings from the start.
	const banner = model.session.banner
		? renderPrompt(model, {
				expanded: false,
				ids: promptIds(PROMPT_ID_PREFIX),
				layout,
				panel:
					layout.flow === 'all-in-one'
						? renderSessionRows(model, PROMPT_ID_PREFIX)
						: null,
				phase: 'shown',
				status: '',
			})
		: null;
	const required = renderRequiredLinks(model);
	return toHTML([
		renderPageStatus(model),
		...(banner ? [banner] : []),
		...(required ? [required] : []),
	]);
};
