/**
 * Switches staged on a contract-2 settings screen until Save.
 *
 * The session's own `set` stages into a draft it does not expose and cannot
 * drop, so a screen that shows staged values, or resets them, stages here
 * instead and hands the values to `session.set` only as part of `save`.
 * Nothing is recorded before then.
 */

import type { PressResult } from '../protocol/commit';
import type { EnvelopeControl } from '../protocol/snapshot';
import type { ConsentSession, PressOptions } from './types';

/** The kinds a settings Save commits; every other control acts on press. */
export const DRAFT_KINDS: ReadonlySet<EnvelopeControl['kind']> = new Set([
	'purpose-switch',
	'operation-switch',
	'separate-switch',
]);

/** Staged values, by control id. */
export type SessionDraftValues = ReadonlyMap<string, boolean>;

/** A draft over one session. */
export interface SessionDraft {
	readonly session: ConsentSession;
	/** Staged values; a new map after every change. */
	readonly getValues: () => SessionDraftValues;
	readonly subscribe: (listener: () => void) => () => void;
	/** Stage a switch. Controls a Save does not commit are ignored. */
	readonly set: (control: string, value: boolean) => void;
	/** Drop every staged value. */
	readonly reset: () => void;
	/**
	 * Commit the staged values, plus `confirm` (the switches on screen, at
	 * the value they show), in one save. Staged values clear once it is
	 * recorded and stay for a retry when it is not.
	 */
	readonly save: (
		options?: PressOptions,
		confirm?: readonly EnvelopeControl[]
	) => Promise<PressResult>;
}

const controlOf = function controlOf(
	session: ConsentSession,
	id: string
): EnvelopeControl | undefined {
	return session.envelope?.controls.find((control) => control.id === id);
};

/**
 * What a switch shows: its staged value, else its saved one. `unanswered`
 * shows off, and a gate stays closed until the person answers.
 *
 * @param control - The switch.
 * @param values - Staged values.
 * @returns The position to render.
 */
export const shownValue = function shownValue(
	control: EnvelopeControl,
	values: SessionDraftValues
): boolean {
	return values.get(control.id) ?? control.value === true;
};

/**
 * Create a draft over `session`.
 *
 * @param session - The session it saves through.
 * @returns The draft.
 */
export const createSessionDraft = function createSessionDraft(
	session: ConsentSession
): SessionDraft {
	let values: SessionDraftValues = new Map();
	const listeners = new Set<() => void>();
	const publish = (next: SessionDraftValues): void => {
		values = next;
		for (const listener of [...listeners]) {
			listener();
		}
	};
	return {
		getValues: () => values,
		reset() {
			if (values.size > 0) {
				publish(new Map());
			}
		},
		async save(options, confirm = []) {
			const staged = new Map(values);
			// Turning a parent off refuses what is nested under it (D23), so an
			// untouched parent is not confirmed off over a child turned on.
			const holding = new Set<string>();
			for (const [id, value] of values) {
				let parent = value ? controlOf(session, id)?.parent : undefined;
				while (parent !== undefined) {
					holding.add(parent);
					parent = controlOf(session, parent)?.parent;
				}
			}
			for (const control of confirm) {
				if (
					DRAFT_KINDS.has(control.kind) &&
					control.disabled !== true &&
					!values.has(control.id) &&
					!holding.has(control.id)
				) {
					staged.set(control.id, shownValue(control, staged));
				}
			}
			for (const [id, value] of staged) {
				if (controlOf(session, id) !== undefined) {
					session.set(id, value);
				}
			}
			const result = await session.save(options);
			if (result.ok) {
				publish(new Map());
			}
			return result;
		},
		session,
		set(control, value) {
			const target = controlOf(session, control);
			if (
				target === undefined ||
				!DRAFT_KINDS.has(target.kind) ||
				target.disabled === true ||
				values.get(control) === value
			) {
				return;
			}
			publish(new Map(values).set(control, value));
		},
		subscribe(listener) {
			listeners.add(listener);
			return () => {
				listeners.delete(listener);
			};
		},
	};
};

const roots = new WeakMap<ConsentSession, SessionDraft>();

/**
 * The draft every hook outside a `ConsentDraftProvider` shares.
 *
 * @param session - The session.
 * @returns Its shared draft.
 */
export const rootSessionDraft = function rootSessionDraft(
	session: ConsentSession
): SessionDraft {
	let draft = roots.get(session);
	if (draft === undefined) {
		draft = createSessionDraft(session);
		roots.set(session, draft);
	}
	return draft;
};
