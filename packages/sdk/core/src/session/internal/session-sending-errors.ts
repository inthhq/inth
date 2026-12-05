import { digest } from '@inth/policy-packs/digest';
import type { Envelope } from '@inth/policy-packs/envelope';
import type { ActorInfo, Observed, Scope } from '@inth/policy-packs/state';
import type { V3WireCommand } from '@inth/sdk-schema/v3';
import {
	emptyV3State,
	V3_ENVELOPE_BODY_MAX_BYTES,
} from '@inth/sdk-schema/v3-wire';

import { warnInDevelopment } from '../../libs/is-production';
import { accountOf } from '../identity';
import type { OutboxTx, QueuedAct, QueuedActView } from '../outbox';
import {
	backoffMs,
	EXPANDING_RETRY_WINDOW_MS,
	isOpen,
	isRestrictive,
	jsonBytes,
} from '../outbox';
import { emptyRecordV4 } from '../record-v4.model';
import type { Fence } from '../sender-lock';
import { SENDER_CONTENTION_MS } from '../sender-lock';
import type { ConsentRequestError } from '../transport';
import { autoFlush } from './session-acts';
import {
	belongs,
	confirmedRevisions,
	diagnostic,
	inStorage,
	isDisposed,
	isIdentityConflictError,
	isIdentityTokenError,
	isKeyConflictError,
	isKnownPersonUnavailableError,
	isPoliciesUnconfiguredError,
	isStaleViewError,
	isSubjectConflictError,
	refreshServer,
	rejectsWhole,
	releaseAfter,
	timerOf,
	transact,
	unconfigured,
	wait,
} from './session-core-helpers';
import { notify, recompute } from './session-mirror';
import {
	bodyOf,
	persistBodies,
	readRecord,
	releaseBodies,
	removeKey,
	v3KeyOf,
} from './session-storage';
import { syncStored } from './session-tabs';
import type { Core, InFlight, SendErrorLoop } from './session-types';
import { MAX_STALE_VIEW_RETRIES } from './session-types';

/** Never retried; a restrictive act stays applied in the mirror (§3.6 rule 4). */
export const rejectAct = function rejectAct(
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

/** Whether this session was cleared since the batch went out. */
export const clearedSince = (core: Core, sent: InFlight): boolean =>
	core.clearGen !== sent.clearGen || core.resets !== sent.resets;

/**
 * Changes to acts storage holds that storage did not take (`unrecorded`).
 * An acknowledgement carries no generation here: no stored state holds
 * it. One whose answer's state this tab did not take stays applied until
 * a later read (§3.7 rule 6).
 */
export const unrecord = function unrecord(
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

export const markPoliciesUnconfigured = function markPoliciesUnconfigured(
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

export const clearIdentityState = function clearIdentityState(
	core: Core
): void {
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

export const tryRefreshIdentityToken = async function tryRefreshIdentityToken(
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

export const failIdentityToken = function failIdentityToken(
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

export const markKnownPersonUnavailable = function markKnownPersonUnavailable(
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

export const applyRotatedSubject = function applyRotatedSubject(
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

export const rotateDeadSubject = async function rotateDeadSubject(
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
	await core.hooks.refresh(core);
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

export const handleSendError = async function handleSendError(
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
		await core.hooks.fetchState(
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
