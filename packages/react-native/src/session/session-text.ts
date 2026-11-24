/**
 * The words a contract-2 surface shows, from the wording `/init` sent.
 *
 * Slots are `firstLayer.*` for the first layer and `control.<control id>`
 * for a control's label; a right link's title is the pack's, per language,
 * on the control itself. A locked slot is legal text: no prop or fallback
 * may replace it. Text is shown as the server compiled it; the session
 * records the same slots with no variables, so nothing is substituted here.
 */

import { isProduction } from '../native/client';
import type { EnvelopeControl } from '../protocol/snapshot';
import type { ConsentSession, SessionWording } from './types';

/** One slot's text and whether the pack locked it. */
export interface SessionSlotText {
	readonly text: string;
	readonly locked: boolean;
	/** The language the text is in; locked legal text may keep its own. */
	readonly lang: string;
}

/** The text of the session's current wording. */
export interface SessionText {
	/** The language the server chose. */
	readonly language: string;
	/** A slot's text, or `undefined` when the wording has no such slot. */
	readonly slot: (id: string) => SessionSlotText | undefined;
	/** A control's label, or `undefined` when the wording has none. */
	readonly control: (control: EnvelopeControl) => SessionSlotText | undefined;
}

const texts = new WeakMap<SessionWording, SessionText>();

const createText = function createText(wording: SessionWording): SessionText {
	const slots = new Map(
		wording.slots.map(([id, text, locked, lang]) => [
			id,
			{ lang, locked, text },
		])
	);
	const slot = (id: string): SessionSlotText | undefined => slots.get(id);
	return {
		control(control) {
			const title =
				control.titles?.[wording.language] ?? control.titles?.[wording.default];
			if (title !== undefined) {
				return { lang: wording.language, locked: true, text: title };
			}
			return slot(`control.${control.id}`);
		},
		language: wording.language,
		slot,
	};
};

/**
 * The text view of a session's wording, `null` before the first `/init`.
 *
 * @param session - The session.
 * @returns The text view; the same object while the wording is unchanged.
 */
export const sessionText = function sessionText(
	session: ConsentSession
): SessionText | null {
	const wording = session.view?.wording;
	if (wording === undefined) {
		return null;
	}
	let text = texts.get(wording);
	if (text === undefined) {
		text = createText(wording);
		texts.set(wording, text);
	}
	return text;
};

const warnedLocked = new Set<string>();

/**
 * A label for a control: the wording's when it has one, else `fallback`.
 *
 * The server compiles every slot an envelope needs, so a locked control
 * without wording is a server fault; it shows the fallback and says so in
 * development rather than render a slot id.
 *
 * @param text - The session's text view.
 * @param control - The control.
 * @param fallback - The package's own copy.
 * @returns The label to render.
 */
export const controlLabel = function controlLabel(
	text: SessionText | null,
	control: EnvelopeControl,
	fallback: string
): string {
	const own = text?.control(control);
	if (own !== undefined) {
		return own.text;
	}
	if (
		control.locked &&
		text !== null &&
		!warnedLocked.has(control.id) &&
		!isProduction()
	) {
		warnedLocked.add(control.id);
		console.warn(
			`Inth: the wording has no text for the locked control "${control.id}"; showing the package's own label.`
		);
	}
	return fallback;
};
