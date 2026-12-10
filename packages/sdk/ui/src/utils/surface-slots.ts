/**
 * The wording slots the stock UI renders under contract 2, and the slot each
 * envelope control reads its label, description and note from. These copy
 * `@inth/policies/templates` (whose entry carries the stock
 * translations, so it stays out of the browser); a test keeps them equal.
 * Every word a contract-2 surface shows is one of these slots, formatted
 * from the pack's template set. None has SDK copy behind it.
 */

import type { StockPanelSlot, StockUiSlot } from '@inth/policies/templates';
import { translations as en } from '@inth/sdk-translations/en';

/** A named slot the stock UI renders, as `STOCK_UI_SLOTS` lists it. */
export type SurfaceSlot = Exclude<StockUiSlot, StockPanelSlot>;

/** A slot only the Privacy Choices panel renders, as `STOCK_PANEL_SLOTS` lists it. */
export type SurfacePanelSlot = StockPanelSlot;

/**
 * Every named slot read with `SurfaceText.ui`, in template order:
 * `STOCK_UI_SLOTS` without the panel's (`SURFACE_PANEL_SLOTS`), which
 * take variables and are read with `SurfaceText.panel`.
 */
export const SURFACE_SLOTS = [
	'firstLayer.title',
	'firstLayer.body',
	'noticeAtCollection.title',
	'settingsLink.label',
	'control.accept-all',
	'control.reject-all',
	'control.settings-link',
	'control.acknowledge',
	'control.close',
	'control.save',
	'control.signal-status',
	'status.exercised',
	'control.opt-back-in',
	'confirm.opt-back-in',
	'confirm.opt-back-in.yes',
	'control.cancel',
	'note.needs-guardian',
	'note.stale-view',
	'note.signal-active',
	'note.right-exercised',
	'note.prohibited',
	'links.label',
	'link.privacy-policy',
	'link.cookie-policy',
	'link.privacy-choices',
	'trigger.label',
	'dialog.title',
	'dialog.intro',
	'dialog.close',
	'dialog.done',
	'dialog.saved-cue',
	'dialog.heading.rights',
	'dialog.heading.choices',
	'announce.saved',
	'announce.rejected',
	'announce.expanded',
] as const satisfies readonly SurfaceSlot[];

/**
 * The Privacy Choices panel's slots (the same as `STOCK_PANEL_SLOTS`): the
 * always-on row, the rights row's options and the vendor table. Some take
 * variables the panel fills (`{count}`, `{category}`, `{vendor}`), so they
 * are read with `SurfaceText.panel`, never `ui`.
 */
export const SURFACE_PANEL_SLOTS = [
	'necessary.title',
	'necessary.description',
	'status.always-on',
	'right.option.protect',
	'right.option.allow',
	'confirm.opt-back-in.description',
	'vendors.view',
	'vendors.view-one',
	'vendors.hide',
	'vendors.hide-one',
	'vendors.for',
	'vendors.on-count',
	'vendors.table',
	'vendors.column.vendor',
	'vendors.column.purpose',
	'vendors.column.policy',
	'vendors.column.switch',
	'vendors.policy',
	'vendors.close',
	'vendors.sheet-intro',
	'dialog.sheet-note',
] as const satisfies readonly SurfacePanelSlot[];

/** The control fields the slot lookups read. */
export interface SlotControl {
	readonly id: string;
	readonly kind: string;
	readonly purposes?: readonly string[];
	readonly actor?: string;
	readonly lockReason?: string;
}

/**
 * The slot a control's label is in (`controlLabelSlot`): the notice slots
 * for the notice at collection and the persistent settings link, else
 * `control.<id>`.
 */
export const controlLabelSlot = function controlLabelSlot(
	control: Pick<SlotControl, 'id' | 'kind'>
): string {
	if (control.kind === 'notice-at-collection-link') {
		return 'noticeAtCollection.title';
	}
	return control.id === 'links:settings'
		? 'settingsLink.label'
		: `control.${control.id}`;
};

/** A purpose switch's description slot (`controlDescriptionSlot`); other controls have none. */
export const controlDescriptionSlot = function controlDescriptionSlot(
	control: SlotControl
): string | null {
	const [purpose] = control.purposes ?? [];
	return control.kind === 'purpose-switch' && purpose !== undefined
		? `control.purpose:${purpose}.description`
		: null;
};

/**
 * The note a row shows under its switch (`controlNoteSlot`): a guardian
 * step in the person's own session, or why a switch is locked (§4.2).
 */
export const controlNoteSlot = function controlNoteSlot(
	control: SlotControl
): SurfaceSlot | null {
	if (
		(control.kind === 'consent-step' && control.actor === 'guardian') ||
		control.lockReason === 'needs-guardian'
	) {
		return 'note.needs-guardian';
	}
	switch (control.lockReason) {
		case 'signal-active':
			return 'note.signal-active';
		case 'right-exercised':
			return 'note.right-exercised';
		case 'prohibited':
			return 'note.prohibited';
		default:
			return null;
	}
};

/**
 * Stock English fallback for every known wording slot, reused from
 * `@inth/sdk-translations/en` (already bundled in core) plus the slots that
 * have no key there. Used only when a wording pack did not send a slot;
 * a slot sent empty by the pack stays empty.
 */
const { optOut, privacyChoices: pc, trigger } = en;

const STOCK_ENGLISH_FALLBACK: Readonly<Record<string, string | undefined>> = {
	'announce.expanded': pc?.panelExpanded,
	'announce.rejected': 'Optional uses turned off.',
	'announce.saved': 'Choices saved.',
	'confirm.opt-back-in': 'Confirm that you want to opt back in.',
	'confirm.opt-back-in.description': optOut?.optInDescription,
	'confirm.opt-back-in.yes': 'Confirm',
	'control.accept-all': pc?.acceptAll,
	'control.acknowledge': en.common.acknowledge,
	'control.cancel': pc?.confirmKeepOptedOut,
	'control.close': pc?.close,
	'control.opt-back-in': optOut?.optInConfirm,
	'control.purpose:analytics': en.consentTypes.analytics.title,
	'control.purpose:analytics.description':
		en.consentTypes.analytics.description,
	'control.purpose:experience': en.consentTypes.experience.title,
	'control.purpose:experience.description':
		en.consentTypes.experience.description,
	'control.purpose:functionality': en.consentTypes.functionality.title,
	'control.purpose:functionality.description':
		en.consentTypes.functionality.description,
	'control.purpose:marketing': en.consentTypes.marketing.title,
	'control.purpose:marketing.description':
		en.consentTypes.marketing.description,
	'control.purpose:necessary': en.consentTypes.necessary.title,
	'control.purpose:necessary.description':
		en.consentTypes.necessary.description,
	'control.reject-all': pc?.rejectAll,
	'control.save': pc?.saveChoices,
	'control.settings-link': en.common.customize,
	'control.signal-status': 'Opt-Out Request Honored',
	'dialog.close': pc?.close,
	'dialog.done': pc?.done,
	'dialog.heading.choices': 'Your choices',
	'dialog.heading.rights': 'Your rights',
	'dialog.intro': en.consentManagerDialog.description,
	'dialog.saved-cue': pc?.savedCue,
	'dialog.sheet-note': pc?.saveInSettings,
	'dialog.title': pc?.euDialogTitle,
	'firstLayer.body': en.cookieBanner.description,
	'firstLayer.title': pc?.optInTitle,
	'link.cookie-policy': en.legalLinks.cookiePolicy,
	'link.privacy-choices': en.rights.privacyChoices,
	'link.privacy-policy': en.legalLinks.privacyPolicy,
	'links.label': 'Privacy links',
	'necessary.description': en.consentTypes.necessary.description,
	'necessary.title': en.consentTypes.necessary.title,
	'note.needs-guardian': 'Needs a parent or guardian',
	'note.prohibited': 'Not available where you are.',
	'note.right-exercised': 'Off because you opted out.',
	'note.signal-active': optOut?.lockedByGpc,
	'note.stale-view':
		'A choice changed since you opened this. Review and save again.',
	'noticeAtCollection.title': 'Notice at Collection',
	'right.option.allow': pc?.allow,
	'right.option.protect': pc?.optOutOption,
	'settingsLink.label': pc?.euDialogTitle,
	'status.always-on': pc?.alwaysOn,
	'status.exercised': 'Request honored',
	'trigger.label': trigger?.label,
	'vendors.close': pc?.vendorsClose,
	'vendors.column.policy': pc?.policyColumn,
	'vendors.column.purpose': pc?.purposeColumn,
	'vendors.column.switch': pc?.switchColumn,
	'vendors.column.vendor': pc?.vendorColumn,
	'vendors.for': pc?.vendorsFor,
	'vendors.hide': pc?.vendorsHide,
	'vendors.hide-one': pc?.vendorsHideOne,
	'vendors.on-count': pc?.vendorsOnCount,
	'vendors.policy': pc?.vendorPolicy,
	'vendors.sheet-intro': pc?.nestedSheetNote,
	'vendors.table': pc?.vendorsTable,
	'vendors.view': pc?.vendorsView,
	'vendors.view-one': pc?.vendorsViewOne,
};

/** Stock English fallback for a slot missing from the wording pack, or `undefined`. */
export const fallbackEnglishSlot = (id: string): string | undefined =>
	Object.hasOwn(STOCK_ENGLISH_FALLBACK, id)
		? STOCK_ENGLISH_FALLBACK[id]
		: undefined;
