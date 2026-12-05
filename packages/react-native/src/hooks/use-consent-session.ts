/**
 * Contract-2 hooks: the session, its gates, its envelope and its controls
 * (impl/sdk.md §4.4, React Native column).
 *
 * Each reads the session `<InthProvider session>` publishes. Without one, or
 * when an older native binary holds the session on contract 1, `useHas` reads
 * the native snapshot as `useConsent` does and the others read nothing.
 */

import {
	createContext,
	useCallback,
	useContext,
	useMemo,
	useSyncExternalStore,
} from 'react';

import { isCategoryAllowed } from '../lib/consent-selectors.model';
import type {
	ConsentSnapshot,
	Envelope,
	EnvelopeControl,
	PolicyAppearance,
} from '../protocol';
import type {
	PressResult,
	SessionCommandSource,
} from '../protocol/commit-payload.model';
import { CONSENT_CATEGORIES } from '../protocol/consent-vocabulary.model';
import type { AllConsentNames } from '../protocol/consent-vocabulary.model';
import { useConsentClient } from '../provider/consent-client-context';
import { ConsentSessionContext } from '../provider/consent-session-context';
import { noteRuntimeCategory } from '../session/runtime-category-check';
import {
	DRAFT_KINDS,
	rootSessionDraft,
	shownValue,
} from '../session/session-draft';
import type { SessionDraft } from '../session/session-draft';
import { sessionStore } from '../session/session-store';
import { sessionText } from '../session/session-text';
import type { SessionText } from '../session/session-text';
import { controlLabelSlot } from '../session/surface-slots';
import type {
	ConsentSession,
	HasTarget,
	PressOptions,
	SaveOptions,
} from '../session/types';
import { useConsentSelector } from './use-consent-selector';

const noSubscription = (): (() => void) => () => undefined;

/**
 * The draft a `ConsentDraftProvider` scopes to its subtree under contract 2.
 *
 * @internal
 */
export const SessionDraftContext = createContext<SessionDraft | null>(null);

/**
 * Re-read `read` on every change of the published session.
 *
 * @param read - What to read; called with the session or `null`.
 * @returns The value read for the current state.
 */
const useSessionRead = function useSessionRead<Value>(
	read: (session: ConsentSession | null) => Value
): Value {
	const session = useContext(ConsentSessionContext);
	const subscribe =
		session === null ? noSubscription : sessionStore(session).subscribe;
	const getSnapshot = () => read(session);
	return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
};

const activeOf = (session: ConsentSession | null): ConsentSession | null =>
	session !== null && session.contract === 2 ? session : null;

/**
 * The contract-2 session, `null` under contract 1.
 *
 * @returns The session while it runs contract 2.
 * @internal
 */
export const useActiveConsentSession =
	function useActiveConsentSession(): ConsentSession | null {
		return useSessionRead(activeOf);
	};

const appearanceOf = (
	session: ConsentSession | null
): PolicyAppearance | null => activeOf(session)?.policy?.appearance ?? null;

/**
 * The policy's `appearance` under contract 2, `null` otherwise. The stock
 * surfaces draw it under the app's theme.
 *
 * @returns The appearance the policy editor set, if any.
 * @internal
 */
export const usePolicyAppearance =
	function usePolicyAppearance(): PolicyAppearance | null {
		return useSessionRead(appearanceOf);
	};

const sessionBrandingOf = (session: ConsentSession | null): string | null =>
	activeOf(session)?.view?.branding ?? null;

const snapshotBrandingOf = (snapshot: ConsentSnapshot): string | null =>
	snapshot.branding ?? null;

/**
 * Who the "Consent by" tag credits: the `branding` the Inth backend sent,
 * from the contract-2 session's `/init`, else from the native snapshot.
 * `null` until a backend names one. Only the backend decides it.
 *
 * @returns `inth`, `c15t`, `consent`, `none`, or `null`.
 * @internal
 */
export const useConsentBranding = function useConsentBranding(): string | null {
	const fromSession = useSessionRead(sessionBrandingOf);
	const fromSnapshot = useConsentSelector(snapshotBrandingOf);
	return fromSession ?? fromSnapshot;
};

const bound = new WeakMap<SessionDraft, ConsentSession>();

/**
 * The session with `set` and `save` going through a `ConsentDraftProvider`'s
 * draft, so `useControl().set` and `session.save()` under one provider stage
 * into and commit the same draft.
 */
const draftBound = function draftBound(draft: SessionDraft): ConsentSession {
	let session = bound.get(draft);
	if (session === undefined) {
		const { session: base } = draft;
		session = Object.create(base, {
			canSave: {
				value: (options: SaveOptions = {}) =>
					options.draft === undefined
						? draft.canSave(options)
						: (base.canSave?.(options) ?? false),
			},
			save: {
				value: (options: SaveOptions = {}) =>
					options.draft === undefined
						? draft.save(options)
						: base.save(options),
			},
			set: {
				value: (control: string, value: boolean) => {
					draft.set(control, value);
				},
			},
		}) as ConsentSession;
		bound.set(draft, session);
	}
	return session;
};

/**
 * The live contract-2 session (headless level 0).
 *
 * The component rerenders on every session change, so `session.envelope`,
 * `session.gates` and `session.status` read in render are current. Prefer
 * {@link useHas}, {@link useEnvelope} or {@link useControl} where a slice is
 * enough.
 *
 * @example
 * ```tsx
 * const session = useConsentSession();
 * <Button title="Accept all" onPress={() => session.press('accept-all')} />
 * ```
 *
 * @returns The session.
 * @throws {Error} When the provider was given no session.
 */
export const useConsentSession = function useConsentSession(): ConsentSession {
	const session = useContext(ConsentSessionContext);
	const scoped = useContext(SessionDraftContext);
	useSessionRead((current) =>
		current === null ? 0 : sessionStore(current).version()
	);
	if (session === null) {
		throw new Error(
			'useConsentSession needs <InthProvider session={…}>. Create the session with createNativeConsentSession from @inth/react-native/session.'
		);
	}
	return scoped?.session === session ? draftBound(scoped) : session;
};

const isCategory = (target: HasTarget): target is AllConsentNames =>
	typeof target === 'string' &&
	(CONSENT_CATEGORIES as readonly string[]).includes(target);

/**
 * Whether a purpose, a service or one of its operations may run now.
 *
 * Under contract 2 it reads the session's gate: `useHas('measurement')`,
 * `useHas({ service: 'posthog' })`, `useHas({ service: 'google-ads',
 * operation: 'enhanced-conversions' })`. Under contract 1 a purpose reads
 * the native snapshot as `useConsent` does, and a service reads `false`.
 * Every answer is `false` until the policy is known.
 *
 * @param target - A purpose, `{ service }` or `{ service, operation }`.
 * @returns Whether it may run.
 */
export const useHas = function useHas(target: HasTarget): boolean {
	// Keyed on the target's text, so an inline object does not resubscribe.
	const key = JSON.stringify(target);
	const stable = useMemo(() => JSON.parse(key) as HasTarget, [key]);
	const client = useConsentClient();
	// A service or operation's gate is the core's; the snapshot is the change signal.
	const selectNative = useCallback(
		(snapshot: ConsentSnapshot): boolean =>
			isCategory(stable)
				? isCategoryAllowed(snapshot, stable)
				: client.has(stable),
		[client, stable]
	);
	const native = useConsentSelector(selectNative);
	const fromSession = useSessionRead((session) => {
		const active = activeOf(session);
		if (active !== null && isCategory(stable)) {
			noteRuntimeCategory(active, stable);
		}
		return active === null ? null : active.has(stable);
	});
	return fromSession ?? native;
};

/**
 * What the current view must offer, or `null` before the policy is known,
 * while an age change refreshes it, and under contract 1.
 *
 * @returns The envelope.
 */
export const useEnvelope = function useEnvelope(): Envelope | null {
	return useSessionRead((session) => activeOf(session)?.envelope ?? null);
};

/**
 * The session's wording: slot text and control labels, `null` until the
 * first `/init` and under contract 1.
 *
 * @returns The text view.
 */
export const useSessionText = function useSessionText(): SessionText | null {
	return useSessionRead((session) => {
		const active = activeOf(session);
		return active === null ? null : sessionText(active);
	});
};

/**
 * The nearest contract-2 draft: a `ConsentDraftProvider`'s, else the one
 * every hook outside a provider shares.
 *
 * @param session - The active session, if any.
 * @returns The draft, or `null` under contract 1.
 * @internal
 */
export const useSessionDraft = function useSessionDraft(
	session: ConsentSession | null
): SessionDraft | null {
	const scoped = useContext(SessionDraftContext);
	if (session === null) {
		return null;
	}
	return scoped?.session === session ? scoped : rootSessionDraft(session);
};

const emptyDraft = new Map<string, boolean>();

/**
 * The staged values of a draft, rerendering as they change.
 *
 * @param draft - The draft, or `null`.
 * @returns Its staged values.
 * @internal
 */
export const useSessionDraftValues = function useSessionDraftValues(
	draft: SessionDraft | null
): ReadonlyMap<string, boolean> {
	return useSyncExternalStore(
		draft?.subscribe ?? noSubscription,
		() => draft?.getValues() ?? emptyDraft,
		() => draft?.getValues() ?? emptyDraft
	);
};

/** One envelope control, ready to render. */
export interface ConsentControl {
	readonly control: EnvelopeControl;
	/** The label: the wording's, locked text included; the slot id when it has none. */
	readonly label: string;
	/**
	 * What a switch shows: the staged value for a switch a settings Save
	 * commits, else the saved one. `undefined` for a control with no value.
	 */
	readonly value: boolean | undefined;
	/** Record the press now (a switch records its value at once). */
	readonly press: (options?: PressOptions) => Promise<PressResult>;
	/** Stage a switch for the next settings Save; nothing is recorded. */
	readonly set: (value: boolean) => void;
}

/**
 * One control of the current envelope, by id (`accept-all`,
 * `purpose:measurement`, `object:posthog`, `right:us-opt-out`, …).
 *
 * Presses default to `source: 'custom-ui'`, so an app's own settings screen
 * is recorded as such.
 *
 * @param id - The control id.
 * @returns The control, or `null` when the envelope does not offer it.
 */
export const useControl = function useControl(
	id: string
): ConsentControl | null {
	const session = useActiveConsentSession();
	const envelope = useEnvelope();
	const control = envelope?.controls.find((each) => each.id === id) ?? null;
	const text = useSessionText();
	const draft = useSessionDraft(session);
	const staged = useSessionDraftValues(draft);
	// What the person sees now, carried by a press or a staged switch from it.
	const view = useMemo(
		() => (envelope === null ? undefined : (session?.capture() ?? undefined)),
		[envelope, session]
	);
	return useMemo(() => {
		if (session === null || envelope === null || control === null) {
			return null;
		}
		let value: boolean | undefined;
		if (DRAFT_KINDS.has(control.kind)) {
			value = shownValue(control, staged);
		} else if (control.value !== undefined) {
			value = control.value === true;
		}
		return {
			control,
			label: text?.control(control)?.text ?? controlLabelSlot(control),
			press: (options) =>
				session.press(control.id, {
					source: 'custom-ui',
					view,
					...options,
				}),
			set: (next) => {
				draft?.set(control.id, next, view);
			},
			value,
		};
	}, [control, draft, envelope, session, staged, text, view]);
};

/** What a Continue may carry. */
export interface ContinueOptions {
	/** The surface the Continue came from; default `custom-ui`. */
	readonly source?: SessionCommandSource;
	/** An early tap keeps the original time (epoch milliseconds). */
	readonly actionAt?: number;
}

/**
 * Continue past the first layer, for an app's own Continue control: the
 * stock surfaces offer none. It records one `prompt.dismissed` through
 * `session.dismiss('continue')`, which refuses only the decisions still
 * unanswered where the envelope's `onContinue` refuses, and leaves every
 * saved decision as it is (impl/sdk.md §3.4). Back, Escape and a tap on a
 * sheet's scrim are not a Continue and record nothing.
 *
 * @returns Continue, resolving with the session's result; `policy-pending`
 *   under contract 1.
 */
export const useContinue = function useContinue(): (
	options?: ContinueOptions
) => Promise<PressResult> {
	const session = useActiveConsentSession();
	return useCallback(
		(options: ContinueOptions = {}) =>
			session === null
				? Promise.resolve({ ok: false, reason: 'policy-pending' } as const)
				: session.dismiss('continue', { source: 'custom-ui', ...options }),
		[session]
	);
};
