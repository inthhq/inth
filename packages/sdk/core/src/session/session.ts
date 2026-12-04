/**
 * The consent session (impl/sdk.md §3.4): one per page, behind an explicit
 * contract-2 opt-in. It reads the policy from `/init`, mirrors the server's
 * state machine with the engine's `applyCommand`, turns presses into
 * immutable acts sent through the append-only outbox, stores record v4 and
 * gives the one `has()` its gates. Contract 1 never reaches this code.
 */

/* oxlint-disable no-use-before-define -- The session's steps call one another (send, recompute, retry); none runs before this module has loaded. */

import { digest } from '@inth/policy-packs/digest';
import {
	envelope as buildEnvelope,
	firstLayer as engineFirstLayer,
} from '@inth/policy-packs/envelope';
import type {
	Control,
	Envelope,
	FirstLayer,
} from '@inth/policy-packs/envelope';
import { allows as engineAllows, gate } from '@inth/policy-packs/gate';
import type {
	Deliveries,
	GateInput,
	GateReason,
	GateResult,
} from '@inth/policy-packs/gate';
import type { WordingVariables } from '@inth/policy-packs/message';
import { compareInstants, earliestDeadline } from '@inth/policy-packs/period';
import {
	applyCommand,
	classifyAction,
	coveringRestrictions,
	restrictionsOf,
} from '@inth/policy-packs/state';
import type {
	Act,
	Action,
	ActorInfo,
	IneffectiveReason,
	Observed,
	Scope,
	SessionState,
	StoredAdapterRecord,
} from '@inth/policy-packs/state';
import type {
	Activity,
	AdapterKind,
	AgeInput,
	OperationKey,
	Purpose,
	ResolvedPolicy,
} from '@inth/policy-packs/types';
import {
	ageCell,
	ENGINE_VERSION,
	OPTIONAL_PURPOSES,
	SETTINGS_LINK_NOTICE,
	syntheticKey,
} from '@inth/policy-packs/vocabulary';
import type {
	V3Adapter,
	V3AdapterRecord,
	V3CommandBatch,
	V3CommandsResponse,
	V3CommandTarget,
	V3Decision,
	V3InitQuery,
	V3State,
	V3WireCommand,
} from '@inth/sdk-schema/v3';
import {
	emptyV3State,
	encodeAgeParam,
	isV3AgeRange,
	V3_BATCH_MAX_BYTES,
	V3_ENVELOPE_BODY_MAX_BYTES,
	V3_SHOWN_MAX_PENDING,
} from '@inth/sdk-schema/v3-wire';

import type {
	ConsentState,
	OptionalConsentCategory,
} from '../consent-kernel.model';
import type { StorageConfig } from '../libs/cookie';
import { readCookieValueFromHeader } from '../libs/cookie/read-cookie-value-from-header';
import { resolveCookieDomain } from '../libs/cookie/resolve-cookie-domain';
import type {
	ConsentExperiment,
	ExperimentArmTheme,
	ExperimentAssignment,
} from '../libs/experiment';
import type { HasCondition } from '../libs/has';
import { warnInDevelopment } from '../libs/is-production';
import { resolveProperty } from '../libs/property.model';
import { runFSM } from '../libs/run-fsm';
import type { FSMRunner, StateScope } from '../libs/run-fsm';
import {
	resolveStorageKeys,
	STORAGE_KEY_V2,
	storageKeyFamilies,
} from '../libs/storage-keys';
import { generateUuidV7 } from '../libs/subject-uuid.model';
import type { IABVendorGateCheck } from '../modules/gate-key';
import type { ExternalConsentSource } from '../runtime/consent-runtime.model';
import { version as sdkVersion } from '../version';
import {
	canonicalChoicePurposes,
	sameChoicePurposes,
} from './choice-purposes.model';
import type { ClientPolicy, PolicyView } from './client-policy.model';
import { SUPPORTED_SEMANTICS, toPolicyView } from './client-policy.model';
import type { SessionClock } from './clock';
import { createSessionClock } from './clock';
import type { ActDraft } from './commands.model';
import {
	acceptAllActs,
	attachAdapters,
	consentStepActs,
	dismissActs,
	dropCoveredByRefusals,
	exerciseRightActs,
	liftRightActs,
	objectionActs,
	rejectAllActs,
	repeatSaveActs,
	saveActs,
} from './commands.model';
import { registerContractTwoHas } from './contract-two-has';
import type { EpochStore } from './epoch';
import {
	createEpochStore,
	defaultIndexedDB,
	EPOCH_STORE,
	TEST_EPOCH_STORE,
} from './epoch';
import {
	applyExperimentLayoutToPolicy,
	buildSessionExperimentImpression,
	commandBatchExperimentOf,
	experimentLayoutConflict,
	initSessionExperiment,
	persistSessionExperimentArm,
	sendSessionExperimentImpression,
} from './experiment';
import type { ExperimentArmLayout } from './experiment';
import {
	applyExternalGateDenial,
	connectSessionExternalSource,
	externalDeliveries,
	externalEnvelope,
	initSessionExternalPermissions,
	normalizeSessionExternalPermissions,
	withExternalPermissions,
} from './external';
import { codeVendorsOf, gateHas } from './gate-has';
import type { HasTarget, LegacyCondition } from './has';
import { accountOf } from './identity';
import { dropKeptInit, readKeptInit, writeKeptInit } from './kept-init';
import type { V3Records } from './legacy-import.model';
import { importV3 } from './legacy-import.model';
import {
	encodeStoredConsentEnvelopeCompact,
	encodeStoredConsentEnvelopeJson,
} from './legacy-read/envelope-encode.model';
import {
	legacyReaders,
	preloadLegacyReaders,
	v3SubjectOf,
} from './legacy-read/legacy-readers';
import type { StoredConsentEnvelope } from './legacy-read/record-codec.model';
import { liftRefusalOf } from './lift-refusal';
import type { LiftRefusal } from './lift-refusal';
import type {
	KeyValueStore,
	Outbox,
	OutboxHold,
	OutboxTx,
	QueuedAct,
	QueuedActView,
} from './outbox';
import {
	backoffMs,
	createOutbox,
	EXPANDING_RETRY_WINDOW_MS,
	interleave,
	isMirrored,
	isOpen,
	isRestrictive,
	jsonBytes,
	OUTBOX_V2_KEY,
	planBatch,
	storeKeys,
	streamOf,
	TAB_STALE_MS,
	TEST_OUTBOX_V2_KEY,
} from './outbox';
import { withPagePrefetch } from './page-prefetch';
import type { StoredLift, StoredStateV4 } from './record-v4.model';
import {
	cookieRestrictions,
	decisionsFromState,
	decodeRecordV4,
	emptyRecordV4,
	encodeRecordV4Cookie,
	hadDiscardedServer,
	isValidObserved,
	readRecordV4Cookie,
	RECORD_V4_KEY,
	TEST_RECORD_V4_KEY,
} from './record-v4.model';
import type { Fence, LockManagerLike, TabLock } from './sender-lock';
import {
	createTabLock,
	defaultLocks,
	SENDER_CONTENTION_MS,
	SENDER_LEASE_MS,
	STORE_LEASE_MS,
} from './sender-lock';
import { withServerInit } from './server-init';
import type { ServerInit } from './server-init';
import { sessionMachine } from './session-machine';
import type { PhaseContext, PhaseEvent, SessionPhase } from './session-machine';
import {
	IDENTITY_TOKEN_REF,
	seedFromServer,
	serverDeliveries,
	serverSeqOf,
} from './session-state.model';
import {
	observedSignalsOf,
	readGpc,
	signalApplications,
	signalMemory,
} from './signals/gpc';
import type { V2Transport, V2View, FetchLike } from './transport';
import { ConsentRequestError, createV2Transport } from './transport';
import type { SessionStatus, SessionView } from './view';
import { commandKind, localActs, targetKey } from './wire-command.model';

export type { SessionStatus, SessionView } from './view';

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
	/** A lift refused while a live signal holds the right; see `liftRefusalOf`. */
	| LiftRefusal;

export interface PressedAct {
	requestId: string;
	action: Action;
	effective: boolean | 'pending';
	/** Reason the local engine refused this act during mirror replay, if any. */
	localReason?: IneffectiveReason;
}

/**
 * A two-step lift waiting for its second step (§3.4 rule 4, §10.7). Only
 * `confirm(requestId)` takes that step, within 15 minutes of the first on
 * the session clock, under the same authority.
 */
export interface PendingLiftRequest {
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

export interface PressOptions {
	source?: 'banner' | 'dialog' | 'widget' | 'custom-ui';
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
	readonly source: NonNullable<PressOptions['source']>;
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
	 * settings surfaces pass `formatMessage` from `@inth/policy-packs/message`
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
	dismiss: (
		how: 'close' | 'continue',
		options?: Pick<PressOptions, 'source' | 'actionAt' | 'view'>
	) => Promise<PressResult>;
	acknowledge: (options?: AcknowledgeOptions) => Promise<PressResult>;
	/** Two-step lifts of this scope waiting for `confirm`, inside their window. */
	readonly pendingLifts: readonly PendingLiftRequest[];
	/**
	 * Why a lift of `right` would be refused now, in the engine's lock
	 * reason names: `signal-active` while the browser sends a signal the
	 * policy binds to that right. `undefined` when the lift would go ahead.
	 */
	liftRefusal: (right: string) => LiftRefusal | undefined;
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
	 * Keep the policies session runtime (`session.ts` + `@inth/policy-packs`)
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
		controlKind: ChoiceControlKind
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
	 * envelope for v1 SDKs on the same site. Default true; never in a test session.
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

const defaultStorage = (): KeyValueStore | null => {
	try {
		return (
			(globalThis as { localStorage?: KeyValueStore }).localStorage ?? null
		);
	} catch {
		return null;
	}
};

const resolveSessionCookieDomain = (options: ConsentSessionOptions): string =>
	options.cookieDomain ?? resolveCookieDomain(options.storageConfig);

const defaultCookie = (cookieDomain?: string): CookieWriter | null => {
	const doc = (globalThis as { document?: { cookie: string } }).document;
	if (doc === undefined) {
		return null;
	}
	const domain = cookieDomain ? `; domain=${cookieDomain}` : '';
	return {
		read(name) {
			return readCookieValueFromHeader(doc.cookie, name) ?? null;
		},
		remove(name) {
			doc.cookie = `${name}=; path=/; max-age=0; samesite=lax${domain}`;
		},
		// Values are already cookie-safe; the v4 writer measures them as written (§3.8).
		write(name, value) {
			doc.cookie = `${name}=${value}; path=/; max-age=34560000; samesite=lax${domain}`;
		},
	};
};

const TWO_STEP_WINDOW_MS = 15 * 60 * 1000;
const MAX_BODY_RETRIES = 1;
/** How often a session whose acts wait on another tab's sender lease looks again. */
const LEASE_POLL_MS = 1000;
/** Sends of an act whose body this tab lacks before it is rejected. */
const BODY_WAIT_ATTEMPTS = 3;
/** How long `start()` waits for the answer to its start-up acts before it resolves with them pending. */
const START_SETTLE_MS = 3000;

interface LiftMemory {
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

interface Core {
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
	/** Whether the assigned arm is excluded under the currently resolved policy's duties. */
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
	cancelledLifts: Map<string, number>;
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

const STATUS_OF: Record<Exclude<SessionPhase, 'disposed'>, SessionStatus> = {
	failed: 'failed',
	idle: 'pending',
	ready: 'ready',
	refreshing: 'refreshing',
	startFailed: 'failed',
	starting: 'pending',
};

const statusOf = function statusOf(core: Core): SessionStatus {
	const snapshot = core.phase.getSnapshot();
	// A start-up that began from the kept `/init` answer reports `refreshing`.
	const kept = core.keptStart && snapshot.context.last === 'pending';
	if (snapshot.value === 'disposed') {
		return kept ? 'refreshing' : snapshot.context.last;
	}
	return snapshot.value === 'starting' && core.keptStart
		? 'refreshing'
		: STATUS_OF[snapshot.value];
};

/** After `dispose()`: no timer runs and nothing new is built, stored or published. */
const isDisposed = (core: Core): boolean => core.phase.matches('disposed');

/** The backend answered 404: the project has no Inth policies enabled. */
const unconfigured = (core: Core): boolean =>
	core.phase.getSnapshot().context.unconfigured;

/** `/init` failed, or the project has no policies: gates that are not exempt stay closed. */
const failedHold = (core: Core): boolean =>
	statusOf(core) === 'failed' ||
	(core.phase.matches('refreshing') && core.phase.getSnapshot().context.held);

/** `start()` has not run, or has not finished (and did not begin from a kept `/init` answer). */
const isPending = (core: Core): boolean =>
	statusOf(core) === 'pending' && !isDisposed(core);

type StorageEventListener = (event: { key: string | null }) => void;

export interface StorageEventTarget {
	addEventListener: (
		type: 'storage' | 'pagehide',
		listener: StorageEventListener
	) => void;
	removeEventListener?: (
		type: 'storage' | 'pagehide',
		listener: StorageEventListener
	) => void;
}
/**
 * The property a session uses: an explicit `property` (including `null` for
 * project-wide) wins; when a shared cookie domain is configured via
 * `sharedProperty` or `storageConfig` (`crossSubdomain` / `defaultDomain`) and
 * the page's host is that domain or under it, uses that domain; otherwise
 * defaults in a browser to the page's host name normalised with `toProperty`;
 * outside a browser, `null`.
 */
const resolveSessionProperty = function resolveSessionProperty(
	explicit: string | null | undefined,
	sharedProperty?: string,
	storageConfig?: StorageConfig
): {
	defaultedFromHost: boolean;
	property: string | null;
	sharedDomain: boolean;
} {
	const hostname =
		typeof window === 'undefined' ? undefined : window.location?.hostname;
	return resolveProperty({
		hostname,
		property: explicit,
		sharedProperty,
		storageConfig,
	});
};

/** Whether a stored record's property matches this session (carrying over `null` when defaulted from host). */
const matchesSessionProperty = (
	core: Core,
	stored: string | null | undefined
): boolean =>
	core.sharedProperty
		? stored === core.property
		: stored === undefined ||
			stored === core.property ||
			(stored === null && core.defaultedProperty);

/** This session's stream: its subject on its property (§3.7 rule 2). */
const ownStream = (core: Core): string =>
	streamOf(core.subjectId, core.property);

const ofScope = (state: V3State, scope: Scope): V3State => ({
	adapters: {
		device: scope === 'device' ? [...(state.adapters?.device ?? [])] : [],
		'known-person':
			scope === 'known-person'
				? [...(state.adapters?.['known-person'] ?? [])]
				: [],
	},
	grants: state.grants.filter((g) => g.scope === scope),
	notices: state.notices.filter((n) => n.scope === scope),
	objections: state.objections.filter((o) => o.scope === scope),
	pendingLifts: state.pendingLifts.filter((p) => p.scope === scope),
	refusals: state.refusals.filter((r) => r.scope === scope),
	revision: state.revision,
	revisions: {
		device: scope === 'device' ? state.revisions.device : 'root',
		'known-person':
			scope === 'known-person' ? state.revisions['known-person'] : 'root',
	},
	rights: state.rights.filter((r) => r.scope === scope),
	signals: state.signals.filter((s) => s.scope === scope),
});

/** The confirmed state from its two parts; the revision is the newer part's. */
const refreshServer = function refreshServer(core: Core): void {
	const device = core.deviceState;
	const person = core.personState;
	if (device === null && person === null) {
		core.server = null;
		return;
	}
	const d = device ?? emptyV3State();
	const p = person ?? emptyV3State();
	const revision =
		person !== null && (device === null || core.personGen > core.stateGen)
			? p.revision
			: d.revision;
	core.server = {
		adapters: {
			device: [...(d.adapters?.device ?? [])],
			'known-person': [...(p.adapters?.['known-person'] ?? [])],
		},
		grants: [...d.grants, ...p.grants],
		notices: [...d.notices, ...p.notices],
		objections: [...d.objections, ...p.objections],
		pendingLifts: [...d.pendingLifts, ...p.pendingLifts],
		refusals: [...d.refusals, ...p.refusals],
		revision,
		revisions: {
			device: d.revisions.device,
			'known-person': p.revisions['known-person'],
		},
		rights: [...d.rights, ...p.rights],
		signals: [...d.signals, ...p.signals],
	};
};

/** Last revision the server confirmed per scope (`'root'` before any, including `known-person` when anonymous). */
const confirmedRevisions = (core: Core): Readonly<Record<Scope, string>> => ({
	device: core.deviceState?.revisions.device ?? 'root',
	'known-person': core.personState?.revisions['known-person'] ?? 'root',
});

/** Current observation of the session: server-confirmed per-scope revisions plus unconfirmed outbox requestIds. */
const currentObserved = (core: Core): Observed => ({
	pending: [...core.mirrorPending],
	revisions: confirmedRevisions(core),
});

/**
 * Takes a server state committed at stream generation `gen`: its device
 * part for every tab, its known-person part only when the request carried
 * this session's current identity.
 */
const commitState = function commitState(
	core: Core,
	state: V3State,
	gen: number,
	identity: string | null
): void {
	core.deviceState = ofScope(state, 'device');
	core.stateGen = gen;
	const person = identity !== null && identity === core.identityToken;
	if (person) {
		core.personState = ofScope(state, 'known-person');
		core.personGen = gen;
	}
	// Every state committed here was read after this tab's earlier answers.
	for (const [key, scope] of core.unconfirmed) {
		if (scope === 'device' || person) {
			core.unconfirmed.delete(key);
		}
	}
	refreshServer(core);
};

/** The acts this session sends and settles from: the running transaction's, else its view. */
const actsOf = (core: Core): readonly QueuedAct[] =>
	core.tx === null ? core.outbox.all() : core.tx.acts();

/** Acts as this tab holds them: storage's, with this tab's changes storage did not take (`unrecorded`, `superseded`). */
const withUnrecorded = (
	core: Core,
	acts: readonly QueuedAct[]
): readonly QueuedAct[] =>
	core.unrecorded.size === 0 && core.superseded.size === 0
		? acts
		: acts
				.filter((a) => !core.superseded.has(a.command.idempotencyKey))
				.map((a) => core.unrecorded.get(a.command.idempotencyKey) ?? a);

/** The acts the mirror applies: those, and acts this tab built whose append is still ahead. */
const viewActs = (core: Core): readonly QueuedAct[] =>
	withUnrecorded(
		core,
		core.tx === null
			? core.outbox.all()
			: [...core.tx.acts(), ...core.tx.appending()]
	);

/** Whether storage holds the act as this transaction read it (not only this tab's memory). */
const inStorage = (tx: OutboxTx, act: QueuedAct): boolean => {
	const key = act.command.idempotencyKey;
	return tx.find(key)?.status !== undefined && !tx.unsaved(key);
};

// ---------------------------------------------------------------------------
// What this tab holds apart from storage (§3.6 rule 4, §3.7 rule 6)
//
// Two rules, and every path that forgets this tab's own copies or takes a
// superseded refusal out of storage goes through them:
//
// - `recorded`: a copy in `unrecorded` or a key in `superseded` is
//   forgotten only once storage records it, checked against storage as the
//   write left it.
// - `mayUnstore`: a refusal storage holds leaves it only in a write after
//   which storage reflects every act that answered it.

/**
 * What answered a superseded refusal: acts storage holds, or settles in
 * the write that removes it (`shared`); or an answer only this tab holds
 * (`alone`), which storage never takes (§3.7 rule 6): storage reflects it
 * only once it holds a state read after it.
 */
type Supersession = 'shared' | 'alone';

/**
 * Whether storage, as read now, records what this tab holds apart from it
 * for `key`: the act left storage, or (for a copy in `unrecorded`) a write
 * that was stored changed it (`wrote`) or storage holds it settled. A
 * superseded refusal storage still holds is not recorded.
 */
const recorded = (core: Core, key: string, wrote: boolean): boolean => {
	const stored = core.outbox
		.all()
		.find((a) => a.command.idempotencyKey === key);
	if (
		stored === undefined ||
		core.outbox.unsaved().some((a) => a.command.idempotencyKey === key)
	) {
		return true;
	}
	return !core.superseded.has(key) && (wrote || !isOpen(stored));
};

const forget = function forget(
	core: Core,
	key: string,
	copy?: QueuedAct
): void {
	if (copy === undefined || core.unrecorded.get(key) === copy) {
		core.unrecorded.delete(key);
	}
	core.superseded.delete(key);
};

/** Once this transaction is stored, forgets `key` if storage records it (`recorded`). */
const releaseAfter = function releaseAfter(
	core: Core,
	tx: OutboxTx,
	key: string,
	change: { copy?: QueuedAct; wrote: boolean }
): void {
	tx.afterCommit(() => {
		if (recorded(core, key, change.wrote)) {
			forget(core, key, change.copy);
		}
	});
};

/**
 * Whether a write may take a superseded refusal out of storage: when the
 * acts that answered it are storage's, or storage holds a state read after
 * the answer this tab holds alone (this tab is no longer ahead of it), or
 * this write stores one (`sharing`).
 */
const mayUnstore = (core: Core, key: string, sharing: boolean): boolean =>
	core.superseded.get(key) !== 'alone' || sharing || !core.localAhead;

/** Takes a superseded refusal out of storage in this write, if it may; forgotten once that write is stored. */
const unstore = function unstore(
	core: Core,
	tx: OutboxTx,
	key: string,
	sharing = false
): boolean {
	if (!mayUnstore(core, key, sharing)) {
		return false;
	}
	tx.remove(key);
	releaseAfter(core, tx, key, { wrote: true });
	return true;
};

/**
 * Whether a write that stores a state read after this tab's answers moves
 * the person generation: an answer it holds alone acknowledged a
 * known-person act (`personAhead`), or a known-person refusal only such
 * answers superseded leaves storage in it. Other tabs of the account kept
 * their known-person part closed only by that refusal or never saw the
 * answer: they read it again (§3.4 rule 7, §3.6 rule 4).
 */
const movesPerson = (core: Core, tx: OutboxTx): boolean =>
	core.personAhead ||
	[...core.superseded].some(([key, kind]) => {
		const act = tx.find(key);
		return (
			kind === 'alone' &&
			act !== undefined &&
			act.command.scope === 'known-person' &&
			inStorage(tx, act)
		);
	});

/**
 * Inside a write that stores a state read after this tab's answers:
 * refusals only those answered leave storage, and those they answered in
 * part store what they answered (`storeAnswered`).
 */
const unstoreAnswered = function unstoreAnswered(
	core: Core,
	tx: OutboxTx
): void {
	for (const [key, kind] of core.superseded) {
		const act = tx.find(key);
		if (kind === 'alone' && act !== undefined && inStorage(tx, act)) {
			unstore(core, tx, key, true);
		}
	}
	storeAnswered(core, tx);
};

/**
 * The answers a refusal storage holds would store: those stored with it
 * and those this tab learnt of (`core.answered`). Undefined when storage
 * holds them all, or the act is a superseded refusal or none.
 */
const answersToStore = (
	core: Core,
	act: QueuedAct | undefined
): string[] | undefined => {
	if (
		act === undefined ||
		act.status !== 'rejected' ||
		!isRestrictive(act) ||
		core.superseded.has(act.command.idempotencyKey)
	) {
		return undefined;
	}
	const remembered = core.answered.get(act.command.idempotencyKey) ?? [];
	const stored = storedAnswers(act);
	const keys = ofAccount(act, restrictionKeys(act.command));
	const merged = keys.filter(
		(k) => stored.includes(k) || remembered.includes(k)
	);
	return merged.some((k) => !stored.includes(k)) ? merged : undefined;
};

/**
 * Only in a write after which storage reflects this tab's answers: each
 * refusal they answered stores those answers, so a reload or another tab
 * counts them (§3.6 rule 4); one they and its stored answers answer in
 * full leaves storage.
 */
const storeAnswered = function storeAnswered(core: Core, tx: OutboxTx): void {
	for (const key of core.answered.keys()) {
		const act = tx.find(key);
		const merged = answersToStore(core, act);
		if (act === undefined || merged === undefined) {
			continue;
		}
		if (merged.length === ofAccount(act, restrictionKeys(act.command)).length) {
			unstore(core, tx, key, true);
			continue;
		}
		const copy = core.unrecorded.get(key);
		if (copy !== undefined) {
			core.unrecorded.set(key, { ...copy, answered: merged });
		}
		tx.update(key, { answered: merged });
	}
};

/** Storage reflects this tab's answers, but a refusal they answered does not store them yet (an earlier such write failed). */
const answersBehind = (core: Core): boolean =>
	!core.localAhead &&
	core.store !== null &&
	!core.outbox.detached &&
	[...core.answered.keys()].some(
		(key) =>
			answersToStore(
				core,
				core.outbox.all().find((a) => a.command.idempotencyKey === key)
			) !== undefined
	);

/** Runs `change` on the latest outbox under the store lock, with its acts current. */
const transact = function transact<T>(
	core: Core,
	change: (tx: OutboxTx) => T
): Promise<T> {
	return core.outbox.transact((tx) => {
		const outer = core.tx;
		core.tx = tx;
		try {
			return change(tx);
		} finally {
			core.tx = outer;
		}
	});
};

const EMPTY_STATE = seedFromServer(emptyV3State());

/** A signed test context selects the test namespace (§3.4 rule 10). */
const isTestSession = (options: ConsentSessionOptions): boolean =>
	typeof options.testContext === 'string' && options.testContext.length > 0;

/** Without Web Locks: the clear generation's authority, if the browser has IndexedDB (§3.7 rule 6). */
const epochFor = function epochFor(
	options: ConsentSessionOptions,
	store: KeyValueStore | null,
	test: boolean
): EpochStore | null {
	const idb =
		options.indexedDB === undefined ? defaultIndexedDB() : options.indexedDB;
	return store !== null && idb !== null
		? createEpochStore(idb, test ? TEST_EPOCH_STORE : EPOCH_STORE)
		: null;
};

const baseTransportFor = function baseTransportFor(
	options: ConsentSessionOptions
): V2Transport | null {
	if (options.transport) {
		return options.transport;
	}
	if (!options.backendURL) {
		return null;
	}
	const transport = createV2Transport({
		backendURL: options.backendURL,
		fetch: options.fetch,
		testContext: options.testContext ?? null,
	});
	// The inline script sends `/init` with the global `fetch` and no test
	// context, so a custom `fetch` or a test session never takes its answer.
	return options.fetch === undefined && !isTestSession(options)
		? withPagePrefetch(transport, options.backendURL)
		: transport;
};

const transportFor = function transportFor(
	options: ConsentSessionOptions
): V2Transport | null {
	const transport = baseTransportFor(options);
	return transport && options.serverInit && !isTestSession(options)
		? withServerInit(transport, options.serverInit)
		: transport;
};

const initialIdentity = (
	token: string | null | undefined
): { account: string | null; identityToken: string | null } =>
	typeof token === 'string' && token.length > 0
		? { account: accountOf(token), identityToken: token }
		: { account: null, identityToken: null };

const initialCodeServices = (
	options: ConsentSessionOptions
): Readonly<Record<string, HasCondition<Purpose>>> | null =>
	options.codeServices ?? null;

const initialExperimentExcluded = (
	layout: ExperimentArmLayout | undefined,
	initialExperiment: ExperimentAssignment | null | undefined
): boolean => layout !== undefined && !initialExperiment;

const initialChoicePurposes = (
	options: ConsentSessionOptions
): readonly Purpose[] | undefined =>
	options.choicePurposes === undefined
		? undefined
		: canonicalChoicePurposes(options.choicePurposes);

export const createConsentSession = function createConsentSession(
	options: ConsentSessionOptions
): ConsentSession {
	if (options.contract !== 2) {
		throw new TypeError('createConsentSession needs contract: 2');
	}
	const externalPermissions = initSessionExternalPermissions(options);
	const {
		assignment: experimentAssignment,
		layout: experimentLayout,
		theme: experimentTheme,
	} = initSessionExperiment(
		externalPermissions === null ? options.experiment : undefined,
		{
			initialExperiment: options.initialExperiment,
			random: options.random,
			storage: options.storage,
			storageConfig: options.storageConfig,
		}
	);
	registerContractTwoHas(gateHas);
	const test = isTestSession(options);
	// A test session reads no production record, v3 keys included (§3.4 rule 10, §3.8).
	const sessionOptions: ConsentSessionOptions = test
		? { ...options, v3: undefined }
		: options;
	const store =
		options.storage === undefined ? defaultStorage() : options.storage;
	const outboxKey = test ? TEST_OUTBOX_V2_KEY : OUTBOX_V2_KEY;
	const recordKey = test ? TEST_RECORD_V4_KEY : RECORD_V4_KEY;
	const transport = transportFor(options);
	const clock = options.clock ?? createSessionClock();
	const uuid = options.uuid ?? generateUuidV7;
	const pause =
		options.pause ??
		((ms: number) =>
			new Promise<void>((resolve) => {
				// Without timers the wait is one task: other pages' work still runs.
				globalThis.setTimeout(resolve, options.setTimer === null ? 0 : ms);
			}));
	const locks = options.locks === undefined ? defaultLocks() : options.locks;
	const epoch = locks === null ? epochFor(options, store, test) : null;
	const setTimer =
		options.setTimer === undefined ? globalThis.setTimeout : options.setTimer;
	const lockOptions = {
		locks,
		// Each tab anchors its session clock to its own `/init`; leases need the shared wall clock.
		now: () => clock.wallMs(),
		owner: uuid(),
		pause,
		setTimer,
		store,
	};
	const { defaultedFromHost, property, sharedDomain } = resolveSessionProperty(
		sessionOptions.property,
		sessionOptions.sharedProperty,
		sessionOptions.storageConfig
	);
	const cookieDomain = resolveSessionCookieDomain(sessionOptions);
	const initial = initialIdentity(options.identityToken);
	// The handlers run on later transitions only, once `core` exists.
	const phase = runFSM(sessionMachine, {
		ready: (_snapshot, scope) => retryFirstState(core, scope, 1),
		starting: (_snapshot, scope) => {
			core.startUp = startUp(core, scope);
		},
	});
	const core: Core = {
		account: initial.account,
		actReceipts: new Map(),
		age: options.age ?? 'unknown',
		aheadOf: null,
		alone: new Set(),
		answered: new Map(),
		awaiting: new Set(),
		bodies: new Map(),
		bodiesKey: `${outboxKey}-envelope:`,
		cancelledLifts: new Map(),
		choicePurposes: initialChoicePurposes(sessionOptions),
		clearGen: 0,
		clearHold: null,
		clearPendingSubject: null,
		clearRetry: null,
		clearSeq: 0,
		clock,
		codeServices: initialCodeServices(sessionOptions),
		codeVendors: undefined,
		contract: 2,
		cookie:
			options.cookie === undefined
				? defaultCookie(cookieDomain)
				: options.cookie,
		cookieDomain,
		deadline: null,
		defaultedProperty: defaultedFromHost,
		deliveredNotices: {},
		deviceState: null,
		disconnectExternal: null,
		dismissed: null,
		draft: new Map(),
		dueScopes: new Set(),
		envelopeObserved: new WeakMap(),
		envelopes: new Map(),
		epoch,
		epochFailures: 0,
		epochPending: false,
		events: new Map(),
		experimentAssignment,
		experimentConflictWarned: new Set(),
		experimentExcluded: initialExperimentExcluded(
			experimentLayout,
			options.initialExperiment
		),
		experimentExcludedPolicyHash: null,
		experimentImpressionWarned: false,
		experimentLayout,
		experimentReported: new Set(),
		experimentStored: false,
		experimentTheme,
		externalPermissions,
		firstDue: new Map(),
		firstStateAttempt: 'none',
		flushing: null,
		formatWording: options.formatWording ?? null,
		gateInput: null,
		gates: new Map(),
		iabVendorCheck: null,
		identityToken: initial.identityToken,
		importRestrictions: [],
		initAge: null,
		initLanguage: undefined,
		initSeq: 0,
		keptStart: false,
		knownPersonUnavailable: false,
		language: options.language,
		lastInit: null,
		lastInitKept: false,
		legacyDecisions: {},
		lifts: new Map(),
		listeners: new Set(),
		localAhead: false,
		localEffective: new Map(),
		localGen: 0,
		localReasons: new Map(),
		lock: createTabLock({
			...lockOptions,
			leaseMs: SENDER_LEASE_MS,
			name: outboxKey,
		}),
		minted: false,
		mirror: EMPTY_STATE,
		mirrorPending: [],
		options: sessionOptions,
		// Without Web Locks no store lock exists: each tab writes only its own document (§3.7 rule 6).
		outbox: createOutbox({
			// Without the authority a tab never replays another tab's acts: it can't tell whether a clear dropped them.
			adopt: epoch !== null,
			key: outboxKey,
			layout: locks === null ? 'tab' : 'shared',
			lock:
				locks === null || store === null
					? null
					: createTabLock({
							...lockOptions,
							leaseMs: STORE_LEASE_MS,
							name: `${outboxKey}-store`,
							setTimer: null,
						}),
			now: lockOptions.now,
			pause,
			setTimer,
			store,
			tab: lockOptions.owner,
		}),
		personAhead: false,
		personGen: 0,
		personState: null,
		phase,
		property,
		receiptKeys: new Set(),
		receipts: new Map(),
		record: emptyRecordV4(),
		recordDirty: false,
		recordKey,
		recordRead: null,
		refetchAfter: 0,
		refetchScheduled: false,
		requested: new Set(),
		resets: 0,
		resulting: new Map(),
		retained: new Map(),
		rotatedFrom: null,
		routes: new Set(),
		sentBodies: new Set(),
		server: null,
		serverDiscarded: false,
		sharedProperty: sharedDomain,
		staleRejections: 0,
		startUp: Promise.resolve(),
		stateConfirmed: true,
		stateGen: 0,
		statePending: 0,
		stateSeq: 0,
		store,
		subjectId: '',
		superseded: new Map(),
		test,
		timer: null,
		transport,
		tx: null,
		unconfirmed: new Map(),
		unlisten: null,
		unrecorded: new Map(),
		uuid,
		v3Void: false,
		view: null,
		viewValidUntil: null,
		waiters: 0,
		watching: false,
	};
	core.outbox.onDrop = (act, reason) =>
		diagnostic(core, reason, act.command.idempotencyKey);
	// Storage unavailable (§3.7 rule 6): the act lives only in this tab until a write succeeds.
	core.outbox.onUnsaved = (act) =>
		diagnostic(core, 'act-not-durable', act.command.idempotencyKey);
	core.clearGen = core.outbox.clearGen();
	if (core.externalPermissions === null) {
		initSessionStorage(core, outboxKey);
	}
	return facade(core, { type: 'subject' }, 'device');
};

const initSessionStorage = function initSessionStorage(
	core: Core,
	outboxKey: string
): void {
	if (restoreRecord(core)) {
		core.v3Void = true;
		finishClear(core);
	}
	listenForOtherTabs(core, outboxKey);
};

/** A record from before the last clear: that clear's cleanup did not finish, so this page finishes it. */
const finishClear = async function finishClear(core: Core): Promise<void> {
	try {
		await transact(core, (tx) => {
			syncStored(core, tx.clearGen, readRecord(core));
		});
	} catch (error) {
		diagnostic(core, 'record-write-failed', error);
	}
};

/** The subject: the site's, else a v3 record's (§3.8 import), else the stored record's. */
const knownSubjectId = function knownSubjectId(
	options: ConsentSessionOptions
): string | undefined {
	const { v3 } = options;
	return (
		options.subjectId ??
		v3?.envelope?.subject?.subjectId ??
		v3?.vendors?.subject?.subjectId ??
		v3?.optOut?.subject?.subjectId
	);
};

/** Whether a stored record is this subject's on this property. */
const recordFits = function recordFits(
	core: Core,
	found: StoredStateV4,
	subjectId: string | undefined
): boolean {
	return (
		(subjectId === undefined || found.subject?.subjectId === subjectId) &&
		matchesSessionProperty(core, found.property)
	);
};

/**
 * One origin holds one property (§3.8): the record and the receipts stored
 * beside it are keyed by origin and subject only, so a second property on
 * the origin replaces the first one's record and lists its receipts.
 */
const warnOtherProperty = function warnOtherProperty(
	core: Core,
	found: StoredStateV4
): void {
	const { property } = core;
	if (matchesSessionProperty(core, found.property)) {
		return;
	}
	diagnostic(core, 'property-mismatch', { property, stored: found.property });
	warnInDevelopment(
		`[inth] This origin's consent record belongs to property ${JSON.stringify(found.property)}, not ${JSON.stringify(property)}. Use one property per origin: this session replaces that record, and receipts stored for the same subject are shared.`
	);
};

/**
 * Loads record v4; a record of another subject or property never seeds
 * this mirror, nor one from before the last clear (§3.7 rule 7). Returns
 * true when storage holds such a stale record.
 */
const resolveRestoredSubject = (
	core: Core,
	rawSubjectId: string | undefined,
	subjectId: string | undefined,
	stored: StoredStateV4 | null
): {
	effectiveStored: StoredStateV4 | null;
	minted: boolean;
	rotatedFrom: string | null;
	subjectId: string;
} => {
	const storedSubject = stored?.subject?.subjectId;
	const replacedStored =
		storedSubject === undefined
			? undefined
			: core.outbox.replacement(storedSubject);
	const storedRotated =
		replacedStored !== undefined && replacedStored !== storedSubject;
	let rotatedFrom: string | null = null;
	if (rawSubjectId !== undefined && subjectId !== rawSubjectId) {
		rotatedFrom = rawSubjectId;
	} else if (storedRotated) {
		rotatedFrom = storedSubject ?? null;
	}
	return {
		effectiveStored: storedRotated ? null : stored,
		minted:
			subjectId === undefined &&
			storedSubject === undefined &&
			replacedStored === undefined,
		rotatedFrom,
		subjectId: subjectId ?? replacedStored ?? storedSubject ?? core.uuid(),
	};
};

/** The key families a shared-domain subject is read from: the v3 key's. */
const sharedSubjectFamilies = (options: ConsentSessionOptions) =>
	storageKeyFamilies(
		resolveStorageKeys(
			options.v3StorageKey === undefined
				? options.storageConfig
				: { ...options.storageConfig, storageKey: options.v3StorageKey }
		)
	);

/**
 * Whether a session created with `options` would decode a shared-domain
 * cookie for its subject, which needs the legacy readers loaded. Not when
 * every such cookie is a v3 copy naming the subject of the record this
 * origin holds for the session's property: that subject is restored either
 * way, as a returning visitor's is after every choice.
 *
 * @internal
 */
export const readsSharedCookieSubject = function readsSharedCookieSubject(
	options: ConsentSessionOptions
): boolean {
	const cookieDomain = resolveSessionCookieDomain(options);
	if (isTestSession(options) || cookieDomain === '') {
		return false;
	}
	const cookie =
		options.cookie === undefined ? defaultCookie(cookieDomain) : options.cookie;
	if (!cookie?.read) {
		return false;
	}
	const raws = sharedSubjectFamilies(options)
		.map((family) => cookie.read?.(family.consent))
		.filter((raw): raw is string => typeof raw === 'string' && raw !== '');
	if (raws.length === 0) {
		return false;
	}
	try {
		const store =
			options.storage === undefined ? defaultStorage() : options.storage;
		const record = decodeRecordV4(store?.getItem(RECORD_V4_KEY) ?? null);
		const subjectId = record?.subject?.subjectId;
		const { defaultedFromHost, property, sharedDomain } =
			resolveSessionProperty(
				options.property,
				options.sharedProperty,
				options.storageConfig
			);
		// As `matchesSessionProperty` decides for the session.
		const fits =
			record !== null &&
			(sharedDomain
				? record.property === property
				: record.property === undefined ||
					record.property === property ||
					(record.property === null && defaultedFromHost));
		return !(
			fits &&
			subjectId !== undefined &&
			raws.every((raw) => v3SubjectOf(raw) === subjectId)
		);
	} catch {
		return true;
	}
};

/**
 * Reads a subject id from the shared domain's projection or legacy c15t cookie
 * when this hostname has no local record and a shared cookie domain is active.
 * Decoding one needs the legacy readers; the session kernel loads them before
 * it creates a session that would (`readsSharedCookieSubject`). A session
 * created without them reads no subject from a cookie it finds, and starts
 * loading them.
 */
const readSharedCookieSubjectId = function readSharedCookieSubjectId(
	core: Core
): string | undefined {
	if (core.test || core.cookieDomain === '' || !core.cookie?.read) {
		return undefined;
	}
	const now = core.clock.wallMs();
	for (const family of sharedSubjectFamilies(core.options)) {
		const raw = core.cookie.read(family.consent);
		if (raw === null || raw === undefined || raw === '') {
			continue;
		}
		const readers = legacyReaders.module;
		if (readers === undefined) {
			// The record's own subject is restored anyway when the cookie names it.
			if (readsSharedCookieSubject(core.options)) {
				diagnostic(core, 'legacy-readers-not-loaded', { key: family.consent });
				void preloadLegacyReaders();
			}
			return undefined;
		}
		const candidate = readers.decodeStoredConsentCandidate(
			readers.parseRawCookieCandidate(raw, family.consent, 'cookie'),
			now
		);
		if (candidate.status === 'valid' && candidate.record.subject?.subjectId) {
			return candidate.record.subject.subjectId;
		}
	}
	return undefined;
};

const restoreRecord = function restoreRecord(core: Core): boolean {
	const explicitSubjectId = knownSubjectId(core.options);
	const found = readRecord(core);
	if (found !== null) {
		warnOtherProperty(core, found);
	}
	const stale = found !== null && (found.clearGen ?? 0) < core.clearGen;
	const rawSubjectId =
		explicitSubjectId ?? (stale ? undefined : readSharedCookieSubjectId(core));
	const subjectId =
		rawSubjectId === undefined
			? undefined
			: (core.outbox.replacement(rawSubjectId) ?? rawSubjectId);
	const stored =
		found !== null && !stale && recordFits(core, found, subjectId)
			? found
			: null;
	const restored = resolveRestoredSubject(
		core,
		rawSubjectId,
		subjectId,
		stored
	);
	core.minted = restored.minted;
	core.serverDiscarded =
		restored.effectiveStored !== null &&
		hadDiscardedServer(restored.effectiveStored);
	core.subjectId = restored.subjectId;
	core.rotatedFrom = restored.rotatedFrom;
	adoptRecord(core, restored.effectiveStored ?? emptyRecordV4(), {
		fenced: stale,
	});
	return stale;
};

const receiptPrefix = (core: Core): string => `${core.recordKey}-receipt:`;

/** A subject's receipts, each under its own key; the prefix finds them without a record that lists them. */
const subjectReceipts = (core: Core, subjectId: string): string =>
	`${receiptPrefix(core)}${encodeURIComponent(subjectId)}:`;

const receiptKey = (core: Core, idempotencyKey: string): string =>
	`${subjectReceipts(core, core.subjectId)}${idempotencyKey}`;

/** Storage keys with a prefix; none when storage can't list its keys. */
const keysWith = (core: Core, prefix: string): string[] =>
	core.store === null
		? []
		: storeKeys(core.store).filter((k) => k.startsWith(prefix));

/** Whether an act the outbox holds now, so one built since the last clear, has this idempotency key. */
const liveAct = (core: Core, key: string): boolean =>
	actsOf(core).some((a) => a.command.idempotencyKey === key);

/**
 * Reads the receipts this session lacks: those a stored record lists, and
 * every one stored under this subject's prefix (without Web Locks a tab
 * whose view lagged may have rewritten the record without one, §3.7 rule 8).
 * `fenced`: a clear's cleanup never finished, so a prefix receipt counts
 * only for an act built since that clear.
 */
const loadReceipts = function loadReceipts(
	core: Core,
	stored: StoredStateV4,
	fenced = false
): void {
	for (const [key, receipt] of Object.entries(stored.receipts ?? {})) {
		core.actReceipts.set(key, receipt);
	}
	const prefix = subjectReceipts(core, core.subjectId);
	const keys = new Set([
		...(stored.receiptKeys ?? []),
		...keysWith(core, prefix)
			.map((k) => k.slice(prefix.length))
			.filter((key) => !fenced || liveAct(core, key)),
	]);
	for (const key of keys) {
		if (core.receiptKeys.has(key)) {
			continue;
		}
		try {
			const receipt = core.store?.getItem(receiptKey(core, key));
			if (receipt) {
				core.actReceipts.set(key, receipt);
				core.receiptKeys.add(key);
			}
		} catch {
			// Unreadable now: read again with the next record.
		}
	}
};

/** The record as the session shows it: the stored one with every receipt. */
const withReceipts = (core: Core, record: StoredStateV4): StoredStateV4 => ({
	...record,
	receipts: Object.fromEntries(core.actReceipts),
});

/** Takes a stored record of this subject as the session's own. */
const adoptRecord = function adoptRecord(
	core: Core,
	stored: StoredStateV4,
	{ fenced = false }: { fenced?: boolean } = {}
): void {
	loadReceipts(core, stored, fenced);
	adoptEvents(core, stored);
	core.record = withReceipts(core, stored);
	core.deviceState =
		stored.server === null ? null : ofScope(stored.server, 'device');
	core.stateGen = stored.stateGen ?? 0;
	refreshServer(core);
	core.importRestrictions = [...(stored.imported ?? [])];
	for (const [notice, entry] of Object.entries(stored.deliveries ?? {})) {
		core.deliveredNotices[notice] ??= entry.at;
	}
	const now = core.clock.nowMs();
	for (const [key, memory] of storedStepOnes(core, stored)) {
		if (now - memory.at <= TWO_STEP_WINDOW_MS && !core.lifts.has(key)) {
			core.lifts.set(key, { ...memory });
		}
	}
};

/**
 * Takes the step 1s a stored record lists as cancelled, dropping what this
 * tab remembers of them, and returns the step 1s it lists that are not.
 */
const storedStepOnes = function storedStepOnes(
	core: Core,
	stored: StoredStateV4
): [string, StoredLift][] {
	const lifts = Object.entries(stored.lifts ?? {});
	for (const [, memory] of lifts) {
		if (memory.cancelled === true) {
			core.cancelledLifts.set(memory.requestId, memory.at);
		}
	}
	for (const [key, memory] of core.lifts) {
		if (core.cancelledLifts.has(memory.requestId)) {
			core.lifts.delete(key);
		}
	}
	return lifts.filter(
		(entry): entry is [string, StoredLift] =>
			entry[1].cancelled !== true &&
			!core.cancelledLifts.has(entry[1].requestId)
	);
};

/**
 * Takes another tab's newer device state of this subject (its known-person
 * part never: that stays with the identity that read it), its receipts,
 * deliveries and imported restrictions.
 */
const adoptShared = function adoptShared(
	core: Core,
	stored: StoredStateV4
): void {
	loadReceipts(core, stored);
	adoptEvents(core, stored);
	for (const [notice, entry] of Object.entries(stored.deliveries ?? {})) {
		core.deliveredNotices[notice] ??= entry.at;
	}
	for (const [key, memory] of storedStepOnes(core, stored)) {
		const mine = core.lifts.get(key);
		if (mine?.requestId === memory.requestId) {
			mine.resultingRevision ??= memory.resultingRevision;
		} else if (mine === undefined || memory.at >= mine.at) {
			// A step 1 another tab pressed since replaces an older one this tab remembers.
			core.lifts.set(key, { ...memory });
		}
	}
	const known = new Set(core.importRestrictions.map((a) => a.requestId));
	core.importRestrictions = [
		...core.importRestrictions,
		...(stored.imported ?? []).filter((a) => !known.has(a.requestId)),
	];
	// A state this tab holds that storage doesn't may be newer than any stored one: refetched instead.
	// Without Web Locks nothing orders two tabs' commits, so a stored state is never taken over this
	// tab's own; a newer generation in storage makes it read `/state` again (§3.7 rule 6).
	if (
		core.localAhead ||
		core.outbox.layout === 'tab' ||
		(stored.stateGen ?? 0) <= core.stateGen
	) {
		return;
	}
	core.deviceState =
		stored.server === null ? null : ofScope(stored.server, 'device');
	core.stateGen = stored.stateGen ?? 0;
	refreshServer(core);
	if (stored.server !== null) {
		core.stateConfirmed = true;
		core.awaiting.delete('device');
	}
};

/**
 * The stream generation storage holds: the outbox's, or the record's (of
 * this clear) if a write fell behind. A page without IndexedDB holds its
 * outbox in memory, so it reads the stored documents' too.
 */
const currentGen = (
	core: Core,
	tx: OutboxTx,
	stored: StoredStateV4 | null
): number =>
	Math.max(
		tx.gen(ownStream(core)),
		storedGen(core, stored),
		core.outbox.storedGen(ownStream(core))
	);

/** The stream generation storage held when this tab last read it. */
const sharedGen = (core: Core): number =>
	Math.max(
		core.outbox.gen(ownStream(core)),
		storedGen(core, readRecord(core)),
		core.outbox.storedGen(ownStream(core))
	);

/** The generation a new state commit takes: above storage's and above this tab's own. */
const nextGen = (core: Core, current: number): number =>
	Math.max(current, core.stateGen, core.personGen) + 1;

/**
 * After this tab committed a state for every tab: other tabs see it once
 * this transaction's outbox write (which holds its generation) is stored.
 * Until then no stored state is taken over it; if that write fails, it
 * stays this tab's alone and answers to earlier requests are not newer.
 * The state was asked for while storage held generation `current`, at
 * revision `base` (`storedRevisionAt`).
 */
const shareCommit = function shareCommit(
	core: Core,
	tx: OutboxTx,
	current: number,
	base: string | null
): void {
	if (core.store === null) {
		return;
	}
	core.localAhead = true;
	if (movesPerson(core, tx)) {
		const stream = ownStream(core);
		tx.setPersonGen(stream, Math.max(tx.gen(stream), tx.personGen(stream)));
	}
	unstoreAnswered(core, tx);
	const mine = core.localGen;
	const { stateGen, personGen } = core;
	tx.afterCommit(() => {
		if (core.localGen === mine) {
			core.localAhead = false;
			core.personAhead = false;
			core.aheadOf = null;
		}
	});
	tx.afterAbort(() => {
		core.localGen += 1;
		// Not above what storage holds: another tab's next commit takes the next generation, and this tab must
		// see it is behind. Not below it either: the state is newer than what storage held then.
		const tookPerson = core.personGen !== personGen;
		core.stateGen = Math.max(stateGen, current);
		core.personGen = tookPerson
			? Math.max(
					personGen,
					Math.min(current, core.outbox.personGen(ownStream(core)))
				)
			: personGen;
		goAhead(core, base);
	});
};

/** This tab holds a state storage does not, newer than the one storage held at its generation then. */
const goAhead = function goAhead(core: Core, base: string | null): void {
	core.localAhead = true;
	core.aheadOf = base;
};

/** The revision a stored record holds at generation `gen` of this session's stream, if it holds that one. */
const storedRevisionAt = (
	core: Core,
	stored: StoredStateV4 | null,
	gen: number
): string | null =>
	ownRecord(core, stored) && storedGen(core, stored) === gen
		? stored.revision
		: null;

const recordOfProperty = (core: Core, stored: StoredStateV4): boolean =>
	matchesSessionProperty(core, stored.property);

/**
 * Joins what other tabs stored (§3.7 rule 6) before the mirror is computed:
 * a clear another tab ran, and a newer server state for this subject and
 * property (so a settled act's overlay never gives way to an older state).
 * A subject this tab minted, with no acts of its own, yields to the subject
 * another tab stored. Returns true when another tab's clear reset the session.
 */
const syncFromOtherTabs = function syncFromOtherTabs(core: Core): boolean {
	// Until this tab's clear has its generation, nothing stored is known to be from after it.
	if (core.store === null || core.epochPending) {
		return false;
	}
	return syncStored(
		core,
		core.tx?.clearGen ?? core.outbox.clearGen(),
		readRecord(core)
	);
};

/**
 * The clear generation this session belongs to after storage as read now.
 * A record written after a clear this tab has not seen yet carries that
 * clear too. This tab's own clear, not yet stored, takes a generation above
 * one another tab stored meanwhile (§3.7 rule 6).
 */
const latestClear = function latestClear(
	core: Core,
	clearGen: number,
	found: StoredStateV4 | null
): number {
	const seen = Math.max(clearGen, found?.clearGen ?? 0);
	return core.outbox.clearPending && seen >= core.clearGen ? seen + 1 : seen;
};

/**
 * Joins storage as read now (under the store lock inside a transaction):
 * a later clear resets the session; a record of an older clear generation
 * is ignored. The outbox is read before the record, and every writer stores
 * the record first, so a settled act never leaves the view before the state
 * that holds it arrives. Returns true when a clear reset the session.
 */
const syncRotatedSubject = function syncRotatedSubject(core: Core): void {
	if (core.outbox.detached) {
		return;
	}
	const outbox = core.tx ?? core.outbox;
	const replaced =
		outbox.replacement(core.subjectId) ??
		(core.rotatedFrom === null
			? undefined
			: outbox.replacement(core.rotatedFrom));
	if (replaced !== undefined && replaced !== core.subjectId) {
		const origin = core.rotatedFrom ?? core.subjectId;
		applyRotatedSubject(core, core.subjectId, replaced);
		core.rotatedFrom = origin;
	}
};

const adoptSubjectFromOutbox = function adoptSubjectFromOutbox(
	core: Core
): void {
	if (!core.minted) {
		return;
	}
	const acts = actsOf(core);
	if (acts.some((a) => a.subjectId === core.subjectId)) {
		return;
	}
	const sharedAct = acts.find(
		(a) =>
			(a.clearGen ?? 0) >= core.clearGen &&
			a.property === core.property &&
			(a.localOnly === true) === (core.transport === null) &&
			a.subjectId !== core.subjectId
	);
	if (sharedAct !== undefined) {
		core.subjectId = sharedAct.subjectId;
		core.minted = false;
	}
};

const syncStored = function syncStored(
	core: Core,
	clearGen: number,
	stored: StoredStateV4 | null
): boolean {
	// A page that gave IndexedDB up takes only the other tabs' clears: their records hold what its clear dropped.
	const found = core.outbox.detached ? null : stored;
	const latest = latestClear(core, clearGen, found);
	const reset = latest > core.clearGen;
	if (reset) {
		if (core.tx === null) {
			core.outbox.reload();
		}
		resetSession(core, latest);
	}
	syncRotatedSubject(core);
	if (found !== null && (found.clearGen ?? 0) < clearGen && core.tx !== null) {
		removeStale(core, found);
		return reset;
	}
	if (
		found === null ||
		(found.clearGen ?? 0) < core.clearGen ||
		!recordOfProperty(core, found)
	) {
		adoptSubjectFromOutbox(core);
		return reset;
	}
	const storedSubject = found.subject?.subjectId;
	if (storedSubject !== core.subjectId) {
		const ownActs = actsOf(core).some((a) => a.subjectId === core.subjectId);
		if (core.minted && storedSubject !== undefined && !ownActs) {
			core.subjectId = storedSubject;
			core.minted = false;
			if (core.outbox.layout === 'tab') {
				adoptShared(core, found);
			} else {
				adoptRecord(core, found);
				core.stateConfirmed = true;
				core.awaiting.delete('device');
			}
		}
		return reset;
	}
	adoptShared(core, found);
	return reset;
};

/** The v3 key the projection writes, or `null` when this session writes none (§3.8). */
const v3KeyOf = (core: Core): string | null =>
	!core.test && core.options.writeV3Projection !== false
		? (core.options.v3StorageKey ??
			core.options.storageConfig?.storageKey ??
			STORAGE_KEY_V2)
		: null;

/** Removes a key (and its cookie); false when storage refused the removal. */
const removeKey = function removeKey(
	core: Core,
	key: string,
	cookie: boolean
): boolean {
	let removed = true;
	try {
		core.store?.removeItem(key);
	} catch (error) {
		removed = false;
		diagnostic(core, 'storage-remove-failed', { error, key });
	}
	if (cookie) {
		try {
			core.cookie?.remove?.(key);
		} catch (error) {
			diagnostic(core, 'cookie-remove-failed', { error, key });
		}
	}
	return removed;
};

/**
 * Inside a transaction: a record from before the clear storage holds
 * means that clear's cleanup did not finish (its tab died, a removal
 * threw, or a tab that had not seen it wrote after it). Finishes it: the
 * record, the receipts it lists, its cookie and the v3 projection go. This
 * only ever moves storage forward to that clear (§3.7 rule 7).
 */
const removeStale = function removeStale(
	core: Core,
	stale: StoredStateV4
): void {
	const v3Key = v3KeyOf(core);
	if (v3Key !== null) {
		removeKey(core, v3Key, true);
	}
	let receiptsGone = true;
	const subject = stale.subject?.subjectId;
	if (subject !== undefined) {
		const prefix = subjectReceipts(core, subject);
		// A receipt whose own write landed before its record write failed is listed nowhere.
		const unlisted = keysWith(core, prefix)
			.map((k) => k.slice(prefix.length))
			.filter((key) => !liveAct(core, key));
		for (const key of new Set([...(stale.receiptKeys ?? []), ...unlisted])) {
			receiptsGone = removeKey(core, `${prefix}${key}`, false) && receiptsGone;
		}
	}
	if (receiptsGone) {
		removeKey(core, core.recordKey, true);
		return;
	}
	// The stored record fences what is left until a later load removes it; its cookie goes now.
	try {
		core.cookie?.remove?.(core.recordKey);
	} catch (error) {
		diagnostic(core, 'cookie-remove-failed', { error, key: core.recordKey });
	}
};

/**
 * Forgets what the session holds for the visitor after a clear, this tab's
 * or another's (§3.7 rule 7): answers to anything sent before it are
 * dropped. Storage is the clearing tab's to remove.
 */
const resetSession = function resetSession(core: Core, clearGen: number): void {
	core.resets += 1;
	core.v3Void = true;
	core.clearGen = clearGen;
	core.stateSeq += 1;
	core.localGen += 1;
	core.localAhead = false;
	core.personAhead = false;
	core.aheadOf = null;
	core.rotatedFrom = null;
	if (
		core.options.subjectId === undefined &&
		!core.outbox.detached &&
		(!core.minted ||
			core.server !== null ||
			core.deviceState !== null ||
			core.stateGen > 0 ||
			actsOf(core).length > 0)
	) {
		core.subjectId = core.uuid();
		core.minted = true;
	}
	core.bodies.clear();
	core.server = null;
	core.deviceState = null;
	core.personState = null;
	// The state starts again where the clear left the stream; later commits are newer than it.
	core.stateGen = (core.tx ?? core.outbox).clearedGen(ownStream(core));
	core.personGen = core.stateGen;
	core.retained.clear();
	core.unconfirmed.clear();
	core.unrecorded.clear();
	core.superseded.clear();
	core.answered.clear();
	core.receiptKeys.clear();
	core.stateConfirmed = true;
	core.awaiting.clear();
	core.record = emptyRecordV4();
	core.deliveredNotices = {};
	core.routes.clear();
	core.draft.clear();
	core.lifts.clear();
	core.receipts.clear();
	core.actReceipts.clear();
	core.resulting.clear();
	core.sentBodies.clear();
	core.requested.clear();
	core.importRestrictions = [];
	core.legacyDecisions = {};
	core.localEffective.clear();
	core.localReasons.clear();
	core.mirrorPending = [];
	// The person is asked again after a clear, on this page too.
	core.dismissed = null;
	core.firstDue.clear();
	core.experimentExcludedPolicyHash = null;
};

/** Another tab's outbox or record writes join this tab's mirror (§3.7 rule 6). */
const listenForOtherTabs = function listenForOtherTabs(
	core: Core,
	outboxKey: string
): void {
	const target =
		core.options.storageEvents === undefined
			? (globalThis as Partial<StorageEventTarget>)
			: core.options.storageEvents;
	if (
		core.store === null ||
		target === null ||
		typeof target.addEventListener !== 'function'
	) {
		return;
	}
	const onStorage: StorageEventListener = (event) => {
		if (
			event.key === outboxKey ||
			event.key?.startsWith(`${outboxKey}:`) === true ||
			event.key === core.recordKey ||
			event.key === null
		) {
			// Read only: this tab writes nothing from what another tab wrote.
			core.outbox.reload();
			recompute(core, { persist: false });
		}
	};
	// Without Web Locks each tab's own outbox document is its own to remove (§3.7 rule 6).
	const onPageHide = () => core.outbox.retire();
	target.addEventListener('storage', onStorage);
	target.addEventListener('pagehide', onPageHide);
	core.unlisten = () => {
		target.removeEventListener?.('storage', onStorage);
		target.removeEventListener?.('pagehide', onPageHide);
	};
};

/**
 * Whether an act is this session's: its subject, its property and its mode
 * (§3.10), built since its last clear (§3.7 rule 7). Until IndexedDB gives
 * that clear's generation, only acts this tab built since count: another
 * tab's may be from before it.
 */
const belongs = (core: Core, act: QueuedAct): boolean =>
	(core.epochPending
		? core.outbox.awaitsClear(act)
		: (act.clearGen ?? 0) >= core.clearGen) &&
	act.subjectId === core.subjectId &&
	act.property === core.property &&
	(act.localOnly === true) === (core.transport === null);

/** Whether the mirror applies an act: this session's, and a known-person one only for its account. */
const mirrorable = (core: Core, act: QueuedAct): boolean =>
	belongs(core, act) &&
	(act.command.scope !== 'known-person' ||
		(act.account ?? null) === core.account);

/**
 * Whether this session may send an act (§3.7 rules 3 and 6): a known-person
 * act only under the identity it was built for; without Web Locks only its
 * own acts and those of tabs whose heartbeat is stale.
 */
const sendable = (core: Core, act: QueuedAct): boolean =>
	mirrorable(core, act) &&
	(act.command.scope !== 'known-person' || core.account !== null) &&
	(core.tx ?? core.outbox).claimable(act) &&
	core.tx?.adopted(act) !== true;

/**
 * The account a batch of this act is sent as: this session's for acts of
 * its account or of none, none for another account's device acts. A batch
 * never carries one account's token for another account's act.
 */
const sendAs = (core: Core, act: QueuedAct): string | null => {
	const account = act.account ?? null;
	return account === null || account === core.account ? core.account : null;
};

/** This session's acts not yet acknowledged, in queue order. */
const openActs = (core: Core): QueuedAct[] =>
	viewActs(core).filter((a) => isOpen(a) && belongs(core, a));

// ---------------------------------------------------------------------------
// Storage

const readRecord = function readRecord(core: Core): StoredStateV4 | null {
	try {
		const raw = core.store?.getItem(core.recordKey) ?? null;
		if (core.recordRead?.raw !== raw) {
			core.recordRead = { raw, record: decodeRecordV4(raw) };
		}
		return core.recordRead.record;
	} catch {
		return null;
	}
};

const bodyKey = (core: Core, hash: string): string =>
	`${core.bodiesKey}${hash}`;

/** An envelope body: this page's, else the one the tab that built the act stored. */
const bodyOf = function bodyOf(core: Core, hash: string): Envelope | undefined {
	const known = core.bodies.get(hash);
	if (known !== undefined) {
		return known;
	}
	try {
		const raw = core.store?.getItem(bodyKey(core, hash));
		if (raw) {
			const body = JSON.parse(raw) as Envelope;
			core.bodies.set(hash, body);
			return body;
		}
	} catch {
		// Unreadable: the act goes without a body and is retried once with one.
	}
	return undefined;
};

/** Stores each body under its own key, so no tab's write replaces another's. */
const persistBodies = function persistBodies(
	core: Core,
	hashes: Iterable<string | null>
): void {
	if (core.outbox.detached) {
		// Its acts are in memory, and their bodies with them.
		return;
	}
	for (const hash of new Set(hashes)) {
		const body = hash === null ? undefined : core.bodies.get(hash);
		if (hash === null || body === undefined) {
			continue;
		}
		try {
			// A hash names its body: one already stored is not written again.
			if (core.store?.getItem(bodyKey(core, hash)) === null) {
				core.store?.setItem(bodyKey(core, hash), JSON.stringify(body));
			}
		} catch {
			// Blocked storage: the body stays in memory for this page.
		}
	}
};

/**
 * Drops the bodies of these hashes once no open act, nor one whose append is
 * still ahead, references them. Inside a transaction it waits for the write:
 * a settlement that is not stored leaves its acts open, bodies included.
 */
const releaseBodies = function releaseBodies(
	core: Core,
	hashes: Iterable<string | null>
): void {
	const { tx } = core;
	if (tx !== null) {
		const pending = [...hashes];
		tx.afterCommit(() => releaseNow(core, pending));
		return;
	}
	releaseNow(core, hashes);
};

const releaseNow = function releaseNow(
	core: Core,
	hashes: Iterable<string | null>
): void {
	const referenced = new Set(
		[...actsOf(core).filter(isOpen), ...(core.tx?.appending() ?? [])].map(
			(a) => a.envelopeHash
		)
	);
	for (const hash of new Set(hashes)) {
		if (hash === null || referenced.has(hash)) {
			continue;
		}
		core.bodies.delete(hash);
		if (core.outbox.detached) {
			// It sees only its own acts: another tab's open act may still reference the stored body.
			continue;
		}
		try {
			core.store?.removeItem(bodyKey(core, hash));
		} catch {
			// Blocked storage has nothing to remove.
		}
	}
};

/**
 * Asks for a record write. It runs in a transaction, after this session
 * joined what storage holds, so it never writes a value computed from a
 * stale read.
 */
const persistRecord = function persistRecord(core: Core): void {
	if (core.view?.policy === undefined || core.recordDirty || isDisposed(core)) {
		return;
	}
	core.recordDirty = true;
	writeRecordSoon(core);
};

const writeRecordSoon = async function writeRecordSoon(
	core: Core
): Promise<void> {
	try {
		await transact(core, (tx) => {
			core.recordDirty = false;
			const stored = readRecord(core);
			if (syncStored(core, tx.clearGen, stored)) {
				recompute(core, { persist: false });
				return;
			}
			recompute(core, { persist: false });
			prune(core, tx, persistAfter(core, tx, stored));
		});
		// The visitor's first stored choice: the next page may start from this answer (D7).
		keepInit(core);
	} catch (error) {
		// The transaction may have failed before it ran: the next change asks for the write again.
		core.recordDirty = false;
		diagnostic(core, 'record-write-failed', error);
	}
};

/**
 * Writes the record once this transaction's outbox write is stored, under
 * the same lock: a record never holds a generation the outbox lacks, so a
 * reader always sees a record that fell behind. Acts whose receipts it
 * made durable then leave in the next transaction (§3.7 rule 8). Returns
 * what the stored record holds now, for this transaction's own prune.
 */
const persistAfter = function persistAfter(
	core: Core,
	tx: OutboxTx,
	stored: StoredStateV4 | null,
	alone?: AloneCommit
): RecordWrite {
	tx.afterCommit(() => {
		const marked =
			alone === undefined ||
			core.outbox.markGen(ownStream(core), alone.gen, alone.person);
		if (!marked) {
			// Not stored: another tab's next commit may take this generation, and this tab must not take it for its own.
			core.localGen += 1;
			core.stateGen = alone.stateGen;
			core.personGen = alone.personGen;
		}
		const written = marked
			? writeRecordTx(core, tx, readRecord(core))
			: storedWrite(core, readRecord(core));
		if (
			tx
				.acts()
				.some(
					(a) =>
						a.status === 'acknowledged' &&
						(a.ackGen ?? 0) <= written.gen &&
						belongs(core, a)
				)
		) {
			pruneSoon(core);
		}
	});
	return storedWrite(core, stored);
};

/**
 * Drops, in the next transaction, the acts the stored record now holds,
 * against that record as read then: without Web Locks another tab may have
 * replaced it since (§3.7 rule 8).
 */
const pruneSoon = async function pruneSoon(core: Core): Promise<void> {
	try {
		await transact(core, (tx) => {
			const stored = readRecord(core);
			if (!syncStored(core, tx.clearGen, stored)) {
				prune(core, tx, storedWrite(core, stored));
			}
		});
	} catch (error) {
		diagnostic(core, 'record-write-failed', error);
	}
};

/**
 * A state commit on a page without IndexedDB: its outbox is in memory, so
 * its generation is stored in its own document before the record, and the
 * generations it held before come back if that write fails.
 */
interface AloneCommit {
	gen: number;
	/** It settled a known-person act. */
	person: boolean;
	stateGen: number;
	personGen: number;
}

/** The commit `persistAfter` stores, on a page without IndexedDB. */
const aloneCommit = (
	core: Core,
	gen: number,
	before: { stateGen: number; personGen: number },
	person = false
): AloneCommit | undefined =>
	core.outbox.detached ? { gen, person, ...before } : undefined;

/** What a record write left in storage. */
interface RecordWrite {
	/** The state generation the stored record holds. */
	gen: number;
	/** Acts whose receipt storage holds (§3.7 rule 8); `null` when there is no storage to hold any. */
	receipts: ReadonlySet<string> | null;
}

const receiptsIn = (record: StoredStateV4): Set<string> =>
	new Set([
		...(record.receiptKeys ?? []),
		...Object.keys(record.receipts ?? {}),
	]);

/** What the stored record holds for this session; without storage, its own state is all there is. */
const storedWrite = (core: Core, stored: StoredStateV4 | null): RecordWrite =>
	core.store === null
		? { gen: core.stateGen, receipts: null }
		: {
				gen: storedGen(core, stored),
				receipts: ownRecord(core, stored) ? receiptsIn(stored) : new Set(),
			};

/** Whether a stored record is this session's: its subject, property and clear generation. */
const ownRecord = (
	core: Core,
	stored: StoredStateV4 | null
): stored is StoredStateV4 =>
	stored !== null &&
	stored.subject?.subjectId === core.subjectId &&
	recordOfProperty(core, stored) &&
	(stored.clearGen ?? 0) >= core.clearGen;

/** The stored record's state generation for this session's stream. */
const storedGen = (core: Core, stored: StoredStateV4 | null): number =>
	ownRecord(core, stored) ? (stored.stateGen ?? 0) : 0;

/**
 * Whether another tab stored a different state under this session's own
 * generation (without Web Locks two commits can take one number): which
 * is newer is unknown, so this tab writes neither over the other and
 * reads `/state` again. The state this tab's own unstored commit replaced
 * is no such state.
 */
const collides = (core: Core, stored: StoredStateV4 | null): boolean =>
	core.stateGen > 0 &&
	storedGen(core, stored) === core.stateGen &&
	stored !== null &&
	stored.revision !== (core.server?.revision ?? 'root') &&
	!(core.localAhead && stored.revision === core.aheadOf);

/**
 * Writes each receipt not yet stored under its own key, those of acts
 * another tab settled included (so those acts may leave the outbox).
 * Returns the receipts that must go inline in the record: those whose own
 * key could not be written, and those the stored record already holds so.
 */
const storeReceipts = function storeReceipts(
	core: Core,
	tx: OutboxTx,
	stored: StoredStateV4 | null
): Map<string, string> {
	for (const act of tx.acts()) {
		const key = act.command.idempotencyKey;
		if (
			act.status === 'acknowledged' &&
			act.receipt &&
			belongs(core, act) &&
			!core.actReceipts.has(key)
		) {
			core.actReceipts.set(key, act.receipt);
		}
	}
	const inline = new Map<string, string>();
	if (ownRecord(core, stored)) {
		for (const [key, receipt] of Object.entries(stored.receipts ?? {})) {
			if (!core.receiptKeys.has(key)) {
				inline.set(key, receipt);
			}
		}
	}
	for (const [key, receipt] of core.actReceipts) {
		if (core.receiptKeys.has(key)) {
			continue;
		}
		try {
			core.store?.setItem(receiptKey(core, key), receipt);
			core.receiptKeys.add(key);
			inline.delete(key);
		} catch {
			inline.set(key, receipt);
			diagnostic(core, 'receipt-write-failed', key);
		}
	}
	return inline;
};

/** Whether `core.server` holds temporary restriction rows overlaid from a shared record cookie. */
const hasCookieOverlay = (core: Core): boolean =>
	core.server !== null &&
	(core.server.rights.some((r) => r.requestId === 'cookie') ||
		core.server.objections.some((o) => o.requestId === 'cookie') ||
		core.server.signals.some((s) => s.requestId === 'cookie'));

/** Whether the shared record cookie must be left untouched until `/state` answers. */
const keepSharedRecordCookie = (core: Core): boolean =>
	core.cookieDomain !== '' &&
	openActs(core).length === 0 &&
	(!core.stateConfirmed || core.awaiting.size > 0 || hasCookieOverlay(core));

/** Whether a detached outbox session has no confirmed state yet. */
const detachedWithoutState = (core: Core): boolean =>
	core.outbox.detached &&
	core.deviceState === null &&
	core.personState === null;

/**
 * Inside a transaction: writes receipts not yet stored (each under its own
 * key; one that doesn't fit goes inline in the record), then the record
 * that lists them, then the cookie and the v3 projection. A write that
 * fails leaves the stored record as it was; no record ever replaces a
 * stored receipt list with a shorter one. A state this tab holds that
 * storage doesn't is never written for other tabs (§3.7 rule 6).
 */
const writeRecordTx = function writeRecordTx(
	core: Core,
	tx: OutboxTx,
	stored: StoredStateV4 | null
): RecordWrite {
	const kept = () => storedWrite(core, stored);
	const policy = core.view?.policy;
	if (core.store === null) {
		return kept();
	}
	// Not while this session's own clear is unstored, nor while its state is ahead of storage, nor over a
	// newer state or another of its generation (without Web Locks a tab may hold an older one). Without
	// IndexedDB the clear was never stored: the record holds what it dropped until the server answers.
	if (
		policy === undefined ||
		core.clearGen !== tx.clearGen ||
		core.epochPending ||
		core.localAhead ||
		storedGen(core, stored) > core.stateGen ||
		collides(core, stored) ||
		detachedWithoutState(core)
	) {
		return kept();
	}
	const inline = storeReceipts(core, tx, stored);
	const receiptKeys = new Set([
		...(ownRecord(core, stored) ? (stored.receiptKeys ?? []) : []),
		...core.receiptKeys,
	]);
	const record = buildRecord(core, policy, [...receiptKeys].sort());
	if (inline.size > 0) {
		record.receipts = Object.fromEntries(inline);
	}
	try {
		core.store.setItem(core.recordKey, JSON.stringify(record));
	} catch {
		diagnostic(core, 'record-write-failed');
		return kept();
	}
	core.minted = false;
	core.record = withReceipts(core, record);
	if (!keepSharedRecordCookie(core)) {
		try {
			core.cookie?.write(
				core.recordKey,
				encodeRecordV4Cookie(
					cookieView(record, policy, core.clock.now()),
					core.mirror
				)
			);
		} catch {
			diagnostic(core, 'cookie-write-failed');
		}
	}
	writeV3Projection(core, policy);
	return { gen: record.stateGen ?? 0, receipts: receiptsIn(record) };
};

/**
 * Drops acts settled for good from this session's stream: acknowledged
 * acts the stored state holds (its generation is at least theirs) once
 * their receipt is stored (§3.7 rule 8), refused expanding acts and
 * undelivered ones. Each leaves through the settlement watermark, so no
 * tab reads it back in.
 */
const prune = function prune(
	core: Core,
	tx: OutboxTx,
	written: RecordWrite
): void {
	for (const act of tx.acts()) {
		if (!belongs(core, act)) {
			continue;
		}
		const key = act.command.idempotencyKey;
		// An act storage never held is settled against this session's own state, its receipt with it. One this
		// tab's pending key still lists is held there, and another tab may store it from there: it stays until
		// that key no longer lists it.
		const memory = tx.unsaved(key);
		const gen = memory ? Math.max(written.gen, core.stateGen) : written.gen;
		const held =
			act.status === 'acknowledged' &&
			(act.ackGen ?? 0) <= gen &&
			(memory
				? !tx.pendingListed(key)
				: !act.receipt ||
					written.receipts === null ||
					written.receipts.has(key));
		if (
			held ||
			(!isMirrored(act) && act.status !== 'acknowledged') ||
			answeredAll(core, act, false)
		) {
			tx.remove(key);
		}
	}
};

const buildRecord = function buildRecord(
	core: Core,
	policy: ClientPolicy,
	receiptKeys: string[]
): StoredStateV4 {
	const pending = new Set(openActs(core).map((a) => a.command.requestId));
	// Legacy v3 grants stay in the record until the server confirms or drops them.
	const decisions = core.stateConfirmed ? {} : { ...core.legacyDecisions };
	Object.assign(
		decisions,
		decisionsFromState(core.mirror, policy, pending, core.record.decisions)
	);
	for (const entry of Object.values(decisions)) {
		const receipt = core.receipts.get(entry.requestId);
		if (receipt !== undefined) {
			entry.receipt = receipt;
		}
	}
	return {
		clearGen: core.clearGen,
		context: core.view
			? {
					ageBounds: core.view.ageBounds,
					artifact: core.view.hashes.artifact,
					config: core.view.hashes.config,
					issuedAt: core.view.resolution.at,
					policy: core.view.hashes.policy,
					release: core.view.hashes.release,
				}
			: core.record.context,
		decisions,
		deliveries: Object.fromEntries(
			Object.entries(core.deliveredNotices).map(([notice, at]) => [
				notice,
				{ at, version: notice },
			])
		),
		events: restrictionEvents(core),
		hashes: {
			envelope:
				core.envelopes.get('device')?.hash ?? core.record.hashes.envelope,
			templateSet: core.view?.hashes.templateSet ?? null,
		},
		imported: core.importRestrictions,
		lifts: liftMemory(core),
		property: core.property,
		receiptKeys,
		revision: core.server?.revision ?? 'root',
		server: core.deviceState,
		signals: signalMemory(core.mirror, core.record.signals),
		stateGen: core.stateGen,
		subject: { subjectId: core.subjectId },
		v: 4,
	};
};

/**
 * The record as SSR may read it: SSR sees no act instants, so a grant past
 * every `consentMax` deadline or before `invalidateGrantsBefore` leaves the
 * cookie (unanswered, closed) rather than reading as granted.
 */
const cookieView = function cookieView(
	record: StoredStateV4,
	policy: ClientPolicy,
	at: string
): StoredStateV4 {
	const { duties } = policy;
	const counts = (key: string, d: StoredStateV4['decisions'][string]) => {
		if (!d.value) {
			return true;
		}
		const deadline = earliestDeadline(d.at, duties.consentMax ?? []);
		if (deadline !== null && compareInstants(at, deadline) >= 0) {
			return false;
		}
		const before =
			duties.invalidateGrantsBefore?.[key.split('|')[1] as Purpose];
		return before === undefined || compareInstants(d.at, before) > 0;
	};
	return {
		...record,
		decisions: Object.fromEntries(
			Object.entries(record.decisions).filter(([key, d]) => counts(key, d))
		),
	};
};

/**
 * A click's instant on the session clock.
 *
 * `actionAt` is read from the page's clock at the tap. Acts are stamped on
 * the session clock, which is anchored to the server, and on a device whose
 * clock is wrong the two differ by that error. What carries over is how long
 * ago the click was, measured on the page's clock, where the error cancels.
 *
 * Before the first `/init` answer the session clock is still the device's,
 * for every act: this keeps a click on the same timeline as the rest, and
 * adds no device-time path of its own.
 */
const clickInstant = function clickInstant(
	clock: SessionClock,
	actionAt: number
): string {
	return new Date(clock.nowMs() - (clock.wallMs() - actionAt)).toISOString();
};

/** `core.events` for the restrictions the mirror holds; the rest are pruned. */
const restrictionEvents = function restrictionEvents(
	core: Core
): Record<string, string> {
	const out: Record<string, string> = {};
	for (const { id } of restrictionsOf(core.mirror)) {
		const request = core.events.get(id);
		if (request !== undefined) {
			out[id] = request;
		}
	}
	return out;
};

/** Takes the eventId of each stored restriction's request as this tab's own. */
const adoptEvents = function adoptEvents(
	core: Core,
	stored: StoredStateV4
): void {
	for (const [eventId, requestId] of Object.entries(stored.events ?? {})) {
		core.events.set(eventId, requestId);
	}
};

/** Step-1 lifts still inside their window, for a step 2 after a reload (§10.12). */
const liftMemory = function liftMemory(
	core: Core
): NonNullable<StoredStateV4['lifts']> {
	const now = core.clock.nowMs();
	// Only step 1s still pending: a completed one never comes back from the record, a cancelled one is listed as such.
	const pending = new Set(core.mirror.pendingLifts.map((p) => p.requestId));
	const lifts: NonNullable<StoredStateV4['lifts']> = Object.fromEntries(
		[...core.lifts].filter(
			([, m]) => now - m.at <= TWO_STEP_WINDOW_MS && pending.has(m.requestId)
		)
	);
	for (const [requestId, at] of core.cancelledLifts) {
		if (now - at <= TWO_STEP_WINDOW_MS) {
			lifts[requestId] = { at, cancelled: true, requestId };
		}
	}
	return lifts;
};

const V3_CATEGORIES = [
	'functionality',
	'experience',
	'measurement',
	'marketing',
] as const;

/** The latest instant per purpose the record answers with a decision the server holds. */
const answeredPurposes = function answeredPurposes(
	record: StoredStateV4
): Map<string, number> {
	const latest = new Map<string, number>();
	for (const [key, d] of Object.entries(record.decisions)) {
		if (d.status === 'pending') {
			continue;
		}
		const purpose = key.split('|')[1] ?? '';
		const at = Date.parse(d.at);
		latest.set(purpose, Math.max(latest.get(purpose) ?? at, at));
	}
	return latest;
};

/**
 * The instant a projected category carries. A refusal reads back as
 * answered only by a refusal of the purpose or a purpose grant recorded
 * after it (`importAnswered`), and narrowed only by operation grants
 * recorded after it (`narrowImport`). So a category that is false while
 * the purpose itself, or one of its operations, is granted and open
 * carries an instant just before the earliest such grant: read back, those
 * grants stand and the closed operations' own refusals stay. Otherwise it
 * is the latest decision's.
 */
const projectionInstant = function projectionInstant(
	server: V3State | null,
	q: Purpose,
	value: boolean,
	latest: number,
	openOperations: ReadonlySet<string>
): number {
	if (value || server === null) {
		return latest;
	}
	const key = `purpose:${q}`;
	const last = (items: readonly { operation: string; at: string }[]) =>
		items
			.filter((d) => d.operation === key)
			.reduce((max, d) => Math.max(max, Date.parse(d.at)), -1);
	const grants = server.grants.filter((g) => g.activity === undefined);
	const granted = last(grants);
	const refused = last(server.refusals.filter((r) => r.activity === undefined));
	const standing = [
		...(granted > refused && granted >= 0 ? [granted] : []),
		...grants
			.filter((g) => openOperations.has(g.operation))
			.map((g) => Date.parse(g.at)),
	];
	return standing.length === 0
		? latest
		: Math.min(latest, Math.min(...standing) - 1);
};

/** Whether a shared-domain session should write a subject-only v3 projection cookie. */
const shouldShareSubjectProjection = (core: Core): boolean =>
	core.cookieDomain !== '' &&
	!hasCookieOverlay(core) &&
	(core.mirror.rights.length > 0 ||
		core.mirror.objections.length > 0 ||
		core.mirror.signals.length > 0 ||
		Object.keys(core.deliveredNotices).length > 0 ||
		(core.server?.notices.length ?? 0) > 0);

/**
 * The v3 projection (§3.8): a category is true only when `has(purpose)` is
 * open and every site operation of that purpose is open; otherwise false.
 * It is written only from confirmed server state (never while `/state` is
 * outstanding, so an unconfirmed view never replaces a v3 record), only for
 * purposes the visitor answered with a decision the server holds, and never
 * in a test session.
 */
const writeV3Projection = function writeV3Projection(
	core: Core,
	policy: ClientPolicy
): void {
	const answered = answeredPurposes(core.record);
	const v3Key = v3KeyOf(core);
	if (v3Key === null || !core.stateConfirmed || core.awaiting.size > 0) {
		return;
	}
	if (answered.size === 0 && !shouldShareSubjectProjection(core)) {
		if (
			core.importRestrictions.length === 0 &&
			Object.keys(core.legacyDecisions).length === 0 &&
			openActs(core).length === 0
		) {
			let hasStored = false;
			try {
				const existing = core.store?.getItem(v3Key);
				hasStored = existing !== null && existing !== undefined;
			} catch {
				hasStored = false;
			}
			if (hasStored) {
				removeKey(core, v3Key, true);
			}
		}
		return;
	}
	const open = (key: OperationKey) => core.gates.get(key)?.open === true;
	const categories: StoredConsentEnvelope['categories'] = {};
	for (const q of V3_CATEGORIES) {
		const at = answered.get(q);
		if (at === undefined) {
			continue;
		}
		const operations = policy.operations.filter(
			(o) => !o.synthetic && o.purposes.includes(q)
		);
		const value = open(syntheticKey(q)) && operations.every((o) => open(o.key));
		categories[q] = {
			basis: { kind: 'legacy-v2' },
			confirmedAt: projectionInstant(
				core.server,
				q,
				value,
				at,
				new Set(operations.filter((o) => open(o.key)).map((o) => o.key))
			),
			value,
		};
	}
	const envelope: StoredConsentEnvelope = {
		categories,
		subject: { subjectId: core.subjectId },
		version: 3,
	};
	try {
		core.store?.setItem(v3Key, encodeStoredConsentEnvelopeJson(envelope));
		core.cookie?.write(v3Key, encodeStoredConsentEnvelopeCompact(envelope));
	} catch {
		diagnostic(core, 'v3-projection-write-failed');
	}
};

const diagnostic = function diagnostic(
	core: Core,
	code: string,
	detail?: unknown
): void {
	core.options.onDiagnostic?.(code, detail);
};

// ---------------------------------------------------------------------------
// Mirror and gates

const capture = (act: QueuedAct, identified: boolean, observed: Observed) => ({
	identified,
	noticeId: act.noticeId ?? null,
	observed,
	observedSignals: act.observedSignals,
});

/**
 * The revision a queued act was built at, as the seeded mirror reads it:
 * its own captured `expectedRevision`, never the mirror's current one
 * (§3.4 rule 1, §3.9). Non-`pending:` revisions use the server's sequence
 * numbering directly (every seeded row carries its server `seq`). A
 * `pending:` reference to an act applied in this overlay stays as it is;
 * once that act settled on the server, `V3State` does not carry
 * `lastApplied`, so the mirror resolves it to that act's resulting revision
 * (from this tab's acknowledgement or from the row's server `seq`), else
 * `'root'`.
 */
const builtAt = function builtAt(
	core: Core,
	revision: string,
	open: Set<string>
): string {
	if (!revision.startsWith('pending:')) {
		return revision;
	}
	const ref = revision.slice('pending:'.length);
	if (open.has(ref)) {
		return revision;
	}
	const resulting = core.resulting.get(ref);
	if (resulting !== undefined) {
		return resulting;
	}
	const seq = serverSeqOf(core.server, ref);
	return seq === null ? 'root' : `r${seq}`;
};

/**
 * Whether a step 2 names step 1's resulting revision (api.md §4.6): as
 * `pending:` while step 1 is unanswered, else the revision step 1's answer
 * gave. Without that answer (step 1 from another device) the server's
 * current revision stands for it, as the seeded pending lift assumes.
 */
const expectsStepOne = function expectsStepOne(
	core: Core,
	command: V3WireCommand
): boolean {
	const expected = command.expectedRevision;
	if (expected === `pending:${command.requestId}`) {
		return true;
	}
	const known =
		[...core.lifts.values()].find((m) => m.requestId === command.requestId)
			?.resultingRevision ?? core.resulting.get(command.requestId);
	return expected === (known ?? core.server?.revision ?? 'root');
};

/**
 * Engine acts for a queued act, expecting the revision and observation it
 * was built at. Seeded rows carry the server's `seq` and `requestId`, so
 * `act.observed` passes straight through without remapping and `pending`
 * matches by `requestId`.
 */
const overlayActs = function overlayActs(
	core: Core,
	state: SessionState,
	act: QueuedAct,
	open: Set<string>
): Act[] {
	const { command } = act;
	let expected = builtAt(core, command.expectedRevision, open);
	if (command.step === 2 && expectsStepOne(core, command)) {
		// Step 2 expects step 1's resulting revision (§10.12).
		const pendingLift = state.pendingLifts.find(
			(p) =>
				p.right === command.right &&
				p.scope === command.scope &&
				p.requestId === command.requestId
		);
		expected = pendingLift?.resultingRevision ?? expected;
	}
	const acts = localActs(
		command,
		capture(act, core.identityToken !== null, act.observed),
		expected
	);
	return acts.map((a) =>
		// The browser's account authority is the batch identity token (api.md §4.3 step 7).
		a.scope === 'known-person' &&
		core.identityToken !== null &&
		a.actor.authorization === undefined
			? {
					...a,
					actor: {
						...a.actor,
						authorization: { kind: 'account', ref: IDENTITY_TOKEN_REF },
					},
				}
			: a
	);
};

/** Operation keys and purposes an engine target names. */
const namedKeys = function namedKeys(act: Act): string[] {
	const { target } = act;
	switch (target.kind) {
		case 'operations':
			return [...target.operations];
		case 'purposes':
			return target.purposes.map((q) => `purpose:${q}`);
		case 'right':
			return [`right:${target.right}`];
		default:
			return [];
	}
};

/**
 * Whether the server state now answers an imported restriction (§3.8,
 * D11): it holds the same restriction, or a grant naming that target
 * recorded strictly after it. A choice on one operation of a purpose never
 * answers a refusal of the whole purpose. Until then the import keeps
 * applying, so a v3 refusal, opt-out or vendor denial is never dropped
 * (D13). The v3 projection is written so its own refusals read back as
 * answered (`projectionInstant`).
 */
const importAnswered = function importAnswered(
	server: V3State | null,
	act: Act
): boolean {
	if (server === null) {
		return false;
	}
	return namedKeys(act).every((key) => {
		if (key.startsWith('right:')) {
			return server.rights.some((r) => `right:${r.right}` === key);
		}
		return (
			server.refusals.some((r) => r.operation === key) ||
			server.grants.some(
				(g) =>
					g.operation === key &&
					g.activity === undefined &&
					compareInstants(g.at, act.occurredAt) > 0
			)
		);
	});
};

/**
 * An imported refusal of a whole purpose, less the operations of it the
 * server holds a grant of from after the refusal: that later choice stands
 * (§3.8). Its other operations stay refused; the purpose's own gate stays
 * closed for want of a grant (a refusal of it would close every operation).
 */
const narrowImport = function narrowImport(
	policy: ClientPolicy,
	server: V3State | null,
	act: Act
): Act {
	const { target } = act;
	if (
		server === null ||
		act.action !== 'refuse' ||
		target.kind !== 'purposes'
	) {
		return act;
	}
	const later = new Set(
		server.grants
			.filter(
				(g) =>
					g.activity === undefined && compareInstants(g.at, act.occurredAt) > 0
			)
			.map((g) => g.operation)
	);
	const ofPurpose = policy.operations.filter(
		(o) => !o.synthetic && o.purposes.some((q) => target.purposes.includes(q))
	);
	if (!ofPurpose.some((o) => later.has(o.key))) {
		return act;
	}
	return {
		...act,
		target: {
			kind: 'operations',
			operations: ofPurpose.filter((o) => !later.has(o.key)).map((o) => o.key),
		},
	};
};

/**
 * Whether the device state is older than a settlement or commit of this
 * stream that storage shows (a stale tab wrote the record, or a settlement
 * answer could not be committed): its grants don't count until `/state`
 * answers, restrictions still do.
 */
const deviceBehind = function deviceBehind(core: Core): boolean {
	if (core.transport === null) {
		return false;
	}
	const stored = readRecord(core);
	return (
		core.stateGen <
			Math.max(
				(core.tx ?? core.outbox).gen(ownStream(core)),
				// A page without IndexedDB takes no newer state another tab stored: it reads its own.
				core.outbox.detached ? 0 : storedGen(core, stored)
			) || collides(core, stored)
	);
};

/** Another tab settled a known-person act after this tab's known-person state was read. */
const personBehind = (core: Core): boolean =>
	core.transport !== null &&
	core.identityToken !== null &&
	core.personGen < (core.tx ?? core.outbox).personGen(ownStream(core));

/** The generation of the confirmed state's part for a scope. */
const genOf = (core: Core, scope: Scope): number =>
	scope === 'known-person' ? core.personGen : core.stateGen;

/**
 * Whether the confirmed state may lack what this tab knows of: acts it
 * keeps applied over it, or acts whose answer's state it could not take
 * (§2.3 rule 5). A known-person act waits only while an identity can read it.
 */
const awaitsRead = (core: Core): boolean =>
	[...core.retained.values()].some((act) => mirrorable(core, act)) ||
	[...core.unconfirmed.values()].some(
		(scope) => scope === 'device' || core.identityToken !== null
	) ||
	deviceBehind(core) ||
	personBehind(core);

/**
 * Acts the mirror re-applies on the confirmed state, in queue order: open
 * acts, refused restrictive ones (§3.6 rule 4), and acknowledged acts whose
 * generation is newer than the state part of their scope (another tab
 * settled them and the state that holds them has not reached this tab).
 * Those are kept here until it does, and a fresh `/state` is asked for.
 * An act the server acknowledged as ineffective changed nothing there,
 * so it changes nothing here either (api.md §4.5).
 */
const overlay = function overlay(core: Core): QueuedAct[] {
	const out: QueuedAct[] = [];
	const seen = new Set<string>();
	for (const act of viewActs(core)) {
		if (act.eventId !== undefined) {
			core.events.set(act.eventId, act.command.requestId);
		}
		// A refusal answered by acts another tab settled, or this tab did since, no longer applies (§3.6 rule 4).
		if (!mirrorable(core, act) || answeredAll(core, act, true)) {
			continue;
		}
		const key = act.command.idempotencyKey;
		if (
			act.status === 'acknowledged' &&
			act.effective !== false &&
			((act.ackGen ?? 0) > genOf(core, act.command.scope) ||
				core.unconfirmed.has(key))
		) {
			core.retained.set(key, act);
		}
		if (isMirrored(act) || core.retained.has(key)) {
			seen.add(key);
			out.push(act);
		}
	}
	const kept = [...core.retained.values()].filter((act) => {
		const key = act.command.idempotencyKey;
		if (
			(act.ackGen ?? 0) <= genOf(core, act.command.scope) &&
			!core.unconfirmed.has(key)
		) {
			core.retained.delete(key);
			return false;
		}
		return !seen.has(key) && mirrorable(core, act);
	});
	if (awaitsRead(core)) {
		refetchState(core);
	}
	// Applied in queue order, retained acts among the others (a restrictive act may have passed an older one);
	// unsaved acts come last, in the order this tab built them.
	const acts = [...kept, ...out];
	if (core.outbox.layout === 'tab') {
		// Per-tab documents: each tab's acts by its sequence, tabs by creation time (§3.7 rule 6).
		return [
			...interleave(acts.filter((a) => a.origin !== undefined)),
			...acts.filter((a) => a.origin === undefined),
		];
	}
	return acts.sort(
		(a, b) =>
			(a.seq ?? Number.POSITIVE_INFINITY) -
				(b.seq ?? Number.POSITIVE_INFINITY) || 0
	);
};

/**
 * Asks once for a `/state` that holds acts settled without a state of
 * their generation, unless one is already out (its own check reruns it).
 */
const refetchState = function refetchState(core: Core): void {
	const now = core.clock.nowMs();
	if (core.transport === null || core.statePending > 0 || core.tx !== null) {
		return;
	}
	if (now < core.refetchAfter) {
		// Asked again once the pause ends while the read is still owed: nothing else may ask.
		const setTimer = timerOf(core);
		if (!core.refetchScheduled && setTimer !== null) {
			core.refetchScheduled = true;
			setTimer(() => {
				core.refetchScheduled = false;
				if (awaitsRead(core)) {
					refetchState(core);
				}
			}, core.refetchAfter - now);
		}
		return;
	}
	core.refetchAfter = now + 1000;
	refetch(core, core.identityToken === null ? 'device' : 'known-person');
};

const refetch = async function refetch(
	core: Core,
	scope: Scope
): Promise<void> {
	// Not inside the recompute that asked for it.
	await Promise.resolve();
	try {
		await fetchState(core, scope);
		recompute(core);
	} catch (error) {
		diagnostic(core, 'state-failed', error);
	}
};

/**
 * Whether this session holds anything to persist in record v4: a prior stored
 * or explicit subject, signed-in state, confirmed server state, queued or
 * mirrored acts, imported/legacy restrictions, delivered notices, pending or
 * cancelled two-step lifts, or receipts. A fresh visitor who has made no
 * choice and sent no signal leaves no identifier in storage or cookies.
 */
const hasStateToPersist = (core: Core): boolean =>
	!core.minted ||
	core.identityToken !== null ||
	core.personState !== null ||
	core.deviceState !== null ||
	core.stateGen > 0 ||
	core.importRestrictions.length > 0 ||
	Object.keys(core.legacyDecisions).length > 0 ||
	Object.keys(core.deliveredNotices).length > 0 ||
	core.lifts.size > 0 ||
	core.cancelledLifts.size > 0 ||
	core.actReceipts.size > 0 ||
	core.receiptKeys.size > 0 ||
	core.mirror.grants.length > 0 ||
	core.mirror.refusals.length > 0 ||
	core.mirror.objections.length > 0 ||
	core.mirror.rights.length > 0 ||
	core.mirror.signals.length > 0 ||
	core.mirror.pendingLifts.length > 0 ||
	actsOf(core).some((a) => isMirrored(a) && belongs(core, a));

/**
 * Whether a recompute writes the stored record: never when the caller asked
 * not to, after a reset from another tab, while an external platform owns
 * consent (its permissions are never stored), or before there is any state to
 * remember.
 */
const shouldPersistAfterRecompute = (
	core: Core,
	options: { persist?: boolean },
	reset: boolean
): boolean =>
	options.persist !== false &&
	!reset &&
	core.externalPermissions === null &&
	hasStateToPersist(core);

const syncMirror = function syncMirror(core: Core, policy: ClientPolicy): void {
	const seed = seedFromServer(
		core.server ?? emptyV3State(),
		new Map([...core.lifts.values()].map((m) => [m.requestId, m]))
	);
	let state = seed;
	core.importRestrictions = core.importRestrictions.filter(
		(act) => !(core.stateConfirmed && importAnswered(core.server, act))
	);
	for (const act of core.importRestrictions) {
		({ state } = applyCommand(
			state,
			{
				...narrowImport(policy, core.server, act),
				expectedRevision: state.revisions.device,
				observed: { pending: [], revisions: { ...state.revisions } },
			},
			{ policy }
		));
	}
	const applied = new Set<string>();
	const pendingApplied: string[] = [];
	const pendingSeen = new Set<string>();
	core.localEffective.clear();
	core.localReasons.clear();
	// Replay unacknowledged acts against the server-seeded mirror. Because the
	// server's state answer does not list cleared restrictions, the mirror's
	// covering-restriction check is best effort; the server decides when the
	// batch arrives.
	for (const queued of overlay(core)) {
		let effective = false;
		let reason: IneffectiveReason | undefined;
		for (const act of overlayActs(core, state, queued, applied)) {
			const result = applyCommand(state, act, { policy });
			({ state } = result);
			effective ||= result.effective;
			reason ??= result.effective ? undefined : result.reason;
		}
		const { idempotencyKey, requestId } = queued.command;
		applied.add(requestId);
		if (
			effective &&
			isRestrictive(queued) &&
			(isOpen(queued) || core.retained.has(idempotencyKey)) &&
			!pendingSeen.has(requestId)
		) {
			pendingSeen.add(requestId);
			pendingApplied.push(requestId);
		}
		core.localEffective.set(idempotencyKey, effective);
		if (!effective && reason !== undefined) {
			core.localReasons.set(idempotencyKey, reason);
		}
	}
	core.mirror = state;
	core.mirrorPending = pendingApplied;
};

const recompute = function recompute(
	core: Core,
	options: {
		persist?: boolean;
		beforeNotify?: () => void;
	} = {}
): void {
	const reset = syncFromOtherTabs(core);
	const policy = core.view?.policy;
	if (policy === undefined) {
		core.gates = new Map();
		core.gateInput = null;
		core.envelopes.clear();
		notify(core);
		return;
	}
	syncMirror(core, policy);
	computeGates(core, policy);
	syncExperimentExclusion(core, policy);
	core.envelopes.clear();
	if (shouldPersistAfterRecompute(core, options, reset)) {
		persistRecord(core);
	}
	scheduleDeadline(core);
	watchOpenActs(core);
	reportExperimentFirstLayer(core);
	options.beforeNotify?.();
	notify(core);
};

const effectiveExperimentAssignment = (
	core: Core
): Readonly<ExperimentAssignment> | null =>
	core.experimentExcluded ? null : core.experimentAssignment;

const effectiveExperimentTheme = (core: Core): ExperimentArmTheme | undefined =>
	core.experimentExcluded ? undefined : core.experimentTheme;

const effectiveExperimentLayout = (
	core: Core
): ExperimentArmLayout | undefined =>
	core.experimentExcluded ? undefined : core.experimentLayout;

/** Exclude the visitor from the experiment when the assigned layout arm conflicts with the resolved policy's duties. */
const syncExperimentExclusion = function syncExperimentExclusion(
	core: Core,
	policy: ClientPolicy
): void {
	const assignment = core.experimentAssignment;
	if (assignment === null || core.experimentLayout === undefined) {
		core.experimentExcluded = false;
		core.experimentExcludedPolicyHash = null;
		return;
	}
	if (ageHeld(core) || failedHold(core)) {
		return;
	}
	if (core.experimentExcludedPolicyHash === policy.hash) {
		core.experimentExcluded = true;
		return;
	}
	const conflict = experimentLayoutConflict(
		core.experimentLayout,
		policy,
		currentFirstLayer(core)
	);
	core.experimentExcluded = conflict !== null;
	core.experimentExcludedPolicyHash = conflict === null ? null : policy.hash;
	if (conflict === null) {
		return;
	}
	const warnKey = `${assignment.id}\u0000${assignment.arm}\u0000${policy.hash}`;
	if (core.experimentConflictWarned.has(warnKey)) {
		return;
	}
	core.experimentConflictWarned.add(warnKey);
	diagnostic(core, 'experiment-arm-excluded', {
		arm: assignment.arm,
		id: assignment.id,
		policy: policy.hash,
		reason: conflict,
	});
	warnInDevelopment(
		`[inth] Experiment "${assignment.id}" arm "${assignment.arm}" cannot run under this policy (${conflict}). Falling back to the default presentation and excluding this visitor from the experiment.`
	);
};

/** Persist an Inth-picked arm and send one detached impression per (experiment, arm) on first-layer display. */
const reportExperimentFirstLayer = function reportExperimentFirstLayer(
	core: Core
): void {
	const assignment = effectiveExperimentAssignment(core);
	if (
		assignment === null ||
		!core.phase.matches('ready') ||
		core.view === null
	) {
		return;
	}
	const key = `${assignment.id}\u0000${assignment.arm}`;
	if (core.experimentReported.has(key) || currentFirstLayer(core) === 'none') {
		return;
	}
	core.experimentReported.add(key);
	if (!core.experimentStored && !core.test) {
		core.experimentStored = true;
		persistSessionExperimentArm(assignment, {
			storage: core.options.storage,
			storageConfig: core.options.storageConfig,
		});
	}
	sendSessionExperimentImpression(
		core.transport,
		buildSessionExperimentImpression({
			assignment,
			property: core.property,
			sdk: sdkName(core),
			shown: shownFor(core),
			subjectId: core.subjectId,
		}),
		{
			isDisposed: () => isDisposed(core),
			onWarn: (error) => {
				if (isDisposed(core) || core.experimentImpressionWarned) {
					return;
				}
				core.experimentImpressionWarned = true;
				diagnostic(core, 'impression-rejected', {
					code: error.code,
					experiment: { arm: assignment.arm, id: assignment.id },
					reason: error.reason,
					status: error.status,
				});
				warnInDevelopment(
					`[inth] Experiment impression for "${assignment.id}" (${assignment.arm}) was rejected (HTTP ${error.status}${error.code ? ` ${error.code}` : ''}).`
				);
			},
		}
	);
};

/** Device-local delivery (§4.6): what this device showed, and what the server counted from its events. */
const deliveries = function deliveries(core: Core): Deliveries {
	return {
		notices: {
			...serverDeliveries(core.server),
			...core.deliveredNotices,
		},
		objectionRoutes: [...core.routes],
	};
};

const gateInput = function gateInput(
	core: Core,
	policy: ClientPolicy,
	scope: Scope = 'device'
): GateInput {
	const at = core.clock.now();
	const behind = deviceBehind(core);
	// Grants of a part another tab has since changed stay closed until it is read again.
	const personStale = personBehind(core);
	const hidden = (s: Scope) =>
		core.awaiting.has(s) ||
		(s === 'device' && behind) ||
		(s === 'known-person' && personStale);
	const state =
		core.awaiting.size === 0 && !behind && !personStale
			? core.mirror
			: {
					...core.mirror,
					grants: core.mirror.grants.filter((g) => !hidden(g.scope)),
				};
	const observed = withObservedSignals(core, policy, state, at);
	const choicePurposes =
		core.choicePurposes === undefined
			? undefined
			: canonicalChoicePurposes(core.choicePurposes, core.view?.scriptRegistry);
	return {
		at,
		...(choicePurposes !== undefined && { choicePurposes }),
		delivered:
			core.externalPermissions === null
				? deliveries(core)
				: externalDeliveries(policy, at),
		policy,
		scope,
		// Operations requiring a flag this SDK lacks stay closed (D11, §10.12).
		semantics: SUPPORTED_SEMANTICS,
		state:
			core.externalPermissions === null
				? observed
				: withExternalPermissions(
						policy,
						observed,
						core.externalPermissions,
						at
					),
	};
};

/**
 * GPC blocks its bound activities as soon as it is observed (§3.9 rule 1),
 * before the `signal.applied` that records it is queued: that waits for the
 * server's bindings (the writer rule). A lifted binding not yet seen absent
 * is not applied again.
 */
const withObservedSignals = function withObservedSignals(
	core: Core,
	policy: ClientPolicy,
	state: SessionState,
	at: string
): SessionState {
	const applications = signalApplications(
		core.mirror,
		(core.options.readGpc ?? readGpc)(),
		policy
	);
	let next = state;
	for (const app of applications) {
		({ state: next } = applyCommand(
			next,
			{
				action: 'signal',
				actor: { type: 'subject' },
				expectedRevision: next.revisions.device,
				observed: { pending: [], revisions: { ...next.revisions } },
				occurredAt: at,
				requestId: `observed:${app.right}`,
				scope: 'device',
				source: 'signal',
				target: { bindings: app.bindings, kind: 'signal', signal: 'gpc' },
				verification: 'verified',
			},
			{ policy }
		));
	}
	return next;
};

const exemptOnly = (policy: ClientPolicy, key: OperationKey): boolean =>
	policy.constraints
		.filter((c) => c.operation === key)
		.every((c) => c.requirement === 'exempt');

/** A manifest or offline table's view past its `validUntil` (§3.10). */
const tableExpired = (core: Core): boolean =>
	core.viewValidUntil !== null &&
	core.clock.nowMs() > Date.parse(core.viewValidUntil);

/**
 * The view is for another age cell than the site's current input, or is an
 * offline table's past its validity: every gate is closed (§3.3, §3.10).
 */
const ageHeld = (core: Core): boolean =>
	core.view !== null && (!viewForCurrentAge(core) || tableExpired(core));

const computeGates = function computeGates(
	core: Core,
	policy: ClientPolicy
): void {
	const input = gateInput(core, policy);
	const gates = new Map<OperationKey, SessionGateResult>();
	const failed = failedHold(core);
	const ageHold = ageHeld(core);
	let hold: SessionGateInput['hold'] = null;
	if (ageHold) {
		hold = 'age';
	} else if (failed) {
		hold = 'failed';
	}
	core.gateInput = { hold, input };
	for (const op of policy.operations) {
		const rawResult = gate(op.key, input);
		const result: SessionGateResult =
			core.externalPermissions === null
				? rawResult
				: applyExternalGateDenial(op, rawResult, core.externalPermissions);
		if (ageHold || (failed && !exemptOnly(policy, op.key))) {
			gates.set(op.key, {
				...result,
				open: false,
				reasons: [...result.reasons, { kind: 'policy-pending' }],
			});
		} else {
			gates.set(op.key, result);
		}
	}
	core.gates = gates;
};

/** The server envelope option's value: itself, or what its function returns. */
const serverEnvelopeOf = (option: unknown): unknown =>
	typeof option === 'function' ? (option as () => unknown)() : option;

/** When an offline or manifest table view stops holding. */
const tableDeadlines = function tableDeadlines(core: Core): string[] {
	if (core.viewValidUntil !== null && !tableExpired(core)) {
		// Just past it: the table holds through `validUntil` itself.
		return [new Date(Date.parse(core.viewValidUntil) + 1).toISOString()];
	}
	return [];
};

const scheduleDeadline = function scheduleDeadline(core: Core): void {
	const setTimer = timerOf(core);
	if (setTimer === null) {
		return;
	}
	const candidates = [...core.gates.values()].map((g) => g.nextChangeAt);
	// A step 1 stops waiting for its step 2 when its window closes.
	for (const memory of core.lifts.values()) {
		candidates.push(liftExpiry(memory));
	}
	// A step 1 known only from /state is listed from the mirror, so its window is timed from there too.
	for (const pending of core.mirror.pendingLifts) {
		if (!core.cancelledLifts.has(pending.requestId)) {
			candidates.push(
				new Date(Date.parse(pending.at) + TWO_STEP_WINDOW_MS).toISOString()
			);
		}
	}
	candidates.push(...tableDeadlines(core));
	// A deadline already passed was recomputed when its timer fired; scheduling it again would spin.
	// One at this instant still holds (a step 1 is listed through its last instant), so it stays.
	const now = core.clock.nowMs();
	let next: string | null = null;
	for (const at of candidates) {
		if (
			at !== null &&
			Date.parse(at) >= now &&
			(next === null || compareInstants(at, next) < 0)
		) {
			next = at;
		}
	}
	if (next === null) {
		core.deadline = null;
		return;
	}
	if (core.deadline?.at === next) {
		return;
	}
	const token = {};
	core.deadline = { at: next, token };
	const ms = Math.max(0, Date.parse(next) - core.clock.nowMs());
	// One timer, as `nextDeadline` today; long deadlines re-check daily. A
	// timer for a deadline since replaced does nothing.
	setTimer(
		() => {
			if (core.deadline?.token === token) {
				core.deadline = null;
				recompute(core);
				if (
					core.transport !== null &&
					tableExpired(core) &&
					core.phase.matches('ready')
				) {
					void refresh(core);
				}
			}
		},
		Math.min(ms + 1, 24 * 60 * 60 * 1000)
	);
};

const notify = function notify(core: Core): void {
	const view = sessionView(core);
	recordFirstDue(core, view.firstLayer);
	for (const listener of core.listeners) {
		listener(view);
	}
};

/**
 * Keeps, per scope a facade reads, the envelope this page load first owed
 * its first layer on: the one a surface listening from the start opens its
 * banner on. A surface that attaches later (a lazily loaded banner) reads
 * it from `firstDueEnvelope`, so it shows the same prompt even when the
 * session has moved on since, as it does when it writes a Global Privacy
 * Control signal back right after it starts.
 */
const recordFirstDue = function recordFirstDue(
	core: Core,
	firstLayer: FirstLayer
): void {
	const policy = core.view?.policy.hash;
	// Not while the session still asks the server what this visitor chose:
	// a surface holds its banner until then (`awaitingFirstState`).
	if (
		policy === undefined ||
		firstLayer === 'none' ||
		core.firstStateAttempt === 'out' ||
		ageHeld(core)
	) {
		return;
	}
	for (const scope of core.dueScopes) {
		if (core.firstDue.get(scope)?.policy !== policy) {
			const envelope = envelopeFor(core, scope);
			if (envelope !== null && envelope.firstLayer !== 'none') {
				core.firstDue.set(scope, { envelope, policy });
			}
		}
	}
};

const sessionView = function sessionView(core: Core): SessionView {
	return {
		contract: core.contract,
		firstLayer: currentFirstLayer(core),
		held: ageHeld(core),
		pending: openActs(core).length,
		policy: core.view?.hashes.policy ?? null,
		revision: core.server?.revision ?? 'root',
		status: statusOf(core),
	};
};

const currentFirstLayer = function currentFirstLayer(core: Core): FirstLayer {
	const policy = core.view?.policy;
	// No first layer is offered for another age's view (§3.3), or while an external source owns consent.
	if (
		policy === undefined ||
		failedHold(core) ||
		ageHeld(core) ||
		core.externalPermissions !== null
	) {
		return 'none';
	}
	return engineFirstLayer(gateInput(core, policy));
};

const envelopeFor = function envelopeFor(
	core: Core,
	scope: Scope
): Envelope | null {
	const policy = core.view?.policy;
	if (policy === undefined) {
		return null;
	}
	const cached = core.envelopes.get(scope);
	if (cached) {
		return cached;
	}
	const observed = currentObserved(core);
	const envelopePolicy = applyExperimentLayoutToPolicy(
		policy,
		effectiveExperimentLayout(core)
	);
	const built = buildEnvelope(
		{
			...gateInput(core, policy, scope),
			policy: envelopePolicy,
			view: {
				scope,
				signalsPresent: (core.options.readGpc ?? readGpc)(),
				viewRevision: core.server?.revision ?? 'root',
			},
		},
		scope === 'device'
			? serverEnvelopeOf(core.options.serverEnvelope)
			: undefined
	);
	const env =
		core.externalPermissions === null ? built : externalEnvelope(built);
	core.envelopes.set(scope, env);
	core.envelopeObserved.set(env, observed);
	return env;
};

// ---------------------------------------------------------------------------
// Init and state

/**
 * The age the client sends (§10.2): a known age widened outward to the
 * release's cells with the engine's `ageCell`. Before it has bounds it sends
 * the site's whole-year range and the server widens it. A range widened to
 * both ends open goes as `0-`: the wire has no fully open range (api.md
 * §3.1), and `0-` widens to the same cell.
 */
const wireAge = function wireAge(
	age: AgeInput,
	ageBounds: readonly number[] | null
): AgeInput {
	if (age === 'unknown' || ageBounds === null) {
		return age;
	}
	const cell = ageCell(age, ageBounds);
	return cell !== 'unknown' &&
		cell.atLeast === undefined &&
		cell.below === undefined
		? { atLeast: 0 }
		: cell;
};

const initQuery = function initQuery(core: Core): V3InitQuery {
	const ageBounds =
		core.view?.ageBounds ?? core.record.context?.ageBounds ?? null;
	const query: V3InitQuery = {
		age: encodeAgeParam(wireAge(core.age, ageBounds)),
	};
	if (core.options.registration) {
		query.b = core.options.registration;
	}
	if (core.language) {
		query.lang = core.language;
	}
	return query;
};

const applyInit = function applyInit(
	core: Core,
	init: V2View,
	anchor = true
): void {
	if (anchor) {
		core.clock.anchor(init.serverTime);
		// The live timer was measured on the old anchor.
		core.deadline = null;
	}
	core.view = toPolicyView(init);
	core.viewValidUntil = init.validUntil ?? null;
	const { coverage } = core.view.policy;
	if (coverage.status === 'fallback' || coverage.status === 'unknown') {
		diagnostic(core, 'coverage-gap', coverage);
	}
};

const keptInitKey = (core: Core): string =>
	`${core.options.backendURL ?? ''}|${core.property ?? ''}`;

const hasStoredChoice = (core: Core): boolean =>
	Object.keys(core.record.decisions).length > 0;

/** Keeps the last `/init` answer in storage once the visitor has a stored choice (D7). */
const keepInit = function keepInit(core: Core): void {
	if (
		core.lastInit === null ||
		core.lastInitKept ||
		core.test ||
		!hasStoredChoice(core)
	) {
		return;
	}
	core.lastInitKept = true;
	writeKeptInit(
		core.store,
		keptInitKey(core),
		core.lastInit.view,
		core.lastInit.offsetMs,
		core.clock.wallMs()
	);
};

/**
 * A returning visitor's session starts from the answer the last page kept
 * (D7), before `/init` answers: its view, and its clock on the server's
 * timeline from the kept offset, so a consent that expired while the
 * visitor was away is expired now. A copy past its `validUntil` is not
 * used. Returns whether the session started from one.
 */
const startFromKeptInit = function startFromKeptInit(core: Core): boolean {
	if (
		core.transport === null ||
		core.test ||
		core.view !== null ||
		!hasStoredChoice(core)
	) {
		return false;
	}
	const kept = readKeptInit(core.store, keptInitKey(core), core.clock.wallMs());
	if (kept === undefined) {
		return false;
	}
	applyInit(core, kept.view, false);
	core.clock.anchor(
		new Date(core.clock.wallMs() + kept.offsetMs).toISOString()
	);
	core.deadline = null;
	return true;
};

/**
 * One `/init`. Only the latest request's answer is applied, so a slower
 * answer for an earlier age or language never replaces the view (§3.3).
 * Returns false when a later request superseded this one, or the session
 * was disposed meanwhile.
 */
const runInit = async function runInit(core: Core): Promise<boolean> {
	core.initSeq += 1;
	const seq = core.initSeq;
	const query = initQuery(core);
	const age = JSON.stringify(core.age);
	const { language } = core;
	if (core.transport === null) {
		const { policy } = core.options;
		if (policy === undefined) {
			throw new TypeError('An offline session needs `policy`');
		}
		// The bundled policy is current only for the age cell it was resolved for (§3.3).
		// Its serverTime is fixed, so only the first apply anchors the clock.
		applyInit(
			core,
			typeof policy === 'function' ? policy(query) : policy,
			core.view === null
		);
		return true;
	}
	let init: V2View;
	try {
		init = await core.transport.init(query);
	} catch (error) {
		if (seq !== core.initSeq || isDisposed(core)) {
			return false;
		}
		throw error;
	}
	// A later request owns the view; after `dispose()` nothing does.
	if (seq !== core.initSeq || isDisposed(core)) {
		return false;
	}
	applyInit(core, init);
	core.lastInit = {
		offsetMs: Date.parse(init.serverTime) - core.clock.wallMs(),
		view: init,
	};
	core.lastInitKept = false;
	keepInit(core);
	core.initAge = age;
	core.initLanguage = language;
	return true;
};

/** Hosted: the view answers the site's current age and language (§3.3). */
const viewCurrent = (core: Core): boolean =>
	core.transport === null ||
	(viewForCurrentAge(core) && core.initLanguage === core.language);

/** `/init` until the view answers the inputs the site set while each was in flight. */
const initForCurrentInputs = async function initForCurrentInputs(
	core: Core
): Promise<void> {
	while (!viewCurrent(core) && !isDisposed(core)) {
		// oxlint-disable-next-line no-await-in-loop -- Each change needs its own answer, in order.
		await runInit(core);
	}
};

const cellKey = (age: AgeInput): string =>
	age === 'unknown' ? age : `${age.atLeast ?? ''}-${age.below ?? ''}`;

/**
 * Whether the view is for the current age input (§3.3): it came from
 * `/init` for that input, or the input widens with the view's bounds to
 * the age cell the view was resolved for.
 */
const viewForCurrentAge = function viewForCurrentAge(core: Core): boolean {
	const { view } = core;
	if (view === null) {
		return false;
	}
	if (core.transport !== null && core.initAge === JSON.stringify(core.age)) {
		return true;
	}
	const cell =
		core.age === 'unknown' ? core.age : ageCell(core.age, view.ageBounds);
	return cellKey(cell) === cellKey(view.policy.age.input);
};

const fetchState = async function fetchState(
	core: Core,
	scope: Scope
): Promise<void> {
	if (core.transport === null) {
		core.awaiting.delete(scope);
		return;
	}
	const body: {
		subjectId: string;
		property: string | null;
		identityToken?: string;
	} = {
		property: core.property,
		subjectId: core.subjectId,
	};
	if (scope === 'known-person' && core.identityToken) {
		body.identityToken = core.identityToken;
	}
	await requestState(core, scope, body, 1);
};

const setTimerOf = (core: Core) =>
	core.options.setTimer === undefined
		? globalThis.setTimeout
		: core.options.setTimer;

/** The timer the session uses; `null` when timers are off. */
const timerOf = function timerOf(
	core: Core
): ((run: () => void, ms: number) => unknown) | null {
	const setTimer = setTimerOf(core);
	if (setTimer === null) {
		return null;
	}
	return (run, ms) =>
		setTimer(() => {
			if (!isDisposed(core)) {
				run();
			}
		}, ms);
};

/**
 * `scope.setTimeout` on the session's timer: the runner's own uses the
 * global one, which `setTimer` replaces (tests, and `null` for none).
 * Does nothing without timers.
 */
const scopedTimer = function scopedTimer(
	core: Core,
	scope: StateScope,
	run: () => void,
	ms: number
): void {
	const setTimer = timerOf(core);
	if (setTimer !== null && scope.active) {
		setTimer(() => {
			if (scope.active) {
				run();
			}
		}, ms);
	}
};

/** Resolves after `dispose()` too, so no caller waits forever. */
const wait = (core: Core, ms: number): Promise<void> =>
	new Promise((resolve) => {
		const setTimer = setTimerOf(core);
		if (setTimer === null) {
			resolve();
		} else {
			setTimer(resolve, ms);
		}
	});

/** Reads of `/state` that raced a newer commit and are asked again. */
const STALE_STATE_RETRIES = 4;

/**
 * `/state` with up to three attempts on failure; on failure unconfirmed
 * grants keep not counting. An answer to a request that a later `/state`
 * request (a later `identify()`) superseded is dropped unread. The answer
 * is committed only if no clear, settlement or other state commit of this
 * stream happened since the request went out (the generation it captured
 * is still current); otherwise it may predate that change, so it is
 * dropped and read again.
 */
/** Handles a `/state` failure and returns whether the caller may retry it. */
const handleStateError = function handleStateError(
	core: Core,
	error: unknown
): boolean {
	if (isPoliciesUnconfiguredError(error)) {
		markPoliciesUnconfigured(core, 'state', error);
		recompute(core);
		return false;
	}
	if (isKnownPersonUnavailableError(error)) {
		markKnownPersonUnavailable(core, error);
		recompute(core);
		return false;
	}
	if (isIdentityConflictError(error)) {
		diagnostic(core, 'identity-conflict', {
			code: error.code,
			status: error.status,
		});
		warnInDevelopment(
			'Inth: this person was erased and can no longer read or record consent.'
		);
		return false;
	}
	diagnostic(core, 'state-failed', error);
	return isRetryableStateError(error);
};

const handleStateTokenError = async function handleStateTokenError(
	core: Core,
	scope: Scope,
	body: { subjectId: string; property: string | null; identityToken?: string },
	attempt: number,
	seq: number,
	stale: number,
	tokenRefreshed: boolean,
	identity: string | null,
	error: ConsentRequestError
): Promise<void> {
	if (!tokenRefreshed && identity !== null && seq === core.stateSeq) {
		const fresh = await tryRefreshIdentityToken(core, identity);
		if (fresh !== null && seq === core.stateSeq && !isDisposed(core)) {
			await requestState(
				core,
				scope,
				{ ...body, identityToken: fresh },
				attempt,
				seq,
				stale,
				true
			);
			return;
		}
	}
	if (identity !== null && identity === core.identityToken) {
		failIdentityToken(core, error);
	} else {
		core.awaiting.delete('known-person');
	}
	recompute(core);
};

const handleStateCatch = async function handleStateCatch(
	core: Core,
	scope: Scope,
	body: { subjectId: string; property: string | null; identityToken?: string },
	ctx: {
		attempt: number;
		clearGen: number;
		identity: string | null;
		seq: number;
		stale: number;
		tokenRefreshed: boolean;
	},
	error: unknown
): Promise<boolean> {
	if (isIdentityTokenError(error)) {
		await handleStateTokenError(
			core,
			scope,
			body,
			ctx.attempt,
			ctx.seq,
			ctx.stale,
			ctx.tokenRefreshed,
			ctx.identity,
			error
		);
		return false;
	}
	if (isSubjectConflictError(error)) {
		await rotateDeadSubject(core, body.subjectId, ctx.clearGen, error);
		recompute(core);
		return false;
	}
	return (
		handleStateError(core, error) &&
		ctx.attempt < 3 &&
		ctx.seq === core.stateSeq
	);
};

const requestState = async function requestState(
	core: Core,
	scope: Scope,
	body: { subjectId: string; property: string | null; identityToken?: string },
	attempt: number,
	seq = core.stateSeq + 1,
	stale = 0,
	tokenRefreshed = false
): Promise<void> {
	if (core.transport === null || unconfigured(core)) {
		return;
	}
	core.stateSeq = seq;
	const { clearGen, localGen } = core;
	// Generations are numbered within the clear storage holds: once another clear is stored (this tab's own, not
	// stored yet, too) a later commit may take the same number, which then no longer orders it after this read.
	const storedClear = core.outbox.clearGen();
	const gen = sharedGen(core);
	const base = storedRevisionAt(core, readRecord(core), gen);
	const identity = body.identityToken ?? null;
	let state: V3State;
	core.statePending += 1;
	try {
		state = await core.transport.state(body);
	} catch (error) {
		// The envelope until now knew no grant of this visitor. Surfaces held
		// their banner for this answer; they stop waiting, whatever a retry
		// brings.
		if (core.firstStateAttempt === 'out') {
			core.firstStateAttempt = 'settled';
			notify(core);
		}
		const retry = await handleStateCatch(
			core,
			scope,
			body,
			{ attempt, clearGen, identity, seq, stale, tokenRefreshed },
			error
		);
		if (retry) {
			await wait(core, backoffMs(attempt));
			if (seq === core.stateSeq && !isDisposed(core)) {
				await requestState(
					core,
					scope,
					body,
					attempt + 1,
					seq,
					stale,
					tokenRefreshed
				);
			}
		}
		return;
	} finally {
		core.statePending -= 1;
	}
	if (isDisposed(core)) {
		return;
	}
	// Answered: the commit below publishes the envelope the answer gives.
	core.firstStateAttempt = 'settled';
	if (seq !== core.stateSeq) {
		diagnostic(core, 'state-superseded');
		return;
	}
	let reset = false;
	const outcome = await transact(core, (tx) => {
		const stored = readRecord(core);
		reset = syncStored(core, tx.clearGen, stored);
		if (
			tx.clearGen > clearGen ||
			core.clearGen !== clearGen ||
			body.subjectId !== core.subjectId ||
			seq !== core.stateSeq
		) {
			return 'dropped';
		}
		const current = currentGen(core, tx, stored);
		if (
			current !== gen ||
			core.localGen !== localGen ||
			tx.clearGen !== storedClear
		) {
			return 'stale';
		}
		// The state storage already holds at its generation: reading it is no new commit, so the tab whose
		// write asked for this read is not sent to read again by it (§3.7 rule 6). Unless the read must move
		// the person generation: that takes a write.
		const held =
			!movesPerson(core, tx) &&
			ownRecord(core, stored) &&
			storedGen(core, stored) === current &&
			stored.revision === state.revision &&
			current >= Math.max(core.stateGen, core.personGen);
		const next = held ? current : nextGen(core, current);
		const before = { personGen: core.personGen, stateGen: core.stateGen };
		if (core.outbox.detached) {
			// Without IndexedDB this tab's outbox is in memory: `persistAfter` stores the generation.
			// Answers asked before this one are older.
			core.localGen += 1;
		} else if (held) {
			// Storage holds it already: nothing needs storing for it to stand, and this tab is no longer ahead.
			core.localAhead = false;
			core.aheadOf = null;
			unstoreAnswered(core, tx);
		} else {
			tx.setGen(ownStream(core), next);
			// Asked after every state this tab holds alone, so newer than them.
			shareCommit(core, tx, current, base);
		}
		commitState(core, state, next, identity);
		core.stateConfirmed = true;
		core.awaiting.delete(scope);
		if (scope === 'known-person') {
			core.awaiting.delete('device');
		}
		recompute(core, { persist: false });
		prune(
			core,
			tx,
			persistAfter(core, tx, stored, aloneCommit(core, next, before))
		);
		return 'committed';
	});
	if (outcome === 'dropped') {
		diagnostic(core, 'state-superseded');
		if (reset) {
			recompute(core, { persist: false });
		}
	} else if (outcome === 'stale') {
		diagnostic(core, 'state-stale');
		if (stale < STALE_STATE_RETRIES && seq === core.stateSeq) {
			await requestState(core, scope, body, attempt, seq, stale + 1);
		}
	}
};

const reportInitFailure = function reportInitFailure(
	core: Core,
	error: unknown
): void {
	if (isPoliciesUnconfiguredError(error)) {
		markPoliciesUnconfigured(core, 'init', error);
	} else {
		diagnostic(core, 'init-failed', error);
	}
};

const connectExternalIfConfigured = function connectExternalIfConfigured(
	core: Core
): boolean {
	if (
		core.options.consentSource !== undefined &&
		core.disconnectExternal === null
	) {
		core.disconnectExternal = connectSessionExternalSource(
			core.options.consentSource,
			{
				onFailure: (error) => diagnostic(core, 'external-source-failed', error),
				onPermissions: (permissions) => {
					core.externalPermissions = permissions;
					recompute(core, { persist: false });
				},
			}
		);
	}
	return core.externalPermissions !== null;
};

const readSharedRecordCookie = function readSharedRecordCookie(
	core: Core
): string | null {
	if (core.options.cookie === null) {
		return null;
	}
	if (core.cookie?.read) {
		return core.cookie.read(core.recordKey)?.trim() ?? null;
	}
	if (core.options.cookie !== undefined) {
		return null;
	}
	const doc = (globalThis as { document?: { cookie?: string } }).document;
	return readCookieValueFromHeader(doc?.cookie, core.recordKey)?.trim() ?? null;
};

const sharedCookieNeedsStateFetch = function sharedCookieNeedsStateFetch(
	core: Core,
	withoutMirror: boolean
): boolean {
	if (!core.sharedProperty) {
		return false;
	}
	const raw = readSharedRecordCookie(core);
	if (raw === null || raw === '') {
		return false;
	}
	if (withoutMirror) {
		return true;
	}
	const read = readRecordV4Cookie(raw);
	return read.kind !== 'read' || read.cookie.revision !== core.record.revision;
};

const needsInitialStateFetch = (
	core: Core,
	external: boolean,
	withoutMirror: boolean
): boolean =>
	!external &&
	core.transport !== null &&
	((withoutMirror &&
		(core.options.subjectId !== undefined ||
			hasV3(core.options.v3) ||
			(!core.minted && core.serverDiscarded))) ||
		sharedCookieNeedsStateFetch(core, withoutMirror));

const startInitialStateFetch = (
	core: Core,
	external: boolean,
	withoutMirror: boolean
): Promise<void> | null => {
	const initialDeviceFetch = needsInitialStateFetch(
		core,
		external,
		withoutMirror
	);
	const initialPersonFetch =
		!external &&
		core.transport !== null &&
		core.identityToken !== null &&
		!core.knownPersonUnavailable;
	if (!initialDeviceFetch && !initialPersonFetch) {
		return null;
	}
	if (initialDeviceFetch) {
		core.awaiting.add('device');
		core.stateConfirmed = false;
	}
	if (initialPersonFetch) {
		core.awaiting.add('known-person');
	}
	core.firstStateAttempt = 'out';
	return fetchState(core, initialPersonFetch ? 'known-person' : 'device');
};

const needsDeviceStateFallback = (core: Core): boolean =>
	core.awaiting.has('device') &&
	!unconfigured(core) &&
	!isDisposed(core) &&
	core.identityToken === null;

/**
 * After the first `/init` failed: whether start-up goes on from the answer
 * the last page kept (an outage, D7). Otherwise it fails as before; a 404
 * (the project has no policies now) drops the kept answer too. Once the
 * `starting` state ended (a 404, or `dispose()`), start-up does not go on.
 */
const staysOnKeptInit = function staysOnKeptInit(
	core: Core,
	scope: StateScope,
	kept: boolean,
	error: unknown
): boolean {
	if (isDisposed(core)) {
		return false;
	}
	if (kept && !isPoliciesUnconfiguredError(error)) {
		diagnostic(core, 'init-failed', error);
		return scope.active;
	}
	if (kept) {
		core.view = null;
		core.viewValidUntil = null;
		dropKeptInit(core.store);
	}
	// Read before `startFailed` ends the state, and with it the scope.
	const { active } = scope;
	if (active) {
		reportInitFailure(core, error);
		core.phase.send({ type: 'startFailed' });
	}
	if (active || kept) {
		recompute(core);
	}
	return false;
};

/**
 * Applies restriction codes from the shared record v4 cookie (`x=`) before
 * gates are first computed whenever this hostname has no local record or a
 * local record at another revision. Nothing is opened from grant bits; once
 * `/state` answers, `commitState` replaces `core.server`.
 */
const applySharedCookieRestrictions = function applySharedCookieRestrictions(
	core: Core
): void {
	if (
		core.externalPermissions !== null ||
		core.cookieDomain === '' ||
		core.view === null ||
		core.v3Void ||
		!core.cookie?.read
	) {
		return;
	}
	const read = readRecordV4Cookie(core.cookie.read(core.recordKey));
	if (read.kind === 'absent') {
		return;
	}
	const cookie = read.kind === 'read' ? read.cookie : null;
	if (
		cookie !== null &&
		core.deviceState !== null &&
		core.record.revision === cookie.revision
	) {
		return;
	}
	const restrictions = cookieRestrictions(cookie, core.view.policy);
	if (restrictions.length === 0) {
		return;
	}
	const base = core.server ?? emptyV3State();
	const at = core.clock.now();
	const rights = [...base.rights];
	const objections = [...base.objections];
	const signals = [...base.signals];
	// Called at a kept start and again after `/init`: an entry this already
	// added is not added twice.
	const fromCookie = (
		entry: { requestId: string; scope: string },
		scope: string
	) => entry.requestId === 'cookie' && entry.scope === scope;
	for (const restriction of restrictions) {
		if (restriction.kind === 'right') {
			if (
				rights.some(
					(r) =>
						r.right === restriction.right && fromCookie(r, restriction.scope)
				)
			) {
				continue;
			}
			rights.push({
				eventId: 'cookie',
				exercisedAt: at,
				requestId: 'cookie',
				right: restriction.right,
				scope: restriction.scope,
				seq: 0,
			});
		} else if (restriction.kind === 'object') {
			if (
				objections.some(
					(o) =>
						o.target === restriction.operation &&
						fromCookie(o, restriction.scope)
				)
			) {
				continue;
			}
			objections.push({
				at,
				eventId: 'cookie',
				requestId: 'cookie',
				scope: restriction.scope,
				seq: 0,
				target: restriction.operation,
			});
		} else {
			if (
				signals.some(
					(g) =>
						g.activity === restriction.activity &&
						g.right === restriction.right &&
						fromCookie(g, restriction.scope)
				)
			) {
				continue;
			}
			signals.push({
				activity: restriction.activity,
				firstSeenAt: at,
				liftedAt: null,
				liftedRevision: null,
				requestId: 'cookie',
				right: restriction.right,
				scope: restriction.scope,
				seq: 0,
				signal: 'gpc',
				status: 'active',
			});
		}
	}
	core.server = {
		...base,
		objections,
		rights,
		signals,
	};
};

/**
 * Starts the session. A call while start-up runs waits for it instead of
 * running it twice. A call after start-up ended runs it again; one during a
 * refresh or after `dispose()` does nothing.
 */
const start = function start(core: Core): Promise<void> {
	if (core.phase.matches('idle', 'startFailed', 'ready', 'failed')) {
		core.phase.send({ type: 'start' });
	} else if (!core.phase.matches('starting')) {
		return Promise.resolve();
	}
	return core.startUp;
};

/**
 * Start-up, owned by the `starting` state: once that state ends (a 404, or
 * `dispose()`), what is still in flight stops here and applies nothing more.
 */
// oxlint-disable-next-line complexity -- One sequence: /init, /state, the import, then the signals and the first send.
const startUp = async function startUp(
	core: Core,
	scope: StateScope
): Promise<void> {
	core.keptStart = false;
	const external = connectExternalIfConfigured(core);
	// Read before `/state` answers: its commit stores the record.
	const withoutMirror = core.record.server === null;
	const statePromise = startInitialStateFetch(core, external, withoutMirror);
	// Without Web Locks a clear may be in IndexedDB that storage does not show (its tab died before writing it).
	const epochRead = external ? Promise.resolve() : observeEpoch(core);
	// A returning visitor's gates act on the last page's answer until this one's arrives (D7).
	const kept = !external && startFromKeptInit(core);
	if (kept) {
		// Its status is `refreshing` until start-up ends.
		core.keptStart = true;
		// The gates a kept start computes are the first the page acts on: a
		// restriction another hostname left in the shared cookie holds in them.
		applySharedCookieRestrictions(core);
		recompute(core);
	}
	try {
		await runInit(core);
		await epochRead;
		// setAge() or setLanguage() while the first /init was in flight: gates wait for that answer.
		await initForCurrentInputs(core);
	} catch (error) {
		if (!staysOnKeptInit(core, scope, kept, error)) {
			return;
		}
		await epochRead;
	}
	if (!scope.active) {
		return;
	}
	// The import runs once per subject: its restrictions persist with the record until the server answers them.
	if (core.options.v3 && core.view && withoutMirror && !core.v3Void) {
		const imported = importV3(core.options.v3, core.view.policy);
		const known = new Set(core.importRestrictions.map((a) => a.requestId));
		if (Object.keys(core.record.decisions).length === 0) {
			core.legacyDecisions = imported.legacyDecisions;
		}
		core.importRestrictions = [
			...core.importRestrictions,
			...imported.restrictions.filter((a) => !known.has(a.requestId)),
		];
	}
	applySharedCookieRestrictions(core);
	if (statePromise) {
		// While `/state` is still in flight, gates count no grant of the subject
		// and apply every restriction known here.
		recompute(core);
		await statePromise;
		if (needsDeviceStateFallback(core) && scope.active) {
			await fetchState(core, 'device');
		}
		if (!scope.active) {
			return;
		}
		try {
			// An input the site changed while `/state` was pending: no refresh ran for it.
			await initForCurrentInputs(core);
		} catch (error) {
			// As after a failed refresh: the view stays, and gates stay closed if it is another age's.
			if (scope.active) {
				reportInitFailure(core, error);
			}
		}
		if (!scope.active) {
			return;
		}
	}
	// Sync the mirror and experiment exclusion so `queueSignals` sees the
	// server's bindings and any policy-excluded arm without emitting a
	// duplicate pre-started notification on the same microtask.
	syncFromOtherTabs(core);
	if (core.view?.policy !== undefined) {
		syncMirror(core, core.view.policy);
		syncExperimentExclusion(core, core.view.policy);
	}
	// Writer rule (§3.9): decide on `signal.applied` only once the mirror holds the server's bindings.
	const signals = external ? new Set<string>() : queueSignals(core);
	core.phase.send({ type: 'started' });
	recompute(core);
	if (external) {
		return;
	}
	await core.outbox.idle();
	if (isDisposed(core)) {
		return;
	}
	const settling = settleStartUp(core, signals);
	if (settling !== null) {
		await settling;
	}
};

/**
 * Tries of a first `/state` read that failed, each after the outbox's
 * backoff (1 s doubling: about half a minute in all), before the device's
 * own acts count without it.
 */
const FIRST_STATE_RETRIES = 5;

/**
 * Owned by `ready`: while the first `/state` read failed (`device` still
 * awaited), reads it again on a timer. Grants stay hidden and no signal is
 * recorded until it answers. Once every try failed, the device's own acts
 * count without it (`state-unconfirmed`); the record keeps the legacy
 * decisions and no v3 projection is written, as for any unconfirmed state.
 */
const retryFirstState = function retryFirstState(
	core: Core,
	scope: StateScope,
	attempt: number
): void {
	if (
		!core.awaiting.has('device') ||
		core.transport === null ||
		core.statePending > 0
	) {
		return;
	}
	if (attempt > FIRST_STATE_RETRIES) {
		core.awaiting.delete('device');
		diagnostic(core, 'state-unconfirmed');
		recompute(core);
		return;
	}
	scopedTimer(
		core,
		scope,
		async () => {
			await fetchState(
				core,
				core.identityToken === null ? 'device' : 'known-person'
			);
			if (!scope.active) {
				return;
			}
			if (core.awaiting.has('device')) {
				retryFirstState(core, scope, attempt + 1);
				return;
			}
			queueSignals(core);
			recompute(core);
			autoFlush(core);
		},
		backoffMs(attempt)
	);
};

/**
 * Sends what start-up left open; the wait `start()` makes for the answer to
 * the acts it built itself (`signals`, its signal observations), so the
 * first view after it is the revision those acts made, not one a task later
 * that a press from it would find stale. Other open acts go as before,
 * without the wait. With timers the wait is bounded; then the view shows
 * them pending, as without a backend. Null when there is nothing to wait for.
 */
const settleStartUp = function settleStartUp(
	core: Core,
	signals: ReadonlySet<string>
): Promise<void> | null {
	if (
		core.transport === null ||
		core.options.autoFlush === false ||
		!openActs(core).some((a) => signals.has(a.command.idempotencyKey))
	) {
		autoFlush(core);
		return null;
	}
	const flushing = flushQuietly(core);
	if (setTimerOf(core) === null) {
		return flushing;
	}
	return Promise.race([flushing, wait(core, START_SETTLE_MS)]);
};

/** Takes the clear generation IndexedDB holds; acts built under an older one are dropped (§3.7 rules 6–7). */
const observeEpoch = async function observeEpoch(core: Core): Promise<void> {
	if (core.epoch === null) {
		return;
	}
	try {
		const gen = await core.epoch.read();
		if (gen > core.outbox.clearGen()) {
			core.v3Void = true;
			core.outbox.observeClear(gen);
			// Stores the generation in this tab's document and finishes that clear's cleanup.
			await finishClear(core);
			recompute(core, { persist: false });
		}
	} catch (error) {
		diagnostic(core, 'epoch-failed', error);
	}
};

const hasV3 = (v3: V3Records | undefined): boolean =>
	v3 !== undefined && Boolean(v3.envelope || v3.vendors || v3.optOut);

/**
 * Re-runs `/init`; while the view is for another age cell every gate stays
 * closed (§3.3), after a failure too. After a start-up that failed, runs
 * start-up again: `/init` alone would skip the rest of it.
 */
const refresh = async function refresh(core: Core): Promise<void> {
	if (core.phase.matches('startFailed')) {
		await start(core);
		return;
	}
	if (!core.phase.matches('ready', 'refreshing', 'failed')) {
		return;
	}
	core.phase.send({ type: 'refresh' });
	recompute(core);
	try {
		if (!(await runInit(core))) {
			// A later refresh owns the status; after `dispose()` nothing does.
			return;
		}
		if (core.awaiting.size === 0) {
			// A binding the new policy requires applies before the view is published (§3.9).
			queueSignals(core);
		}
		core.phase.send({ type: 'refreshed' });
	} catch (error) {
		if (isPoliciesUnconfiguredError(error)) {
			markPoliciesUnconfigured(core, 'init', error);
		} else {
			diagnostic(core, 'init-failed', error);
			core.phase.send({ type: 'refreshFailed' });
		}
	}
	recompute(core);
};

// ---------------------------------------------------------------------------
// Acts

/**
 * The variables wording is formatted with, on screen and in an act's
 * wording inputs alike (api.md §4.1), so what is shown is what is recorded.
 */
const wordingVariables = (): WordingVariables => ({});

/**
 * The slot a control's label is in, as the pack's template set names it
 * (`controlLabelSlot` in `@inth/policy-packs/templates`): the notice slots
 * for the notice at collection and the persistent settings link, else
 * `control.<id>`.
 */
const labelSlot = function labelSlot(control: {
	readonly id: string;
	readonly kind: string;
}): string {
	if (control.kind === 'notice-at-collection-link') {
		return 'noticeAtCollection.title';
	}
	return control.id === 'links:settings'
		? 'settingsLink.label'
		: `control.${control.id}`;
};

const wordingFor = function wordingFor(
	core: Core,
	control: string,
	env: Envelope
) {
	const wording = core.view?.wording;
	if (wording === undefined) {
		return undefined;
	}
	const names = wording.slots.map(([slot]) => slot);
	const own = labelSlot(
		findControl(env, control) ?? { id: control, kind: control }
	);
	return {
		codeLabels: [],
		language: wording.language,
		slots: names.filter(
			(slot) => slot.startsWith('firstLayer.') || slot === own
		),
		templateSet: wording.templateSet,
		variables: wordingVariables(),
	};
};

/**
 * The first layer's formatting (impl/sdk.md §2.5): each `{name}` becomes its
 * variable. Plural and select need the ICU formatter, which loads with the
 * dialog and is set with `setWordingFormatter`.
 */
const substituteWording = function substituteWording(
	template: string,
	variables: WordingVariables
): string {
	const text = template.replaceAll(/\{\s*[^\s,{}]+\s*\}/gu, (match) => {
		const name = match.slice(1, -1).trim();
		const value = variables[name];
		if (value === undefined) {
			throw new Error(`No variable '${name}'`);
		}
		return value.kind === 'date' ? value.formatted : String(value.value);
	});
	if (/[{}]/u.test(text)) {
		throw new Error('Needs the ICU formatter');
	}
	return typeof text.normalize === 'function' ? text.normalize('NFC') : text;
};

/** A slot's text formatted with {@link wordingVariables}; `null` without the slot or when it does not format. */
const slotText = function slotText(
	core: Core,
	slot: string
): SessionSlotText | null {
	const row = core.view?.wording?.slots.find(([id]) => id === slot);
	if (row === undefined) {
		return null;
	}
	const [, template, locked, lang] = row;
	try {
		const format = core.formatWording ?? substituteWording;
		return { lang, locked, text: format(template, wordingVariables(), lang) };
	} catch (error) {
		diagnostic(core, 'wording-invalid', { error, slot });
		return null;
	}
};

interface ExplicitVendorDecisions {
	readonly operations: ReadonlySet<string>;
	readonly separate: ReadonlySet<string>;
}

interface ChoiceCommitMeta {
	readonly actionAt: number;
	readonly controlKind: ChoiceControlKind;
	readonly choiceCategories?: readonly OptionalConsentCategory[];
	readonly explicitVendors?: ExplicitVendorDecisions;
}

interface CommittedActEntry {
	readonly command: V3WireCommand;
	readonly locallyEffective: boolean;
}

const OPTIONAL_PURPOSE_SET: ReadonlySet<string> = new Set(OPTIONAL_PURPOSES);
const CHOICE_ACTIONS: ReadonlySet<Action> = new Set([
	'grant',
	'refuse',
	'withdraw',
]);

const isOptionalCategory = (value: string): value is OptionalConsentCategory =>
	OPTIONAL_PURPOSE_SET.has(value);

const isExcludedVendorDecision = (
	decision: V3Decision,
	excluded?: ExplicitVendorDecisions
): boolean =>
	excluded !== undefined &&
	(excluded.operations.has(decision.operation) ||
		excluded.separate.has(`${decision.operation}|${decision.activity ?? ''}`));

const confirmedCategoriesFromActs = (
	commands: readonly V3WireCommand[],
	controlKind: ChoiceControlKind,
	explicitVendors?: ExplicitVendorDecisions
): OptionalConsentCategory[] => {
	const categories = new Set<OptionalConsentCategory>();
	const bulk =
		controlKind === 'accept-all' ||
		controlKind === 'reject-all' ||
		controlKind === 'close' ||
		controlKind === 'continue';
	for (const command of commands) {
		if (!CHOICE_ACTIONS.has(command.action)) {
			continue;
		}
		for (const decision of command.decisions ?? []) {
			if (bulk) {
				if (isOptionalCategory(decision.purpose)) {
					categories.add(decision.purpose);
				}
			} else if (decision.operation.startsWith('purpose:')) {
				const purpose = decision.operation.slice('purpose:'.length);
				if (isOptionalCategory(purpose)) {
					categories.add(purpose);
				}
			} else if (
				controlKind === 'save' &&
				isOptionalCategory(decision.purpose) &&
				!isExcludedVendorDecision(decision, explicitVendors)
			) {
				categories.add(decision.purpose);
			}
		}
	}
	return [...categories];
};

const explicitVendorDecisions = (
	submitted: ReadonlyMap<string, boolean>,
	current: Envelope,
	options: SaveOptions
): ExplicitVendorDecisions => {
	const operations = new Set<string>();
	const separate = new Set<string>();
	const includeUntouched = options.includeUntouched !== false;
	for (const [id] of submitted) {
		const seenEnv =
			(options.views?.get(id) ?? options.view)?.envelope ?? current;
		const control = findControl(seenEnv, id);
		if (
			control === undefined ||
			control.disabled === true ||
			control.operation === undefined ||
			(control.kind !== 'operation-switch' &&
				control.kind !== 'separate-switch')
		) {
			continue;
		}
		if (includeUntouched && control.value === 'unanswered') {
			continue;
		}
		if (control.kind === 'operation-switch') {
			operations.add(control.operation);
		} else {
			separate.add(`${control.operation}|${control.activity ?? ''}`);
		}
	}
	return { operations, separate };
};

const notifyChoiceCommitted = function notifyChoiceCommitted(
	core: Core,
	committed: readonly CommittedActEntry[],
	ctx: Omit<BuildContext, 'gpc'>,
	meta: ChoiceCommitMeta,
	observer: ChoiceCommitObserver | undefined
): void {
	if (
		core.options.onActsCommitted === undefined &&
		observer?.onCommitted === undefined
	) {
		return;
	}
	if (
		committed.length === 0 ||
		committed.some((entry) => !entry.locallyEffective)
	) {
		return;
	}
	const commands = committed.map((entry) => entry.command);
	const confirmed = new Set<OptionalConsentCategory>(
		meta.choiceCategories ??
			confirmedCategoriesFromActs(
				commands,
				meta.controlKind,
				meta.explicitVendors
			)
	);
	if (confirmed.size === 0) {
		return;
	}
	const payload: CommittedChoiceActs = Object.freeze({
		actionAt: meta.actionAt,
		acts: Object.freeze(commands),
		confirmed: Object.freeze([...confirmed].sort()),
		controlKind: meta.controlKind,
		source: ctx.source === 'signal' ? 'custom-ui' : ctx.source,
	});
	core.options.onActsCommitted?.(payload);
	observer?.onCommitted?.(payload);
};

interface BuildContext {
	actor: ActorInfo;
	scope: Scope;
	env: Envelope | null;
	source: NonNullable<PressOptions['source']> | 'signal';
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

/** A view an expansion was chosen in; without `drafts`, every expanding draft of the press. */
interface ViewCheck {
	capture: SessionCapture;
	drafts?: readonly ActDraft[];
}

/**
 * `pending:<requestId>` of the last open act this session mirrors, which
 * the server accepts only if that act is applied just before (api.md
 * §4.3). A restrictive act never chains onto an expanding one: it may pass
 * it while that act waits on backoff (§3.7 rule 2), and no stale check
 * applies to it, so it expects the confirmed revision instead.
 */
const expectedRevisionFor = function expectedRevisionFor(
	core: Core,
	action: Action
): string {
	const last = openActs(core).findLast((a) => mirrorable(core, a));
	return last &&
		(classifyAction(action) !== 'restrictive' || isRestrictive(last))
		? `pending:${last.command.requestId}`
		: (core.server?.revision ?? 'root');
};

/** Per-draft captured view override for saves spanning multiple views. */
interface DraftView {
	env: Envelope;
	expectedRevision: string;
	observed: Observed;
}

type SubmittedDraft = ActDraft & { view?: DraftView };

/**
 * `pending:<requestId>` is valid only while that act is unacknowledged
 * (§10.6); once the server answered it, an act built now expects the
 * revision it produced (from this tab's acknowledgement or from the row's
 * server `seq`), else `fallback` (the view's own server-confirmed revision
 * for its scope, never a newer revision).
 */
const resolveExpected = function resolveExpected(
	core: Core,
	expected: string,
	fallback: string
): string {
	if (!expected.startsWith('pending:')) {
		return expected;
	}
	const ref = expected.slice('pending:'.length);
	if (openActs(core).some((a) => a.command.requestId === ref)) {
		return expected;
	}
	const resulting = core.resulting.get(ref);
	if (resulting !== undefined) {
		return resulting;
	}
	const seq = serverSeqOf(core.server, ref);
	return seq === null ? fallback : `r${seq}`;
};

/** Interactive fields (api.md §4.1): source, control, envelope, view revision, wording. */
const addInteractive = function addInteractive(
	core: Core,
	command: V3WireCommand,
	control: string,
	ctx: BuildContext,
	storeBody = true
): void {
	if (ctx.source === 'signal' || ctx.env === null) {
		command.source = 'signal';
		return;
	}
	command.source = ctx.source;
	command.control = control;
	command.envelope = ctx.env.hash;
	// The revision the envelope the act names was built for (api.md §4.3 step 4).
	command.viewRevision =
		(findControl(ctx.env, control) ?? ctx.env.controls[0])?.viewRevision ??
		core.server?.revision ??
		'root';
	const wording = wordingFor(core, control, ctx.env);
	if (wording) {
		command.wording = wording;
	}
	if (storeBody) {
		core.bodies.set(ctx.env.hash, ctx.env);
	}
};

const addDraftFields = function addDraftFields(
	command: V3WireCommand,
	draft: ActDraft
): void {
	if (draft.decisions !== undefined) {
		command.decisions = draft.decisions;
	}
	if (draft.right !== undefined) {
		command.right = draft.right;
	}
	if (draft.step !== undefined) {
		command.step = draft.step;
	}
	if (draft.bindings !== undefined) {
		command.signal = 'gpc';
		command.bindings = draft.bindings;
	}
	if (draft.adapters !== undefined && draft.adapters.length > 0) {
		command.adapters = draft.adapters.map((record) => ({ ...record }));
	}
};

const observedFor = (
	core: Core,
	ctx: Pick<BuildContext, 'env' | 'observed'>
): Observed =>
	ctx.observed ??
	(ctx.env ? core.envelopeObserved.get(ctx.env) : undefined) ??
	currentObserved(core);

const shownAgeParam = (view: PolicyView): string => {
	const { input } = view.resolution.age;
	if (input === 'unknown') {
		return 'unknown';
	}
	return input.atLeast === undefined && input.below === undefined
		? '0-'
		: encodeAgeParam(input);
};

const shownFor = (core: Core): QueuedActView => {
	const { view } = core;
	if (view === null) {
		throw new Error('Cannot build an act without a policy view');
	}
	return {
		age: shownAgeParam(view),
		artifact: view.hashes.artifact,
		language: view.wording.language,
		policy: view.hashes.policy,
		territory: view.resolution.place.territory,
	};
};

const PREVIEW_UUID = '00000000-0000-0000-0000-000000000000';

/** Builds one act; its digest is computed once here and never again (§3.6 rule 1). */
const buildAct = function buildAct(
	core: Core,
	draft: SubmittedDraft,
	ctx: BuildContext,
	preview = false
): QueuedAct {
	const actCtx: BuildContext =
		draft.view === undefined
			? ctx
			: {
					...ctx,
					env: draft.view.env,
					expectedRevision: draft.view.expectedRevision,
					observed: draft.view.observed,
				};
	const requestId = actCtx.requestId ?? (preview ? PREVIEW_UUID : core.uuid());
	const occurredAt =
		actCtx.actionAt === undefined
			? core.clock.now()
			: clickInstant(core.clock, actCtx.actionAt);
	const actObserved = observedFor(core, actCtx);
	const command: V3WireCommand = {
		action: draft.action,
		actor: actCtx.actor,
		expectedRevision: resolveExpected(
			core,
			actCtx.expectedRevision ?? expectedRevisionFor(core, draft.action),
			actObserved.revisions[actCtx.scope]
		),
		idempotencyKey: preview ? PREVIEW_UUID : core.uuid(),
		kind: commandKind(draft.action, draft.target, draft.control),
		occurredAt,
		requestId,
		scope: actCtx.scope,
		target: draft.target,
	};
	addInteractive(core, command, draft.control, actCtx, !preview);
	addDraftFields(command, draft);
	if (draft.action === 'acknowledge' && actCtx.notice !== undefined) {
		command.notice = actCtx.notice.version;
	}
	const backendFree = core.transport === null;
	const act: QueuedAct = {
		account: core.account,
		attempts: 0,
		clearGen: core.clearGen,
		command,
		createdAt: core.clock.nowMs(),
		digest: preview ? 'command:preview' : digest('command', command),
		envelopeHash: command.envelope ?? null,
		nextAt: 0,
		observed: actObserved,
		observedSignals: observedSignalsOf(actCtx.gpc),
		property: core.property,
		shown: shownFor(core),
		status: 'queued',
		subjectId: core.subjectId,
		v: 2,
	};
	const experimentRef = commandBatchExperimentOf(
		effectiveExperimentAssignment(core)
	);
	if (experimentRef !== undefined) {
		act.experiment = experimentRef;
	}
	if (draft.action === 'acknowledge' && actCtx.notice !== undefined) {
		act.noticeId = actCtx.notice.id;
	}
	if (backendFree) {
		// Offline and testing modes send nothing, now or on a later hosted visit (§3.10).
		act.localOnly = true;
	}
	return act;
};

/**
 * A clear the outbox has seen is one this tab's acts are built after (§3.7
 * rule 7): the session takes it before stamping one, or the act would be
 * dropped as from before it.
 */
const joinSeenClears = function joinSeenClears(core: Core): void {
	const seen = core.outbox.clearGen();
	if (
		!core.epochPending &&
		(seen > core.clearGen ||
			(core.outbox.clearPending && seen === core.clearGen))
	) {
		recompute(core, { persist: false });
		return;
	}
	if (core.minted && core.store !== null && !core.epochPending) {
		const found = core.outbox.detached ? null : readRecord(core);
		const storedSubject =
			found !== null &&
			(found.clearGen ?? 0) >= core.clearGen &&
			recordOfProperty(core, found)
				? found.subject?.subjectId
				: undefined;
		if (
			storedSubject !== undefined &&
			storedSubject !== core.subjectId &&
			!actsOf(core).some((a) => a.subjectId === core.subjectId)
		) {
			core.subjectId = storedSubject;
			core.minted = false;
		}
	}
};

/** Adapter kinds whose readers narrow stored records against session gates on read. */
const NARROWABLE_ADAPTER_KINDS: ReadonlySet<V3AdapterRecord['kind']> = new Set([
	'iab-tcf',
]);

/**
 * Writer rule (§3.9): `signal.applied` goes before any other act built while
 * GPC is present. Runs before any act is built, so it first takes the clears
 * the outbox has seen. Returns the idempotency keys of the acts it queued.
 */
const queueSignals = function queueSignals(core: Core): Set<string> {
	const queued = new Set<string>();
	if (isDisposed(core)) {
		return queued;
	}
	joinSeenClears(core);
	const policy = core.view?.policy;
	if (policy === undefined) {
		return queued;
	}
	const gpc = (core.options.readGpc ?? readGpc)();
	const applications = signalApplications(core.mirror, gpc, policy);
	for (const app of applications) {
		const draft: SubmittedDraft = {
			action: 'signal',
			bindings: app.bindings,
			control: 'signal',
			target: `right:${app.right}`,
		};
		const held = heldAdapterRecords(core, 'device', NARROWABLE_ADAPTER_KINDS);
		if (held.length > 0) {
			draft.adapters = held;
		}
		const act = buildAct(core, draft, {
			actor: { type: 'subject' },
			env: null,
			gpc,
			// Restrictive system signal never needs shown.pending and must never be blocked by a full queue.
			observed: { pending: [], revisions: confirmedRevisions(core) },
			scope: 'device',
			source: 'signal',
		});
		// Stored in the next transaction; flush() waits for it.
		core.outbox.append(act);
		queued.add(act.command.idempotencyKey);
		recompute(core);
	}
	return queued;
};

/** A locked control whose label the wording lacks, so no surface may show it as the pack's (§4.2). */
const lockedTextMissing = function lockedTextMissing(
	core: Core,
	control: Control
): boolean {
	if (!control.locked) {
		return false;
	}
	const wording = core.view?.wording;
	if (wording === undefined) {
		return true;
	}
	return (
		control.titles?.[wording.language] === undefined &&
		control.titles?.[wording.default] === undefined &&
		slotText(core, labelSlot(control)) === null
	);
};

/** Whether the surface a press was made on (its layer, or the link pressed) had every locked label. */
const showsLockedText = function showsLockedText(
	core: Core,
	env: Envelope,
	pressed: Control | undefined,
	surface: Control['layer']
): boolean {
	const onSurface =
		pressed?.kind === 'notice-at-collection-link'
			? [pressed]
			: env.controls.filter((c) => c.layer === surface);
	return !onSurface.some((c) => lockedTextMissing(core, c));
};

/**
 * A press shows the surface it was on was visible (§4.6), so the notices
 * that surface carries are delivered: the first layer's notices for a
 * press there, and the notice at collection for a press on its link. The
 * settings layer, another persistent link (`links`) and a right's link
 * outside the first layer carry none. A press delivers an objection route
 * only from that objection switch; every other route is delivered by its
 * switch or the settings link being seen (`markDelivered`).
 */
const noteDelivered = function noteDelivered(
	core: Core,
	env: Envelope,
	pressed: Control | undefined,
	surface: Control['layer'] = pressed?.layer ?? 'first'
): void {
	if (!showsLockedText(core, env, pressed, surface)) {
		// The surface lacked the pack's locked words, so what it showed was not the notice.
		return;
	}
	const at = core.clock.now();
	if (pressed?.kind === 'objection-switch' && pressed.operation !== undefined) {
		core.routes.add(pressed.operation);
	}
	const notices = core.view?.policy.notices ?? [];
	const linked = new Set(
		notices
			.filter((n) => n.placement === 'persistent-link')
			.map((n) => n.version)
	);
	const settingsLink = new Set(
		notices.filter((n) => n.id === SETTINGS_LINK_NOTICE).map((n) => n.version)
	);
	const shown = env.controls.find((c) => c.kind === 'acknowledge')?.notice;
	let delivered: (notice: string) => boolean;
	if (pressed?.kind === 'notice-at-collection-link') {
		delivered = (notice) => linked.has(notice) && !settingsLink.has(notice);
	} else if (surface === 'first' && pressed?.group !== 'links') {
		delivered = (notice) => notice === shown?.version || !linked.has(notice);
	} else {
		return;
	}
	for (const notice of env.notices.filter(delivered)) {
		core.deliveredNotices[notice] ??= at;
	}
};

/** What a press was made under, for a press that waits before it builds its acts. */
interface PressedView {
	policy: string | undefined;
	templateSet: string | undefined;
	language: string | undefined;
	account: Core['account'];
	resets: number;
	subjectId: string;
}

/** Taken when the press is made: a clear the outbox has seen is from before it. */
const viewAtPress = function viewAtPress(core: Core): PressedView {
	joinSeenClears(core);
	return {
		account: core.account,
		language: core.view?.wording?.language,
		policy: core.view?.hashes.policy,
		resets: core.resets,
		subjectId: core.subjectId,
		templateSet: core.view?.hashes.templateSet,
	};
};

/**
 * The wording the person read and the authority they pressed as (api.md
 * §4.1, §3.4 rule 7), in a session no clear has emptied since (§3.7 rule 7).
 */
const stillViewed = (core: Core, viewed: PressedView): boolean =>
	core.view?.hashes.policy === viewed.policy &&
	core.view?.hashes.templateSet === viewed.templateSet &&
	core.view?.wording?.language === viewed.language &&
	core.account === viewed.account &&
	core.subjectId === viewed.subjectId &&
	core.resets === viewed.resets;

/** What the person sees now under this actor and scope. */
const captureOf = function captureOf(
	core: Core,
	actor: ActorInfo,
	scope: Scope,
	env: Envelope | null = envelopeFor(core, scope)
): SessionCapture | null {
	if (env === null) {
		return null;
	}
	const restrictions = new Set<string>();
	for (const { id } of restrictionsOf(core.mirror)) {
		restrictions.add(id);
		const request = core.events.get(id);
		if (request !== undefined) {
			restrictions.add(request);
		}
	}
	return {
		...viewAtPress(core),
		authority: authorityFor(core, actor, scope),
		envelope: env,
		expected: expectedRevisionFor(core, 'grant'),
		observed: core.envelopeObserved.get(env) ?? currentObserved(core),
		restrictions: [...restrictions],
	};
};

/** The observation a captured view carries, or `null` when it cannot be honoured. */
const observedOfCapture = (core: Core, view: SessionCapture): Observed | null =>
	core.envelopeObserved.get(view.envelope) ??
	(isValidObserved(view.observed) ? view.observed : null);

/**
 * §3.4 rule 3: whether an expansion chosen in `seen` no longer stands. It
 * does not when the session's policy, wording, account or authority moved
 * on since that view, or the mirror holds a restriction covering one of its
 * targets that the view did not show, whatever the switch shows now.
 */
const overtaken = function overtaken(
	core: Core,
	drafts: readonly ActDraft[],
	seen: SessionCapture,
	ctx: Omit<BuildContext, 'gpc'>
): boolean {
	const policy = core.view?.policy;
	if (
		policy === undefined ||
		!stillViewed(core, seen) ||
		seen.authority !== authorityFor(core, ctx.actor, ctx.scope)
	) {
		return true;
	}
	const shown = new Set(seen.restrictions);
	const unseen = (id: string) => {
		const request = core.events.get(id);
		return !shown.has(id) && (request === undefined || !shown.has(request));
	};
	const revision = core.mirror.revisions[ctx.scope];
	return drafts.some((draft) => {
		if (classifyAction(draft.action) !== 'expanding' || draft.step === 2) {
			return false;
		}
		const command: V3WireCommand = {
			action: draft.action,
			actor: ctx.actor,
			expectedRevision: revision,
			idempotencyKey: 'view-check',
			kind: commandKind(draft.action, draft.target, draft.control),
			occurredAt: core.clock.now(),
			requestId: 'view-check',
			scope: ctx.scope,
			target: draft.target,
		};
		addDraftFields(command, draft);
		return localActs(
			command,
			{ observed: currentObserved(core), observedSignals: [] },
			revision
		).some((act) =>
			coveringRestrictions(core.mirror, act, policy).some((r) => unseen(r.id))
		);
	});
};

/**
 * Without account authority a restrictive choice applies and is submitted
 * at device scope; an expanding one can't open a gate (§3.4 rule 7).
 */
const submitWithoutAccount = async function submitWithoutAccount(
	core: Core,
	drafts: readonly ActDraft[],
	ctx: Omit<BuildContext, 'gpc'>,
	committed?: CommittedActEntry[]
): Promise<PressResult> {
	const device = { ...ctx, scope: 'device' as const };
	const restrictive = drafts.filter(
		(d) => classifyAction(d.action) !== 'expanding'
	);
	if (restrictive.length === drafts.length) {
		return {
			acts: await enqueue(core, restrictive, device, committed),
			ok: true,
		};
	}
	await enqueue(core, ctx.explicitNotExpanding ?? restrictive, device);
	return {
		ok: false,
		reason: ctx.actor.type === 'guardian' ? 'needs-guardian' : 'needs-person',
	};
};

/** Whether any view the expansion was chosen in, the press's own included, no longer stands. */
const staleCheck = function staleCheck(
	core: Core,
	expanding: readonly ActDraft[],
	pressedIn: SessionCapture | null,
	ctx: Omit<BuildContext, 'gpc'>
): () => boolean {
	const checks: ViewCheck[] = [
		...(ctx.views ?? []),
		...(pressedIn === null ? [] : [{ capture: pressedIn }]),
	];
	return () => {
		// A signal observed now is queued before anything is built, and may cover the expansion.
		queueSignals(core);
		return checks.some((c) =>
			overtaken(core, c.drafts ?? expanding, c.capture, ctx)
		);
	};
};

/**
 * Whether every draft can be serialized into a valid single-act wire batch
 * without exceeding `V3_SHOWN_MAX_PENDING` or `V3_BATCH_MAX_BYTES`. Pure:
 * never mutates `core.bodies` or consumes `core.uuid()`.
 */
const draftsFitBatch = function draftsFitBatch(
	core: Core,
	drafts: readonly SubmittedDraft[],
	ctx: Omit<BuildContext, 'gpc'>,
	observed: Observed
): boolean {
	if (core.transport === null || drafts.length === 0) {
		return true;
	}
	const gpc = (core.options.readGpc ?? readGpc)();
	for (const draft of drafts) {
		const act = buildAct(core, draft, { ...ctx, gpc, observed }, true);
		if (act.observed.pending.length > V3_SHOWN_MAX_PENDING) {
			return false;
		}
		const { request } = batchRequest(core, [act], act);
		const env = draft.view?.env ?? ctx.env;
		if (
			request.envelopeBody === undefined &&
			env !== null &&
			(needsBody(core, env.hash) || act.observed.pending.length > 0)
		) {
			request.envelopeBody = env;
		}
		if (jsonBytes(request) > V3_BATCH_MAX_BYTES) {
			return false;
		}
	}
	return true;
};

const flushStale = async function flushStale(core: Core): Promise<PressResult> {
	await flush(core).catch(() => undefined);
	return { ok: false, reason: 'stale-view' };
};

const submitImmediate = async function submitImmediate(
	core: Core,
	drafts: readonly SubmittedDraft[],
	notExpanding: readonly SubmittedDraft[],
	ctx: Omit<BuildContext, 'gpc'>,
	observed: Observed,
	refusal: PressFailure | null,
	committed?: CommittedActEntry[]
): Promise<PressResult> {
	if (refusal !== null) {
		if (draftsFitBatch(core, notExpanding, ctx, observed)) {
			await enqueue(core, notExpanding, { ...ctx, observed });
		}
		return { ok: false, reason: refusal };
	}
	if (!draftsFitBatch(core, drafts, ctx, observed)) {
		return flushStale(core);
	}
	return {
		acts: await enqueue(core, drafts, { ...ctx, observed }, committed),
		ok: true,
	};
};

const submitAfterFlush = async function submitAfterFlush(
	core: Core,
	drafts: readonly SubmittedDraft[],
	remaining: readonly SubmittedDraft[],
	ctx: Omit<BuildContext, 'gpc'>,
	observed: Observed,
	viewed: PressedView,
	pressedIn: SessionCapture | null,
	stale: () => boolean,
	expired: () => boolean,
	committed?: CommittedActEntry[]
): Promise<PressResult> {
	const deferImplicit =
		ctx.explicitNotExpanding !== undefined &&
		ctx.explicitNotExpanding.length === 0;
	const earlyDrafts = deferImplicit
		? []
		: drafts.filter((d) => classifyAction(d.action) !== 'expanding');
	const deferredDrafts = deferImplicit ? drafts : remaining;
	if (!draftsFitBatch(core, earlyDrafts, ctx, observed)) {
		return flushStale(core);
	}
	// The restrictive part goes now, under the view and account pressed (§3.4 rule 2); only the expansion waits.
	const early = await enqueue(
		core,
		earlyDrafts,
		{ ...ctx, observed },
		committed
	);
	// The expansion keeps the revision it was chosen at, so the server sees what was recorded since (§3.4 rule 1).
	const last = early.at(-1);
	const expected =
		ctx.expectedRevision ??
		(last === undefined ? pressedIn?.expected : `pending:${last.requestId}`);
	await flush(core).catch(() => undefined);
	if (ageHeld(core)) {
		// setAge() while this press waited: nothing expanding is built under the old age's view.
		return refuseForAge(core, remaining, { ...ctx, observed }, committed);
	}
	if (!stillViewed(core, viewed) || stale()) {
		// A refresh, another language or account, or a restriction recorded while this press waited.
		return { ok: false, reason: 'stale-view' };
	}
	if (expired()) {
		return { ok: false, reason: 'step-expired' };
	}
	const nextCtx = { ...ctx, expectedRevision: expected };
	if (!draftsFitBatch(core, deferredDrafts, nextCtx, observed)) {
		return { ok: false, reason: 'stale-view' };
	}
	return {
		acts: [
			...early,
			...(await enqueue(
				core,
				deferredDrafts,
				{ ...nextCtx, observed },
				committed
			)),
		],
		ok: true,
	};
};

const submitRefusal = (
	expanding: boolean,
	stale: () => boolean,
	expired: () => boolean
): PressFailure | null => {
	if (!expanding) {
		return null;
	}
	if (stale()) {
		return 'stale-view';
	}
	return expired() ? 'step-expired' : null;
};

const submit = async function submit(
	core: Core,
	drafts: readonly SubmittedDraft[],
	ctx: Omit<BuildContext, 'gpc'>
): Promise<PressResult> {
	if (core.view === null) {
		return { ok: false, reason: 'policy-pending' };
	}
	joinSeenClears(core);
	// Capture the view's observation once before any enqueue or flush; it is
	// never recomputed afterwards.
	const observed = observedFor(core, ctx);
	const expanding = drafts.some(
		(d) => classifyAction(d.action) === 'expanding'
	);
	const notExpanding = () =>
		drafts.filter((d) => classifyAction(d.action) !== 'expanding');
	const refusedNotExpanding = () => ctx.explicitNotExpanding ?? notExpanding();
	const observer =
		ctx.choiceMeta === undefined
			? undefined
			: core.options.onChoiceStart?.(ctx.choiceMeta.controlKind);
	const submitCtx =
		observer === undefined
			? { ...ctx, observed }
			: { ...ctx, choiceObserver: observer, observed };
	const committed: CommittedActEntry[] = [];
	let result: PressResult;
	if (ageHeld(core)) {
		result = await refuseForAge(core, drafts, submitCtx, committed);
	} else if (ctx.scope === 'known-person' && core.identityToken === null) {
		result = await submitWithoutAccount(core, drafts, submitCtx, committed);
	} else {
		const viewed = viewAtPress(core);
		const remaining = drafts.filter(
			(d) => classifyAction(d.action) === 'expanding'
		);
		// The press is a view too: what it expands is checked again after every wait.
		const pressedIn = captureOf(core, ctx.actor, ctx.scope, ctx.env);
		const stale = staleCheck(core, remaining, pressedIn, ctx);
		const waits =
			expanding && core.transport !== null && openActs(core).length > 0;
		const expired = () =>
			(ctx.expiresAt !== undefined && core.clock.nowMs() > ctx.expiresAt) ||
			ctx.stepOnePending?.() === false;
		const preRefusal = submitRefusal(expanding, stale, expired);
		result =
			!waits || preRefusal !== null
				? await submitImmediate(
						core,
						drafts,
						preRefusal === null ? notExpanding() : refusedNotExpanding(),
						submitCtx,
						observed,
						preRefusal,
						committed
					)
				: await submitAfterFlush(
						core,
						drafts,
						remaining,
						submitCtx,
						observed,
						viewed,
						pressedIn,
						stale,
						expired,
						committed
					);
	}
	if (result.ok && !isDisposed(core) && ctx.choiceMeta !== undefined) {
		notifyChoiceCommitted(core, committed, ctx, ctx.choiceMeta, observer);
	}
	return result;
};

/**
 * While the view is for another age cell (§3.3), only restrictive acts are
 * accepted, built with the context the session holds (§3.4 rule 2); the
 * press is refused with `policy-pending` if it asked for anything else.
 */
const refuseForAge = async function refuseForAge(
	core: Core,
	drafts: readonly SubmittedDraft[],
	ctx: Omit<BuildContext, 'gpc'>,
	committed?: CommittedActEntry[]
): Promise<PressResult> {
	const restrictive = drafts.filter(
		(d) => classifyAction(d.action) === 'restrictive'
	);
	const scoped = {
		...ctx,
		scope:
			ctx.scope === 'known-person' && core.identityToken === null
				? ('device' as const)
				: ctx.scope,
	};
	if (restrictive.length === drafts.length) {
		return {
			acts: await enqueue(core, restrictive, scoped, committed),
			ok: true,
		};
	}
	const explicit = (ctx.explicitNotExpanding ?? restrictive).filter(
		(d) => classifyAction(d.action) === 'restrictive'
	);
	await enqueue(core, explicit, scoped);
	return { ok: false, reason: 'policy-pending' };
};

const actDurableLocally = (core: Core, act: QueuedAct): boolean =>
	core.store !== null &&
	!core.outbox.detached &&
	!core.outbox
		.unsaved()
		.some((u) => u.command.idempotencyKey === act.command.idempotencyKey);

const actSurvived = (core: Core, act: QueuedAct): boolean =>
	actDurableLocally(core, act) || core.resulting.has(act.command.requestId);

const notifyRevocationIfDurable = function notifyRevocationIfDurable(
	core: Core,
	restrictiveBuilt: readonly QueuedAct[]
): void {
	const flushing =
		core.transport !== null && core.options.autoFlush !== false
			? core.flushing
			: null;
	if (restrictiveBuilt.every((act) => actDurableLocally(core, act))) {
		core.options.onRevocation?.(flushing);
		return;
	}
	if (flushing === null) {
		diagnostic(core, 'revocation-not-durable', {
			idempotencyKeys: restrictiveBuilt.map(
				(act) => act.command.idempotencyKey
			),
		});
		return;
	}
	// Storage did not keep the refusal; reload only if the server accepts it.
	void (async () => {
		try {
			await flushing;
		} catch {
			// Flush failures leave the refusal unconfirmed below.
		}
		if (isDisposed(core)) {
			return;
		}
		if (restrictiveBuilt.every((act) => actSurvived(core, act))) {
			core.options.onRevocation?.(null);
			return;
		}
		const alreadyRejected = restrictiveBuilt.some(
			(act) =>
				core.outbox
					.all()
					.find((a) => a.command.idempotencyKey === act.command.idempotencyKey)
					?.status === 'rejected'
		);
		if (!alreadyRejected) {
			diagnostic(core, 'revocation-not-durable', {
				idempotencyKeys: restrictiveBuilt.map(
					(act) => act.command.idempotencyKey
				),
			});
		}
	})();
};

const recomputeEnqueued = function recomputeEnqueued(
	core: Core,
	built: readonly QueuedAct[],
	choiceObserver: ChoiceCommitObserver | undefined
): void {
	const onWillNotify = choiceObserver?.onWillNotify;
	if (onWillNotify === undefined) {
		recompute(core);
		return;
	}
	try {
		recompute(core, {
			beforeNotify: () => {
				const allEffective = built.every(
					(act) => core.localEffective.get(act.command.idempotencyKey) ?? false
				);
				onWillNotify(allEffective);
			},
		});
	} finally {
		choiceObserver?.onDidNotify?.();
	}
};

const enqueue = async function enqueue(
	core: Core,
	drafts: readonly SubmittedDraft[],
	ctx: Omit<BuildContext, 'gpc'>,
	committed?: CommittedActEntry[]
): Promise<PressedAct[]> {
	if (drafts.length === 0) {
		return [];
	}
	const hasRestrictive = drafts.some(
		(draft) => classifyAction(draft.action) === 'restrictive'
	);
	queueSignals(core);
	const openBefore = hasRestrictive
		? new Set(
				[...core.gates.entries()]
					.filter(
						([key, entry]) => key !== 'purpose:necessary' && entry.open === true
					)
					.map(([key]) => key)
			)
		: null;
	const gpc = (core.options.readGpc ?? readGpc)();
	// Another age's envelope is not offered (§3.3): an act may name it, but nothing in it was delivered.
	if (ctx.env && !ageHeld(core)) {
		noteDelivered(core, ctx.env, ctx.pressed, ctx.surface);
		for (const draft of drafts) {
			if (draft.action === 'object' || draft.action === 'lift') {
				const control = findControl(ctx.env, draft.control);
				if (control?.kind === 'objection-switch' && control !== ctx.pressed) {
					noteDelivered(core, ctx.env, control, ctx.surface);
				}
			}
		}
	}
	const built: QueuedAct[] = [];
	const appends: Promise<void>[] = [];
	for (const draft of drafts) {
		const act = buildAct(core, draft, { ...ctx, gpc });
		// The body is stored with the act, so no tab sees the act without it.
		appends.push(
			core.outbox.append(act, () => persistBodies(core, [act.envelopeHash]))
		);
		built.push(act);
	}
	recomputeEnqueued(
		core,
		built,
		committed === undefined ? undefined : ctx.choiceObserver
	);
	const revoked =
		openBefore !== null &&
		[...openBefore].some((key) => core.gates.get(key)?.open !== true);
	const hosted = core.transport !== null;
	const pressed = built.map((act) => {
		const locallyEffective =
			core.localEffective.get(act.command.idempotencyKey) ?? false;
		committed?.push({ command: act.command, locallyEffective });
		const localReason = locallyEffective
			? undefined
			: core.localReasons.get(act.command.idempotencyKey);
		const entry: PressedAct = {
			action: act.command.action,
			effective: hosted ? ('pending' as const) : locallyEffective,
			requestId: act.command.requestId,
		};
		if (localReason !== undefined) {
			entry.localReason = localReason;
		}
		return entry;
	});
	// The press resolves once its acts are queued in storage (or kept in memory if it is full).
	await whileWaiting(core, async () => {
		await Promise.all(appends);
		await core.outbox.idle();
	});
	autoFlush(core);
	const restrictiveBuilt = built.filter(isRestrictive);
	if (revoked && !isDisposed(core) && restrictiveBuilt.length > 0) {
		notifyRevocationIfDurable(core, restrictiveBuilt);
	}
	return pressed;
};

/**
 * Runs `work` as a caller waiting on writes: without timers, a failed clear
 * commit that holds them is retried now, and again on each failure while
 * someone waits, until it is stored or the page gives IndexedDB up (§3.7
 * rules 6–7).
 */
const whileWaiting = async function whileWaiting(
	core: Core,
	work: () => Promise<void>
): Promise<void> {
	core.waiters += 1;
	try {
		resumeClear(core);
		await work();
	} finally {
		core.waiters -= 1;
	}
};

const flushQuietly = async function flushQuietly(core: Core): Promise<void> {
	try {
		await flush(core);
	} catch (error) {
		diagnostic(core, 'flush-failed', error);
	}
};

const autoFlush = function autoFlush(core: Core): void {
	if (core.transport !== null && core.options.autoFlush !== false) {
		// Sending is fire-and-forget after a press; failures retry with backoff.
		flushQuietly(core);
	}
};

// ---------------------------------------------------------------------------
// Sending

// Not stopped by `dispose()`: a press made just before it is still delivered. Start-up's own send stops.
const flush = async function flush(core: Core): Promise<void> {
	if (core.transport === null) {
		return;
	}
	await whileWaiting(core, () => flushInOrder(core));
};

const flushInOrder = async function flushInOrder(core: Core): Promise<void> {
	// One batch in flight (§3.7 rule 2): every flush runs after the one before it.
	const previous = core.flushing;
	const run = (async () => {
		try {
			await previous;
		} catch {
			// The earlier flush reported its own failure.
		}
		// Acts this page queued are stored before anything is sent.
		await core.outbox.idle();
		// Without Web Locks a tab with nothing to send or hand back leaves the lease to the tabs that have.
		if (core.outbox.layout !== 'tab' || hasWork(core)) {
			let lost = false;
			const sent = await core.lock.run(async (fence) => {
				lost = !(await sendAll(core, fence));
			});
			// Blocked, or the lease lapsed mid-request: its acts are left `sent` for the next holder, this tab included.
			if (!sent || lost) {
				retryWhenFree(core);
			}
		}
		await shareAhead(core);
		await core.outbox.idle();
	})();
	core.flushing = run;
	try {
		await run;
	} finally {
		if (core.flushing === run) {
			core.flushing = null;
		}
	}
};

/** Another tab holds the sender lease: try again once it lapses. */
const retryWhenFree = function retryWhenFree(core: Core): void {
	const setTimer = timerOf(core);
	if (setTimer !== null) {
		// A holder usually releases long before its lease lapses; acts only this session may send must not starve.
		const ms = Math.min(
			LEASE_POLL_MS,
			Math.max(0, core.lock.retryAt() - core.clock.wallMs()) + 1
		);
		setTimer(() => {
			// A holder that left may have left acts `sent`.
			if (hasWork(core)) {
				flushQuietly(core);
			}
		}, ms);
	}
};

/**
 * Without Web Locks, whether this tab needs the lease (read only: which
 * tabs' heartbeats are stale now): acts it may send, or what it holds apart
 * from storage to hand back (`recordAgain`).
 */
const hasWork = function hasWork(core: Core): boolean {
	core.outbox.reload();
	joinSeenClears(core);
	return (
		core.unrecorded.size > 0 ||
		core.superseded.size > 0 ||
		answersBehind(core) ||
		actsOf(core).some((a) => isOpen(a) && sendable(core, a))
	);
};

/**
 * Once storage takes this tab's writes again, a state it holds alone
 * (answers storage never took) is read again and stored for every tab: the
 * answers themselves are never shared, a state read after them is (§2.3,
 * §3.7 rule 6). Refusals only they answered leave storage in that write.
 */
const shareAhead = async function shareAhead(core: Core): Promise<void> {
	const ahead = () =>
		core.transport !== null &&
		core.store !== null &&
		core.localAhead &&
		!core.outbox.detached &&
		core.statePending === 0;
	if (!ahead()) {
		return;
	}
	// This flush may have written nothing: whether storage takes writes now is learnt from one.
	if (!core.outbox.writable) {
		await transact(core, () => undefined);
	}
	if (!ahead() || !core.outbox.writable) {
		return;
	}
	try {
		await fetchState(
			core,
			core.identityToken === null ? 'device' : 'known-person'
		);
	} catch (error) {
		diagnostic(core, 'state-failed', error);
	}
	recompute(core);
};

/** Sends again after `ms`: acts wait on backoff, or a write this flush needed failed. */
const flushLater = function flushLater(core: Core, ms: number): void {
	timerOf(core)?.(() => autoFlush(core), ms);
};

/** Open acts this session mirrors and may ever send (without IndexedDB, only its own), or answers storage lacks. */
const watched = (core: Core): boolean =>
	core.unrecorded.size > 0 ||
	core.superseded.size > 0 ||
	answersBehind(core) ||
	viewActs(core).some(
		(a) =>
			isOpen(a) &&
			mirrorable(core, a) &&
			(core.outbox.layout === 'shared' ||
				core.outbox.adopts ||
				core.outbox.claimable(a))
	);

/**
 * While acts this session mirrors are open, looks again once a tab that
 * holds them could have gone (its heartbeat or lease stale): a tab that
 * closed or crashed before sending leaves them to the others.
 */
const watchOpenActs = function watchOpenActs(core: Core): void {
	const setTimer = timerOf(core);
	if (
		core.watching ||
		setTimer === null ||
		core.transport === null ||
		core.options.autoFlush === false ||
		!watched(core)
	) {
		return;
	}
	core.watching = true;
	setTimer(() => {
		core.watching = false;
		core.outbox.reload();
		joinSeenClears(core);
		if (watched(core)) {
			flushAndWatch(core);
		}
	}, TAB_STALE_MS + 1);
};

/** Sends, then looks again while acts stay open: the tab holding them may not be stale yet. */
const flushAndWatch = async function flushAndWatch(core: Core): Promise<void> {
	await flushQuietly(core);
	watchOpenActs(core);
};

const sdkName = (core: Core): string =>
	core.options.sdk ??
	`@inth/sdk@${sdkVersion}+${ENGINE_VERSION.split('+')[1] ?? 'e1'}`;

const needsBody = (core: Core, hash: string): boolean =>
	!core.sentBodies.has(hash) && bodyOf(core, hash) !== undefined;

/**
 * The batch wrapper (§3.6): fields every command in it was built with.
 * The identity token joins from memory (§3.7 rule 3), only for acts of this
 * session's account or of none.
 */
const batchRequest = function batchRequest(
	core: Core,
	batch: readonly QueuedAct[],
	first: QueuedAct
): { request: V3CommandBatch; bodyHash: string | undefined } {
	const bodyHash = batch
		.map((a) => a.envelopeHash)
		.find((h): h is string => h !== null && needsBody(core, h));
	const request: V3CommandBatch = {
		commands: batch.map((a) => a.command),
		observedSignals: [...first.observedSignals],
		property: first.property,
		sdk: sdkName(core),
		shown: {
			age: first.shown.age,
			artifact: first.shown.artifact,
			language: first.shown.language,
			pending: [...first.observed.pending],
			policy: first.shown.policy,
			revisions: {
				device: first.observed.revisions.device,
				'known-person': first.observed.revisions['known-person'],
			},
			territory: first.shown.territory,
		},
		subjectId: first.subjectId,
	};
	if (core.identityToken && sendAs(core, first) !== null) {
		request.identityToken = core.identityToken;
	}
	if (first.experiment !== undefined) {
		request.experiment = {
			arm: first.experiment.arm,
			id: first.experiment.id,
		};
	}
	if (bodyHash !== undefined) {
		request.envelopeBody = bodyOf(core, bodyHash);
	}
	return { bodyHash, request };
};

/** Never retried; a restrictive act stays applied in the mirror (§3.6 rule 4). */
const rejectAct = function rejectAct(
	core: Core,
	tx: OutboxTx,
	act: QueuedAct,
	code: string
): void {
	tx.update(act.command.idempotencyKey, { code, status: 'rejected' });
	diagnostic(core, 'act-rejected', {
		code,
		idempotencyKey: act.command.idempotencyKey,
	});
};

/**
 * Envelope hashes this response asks a body for that still have a retry.
 * The retry is spent once per hash per response, so every act of that hash
 * goes back with its key and digest (§3.6 rule 3).
 */
const bodyRetryHashes = function bodyRetryHashes(
	core: Core,
	batch: readonly QueuedAct[],
	response: V3CommandsResponse,
	bodyRetries: Map<string, number>
): Set<string> {
	const hashes = new Set<string>();
	for (const result of response.results) {
		const hash = batch.find(
			(a) => a.command.idempotencyKey === result.idempotencyKey
		)?.envelopeHash;
		if (
			result.status === 'refused' &&
			result.code === 'envelope_required' &&
			hash !== null &&
			hash !== undefined &&
			bodyOf(core, hash) !== undefined &&
			(bodyRetries.get(hash) ?? 0) < MAX_BODY_RETRIES
		) {
			hashes.add(hash);
		}
	}
	for (const hash of hashes) {
		bodyRetries.set(hash, (bodyRetries.get(hash) ?? 0) + 1);
	}
	return hashes;
};

/** Keeps step 1's resulting revision for the step 2 that follows (§10.12). */
const rememberStepOne = function rememberStepOne(
	core: Core,
	act: QueuedAct,
	resultingRevision: string
): void {
	const { command } = act;
	// A late answer never brings back a step 1 that was cancelled.
	if (
		command.action !== 'lift' ||
		command.step !== 1 ||
		core.cancelledLifts.has(command.requestId)
	) {
		return;
	}
	const key = liftKey(command.right ?? '', command.scope);
	// Step 1 another tab pressed: this sender keeps its memory for the record.
	const memory = core.lifts.get(key) ?? {
		actor: command.actor.type,
		at: act.createdAt,
		authority: authorityFor(core, command.actor, command.scope),
		observed: act.observed,
		requestId: command.requestId,
		scope: command.scope,
	};
	if (memory.requestId === command.requestId) {
		memory.resultingRevision = resultingRevision;
		core.lifts.set(key, memory);
	}
};

/** A decision's identity: operation, and activity with its purpose for a separate one (D23). */
const decisionIds = (command: V3WireCommand): string[] =>
	command.decisions && command.decisions.length > 0
		? command.decisions.map(
				(d) =>
					`decision|${d.operation}|${d.activity ?? ''}|${d.activity === undefined ? '' : d.purpose}|${command.scope}`
			)
		: [
				`decision|${targetKey(command.target) ?? command.target}|||${command.scope}`,
			];

/** What a refused restrictive act restricts, one key per restriction. */
const restrictionKeys = function restrictionKeys(
	command: V3WireCommand
): string[] {
	switch (command.action) {
		case 'refuse':
		case 'withdraw':
			return decisionIds(command);
		case 'object':
			return [`object|${command.target}|${command.scope}`];
		case 'opt-out':
		case 'limit':
		case 'signal':
			return [`right|${command.target}|${command.scope}`];
		default:
			return [];
	}
};

/**
 * What an effective act decides for good: a consent decision answers the
 * same decision in its scope; an objection is answered only by a lift or
 * objection of that target, and a right only by an opt-out, limit, signal
 * or completed lift of that right (step 1 of a two-step lift lifts nothing).
 */
const answeredKeys = function answeredKeys(command: V3WireCommand): string[] {
	switch (command.action) {
		case 'grant':
		case 'refuse':
		case 'withdraw':
			return decisionIds(command);
		case 'object':
			return [`object|${command.target}|${command.scope}`];
		case 'opt-out':
		case 'limit':
		case 'signal':
			return [`right|${command.target}|${command.scope}`];
		case 'lift':
			if (!command.target.startsWith('right:')) {
				return [`object|${command.target}|${command.scope}`];
			}
			return command.step === 1
				? []
				: [`right|${command.target}|${command.scope}`];
		default:
			return [];
	}
};

/** Keys of a known-person act name its account: one account's answer never answers another's restriction. */
const ofAccount = (act: QueuedAct, keys: string[]): string[] =>
	act.command.scope === 'known-person'
		? keys.map((k) => `${k}|${act.account ?? ''}`)
		: keys;

/** What the answers stored with copies of a rejected act hold (§3.6 rule 4). */
const storedAnswers = (...copies: (QueuedAct | undefined)[]): string[] => [
	...new Set(
		copies.flatMap((act) =>
			Array.isArray(act?.answered)
				? act.answered.filter((k): k is string => typeof k === 'string')
				: []
		)
	),
];

/**
 * Whether answers stored with a refused restrictive act, with those this
 * tab learnt of (`memory`), answer every restriction it carries.
 */
const answeredAll = (core: Core, act: QueuedAct, memory: boolean): boolean => {
	if (act.status !== 'rejected' || !isRestrictive(act)) {
		return false;
	}
	const keys = ofAccount(act, restrictionKeys(act.command));
	const known = new Set([
		...storedAnswers(act),
		...(memory ? (core.answered.get(act.command.idempotencyKey) ?? []) : []),
	]);
	return keys.length > 0 && keys.every((k) => known.has(k));
};

/**
 * A refused restrictive act stays applied (§3.6 rule 4) until later
 * acknowledged, effective acts answer every restriction it carried: from
 * then on the server's state holds those later choices, and the refused act
 * no longer overrides them. Read over the acts as this tab holds them,
 * with the settlement's own answers (`settled`): a refusal or
 * acknowledgement storage did not take counts too. Answers pruned since
 * count through the keys stored with the refused act's copies and those
 * this tab learnt of (`core.answered`, which this records); `answered`
 * gives the keys to store now for one not yet superseded, from
 * acknowledgements this write stores. `apart` holds the superseded ones
 * only answers storage never took answered (§3.7 rule 6).
 */
const supersededRejections = function supersededRejections(
	core: Core,
	tx: OutboxTx,
	settled: ReadonlyMap<string, QueuedAct>
): {
	superseded: string[];
	apart: Set<string>;
	answered: Map<string, string[]>;
} {
	for (const key of core.answered.keys()) {
		const held = tx.find(key);
		if (held === undefined) {
			core.answered.delete(key);
		}
	}
	const all = withUnrecorded(core, tx.acts())
		.map((a) => settled.get(a.command.idempotencyKey) ?? a)
		.filter((a) => belongs(core, a));
	const superseded: string[] = [];
	const apart = new Set<string>();
	const answered = new Map<string, string[]>();
	for (const [index, rejected] of all.entries()) {
		if (rejected.status !== 'rejected' || !isRestrictive(rejected)) {
			continue;
		}
		const later = all
			.slice(index + 1)
			.filter((a) => a.status === 'acknowledged' && a.effective === true);
		const key = rejected.command.idempotencyKey;
		const stored = storedAnswers(rejected, tx.find(key));
		const answers = new Set(
			later.flatMap((a) => ofAccount(a, answeredKeys(a.command)))
		);
		const remembered = core.answered.get(key) ?? [];
		const keys = ofAccount(rejected, restrictionKeys(rejected.command));
		const heard = keys.filter(
			(k) => stored.includes(k) || remembered.includes(k) || answers.has(k)
		);
		if (heard.length > remembered.length) {
			core.answered.set(key, heard);
		}
		const durable = new Set(
			later
				.filter(
					(a) =>
						inStorage(tx, a) && !core.unrecorded.has(a.command.idempotencyKey)
				)
				.flatMap((a) => ofAccount(a, answeredKeys(a.command)))
		);
		if (keys.length > 0 && heard.length === keys.length) {
			superseded.push(key);
			if (!keys.every((k) => stored.includes(k) || durable.has(k))) {
				apart.add(key);
			}
			continue;
		}
		const store = keys.filter((k) => stored.includes(k) || durable.has(k));
		if (store.length > stored.length) {
			answered.set(key, store);
		}
	}
	return { answered, apart, superseded };
};

/**
 * Drops superseded refusals inside a settlement; this tab neither applies
 * nor sends them from then on (`superseded`). One only this tab held goes
 * at once. One storage holds leaves it in this write when the answer is
 * shared (kept apart if that write fails); when the answer is this tab's
 * alone (or one only such answers superseded, `apart`) it stays there,
 * applied for other tabs, until storage holds a state read after that
 * answer (`mayUnstore`).
 */
const dropSupersededRejections = function dropSupersededRejections(
	core: Core,
	tx: OutboxTx,
	keys: readonly string[],
	alone: boolean,
	apart: ReadonlySet<string>
): void {
	for (const key of keys) {
		const kind: Supersession =
			(alone || apart.has(key)) && !core.outbox.detached ? 'alone' : 'shared';
		const act = tx.find(key);
		if (act === undefined || !inStorage(tx, act)) {
			tx.remove(key);
			continue;
		}
		if (kind === 'alone') {
			core.unrecorded.delete(key);
			core.superseded.set(key, kind);
			continue;
		}
		unstore(core, tx, key);
		tx.afterAbort(() => {
			core.unrecorded.delete(key);
			core.superseded.set(key, kind);
		});
	}
};

/** A batch on the wire, with what storage held when it went out. */
interface InFlight {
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

/** Whether this session was cleared since the batch went out. */
const clearedSince = (core: Core, sent: InFlight): boolean =>
	core.clearGen !== sent.clearGen || core.resets !== sent.resets;

/** What starting a batch's request came to. */
type Posted =
	| { kind: 'sent'; response: Promise<V3CommandsResponse> }
	/** A clear ran first: nothing was sent. */
	| { kind: 'dropped' }
	/** The lease is no longer this tab's: nothing was sent. */
	| { kind: 'lost' }
	/** Marking the batch `sent` was not stored (storage full): nothing was sent. */
	| { kind: 'unstored' }
	/** The authority holds a newer clear generation than the batch: nothing was sent. */
	| { kind: 'cleared'; gen: number };

/** Stores a settlement's stream generation; other tabs of this account read known-person state again (it is not shared). */
const storeGen = function storeGen(
	core: Core,
	tx: OutboxTx,
	batch: readonly QueuedAct[],
	response: V3CommandsResponse,
	gen: number
): void {
	tx.setGen(ownStream(core), gen);
	if (settlesPerson(batch, response)) {
		tx.setPersonGen(ownStream(core), gen);
	}
};

/** Whether a response acknowledged a known-person act of the batch. */
const settlesPerson = (
	batch: readonly QueuedAct[],
	response: V3CommandsResponse
): boolean =>
	response.results.some(
		(r) =>
			r.status !== 'refused' &&
			batch.some(
				(a) =>
					a.command.idempotencyKey === r.idempotencyKey &&
					a.command.scope === 'known-person'
			)
	);

/**
 * Settles a batch from its response, inside a transaction. Nothing is
 * changed unless this tab still holds the sender lock and no clear ran
 * since the batch went out; otherwise the response is dropped and the next
 * sender replays the acts. Each act's result is kept. The response state is
 * committed only if no other settlement, state commit or clear of this
 * stream happened since (the stream generation is the one captured): then
 * it is the newest state, its device part goes to every tab and its
 * known-person part only to this session if the identity it was sent with
 * is still current. Otherwise the acknowledged acts stay applied over the
 * older state and a fresh `/state` is asked for. The record is written
 * before the acts leave the outbox, so another tab never drops their
 * overlay over an older state.
 *
 * Whether the answer is every tab's is decided from what storage holds
 * now (§3.7 rule 6): it is when storage holds every act of the batch, and
 * then only once this write is stored. Otherwise it goes to this tab's
 * mirror alone and is never stored for other tabs: acts only this tab
 * held are settled against its own state, and acts storage holds keep
 * their stored copy, to be sent again by a sender that can store the
 * answer, while this tab applies its answer to them (`unrecorded`). A
 * page that gave IndexedDB up, whose storage still works, stores the
 * answer in the record, above the generation storage holds (§2.3 case 2,
 * rule 8).
 * Returns whether it settled.
 */
const countStaleRefusals = function countStaleRefusals(
	batch: readonly QueuedAct[],
	response: V3CommandsResponse
): {
	readonly staleRefused: number;
	readonly staleRefusedNonRestrictive: number;
} {
	let staleRefused = 0;
	let staleRefusedNonRestrictive = 0;
	for (const result of response.results) {
		if (result.status !== 'refused' || result.code !== 'stale-view') {
			continue;
		}
		const act = batch.find(
			(a) => a.command.idempotencyKey === result.idempotencyKey
		);
		if (act === undefined) {
			continue;
		}
		staleRefused += 1;
		if (!isRestrictive(act)) {
			staleRefusedNonRestrictive += 1;
		}
	}
	return { staleRefused, staleRefusedNonRestrictive };
};

const settleBatch = function settleBatch(
	core: Core,
	tx: OutboxTx,
	fence: Fence,
	sent: InFlight,
	response: V3CommandsResponse,
	bodyRetries: Map<string, number>
): {
	readonly settled: boolean;
	readonly staleRefused: number;
	readonly staleRefusedNonRestrictive: number;
} {
	const stored = readRecord(core);
	syncStored(core, tx.clearGen, stored);
	if (
		!fence.held() ||
		tx.clearGen > sent.clearGen ||
		clearedSince(core, sent)
	) {
		diagnostic(core, 'response-dropped');
		return {
			settled: false,
			staleRefused: 0,
			staleRefusedNonRestrictive: 0,
		};
	}
	const { batch } = sent;
	if (sent.bodyHash !== undefined) {
		core.sentBodies.add(sent.bodyHash);
	}
	const retryHashes = bodyRetryHashes(core, batch, response, bodyRetries);
	for (const hash of retryHashes) {
		core.sentBodies.delete(hash);
	}
	const { staleRefused, staleRefusedNonRestrictive } = countStaleRefusals(
		batch,
		response
	);
	const current = currentGen(core, tx, stored);
	const { detached } = core.outbox;
	// An answer only this tab holds takes no generation of its own: one above storage's would hide the next
	// commit another tab stores under that same number. A page without IndexedDB stores its generation, so
	// it takes one as other tabs do.
	const alone =
		detached || batch.some((a) => tx.unsaved(a.command.idempotencyKey));
	const shared = !alone;
	const gen = alone && !detached ? current : nextGen(core, current);
	const fresh = current === sent.gen && core.localGen === sent.localGen;
	const before = { personGen: core.personGen, stateGen: core.stateGen };
	if (shared) {
		storeGen(core, tx, batch, response, gen);
		if (settlesPerson(batch, response)) {
			// Not stored after all: the answer is this tab's alone, and the next stored state moves the person generation.
			tx.afterAbort(() => {
				core.personAhead = true;
			});
		}
	}
	settleResults(core, tx, batch, response, retryHashes, { alone, fresh, gen });
	if (fresh) {
		if (shared) {
			shareCommit(core, tx, current, sent.base);
		}
		commitState(core, response.state, gen, sent.identity);
		core.stateConfirmed = true;
		core.awaiting.delete('device');
		if (sent.identity !== null && sent.identity === core.identityToken) {
			core.awaiting.delete('known-person');
		}
	} else {
		diagnostic(core, 'response-state-stale');
		if (alone) {
			keepUnconfirmed(core, tx, batch);
		}
	}
	if (alone) {
		answeredAlone(core, fresh, sent.base, settlesPerson(batch, response));
	}
	recompute(core, { persist: false });
	prune(
		core,
		tx,
		persistAfter(
			core,
			tx,
			stored,
			aloneCommit(core, gen, before, settlesPerson(batch, response))
		)
	);
	releaseBodies(
		core,
		batch.map((a) => a.envelopeHash)
	);
	return { settled: true, staleRefused, staleRefusedNonRestrictive };
};

/**
 * A response's results, inside its settlement. When the answer is this
 * tab's alone, acts storage holds are answered apart from storage
 * (`unrecorded`); when it is shared and its write fails, so is the batch.
 */
const settleResults = function settleResults(
	core: Core,
	tx: OutboxTx,
	batch: readonly QueuedAct[],
	response: V3CommandsResponse,
	retryHashes: ReadonlySet<string>,
	settlement: { alone: boolean; fresh: boolean; gen: number }
): void {
	const { alone, fresh, gen } = settlement;
	const apart = new Map(
		(alone && !core.outbox.detached
			? batch.filter((a) => inStorage(tx, a))
			: []
		).map((a) => [a.command.idempotencyKey, a])
	);
	const into = apartFrom(tx, apart);
	for (const result of response.results) {
		settleResult(core, into, batch, result, retryHashes, gen);
	}
	const answers = new Map(
		batch.flatMap((a) => {
			const key = a.command.idempotencyKey;
			const act = apart.get(key) ?? tx.find(key);
			return act === undefined ? [] : [[key, act] as const];
		})
	);
	const supersession = supersededRejections(core, tx, answers);
	const { answered, superseded } = supersession;
	for (const key of superseded) {
		apart.delete(key);
	}
	// Stored with the acknowledgements this write stores: an answer only this tab holds is in no write
	// another tab reads. A page without IndexedDB keeps its document in memory, so that answer goes there.
	for (const [key, keys] of answered) {
		if (alone && !core.outbox.detached && !tx.unsaved(key)) {
			continue;
		}
		const copy = core.unrecorded.get(key);
		if (copy !== undefined) {
			core.unrecorded.set(key, { ...copy, answered: keys });
		}
		tx.update(key, { answered: keys });
	}
	dropSupersededRejections(core, tx, superseded, alone, supersession.apart);
	// Anything the server didn't answer goes back to the queue, and so do acts answered apart from storage.
	for (const act of batch) {
		const key = act.command.idempotencyKey;
		if (tx.find(key)?.status === 'sent') {
			tx.update(key, { status: 'queued' });
		}
	}
	unrecord(core, [...apart.values()], fresh);
	// Stored: storage holds what this tab knew of the others.
	for (const act of batch) {
		if (!apart.has(act.command.idempotencyKey)) {
			releaseAfter(core, tx, act.command.idempotencyKey, { wrote: true });
		}
	}
	if (!alone) {
		// Not stored after all: the answer is this tab's alone, as if storage had never held the acts.
		const settled = batch
			.map((a) => tx.find(a.command.idempotencyKey))
			.filter((a): a is QueuedAct => a !== undefined);
		tx.afterAbort(() => unrecord(core, settled, fresh));
	}
};

/**
 * After an answer this tab holds alone: answers to requests sent before
 * it are older, and its acknowledgements and state stay its own until a
 * stored state holds them. A page without IndexedDB stores them in the
 * record. One that acknowledged a known-person act (`person`) moves the
 * person generation once a stored state holds it.
 */
const answeredAlone = function answeredAlone(
	core: Core,
	fresh: boolean,
	base: string | null,
	person: boolean
): void {
	core.localGen += 1;
	if (core.outbox.detached) {
		core.localAhead = false;
		return;
	}
	core.personAhead ||= person;
	if (fresh) {
		goAhead(core, base);
	} else {
		core.localAhead = true;
	}
};

/** `tx`, except that changes to the acts in `apart` are made to those copies instead. */
const apartFrom = (tx: OutboxTx, apart: Map<string, QueuedAct>): OutboxTx =>
	apart.size === 0
		? tx
		: {
				...tx,
				update(key, patch) {
					const act = apart.get(key);
					if (act === undefined) {
						tx.update(key, patch);
					} else {
						apart.set(key, { ...act, ...patch });
					}
				},
			};

/**
 * Changes to acts storage holds that storage did not take (`unrecorded`).
 * An acknowledgement carries no generation here: no stored state holds
 * it. One whose answer's state this tab did not take stays applied until
 * a later read (§3.7 rule 6).
 */
const unrecord = function unrecord(
	core: Core,
	acts: readonly QueuedAct[],
	fresh: boolean
): void {
	for (const act of acts) {
		const key = act.command.idempotencyKey;
		const { ackGen: _, ...kept } = act;
		core.unrecorded.set(key, act.status === 'acknowledged' ? kept : act);
		if (!fresh && act.status === 'acknowledged') {
			core.unconfirmed.set(key, act.command.scope);
		}
	}
};

/** Acts of a memory batch acknowledged without their answer's state: kept applied until a later read (§3.7 rule 6). */
const keepUnconfirmed = function keepUnconfirmed(
	core: Core,
	tx: OutboxTx,
	batch: readonly QueuedAct[]
): void {
	for (const act of batch) {
		if (tx.find(act.command.idempotencyKey)?.status === 'acknowledged') {
			core.unconfirmed.set(act.command.idempotencyKey, act.command.scope);
		}
	}
};

const settleResult = function settleResult(
	core: Core,
	tx: OutboxTx,
	batch: readonly QueuedAct[],
	result: V3CommandsResponse['results'][number],
	retryHashes: ReadonlySet<string>,
	gen: number
): void {
	const act = batch.find(
		(a) => a.command.idempotencyKey === result.idempotencyKey
	);
	if (act === undefined) {
		return;
	}
	if (result.status === 'refused') {
		const wantsBody =
			result.code === 'envelope_required' && act.envelopeHash !== null;
		if (wantsBody && retryHashes.has(act.envelopeHash ?? '')) {
			tx.update(act.command.idempotencyKey, { status: 'queued' });
		} else if (
			wantsBody &&
			bodyOf(core, act.envelopeHash ?? '') === undefined &&
			act.attempts < BODY_WAIT_ATTEMPTS
		) {
			// The tab that built it may still hold the body: wait for it, a few times.
			const attempts = act.attempts + 1;
			tx.update(act.command.idempotencyKey, {
				attempts,
				nextAt: core.clock.nowMs() + backoffMs(attempts),
				status: 'queued',
			});
			flushLater(core, backoffMs(attempts));
		} else {
			rejectAct(core, tx, act, result.code);
		}
		return;
	}
	tx.update(act.command.idempotencyKey, {
		ackGen: gen,
		effective: result.effective,
		eventId: result.eventId,
		receipt: result.receipt ?? null,
		resultingRevision: result.resultingRevision,
		status: 'acknowledged',
	});
	core.resulting.set(act.command.requestId, result.resultingRevision);
	core.events.set(result.eventId, act.command.requestId);
	rememberStepOne(core, act, result.resultingRevision);
	if (result.receipt) {
		core.receipts.set(act.command.requestId, result.receipt);
		core.receipts.set(result.eventId, result.receipt);
		core.actReceipts.delete(act.command.idempotencyKey);
		core.actReceipts.set(act.command.idempotencyKey, result.receipt);
	}
};

const requestBytes = (core: Core, batch: readonly QueuedAct[]): number =>
	batch[0] === undefined
		? 0
		: jsonBytes(batchRequest(core, batch, batch[0]).request);

/**
 * Whether this tab built the act in this page (it holds it unsaved, or
 * stored it as its own): a sender without the lease may send it, as a
 * tab whose writes fail sends what it holds (§3.7 rule 6); another tab
 * sending it too is harmless (`api.md` §4.3).
 */
const builtHere = (core: Core, tx: OutboxTx, act: QueuedAct): boolean =>
	tx.unsaved(act.command.idempotencyKey) || core.outbox.own(act);

/**
 * Inside a transaction: the next batch of this session's stream, marked
 * `sent`, with the clear and stream generations it goes out under. An act
 * the server can never accept is rejected so it does not block the acts
 * behind it. A sender without the shared lock sends only acts this tab
 * built.
 */
const takeBatch = function takeBatch(
	core: Core,
	tx: OutboxTx,
	shared: boolean
): InFlight | null {
	for (;;) {
		const { acts: batch, passUntil } = planBatch(
			withUnrecorded(core, tx.acts()),
			core.clock.nowMs(),
			(hash) => needsBody(core, hash),
			{
				alone: (act) => core.alone.has(act.command.idempotencyKey),
				// FIFO per stream (§3.7 rules 2 and 6) over every act of this subject and property, whatever its
				// account: one this sender may not send (another account's, rule 3) waits for a sender that may, and
				// the acts behind it wait too. Without Web Locks the queue is this tab's (its own acts and those it
				// adopted): across tabs order is best effort. Without the lease it is only the acts this tab built.
				queued: (act) =>
					belongs(core, act) &&
					tx.claimable(act) &&
					(shared || builtHere(core, tx, act)),
				requestBytes: (acts) => requestBytes(core, acts),
				// An act left `sent` that this page never requested (its request was deferred, or its sender died
				// before starting it) keeps its place: nothing behind it is first sent before it (rules 2 and 6).
				requested: (act) => core.requested.has(act.command.idempotencyKey),
				sendAs: (act) => sendAs(core, act),
				sendable: (act) => sendable(core, act),
			}
		);
		const [first] = batch;
		if (first === undefined) {
			return null;
		}
		if (
			first.observed.pending.length > V3_SHOWN_MAX_PENDING ||
			requestBytes(core, batch) > V3_BATCH_MAX_BYTES
		) {
			rejectAct(core, tx, first, 'too_large');
			releaseBodies(core, [first.envelopeHash]);
			continue;
		}
		const { request, bodyHash } = batchRequest(core, batch, first);
		for (const act of batch) {
			tx.update(act.command.idempotencyKey, { status: 'sent' });
		}
		const stored = readRecord(core);
		const gen = currentGen(core, tx, stored);
		return {
			base: storedRevisionAt(core, stored, gen),
			batch,
			bodyHash,
			// This session's: ahead of storage's while its own clear is unstored.
			clearGen: core.clearGen,
			gen,
			identity: request.identityToken ?? null,
			localGen: core.localGen,
			passUntil,
			request,
			resets: core.resets,
			unmarked: false,
		};
	}
};

/**
 * When a kept late save answers with `currentArtifact` different from the
 * view's artifact, invalidates any cached manifest and refetches `/init` once
 * per advertised digest while keeping the saved state.
 */
const refreshMovedRelease = async function refreshMovedRelease(
	core: Core,
	currentArtifact: string | undefined,
	refreshedArtifacts: Set<string>
): Promise<void> {
	if (
		currentArtifact === undefined ||
		isDisposed(core) ||
		core.view === null ||
		currentArtifact === core.view.hashes.artifact ||
		refreshedArtifacts.has(currentArtifact)
	) {
		return;
	}
	refreshedArtifacts.add(currentArtifact);
	core.transport?.invalidate?.();
	await refresh(core);
};

const refreshAfterBatch = async function refreshAfterBatch(
	core: Core,
	fence: Fence,
	sent: InFlight,
	response: V3CommandsResponse,
	outcome: {
		readonly staleRefused: number;
		readonly staleRefusedNonRestrictive: number;
	},
	loop: SendErrorLoop,
	refreshedArtifacts: Set<string>
): Promise<void> {
	if (outcome.staleRefusedNonRestrictive > 0) {
		core.staleRejections += outcome.staleRefusedNonRestrictive;
		if (!isDisposed(core)) {
			notify(core);
		}
	}
	await refreshMovedRelease(core, response.currentArtifact, refreshedArtifacts);
	if (
		outcome.staleRefused > 0 &&
		response.currentArtifact === undefined &&
		loop.staleRetries < MAX_STALE_VIEW_RETRIES &&
		!clearedSince(core, sent) &&
		!isDisposed(core) &&
		fence.held()
	) {
		loop.staleRetries += 1;
		core.transport?.invalidate?.();
		await refresh(core);
	}
};

/**
 * Sends this session's due batches one at a time, in queue order (FIFO per
 * stream, §3.7 rule 2). Acts of another subject, property or mode wait for
 * that session: a batch never carries this session's identity token or
 * transport for them. Each step re-checks the sender lock in the same
 * transaction that reads or changes the outbox, and stops once another tab
 * took it. Returns false when it stopped for that reason.
 */
// oxlint-disable-next-line max-statements -- One loop: take a batch, send it, settle or retry it.
const sendAll = async function sendAll(
	core: Core,
	fence: Fence
): Promise<boolean> {
	const { transport } = core;
	if (transport === null || unconfigured(core)) {
		return true;
	}
	const bodyRetries = new Map<string, number>();
	const loop: SendErrorLoop = {
		staleRetries: 0,
		subjectRotations: 0,
		tokenRefreshes: 0,
	};
	const refreshedArtifacts = new Set<string>();
	let first = true;
	for (;;) {
		if (unconfigured(core)) {
			return true;
		}
		const reclaim = first;
		first = false;
		// oxlint-disable-next-line no-await-in-loop -- One batch in flight (§3.7 rule 2).
		const sent = await takeNext(core, fence, reclaim);
		recompute(core, { persist: false });
		if (sent === 'lost') {
			return false;
		}
		if (sent === null) {
			return true;
		}
		if (sent === 'again') {
			continue;
		}
		// oxlint-disable-next-line no-await-in-loop -- One batch in flight (§3.7 rule 2).
		const posted = await (sent.post ?? { kind: 'unstored' as const });
		if (posted.kind === 'lost') {
			return false;
		}
		if (posted.kind === 'dropped' || posted.kind === 'unstored') {
			diagnostic(core, 'send-deferred', posted.kind);
		}
		if (posted.kind === 'dropped') {
			return true;
		}
		if (posted.kind === 'unstored') {
			flushLater(core, backoffMs(1));
			return true;
		}
		if (posted.kind === 'cleared') {
			// Another tab's clear that this tab's storage view does not show yet: its acts go with it.
			diagnostic(core, 'cleared', posted.gen);
			core.outbox.observeClear(posted.gen);
			recompute(core, { persist: false });
			continue;
		}
		let response: V3CommandsResponse;
		try {
			// oxlint-disable-next-line no-await-in-loop -- One batch in flight (§3.7 rule 2).
			response = await posted.response;
		} catch (error) {
			// oxlint-disable-next-line no-await-in-loop -- Each failure is stored and recovered before the next try.
			const next = await handleSendError(core, fence, sent, error, loop);
			if (next === 'continue') {
				continue;
			}
			return next === 'done';
		}
		// oxlint-disable-next-line no-await-in-loop -- One batch in flight (§3.7 rule 2).
		const outcome = await transact(core, (tx) => ({
			held: fence.held(),
			...settleBatch(core, tx, fence, sent, response, bodyRetries),
		}));
		recompute(core, { persist: false });
		if (!outcome.settled) {
			return outcome.held;
		}
		// oxlint-disable-next-line no-await-in-loop -- Wait for the moved release before sending any next batch.
		await refreshAfterBatch(
			core,
			fence,
			sent,
			response,
			outcome,
			loop,
			refreshedArtifacts
		);
	}
};

/**
 * Starts a batch's request right after the transaction that marked it
 * `sent` was stored, still under the store lock: a clear in another tab
 * commits either before (the batch was never taken) or after the request
 * began (§3.7 rule 7). Without Web Locks the request starts inside an
 * IndexedDB transaction that reads the clear generation, and a batch built
 * under an older one is not sent (rule 6). Without IndexedDB this tab
 * sends only acts it built (`claimable`).
 */
const post = function post(
	core: Core,
	fence: Fence,
	sent: InFlight
): Promise<Posted> {
	/** Checked again when the request starts: this tab's view may have moved on since the batch was taken. */
	const startRequest = (): Posted => {
		const { transport } = core;
		if (core.outbox.layout === 'tab') {
			// No store lock: storage as it is now, and the lease still this tab's.
			core.outbox.reload();
			if (!fence.held()) {
				return { kind: 'lost' };
			}
		}
		if (
			transport === null ||
			clearedSince(core, sent) ||
			core.outbox.clearGen() > sent.clearGen
		) {
			return { kind: 'dropped' };
		}
		const stored = new Map(
			core.outbox.all().map((a) => [a.command.idempotencyKey, a.status])
		);
		// Marked `sent`; or, when that mark was not stored, still open as this tab holds it.
		const ready = (status: QueuedAct['status'] | undefined) =>
			status === 'sent' || (sent.unmarked && status === 'queued');
		if (sent.batch.some((a) => !ready(stored.get(a.command.idempotencyKey)))) {
			return { kind: 'unstored' };
		}
		// Waiting for IndexedDB can outlast the backoff of the act this batch passed: that act goes first now.
		if (core.clock.nowMs() >= sent.passUntil) {
			return { kind: 'unstored' };
		}
		// The token joins from memory when the request starts (rule 3): one the session no longer holds never goes.
		if (
			sent.request.identityToken !== undefined &&
			sent.request.identityToken !== core.identityToken
		) {
			return { kind: 'unstored' };
		}
		for (const act of sent.batch) {
			core.requested.add(act.command.idempotencyKey);
		}
		let response: Promise<V3CommandsResponse>;
		try {
			response = transport.commands(sent.request);
		} catch (error) {
			response = Promise.reject(error);
		}
		// oxlint-disable-next-line promise/prefer-await-to-then -- Awaited only once the transaction that started it ends; a fast failure is not unhandled meanwhile.
		response.catch(() => undefined);
		return { kind: 'sent', response };
	};
	if (core.epoch === null) {
		return Promise.resolve(startRequest());
	}
	return core.epoch
		.dispatch((gen): Posted => {
			const cleared = sent.batch.some((a) => (a.clearGen ?? 0) < gen);
			return cleared ? { gen, kind: 'cleared' } : startRequest();
		})
		.catch((): Posted => {
			// IndexedDB failed this time: only acts this tab built may go without it.
			diagnostic(core, 'epoch-failed');
			return sent.batch.every((a) => core.outbox.own(a))
				? startRequest()
				: { kind: 'unstored' };
		});
};

/**
 * One transaction: the next batch, marked `sent`; `'lost'` when this tab
 * no longer holds the sender lock. The first after taking the lock adopts
 * stale tabs' acts (§3.7 rule 6) and replays acts left `sent`. The batch's
 * request starts once that write was tried (`post`). One that queues acts
 * again (`recordAgain`) takes no batch: `'again'` once it is stored, and
 * the queue goes on from there in order (rule 2); if it is not, the batch
 * is taken without them, as this tab holds them.
 */
const takeNext = async function takeNext(
	core: Core,
	fence: Fence,
	reclaim: boolean,
	requeue = true
): Promise<InFlight | null | 'lost' | 'again'> {
	let queuedAgain = false;
	type Taken = InFlight | null | 'lost' | 'again';
	const sent = await transact<Taken>(core, (tx) => {
		syncStored(core, tx.clearGen, readRecord(core));
		if (!fence.held()) {
			return 'lost';
		}
		if (reclaim) {
			// The lease holder takes over the acts of tabs whose heartbeat is stale: every act of this subject
			// and property, so one it may not send still keeps its place ahead of that tab's later acts.
			if (fence.shared) {
				tx.adopt((act) => belongs(core, act));
			}
			// The lock is new to this sender: acts left `sent` belong to a sender that is gone or lost it; they are replayed unchanged.
			for (const act of tx.acts()) {
				const key = act.command.idempotencyKey;
				if (
					act.status === 'sent' &&
					tx.claimable(act) &&
					(fence.shared || builtHere(core, tx, act))
				) {
					tx.update(key, { status: 'queued' });
				}
			}
			const present = new Set(tx.acts().map((a) => a.command.idempotencyKey));
			for (const key of core.requested) {
				if (!present.has(key)) {
					core.requested.delete(key);
				}
			}
			for (const key of core.alone) {
				if (!present.has(key)) {
					core.alone.delete(key);
				}
			}
		}
		// Acts of a gone tab stored in this write go out in their place, from the next transaction.
		if (requeue && (tx.adopting() || recordAgain(core, tx))) {
			tx.afterCommit(() => {
				queuedAgain = true;
			});
			return 'again';
		}
		const batch = takeBatch(core, tx, fence.shared);
		if (batch === null && tx.adopting()) {
			// A gone tab's acts keep their place unsent until a write stores them: the next flush tries again.
			const again = () => flushLater(core, backoffMs(1));
			tx.afterCommit(again);
			tx.afterAbort(again);
		}
		if (batch !== null) {
			const begin = () => {
				batch.post = post(core, fence, batch);
			};
			tx.afterCommit(begin);
			tx.afterAbort(() => {
				// Not marked: the acts go out as this tab holds them, and their answer is settled from what storage
				// holds then (§3.7 rules 2 and 6).
				batch.unmarked = true;
				begin();
			});
		}
		return batch;
	});
	if (sent === 'again' && !queuedAgain) {
		return takeNext(core, fence, reclaim, false);
	}
	return sent;
};

/**
 * Inside a transaction: this tab's changes storage did not take go back to
 * storage (`unrecorded`), and refusals later acts answered leave it where
 * they may (`superseded`, `mayUnstore`). An acknowledged act is queued
 * instead, to be sent again and settled with a state that holds it. This
 * tab keeps applying and scheduling its own copies until storage records
 * them (`recorded`), and keeps them if this write fails. Acts that left
 * storage need nothing more. Once storage reflects this tab's answers,
 * refusals they answered store them (`storeAnswered`), in the same write
 * and after it records them refused: one storage still held open never
 * takes them otherwise. Returns whether it queued an act again.
 */
const recordAgain = function recordAgain(core: Core, tx: OutboxTx): boolean {
	const gone: string[] = [];
	const copies: { copy: QueuedAct; key: string; wrote: boolean }[] = [];
	let queued = false;
	for (const key of core.superseded.keys()) {
		const act = tx.find(key);
		if (act === undefined || tx.unsaved(key)) {
			gone.push(key);
		} else {
			unstore(core, tx, key);
		}
	}
	for (const [key, copy] of core.unrecorded) {
		if (core.superseded.has(key)) {
			continue;
		}
		const act = tx.find(key);
		if (act === undefined || tx.unsaved(key)) {
			gone.push(key);
			continue;
		}
		// Another tab's open act it keeps (its heartbeat is fresh): this write cannot record the copy.
		const wrote =
			tx.claimable(act) && (act.status === 'queued' || act.status === 'sent');
		if (wrote) {
			const patch: Partial<QueuedAct> =
				copy.status === 'acknowledged'
					? { status: 'queued' }
					: {
							attempts: copy.attempts,
							code: copy.code,
							nextAt: copy.nextAt,
							status: copy.status,
						};
			tx.update(key, patch);
			queued ||= patch.status === 'queued';
		}
		copies.push({ copy, key, wrote });
	}
	if (!core.localAhead && core.store !== null && !core.outbox.detached) {
		storeAnswered(core, tx);
	}
	// After `storeAnswered`, which may replace a copy with one that holds its answers.
	for (const { copy, key, wrote } of copies) {
		releaseAfter(core, tx, key, {
			copy: core.unrecorded.get(key) ?? copy,
			wrote,
		});
	}
	for (const key of gone) {
		releaseAfter(core, tx, key, { wrote: false });
	}
	// Storage, reloaded after the failed write, may show such an act gone all the same.
	tx.afterAbort(() => {
		for (const key of gone) {
			if (recorded(core, key, false)) {
				forget(core, key);
			}
		}
	});
	return queued;
};

/** Statuses with which the server refuses a batch whole and would refuse it again unchanged (api.md §3.9, §4.8). */
const TERMINAL_BATCH_STATUSES: ReadonlySet<number> = new Set([
	400, 401, 404, 409, 413, 422,
]);

const MAX_STALE_VIEW_RETRIES = 2;

const isIdentityTokenError = (error: unknown): error is ConsentRequestError =>
	error instanceof ConsentRequestError &&
	error.status === 401 &&
	(error.code === 'identity_token_invalid' ||
		error.code === 'identity_token_required' ||
		error.code === null);

const isStaleViewError = (error: unknown): error is ConsentRequestError =>
	error instanceof ConsentRequestError &&
	error.status === 422 &&
	error.reason === 'stale-view';

const isKnownPersonUnavailableError = (
	error: unknown
): error is ConsentRequestError =>
	error instanceof ConsentRequestError &&
	error.status === 422 &&
	error.reason === 'known-person-not-available';

const isPoliciesUnconfiguredError = (
	error: unknown
): error is ConsentRequestError =>
	error instanceof ConsentRequestError && error.status === 404;

const isSubjectConflictError = (error: unknown): error is ConsentRequestError =>
	error instanceof ConsentRequestError &&
	error.status === 409 &&
	error.code === 'subject_conflict';

const isIdentityConflictError = (
	error: unknown
): error is ConsentRequestError =>
	error instanceof ConsentRequestError &&
	error.status === 409 &&
	error.code === 'identity_conflict';

const isKeyConflictError = (error: unknown): error is ConsentRequestError =>
	error instanceof ConsentRequestError &&
	error.status === 409 &&
	error.code === 'conflict';

/** Errors on `/state` that may succeed on a retry (network, 5xx, 408, 429). */
const isRetryableStateError = (error: unknown): boolean =>
	!(error instanceof ConsentRequestError) ||
	error.status >= 500 ||
	error.status === 408 ||
	error.status === 429;

const rejectsWhole = (error: unknown): error is ConsentRequestError =>
	error instanceof ConsentRequestError &&
	TERMINAL_BATCH_STATUSES.has(error.status);

const markPoliciesUnconfigured = function markPoliciesUnconfigured(
	core: Core,
	route: 'init' | 'state' | 'commands',
	error: ConsentRequestError
): void {
	const first = !unconfigured(core);
	core.phase.send({ type: 'unconfigured' });
	if (first) {
		diagnostic(core, 'policies-not-configured', {
			code: error.code,
			message:
				'This project has no Inth policies enabled (HTTP 404); optional operations stay closed.',
			route,
			status: error.status,
		});
		warnInDevelopment(
			'Inth: this project has no Inth policies enabled (HTTP 404); optional operations stay closed.'
		);
	}
};

const clearIdentityState = function clearIdentityState(core: Core): void {
	core.stateSeq += 1;
	core.identityToken = null;
	core.account = null;
	core.personState = null;
	core.personGen = 0;
	core.personAhead = false;
	core.awaiting.delete('known-person');
	for (const [key, memory] of core.lifts) {
		if (memory.scope === 'known-person') {
			core.lifts.delete(key);
		}
	}
	refreshServer(core);
};

const tryRefreshIdentityToken = async function tryRefreshIdentityToken(
	core: Core,
	failedToken: string | null
): Promise<string | null> {
	const refreshToken = core.options.onIdentityTokenExpired;
	if (
		refreshToken === undefined ||
		failedToken === null ||
		isDisposed(core) ||
		core.identityToken !== failedToken
	) {
		return null;
	}
	let next: string | null | undefined;
	try {
		next = await refreshToken();
	} catch (error) {
		diagnostic(core, 'identity-token-refresh-failed', error);
		return null;
	}
	if (
		isDisposed(core) ||
		core.identityToken !== failedToken ||
		typeof next !== 'string' ||
		next.length === 0
	) {
		return null;
	}
	const nextAccount = accountOf(next);
	if (nextAccount !== core.account && core.personState !== null) {
		core.personState = {
			...emptyV3State(),
			revision: core.personState.revision,
		};
		refreshServer(core);
	}
	core.identityToken = next;
	core.account = nextAccount;
	return next;
};

const failIdentityToken = function failIdentityToken(
	core: Core,
	error: ConsentRequestError
): void {
	clearIdentityState(core);
	diagnostic(core, 'identity-token-invalid', {
		code: error.code,
		status: error.status,
	});
	warnInDevelopment(
		'Inth: identityToken was rejected by the backend (HTTP 401); dropped signed-in state and kept device scope.'
	);
};

const markKnownPersonUnavailable = function markKnownPersonUnavailable(
	core: Core,
	error?: ConsentRequestError
): void {
	core.knownPersonUnavailable = true;
	clearIdentityState(core);
	diagnostic(
		core,
		'known-person-not-available',
		error
			? { code: error.code, reason: error.reason, status: error.status }
			: undefined
	);
	warnInDevelopment(
		'Inth: signed-in (known-person) consent is not available on this backend yet; only device-scope consent is supported.'
	);
};

const reportSubjectConflict = function reportSubjectConflict(
	core: Core,
	previous: string,
	next: string,
	error: ConsentRequestError
): void {
	diagnostic(core, 'subject-conflict', {
		code: error.code,
		previousSubjectId: previous,
		status: error.status,
		subjectId: next,
	});
	warnInDevelopment(
		`Inth: subject ID ${previous} can no longer record consent; minted new subject ID ${next}.`
	);
};

const applyRotatedSubject = function applyRotatedSubject(
	core: Core,
	previous: string,
	next: string,
	error?: ConsentRequestError
): void {
	core.subjectId = next;
	core.minted = false;
	core.rotatedFrom = previous;
	core.server = null;
	core.deviceState = null;
	core.personState = null;
	core.stateConfirmed = true;
	core.awaiting.delete('device');
	core.awaiting.delete('known-person');
	core.stateGen = 0;
	core.personGen = 0;
	core.localGen += 1;
	core.localAhead = false;
	core.personAhead = false;
	core.aheadOf = null;
	core.importRestrictions = [];
	core.legacyDecisions = {};
	core.deliveredNotices = {};
	core.routes.clear();
	core.lifts.clear();
	core.cancelledLifts.clear();
	core.receipts.clear();
	core.actReceipts.clear();
	core.resulting.clear();
	core.events.clear();
	core.retained.clear();
	core.unconfirmed.clear();
	core.unrecorded.clear();
	core.superseded.clear();
	core.answered.clear();
	core.receiptKeys.clear();
	core.record = emptyRecordV4();
	core.record.subject = { subjectId: next };
	const stored = readRecord(core);
	if (stored === null || stored.subject?.subjectId === previous) {
		removeKey(core, core.recordKey, true);
		const v3Key = v3KeyOf(core);
		if (v3Key !== null) {
			removeKey(core, v3Key, true);
		}
	}
	if (error !== undefined) {
		reportSubjectConflict(core, previous, next, error);
	}
};

/**
 * Claims or adopts the replacement subject id for `deadSubject` across tabs.
 * With Web Locks the shared outbox store lock serialises the claim; without
 * Web Locks each tab writes its own outbox document, waits out a contention
 * window, and merges claims with a deterministic winner.
 */
const settleReplacementClaim = async function settleReplacementClaim(
	core: Core,
	deadSubject: string,
	claim: { claimed: boolean; to: string }
): Promise<string> {
	if (
		core.outbox.layout !== 'tab' ||
		!claim.claimed ||
		core.store === null ||
		core.outbox.detached
	) {
		return claim.to;
	}
	await wait(core, SENDER_CONTENTION_MS);
	return transact(core, (tx) => {
		syncStored(core, tx.clearGen, readRecord(core));
		return tx.replacement(deadSubject) ?? claim.to;
	});
};

const rotateDeadSubject = async function rotateDeadSubject(
	core: Core,
	deadSubject: string,
	expectedClearGen: number,
	error: ConsentRequestError
): Promise<string | null> {
	if (core.store === null || core.outbox.detached) {
		if (core.clearGen !== expectedClearGen || core.subjectId !== deadSubject) {
			return null;
		}
		const next = core.uuid();
		applyRotatedSubject(core, deadSubject, next, error);
		return next;
	}
	const claim = await transact(core, (tx) => {
		syncStored(core, tx.clearGen, readRecord(core));
		if (core.clearGen !== expectedClearGen) {
			return null;
		}
		const existing = tx.replacement(deadSubject);
		if (existing !== undefined) {
			return { claimed: false, to: existing };
		}
		if (core.subjectId !== deadSubject) {
			return null;
		}
		return tx.claimReplacement(deadSubject, core.uuid());
	});
	if (claim === null) {
		return null;
	}
	const winner = await settleReplacementClaim(core, deadSubject, claim);
	if (core.clearGen !== expectedClearGen) {
		return null;
	}
	if (core.subjectId === winner) {
		reportSubjectConflict(core, deadSubject, winner, error);
	} else {
		applyRotatedSubject(core, deadSubject, winner, error);
	}
	return winner;
};

const captureBodies = function captureBodies(
	core: Core,
	acts: readonly QueuedAct[]
): Map<string, Envelope> {
	const captured = new Map<string, Envelope>();
	for (const act of acts) {
		if (act.envelopeHash !== null && !captured.has(act.envelopeHash)) {
			const body = bodyOf(core, act.envelopeHash);
			if (body !== undefined) {
				captured.set(act.envelopeHash, body);
			}
		}
	}
	return captured;
};

/**
 * Rebuilds one restrictive act keeping what was shown (shown coordinates,
 * wording, control, envelope hash, view revision, occurredAt, source,
 * observedSignals, experiment) and rebuilding only who and where in the
 * sequence (scope, actor, expectedRevision, observed, keys, digest, subject).
 */
const rebuildRestrictiveAct = function rebuildRestrictiveAct(
	core: Core,
	act: QueuedAct,
	revisions: Readonly<Record<Scope, string>>,
	options: { freshSubject?: boolean; scope?: Scope }
): QueuedAct {
	const scope = options.scope ?? act.command.scope;
	let actor: ActorInfo = act.command.actor;
	if (scope === 'device' && actor.authorization?.kind === 'account') {
		const { authorization: _, ...rest } = actor;
		actor = rest;
	}
	const requestId = core.uuid();
	const idempotencyKey = core.uuid();
	const expectedRevision = options.freshSubject
		? 'root'
		: (core.server?.revision ?? 'root');
	const observed: Observed = {
		pending: [],
		revisions: { ...revisions },
	};
	const command: V3WireCommand = {
		...act.command,
		actor,
		expectedRevision,
		idempotencyKey,
		requestId,
		scope,
	};
	if (act.command.wording !== undefined) {
		command.wording = structuredClone(act.command.wording);
	}
	if (act.command.adapters !== undefined) {
		command.adapters = act.command.adapters.map((record) => ({ ...record }));
	}
	const rebuilt: QueuedAct = {
		account: core.account,
		attempts: 0,
		clearGen: core.clearGen,
		command,
		createdAt: core.clock.nowMs(),
		digest: digest('command', command),
		envelopeHash: act.envelopeHash,
		nextAt: 0,
		observed,
		observedSignals: [...act.observedSignals],
		property: core.property,
		shown: { ...act.shown },
		status: 'queued',
		subjectId: core.subjectId,
		v: 2,
	};
	if (act.experiment !== undefined) {
		rebuilt.experiment = { ...act.experiment };
	}
	if (act.noticeId !== undefined) {
		rebuilt.noticeId = act.noticeId;
	}
	if (core.transport === null) {
		rebuilt.localOnly = true;
	}
	return rebuilt;
};

/**
 * Rebuilds restrictive acts inside an existing outbox transaction so their
 * queueing commits atomically with the rejection of the original acts.
 */
const rebuildRestrictiveActsTx = function rebuildRestrictiveActsTx(
	core: Core,
	tx: OutboxTx,
	acts: readonly QueuedAct[],
	options: {
		bodies?: ReadonlyMap<string, Envelope>;
		freshSubject?: boolean;
		scope?: Scope;
	} = {}
): boolean {
	if (acts.length === 0) {
		return false;
	}
	const revisions = options.freshSubject
		? { device: 'root', 'known-person': 'root' }
		: confirmedRevisions(core);
	for (const act of acts) {
		const rebuilt = rebuildRestrictiveAct(core, act, revisions, options);
		const body =
			rebuilt.envelopeHash === null
				? undefined
				: options.bodies?.get(rebuilt.envelopeHash);
		if (rebuilt.envelopeHash !== null && body !== undefined) {
			core.bodies.set(rebuilt.envelopeHash, body);
		}
		tx.append(rebuilt, () => {
			if (rebuilt.envelopeHash !== null && body !== undefined) {
				core.bodies.set(rebuilt.envelopeHash, body);
			}
			persistBodies(core, [rebuilt.envelopeHash]);
		});
	}
	return true;
};

/**
 * Rebuilds restrictive acts from a rejected batch for the target scope or
 * freshly minted subject while preserving each act's original shown view and
 * wording, and appends them to the outbox with fresh keys.
 */
const rebuildRestrictiveActs = async function rebuildRestrictiveActs(
	core: Core,
	acts: readonly QueuedAct[],
	options: {
		bodies?: ReadonlyMap<string, Envelope>;
		freshSubject?: boolean;
		scope?: Scope;
	} = {}
): Promise<void> {
	if (acts.length === 0) {
		return;
	}
	const appends: Promise<void>[] = [];
	const revisions = options.freshSubject
		? { device: 'root', 'known-person': 'root' }
		: confirmedRevisions(core);
	for (const act of acts) {
		const rebuilt = rebuildRestrictiveAct(core, act, revisions, options);
		const body =
			rebuilt.envelopeHash === null
				? undefined
				: options.bodies?.get(rebuilt.envelopeHash);
		if (rebuilt.envelopeHash !== null && body !== undefined) {
			core.bodies.set(rebuilt.envelopeHash, body);
		}
		appends.push(
			core.outbox.append(rebuilt, () => {
				if (rebuilt.envelopeHash !== null && body !== undefined) {
					core.bodies.set(rebuilt.envelopeHash, body);
				}
				persistBodies(core, [rebuilt.envelopeHash]);
			})
		);
	}
	recompute(core);
	await Promise.all(appends);
	await core.outbox.idle();
};

const settleFailedBatchTx = function settleFailedBatchTx(
	core: Core,
	tx: OutboxTx,
	sent: InFlight
): void {
	const waiting = sent.batch
		.filter((a) => inStorage(tx, a))
		.map((a) => tx.find(a.command.idempotencyKey))
		.filter((a): a is QueuedAct => a !== undefined);
	tx.afterAbort(() => unrecord(core, waiting, true));
	for (const act of sent.batch) {
		releaseAfter(core, tx, act.command.idempotencyKey, { wrote: true });
	}
};

const rejectWholeWithoutSplit = function rejectWholeWithoutSplit(
	core: Core,
	tx: OutboxTx,
	sent: InFlight,
	code: string
): void {
	for (const act of sent.batch) {
		const key = act.command.idempotencyKey;
		rejectAct(core, tx, act, code);
		core.alone.delete(key);
	}
	releaseBodies(
		core,
		sent.batch.map((a) => a.envelopeHash)
	);
};

interface SendErrorLoop {
	staleRetries: number;
	subjectRotations: number;
	tokenRefreshes: number;
}

const handleStaleViewBatch = async function handleStaleViewBatch(
	core: Core,
	fence: Fence,
	sent: InFlight,
	error: ConsentRequestError,
	loop: SendErrorLoop
): Promise<'continue' | 'done' | 'lost'> {
	let staleShown: QueuedActView | null = null;
	let rejectedNonRestrictive = 0;
	const held = await transact(core, (tx) => {
		staleShown = null;
		rejectedNonRestrictive = 0;
		syncStored(core, tx.clearGen, readRecord(core));
		const stillHeld = fence.held();
		if (stillHeld && !clearedSince(core, sent)) {
			diagnostic(core, 'batch-stale-view', {
				code: error.code,
				idempotencyKeys: sent.batch.map((a) => a.command.idempotencyKey),
				reason: error.reason,
				status: error.status,
			});
			for (const act of sent.batch) {
				const key = act.command.idempotencyKey;
				rejectAct(core, tx, act, 'stale-view');
				core.alone.delete(key);
				if (!isRestrictive(act)) {
					rejectedNonRestrictive += 1;
				}
			}
			releaseBodies(
				core,
				sent.batch.map((a) => a.envelopeHash)
			);
			settleFailedBatchTx(core, tx, sent);
			staleShown = sent.batch[0]?.shown ?? null;
		}
		return stillHeld;
	});
	recompute(core, { persist: false });
	if (!held) {
		return 'lost';
	}
	if (staleShown === null || isDisposed(core)) {
		if (rejectedNonRestrictive > 0) {
			core.staleRejections += rejectedNonRestrictive;
			if (!isDisposed(core)) {
				notify(core);
			}
		}
		return 'done';
	}
	core.transport?.invalidate?.();
	await refresh(core);
	const refreshed =
		core.view !== null &&
		!unconfigured(core) &&
		(core.view.hashes.artifact !== (staleShown as QueuedActView).artifact ||
			core.view.hashes.policy !== (staleShown as QueuedActView).policy);
	let next: 'continue' | 'done' = 'done';
	if (
		refreshed &&
		loop.staleRetries < MAX_STALE_VIEW_RETRIES &&
		!clearedSince(core, sent) &&
		!isDisposed(core) &&
		fence.held()
	) {
		loop.staleRetries += 1;
		next = 'continue';
	}
	if (rejectedNonRestrictive > 0) {
		core.staleRejections += rejectedNonRestrictive;
		if (!isDisposed(core)) {
			notify(core);
		}
	}
	return next;
};

const handleSubjectConflictBatch = async function handleSubjectConflictBatch(
	core: Core,
	fence: Fence,
	sent: InFlight,
	error: ConsentRequestError,
	loop: SendErrorLoop
): Promise<'continue' | 'done' | 'lost'> {
	const deadSubject = sent.batch[0]?.subjectId ?? core.subjectId;
	let restrictive: QueuedAct[] = [];
	let restrictiveBodies = new Map<string, Envelope>();
	let applied = false;
	let claim: { claimed: boolean; to: string } | null = null;
	const held = await transact(core, (tx) => {
		syncStored(core, tx.clearGen, readRecord(core));
		const stillHeld = fence.held();
		if (stillHeld && !clearedSince(core, sent)) {
			applied = true;
			restrictive = sent.batch.filter(isRestrictive);
			const batchKeys = new Set(
				sent.batch.map((a) => a.command.idempotencyKey)
			);
			const extraBodies: (string | null)[] = [];
			for (const act of tx.acts()) {
				const key = act.command.idempotencyKey;
				if (
					batchKeys.has(key) ||
					!isOpen(act) ||
					!tx.claimable(act) ||
					act.subjectId !== deadSubject ||
					act.property !== core.property ||
					(act.clearGen ?? 0) < core.clearGen ||
					(act.localOnly === true) !== (core.transport === null)
				) {
					continue;
				}
				rejectAct(core, tx, act, 'subject_conflict');
				core.alone.delete(key);
				extraBodies.push(act.envelopeHash);
				if (isRestrictive(act)) {
					restrictive.push(act);
				}
			}
			restrictiveBodies = captureBodies(core, restrictive);
			rejectWholeWithoutSplit(core, tx, sent, 'subject_conflict');
			if (extraBodies.length > 0) {
				releaseBodies(core, extraBodies);
			}
			settleFailedBatchTx(core, tx, sent);
			claim = tx.claimReplacement(deadSubject, core.uuid());
		}
		return stillHeld;
	});
	if (!held) {
		return 'lost';
	}
	if (applied && claim !== null) {
		const winner = await settleReplacementClaim(core, deadSubject, claim);
		if (clearedSince(core, sent)) {
			return 'done';
		}
		if (core.subjectId === winner) {
			reportSubjectConflict(core, deadSubject, winner, error);
		} else {
			applyRotatedSubject(core, deadSubject, winner, error);
		}
		recompute(core);
		if (
			loop.subjectRotations < 1 &&
			restrictive.length > 0 &&
			!isDisposed(core) &&
			fence.held()
		) {
			loop.subjectRotations += 1;
			await rebuildRestrictiveActs(core, restrictive, {
				bodies: restrictiveBodies,
				freshSubject: true,
			});
			return 'continue';
		}
	}
	return 'done';
};

/**
 * Rejects the account-scoped acts that cannot be sent once the account is
 * unavailable, requeuing device-scope acts from `sent.batch` and appending
 * device-scope replacements for restrictive known-person acts (both in
 * `sent.batch` and queued behind it for `clearedAccount`) in the same outbox
 * transaction so rejection and replacement commit together.
 */
const settleAccountUnavailableBatch = function settleAccountUnavailableBatch(
	core: Core,
	tx: OutboxTx,
	sent: InFlight,
	code: string,
	sweepAccount: { active: boolean; account: string | null }
): {
	rebuilt: boolean;
	requeued: boolean;
} {
	let requeued = false;
	const restrictive: QueuedAct[] = [];
	const batchKeys = new Set(sent.batch.map((a) => a.command.idempotencyKey));
	const extraBodies: (string | null)[] = [];
	for (const act of sent.batch) {
		const key = act.command.idempotencyKey;
		if (act.command.scope === 'device' && sent.identity !== null) {
			tx.update(key, { status: 'queued' });
			requeued = true;
		} else {
			rejectAct(core, tx, act, code);
			core.alone.delete(key);
			if (act.command.scope === 'known-person' && isRestrictive(act)) {
				restrictive.push(act);
			}
		}
	}
	if (sweepAccount.active) {
		for (const act of tx.acts()) {
			const key = act.command.idempotencyKey;
			if (
				batchKeys.has(key) ||
				!isOpen(act) ||
				!tx.claimable(act) ||
				act.command.scope !== 'known-person' ||
				(act.account ?? null) !== sweepAccount.account ||
				!belongs(core, act)
			) {
				continue;
			}
			rejectAct(core, tx, act, code);
			core.alone.delete(key);
			extraBodies.push(act.envelopeHash);
			if (isRestrictive(act)) {
				restrictive.push(act);
			}
		}
	}
	const bodies = captureBodies(core, restrictive);
	const rebuilt =
		restrictive.length > 0 && !isDisposed(core)
			? rebuildRestrictiveActsTx(core, tx, restrictive, {
					bodies,
					scope: 'device',
				})
			: false;
	if (!requeued) {
		releaseBodies(
			core,
			sent.batch.map((a) => a.envelopeHash)
		);
	}
	if (extraBodies.length > 0) {
		releaseBodies(core, extraBodies);
	}
	settleFailedBatchTx(core, tx, sent);
	return { rebuilt, requeued };
};

const finishAccountUnavailableBatch = function finishAccountUnavailableBatch(
	core: Core,
	held: boolean,
	outcome: {
		rebuilt: boolean;
		requeued: boolean;
	}
): 'continue' | 'done' | 'lost' {
	if (!held) {
		recompute(core, { persist: false });
		return 'lost';
	}
	recompute(core, { persist: outcome.rebuilt });
	return outcome.requeued || outcome.rebuilt ? 'continue' : 'done';
};

const handleKnownPersonBatch = async function handleKnownPersonBatch(
	core: Core,
	fence: Fence,
	sent: InFlight,
	error: ConsentRequestError
): Promise<'continue' | 'done' | 'lost'> {
	let outcome: {
		rebuilt: boolean;
		requeued: boolean;
	} = {
		rebuilt: false,
		requeued: false,
	};
	const held = await transact(core, (tx) => {
		outcome = { rebuilt: false, requeued: false };
		syncStored(core, tx.clearGen, readRecord(core));
		const stillHeld = fence.held();
		if (stillHeld && !clearedSince(core, sent)) {
			const clearedAccount = core.account;
			markKnownPersonUnavailable(core, error);
			outcome = settleAccountUnavailableBatch(
				core,
				tx,
				sent,
				'known-person-not-available',
				{ account: clearedAccount, active: true }
			);
		}
		return stillHeld;
	});
	return finishAccountUnavailableBatch(core, held, outcome);
};

const handleIdentityTokenBatch = async function handleIdentityTokenBatch(
	core: Core,
	fence: Fence,
	sent: InFlight,
	error: ConsentRequestError,
	loop: SendErrorLoop
): Promise<'continue' | 'done' | 'lost'> {
	if (
		sent.identity !== null &&
		loop.tokenRefreshes < 1 &&
		!clearedSince(core, sent) &&
		!isDisposed(core) &&
		fence.held()
	) {
		const fresh = await tryRefreshIdentityToken(core, sent.identity);
		if (fresh !== null && !isDisposed(core)) {
			loop.tokenRefreshes += 1;
			const held = await transact(core, (tx) => {
				syncStored(core, tx.clearGen, readRecord(core));
				const stillHeld = fence.held();
				if (stillHeld && !clearedSince(core, sent)) {
					for (const act of sent.batch) {
						tx.update(act.command.idempotencyKey, { status: 'queued' });
					}
					settleFailedBatchTx(core, tx, sent);
				}
				return stillHeld;
			});
			recompute(core, { persist: false });
			return held ? 'continue' : 'lost';
		}
	}

	let outcome: {
		rebuilt: boolean;
		requeued: boolean;
	} = {
		rebuilt: false,
		requeued: false,
	};
	const held = await transact(core, (tx) => {
		outcome = { rebuilt: false, requeued: false };
		syncStored(core, tx.clearGen, readRecord(core));
		const stillHeld = fence.held();
		if (stillHeld && !clearedSince(core, sent)) {
			const clearedIdentity =
				sent.identity !== null && sent.identity === core.identityToken;
			const clearedAccount = clearedIdentity ? core.account : null;
			if (clearedIdentity) {
				failIdentityToken(core, error);
			}
			outcome = settleAccountUnavailableBatch(
				core,
				tx,
				sent,
				error.code ?? 'identity_token_invalid',
				{ account: clearedAccount, active: clearedIdentity }
			);
		}
		return stillHeld;
	});
	return finishAccountUnavailableBatch(core, held, outcome);
};

const handleSendError = async function handleSendError(
	core: Core,
	fence: Fence,
	sent: InFlight,
	error: unknown,
	loop: SendErrorLoop
): Promise<'continue' | 'done' | 'lost'> {
	if (isStaleViewError(error)) {
		return handleStaleViewBatch(core, fence, sent, error, loop);
	}
	if (isIdentityTokenError(error)) {
		return handleIdentityTokenBatch(core, fence, sent, error, loop);
	}
	if (isPoliciesUnconfiguredError(error)) {
		const held = await transact(core, (tx) => {
			syncStored(core, tx.clearGen, readRecord(core));
			const stillHeld = fence.held();
			if (stillHeld && !clearedSince(core, sent)) {
				markPoliciesUnconfigured(core, 'commands', error);
				rejectWholeWithoutSplit(core, tx, sent, error.code ?? 'not_found');
				settleFailedBatchTx(core, tx, sent);
			}
			return stillHeld;
		});
		recompute(core);
		return held ? 'done' : 'lost';
	}
	if (isKnownPersonUnavailableError(error)) {
		return handleKnownPersonBatch(core, fence, sent, error);
	}
	if (isSubjectConflictError(error)) {
		return handleSubjectConflictBatch(core, fence, sent, error, loop);
	}
	if (isIdentityConflictError(error)) {
		const held = await transact(core, (tx) => {
			syncStored(core, tx.clearGen, readRecord(core));
			const stillHeld = fence.held();
			if (stillHeld && !clearedSince(core, sent)) {
				diagnostic(core, 'identity-conflict', {
					code: error.code,
					idempotencyKeys: sent.batch.map((a) => a.command.idempotencyKey),
					status: error.status,
				});
				warnInDevelopment(
					'Inth: this person was erased and can no longer record consent.'
				);
				rejectWholeWithoutSplit(core, tx, sent, 'identity_conflict');
				settleFailedBatchTx(core, tx, sent);
			}
			return stillHeld;
		});
		recompute(core, { persist: false });
		return held ? 'done' : 'lost';
	}
	const held = await transact(core, (tx) =>
		failBatch(core, tx, fence, sent, error)
	);
	recompute(core, { persist: false });
	if (held && isKeyConflictError(error) && sent.batch.length === 1) {
		await fetchState(
			core,
			core.identityToken === null ? 'device' : 'known-person'
		);
		recompute(core);
	}
	if (!held) {
		return 'lost';
	}
	return rejectsWhole(error) ? 'continue' : 'done';
};

/**
 * Inside a transaction: a batch the server refused whole is never sent
 * again unchanged. A single act is rejected; a restrictive one stays
 * applied (§3.6 rule 4). An envelope body over the limit rejects the acts
 * of that envelope, and the rest go again without it. Otherwise each act
 * goes again alone, so one the server cannot take holds up no other.
 */
const rejectBatch = function rejectBatch(
	core: Core,
	tx: OutboxTx,
	sent: InFlight,
	error: ConsentRequestError
): void {
	const code = error.reason ?? error.code ?? `http_${error.status}`;
	const detail: {
		code: string;
		idempotencyKeys: string[];
		reason?: string;
		status: number;
	} = {
		code: error.code ?? `http_${error.status}`,
		idempotencyKeys: sent.batch.map((a) => a.command.idempotencyKey),
		status: error.status,
	};
	if (error.reason !== null) {
		detail.reason = error.reason;
	}
	diagnostic(core, 'batch-rejected', detail);
	const body =
		sent.bodyHash === undefined ? undefined : bodyOf(core, sent.bodyHash);
	const oversized =
		error.reason === 'envelope-body-too-large' ||
		(body !== undefined && jsonBytes(body) > V3_ENVELOPE_BODY_MAX_BYTES);
	for (const act of sent.batch) {
		const key = act.command.idempotencyKey;
		if (
			sent.batch.length === 1 ||
			(oversized && act.envelopeHash === sent.bodyHash)
		) {
			rejectAct(core, tx, act, code);
			core.alone.delete(key);
			continue;
		}
		if (!oversized) {
			core.alone.add(key);
		}
		tx.update(key, { status: 'queued' });
	}
	releaseBodies(
		core,
		sent.batch.map((a) => a.envelopeHash)
	);
};

/**
 * Inside a transaction: a batch whose request failed waits on backoff, or
 * is settled at once when the server refused it whole. Returns whether the
 * lock is still held.
 */
const failBatch = function failBatch(
	core: Core,
	tx: OutboxTx,
	fence: Fence,
	sent: InFlight,
	error: unknown
): boolean {
	syncStored(core, tx.clearGen, readRecord(core));
	const held = fence.held();
	if (held && !clearedSince(core, sent)) {
		if (rejectsWhole(error)) {
			rejectBatch(core, tx, sent, error);
		} else {
			retryLater(core, tx, sent.batch, error);
		}
		settleFailedBatchTx(core, tx, sent);
	}
	return held;
};

const retryLater = function retryLater(
	core: Core,
	tx: OutboxTx,
	batch: readonly QueuedAct[],
	error: unknown
): void {
	diagnostic(core, 'send-failed', error);
	const now = core.clock.nowMs();
	let soonest = Number.POSITIVE_INFINITY;
	for (const act of batch) {
		const attempts = act.attempts + 1;
		if (
			!isRestrictive(act) &&
			now - act.createdAt > EXPANDING_RETRY_WINDOW_MS
		) {
			tx.update(act.command.idempotencyKey, {
				attempts,
				status: 'undelivered',
			});
			diagnostic(core, 'act-undelivered', {
				idempotencyKey: act.command.idempotencyKey,
				reason: error instanceof Error ? error.message : String(error),
			});
			releaseBodies(core, [act.envelopeHash]);
			continue;
		}
		const nextAt = now + backoffMs(attempts);
		soonest = Math.min(soonest, nextAt);
		tx.update(act.command.idempotencyKey, {
			attempts,
			nextAt,
			status: 'queued',
		});
	}
	const setTimer = timerOf(core);
	if (setTimer !== null && Number.isFinite(soonest)) {
		setTimer(() => autoFlush(core), soonest - now);
	}
};

// ---------------------------------------------------------------------------
// Presses

const findControl = function findControl(
	env: Envelope,
	id: string
): Control | undefined {
	return env.controls.find((c) => c.id === id);
};

const rightOf = function rightOf(
	core: Core,
	control: Control,
	options: PressOptions
): string | undefined {
	const rights = control.rights ?? [];
	return options.right !== undefined && rights.includes(options.right)
		? options.right
		: rights[0];
};

/**
 * The revision step 2 expects: step 1's resulting revision (§10.12). While
 * step 1 is the latest act still unacknowledged it is `pending:<requestId>`;
 * when other acts were queued after it, the session flushes first so the
 * server's answer names it.
 */
const stepTwoRevision = async function stepTwoRevision(
	core: Core,
	memory: LiftMemory
): Promise<string | undefined> {
	const stepOneOpen = () =>
		openActs(core).some(
			(a) => a.command.requestId === memory.requestId && a.command.step === 1
		);
	if (stepOneOpen()) {
		if (openActs(core).at(-1)?.command.requestId === memory.requestId) {
			return `pending:${memory.requestId}`;
		}
		if (core.transport !== null) {
			await flushQuietly(core);
		}
	}
	const known =
		memory.resultingRevision ?? core.resulting.get(memory.requestId);
	if (known !== undefined) {
		return known;
	}
	// Without a backend acts stay local; the mirror reads step 1's revision.
	return stepOneOpen()
		? core.mirror.pendingLifts.find((p) => p.requestId === memory.requestId)
				?.resultingRevision
		: undefined;
};

const liftKey = (right: string, scope: Scope): string => `${right}|${scope}`;

/** {@link liftRefusalOf} with the signal this session reads. */
const liftRefusalNow = (
	core: Core,
	policy: Pick<ResolvedPolicy, 'signals'>,
	right: string
): LiftRefusal | undefined =>
	liftRefusalOf({ gpc: (core.options.readGpc ?? readGpc)(), policy }, right);

/**
 * Step 1 of this right and scope: the session's memory, or a pending lift
 * the mirror holds (from the server or the outbox) after a reload.
 */
const stepOneOf = function stepOneOf(
	core: Core,
	right: string,
	scope: Scope
): LiftMemory | undefined {
	const key = liftKey(right, scope);
	const memory = core.lifts.get(key);
	if (
		memory !== undefined &&
		!core.cancelledLifts.has(memory.requestId) &&
		core.mirror.pendingLifts.some((p) => p.requestId === memory.requestId)
	) {
		return memory;
	}
	// Step 1 was completed or cancelled (here or in another tab): start over.
	core.lifts.delete(key);
	const pending = core.mirror.pendingLifts.find(
		(p) =>
			p.right === right &&
			p.scope === scope &&
			!core.cancelledLifts.has(p.requestId)
	);
	if (pending === undefined) {
		return undefined;
	}
	const queued = viewActs(core).find(
		(a) =>
			a.command.requestId === pending.requestId &&
			a.command.action === 'lift' &&
			a.command.step === 1
	);
	return {
		actor: pending.actor,
		at: Date.parse(pending.at),
		authority: pending.authority,
		observed: queued?.observed ?? {
			pending: [...pending.observedPending],
			revisions: confirmedRevisions(core),
		},
		requestId: pending.requestId,
		resultingRevision: core.resulting.get(pending.requestId),
		scope,
	};
};

/** The authority an act of this actor carries, as the mirror reads it (`kind:ref`). */
const authorityFor = function authorityFor(
	core: Core,
	actor: ActorInfo,
	scope: Scope
): string | null {
	if (actor.authorization !== undefined) {
		return `${actor.authorization.kind}:${actor.authorization.ref}`;
	}
	return scope === 'known-person' && core.identityToken !== null
		? `account:${IDENTITY_TOKEN_REF}`
		: null;
};

/** When a step 1 stops accepting its step 2, on the session clock. */
const liftExpiry = (memory: LiftMemory): string =>
	new Date(memory.at + TWO_STEP_WINDOW_MS).toISOString();

/** Step 1s of `scope` still inside their window, as the facade lists them. */
const pendingLiftsOf = function pendingLiftsOf(
	core: Core,
	scope: Scope
): PendingLiftRequest[] {
	const policy = core.view?.policy;
	const env = envelopeFor(core, scope);
	const now = core.clock.nowMs();
	return (policy?.rights ?? []).flatMap((definition) => {
		const memory = stepOneOf(core, definition.id, scope);
		if (memory === undefined || now - memory.at > TWO_STEP_WINDOW_MS) {
			return [];
		}
		const control = env?.controls.find(
			(c) => c.kind === 'right-link' && (c.rights ?? []).includes(definition.id)
		);
		return [
			{
				control: control?.id ?? null,
				expiresAt: liftExpiry(memory),
				requestId: memory.requestId,
				right: definition.id,
				scope,
			},
		];
	});
};

const cancelLift = function cancelLift(core: Core, requestId: string): void {
	const pending = core.mirror.pendingLifts.find(
		(p) => p.requestId === requestId
	);
	let at = pending === undefined ? core.clock.nowMs() : Date.parse(pending.at);
	for (const [key, memory] of core.lifts) {
		if (memory.requestId === requestId) {
			({ at } = memory);
			core.lifts.delete(key);
		}
	}
	core.cancelledLifts.set(requestId, at);
	recompute(core);
};

/** Step 1 of a lift: in two steps when the right asks for it, else the lift itself. */
// oxlint-disable-next-line require-await -- A clear made while the lift is prepared is seen before it is built.
const liftDrafts = async function liftDrafts(
	core: Core,
	control: Control,
	right: string,
	scope: Scope,
	actor: ActorInfo,
	observed: Observed
): Promise<{
	drafts: ActDraft[];
	requestId?: string;
	step?: 1;
	/** Records the step in the session's memory once it was submitted. */
	commit?: (actualObserved?: Observed) => LiftMemory;
}> {
	const definition = core.view?.policy.rights.find((r) => r.id === right);
	if (definition?.twoStepLift !== true) {
		return { drafts: liftRightActs(control, right) };
	}
	const requestId = core.uuid();
	const now = core.clock.nowMs();
	return {
		commit: (actualObserved) => {
			const memory: LiftMemory = {
				actor: actor.type,
				at: now,
				authority: authorityFor(core, actor, scope),
				observed: actualObserved ?? observed,
				requestId,
				scope,
			};
			core.lifts.set(liftKey(right, scope), memory);
			return memory;
		},
		drafts: liftRightActs(control, right, 1),
		requestId,
		step: 1,
	};
};

/**
 * The adapter records the session holds for `scope`, to carry across right and
 * signal transitions. The engine drops a scope's records when its decisions
 * change under a command that carries none. Exercising or lifting a right, or
 * recording a GPC signal, narrows or restores what a right covers without
 * withdrawing unrelated consent; restrictive transitions pass `kinds` so only
 * narrowable records (`iab-tcf`) are carried and non-narrowable records drop.
 */
const heldAdapterRecords = function heldAdapterRecords(
	core: Core,
	scope: Scope,
	kinds?: ReadonlySet<V3AdapterRecord['kind']>
): V3AdapterRecord[] {
	return Object.entries(core.mirror.adapters[scope])
		.filter(
			([kind]) =>
				kinds === undefined || kinds.has(kind as V3AdapterRecord['kind'])
		)
		.map(([kind, record]) => ({
			kind: kind as V3AdapterRecord['kind'],
			nativeInput: record.nativeInput,
			output: record.output,
			version: record.version,
		}));
};

const confirmationOf = (control: Control, memory: LiftMemory) => ({
	control: control.id,
	expiresAt: liftExpiry(memory),
	requestId: memory.requestId,
	step: 2 as const,
});

interface PressContext {
	core: Core;
	actor: ActorInfo;
	policy: ClientPolicy;
	env: Envelope;
	control: Control;
	options: PressOptions;
	base: Omit<BuildContext, 'gpc'>;
}

/** D16: a control offered to one actor, pressed in the other's session. */
const wrongActor = function wrongActor(
	control: Control,
	actor: ActorInfo
): 'needs-guardian' | 'needs-self' | null {
	if (control.actor === 'guardian' && actor.type !== 'guardian') {
		return 'needs-guardian';
	}
	if (control.actor === 'self' && actor.type !== 'subject') {
		return 'needs-self';
	}
	return null;
};

const pressStep = function pressStep(p: PressContext): Promise<PressResult> {
	const wrong = wrongActor(p.control, p.actor);
	if (wrong !== null) {
		return Promise.resolve({ ok: false, reason: wrong });
	}
	return submit(
		p.core,
		consentStepActs(p.policy, p.control, p.options.value ?? true),
		p.base
	);
};

const pressSwitch = function pressSwitch(
	p: PressContext
): Promise<PressResult> {
	const value =
		p.options.value ??
		!(
			p.control.value === true ||
			(p.control.value === 'unanswered' && p.control.preselected === true)
		);
	// A separate step for a guardian (or the person only) grants only in that actor's session.
	const wrong =
		p.control.kind === 'separate-switch' && value
			? wrongActor(p.control, p.actor)
			: null;
	if (wrong !== null) {
		return Promise.resolve({ ok: false, reason: wrong });
	}
	const draft = new Map([[p.control.id, value]]);
	return submit(
		p.core,
		attachAdapters(
			saveActs(p.policy, p.core.mirror, p.env, draft, p.control.id, false),
			p.options.adapters
		),
		p.base
	);
};

/**
 * Chooses the scope for a right opt-out/limit/lift press:
 * - explicit `known-person` facade stays `known-person`;
 * - anonymous sessions and `device`-only rights stay `device`;
 * - signed-in sessions exercise `both`/`known-person` rights at `known-person`
 *   scope so opt-outs follow the account across domains;
 * - signed-in lifts target `known-person` when exercised or pending there, and
 *   fall back to `device` when only the device right/signal is active.
 */
const rightActionScope = function rightActionScope(
	core: Core,
	policy: ResolvedPolicy,
	baseScope: Scope,
	right: string,
	lift: boolean
): Scope {
	if (baseScope === 'known-person') {
		return 'known-person';
	}
	if (core.identityToken === null) {
		return 'device';
	}
	const def = policy.rights.find((r) => r.id === right);
	if (def === undefined || def.scope === 'device') {
		return 'device';
	}
	if (lift) {
		const hasKnownPerson =
			core.mirror.rights.some(
				(r) => r.right === right && r.scope === 'known-person'
			) ||
			core.mirror.pendingLifts.some(
				(pl) => pl.right === right && pl.scope === 'known-person'
			);
		if (hasKnownPerson) {
			return 'known-person';
		}
		const hasDevice =
			core.mirror.rights.some(
				(r) => r.right === right && r.scope === 'device'
			) ||
			core.mirror.signals.some(
				(s) =>
					s.right === right && s.scope === 'device' && s.liftedAt === undefined
			) ||
			core.mirror.pendingLifts.some(
				(pl) => pl.right === right && pl.scope === 'device'
			);
		if (hasDevice) {
			return 'device';
		}
	}
	return 'known-person';
};

const pressRight = async function pressRight(
	p: PressContext
): Promise<PressResult> {
	const right = rightOf(p.core, p.control, p.options);
	if (right === undefined) {
		return { ok: false, reason: 'not-in-envelope' };
	}
	const targetScope = rightActionScope(
		p.core,
		p.policy,
		p.base.scope,
		right,
		p.options.lift === true
	);
	const scopedBase =
		targetScope === p.base.scope
			? p.base
			: {
					...p.base,
					scope: targetScope,
					views: p.base.views?.map((entry) =>
						entry.capture.authority === null &&
						entry.capture.account !== null &&
						entry.capture.account === p.core.account
							? {
									...entry,
									capture: {
										...entry.capture,
										authority: authorityFor(p.core, p.actor, targetScope),
									},
								}
							: entry
					),
				};
	if (p.options.lift !== true) {
		// A restrictive act on the right between the steps cancels step 1.
		p.core.lifts.delete(liftKey(right, targetScope));
		return submit(
			p.core,
			attachAdapters(
				exerciseRightActs(p.policy, p.control, right),
				heldAdapterRecords(p.core, targetScope, NARROWABLE_ADAPTER_KINDS)
			),
			scopedBase
		);
	}
	const refused = liftRefusalNow(p.core, p.policy, right);
	if (refused !== undefined) {
		// Any step 1 of this right goes too: its step 2 would be refused.
		p.core.lifts.delete(liftKey(right, targetScope));
		return { ok: false, reason: refused };
	}
	const waiting = stepOneOf(p.core, right, targetScope);
	if (
		waiting !== undefined &&
		p.core.clock.nowMs() - waiting.at <= TWO_STEP_WINDOW_MS
	) {
		// Only confirm(requestId) takes step 2: pressing the lift again asks for that confirmation again.
		return {
			acts: [],
			confirmationRequired: confirmationOf(p.control, waiting),
			ok: true,
		};
	}
	const viewed = viewAtPress(p.core);
	const observed =
		scopedBase.observed ??
		p.core.envelopeObserved.get(p.env) ??
		currentObserved(p.core);
	const lift = await liftDrafts(
		p.core,
		p.control,
		right,
		targetScope,
		p.actor,
		observed
	);
	joinSeenClears(p.core);
	if (!stillViewed(p.core, viewed)) {
		// A clear, refresh or account change while the lift was prepared.
		return { ok: false, reason: 'stale-view' };
	}
	const result = await submit(
		p.core,
		attachAdapters(lift.drafts, heldAdapterRecords(p.core, targetScope)),
		{
			...scopedBase,
			requestId: lift.requestId,
		}
	);
	if (!result.ok || lift.commit === undefined) {
		return result;
	}
	const queuedStepOne = viewActs(p.core).find(
		(a) =>
			a.command.requestId === lift.requestId &&
			a.command.action === 'lift' &&
			a.command.step === 1
	);
	const memory = lift.commit(queuedStepOne?.observed);
	recompute(p.core);
	return {
		...result,
		confirmationRequired: confirmationOf(p.control, memory),
	};
};

/** Step 2 of the lift `requestId` names, under the authority step 1 had (§3.4 rule 4, api.md §4.6). */
const confirmLift = async function confirmLift(
	core: Core,
	actor: ActorInfo,
	scope: Scope,
	requestId: string,
	options: Pick<PressOptions, 'source' | 'actionAt'>
): Promise<PressResult> {
	const env = envelopeFor(core, scope);
	if (core.view === null || env === null) {
		return { ok: false, reason: 'policy-pending' };
	}
	const pending = pendingLiftsOf(core, scope).find(
		(p) => p.requestId === requestId
	);
	const memory =
		pending === undefined ? undefined : stepOneOf(core, pending.right, scope);
	if (pending === undefined || memory === undefined) {
		return { ok: false, reason: 'step-expired' };
	}
	const refused =
		core.view === null
			? undefined
			: liftRefusalNow(core, core.view.policy, pending.right);
	if (refused !== undefined) {
		return { ok: false, reason: refused };
	}
	if (
		memory.actor !== actor.type ||
		memory.authority !== authorityFor(core, actor, scope)
	) {
		return { ok: false, reason: 'stale-view' };
	}
	const control =
		pending.control === null ? undefined : findControl(env, pending.control);
	if (control === undefined) {
		return { ok: false, reason: 'not-in-envelope' };
	}
	const viewed = viewAtPress(core);
	const expectedRevision = await stepTwoRevision(core, memory);
	joinSeenClears(core);
	if (!stillViewed(core, viewed)) {
		return { ok: false, reason: 'stale-view' };
	}
	if (stepOneOf(core, pending.right, scope)?.requestId !== requestId) {
		// Cancelled, replaced or overtaken while step 2 was prepared.
		return { ok: false, reason: 'step-expired' };
	}
	const result = await submit(
		core,
		attachAdapters(
			liftRightActs(control, pending.right, 2),
			heldAdapterRecords(core, scope)
		),
		{
			actionAt: options.actionAt,
			actor,
			env,
			expectedRevision,
			expiresAt: memory.at + TWO_STEP_WINDOW_MS,
			observed: memory.observed,
			pressed: control,
			requestId,
			scope,
			source: options.source ?? 'custom-ui',
			stepOnePending: () =>
				stepOneOf(core, pending.right, scope)?.requestId === requestId,
		}
	);
	if (result.ok) {
		core.lifts.delete(liftKey(pending.right, scope));
		recompute(core);
	}
	return result;
};

/**
 * A Close or Continue: once core accepted it, the first layer `env` owed
 * is put away for this page load, whatever the act recorded (§4.3), and
 * subscribers hear of it. A refused or failed one changes nothing, nor does
 * one a clear overtook.
 */
const dismissing = async function dismissing(
	core: Core,
	env: Envelope,
	how: 'close' | 'continue',
	result: Promise<PressResult>
): Promise<PressResult> {
	const policy = core.view?.policy.hash;
	const { resets } = core;
	const out = await result;
	// A clear since the press forgot it: the person is asked again.
	if (
		out.ok &&
		policy !== undefined &&
		!isDisposed(core) &&
		core.resets === resets
	) {
		core.dismissed = { firstLayer: env.firstLayer, how, policy };
		notify(core);
	}
	return out;
};

const pressControl = function pressControl(
	p: PressContext
): Promise<PressResult> {
	const { core, policy, env, control } = p;
	switch (control.kind) {
		case 'accept-all':
			return submit(
				core,
				attachAdapters(acceptAllActs(policy, control), p.options.adapters),
				p.base
			);
		case 'reject-all':
			return submit(
				core,
				attachAdapters(
					rejectAllActs(policy, core.mirror, env, control),
					p.options.adapters
				),
				p.base
			);
		case 'objection-switch':
			return submit(
				core,
				objectionActs(control, p.options.value ?? control.value !== true),
				p.base
			);
		case 'consent-step':
			return pressStep(p);
		case 'purpose-switch':
		case 'operation-switch':
		case 'separate-switch':
			return pressSwitch(p);
		case 'right-link':
			return pressRight(p);
		case 'close':
			return dismissing(
				core,
				env,
				'close',
				submit(core, dismissActs(policy, core.mirror, env, 'close'), p.base)
			);
		case 'acknowledge':
			// Names the notice version the first layer showed (§5, §10.4).
			return control.notice === undefined
				? Promise.resolve({ ok: false, reason: 'not-in-envelope' })
				: submit(
						core,
						[
							{
								action: 'acknowledge',
								control: control.id,
								target: `notice:${p.base.scope}` as V3CommandTarget,
							},
						],
						{ ...p.base, notice: { ...control.notice } }
					);
		default:
			if (ageHeld(core)) {
				return Promise.resolve({ ok: false, reason: 'policy-pending' });
			}
			// Links and status lines record delivery only.
			noteDelivered(core, env, control);
			recompute(core);
			return Promise.resolve({ acts: [], ok: true });
	}
};

const pressChoiceMeta = (
	control: Control,
	options: PressOptions,
	clock: SessionClock
): ChoiceCommitMeta => ({
	actionAt: options.actionAt ?? clock.wallMs(),
	controlKind: control.kind,
});

const press = function press(
	core: Core,
	actor: ActorInfo,
	scope: Scope,
	controlId: string,
	options: PressOptions = {}
): Promise<PressResult> {
	const policy = core.view?.policy;
	const current = envelopeFor(core, scope);
	if (policy === undefined || current === null) {
		return Promise.resolve({ ok: false, reason: 'policy-pending' });
	}
	const revision = core.server?.revision ?? 'root';
	if (options.viewRevision !== undefined && options.viewRevision !== revision) {
		return Promise.resolve({ ok: false, reason: 'stale-view' });
	}
	const { view } = options;
	let capturedObserved: Observed | undefined;
	if (view !== undefined) {
		const resolved = observedOfCapture(core, view);
		if (resolved === null) {
			return Promise.resolve({ ok: false, reason: 'stale-view' });
		}
		capturedObserved = resolved;
	}
	const env = view?.envelope ?? current;
	const control = findControl(env, controlId);
	if (control === undefined) {
		return Promise.resolve({ ok: false, reason: 'not-in-envelope' });
	}
	if (control.disabled === true) {
		return Promise.resolve({ ok: false, reason: 'locked' });
	}
	const base: Omit<BuildContext, 'gpc'> = {
		actionAt: options.actionAt,
		actor,
		choiceMeta: pressChoiceMeta(control, options, core.clock),
		env,
		expectedRevision: view?.expected,
		observed: capturedObserved,
		pressed: control,
		scope,
		source: options.source ?? 'custom-ui',
	};
	if (view !== undefined) {
		// Accept-all is checked for what the one the person saw grants.
		base.views = [
			control.kind === 'accept-all'
				? { capture: view, drafts: acceptAllActs(policy, control) }
				: { capture: view },
		];
	}
	return pressControl({ actor, base, control, core, env, options, policy });
};

/**
 * The notice an acknowledgement names (§10.4, §10.12): the requested one,
 * else the one the envelope's acknowledge control names, else the scope's
 * first-layer notice, else its first notice.
 */
const noticeFor = function noticeFor(
	core: Core,
	env: Envelope | null,
	scope: Scope,
	requested: string | undefined
): { id: string; version: string } | undefined {
	const notices =
		core.view?.policy.notices.filter((n) => n.scope === scope) ?? [];
	if (requested !== undefined) {
		const match = notices.find((n) => n.id === requested);
		return match && { id: match.id, version: match.version };
	}
	const control = env?.controls.find((c) => c.kind === 'acknowledge');
	if (control?.notice !== undefined) {
		return { ...control.notice };
	}
	const shown =
		notices.find((n) => n.placement === 'first-layer') ?? notices[0];
	return shown && { id: shown.id, version: shown.version };
};

const markDelivered = function markDelivered(core: Core, target: string): void {
	const policy = core.view?.policy;
	const at = core.clock.now();
	if (target.startsWith('notice:')) {
		core.deliveredNotices[target] ??= at;
	} else if (target.startsWith('operation:')) {
		core.routes.add(target.slice('operation:'.length));
	} else if (policy) {
		for (const n of policy.notices) {
			if (n.id === target) {
				core.deliveredNotices[n.version] ??= at;
			}
		}
	}
	recompute(core);
};

// ---------------------------------------------------------------------------
// Clear

/** Empty by choice, not behind: no `/state` brings back what it cleared. */
const emptyByChoice = function emptyByChoice(core: Core): void {
	core.stateGen = Math.max(
		core.stateGen,
		core.outbox.gen(ownStream(core)),
		core.outbox.clearedGen(ownStream(core))
	);
	core.personGen = Math.max(core.personGen, core.stateGen);
};

/** This tab forgets at once; answers to anything sent before are dropped. */
const startCleared = function startCleared(core: Core, gen: number): void {
	resetSession(core, gen);
	emptyByChoice(core);
};

/**
 * Runs once the new clear generation and the emptied queue are stored
 * (§3.7 rule 7): until then readers still see the old record, and ignore
 * it after.
 */
const clearedStorage = function clearedStorage(core: Core) {
	const v3Key = v3KeyOf(core);
	return (gen: number, latest: number) => {
		if (core.clearGen === latest) {
			core.clearGen = gen;
		}
		// Stream generations start again with the clear (§3.7 rule 7): the state takes the stored one.
		core.stateGen = Math.max(
			core.outbox.gen(ownStream(core)),
			core.outbox.clearedGen(ownStream(core))
		);
		core.personGen = core.stateGen;
		const stored = readRecord(core);
		// Without Web Locks another tab may have stored a record after this clear before this tab got here.
		const later = stored !== null && (stored.clearGen ?? 0) >= gen;
		// A missing record still leaves its cookie to remove.
		if (!later) {
			removeKey(core, core.recordKey, true);
		}
		// What a later record lists, and the receipts of acts built since, are not this clear's to remove.
		const laterSubject = later ? stored.subject?.subjectId : undefined;
		const kept = new Set(
			laterSubject === undefined || stored === null
				? []
				: [...receiptsIn(stored)].map(
						(k) => `${subjectReceipts(core, laterSubject)}${k}`
					)
		);
		for (const act of core.outbox.all()) {
			if ((act.clearGen ?? 0) >= gen) {
				kept.add(
					`${subjectReceipts(core, act.subjectId)}${act.command.idempotencyKey}`
				);
			}
		}
		// Every other receipt of every subject, listed or not (a lagging tab may have dropped one from the record).
		for (const key of keysWith(core, receiptPrefix(core))) {
			if (!kept.has(key)) {
				removeKey(core, key, false);
			}
		}
		if (v3Key !== null && !later) {
			removeKey(core, v3Key, true);
		}
		releaseBodies(core, [
			...core.bodies.keys(),
			...keysWith(core, core.bodiesKey).map((k) =>
				k.slice(core.bodiesKey.length)
			),
		]);
	};
};

const clearSession = async function clearSession(core: Core): Promise<void> {
	core.clearSeq += 1;
	if (core.outbox.detached) {
		// Without IndexedDB no clear is stored (§3.7 rules 6–7): only this page's memory forgets, and other tabs
		// may still send what storage holds.
		core.outbox.forget();
		startCleared(core, core.outbox.clearGen());
		recompute(core, { persist: false });
		throw new Error('epoch-failed');
	}
	const floor = Math.max(core.clearGen, core.outbox.clearGen());
	if (core.epoch !== null && core.clearPendingSubject === null) {
		core.clearPendingSubject = core.subjectId;
	}
	// Before any await, so an act pressed after `clear()` was called is not taken for an older one.
	startCleared(core, floor + 1);
	if (core.epoch !== null) {
		// Until IndexedDB gives the generation, this tab stores nothing: another tab's clear may
		// hold the number it reset to. The session leaves the older acts out meanwhile.
		core.epochPending = true;
		const earlier = core.clearHold;
		core.clearHold = core.outbox.hold();
		// Acts built under an earlier clear still waiting for its generation are from before this one.
		earlier?.release();
		core.clearRetry = null;
		recompute(core, { persist: false });
	}
	await commitClear(core, core.clearSeq, floor, 1);
};

/**
 * Stores a clear. Without Web Locks the generation is IndexedDB's, advanced
 * first; the store lock's transaction takes it otherwise. Either way it is
 * the next above the stored one, never a cached view's (§3.7 rule 6). If
 * the IndexedDB commit fails, nothing is removed, `clear()` rejects and the
 * commit is retried (rule 7); this tab stores nothing until it succeeds, or
 * until the third failure in a row ends IndexedDB for the page.
 */
const commitClear = async function commitClear(
	core: Core,
	seq: number,
	floor: number,
	attempt: number
): Promise<void> {
	let from = floor + 1;
	let target: number | undefined;
	const current = () => seq === core.clearSeq;
	if (core.epoch !== null) {
		try {
			target = await core.epoch.advance(floor);
		} catch (error) {
			diagnostic(core, 'epoch-failed', error);
			if (core.epoch === null) {
				throw error;
			}
			// A clear a later one superseded fails without counting: only the latest clear's commits are in the row.
			if (!current()) {
				throw error;
			}
			core.epochFailures += 1;
			if (core.epochFailures >= EPOCH_COMMIT_ATTEMPTS) {
				withoutIndexedDB(core);
				throw error;
			}
			core.clearHold?.fail();
			retryClear(core, seq, floor, attempt);
			throw error;
		}
		if (core.epoch === null) {
			// The page gave IndexedDB up while this commit was pending: it takes no generation from there.
			throw new Error('epoch-failed');
		}
		core.epochFailures = 0;
		core.clearPendingSubject = null;
		from = target;
		if (current()) {
			// Acts built since this clear was asked for were built under it, whatever generation it took.
			core.clearHold?.settle(target);
			core.clearGen = Math.max(core.clearGen, target);
			core.epochPending = false;
		}
	}
	// Every tab drops the queue and resets with it (§3.7 rule 7).
	const stored = core.outbox.clear({
		cleanup: clearedStorage(core),
		from,
		target,
	});
	emptyByChoice(core);
	recompute(core, { persist: false });
	if (current()) {
		core.clearHold?.release();
		core.clearHold = null;
	}
	try {
		await stored;
	} finally {
		// Storage stays cleared until the next act writes a record.
		recompute(core, { persist: false });
	}
	if (core.outbox.detached) {
		// Only this page's memory forgot: other tabs may still send the acts storage holds.
		throw new Error('epoch-failed');
	}
};

const retryClear = function retryClear(
	core: Core,
	seq: number,
	floor: number,
	attempt: number
): void {
	const retry = () => {
		// A later clear stores a generation above this one; a page without IndexedDB stores none.
		if (seq === core.clearSeq && core.epoch !== null) {
			retryClearQuietly(core, seq, floor, attempt + 1);
		}
	};
	// Not stopped by `dispose()`: the clear was asked for, and until it is stored its hold keeps back
	// every write this tab asked for, so a press waiting on them would never resolve.
	const setTimer = setTimerOf(core);
	if (setTimer !== null) {
		setTimer(retry, backoffMs(attempt));
	} else if (core.waiters > 0 && core.clearHold !== null) {
		// Nothing else would retry it: a press or flush waits on the writes it holds.
		queueMicrotask(retry);
	} else {
		core.clearRetry = retry;
	}
};

/** Clear-generation commits that may fail in a row before the page gives IndexedDB up (§3.7 rule 6). */
const EPOCH_COMMIT_ATTEMPTS = 3;

/**
 * IndexedDB is unavailable for the rest of the page (§3.7 rule 6): the
 * pending clear is never stored, and this tab sends only the acts it built
 * since. They live in its memory under the generation storage holds; it
 * takes only the other tabs' clear generations from storage, never their
 * acts or records. The record and receipts are still written once the
 * server answers (§2.3 case 2, §3.7 rule 8).
 */
const withoutIndexedDB = function withoutIndexedDB(core: Core): void {
	core.epoch = null;
	core.epochPending = false;
	core.clearRetry = null;
	core.localAhead = false;
	core.personAhead = false;
	core.aheadOf = null;
	// Acts no other tab sees need no lease to send.
	core.lock = createTabLock({
		leaseMs: SENDER_LEASE_MS,
		locks: null,
		name: 'memory',
		now: () => core.clock.wallMs(),
		owner: 'memory',
		pause: () => Promise.resolve(),
		setTimer: null,
		store: null,
	});
	const restoredSubject = core.clearPendingSubject;
	core.clearPendingSubject = null;
	if (restoredSubject !== null) {
		core.subjectId = restoredSubject;
		core.minted = false;
	}
	core.clearGen = core.outbox.detach(restoredSubject ?? undefined);
	core.clearHold?.release();
	core.clearHold = null;
	diagnostic(core, 'indexeddb-unavailable');
	recompute(core, { persist: false });
};

/** Without timers a failed clear commit is retried when the page next presses or flushes. */
const resumeClear = function resumeClear(core: Core): void {
	const retry = core.clearRetry;
	core.clearRetry = null;
	retry?.();
};

const retryClearQuietly = async function retryClearQuietly(
	core: Core,
	seq: number,
	floor: number,
	attempt: number
): Promise<void> {
	try {
		await commitClear(core, seq, floor, attempt);
	} catch (error) {
		diagnostic(core, 'clear-failed', error);
	}
};

// ---------------------------------------------------------------------------
// Facade

type SavePlan =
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

const draftViewOf = (
	core: Core,
	seen: SessionCapture | undefined
): DraftView | undefined => {
	if (seen === undefined) {
		return undefined;
	}
	const observed = observedOfCapture(core, seen);
	return observed === null
		? undefined
		: { env: seen.envelope, expectedRevision: seen.expected, observed };
};

const groupSaveByCapture = function groupSaveByCapture(
	core: Core,
	submitted: ReadonlyMap<string, boolean>,
	options: SaveOptions
): Map<SessionCapture | undefined, Map<string, boolean>> | null {
	if (
		options.view !== undefined &&
		observedOfCapture(core, options.view) === null
	) {
		return null;
	}
	const groups = new Map<SessionCapture | undefined, Map<string, boolean>>();
	for (const [id, value] of submitted) {
		const seen = options.views?.get(id) ?? options.view;
		if (seen !== undefined && observedOfCapture(core, seen) === null) {
			return null;
		}
		const group = groups.get(seen) ?? new Map<string, boolean>();
		group.set(id, value);
		groups.set(seen, group);
	}
	return groups;
};

/** Drops, from each expanding draft, the decisions a refusal of the same save covers. */
const filterOutOffDecisions = (
	policy: ClientPolicy,
	expanding: readonly SubmittedDraft[],
	offDecisions: readonly V3Decision[]
): SubmittedDraft[] => {
	const out: SubmittedDraft[] = [];
	for (const draft of expanding) {
		if (draft.decisions === undefined) {
			out.push(draft);
			continue;
		}
		const kept = dropCoveredByRefusals(policy, draft.decisions, offDecisions);
		if (kept.length > 0) {
			out.push({ ...draft, decisions: kept });
		}
	}
	return out;
};

const EMPTY_DRAFT: ReadonlyMap<string, boolean> = new Map();

const planMultiViewSave = function planMultiViewSave(
	core: Core,
	policy: ClientPolicy,
	current: Envelope,
	groups: ReadonlyMap<SessionCapture | undefined, Map<string, boolean>>,
	submitted: ReadonlyMap<string, boolean>,
	options: SaveOptions
): SavePlan {
	const fallbackView = options.view;
	const allowUntouched = options.includeUntouched !== false;
	const renewUnchanged = options.renewUnchanged === true;
	const restrictive: SubmittedDraft[] = [];
	const explicitNotExpanding: SubmittedDraft[] = [];
	const expanding: SubmittedDraft[] = [];
	const offDecisions: V3Decision[] = [];
	const entries: [SessionCapture | undefined, ReadonlyMap<string, boolean>][] =
		[...groups.entries()];
	if (!groups.has(fallbackView)) {
		entries.push([fallbackView, EMPTY_DRAFT]);
	}
	for (const [seen, groupDraft] of entries) {
		const view = draftViewOf(core, seen);
		const groupEnv = seen?.envelope ?? current;
		const includeUntouched =
			allowUntouched &&
			seen === fallbackView &&
			(seen === undefined || stillViewed(core, seen));
		if (groupDraft.size > 0) {
			for (const draft of saveActs(
				policy,
				core.mirror,
				groupEnv,
				groupDraft,
				'save',
				false
			)) {
				if (classifyAction(draft.action) !== 'expanding') {
					explicitNotExpanding.push(
						view === undefined ? draft : { ...draft, view }
					);
				}
			}
		}
		for (const draft of saveActs(
			policy,
			core.mirror,
			groupEnv,
			groupDraft,
			'save',
			includeUntouched,
			submitted,
			core.clock.now(),
			renewUnchanged
		)) {
			const tagged = view === undefined ? draft : { ...draft, view };
			if (classifyAction(draft.action) === 'expanding') {
				expanding.push(tagged);
			} else {
				for (const d of draft.decisions ?? []) {
					offDecisions.push(d);
				}
				restrictive.push(tagged);
			}
		}
	}
	const filtered = filterOutOffDecisions(policy, expanding, offDecisions);
	const views: ViewCheck[] = [];
	for (const [seen] of entries) {
		if (seen === undefined) {
			continue;
		}
		const groupExpanding = filtered.filter(
			(d) => d.view?.env === seen.envelope
		);
		if (groupExpanding.length > 0) {
			views.push({ capture: seen, drafts: groupExpanding });
		}
	}
	return {
		drafts: [...restrictive, ...filtered],
		env: current,
		explicitNotExpanding,
		ok: true,
		views,
	};
};

const planSingleViewSave = function planSingleViewSave(
	core: Core,
	policy: ClientPolicy,
	current: Envelope,
	submitted: ReadonlyMap<string, boolean>,
	options: SaveOptions,
	seen: SessionCapture | undefined
): SavePlan {
	if (submitted.size === 0 && seen !== undefined && !stillViewed(core, seen)) {
		return { ok: false, reason: 'stale-view' };
	}
	const env = seen?.envelope ?? current;
	const includeUntouched =
		options.includeUntouched !== false &&
		(seen === undefined || stillViewed(core, seen));
	const renewUnchanged = options.renewUnchanged === true;
	const explicitNotExpanding =
		submitted.size === 0
			? []
			: saveActs(policy, core.mirror, env, submitted, 'save', false).filter(
					(d) => classifyAction(d.action) !== 'expanding'
				);
	let drafts = saveActs(
		policy,
		core.mirror,
		env,
		submitted,
		'save',
		includeUntouched,
		undefined,
		core.clock.now(),
		renewUnchanged
	);
	if (
		drafts.length === 0 &&
		(options.adapters?.length ?? 0) > 0 &&
		submitted.size > 0
	) {
		drafts = repeatSaveActs(policy, core.mirror, env, submitted);
	}
	const expanding = drafts.filter(
		(d) => classifyAction(d.action) === 'expanding'
	);
	return {
		drafts,
		env,
		expectedRevision: seen?.expected,
		explicitNotExpanding,
		observed:
			seen === undefined
				? undefined
				: (observedOfCapture(core, seen) ?? undefined),
		ok: true,
		views:
			seen !== undefined && expanding.length > 0
				? [{ capture: seen, drafts: expanding }]
				: [],
	};
};

/**
 * Plans the acts and view checks for a `save()`, honouring each switch's
 * captured view (`views.get(id) ?? view`). Switches from distinct views emit
 * separate acts stamped with their own view's envelope, observation and
 * expected revision; an unhonourable capture fails with `stale-view`.
 */
const planSave = function planSave(
	core: Core,
	policy: ClientPolicy,
	current: Envelope,
	submitted: ReadonlyMap<string, boolean>,
	options: SaveOptions
): SavePlan {
	const groups = groupSaveByCapture(core, submitted, options);
	if (groups === null) {
		return { ok: false, reason: 'stale-view' };
	}
	if (groups.size > 1 || (groups.size === 1 && !groups.has(options.view))) {
		return planMultiViewSave(core, policy, current, groups, submitted, options);
	}
	const [only] = groups.keys();
	const seen = only ?? (submitted.size === 0 ? options.view : undefined);
	return planSingleViewSave(core, policy, current, submitted, options, seen);
};

const wrongSaveActor = function wrongSaveActor(
	draft: ReadonlyMap<string, boolean>,
	current: Envelope,
	actor: ActorInfo,
	options: SaveOptions
): 'needs-guardian' | 'needs-self' | null {
	for (const [id, value] of draft) {
		if (!value) {
			continue;
		}
		const seenEnv =
			(options.views?.get(id) ?? options.view)?.envelope ?? current;
		const control = findControl(seenEnv, id);
		if (control?.kind === 'separate-switch') {
			const wrong = wrongActor(control, actor);
			if (wrong !== null) {
				return wrong;
			}
		}
	}
	return null;
};

const facade = function facade(
	core: Core,
	actor: ActorInfo,
	scope: Scope
): ConsentSession {
	core.dueScopes.add(scope);
	const policyOf = () => core.view?.policy ?? null;
	const warnHas = (message: string) => diagnostic(core, 'has', message);
	const gateOf = (target: HasTarget): SessionGateResult => {
		let key: OperationKey;
		if (typeof target === 'string') {
			key = syntheticKey(target);
		} else if ('operation' in target) {
			key = `${target.service}/${target.operation}`;
		} else {
			key = target.service;
		}
		return (
			core.gates.get(key) ?? {
				nextChangeAt: null,
				open: false,
				reasons: [{ kind: 'unknown-operation', operation: key }],
			}
		);
	};
	const session: ConsentSession = {
		acknowledge: (options = {}) => {
			const current = envelopeFor(core, scope);
			if (current === null) {
				return Promise.resolve({ ok: false, reason: 'policy-pending' });
			}
			if (
				options.viewRevision !== undefined &&
				options.viewRevision !== (core.server?.revision ?? 'root')
			) {
				return Promise.resolve({ ok: false, reason: 'stale-view' });
			}
			let capturedObserved: Observed | undefined;
			if (options.view !== undefined) {
				const resolved = observedOfCapture(core, options.view);
				if (resolved === null) {
					return Promise.resolve({ ok: false, reason: 'stale-view' });
				}
				capturedObserved = resolved;
			}
			// A notice.acknowledged comes only from an acknowledge control (api.md §4.3 step 5): the
			// envelope's, or the one the view showed, which stays on screen once delivered (§4.6).
			const env = options.view?.envelope ?? current;
			const control = env.controls.find((c) => c.kind === 'acknowledge');
			const notice = noticeFor(core, env, scope, options.notice);
			if (
				control?.notice === undefined ||
				notice === undefined ||
				notice.version !== control.notice.version
			) {
				return Promise.resolve({ ok: false, reason: 'not-in-envelope' });
			}
			if (
				!core.view?.policy.notices.some(
					(n) =>
						n.scope === scope &&
						n.id === notice.id &&
						n.version === notice.version
				)
			) {
				return Promise.resolve({ ok: false, reason: 'stale-view' });
			}
			return submit(
				core,
				[
					{
						action: 'acknowledge',
						control: control.id,
						target: `notice:${scope}` as V3CommandTarget,
					},
				],
				{
					actionAt: options.actionAt,
					actor,
					env,
					expectedRevision: options.view?.expected,
					notice,
					observed: capturedObserved,
					pressed: control,
					scope,
					source: options.source ?? 'custom-ui',
				}
			);
		},
		get adapterRecords() {
			return core.mirror.adapters[scope];
		},
		get adapters() {
			return core.view?.adapters ?? [];
		},
		allows(activity) {
			const policy = policyOf();
			return (
				policy !== null &&
				!ageHeld(core) &&
				!unconfigured(core) &&
				engineAllows(activity, gateInput(core, policy, scope))
			);
		},
		as(next) {
			return facade(core, next, 'known-person');
		},
		get awaitingFirstState() {
			// Whatever the status: a start from the kept `/init` answer reports
			// `refreshing` while this read is still out.
			return core.firstStateAttempt === 'out';
		},
		canSave(options = {}) {
			const policy = policyOf();
			const current = envelopeFor(core, scope);
			if (policy === null || current === null) {
				return false;
			}
			const draft = options.draft ?? core.draft;
			if (wrongSaveActor(draft, current, actor, options) !== null) {
				return false;
			}
			const submitted = new Map(draft);
			const planned = planSave(core, policy, current, submitted, options);
			return planned.ok && planned.drafts.length > 0;
		},
		cancel: (requestId) => cancelLift(core, requestId),
		capture: () => captureOf(core, actor, scope),
		clear: () => clearSession(core),
		clearIdentity() {
			if (core.identityToken === null && core.personState === null) {
				return;
			}
			clearIdentityState(core);
			recompute(core);
		},
		get codeVendors() {
			return core.codeVendors;
		},
		set codeVendors(value) {
			core.codeVendors = value;
		},
		confirm: (requestId, options = {}) => {
			if (
				scope === 'device' &&
				core.identityToken !== null &&
				!pendingLiftsOf(core, 'device').some(
					(p) => p.requestId === requestId
				) &&
				pendingLiftsOf(core, 'known-person').some(
					(p) => p.requestId === requestId
				)
			) {
				return confirmLift(core, actor, 'known-person', requestId, options);
			}
			return confirmLift(core, actor, scope, requestId, options);
		},
		get contract() {
			return core.contract;
		},
		dismiss: (how, options = {}) => {
			const policy = policyOf();
			const current = envelopeFor(core, scope);
			if (policy === null || current === null) {
				return Promise.resolve({
					ok: false,
					reason: 'policy-pending',
				} as const);
			}
			let capturedObserved: Observed | undefined;
			if (options.view !== undefined) {
				const resolved = observedOfCapture(core, options.view);
				if (resolved === null) {
					return Promise.resolve({
						ok: false,
						reason: 'stale-view',
					} as const);
				}
				capturedObserved = resolved;
			}
			const env = options.view?.envelope ?? current;
			return dismissing(
				core,
				env,
				how,
				submit(core, dismissActs(policy, core.mirror, env, how), {
					actionAt: options.actionAt,
					actor,
					choiceMeta: {
						actionAt: options.actionAt ?? core.clock.wallMs(),
						controlKind: how,
					},
					env,
					expectedRevision: options.view?.expected,
					observed: capturedObserved,
					scope,
					source: options.source ?? 'custom-ui',
					surface: options.source === 'dialog' ? 'settings' : 'first',
				})
			);
		},
		get dismissed() {
			const { dismissed } = core;
			return dismissed !== null && dismissed.policy === policyOf()?.hash
				? dismissed
				: null;
		},
		dispose() {
			core.phase.send({ type: 'dispose' });
			core.disconnectExternal?.();
			core.disconnectExternal = null;
			core.unlisten?.();
			core.unlisten = null;
			core.listeners.clear();
		},
		get envelope() {
			// None for another age's view (§3.3); restrictive presses still build from it.
			return ageHeld(core) ? null : envelopeFor(core, scope);
		},
		get experiment() {
			return effectiveExperimentAssignment(core);
		},
		get experimentLayout() {
			return effectiveExperimentLayout(core);
		},
		get experimentTheme() {
			return effectiveExperimentTheme(core);
		},
		get externalPermissions() {
			return core.externalPermissions;
		},
		get firstDueEnvelope() {
			const due = core.firstDue.get(scope);
			return due !== undefined &&
				due.policy === policyOf()?.hash &&
				!ageHeld(core)
				? due.envelope
				: null;
		},
		get firstLayer() {
			return currentFirstLayer(core);
		},
		flush: () => flush(core),
		gate: gateOf,
		get gateInput() {
			return core.gateInput;
		},
		get gates() {
			return core.gates;
		},
		has(target) {
			const codeServices = core.codeServices ?? undefined;
			return gateHas(
				{
					available: core.view !== null && !ageHeld(core),
					codeServices,
					codeVendors: codeServices ? codeVendorsOf(codeServices) : undefined,
					contract: 2,
					gates: core.gates,
					refusedServices: core.codeVendors?.refused,
					registration: core.view?.registration,
					warn: warnHas,
				},
				target
			);
		},
		get iabVendorCheck() {
			return core.iabVendorCheck;
		},
		async identify(identityToken) {
			if (
				identityToken === undefined ||
				identityToken === null ||
				identityToken === ''
			) {
				if (core.identityToken !== null || core.personState !== null) {
					clearIdentityState(core);
					recompute(core);
				}
				return;
			}
			if (unconfigured(core)) {
				return;
			}
			if (core.knownPersonUnavailable) {
				diagnostic(core, 'known-person-not-available');
				warnInDevelopment(
					'Inth: signed-in (known-person) consent is not available on this backend yet; only device-scope consent is supported.'
				);
				return;
			}
			const account = accountOf(identityToken);
			if (account !== core.account && core.personState !== null) {
				// Another account's known-person state is never this one's; its revision still stands.
				core.personState = {
					...emptyV3State(),
					revision: core.personState.revision,
				};
				refreshServer(core);
			}
			core.identityToken = identityToken;
			core.account = account;
			core.awaiting.add('known-person');
			recompute(core);
			await fetchState(core, 'known-person');
			recompute(core);
			await core.outbox.idle();
		},
		liftRefusal: (right) => {
			const policy = policyOf();
			return policy === null ? undefined : liftRefusalNow(core, policy, right);
		},
		markDelivered: (target) => markDelivered(core, target),
		observeSignals() {
			// Writer rule (§3.9): no `signal.applied` before the mirror holds the server's bindings.
			if (
				core.externalPermissions === null &&
				core.phase.matches('ready') &&
				core.awaiting.size === 0
			) {
				const queued = queueSignals(core);
				if (queued.size === 0) {
					recompute(core);
				}
				autoFlush(core);
				return;
			}
			recompute(core);
		},
		get outbox() {
			return core.outbox;
		},
		get pendingLifts() {
			return scope === 'device' && core.identityToken !== null
				? [
						...pendingLiftsOf(core, 'device'),
						...pendingLiftsOf(core, 'known-person'),
					]
				: pendingLiftsOf(core, scope);
		},
		get policy() {
			return policyOf();
		},
		press: (control, options) => press(core, actor, scope, control, options),
		get record() {
			return core.record;
		},
		registerIABVendorCheck(check) {
			core.iabVendorCheck = check;
			notify(core);
			return () => {
				if (core.iabVendorCheck === check) {
					core.iabVendorCheck = null;
					notify(core);
				}
			};
		},
		async save(options = {}) {
			const policy = policyOf();
			const current = envelopeFor(core, scope);
			if (policy === null || current === null) {
				return { ok: false, reason: 'policy-pending' };
			}
			const revision = core.server?.revision ?? 'root';
			if (
				options.viewRevision !== undefined &&
				options.viewRevision !== revision
			) {
				return { ok: false, reason: 'stale-view' };
			}
			const draft = options.draft ?? core.draft;
			const wrong = wrongSaveActor(draft, current, actor, options);
			if (wrong !== null) {
				return { ok: false, reason: wrong };
			}
			const submitted = new Map(draft);
			const planned = planSave(core, policy, current, submitted, options);
			if (!planned.ok) {
				return planned;
			}
			const result = await submit(
				core,
				attachAdapters(planned.drafts, options.adapters),
				{
					actionAt: options.actionAt,
					actor,
					choiceMeta: {
						actionAt: options.actionAt ?? core.clock.wallMs(),
						choiceCategories: options.choiceCategories,
						controlKind: options.controlKind ?? 'save',
						explicitVendors:
							options.choiceCategories === undefined
								? explicitVendorDecisions(submitted, current, options)
								: undefined,
					},
					env: planned.env,
					expectedRevision: planned.expectedRevision,
					explicitNotExpanding: planned.explicitNotExpanding,
					observed: planned.observed,
					scope,
					source: options.source ?? 'custom-ui',
					surface: 'settings',
					views: planned.views,
				}
			);
			// The staged draft survives a save that did not go through, so the person
			// can retry; an edit made while this save waited stays for the next one.
			if (result.ok && options.draft === undefined) {
				for (const [id, value] of submitted) {
					if (core.draft.get(id) === value) {
						core.draft.delete(id);
					}
				}
			}
			return result;
		},
		set(control, value) {
			core.draft.set(control, value);
		},
		async setAge(age) {
			if (age !== 'unknown' && !isV3AgeRange(age)) {
				throw new RangeError('Age must be whole years with a bound');
			}
			core.age = age;
			if (isPending(core)) {
				// `start()` asks for this age's view; gates published meanwhile close at once (§3.3).
				recompute(core);
			} else {
				await refresh(core);
			}
		},
		setChoicePurposes(purposes) {
			const next =
				purposes === undefined ? undefined : canonicalChoicePurposes(purposes);
			if (sameChoicePurposes(core.choicePurposes, next)) {
				return;
			}
			core.choicePurposes = next;
			core.envelopes.clear();
			recompute(core, { persist: false });
		},
		setCodeServices(services) {
			core.codeServices = services;
		},
		setExternalPermissions(permissions) {
			if (core.externalPermissions === null) {
				throw new Error(
					'Configure external consent authority before updating its permissions.'
				);
			}
			core.externalPermissions =
				normalizeSessionExternalPermissions(permissions);
			recompute(core, { persist: false });
		},
		async setLanguage(tag) {
			core.language = tag;
			if (!isPending(core)) {
				await refresh(core);
			}
		},
		setWordingFormatter(format) {
			core.formatWording = format;
			notify(core);
		},
		slotText: (slot) => slotText(core, slot),
		get staleRejections() {
			return core.staleRejections;
		},
		start: () => start(core),
		get state() {
			return core.mirror;
		},
		get status() {
			return statusOf(core);
		},
		get subjectId() {
			return core.subjectId;
		},
		subscribe(listener) {
			core.listeners.add(listener);
			return () => core.listeners.delete(listener);
		},
		get view() {
			return core.view;
		},
	};
	if (core.options.consentSource !== undefined) {
		session.openPreferences = () =>
			core.options.consentSource?.openPreferences();
	}
	return session;
};
