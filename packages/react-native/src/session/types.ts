/**
 * The contract-2 consent session as this package reads it.
 *
 * The session itself is `@inth/sdk/session`'s, created by
 * `createNativeConsentSession` in `@inth/react-native/session`. Everything
 * else in this package (the provider, the hooks, the stock components) talks
 * to it through this interface, declared by structure so the main entry never
 * names a web package. `__tests__/session-protocol.type-test.ts` checks that
 * the real session satisfies it.
 */

import type {
	PressResult,
	SessionCommandSource,
} from '../protocol/commit-payload.model';
import type {
	ClientPolicy,
	Envelope,
	FirstLayer,
	RecordV4,
	SessionActivity,
	SessionMirror,
	SessionScope,
	SessionStatus,
	SessionView,
} from '../protocol/consent-snapshot.model';
import type { AllConsentNames } from '../protocol/consent-vocabulary.model';
import type { SiteAge } from '../protocol/gates.model';

/** `has(purpose)`, `has({ service })` or `has({ service, operation })`. */
export type HasTarget =
	| AllConsentNames
	| { readonly service: string }
	| { readonly service: string; readonly operation: string };

/** What a press may carry beyond the control id. */
export interface PressOptions {
	/** The surface the press came from; hooks default to `custom-ui`. */
	source?: SessionCommandSource;
	/** Early taps keep the original time (epoch milliseconds). */
	actionAt?: number;
	/** The value for a switch-like control (objection, step, switches). */
	value?: boolean;
	/** For a right link: which right, and whether the press lifts it. */
	right?: string;
	lift?: boolean;
	/** The revision the view showed; a mismatch returns `stale-view`. */
	viewRevision?: string;
	/**
	 * What the person saw, from `session.capture()`. An expanding press
	 * returns `stale-view` when a restriction covering what it expands was
	 * recorded since, or the policy, wording or authority moved on.
	 */
	view?: SessionCapture;
}

/**
 * A view as the person saw it: its envelope, the revision an expansion from
 * it expects, the restrictions it showed, and the policy, wording and
 * authority it was shown under.
 */
export interface SessionCapture {
	readonly envelope: Envelope;
	readonly expected: string;
	readonly observed: {
		readonly revisions: Readonly<Record<SessionScope, string>>;
		readonly pending: readonly string[];
	};
	/** The restrictions the view showed; only another one overtakes a choice made in it. */
	readonly restrictions: readonly string[];
	readonly policy: string | undefined;
	readonly templateSet: string | undefined;
	readonly language: string | undefined;
	readonly account: string | null;
	readonly authority: string | null;
	readonly subjectId: string;
	readonly resets: number;
}

/** A two-step lift waiting for `confirm(requestId)` (impl/sdk.md §3.4 rule 4). */
export interface PendingOptBackInRequest {
	readonly requestId: string;
	readonly control: string | null;
	readonly right: string;
	readonly scope: SessionScope;
	/** When step 2 is no longer accepted: an instant on the session clock. */
	readonly expiresAt: string;
}

/** What a save may carry beyond a press's options. */
export interface SaveOptions extends PressOptions {
	/**
	 * The switches to save, by control id. The session saves these alone
	 * and keeps nothing of them when the save fails.
	 */
	draft?: ReadonlyMap<string, boolean>;
	/** The view each switch was set in, by control id; default `view`. */
	views?: ReadonlyMap<string, SessionCapture>;
}

/**
 * What the session's device-scope gates were evaluated from: the engine's
 * `gate(key, input)` gives each, and `hold` closes gates it would open
 * (`age`: every gate while an age change is read; `failed`: every gate
 * that is not exempt only, after `/init` failed).
 */
export interface SessionGateInput {
	readonly input: {
		readonly at: string;
		readonly state: SessionMirror;
		readonly delivered: {
			readonly notices: Readonly<Record<string, string>>;
			readonly objectionRoutes: readonly string[];
		};
		readonly scope?: SessionScope;
		readonly semantics?: readonly string[];
	};
	readonly hold: 'age' | 'failed' | null;
}

/** One gate with the reasons it is closed. */
export interface SessionGateResult {
	readonly open: boolean;
	readonly reasons: readonly { readonly kind: string }[];
	readonly nextChangeAt: string | null;
}

/** The `/init` wording the session holds: `[slot, text, locked, lang]` rows. */
export interface SessionWording {
	readonly default: string;
	readonly language: string;
	readonly offer: readonly string[];
	readonly placeholders?: Readonly<Record<string, readonly string[]>>;
	readonly slots: readonly (readonly [string, string, boolean, string])[];
	readonly templateSet: string;
}

/** A service `/init` declared, with its vendor. */
export interface SessionService {
	readonly id: string;
	readonly operations: readonly string[];
	readonly purpose: AllConsentNames;
	readonly vendor: {
		readonly id: string;
		readonly name: string;
		readonly legalName?: string;
		readonly privacyPolicyUrl?: string;
	};
}

/** The parts of the `/init` response the surfaces read. */
export interface SessionPolicyView {
	readonly policy: ClientPolicy;
	readonly wording: SessionWording;
	readonly services: readonly SessionService[];
	readonly legalLinks: Readonly<Record<string, string>>;
	readonly registration: 'known' | 'unknown' | 'none';
	/** `/init`'s `branding` for the provider tag, absent when the backend sent none. */
	readonly branding?: 'c15t' | 'consent' | 'inth' | 'none';
}

/** The contract-2 consent session (impl/sdk.md §3.4). */
export interface ConsentSession {
	readonly status: SessionStatus;
	readonly contract: 1 | 2;
	readonly policy: ClientPolicy | null;
	readonly view: SessionPolicyView | null;
	readonly envelope: Envelope | null;
	readonly firstLayer: FirstLayer;
	/**
	 * The last Close or Continue core accepted since the session started,
	 * whoever made it, while its policy is the current one: the first
	 * layer it put away. Under an `onClose` that records nothing the
	 * envelope still owes that layer; the prompt on screen ends anyway.
	 */
	readonly dismissed?: {
		readonly policy: string;
		readonly firstLayer: FirstLayer;
		readonly how: 'close' | 'continue';
	} | null;
	readonly gates: ReadonlyMap<string, SessionGateResult>;
	readonly gateInput: SessionGateInput | null;
	readonly state: SessionMirror;
	readonly record: RecordV4;
	readonly subjectId: string;
	start: () => Promise<void>;
	has: (target: HasTarget) => boolean;
	/** Advisory: whether no exercised right or active signal blocks the activity. */
	allows: (activity: SessionActivity) => boolean;
	gate: (target: HasTarget) => SessionGateResult;
	press: (control: string, options?: PressOptions) => Promise<PressResult>;
	/** Stage a switch; nothing is recorded until `save`. */
	set: (control: string, value: boolean) => void;
	/** Whether `save(options)` would record at least one act. */
	// Method, so `@inth/sdk/session`'s narrower `SaveOptions` fits.
	// oxlint-disable-next-line typescript/method-signature-style
	canSave?(options?: SaveOptions): boolean;
	save: (options?: SaveOptions) => Promise<PressResult>;
	dismiss: (
		how: 'close' | 'continue',
		options?: Pick<PressOptions, 'source' | 'actionAt' | 'view'>
	) => Promise<PressResult>;
	acknowledge: (
		options?: PressOptions & { notice?: string }
	) => Promise<PressResult>;
	markDelivered: (target: string) => void;
	/** What the person sees now, to pass with the choice they make in it. */
	capture: () => SessionCapture | null;
	/** Two-step lifts waiting for `confirm`, inside their window. */
	readonly pendingOptBackIns: readonly PendingOptBackInRequest[];
	/** Step 2 of the lift `requestId` names; `step-expired` once it is no longer pending. */
	confirm: (
		requestId: string,
		options?: Pick<PressOptions, 'source' | 'actionAt'>
	) => Promise<PressResult>;
	/** Drops the lift `requestId` names; the next lift starts at step 1. */
	cancel: (requestId: string) => void;
	/** Why lifting `right` is refused now: `signal-active` while a live signal holds it. */
	liftRefusal: (right: string) => string | undefined;
	/**
	 * A wording slot formatted with the variables acts record; `null` when
	 * the wording has no such slot or it does not format.
	 */
	slotText: (slot: string) => {
		readonly text: string;
		readonly locked: boolean;
		readonly lang: string;
	} | null;
	/**
	 * Loads the ICU formatter and formats wording slots with it from then
	 * on; the stock settings surfaces call it when they first open. Only a
	 * session from `createNativeConsentSession` has it.
	 */
	loadWordingFormatter?: () => Promise<void>;
	/** What the app knows of the person's age; gates close until its policy arrives. */
	setAge: (age: SiteAge) => Promise<void>;
	setLanguage: (tag: string) => Promise<void>;
	identify: (identityToken: string) => Promise<void>;
	flush: () => Promise<void>;
	clear: () => Promise<void>;
	subscribe: (listener: (view: SessionView) => void) => () => void;
}
