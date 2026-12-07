/**
 * The wording slots the stock surfaces render under contract 2, and the slot
 * each envelope control reads its label, description and note from.
 *
 * These copy `@inth/policies/templates` (whose entry carries the stock
 * translations, so it stays out of the app bundle); a test keeps them equal.
 * Every word a contract-2 surface shows is one of these slots, formatted
 * from the pack's template set. None has package copy behind it.
 */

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
] as const;

/** A named slot the stock surfaces render. */
export type SurfaceSlot = (typeof SURFACE_SLOTS)[number];

/**
 * The Privacy Choices panel's slots (the same as `STOCK_PANEL_SLOTS`): the
 * always-on row, the rights row's options and its confirmation, and the
 * vendor table. Some take variables the panel fills (`{count}`,
 * `{category}`, `{vendor}`), so they are read with `SessionText.panel`,
 * never `ui`. The native screens receive none of them.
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
] as const;

/** A slot only the Privacy Choices panel renders. */
export type SurfacePanelSlot = (typeof SURFACE_PANEL_SLOTS)[number];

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
 *
 * @param control - The control.
 * @returns Its label slot.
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

/**
 * A purpose switch's description slot (`controlDescriptionSlot`); other
 * controls have none.
 *
 * @param control - The control.
 * @returns Its description slot, or `null`.
 */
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
 * step in the person's own session, or why a switch is locked.
 *
 * @param control - The control.
 * @returns Its note slot, or `null`.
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
