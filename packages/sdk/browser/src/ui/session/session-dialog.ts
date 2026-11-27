/**
 * The contract-2 "Your Privacy Choices" dialog, drawn with contract 1's
 * dialog parts from the envelope (`envelopePanel`): its layer (one column
 * whose body is the only scroller), the rights rows, then the category
 * group with the vendor tables (a phone opens a category's vendors as a
 * sheet), the regime's legal link, and the settings actions or Done in its
 * footer. The parts, class names and stylesheets come from the dialog
 * module (`inth.choices-dialog.js` on a script tag), so it loads when it
 * first opens, as the contract-1 dialog does, and has its DOM.
 *
 * @packageDocumentation
 * @internal
 */

import type { LegalLinks } from '@inth/sdk-core';
import { SURFACE_ROOT_ATTRIBUTE } from '@inth/sdk-core/runtime/page-globals';
import type { SurfaceHost } from '@inth/sdk-ui/utils/envelope-controller';
import { panelVendorSheet } from '@inth/sdk-ui/utils/envelope-primitives';
import type { SurfaceAction } from '@inth/sdk-ui/utils/envelope-surface';
import { resolveLegalLinkEntries } from '@inth/sdk-ui/utils/legal-links';

import type * as DialogModule from '../dialog/dialog';
import { cx, el } from '../parts/el';
import type { PartChild, PartRef } from '../parts/el';
import {
	actionGroups,
	sessionCategoryGroup,
	sessionLegalLinks,
	sessionRightsRows,
} from './session-parts';
import type { SessionEnv, SessionViews } from './session-parts';

/** The dialog module's parts the session dialog draws with. */
export type SessionDialogModule = Pick<
	typeof DialogModule,
	| 'createCategoryGroupView'
	| 'createRightsRowView'
	| 'doneButton'
	| 'layer'
	| 'presentation'
	| 'rightsRowTestIds'
>;

/** The phone sheet showing: a category's vendors, kept while it leaves. */
export interface SessionDialogSheet {
	/** The category's key (`PanelCategory.key`). */
	category: string;
	closing: boolean;
}

/** What one render of the dialog takes. */
export interface SessionDialogParams {
	env: SessionEnv;
	module: SessionDialogModule;
	views: SessionViews;
	host: SurfaceHost;
	phone: boolean;
	idPrefix: string;
	/** The host's legal links. */
	legalLinks: LegalLinks | undefined;
	/** The "Saved" cue's count; above 0 it shows beside Done. */
	cue: number;
	/** Called after a rights row recorded a choice, for the cue. */
	onRecorded: () => void;
	announce: (text: string) => void;
	sheet: SessionDialogSheet | null;
	openSheet: (category: string, opener: string) => void;
	closeSheet: () => void;
	rerender: () => void;
	refs: {
		card: PartRef;
		title: PartRef;
		body: PartRef;
		status: PartRef;
		sheet: PartRef;
		sheetTitle: PartRef;
		sheetBody: PartRef;
		sheetStatus: PartRef;
	};
}

/** The footer button test ids, as #145's dialog names them. */
const DIALOG_BUTTON: Record<SurfaceAction, string> = {
	accept: 'consent-dialog-accept-all',
	customize: 'consent-dialog-customize-button',
	dismiss: 'consent-dialog-dismiss-button',
	reject: 'consent-dialog-reject-all',
	save: 'consent-dialog-save-button',
};

/** The dialog for one render; `mountSessionUI` morphs it and runs its effects. */
// oxlint-disable-next-line max-lines-per-function -- The tree mirrors `createConsentDialog`'s.
export const buildSessionDialog = function buildSessionDialog(
	params: SessionDialogParams
): HTMLElement {
	const { env, host, module, refs } = params;
	const { noStyle, state } = env;
	const { slots, text } = state;
	const styles = module.presentation.classes;
	const { slot } = env.view.ctx;
	const prefix = params.idPrefix;
	const settings = () => env.now().actions;
	// Settings that stage choices until Save read as the EU's; rights alone,
	// applied one by one, close with Done (as React's dialog decides).
	const eu = state.settings?.orderedActions.includes('save') === true;
	const sheetOpen = Boolean(params.sheet && !params.sheet.closing);
	const close = () => env.controller.closeSettings(host);

	// The footer shows the regime's one link: the Cookie Policy for the
	// EU, the Privacy Policy for the US, labelled from the pack.
	const legalKey = eu ? 'cookiePolicy' : 'privacyPolicy';
	const links = sessionLegalLinks(state, env.session, params.legalLinks, [
		legalKey,
	]);
	const [legal] = resolveLegalLinkEntries(
		links.legalLinks,
		links.keys,
		links.labels
	);
	const legalLink = legal
		? el(
				'a',
				{
					class: cx(noStyle, styles.quietLink),
					'data-testid': `consent-dialog-legal-link-${legalKey}`,
					href: legal.href,
					rel: legal.rel,
					target: legal.target,
				},
				legal.label
			)
		: el('span');

	// Contract 1's rights rows first (Opt out / Allow, the two-step lift as
	// their confirmation), then its category group with the vendor tables.
	// With both, each section takes the pack's heading.
	const sections = state.rightEntries.length > 0 && state.rowViews.length > 0;
	const heading = (which: 'rights' | 'choices') =>
		sections
			? el(
					'h3',
					{
						class: cx(noStyle, styles.rightTitle),
						'data-testid': `consent-dialog-heading-${which}`,
					},
					slots[`dialog.heading.${which}`]
				)
			: null;
	const body: PartChild[] = [
		heading('rights'),
		...sessionRightsRows(env, {
			announce: params.announce,
			idPrefix: `${prefix}-main`,
			module,
			onRecorded: params.onRecorded,
			slotKey: 'consentDialogRightsRow',
			surface: 'consent-dialog',
			views: params.views,
		}),
		heading('choices'),
		...sessionCategoryGroup(env, {
			idPrefix: `${prefix}-main`,
			module,
			onOpenVendors: params.openSheet,
			rerender: params.rerender,
			slotKey: 'consentDialogCategoryGroup',
			stale: true,
			surface: 'consent-dialog',
			vendorTableSlotKey: 'consentDialogVendorTable',
			vendors: params.phone ? 'sheet' : 'accordion',
			view: params.views.categories('dialog'),
		}),
	];

	const footerActions =
		eu && state.settings
			? el(
					'div',
					{ class: cx(noStyle, styles.footerActions) },
					...actionGroups(env, {
						actions: state.settings,
						groupClass: styles.footerActions,
						groupTestId: undefined,
						// Reject and Accept read as a quiet pair beside Save, as
						// #145's dialog draws them.
						look: (action) =>
							action === 'save'
								? undefined
								: { mode: 'stroke', variant: 'neutral' },
						onAction: (action) => settings().act(action, host),
						primary: (action) => action === 'save',
						// Enabled whenever pressing Save would record at least one act.
						saveDisabled: !state.canSave,
						saveSlot: 'consentDialogSaveButton',
						shows: (action) =>
							action === 'accept' || action === 'reject' || action === 'save',
						testId: (action) => DIALOG_BUTTON[action],
						wrapEqualOnly: true,
					})
				)
			: el(
					'div',
					{ class: cx(noStyle, styles.footerActions) },
					...module.doneButton(env.view, {
						cue: params.sheet ? 0 : params.cue,
						cueLabel: slots['dialog.saved-cue'],
						label: slots['dialog.done'],
						onClick: close,
						testId: 'consent-dialog-done',
					})
				);

	// A locked right's note replaces the intro, as the GPC note does (LAY-04).
	const rightLocked = state.rightEntries.some(
		({ control }) =>
			control.disabled === true && state.text.noteOf(control) !== null
	);
	const intro = !eu && rightLocked ? null : slots['dialog.intro'] || null;

	// The phone sheet on top: a category's vendors, worded from the pack,
	// over the envelope's rows for that category. Its ids carry their own
	// prefix (SR-05).
	let sheet: HTMLElement | null = null;
	if (params.sheet) {
		const sheetPrefix = `${prefix}-sheet`;
		const sheetCopy = panelVendorSheet(state, params.sheet.category);
		sheet = module.layer({
			bodyRef: refs.sheetBody,
			children: sessionCategoryGroup(env, {
				idPrefix: sheetPrefix,
				module,
				only: params.sheet.category,
				rerender: params.rerender,
				slotKey: 'consentDialogCategoryGroup',
				stale: false,
				surface: 'consent-dialog',
				vendorTableSlotKey: 'consentDialogVendorTable',
				vendors: 'inline',
				view: params.views.categories('dialog-sheet'),
			}),
			closeLabel: sheetCopy.close,
			closing: params.sheet.closing,
			depth: 0,
			env: env.view,
			eu,
			footer: [
				el('span', { class: cx(noStyle, styles.footerNote) }, sheetCopy.note),
				el(
					'div',
					{ class: cx(noStyle, styles.footerActions) },
					...module.doneButton(env.view, {
						cue: 0,
						cueLabel: slots['dialog.saved-cue'],
						label: slots['dialog.done'],
						onClick: params.closeSheet,
						testId: 'consent-dialog-sheet-done',
					})
				),
			],
			idPrefix: sheetPrefix,
			intro: sheetCopy.intro,
			layerRef: refs.sheet,
			nested: true,
			onClose: params.closeSheet,
			sheetId: `vendors:${params.sheet.category}`,
			statusRef: refs.sheetStatus,
			title: sheetCopy.title,
			titleRef: refs.sheetTitle,
			top: true,
		});
	}

	// The root's `data-inth-surface` marks the surface for the render
	// check too (`mountSessionUI` binds it as `surface`).
	return slot(
		el(
			'div',
			{
				[SURFACE_ROOT_ATTRIBUTE]: 'dialog',
				class: cx(noStyle, styles.backdrop),
				// The site's container from the envelope, as placed on desktop.
				'data-container': state.layout?.desktop.placement,
				// Phone sheets take the envelope's phone edge style.
				'data-edge-style': state.layout?.phone.edgeStyle ?? 'inset',
				'data-layout': params.phone ? 'phone' : 'desktop',
				'data-regime': eu ? 'eu' : 'us',
				'data-testid': 'consent-dialog-root',
				dir: text.dir,
				// Contract 2: the surface is in the session's language (§5.4).
				lang: text.language,
			},
			module.layer({
				bodyRef: refs.body,
				children: body,
				closeLabel: slots['dialog.close'],
				closing: false,
				depth: sheetOpen ? 1 : 0,
				env: env.view,
				eu,
				footer: [legalLink, footerActions],
				idPrefix: `${prefix}-main`,
				intro,
				layerRef: refs.card,
				nested: false,
				onClose: close,
				statusRef: refs.status,
				title: slots['dialog.title'],
				titleRef: refs.title,
				top: !sheetOpen,
			}),
			sheet
		),
		['consentDialogOverlay', 'consentDialog']
	);
};
