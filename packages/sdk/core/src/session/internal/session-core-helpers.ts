import type { Control, Envelope } from '@inth/policies/envelope';
import type { ActorInfo, Observed, Scope } from '@inth/policies/state';
import type { AgeInput, Purpose } from '@inth/policies/types';
import { ageCell, ENGINE_VERSION } from '@inth/policies/vocabulary';
import type {
	V3AdapterRecord,
	V3State,
	V3WireCommand,
} from '@inth/sdk-schema/v3';
import { emptyV3State, encodeAgeParam } from '@inth/sdk-schema/v3-wire';

import type { StorageConfig } from '../../libs/cookie';
import { readCookieValueFromHeader } from '../../libs/cookie/read-cookie-value-from-header';
import { resolveCookieDomain } from '../../libs/cookie/resolve-cookie-domain';
import type { ExperimentAssignment } from '../../libs/experiment';
import type { HasCondition } from '../../libs/has';
import { resolveProperty } from '../../libs/property.model';
import type { StateScope } from '../../libs/run-fsm';
import { version as sdkVersion } from '../../version';
import { canonicalChoicePurposes } from '../choice-purposes.model';
import type { PolicyView } from '../client-policy.model';
import type { EpochStore } from '../epoch';
import {
	createEpochStore,
	defaultIndexedDB,
	EPOCH_STORE,
	TEST_EPOCH_STORE,
} from '../epoch';
import type { ExperimentArmLayout } from '../experiment';
import { accountOf } from '../identity';
import type {
	KeyValueStore,
	OutboxTx,
	QueuedAct,
	QueuedActView,
} from '../outbox';
import { isOpen, isRestrictive, streamOf } from '../outbox';
import { withPagePrefetch } from '../page-prefetch';
import type { StoredStateV4 } from '../record-v4.model';
import { withServerInit } from '../server-init';
import type { SessionPhase } from '../session-machine';
import { IDENTITY_TOKEN_REF } from '../session-state.model';
import type { V2Transport } from '../transport';
import { ConsentRequestError, createV2Transport } from '../transport';
import type { SessionStatus } from '../view';
import { targetKey } from '../wire-command.model';
import type {
	ConsentSessionOptions,
	CookieWriter,
	Core,
	LiftMemory,
} from './session-types';
import { TERMINAL_BATCH_STATUSES, TWO_STEP_WINDOW_MS } from './session-types';

export const defaultStorage = (): KeyValueStore | null => {
	try {
		return (
			(globalThis as { localStorage?: KeyValueStore }).localStorage ?? null
		);
	} catch {
		return null;
	}
};

export const resolveSessionCookieDomain = (
	options: ConsentSessionOptions
): string => options.cookieDomain ?? resolveCookieDomain(options.storageConfig);

/** The warning when a consent cookie just written does not read back. */
const cookieNotReadBack = (name: string): string =>
	`[inth] The consent cookie "${name}" did not read back after it was written, so a server render may not see this choice. Cookies may be blocked, storageConfig.defaultDomain may not be this host or a parent of it (or may be a public suffix such as co.uk), or an older cookie with the same name may hide it.`;

export const defaultCookie = (cookieDomain?: string): CookieWriter | null => {
	const doc = (globalThis as { document?: { cookie: string } }).document;
	if (doc === undefined) {
		return null;
	}
	const domain = cookieDomain ? `; domain=${cookieDomain}` : '';
	let warned = false;
	return {
		read(name) {
			// A sandboxed document can expose the cookie property but deny reads.
			let header: string;
			try {
				header = doc.cookie;
			} catch {
				return null;
			}
			return readCookieValueFromHeader(header, name) ?? null;
		},
		remove(name) {
			doc.cookie = `${name}=; path=/; max-age=0; samesite=lax${domain}`;
		},
		// Values are already cookie-safe; the v4 writer measures them as written (§3.8).
		write(name, value) {
			doc.cookie = `${name}=${value}; path=/; max-age=34560000; samesite=lax${domain}`;
			// A browser drops a cookie it refuses without an error. Say so once.
			if (!warned && readCookieValueFromHeader(doc.cookie, name) !== value) {
				warned = true;
				console.warn(cookieNotReadBack(name));
			}
		},
	};
};

const STATUS_OF: Record<Exclude<SessionPhase, 'disposed'>, SessionStatus> = {
	failed: 'failed',
	idle: 'pending',
	ready: 'ready',
	refreshing: 'refreshing',
	startFailed: 'failed',
	starting: 'pending',
};

export const statusOf = function statusOf(core: Core): SessionStatus {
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
export const isDisposed = (core: Core): boolean =>
	core.phase.matches('disposed');

/** The backend answered 404: the project has no Inth policies enabled. */
export const unconfigured = (core: Core): boolean =>
	core.phase.getSnapshot().context.unconfigured;

/** `/init` failed, or the project has no policies: gates that are not exempt stay closed. */
export const failedHold = (core: Core): boolean =>
	statusOf(core) === 'failed' ||
	(core.phase.matches('refreshing') && core.phase.getSnapshot().context.held);

/** `start()` has not run, or has not finished (and did not begin from a kept `/init` answer). */
export const isPending = (core: Core): boolean =>
	statusOf(core) === 'pending' && !isDisposed(core);

/**
 * The property a session uses: an explicit `property` (including `null` for
 * project-wide) wins; when a shared cookie domain is configured via
 * `sharedProperty` or `storageConfig` (`crossSubdomain` / `defaultDomain`) and
 * the page's host is that domain or under it, uses that domain; otherwise
 * defaults in a browser to the page's host name normalised with `toProperty`;
 * outside a browser, `null`.
 */
export const resolveSessionProperty = function resolveSessionProperty(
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
export const matchesSessionProperty = (
	core: Core,
	stored: string | null | undefined
): boolean =>
	core.sharedProperty
		? stored === core.property
		: stored === undefined ||
			stored === core.property ||
			(stored === null && core.defaultedProperty);

export const recordOfProperty = (core: Core, stored: StoredStateV4): boolean =>
	matchesSessionProperty(core, stored.property);

/** This session's stream: its subject on its property (§3.7 rule 2). */
export const ownStream = (core: Core): string =>
	streamOf(core.subjectId, core.property);

export const ofScope = (state: V3State, scope: Scope): V3State => ({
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
	pendingOptBackIns: state.pendingOptBackIns.filter((p) => p.scope === scope),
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
export const refreshServer = function refreshServer(core: Core): void {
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
		pendingOptBackIns: [...d.pendingOptBackIns, ...p.pendingOptBackIns],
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
export const confirmedRevisions = (
	core: Core
): Readonly<Record<Scope, string>> => ({
	device: core.deviceState?.revisions.device ?? 'root',
	'known-person': core.personState?.revisions['known-person'] ?? 'root',
});

/** Current observation of the session: server-confirmed per-scope revisions plus unconfirmed outbox requestIds. */
export const currentObserved = (core: Core): Observed => ({
	pending: [...core.mirrorPending],
	revisions: confirmedRevisions(core),
});

/**
 * Takes a server state committed at stream generation `gen`: its device
 * part for every tab, its known-person part only when the request carried
 * this session's current identity.
 */
export const commitState = function commitState(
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
export const actsOf = (core: Core): readonly QueuedAct[] =>
	core.tx === null ? core.outbox.all() : core.tx.acts();

/** Acts as this tab holds them: storage's, with this tab's changes storage did not take (`unrecorded`, `superseded`). */
export const withUnrecorded = (
	core: Core,
	acts: readonly QueuedAct[]
): readonly QueuedAct[] =>
	core.unrecorded.size === 0 && core.superseded.size === 0
		? acts
		: acts
				.filter((a) => !core.superseded.has(a.command.idempotencyKey))
				.map((a) => core.unrecorded.get(a.command.idempotencyKey) ?? a);

/** The acts the mirror applies: those, and acts this tab built whose append is still ahead. */
export const viewActs = (core: Core): readonly QueuedAct[] =>
	withUnrecorded(
		core,
		core.tx === null
			? core.outbox.all()
			: [...core.tx.acts(), ...core.tx.appending()]
	);

/** Whether storage holds the act as this transaction read it (not only this tab's memory). */
export const inStorage = (tx: OutboxTx, act: QueuedAct): boolean => {
	const key = act.command.idempotencyKey;
	return tx.find(key)?.status !== undefined && !tx.unsaved(key);
};

export const diagnostic = function diagnostic(
	core: Core,
	code: string,
	detail?: unknown
): void {
	core.options.onDiagnostic?.(code, detail);
};

export const sdkName = (core: Core): string =>
	core.options.sdk ??
	`@inth/sdk@${sdkVersion}+${ENGINE_VERSION.split('+')[1] ?? 'e1'}`;

// ---------------------------------------------------------------------------
// Timers

export const setTimerOf = (core: Core) =>
	core.options.setTimer === undefined
		? globalThis.setTimeout
		: core.options.setTimer;

/** The timer the session uses; `null` when timers are off. */
export const timerOf = function timerOf(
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
export const scopedTimer = function scopedTimer(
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
export const wait = (core: Core, ms: number): Promise<void> =>
	new Promise((resolve) => {
		const setTimer = setTimerOf(core);
		if (setTimer === null) {
			resolve();
		} else {
			setTimer(resolve, ms);
		}
	});

// ---------------------------------------------------------------------------
// Pure act, view, lift, and error classifiers

/**
 * Whether an act is this session's: its subject, its property and its mode
 * (§3.10), built since its last clear (§3.7 rule 7). Until IndexedDB gives
 * that clear's generation, only acts this tab built since count: another
 * tab's may be from before it.
 */
export const belongs = (core: Core, act: QueuedAct): boolean =>
	(core.epochPending
		? core.outbox.awaitsClear(act)
		: (act.clearGen ?? 0) >= core.clearGen) &&
	act.subjectId === core.subjectId &&
	act.property === core.property &&
	(act.localOnly === true) === (core.transport === null);

/** Whether the mirror applies an act: this session's, and a known-person one only for its account. */
export const mirrorable = (core: Core, act: QueuedAct): boolean =>
	belongs(core, act) &&
	(act.command.scope !== 'known-person' ||
		(act.account ?? null) === core.account);

/**
 * Whether this session may send an act (§3.7 rules 3 and 6): a known-person
 * act only under the identity it was built for; without Web Locks only its
 * own acts and those of tabs whose heartbeat is stale.
 */
export const sendable = (core: Core, act: QueuedAct): boolean =>
	mirrorable(core, act) &&
	(act.command.scope !== 'known-person' || core.account !== null) &&
	(core.tx ?? core.outbox).claimable(act) &&
	core.tx?.adopted(act) !== true;

/**
 * The account a batch of this act is sent as: this session's for acts of
 * its account or of none, none for another account's device acts. A batch
 * never carries one account's token for another account's act.
 */
export const sendAs = (core: Core, act: QueuedAct): string | null => {
	const account = act.account ?? null;
	return account === null || account === core.account ? core.account : null;
};

/** This session's acts not yet acknowledged, in queue order. */
export const openActs = (core: Core): QueuedAct[] =>
	viewActs(core).filter((a) => isOpen(a) && belongs(core, a));

/** A decision's identity: operation, and activity with its purpose for a separate one (D23). */
export const decisionIds = (command: V3WireCommand): string[] =>
	command.decisions && command.decisions.length > 0
		? command.decisions.map(
				(d) =>
					`decision|${d.operation}|${d.activity ?? ''}|${d.activity === undefined ? '' : d.purpose}|${command.scope}`
			)
		: [
				`decision|${targetKey(command.target) ?? command.target}|||${command.scope}`,
			];

/** What a refused restrictive act restricts, one key per restriction. */
export const restrictionKeys = function restrictionKeys(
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
export const answeredKeys = function answeredKeys(
	command: V3WireCommand
): string[] {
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
		case 'opt-back-in':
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
export const ofAccount = (act: QueuedAct, keys: string[]): string[] =>
	act.command.scope === 'known-person'
		? keys.map((k) => `${k}|${act.account ?? ''}`)
		: keys;

/** What the answers stored with copies of a rejected act hold (§3.6 rule 4). */
export const storedAnswers = (
	...copies: (QueuedAct | undefined)[]
): string[] => [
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
export const answeredAll = (
	core: Core,
	act: QueuedAct,
	memory: boolean
): boolean => {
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

export const findControl = function findControl(
	env: Envelope,
	id: string
): Control | undefined {
	return env.controls.find((c) => c.id === id);
};

export const liftKey = (right: string, scope: Scope): string =>
	`${right}|${scope}`;

/** The authority an act of this actor carries, as the mirror reads it (`kind:ref`). */
export const authorityFor = function authorityFor(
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
export const liftExpiry = (memory: LiftMemory): string =>
	new Date(memory.at + TWO_STEP_WINDOW_MS).toISOString();

/**
 * The adapter records the session holds for `scope`, to carry across right and
 * signal transitions. The engine drops a scope's records when its decisions
 * change under a command that carries none. Exercising or lifting a right, or
 * recording a GPC signal, narrows or restores what a right covers without
 * withdrawing unrelated consent; restrictive transitions pass `kinds` so only
 * narrowable records (`iab-tcf`) are carried and non-narrowable records drop.
 */
export const heldAdapterRecords = function heldAdapterRecords(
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

export const cellKey = (age: AgeInput): string =>
	age === 'unknown' ? age : `${age.atLeast ?? ''}-${age.below ?? ''}`;

/**
 * Whether the view is for the current age input (§3.3): it came from
 * `/init` for that input, or the input widens with the view's bounds to
 * the age cell the view was resolved for.
 */
export const viewForCurrentAge = function viewForCurrentAge(
	core: Core
): boolean {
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

export const shownAgeParam = (view: PolicyView): string => {
	const { input } = view.resolution.age;
	if (input === 'unknown') {
		return 'unknown';
	}
	return input.atLeast === undefined && input.below === undefined
		? '0-'
		: encodeAgeParam(input);
};

export const shownFor = (core: Core): QueuedActView => {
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

// ---------------------------------------------------------------------------
// Error predicates

export const isIdentityTokenError = (
	error: unknown
): error is ConsentRequestError =>
	error instanceof ConsentRequestError &&
	error.status === 401 &&
	(error.code === 'identity_token_invalid' ||
		error.code === 'identity_token_required' ||
		error.code === null);

export const isStaleViewError = (
	error: unknown
): error is ConsentRequestError =>
	error instanceof ConsentRequestError &&
	error.status === 422 &&
	error.reason === 'stale-view';

export const isKnownPersonUnavailableError = (
	error: unknown
): error is ConsentRequestError =>
	error instanceof ConsentRequestError &&
	error.status === 422 &&
	error.reason === 'known-person-not-available';

export const isPoliciesUnconfiguredError = (
	error: unknown
): error is ConsentRequestError =>
	error instanceof ConsentRequestError && error.status === 404;

export const isSubjectConflictError = (
	error: unknown
): error is ConsentRequestError =>
	error instanceof ConsentRequestError &&
	error.status === 409 &&
	error.code === 'subject_conflict';

export const isIdentityConflictError = (
	error: unknown
): error is ConsentRequestError =>
	error instanceof ConsentRequestError &&
	error.status === 409 &&
	error.code === 'identity_conflict';

export const isKeyConflictError = (
	error: unknown
): error is ConsentRequestError =>
	error instanceof ConsentRequestError &&
	error.status === 409 &&
	error.code === 'conflict';

/** Errors on `/state` that may succeed on a retry (network, 5xx, 408, 429). */
export const isRetryableStateError = (error: unknown): boolean =>
	!(error instanceof ConsentRequestError) ||
	error.status >= 500 ||
	error.status === 408 ||
	error.status === 429;

export const rejectsWhole = (error: unknown): error is ConsentRequestError =>
	error instanceof ConsentRequestError &&
	TERMINAL_BATCH_STATUSES.has(error.status);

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
 * Whether storage, as read now, records what this tab holds apart from it
 * for `key`: the act left storage, or (for a copy in `unrecorded`) a write
 * that was stored changed it (`wrote`) or storage holds it settled. A
 * superseded refusal storage still holds is not recorded.
 */
export const recorded = (core: Core, key: string, wrote: boolean): boolean => {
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

export const forget = function forget(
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
export const releaseAfter = function releaseAfter(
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
export const mayUnstore = (
	core: Core,
	key: string,
	sharing: boolean
): boolean =>
	core.superseded.get(key) !== 'alone' || sharing || !core.localAhead;

/** Takes a superseded refusal out of storage in this write, if it may; forgotten once that write is stored. */
export const unstore = function unstore(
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
export const movesPerson = (core: Core, tx: OutboxTx): boolean =>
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
 * The answers a refusal storage holds would store: those stored with it
 * and those this tab learnt of (`core.answered`). Undefined when storage
 * holds them all, or the act is a superseded refusal or none.
 */
export const answersToStore = (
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
export const storeAnswered = function storeAnswered(
	core: Core,
	tx: OutboxTx
): void {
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

/**
 * Inside a write that stores a state read after this tab's answers:
 * refusals only those answered leave storage, and those they answered in
 * part store what they answered (`storeAnswered`).
 */
export const unstoreAnswered = function unstoreAnswered(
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

/** Storage reflects this tab's answers, but a refusal they answered does not store them yet (an earlier such write failed). */
export const answersBehind = (core: Core): boolean =>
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
export const transact = function transact<T>(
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

// ---------------------------------------------------------------------------
// Session bootstrap helpers

/** A signed test context selects the test namespace (§3.4 rule 10). */
export const isTestSession = (options: ConsentSessionOptions): boolean =>
	typeof options.testContext === 'string' && options.testContext.length > 0;

/** Without Web Locks: the clear generation's authority, if the browser has IndexedDB (§3.7 rule 6). */
export const epochFor = function epochFor(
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
		sdkPackage: options.sdkPackage,
		testContext: options.testContext ?? null,
	});
	// The inline script sends `/init` with the global `fetch` and no test
	// context, so a custom `fetch` or a test session never takes its answer.
	return options.fetch === undefined && !isTestSession(options)
		? withPagePrefetch(transport, options.backendURL)
		: transport;
};

export const transportFor = function transportFor(
	options: ConsentSessionOptions
): V2Transport | null {
	const transport = baseTransportFor(options);
	return transport && options.serverInit && !isTestSession(options)
		? withServerInit(transport, options.serverInit)
		: transport;
};

export const initialIdentity = (
	token: string | null | undefined
): { account: string | null; identityToken: string | null } =>
	typeof token === 'string' && token.length > 0
		? { account: accountOf(token), identityToken: token }
		: { account: null, identityToken: null };

export const initialCodeServices = (
	options: ConsentSessionOptions
): Readonly<Record<string, HasCondition<Purpose>>> | null =>
	options.codeServices ?? null;

export const initialExperimentExcluded = (
	layout: ExperimentArmLayout | undefined,
	initialExperiment: ExperimentAssignment | null | undefined
): boolean => layout !== undefined && !initialExperiment;

export const initialChoicePurposes = (
	options: ConsentSessionOptions
): readonly Purpose[] | undefined =>
	options.choicePurposes === undefined
		? undefined
		: canonicalChoicePurposes(options.choicePurposes);
