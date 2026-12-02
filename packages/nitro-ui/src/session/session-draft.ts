/**
 * Switches staged on a contract-2 settings screen until Save.
 *
 * The draft holds only what the person changed, each with the view the
 * screen showed when they changed it (`session.capture()`), and Save hands
 * exactly that to `session.save`: the session checks each switch turned on
 * against its own view. The session keeps none of it, so a failed save or a
 * reset leaves nothing behind there. Nothing is recorded before Save.
 */

import type { PressResult } from '../protocol/commit-payload.model';
import type {
	Envelope,
	EnvelopeControl,
} from '../protocol/consent-snapshot.model';
import type {
	ConsentSession,
	PressOptions,
	SaveOptions,
	SessionCapture,
} from './types';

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
	/**
	 * Stage a switch as `view` showed it (default: what the session shows
	 * now). Controls a Save does not commit are ignored.
	 */
	readonly set: (
		control: string,
		value: boolean,
		view?: SessionCapture
	) => void;
	/** Drop every staged value. */
	readonly reset: () => void;
	/** Whether `save(options)` would record at least one act. */
	readonly canSave: (options?: PressOptions) => boolean;
	/**
	 * Commit the staged values in one save. What it committed clears once
	 * it is recorded. A save refused as `stale-view` still queued its
	 * refusals, so those clear; a switch whose control now reads off, on,
	 * locked or newly exercised clears and shows that value, while one
	 * still unanswered stays staged against what the screen shows now.
	 * Anything else stays for a retry.
	 */
	readonly save: (options?: PressOptions) => Promise<PressResult>;
}

const controlOf = (
	envelope: Envelope | null,
	id: string
): EnvelopeControl | undefined =>
	envelope?.controls.find((control) => control.id === id);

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
 * Whether a staged choice no longer stands: its control is gone, locked,
 * or was refused (or newly exercised) since the person staged it. Such a
 * choice is dropped, so the screen shows the restriction instead of the
 * stale choice (impl/sdk.md §3.4 rule 3).
 */
const overtaken = (seen: EnvelopeControl, now?: EnvelopeControl): boolean =>
	now === undefined ||
	(now.disabled === true && seen.disabled !== true) ||
	(now.value === false && seen.value !== false) ||
	(now.exercised ?? []).some(
		(right) => !(seen.exercised ?? []).includes(right)
	);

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
	const seen = new Map<
		string,
		{ readonly control: EnvelopeControl; readonly view: SessionCapture }
	>();
	const listeners = new Set<() => void>();
	let stop: (() => void) | null = null;
	const publish = (next: SessionDraftValues): void => {
		values = next;
		if (values.size === 0) {
			seen.clear();
			stop?.();
			stop = null;
		}
		for (const listener of [...listeners]) {
			listener();
		}
	};
	/** Clears what a save committed, except the switches `keep` keeps staged. */
	const settle = (
		submitted: SessionDraftValues,
		keep: (id: string, value: boolean) => boolean
	): void => {
		const next = new Map(values);
		for (const [id, value] of submitted) {
			if (next.get(id) === value && !keep(id, value)) {
				next.delete(id);
				seen.delete(id);
			}
		}
		publish(next);
	};
	const revalidate = (): void => {
		const current = session.envelope;
		const stale = [...values.keys()].filter((id) => {
			const was = seen.get(id);
			return (
				was !== undefined && overtaken(was.control, controlOf(current, id))
			);
		});
		if (stale.length === 0) {
			return;
		}
		const next = new Map(values);
		for (const id of stale) {
			next.delete(id);
			seen.delete(id);
		}
		publish(next);
	};
	return {
		canSave(options = {}) {
			const submitted = new Map(values);
			const views = new Map<string, SessionCapture>();
			for (const id of submitted.keys()) {
				const was = seen.get(id);
				if (was !== undefined) {
					views.set(id, was.view);
				}
			}
			const saving: SaveOptions = { ...options, draft: submitted, views };
			return session.canSave?.(saving) ?? false;
		},
		getValues: () => values,
		reset() {
			if (values.size > 0) {
				publish(new Map());
			}
		},
		async save(options = {}) {
			revalidate();
			const submitted = new Map(values);
			const views = new Map<string, SessionCapture>();
			for (const id of submitted.keys()) {
				const was = seen.get(id);
				if (was !== undefined) {
					views.set(id, was.view);
				}
			}
			const saving: SaveOptions = { ...options, draft: submitted, views };
			const result = await session.save(saving);
			if (result.ok) {
				settle(submitted, () => false);
			} else if (result.reason === 'stale-view') {
				// The view shown now counts whatever overtook a switch as seen, so only a switch it still reads unanswered is staged against it.
				const review = session.capture();
				settle(submitted, (id, value) => {
					const control =
						review === null ? undefined : controlOf(review.envelope, id);
					const was = seen.get(id);
					if (
						!value ||
						review === null ||
						control === undefined ||
						control.disabled === true ||
						typeof control.value === 'boolean' ||
						(was !== undefined && overtaken(was.control, control))
					) {
						return false;
					}
					seen.set(id, { control, view: review });
					return true;
				});
			}
			return result;
		},
		session,
		set(control, value, shown = session.capture() ?? undefined) {
			const target = controlOf(shown?.envelope ?? null, control);
			if (
				shown === undefined ||
				target === undefined ||
				!DRAFT_KINDS.has(target.kind) ||
				target.disabled === true ||
				values.get(control) === value
			) {
				return;
			}
			const saved = value === (target.value === true);
			if (saved && !values.has(control) && target.value !== 'unanswered') {
				return;
			}
			const next = new Map(values);
			if (saved && values.has(control)) {
				// Back to what the screen showed: no edit left to commit.
				next.delete(control);
				seen.delete(control);
			} else {
				next.set(control, value);
				seen.set(control, { control: target, view: shown });
			}
			stop ??= session.subscribe(revalidate);
			publish(next);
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
 * The draft every hook outside a `ConsentDraftProvider` shares, and that
 * the session's own `set` and `save` stage into and commit.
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
