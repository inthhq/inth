import type { Control, Envelope, FirstLayer } from '@inth/policies/envelope';
import type { GateInput, GateReason, GateResult } from '@inth/policies/gate';
import type { WordingVariables } from '@inth/policies/message';
import type {
	Act,
	Action,
	ActorInfo,
	IneffectiveReason,
	Observed,
	Scope,
	SessionState,
	StoredAdapterRecord,
} from '@inth/policies/state';
import type {
	Activity,
	AdapterKind,
	AgeInput,
	OperationKey,
	Purpose,
} from '@inth/policies/types';
import { OPTIONAL_PURPOSES } from '@inth/policies/vocabulary';
import type {
	V3Adapter,
	V3AdapterRecord,
	V3CommandBatch,
	V3CommandsResponse,
	V3InitQuery,
	V3State,
	V3WireCommand,
} from '@inth/sdk-schema/v3';
import { emptyV3State } from '@inth/sdk-schema/v3-wire';

import type {
	ConsentState,
	OptionalConsentCategory,
} from '../../consent-kernel.model';
import type { StorageConfig } from '../../libs/cookie';
import type {
	ConsentExperiment,
	ExperimentArmTheme,
	ExperimentAssignment,
} from '../../libs/experiment';
import type { HasCondition } from '../../libs/has';
import type { FSMRunner } from '../../libs/run-fsm';
import type { IABVendorGateCheck } from '../../modules/gate-key';
import type { ExternalConsentSource } from '../../runtime/consent-runtime.model';
import type { ClientPolicy, PolicyView } from '../client-policy.model';
import type { SessionClock } from '../clock';
import type { ActDraft } from '../commands.model';
import type { EpochStore } from '../epoch';
import type { ExperimentArmLayout } from '../experiment';
import type { HasTarget, LegacyCondition } from '../has';
import type { StoredKeptInit } from '../kept-init';
import type { V3Records } from '../legacy-import.model';
import type { OptBackInRefusal } from '../opt-back-in-refusal';
import type {
	KeyValueStore,
	Outbox,
	OutboxHold,
	OutboxTx,
	QueuedAct,
} from '../outbox';
import type { StoredStateV4 } from '../record-v4.model';
import type { LockManagerLike, TabLock } from '../sender-lock';
import type { ServerInit } from '../server-init';
import type {
	PhaseContext,
	PhaseEvent,
	SessionPhase,
} from '../session-machine';
import { seedFromServer } from '../session-state.model';
import type { FetchLike, V2Transport, V2View } from '../transport';
import type { SessionStatus, SessionView } from '../view';

export type { SessionStatus, SessionView } from '../view';

/** Gate reasons the session adds to the engine's. */
export type SessionGateReason = GateReason | { kind: 'policy-pending' };

export interface SessionGateResult extends Omit<GateResult, 'reasons'> {
	reasons: readonly SessionGateReason[];
}

/**
 * What every device-scope gate was evaluated from: `gate(key, input)` gives
 * each gate, with grants of a scope still being read left out and observed
 * signals applied. `hold` closes gates the input would open: every gate
 * while the view is for another age (§3.3), every gate that is not exempt
 * only after `/init` failed.
 */
export interface SessionGateInput {
	readonly input: GateInput;
	readonly hold: 'age' | 'failed' | null;
}

export type PressFailure =
	| 'stale-view'
	| 'not-in-envelope'
	| 'locked'
	| 'needs-person'
	| 'needs-guardian'
	| 'needs-self'
	| 'policy-pending'
	| 'step-expired'
	/** A lift refused while a live signal holds the right; see `optBackInRefusalOf`. */
	| OptBackInRefusal;

export interface PressedAct {
	requestId: string;
	action: Action;
	effective: boolean | 'pending';
	/** Reason the local engine refused this act during mirror replay, if any. */
	localReason?: IneffectiveReason;
}

/**
 * What a `save()` would record, worked out by `previewSave()` without
 * recording it.
 *
 * @internal
 */
export type SavePreview =
	| {
			ok: true;
			/** The acts the save would queue, as its result would report them. */
			acts: readonly PressedAct[];
			/** Every operation's gate once those acts are queued. */
			gates: ReadonlyMap<OperationKey, SessionGateResult>;
			/** `has()` once those acts are queued. */
			has: (target: HasTarget | LegacyCondition) => boolean;
			/** The state once those acts are queued. */
			state: SessionState;
	  }
	| { ok: false; reason: PressFailure };

/**
 * A two-step lift waiting for its second step (§3.4 rule 4, §10.7). Only
 * `confirm(requestId)` takes that step, within 15 minutes of the first on
 * the session clock, under the same authority.
 */
export interface PendingOptBackInRequest {
	readonly requestId: string;
	/** The right-link control that lifts it in the current envelope, if any. */
	readonly control: string | null;
	readonly right: string;
	readonly scope: Scope;
	/** When step 2 is no longer accepted: an instant on the session clock. */
	readonly expiresAt: string;
}

export type PressResult =
	| {
			ok: true;
			acts: readonly PressedAct[];
			confirmationRequired?: {
				control: string;
				step: 2;
				requestId: string;
				expiresAt: string;
			};
	  }
	| { ok: false; reason: PressFailure };

/**
 * Where an act came from: a surface, or the consent tools for AI agents
 * (`agent-tool`), which only `by: 'agent'` acts carry.
 *
 * @internal
 */
export type ActSource = NonNullable<PressOptions['source']> | 'agent-tool';

export interface PressOptions {
	source?: 'banner' | 'dialog' | 'widget' | 'custom-ui';
	/**
	 * Software acting for the person made this choice: the act's actor is
	 * `agent`, from the consent tools for AI agents (source `agent-tool`). An expanding act by an agent is refused locally and by the
	 * backend unless the policy lets agents grant (`needs-person`).
	 *
	 * @internal
	 */
	by?: 'agent';
	/**
	 * Software prepared this choice and the person pressed it: the actor
	 * stays the session's, with `preparedBy: 'agent'`.
	 *
	 * @internal
	 */
	preparedBy?: 'agent';
	/** Early taps keep the original time (epoch ms on the page clock). */
	actionAt?: number;
	/** The value for a switch-like control (objection, step, switches). */
	value?: boolean;
	/** For a right link: which right, and whether this press lifts it. */
	right?: string;
	lift?: boolean;
	/** The revision the view showed; a mismatch returns `stale-view`. */
	viewRevision?: string;
	/**
	 * What the person saw when they chose, from `session.capture()`. An
	 * expanding press returns `stale-view` when a restriction covering what
	 * it expands was recorded after that view, or the view's policy,
	 * wording or authority is no longer the session's: a restriction made
	 * after the view is never overridden by it (§3.4 rule 3).
	 */
	view?: SessionCapture;
	/** Adapter records (e.g. TCF TC/AC strings) carried on the final command. */
	adapters?: readonly V3AdapterRecord[];
}

/**
 * A view as the person saw it (§3.4 rule 3): its envelope, the revision an
 * expansion made from it expects, the restrictions it showed, and the
 * policy, wording and authority it was shown under. Take one when the
 * person makes a choice, and pass it with the press or save that commits it.
 */
export interface SessionCapture {
	readonly envelope: Envelope;
	/** The revision (or `pending:<requestId>`) an expansion from this view expects. */
	readonly expected: string;
	/**
	 * Server-confirmed per-scope revisions and effective pending restrictive
	 * requestIds the view was built from.
	 */
	readonly observed: Observed;
	/**
	 * Every restriction the mirror held: requestIds (and the server's
	 * eventIds) of refusals, objections and rights, and signal bindings with
	 * when they were first seen. Only a restriction outside these overtakes
	 * an expansion chosen in the view.
	 */
	readonly restrictions: readonly string[];
	readonly policy: string | undefined;
	readonly templateSet: string | undefined;
	readonly language: string | undefined;
	readonly account: string | null;
	/** The authority acts from this view carry (`kind:ref`), as the mirror reads it. */
	readonly authority: string | null;
	readonly subjectId: string;
	readonly resets: number;
}

/** One wording slot as shown: formatted, with whether the pack locked it. */
export interface SessionSlotText {
	readonly text: string;
	readonly locked: boolean;
	/** The language of the text; locked legal text may keep its own. */
	readonly lang: string;
}

export interface SaveOptions extends PressOptions {
	/**
	 * The switches to save, by control id. When given, `save` commits these
	 * alone and leaves the draft `set` staged untouched, so a failed save
	 * leaves nothing behind.
	 */
	draft?: ReadonlyMap<string, boolean>;
	/**
	 * The view each switch was set in, by control id; a switch without one
	 * is checked against `view`. Each switch turned on is checked against
	 * its own view, and one a later restriction overtook makes the save
	 * `stale-view` after its restrictive part is queued.
	 */
	views?: ReadonlyMap<string, SessionCapture>;
	/** Bulk action kind when `save()` stands in for a missing first-layer control. @internal */
	controlKind?: 'accept-all' | 'reject-all';
	/**
	 * When `false`, skips untouched unanswered switches so a vendor-only
	 * programmatic save does not implicitly refuse unrelated categories.
	 * Defaults to `true` (settings save semantics).
	 * @internal
	 */
	includeUntouched?: boolean;
	/**
	 * When `true`, re-emits `grant`/`refuse` acts for explicitly drafted
	 * `purpose-switch` controls whose value matches the current envelope so
	 * repeat programmatic saves renew the recorded receipt timestamp.
	 * @internal
	 */
	renewUnchanged?: boolean;
	/**
	 * Explicit optional purpose categories confirmed by a programmatic save.
	 * When set, overrides act-derived category extraction (an empty array
	 * suppresses `choice:recorded`).
	 * @internal
	 */
	choiceCategories?: readonly OptionalConsentCategory[];
}

/** Control kind reported for a committed choice (`'save'` for `save()`, `'continue'` for `dismiss('continue')`). @internal */
export type ChoiceControlKind = Control['kind'] | 'save' | 'continue';

/** Details of optional purpose category decisions committed by `press()`, `save()`, or `dismiss()`. @internal */
export interface CommittedChoiceActs {
	/** Locally effective wire commands recorded by this press, save, or dismiss. */
	readonly acts: readonly V3WireCommand[];
	/** Control kind that triggered the choice. */
	readonly controlKind: ChoiceControlKind;
	/** Deduplicated optional purpose categories confirmed by this press, save, or dismiss. */
	readonly confirmed: readonly OptionalConsentCategory[];
	/** Surface source attributed to the press, save, or dismiss. */
	readonly source: ActSource;
	/** Wall-clock epoch ms captured for the action. */
	readonly actionAt: number;
}

/** Lifecycle hooks allowing a host (e.g. `createSessionKernel`) to bind attribution and snapshot to one commit. @internal */
export interface ChoiceCommitObserver {
	/** Called after `recompute()` updates mirror/gates and before `notify()` runs subscribers. */
	onWillNotify?: (allEffective: boolean) => void;
	/** Called in `finally` immediately after `notify()` returns. */
	onDidNotify?: () => void;
	/** Called once the choice finishes committing locally effective acts. */
	onCommitted?: (committed: CommittedChoiceActs) => void;
}

export interface AcknowledgeOptions extends PressOptions {
	/**
	 * Qualified id of the notice acknowledged (`${packId}:${rowId}`). Default:
	 * the notice the envelope's acknowledge control names, else the scope's
	 * first-layer notice.
	 */
	notice?: string;
}

export interface GuardianActor {
	type: 'guardian';
	authorization: { kind: 'guardian'; ref: string };
}

/**
 * A Close or Continue core accepted on this page load: the first layer it
 * put away (§4.3). Under an `onClose` (or `onContinue`) that records
 * nothing the envelope still owes that layer, so a surface reads this, not
 * the envelope, to end the prompt on screen. A clear forgets it.
 */
export interface SessionDismissal {
	/** The policy (its hash) whose first layer was dismissed. */
	readonly policy: string;
	/** The first layer the envelope owed when it was dismissed. */
	readonly firstLayer: FirstLayer;
	readonly how: 'close' | 'continue';
}

/** A code-declared vendor exposed to surfaces alongside the session envelope. */
export interface SessionCodeVendor {
	readonly id: string;
	readonly name?: string;
	readonly description?: string;
	readonly privacyPolicyUrl?: string;
	readonly categories: readonly Purpose[];
	readonly disabled?: boolean;
	readonly presentable: boolean;
	readonly source: 'config' | 'manifest' | 'script';
}

/** Handle returned by `prepareSave` / `prepareClear` for atomic overlay commits. */
export interface SessionCodeVendorsTransaction {
	readonly commit: () => void;
	readonly rollback: () => void;
}

/**
 * Code-declared vendor overlay attached by `session-kernel` so preference
 * surfaces can render switches for `options.vendors` and persist device-local
 * refusals without mutating the schema-3 envelope or `/v1/consent/commands`.
 */
export interface SessionCodeVendorsController {
	readonly declared: readonly SessionCodeVendor[];
	readonly refused: readonly string[];
	readonly prepareSave: (
		decisions: ReadonlyMap<string, boolean>,
		options?: { readonly actionAt?: number }
	) => SessionCodeVendorsTransaction;
	readonly prepareClear: () => SessionCodeVendorsTransaction;
	readonly subscribe: (listener: () => void) => () => void;
}

export interface ConsentSession {
	readonly status: SessionStatus;
	/**
	 * True while a start waits for the first answer to its state read about
	 * a visitor the device holds no record of, or an older one than the
	 * shared cookie names. The envelope then knows no grant of theirs, so a
	 * surface holds its banner until this is false: the read answered, failed
	 * or timed out. Retries after that do not count.
	 */
	readonly awaitingFirstState: boolean;
	readonly contract: 1 | 2;
	readonly policy: ClientPolicy | null;
	readonly view: PolicyView | null;
	readonly envelope: Envelope | null;
	/**
	 * The envelope this page load first owed its first layer on, while its
	 * policy is the current one; else `null`. A banner shows the envelope it
	 * opened on, so a surface that attaches after the session moved on (a
	 * lazily loaded banner) opens on this one, as a surface listening from
	 * the start does. A clear forgets it.
	 */
	readonly firstDueEnvelope: Envelope | null;
	readonly firstLayer: FirstLayer;
	/**
	 * The last Close or Continue core accepted on this page load, whoever
	 * made it, while its policy is the current one; else `null`. A new
	 * object for each, which subscribers hear of. A refused or failed
	 * dismissal leaves it as it was.
	 */
	readonly dismissed: SessionDismissal | null;
	/**
	 * Non-restrictive acts the server refused as `stale-view` on this page
	 * load. Starts at 0 and rises by one for each refused act; subscribers
	 * hear of it when it rises.
	 */
	readonly staleRejections: number;
	readonly gates: ReadonlyMap<OperationKey, SessionGateResult>;
	/** The input `gates` were evaluated from, `null` before a policy. */
	readonly gateInput: SessionGateInput | null;
	/**
	 * A wording slot formatted with the variables acts record as their
	 * wording inputs; `null` when the wording has no such slot or it does
	 * not format.
	 */
	slotText: (slot: string) => SessionSlotText | null;
	/**
	 * Formats wording slots with `format` from now on, on screen and in the
	 * acts built after it; until called, plain `{name}` substitution. The
	 * settings surfaces pass `formatMessage` from `@inth/policies/message`
	 * (`@inth/sdk/message` outside the SDK's own packages) when they first
	 * open, so the ICU formatter stays out of the session's
	 * own bundle (impl/sdk.md §1.2, §2.5). Subscribers hear of it once.
	 */
	setWordingFormatter: (format: WordingFormatter) => void;
	/**
	 * What the person sees now, to pass with the choice they make in it; `null`
	 * before a policy. While `setAge()` waits for the new age's policy this
	 * still describes the old age's view, though `envelope` is `null` and
	 * nothing is drawn: use `envelope`, not this, to decide whether
	 * there is something to show.
	 */
	capture: () => SessionCapture | null;
	/** The mirror (server state plus unacknowledged acts). */
	readonly state: SessionState;
	/** Resolved adapters for the visitor's place (`view?.adapters ?? []`). */
	readonly adapters: readonly V3Adapter[];
	/** Latest stored adapter records for this session's scope. */
	readonly adapterRecords: Readonly<
		Partial<Record<AdapterKind, StoredAdapterRecord>>
	>;
	/** Vendor check registered by the IAB TCF module, or `null`. */
	readonly iabVendorCheck: IABVendorGateCheck | null;
	/**
	 * Registers (or replaces) the TCF vendor check and notifies subscribers
	 * so gates re-evaluate. Returns an unregister callback.
	 */
	registerIABVendorCheck: (check: IABVendorGateCheck | null) => () => void;
	/** Updates the code-registered services map read by `has({ service })`. */
	setCodeServices?: (
		services: Readonly<Record<string, HasCondition<Purpose>>> | null
	) => void;
	/** Updates the category-only consent-choice scope and recomputes envelopes. */
	setChoicePurposes?: (purposes: readonly Purpose[] | undefined) => void;
	/** Code-declared vendor overlay attached by the session kernel, if any. */
	codeVendors?: SessionCodeVendorsController;
	readonly subjectId: string;
	start: () => Promise<void>;
	has: (target: HasTarget | LegacyCondition) => boolean;
	allows: (activity: Activity) => boolean;
	gate: (target: HasTarget) => SessionGateResult;
	press: (control: string, options?: PressOptions) => Promise<PressResult>;
	set: (control: string, value: boolean) => void;
	/** Whether `save(options)` would record at least one act. */
	canSave: (
		options?: Pick<SaveOptions, 'adapters' | 'draft' | 'view' | 'views'>
	) => boolean;
	save: (options?: SaveOptions) => Promise<PressResult>;
	/**
	 * What `save(options)` would record and the gates it would leave, with
	 * nothing queued, sent or stored. It checks what `save()` checks before
	 * it queues anything, except GPC signal acts it would queue first and
	 * acts another tab queues meanwhile. It covers one `save()`, so it
	 * can't stand in for a sequence of saves.
	 *
	 * @internal
	 */
	previewSave: (options?: SaveOptions) => SavePreview;
	dismiss: (
		how: 'close' | 'continue',
		options?: Pick<PressOptions, 'source' | 'actionAt' | 'view'>
	) => Promise<PressResult>;
	acknowledge: (options?: AcknowledgeOptions) => Promise<PressResult>;
	/** Two-step lifts of this scope waiting for `confirm`, inside their window. */
	readonly pendingOptBackIns: readonly PendingOptBackInRequest[];
	/**
	 * Why a lift of `right` would be refused now, in the engine's lock
	 * reason names: `signal-active` while the browser sends a signal the
	 * policy binds to that right. `undefined` when the lift would go ahead.
	 */
	liftRefusal: (right: string) => OptBackInRefusal | undefined;
	/**
	 * Step 2 of the lift `requestId` names. `step-expired` when that request
	 * is no longer pending (expired, cancelled, completed or replaced by a
	 * newer step 1); `stale-view` under another authority.
	 */
	confirm: (
		requestId: string,
		options?: Pick<PressOptions, 'source' | 'actionAt'>
	) => Promise<PressResult>;
	/** Drops the lift `requestId` names: a later confirm of it is refused, and the next lift starts at step 1. */
	cancel: (requestId: string) => void;
	markDelivered: (target: string) => void;
	/**
	 * Tells the session the visitor's age, and resolves once the policy for
	 * it has arrived. When the new age falls in another of the release's age
	 * bands, nothing runs under the old age's policy while that request is
	 * out: every gate is closed with the reason `policy-pending`, no first
	 * layer is offered, `envelope` is `null`, and a choice that would open
	 * anything is refused. If the request fails, the gates stay closed.
	 */
	setAge: (age: AgeInput) => Promise<void>;
	setLanguage: (tag: string | undefined) => Promise<void>;
	/** Select a territory for the next init, including on the default hosted transport. @internal */
	setTerritory?: V2Transport['setTerritory'];
	/**
	 * Identifies the signed-in account with a backend-signed `identityToken`,
	 * or clears signed-in state (keeping device scope) when called with no
	 * token (`null` / `undefined` / `''`).
	 */
	identify: (identityToken?: string | null) => Promise<void>;
	/** Signs out: drops known-person state from this session while keeping device state. */
	clearIdentity: () => void;
	/**
	 * Reads `readGpc` again: gates close at once for a signal now present,
	 * and once the mirror holds the server's bindings its `signal.applied`
	 * is queued (§3.9).
	 */
	observeSignals: () => void;
	flush: () => Promise<void>;
	/** Drops queued acts and local records in every tab (§3.7 rule 7); resolves once stored. */
	clear: () => Promise<void>;
	subscribe: (listener: (view: SessionView) => void) => () => void;
	/** Stops listening to other tabs, running timers and publishing views. */
	dispose: () => void;
	as: (actor: GuardianActor) => ConsentSession;
	readonly outbox: Outbox;
	readonly record: StoredStateV4;
	/** Assigned experiment arm, or `null` when no experiment is configured or the arm conflicts with the resolved policy. */
	readonly experiment: Readonly<ExperimentAssignment> | null;
	/** Prompt layout overrides of the assigned experiment arm, or `undefined` for control / none / excluded. */
	readonly experimentLayout: ExperimentArmLayout | undefined;
	/** Theme overrides of the assigned experiment arm, or `undefined` for control / none / excluded. */
	readonly experimentTheme: ExperimentArmTheme | undefined;
	/** Normalized permissions supplied by an external CMP, or `null` when Inth owns consent. */
	readonly externalPermissions: Readonly<ConsentState> | null;
	/** Update in-memory permissions from an external CMP; throws unless configured for external authority. */
	setExternalPermissions: (permissions: Partial<ConsentState>) => void;
	/** Open the external CMP's preferences UI, when configured with a `consentSource`. */
	openPreferences?: () => void | Promise<void>;
}

export interface CookieWriter {
	write: (name: string, value: string) => void;
	remove?: (name: string) => void;
	read?: (name: string) => string | null;
}

/**
 * Formats one wording slot for display and for what acts record alike;
 * throws when the template does not format.
 */
export type WordingFormatter = (
	template: string,
	variables: WordingVariables,
	lang: string
) => string;

export interface ConsentSessionOptions {
	/**
	 * Package that started the session.
	 * @internal
	 */
	sdkPackage?: string;
	/** Contract 2 is opt-in; contract 1 keeps today's runtime. */
	contract: 2;
	/** Hosted mode: the project URL. Without it (and without `transport`) the session runs offline. */
	backendURL?: string;
	/**
	 * The wording formatter to start with; `setWordingFormatter` replaces
	 * it. Defaults to plain `{name}` substitution.
	 */
	formatWording?: WordingFormatter;
	transport?: V2Transport;
	fetch?: FetchLike;
	/**
	 * The `/init` answer the server render resolved this page with
	 * (`FirstPaintPayload.init`). The first `/init` is answered from it when
	 * the query matches; a test session ignores it.
	 */
	serverInit?: ServerInit;
	/**
	 * The device envelope the server render built for this page's first
	 * paint (`FirstPaintPayload.surface.envelope`). The session reuses its
	 * hash for a device envelope whose body is the same, instead of hashing
	 * it again; any other body is hashed as usual. A function is called when
	 * the session builds the envelope, for a first paint that arrives after
	 * the session is created (a streamed `state`).
	 */
	serverEnvelope?: unknown;
	/**
	 * Keep the policies session runtime (`session.ts` + `@inth/policies`)
	 * unloaded after `init()` when a valid SSR `initialFirstPaint` matches
	 * clean browser storage, waking it on first interaction or mutation.
	 * @internal
	 */
	deferOnCleanFirstPaint?: boolean;
	/**
	 * Offline and testing modes: the policy to use (no backend, nothing
	 * sent). A function is asked again for each `/init` query, after
	 * `setAge()` and `setLanguage()` too, and its view stops counting once its
	 * `validUntil` passes (when non-null).
	 */
	policy?: V2View | ((query: V3InitQuery) => V2View);
	/**
	 * Site host name or app ID this session reads and records under. In a
	 * browser, defaults to the page's host name normalised as a property
	 * (lower-case, without a trailing dot), or the shared cookie domain when
	 * `sharedProperty` or `storageConfig` (`crossSubdomain` / `defaultDomain`)
	 * covers the page's host; outside a browser, defaults to `null`. Pass
	 * `null` explicitly to ask for project-wide state.
	 */
	property?: string | null;
	/**
	 * Shared cookie domain (for example `example.com` or `.example.com`) to
	 * use as the session's property when the page's host is that domain or
	 * under it. An explicit `property` still wins.
	 */
	sharedProperty?: string;
	subjectId?: string;
	/** Hex part of the build's `code-registration:` digest. */
	registration?: string;
	age?: AgeInput;
	language?: string;
	/** Signed test context: sent on `/init` and `/state`, and selects the test namespace. */
	testContext?: string | null;
	storage?: KeyValueStore | null;
	/** The default browser reader treats blocked cookies as unavailable. Pass null to disable cookies. */
	cookie?: CookieWriter | null;
	/** Shared cookie domain (e.g. `.example.com`); omitted or empty writes host-only. */
	cookieDomain?: string;
	/** v3 records to import on the first contract-2 load. */
	v3?: V3Records;
	readGpc?: () => boolean;
	clock?: SessionClock;
	uuid?: () => string;
	sdk?: string;
	/** Timer for retries and deadline recompute; `null` disables timers. */
	setTimer?: ((run: () => void, ms: number) => unknown) | null;
	/** Send queued acts after each press (default true). */
	autoFlush?: boolean;
	/**
	 * Optional consent-choice purpose scope for category-only, non-IAB policies.
	 * Merged with any remote script categories from `/init`'s `scriptRegistry`.
	 * Omit to keep the un-narrowed policy scope; pass `['necessary']` or `[]`
	 * for necessary-only.
	 */
	choicePurposes?: readonly Purpose[];
	codeServices?: Readonly<Record<string, HasCondition<Purpose>>>;
	onDiagnostic?: (code: string, detail?: unknown) => void;
	/** Fired after a visitor's act closes an open gate, once the act is queued and stored. @internal */
	onRevocation?: (flushing: Promise<void> | null) => void;
	/** Fired after `press()`, `save()`, or `dismiss()` succeeds with optional purpose category decisions. @internal */
	onActsCommitted?: (committed: CommittedChoiceActs) => void;
	/** Called when a press, save, or dismiss starts so a host can capture attribution and the exact committed snapshot. @internal */
	onChoiceStart?: (
		controlKind: ChoiceControlKind,
		source: BuildContext['source']
	) => ChoiceCommitObserver | undefined;
	/** Cross-tab locks (§3.7 rule 6); default `navigator.locks`, `null` uses the storage lease. */
	locks?: LockManagerLike | null;
	/** Without Web Locks, where the clear generation lives (§3.7 rule 6); default `indexedDB`. */
	indexedDB?: IDBFactory | null;
	/** Waits out a lease's contention window; default a timeout (immediate when timers are off). */
	pause?: (ms: number) => Promise<void>;
	/** Where other tabs' storage events arrive; default `globalThis`. */
	storageEvents?: StorageEventTarget | null;
	/**
	 * `storage.writeV3Projection` (§3.8): also write a conservative v3
	 * envelope under a separate `v3StorageKey` for v1 SDKs on the same site.
	 * Defaults to false; never in a test session and never over `recordKey`.
	 */
	writeV3Projection?: boolean;
	/** The v3 consent key the projection writes (the site's `storageKey`). */
	v3StorageKey?: string;
	/** A/B experiment on theme and policy-safe prompt layout; invalid arms are refused at init. */
	experiment?: ConsentExperiment;
	/** Server-resolved experiment arm carried into browser hydration. */
	initialExperiment?: ExperimentAssignment | null;
	/** Cookie domain/path options for experiment arm storage fallback. */
	storageConfig?: StorageConfig;
	/** Injectable random source in `[0, 1)` for deterministic experiment tests. */
	random?: () => number;
	/** External consent authority (another CMP or `webViewConsentSource()`). */
	consentSource?: ExternalConsentSource;
	/** Initial external permissions when external updates arrive via `setExternalPermissions`. */
	externalPermissions?: Partial<ConsentState>;
	/**
	 * Backend-signed identity token to start the session signed in with.
	 * When set, the first `/v1/consent/state` read carries the token.
	 */
	identityToken?: string | null;
	/**
	 * Called at most once per request when `/state` or `/commands` rejects
	 * `identityToken` with HTTP 401 (`identity_token_invalid`). Return a fresh
	 * token to retry once, or `null`/`undefined` to fail cleanly and keep
	 * device scope.
	 */
	onIdentityTokenExpired?: () =>
		| Promise<string | null | undefined>
		| string
		| null
		| undefined;
}

export type StorageEventListener = (event: { key: string | null }) => void;

export interface StorageEventTarget {
	addEventListener: (
		type: 'storage' | 'pagehide' | 'online',
		listener: StorageEventListener
	) => void;
	removeEventListener?: (
		type: 'storage' | 'pagehide' | 'online',
		listener: StorageEventListener
	) => void;
}

export const TWO_STEP_WINDOW_MS = 15 * 60 * 1000;
export const MAX_BODY_RETRIES = 1;
/** How often a session whose acts wait on another tab's sender lease looks again. */
export const LEASE_POLL_MS = 1000;
/** Sends of an act whose body this tab lacks before it is rejected. */
export const BODY_WAIT_ATTEMPTS = 3;
/** How long `start()` waits for the answer to its start-up acts before it resolves with them pending. */
export const START_SETTLE_MS = 3000;
/** Reads of `/state` that raced a newer commit and are asked again. */
export const STALE_STATE_RETRIES = 4;
/**
 * Tries of a first `/state` read that failed, each after the outbox's
 * backoff (1 s doubling: about half a minute in all), before the device's
 * own acts count without it.
 */
export const FIRST_STATE_RETRIES = 5;
export const MAX_STALE_VIEW_RETRIES = 2;
/** Clear-generation commits that may fail in a row before the page gives IndexedDB up (§3.7 rule 6). */
export const EPOCH_COMMIT_ATTEMPTS = 3;
export const PREVIEW_UUID = '00000000-0000-0000-0000-000000000000';
export const EMPTY_STATE = seedFromServer(emptyV3State());

export const V3_CATEGORIES = [
	'functionality',
	'experience',
	'analytics',
	'marketing',
] as const;

export const OPTIONAL_PURPOSE_SET: ReadonlySet<string> = new Set(
	OPTIONAL_PURPOSES
);
export const CHOICE_ACTIONS: ReadonlySet<Action> = new Set([
	'grant',
	'refuse',
	'withdraw',
]);
/** Adapter kinds whose readers narrow stored records against session gates on read. */
export const NARROWABLE_ADAPTER_KINDS: ReadonlySet<V3AdapterRecord['kind']> =
	new Set(['iab-tcf']);
/** Statuses with which the server refuses a batch whole and would refuse it again unchanged (api.md §3.9, §4.8). */
export const TERMINAL_BATCH_STATUSES: ReadonlySet<number> = new Set([
	400, 401, 404, 409, 413, 422,
]);

/**
 * What answered a superseded refusal: acts storage holds, or settles in
 * the write that removes it (`shared`); or an answer only this tab holds
 * (`alone`), which storage never takes (§3.7 rule 6): storage reflects it
 * only once it holds a state read after it.
 */
export type Supersession = 'shared' | 'alone';

export interface LiftMemory {
	requestId: string;
	at: number;
	scope: Scope;
	/** Step 1's actor and authority (`kind:ref`); step 2 must carry the same (api.md §4.6). */
	actor: ActorInfo['type'];
	authority: string | null;
	/** What step 1's view observed (server-confirmed revisions plus pending requestIds); step 2 carries the same. */
	observed: Observed;
	/** Step 1's resulting revision once acknowledged; step 2 expects it (§10.12). */
	resultingRevision?: string;
}

/**
 * A state commit on a page without IndexedDB: its outbox is in memory, so
 * its generation is stored in its own document before the record, and the
 * generations it held before come back if that write fails.
 */
export interface AloneCommit {
	gen: number;
	/** It settled a known-person act. */
	person: boolean;
	stateGen: number;
	personGen: number;
}

/** What a record write left in storage. */
export interface RecordWrite {
	/** The state generation the stored record holds. */
	gen: number;
	/** Acts whose receipt storage holds (§3.7 rule 8); `null` when there is no storage to hold any. */
	receipts: ReadonlySet<string> | null;
}

export interface ExplicitVendorDecisions {
	readonly operations: ReadonlySet<string>;
	readonly separate: ReadonlySet<string>;
}

export interface ChoiceCommitMeta {
	readonly actionAt: number;
	readonly controlKind: ChoiceControlKind;
	readonly choiceCategories?: readonly OptionalConsentCategory[];
	readonly explicitVendors?: ExplicitVendorDecisions;
}

export interface CommittedActEntry {
	readonly command: V3WireCommand;
	readonly locallyEffective: boolean;
}

/** A view an expansion was chosen in; without `drafts`, every expanding draft of the press. */
export interface ViewCheck {
	capture: SessionCapture;
	drafts?: readonly ActDraft[];
}

/** Per-draft captured view override for saves spanning multiple views. */
export interface DraftView {
	env: Envelope;
	expectedRevision: string;
	observed: Observed;
}

export type SubmittedDraft = ActDraft & { view?: DraftView };

export interface BuildContext {
	actor: ActorInfo;
	scope: Scope;
	env: Envelope | null;
	source: ActSource | 'signal';
	actionAt?: number;
	choiceMeta?: ChoiceCommitMeta;
	choiceObserver?: ChoiceCommitObserver;
	requestId?: string;
	expectedRevision?: string;
	observed?: Observed;
	/** `acknowledge`: the notice it names (§10.4, §10.12). */
	notice?: { id: string; version: string };
	/** The control pressed, when there was one: where the press was made shows what was visible (§4.6). */
	pressed?: Control;
	/** The layer a press with no control of its own was made on; default the pressed control's, else the first. */
	surface?: Control['layer'];
	/** Views the expansion was chosen in, checked before it is built (§3.4 rule 3). */
	views?: readonly ViewCheck[];
	/** When the expansion stops being accepted, on the session clock: a step 2's window (§10.7). */
	expiresAt?: number;
	/** Whether a step 2's step 1 is still the pending one, or was cancelled, replaced or completed. */
	stepOnePending?: () => boolean;
	/**
	 * Explicit non-expanding drafts staged by the caller (excluding implicit
	 * refusals of untouched switches). Used when the save itself is rejected
	 * so untouched refusals never commit while the visitor must review again.
	 */
	explicitNotExpanding?: readonly SubmittedDraft[];
	gpc: boolean;
}

/** What a press was made under, for a press that waits before it builds its acts. */
export interface PressedView {
	policy: string | undefined;
	templateSet: string | undefined;
	language: string | undefined;
	account: Core['account'];
	resets: number;
	subjectId: string;
}

/** What starting a batch's request came to. */
export type Posted =
	| { kind: 'sent'; response: Promise<V3CommandsResponse> }
	/** A clear ran first: nothing was sent. */
	| { kind: 'dropped' }
	/** The lease is no longer this tab's: nothing was sent. */
	| { kind: 'lost' }
	/** Marking the batch `sent` was not stored (storage full): nothing was sent. */
	| { kind: 'unstored' }
	/** The authority holds a newer clear generation than the batch: nothing was sent. */
	| { kind: 'cleared'; gen: number };

/** A batch on the wire, with what storage held when it went out. */
export interface InFlight {
	batch: QueuedAct[];
	request: V3CommandBatch;
	bodyHash: string | undefined;
	identity: string | null;
	clearGen: number;
	/** A clear on a page without IndexedDB keeps the generation: its answer is dropped all the same. */
	resets: number;
	gen: number;
	/** The revision storage held at `gen` then (`storedRevisionAt`). */
	base: string | null;
	localGen: number;
	/**
	 * The write marking the batch `sent` failed (storage full or
	 * unavailable): its acts go out from this tab's memory, those storage
	 * holds as it holds them (§3.7 rule 6).
	 */
	unmarked: boolean;
	/** The request starts only before this instant, when an expanding act the batch passed falls due (§3.7 rule 2). */
	passUntil: number;
	/** The request, started once marking the batch `sent` was tried. */
	post?: Promise<Posted>;
}

export interface SendErrorLoop {
	staleRetries: number;
	subjectRotations: number;
	tokenRefreshes: number;
}

export interface PressContext {
	core: Core;
	actor: ActorInfo;
	policy: ClientPolicy;
	env: Envelope;
	control: Control;
	options: PressOptions;
	base: Omit<BuildContext, 'gpc'>;
}

export type SavePlan =
	| { ok: false; reason: 'stale-view' }
	| {
			ok: true;
			drafts: SubmittedDraft[];
			explicitNotExpanding: SubmittedDraft[];
			env: Envelope;
			expectedRevision?: string;
			observed?: Observed;
			views: ViewCheck[];
	  };

/**
 * Late-bound hooks wired by `createConsentSession` so lower-layer internal
 * modules never form circular imports with higher-layer modules.
 */
export interface SessionHooks {
	applyRotatedSubject: (core: Core, previous: string, next: string) => void;
	autoFlush: (core: Core) => void;
	fetchState: (core: Core, scope: Scope) => Promise<void>;
	flush: (core: Core) => Promise<void>;
	flushQuietly: (core: Core) => Promise<void>;
	keepInit: (core: Core) => void;
	recompute: (
		core: Core,
		options?: { persist?: boolean; beforeNotify?: () => void }
	) => void;
	refresh: (core: Core) => Promise<void>;
	watchOpenActs: (core: Core) => void;
}

export interface Core {
	hooks: SessionHooks;
	options: ConsentSessionOptions;
	choicePurposes: readonly Purpose[] | undefined;
	codeServices: Readonly<Record<string, HasCondition<Purpose>>> | null;
	codeVendors: SessionCodeVendorsController | undefined;
	property: string | null;
	/** True when `property` defaulted from the browser's host name, so an older `null` record carries over. */
	defaultedProperty: boolean;
	/** True when `property` came from a shared cookie domain covering this host. */
	sharedProperty: boolean;
	test: boolean;
	clock: SessionClock;
	uuid: () => string;
	transport: V2Transport | null;
	store: KeyValueStore | null;
	cookie: CookieWriter | null;
	cookieDomain: string;
	recordKey: string;
	outbox: Outbox;
	/** The sender lock: one batch in flight across tabs (§3.7 rules 2 and 6). */
	lock: TabLock;
	/** Without Web Locks: the clear generation's authority (IndexedDB), if the browser has one. */
	epoch: EpochStore | null;
	/** The transaction this session is running, if any: its acts are the current ones. */
	tx: OutboxTx | null;
	/** The outbox clear generation this session holds state for (§3.7 rule 7). */
	clearGen: number;
	/** Bumped per `/state` request: only the latest one's answer is used. */
	stateSeq: number;
	/**
	 * Bumped by every state this tab committed that storage does not hold
	 * (its write failed, or the acts were only in memory): an answer to a
	 * request from before is not newer than it.
	 */
	localGen: number;
	/** The confirmed state is newer than storage shows: another tab's stored state is not taken until this tab commits one storage holds. */
	localAhead: boolean;
	/**
	 * While `localAhead`: the revision storage held at this tab's generation
	 * when the state it holds alone was asked for. That stored state is
	 * older than this tab's, not another tab's commit under the same number.
	 */
	aheadOf: string | null;
	/**
	 * An answer this tab holds alone acknowledged a known-person act: the
	 * state it next stores for every tab moves the person generation, so
	 * other tabs of the account read their known-person part again.
	 */
	personAhead: boolean;
	/**
	 * Acts storage holds, as this tab changed them when storage did not take
	 * the change (a settlement or retry whose write failed, or an answer
	 * whose state was this tab's alone). This tab applies and schedules them
	 * so: one answered is not sent again from here, one waiting keeps its
	 * backoff. Once one of its writes is stored, they go back to storage;
	 * an acknowledged one is sent again, so a sender stores its answer with
	 * a state that holds it (§3.7 rules 2, 4 and 6).
	 */
	unrecorded: Map<string, QueuedAct>;
	/**
	 * Refused acts storage holds that later effective acts answered, not yet
	 * removed from storage: this tab neither applies nor sends them, and
	 * drops them from storage once a write may (`mayUnstore`, §3.6 rule 4).
	 */
	superseded: Map<string, Supersession>;
	/**
	 * Per refused restrictive act: the restrictions effective acts this tab
	 * learnt of answered, those storage never took included (an answer only
	 * its memory held, since pruned). With the answers stored with the act's
	 * copies, they supersede it (§3.6 rule 4).
	 */
	answered: Map<string, string[]>;
	/** `/state` requests in flight. */
	statePending: number;
	/** No refetch for acts another tab settled before this time. */
	refetchAfter: number;
	/** A refetch asked for during that pause is scheduled. */
	refetchScheduled: boolean;
	/** Bumped per `/init` request: only the latest one's answer is used. */
	initSeq: number;
	/** The site's age input (JSON) of the `/init` request the view came from. */
	initAge: string | null;
	/** The language of the `/init` request the view came from. */
	initLanguage: string | undefined;
	/** Resulting revision per acknowledged requestId, for `pending:` references. */
	resulting: Map<string, string>;
	/** The requestId of each acknowledged act by the eventId the server recorded it under. */
	events: Map<string, string>;
	/** Formats wording slots; `null` for plain `{name}` substitution. */
	formatWording: WordingFormatter | null;
	iabVendorCheck: IABVendorGateCheck | null;
	bodies: Map<string, Envelope>;
	bodiesKey: string;
	sentBodies: Set<string>;
	/** Idempotency keys of acts whose request this page started. */
	requested: Set<string>;
	/** Acts of a batch the server rejected whole: each goes in a batch of its own. */
	alone: Set<string>;
	/** Backend returned 422 `known-person-not-available`: signed-in consent is not supported yet. */
	knownPersonUnavailable: boolean;
	/** Assigned experiment arm for this session, or `null` when none. */
	experimentAssignment: Readonly<ExperimentAssignment> | null;
	/** Prompt layout overrides of the assigned experiment arm, or `undefined`. */
	experimentLayout: ExperimentArmLayout | undefined;
	/** Theme overrides of the assigned experiment arm, or `undefined`. */
	experimentTheme: ExperimentArmTheme | undefined;
	/** Whether the assigned arm is excluded under the currently resolved policy's settings. */
	experimentExcluded: boolean;
	/** Policy hash for which the assigned arm was excluded (sticky across notice delivery until policy changes or resets). */
	experimentExcludedPolicyHash: string | null;
	/** `(experimentId, arm, policyHash)` keys whose policy-duty exclusion warning was already reported. */
	experimentConflictWarned: Set<string>;
	/** `(experimentId, arm)` pairs whose first-layer impression was sent on this page load. */
	experimentReported: Set<string>;
	/** Whether a rejected experiment impression warning has been reported once. */
	experimentImpressionWarned: boolean;
	/** Whether an Inth-assigned arm has been persisted once on first-layer display. */
	experimentStored: boolean;
	/** Current normalized external permissions, or `null` when Inth owns consent. */
	externalPermissions: Readonly<ConsentState> | null;
	/** Unsubscribe handle for `options.consentSource`, if connected. */
	disconnectExternal: (() => void) | null;
	/** The session's lifecycle (`sessionMachine`): its status, and whether it was disposed. */
	phase: FSMRunner<PhaseContext, PhaseEvent, SessionPhase>;
	/** The start-up `start()` runs, or ran last: a second call while it runs waits for it. */
	startUp: Promise<void>;
	contract: 2;
	view: PolicyView | null;
	/** A manifest table's view: when the table stops holding (§3.10), or `null` when unbounded. */
	viewValidUntil: string | null;
	/** The last hosted `/init` answer and the clock offset it arrived with, kept for the next page once the visitor has a stored choice (D7). */
	lastInit: { offsetMs: number; view: V2View } | null;
	/** Whether `lastInit` is in storage. */
	lastInitKept: boolean;
	/** Inline kept `/init` entry persisted inside record v4 once a choice exists (D7). */
	keptInit: StoredKeptInit | null;
	/** The running (or last) start-up began from the `/init` answer the last page kept (D7). */
	keptStart: boolean;
	/** Bumped per `clear()`: a retry of an earlier clear's generation commit stops once a later clear runs. */
	clearSeq: number;
	/** Bumped each time a clear, this tab's or another's, resets the session. */
	resets: number;
	/** The stored record as last decoded, with the value it was decoded from (never changed in place). */
	recordRead: { raw: string | null; record: StoredStateV4 | null } | null;
	/** This tab's clear generation is not yet in IndexedDB: no record is written under it. */
	epochPending: boolean;
	/** Holds this tab's writes until IndexedDB stores the latest clear's generation. */
	clearHold: OutboxHold | null;
	/** Pre-clear subject id kept while an IndexedDB clear commit is still pending (restored if IndexedDB is given up). */
	clearPendingSubject: string | null;
	/** Without timers: the failed clear commit the next press or flush retries. */
	clearRetry: (() => void) | null;
	/** Presses and flushes waiting on writes, which the clear's hold may keep back. */
	waiters: number;
	/** Clear-generation commits to IndexedDB that failed in a row, a superseded clear's left out. */
	epochFailures: number;
	/** The confirmed state: the device part with this session's known-person part. */
	server: V3State | null;
	/** Device-scope state, shared by every tab of this subject, and its stream generation. */
	deviceState: V3State | null;
	stateGen: number;
	/** Known-person state this session's identity read, and its generation; never shared. */
	personState: V3State | null;
	personGen: number;
	/** Acknowledged acts a confirmed state of an older generation does not hold yet. */
	retained: Map<string, QueuedAct>;
	/**
	 * Acts only this tab held whose answer's state it could not take (a
	 * state it committed meanwhile may be newer), by scope: kept applied
	 * until it commits a state of that scope read after them.
	 */
	unconfirmed: Map<string, Scope>;
	record: StoredStateV4;
	subjectId: string;
	/** The dead subject id this session rotated from on 409 `subject_conflict`, if any (used to converge without Web Locks). */
	rotatedFrom: string | null;
	/** The subject id was minted by this tab (no site, v3 or stored id). */
	minted: boolean;
	/** The stored record's `server` state was discarded as incompatible on restore. */
	serverDiscarded: boolean;
	importRestrictions: Act[];
	/** The v3 records the site supplied predate a clear (one whose cleanup never finished, or one made since): never imported. */
	v3Void: boolean;
	/** Initial `importV3OnStart` has not yet run for `options.v3`; keeps an unmigrated legacy record under `recordKey` intact until it does. */
	v3Pending: boolean;
	legacyDecisions: StoredStateV4['decisions'];
	stateConfirmed: boolean;
	awaiting: Set<Scope>;
	/**
	 * The state read a start makes for a visitor it holds no record of:
	 * `out` until its first attempt answers, fails or times out. Later
	 * attempts do not set it back.
	 */
	firstStateAttempt: 'none' | 'out' | 'settled';
	mirror: SessionState;
	/** RequestIds of unconfirmed outbox acts applied in `mirror`. */
	mirrorPending: readonly string[];
	localEffective: Map<string, boolean>;
	localReasons: Map<string, IneffectiveReason>;
	gates: Map<OperationKey, SessionGateResult>;
	gateInput: SessionGateInput | null;
	envelopes: Map<string, Envelope>;
	envelopeObserved: WeakMap<Envelope, Observed>;
	deliveredNotices: Record<string, string>;
	routes: Set<OperationKey>;
	draft: Map<string, boolean>;
	lifts: Map<string, LiftMemory>;
	/** Step 1s cancelled here or in another tab, with when each was taken: never resumed. */
	cancelledOptBackIns: Map<string, number>;
	/** Receipt per requestId and per eventId (decision entries). */
	receipts: Map<string, string>;
	/** Receipt per idempotency key, for every acknowledged act (§3.6 rule 4). */
	actReceipts: Map<string, string>;
	/** Idempotency keys whose receipt is stored under its own key. */
	receiptKeys: Set<string>;
	age: AgeInput;
	language: string | undefined;
	identityToken: string | null;
	/** Hash of the identity token: the account acts are built and sent for. */
	account: string | null;
	listeners: Set<(view: SessionView) => void>;
	/** The one live deadline timer: the instant it serves, and its token. */
	deadline: { at: string; token: object } | null;
	flushing: Promise<void> | null;
	/** A record write is asked for and not yet run. */
	recordDirty: boolean;
	timer: unknown;
	/** A look at open acts another tab may have left is scheduled. */
	watching: boolean;
	retryWakeAt?: number;
	/** The last dismissal core accepted on this page load since the last clear (`ConsentSession.dismissed`). */
	dismissed: SessionDismissal | null;
	/** Per scope, the envelope its first layer was first due on, with that policy's hash (`ConsentSession.firstDueEnvelope`). */
	firstDue: Map<
		Scope,
		{ readonly policy: string; readonly envelope: Envelope }
	>;
	/** The scopes a facade reads: `notify` records their first-due envelopes. */
	dueScopes: Set<Scope>;
	/** Non-restrictive acts the server refused as `stale-view` on this page load. */
	staleRejections: number;
	/** Stops listening to other tabs. */
	unlisten: (() => void) | null;
}
