/**
 * React bindings for {@link ConsentDraft}, with the names `@inth/react` uses.
 */

import {
	createContext,
	useContext,
	useEffect,
	useMemo,
	useState,
	useSyncExternalStore,
} from 'react';
import type { ReactNode } from 'react';

import {
	SessionDraftContext,
	useActiveConsentSession,
	useEnvelope,
	useSessionDraft,
	useSessionDraftValues,
} from '../hooks/use-consent-session';
import type { CommitResult } from '../protocol';
import { CONSENT_CATEGORIES } from '../protocol/consent-vocabulary.model';
import type {
	AllConsentNames,
	ConsentState,
} from '../protocol/consent-vocabulary.model';
import { useConsentClient } from '../provider/consent-client-context';
import {
	optionalPurposes,
	purposeOf,
	purposeSwitches,
	toCommitResult,
	warnDeprecated,
} from '../session/legacy';
import { createSessionDraft, shownValue } from '../session/session-draft';
import type { SessionDraft } from '../session/session-draft';
import type { ConsentSession } from '../session/types';
import { createConsentDraft, rootConsentDraft } from './create-consent-draft';
import type { ConsentDraft, ConsentDraftState } from './create-consent-draft';

const DraftContext = createContext<ConsentDraft | null>(null);

/** Props of {@link ConsentDraftProvider}. */
export interface ConsentDraftProviderProps {
	readonly children: ReactNode;
	/** Defaults apply only to categories without a saved receipt. */
	readonly initial?: Partial<ConsentState>;
}

/**
 * Share one draft with every draft hook below it, separate from the app-wide
 * draft. Mount one around a preference screen whose edits should not leak into
 * other screens.
 *
 * @example
 * ```tsx
 * <ConsentDraftProvider initial={{ measurement: true }}>
 *   <PrivacySettingsScreen />
 * </ConsentDraftProvider>
 * ```
 */
export const ConsentDraftProvider = ({
	children,
	initial,
}: ConsentDraftProviderProps): ReactNode => {
	const client = useConsentClient();
	const session = useActiveConsentSession();
	const [entry, setEntry] = useState(() => ({
		client,
		draft: createConsentDraft(client, initial),
	}));
	let { draft } = entry;
	if (entry.client !== client) {
		// A provider handed a new client rebuilds the draft rather than saving
		// into the previous native runtime.
		draft = createConsentDraft(client, initial);
		setEntry({ client, draft });
	}
	const sessionDraft = useMemo(
		() => (session === null ? null : createSessionDraft(session)),
		[session]
	);
	// The scoped draft lives as long as this provider: what it staged, and the
	// session listener a staged switch holds, go when it unmounts.
	useEffect(
		() => () => {
			sessionDraft?.reset();
		},
		[sessionDraft]
	);
	useEffect(() => {
		draft.setDefaults(initial);
	}, [draft, initial]);
	return (
		<DraftContext.Provider value={draft}>
			<SessionDraftContext.Provider value={sessionDraft}>
				{children}
			</SessionDraftContext.Provider>
		</DraftContext.Provider>
	);
};

/**
 * The nearest draft for this client: the provider's, or the client's shared
 * draft.
 *
 * @returns The draft store.
 * @internal
 */
export const useConsentDraftStore =
	function useConsentDraftStore(): ConsentDraft {
		const client = useConsentClient();
		const shared = useContext(DraftContext);
		return shared?.client === client ? shared : rootConsentDraft(client);
	};

/**
 * One slice of the nearest draft. The component rerenders only when the slice
 * changes, so a vendor row does not redraw for an edit to another vendor.
 *
 * @param selector - Picks the slice. Return a primitive or a reference the
 *   draft already holds.
 * @returns The selected slice.
 * @internal
 */
export const useConsentDraftSlice = function useConsentDraftSlice<SliceType>(
	selector: (state: ConsentDraftState) => SliceType
): SliceType {
	const draft = useConsentDraftStore();
	const read = () => selector(draft.getState());
	return useSyncExternalStore(draft.subscribe, read, read);
};

/** A local, unsaved selection, committed only by an explicit save. */
export interface ConsentDraftHandle extends ConsentDraftState {
	/**
	 * Stage one category. `necessary` and categories the policy does not
	 * display are ignored.
	 */
	readonly set: (category: AllConsentNames, value: boolean) => void;
	/** Stage several categories; undisplayed ones are ignored. */
	readonly update: (patch: Partial<ConsentState>) => void;
	/** Stage a grant for every displayed optional category. */
	readonly acceptAll: () => void;
	/** Stage a denial for every displayed optional category. */
	readonly rejectAll: () => void;
	/**
	 * Record every displayed optional category as staged, in one commit. Check
	 * `ok`; a stale draft resolves `ok: false` with `reason: 'concurrent-change'`.
	 */
	readonly save: () => Promise<CommitResult>;
	/** Drop staged edits and reseed from the saved record. */
	readonly reset: () => void;
}

/**
 * The draft handle over the contract-2 session: categories are the
 * envelope's purpose switches, and Save commits them through the session.
 *
 * @param session - The session.
 * @param draft - The session draft.
 * @param staged - Its staged values.
 * @returns The handle.
 */
const sessionDraftHandle = function sessionDraftHandle(
	session: ConsentSession,
	draft: SessionDraft,
	staged: ReadonlyMap<string, boolean>
): ConsentDraftHandle {
	const switches = purposeSwitches(session);
	const byPurpose = new Map(
		switches.map((control) => [purposeOf(control), control])
	);
	const values = Object.fromEntries(
		CONSENT_CATEGORIES.map((category) => {
			const control = byPurpose.get(category);
			return [
				category,
				control === undefined
					? session.has(category)
					: shownValue(control, staged),
			];
		})
	) as ConsentState;
	const stage = (patch: Partial<ConsentState>): void => {
		warnDeprecated('useConsentDraft', 'useControl');
		for (const [category, value] of Object.entries(patch)) {
			const control = byPurpose.get(category as AllConsentNames);
			if (control !== undefined && value !== undefined) {
				draft.set(control.id, value);
			}
		}
	};
	const stageAll = (value: boolean): void => {
		stage(
			Object.fromEntries(
				optionalPurposes(switches).map((purpose) => [purpose, value])
			)
		);
	};
	return {
		acceptAll: () => {
			stageAll(true);
		},
		displayedCategories: [
			'necessary',
			...optionalPurposes(switches),
		] as readonly AllConsentNames[],
		iab: null,
		isDirty: staged.size > 0,
		isStale: false,
		rejectAll: () => {
			stageAll(false);
		},
		reset: draft.reset,
		save: async () => {
			warnDeprecated('useConsentDraft', 'useControl');
			const edited = switches.filter((control) => staged.has(control.id));
			return toCommitResult(
				session,
				await draft.save({ source: 'custom-ui' }),
				optionalPurposes(edited)
			);
		},
		set: (category, value) => {
			stage({ [category]: value });
		},
		staleCategories: [],
		update: stage,
		values,
	};
};

/**
 * Read and stage category choices for a custom preference screen. The values
 * are the subject's own choices, not the masked effective permissions, so a GPC
 * denial does not show as a staged refusal.
 *
 * Every component outside a {@link ConsentDraftProvider} shares one draft, so a
 * Save button elsewhere on the screen can confirm it with
 * `useSaveConsents()()`.
 *
 * Under contract 2 it is a thin wrapper over the session's purpose switches;
 * prefer `useControl` there.
 *
 * @example
 * ```tsx
 * const { values, displayedCategories, set, save, isStale, reset } =
 *   useConsentDraft();
 * ```
 *
 * @returns The draft's state and its commands.
 */
export const useConsentDraft = function useConsentDraft(): ConsentDraftHandle {
	const draft = useConsentDraftStore();
	const state = useSyncExternalStore(
		draft.subscribe,
		draft.getState,
		draft.getState
	);
	const session = useActiveConsentSession();
	const sessionDraft = useSessionDraft(session);
	const staged = useSessionDraftValues(sessionDraft);
	const envelope = useEnvelope();
	return useMemo(
		() =>
			session !== null && sessionDraft !== null && envelope !== null
				? sessionDraftHandle(session, sessionDraft, staged)
				: {
						...state,
						acceptAll: draft.acceptAll,
						rejectAll: draft.rejectAll,
						reset: draft.reset,
						save: draft.save,
						set: draft.set,
						update: draft.update,
					},
		[draft, envelope, session, sessionDraft, staged, state]
	);
};
