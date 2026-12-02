/**
 * The words a contract-2 surface shows, from the wording `/init` sent.
 *
 * Every word comes from the pack's template set: the named slots the stock
 * surfaces render (`SURFACE_SLOTS`), and one label per envelope control
 * (`controlLabelSlot`), with a purpose's description and a row's note. A
 * right link's title is the pack's, per language, on the control itself. A
 * locked slot is legal text: no prop or fallback may replace it. Nothing
 * here falls back to package copy: a slot the wording lacks renders empty
 * and is reported as a development error. Every slot is formatted by the
 * session with the variables its acts record as their wording inputs, so
 * what is shown is what is recorded.
 */

import { isProduction } from '../native/create-consent-client';
import type { EnvelopeControl } from '../protocol/consent-snapshot.model';
import { reportDiagnostic } from './diagnostics';
import {
	controlDescriptionSlot,
	controlLabelSlot,
	controlNoteSlot,
} from './surface-slots';
import type { SurfacePanelSlot, SurfaceSlot } from './surface-slots';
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
	/** A named slot's text; empty, and reported, when the wording lacks it. */
	readonly ui: (slot: SurfaceSlot) => string;
	/**
	 * A control's label; empty, and reported, when the wording lacks it. A
	 * locked control's missing label is reported by {@link lockedWording}.
	 */
	readonly label: (control: EnvelopeControl) => string;
	/**
	 * A persistent link's label. A right link carrying the California privacy
	 * options icon (`ca-privacy-options`) reads `link.privacy-choices` when
	 * present and non-empty, falling back to {@link SessionText.label}. Every
	 * other control uses {@link SessionText.label}.
	 */
	readonly persistentLinkLabel: (control: EnvelopeControl) => string;
	/** A purpose switch's description; empty for any other control. */
	readonly description: (control: EnvelopeControl) => string;
	/** The note under a row: a guardian's step or why the switch is locked. */
	readonly note: (control: EnvelopeControl) => string;
	/**
	 * A Privacy Choices panel slot with its `{name}` variables filled in
	 * ({@link fillTemplate}); empty, and reported, when the wording lacks it.
	 */
	readonly panel: (
		slot: SurfacePanelSlot,
		variables?: Readonly<Record<string, string | number>>
	) => string;
}

/**
 * Fill a panel template's `{name}` variables, reading ICU's `''` (a quote)
 * and `'{'` / `'}'` (a literal brace) escapes, as the web panel does. A
 * variable the caller does not pass stays as written.
 *
 * @param template - The slot's raw template.
 * @param variables - The values to put in.
 * @returns The text.
 */
export const fillTemplate = function fillTemplate(
	template: string,
	variables: Readonly<Record<string, string | number>> = {}
): string {
	return template.replaceAll(
		/'(?<quoted>[{}])'|''|\{\s*(?<name>\w+)\s*\}/gu,
		(match, ...rest: unknown[]) => {
			const groups = rest.at(-1) as { quoted?: string; name?: string };
			if (groups.quoted !== undefined) {
				return groups.quoted;
			}
			if (groups.name === undefined) {
				return "'";
			}
			return Object.hasOwn(variables, groups.name)
				? String(variables[groups.name])
				: match;
		}
	);
};

const missingReported = new WeakMap<ConsentSession, Set<string>>();

/**
 * Report a slot the stock surfaces need and the wording lacks: once per
 * session and slot, to `console.error` in development and to the session's
 * `onDiagnostic` as `wording-missing` in production. Nothing stands in for
 * it: the pack supplies every word the visitor sees.
 *
 * @param session - The session.
 * @param slot - The slot.
 */
export const reportMissingSlot = function reportMissingSlot(
	session: ConsentSession,
	slot: string
): void {
	let seen = missingReported.get(session);
	if (seen === undefined) {
		seen = new Set();
		missingReported.set(session, seen);
	}
	if (seen.has(slot)) {
		return;
	}
	seen.add(slot);
	if (isProduction()) {
		reportDiagnostic(session, 'wording-missing', [slot]);
	} else {
		console.error(
			`Inth: ${slot}: no pack wording for this slot. Every word a contract-2 surface shows comes from the policy pack; the surface renders it empty.`
		);
	}
};

const texts = new WeakMap<
	SessionWording,
	{ readonly formatter: number; readonly text: SessionText }
>();

/** How many times each session's wording formatter was replaced. */
const formatters = new WeakMap<ConsentSession, number>();

/**
 * Drop the text formatted before a session's wording formatter changed, so
 * the next read formats every slot again.
 *
 * @param session - The session whose formatter changed.
 */
export const wordingFormatterChanged = function wordingFormatterChanged(
	session: ConsentSession
): void {
	formatters.set(session, (formatters.get(session) ?? 0) + 1);
};

const createText = function createText(
	session: ConsentSession,
	wording: SessionWording
): SessionText {
	const slots = new Map<string, SessionSlotText | undefined>();
	const slot = (id: string): SessionSlotText | undefined => {
		if (!slots.has(id)) {
			slots.set(id, session.slotText(id) ?? undefined);
		}
		return slots.get(id);
	};
	const required = (id: string): string => {
		const found = slot(id);
		if (found === undefined) {
			reportMissingSlot(session, id);
			return '';
		}
		return found.text;
	};
	const control = (each: EnvelopeControl): SessionSlotText | undefined => {
		const title =
			each.titles?.[wording.language] ?? each.titles?.[wording.default];
		if (title !== undefined) {
			return { lang: wording.language, locked: true, text: title };
		}
		return slot(controlLabelSlot(each));
	};
	const label = (each: EnvelopeControl): string => {
		const found = control(each);
		if (found !== undefined) {
			return found.text;
		}
		if (!each.locked) {
			reportMissingSlot(session, controlLabelSlot(each));
		}
		return '';
	};
	return {
		control,
		description(each) {
			const id = controlDescriptionSlot(each);
			return id === null ? '' : required(id);
		},
		label,
		language: wording.language,
		note(each) {
			const id = controlNoteSlot(each);
			return id === null ? '' : required(id);
		},
		panel(id, variables) {
			const row = wording.slots.find(([each]) => each === id);
			if (row === undefined) {
				reportMissingSlot(session, id);
				return '';
			}
			return fillTemplate(row[1], variables);
		},
		persistentLinkLabel(each) {
			if (each.kind === 'right-link' && each.icon === 'ca-privacy-options') {
				const privacyChoices = slot('link.privacy-choices');
				if (privacyChoices !== undefined && privacyChoices.text !== '') {
					return privacyChoices.text;
				}
			}
			return label(each);
		},
		slot,
		ui: required,
	};
};

/**
 * The text view of a session's wording, `null` before the first `/init`.
 *
 * @param session - The session.
 * @returns The text view; the same object while the wording and its
 * formatter are unchanged.
 */
export const sessionText = function sessionText(
	session: ConsentSession
): SessionText | null {
	const wording = session.view?.wording;
	if (wording === undefined) {
		return null;
	}
	const formatter = formatters.get(session) ?? 0;
	const cached = texts.get(wording);
	if (cached?.formatter === formatter) {
		return cached.text;
	}
	const text = createText(session, wording);
	texts.set(wording, { formatter, text });
	return text;
};

/**
 * A control's label from the pack's wording; empty (and reported) when the
 * wording has none. No package copy stands in for it. A locked control is
 * never labelled from here without its wording: a surface checks
 * {@link lockedWording} first.
 *
 * @param text - The session's text view.
 * @param control - The control.
 * @returns The label to render.
 */
export const controlLabel = (
	text: SessionText | null,
	control: EnvelopeControl
): string => text?.label(control) ?? '';

/**
 * A persistent link's label from the wording. A right link carrying the
 * California privacy options icon (`ca-privacy-options`) reads
 * `link.privacy-choices` when present and non-empty, falling back to
 * {@link controlLabel}. Every other control uses {@link controlLabel}.
 *
 * @param text - The session's text view.
 * @param control - The control.
 * @returns The label to render.
 */
export const persistentLinkLabel = (
	text: SessionText | null,
	control: EnvelopeControl
): string => text?.persistentLinkLabel(control) ?? '';

/**
 * A named slot's text from the pack's wording; empty (and reported) when the
 * wording has none.
 *
 * @param text - The session's text view.
 * @param slot - The slot.
 * @returns The text to render.
 */
export const uiText = (text: SessionText | null, slot: SurfaceSlot): string =>
	text?.ui(slot) ?? '';

/**
 * Whether a control is locked and the wording lacks its text. Such a control
 * renders nothing a person could press: no package copy stands in for legal
 * text.
 *
 * @param text - The session's text view.
 * @param control - The control.
 * @returns `true` when its locked text is missing.
 */
export const lockedTextMissing = (
	text: SessionText | null,
	control: EnvelopeControl
): boolean => control.locked && text?.control(control) === undefined;

/**
 * The slots under a prefix (`settingsLink.` for the settings link's notice),
 * in slot order, formatted as the session records them.
 *
 * @param session - The session.
 * @param text - Its text view.
 * @param prefix - The slot prefix.
 * @returns Each slot's id and text.
 */
export const slotsUnder = function slotsUnder(
	session: ConsentSession,
	text: SessionText | null,
	prefix: string
): readonly (readonly [string, SessionSlotText])[] {
	const ids = (session.view?.wording.slots ?? [])
		.map(([id]) => id)
		.filter((id) => id.startsWith(prefix))
		.sort();
	return ids.flatMap((id) => {
		const slot = text?.slot(id);
		return slot === undefined ? [] : [[id, slot] as const];
	});
};

const reported = new WeakMap<ConsentSession, Set<string>>();

/**
 * Whether every locked control a surface shows has the pack's wording.
 *
 * A locked label is legal text, so the package's own copy never stands in
 * for it silently. A missing one is an error: in development it goes to
 * `console.error` (the red-box overlay), in production to the session's
 * `onDiagnostic` as `locked-wording-missing`. The surface still renders,
 * but takes no delivery credit while it lacks the pack's words.
 *
 * @param session - The session.
 * @param text - Its text view.
 * @param controls - The controls the surface shows.
 * @returns `true` when nothing locked is missing its wording.
 */
export const lockedWording = function lockedWording(
	session: ConsentSession,
	text: SessionText | null,
	controls: readonly EnvelopeControl[]
): boolean {
	const missing = controls.filter(
		(control) => control.locked && text?.control(control) === undefined
	);
	if (missing.length === 0) {
		return true;
	}
	let seen = reported.get(session);
	if (seen === undefined) {
		seen = new Set();
		reported.set(session, seen);
	}
	const fresh = missing.filter((control) => !seen.has(control.id));
	if (fresh.length > 0) {
		for (const control of fresh) {
			seen.add(control.id);
		}
		const ids = fresh.map((control) => control.id);
		if (isProduction()) {
			reportDiagnostic(session, 'locked-wording-missing', ids);
		} else {
			console.error(
				`Inth: the wording has no text for the locked controls ${ids.map((id) => `"${id}"`).join(', ')}. Locked text comes from the pack and cannot be replaced; the surface takes no delivery credit until the server sends it.`
			);
		}
	}
	return false;
};
