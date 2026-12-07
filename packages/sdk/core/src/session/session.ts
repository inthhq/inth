/**
 * The consent session (impl/sdk.md §3.4): one per page, behind an explicit
 * contract-2 opt-in. It reads the policy from `/init`, mirrors the server's
 * state machine with the engine's `applyCommand`, turns presses into
 * immutable acts sent through the append-only outbox, stores record v4 and
 * gives the one `has()` its gates. Contract 1 never reaches this code.
 */

import { runFSM } from '../libs/run-fsm';
import { generateUuidV7 } from '../libs/subject-uuid.model';
import { createSessionClock } from './clock';
import { registerContractTwoHas } from './contract-two-has';
import { initSessionExperiment } from './experiment';
import { initSessionExternalPermissions } from './external';
import { gateHas } from './gate-has';
import { autoFlush, flushQuietly } from './internal/session-acts';
import {
	defaultCookie,
	defaultStorage,
	diagnostic,
	epochFor,
	initialChoicePurposes,
	initialCodeServices,
	initialExperimentExcluded,
	initialIdentity,
	isTestSession,
	ownStream,
	resolveSessionCookieDomain,
	resolveSessionProperty,
	transportFor,
} from './internal/session-core-helpers';
import { facade } from './internal/session-facade';
import {
	fetchState,
	keepInit,
	refresh,
	retryFirstState,
	startUp,
} from './internal/session-init';
import { recompute } from './internal/session-mirror';
import { flush, watchOpenActs } from './internal/session-sending';
import { applyRotatedSubject } from './internal/session-sending-errors';
import { ownRecord, readRecord } from './internal/session-storage';
import { initSessionStorage } from './internal/session-tabs';
import type {
	ConsentSession,
	ConsentSessionOptions,
	Core,
	SessionHooks,
} from './internal/session-types';
import { EMPTY_STATE } from './internal/session-types';
import { createOutbox, OUTBOX_V2_KEY, TEST_OUTBOX_V2_KEY } from './outbox';
import { emptyRecordV4, resolveRecordKey } from './record-v4.model';
import {
	createTabLock,
	defaultLocks,
	SENDER_LEASE_MS,
	STORE_LEASE_MS,
} from './sender-lock';
import { sessionMachine } from './session-machine';

export type {
	AcknowledgeOptions,
	ChoiceCommitObserver,
	ChoiceControlKind,
	CommittedChoiceActs,
	ConsentSession,
	ConsentSessionOptions,
	CookieWriter,
	GuardianActor,
	PendingOptBackInRequest,
	PressFailure,
	PressOptions,
	PressResult,
	PressedAct,
	SaveOptions,
	SessionCapture,
	SessionCodeVendor,
	SessionCodeVendorsController,
	SessionCodeVendorsTransaction,
	SessionDismissal,
	SessionGateInput,
	SessionGateReason,
	SessionGateResult,
	SessionSlotText,
	SessionStatus,
	SessionView,
	StorageEventTarget,
	WordingFormatter,
} from './internal/session-types';
export { readsSharedCookieSubject } from './internal/session-tabs';

const SESSION_HOOKS: SessionHooks = {
	applyRotatedSubject,
	autoFlush,
	fetchState,
	flush,
	flushQuietly,
	keepInit,
	recompute,
	refresh,
	watchOpenActs,
};

const hasV3Records = (v3: ConsentSessionOptions['v3']): boolean =>
	Boolean(v3?.envelope || v3?.vendors || v3?.optOut);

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
	const recordKey = resolveRecordKey(sessionOptions.storageConfig, test);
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
	let sessionCore: Core | null = null;
	const phase = runFSM(sessionMachine, {
		ready: (_snapshot, scope) => {
			if (sessionCore !== null) {
				retryFirstState(sessionCore, scope, 1);
			}
		},
		starting: (_snapshot, scope) => {
			if (sessionCore !== null) {
				sessionCore.startUp = startUp(sessionCore, scope);
			}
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
		cancelledOptBackIns: new Map(),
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
		hooks: SESSION_HOOKS,
		iabVendorCheck: null,
		identityToken: initial.identityToken,
		importRestrictions: [],
		initAge: null,
		initLanguage: undefined,
		initSeq: 0,
		keptInit: null,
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
			canCompact: (streams) => {
				if (sessionCore === null) {
					return false;
				}
				const stored = readRecord(sessionCore);
				if (!ownRecord(sessionCore, stored)) {
					return false;
				}
				const mine = ownStream(sessionCore);
				return Object.entries(streams).every(
					([stream, ledger]) =>
						stream === mine &&
						(ledger.clearedGen ?? 0) === 0 &&
						(ledger.personGen ?? 0) === 0 &&
						(stored.stateGen ?? 0) >= ledger.gen
				);
			},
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
		v3Pending: hasV3Records(sessionOptions.v3),
		v3Void: false,
		view: null,
		viewValidUntil: null,
		waiters: 0,
		watching: false,
	};
	sessionCore = core;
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
