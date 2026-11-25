/**
 * The wording slots the stock UI renders under contract 2, and the slot each
 * envelope control reads its label, description and note from. These copy
 * `@inth/policy-packs/templates` (whose entry carries the stock
 * translations, so it stays out of the browser); a test keeps them equal.
 * Every word a contract-2 surface shows is one of these slots, formatted
 * from the pack's template set. None has SDK copy behind it.
 */

import type { StockUiSlot } from '@inth/policy-packs/templates';

/** A named slot the stock UI renders, as `STOCK_UI_SLOTS` lists it. */
export type SurfaceSlot = StockUiSlot;

/** Every named slot, in template order (the same as `STOCK_UI_SLOTS`). */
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
	'control.lift',
	'confirm.lift',
	'confirm.lift.yes',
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
