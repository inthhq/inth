import type { V3CommandsResponse } from '@inth/sdk-schema/v3';
import {
	V3_BATCH_MAX_BYTES,
	V3_SHOWN_MAX_PENDING,
} from '@inth/sdk-schema/v3-wire';

import type { OutboxTx, QueuedAct } from '../outbox';
import {
	backoffMs,
	isOpen,
	isRestrictive,
	planBatch,
	TAB_STALE_MS,
} from '../outbox';
import type { Fence } from '../sender-lock';
import {
	autoFlush,
	flushQuietly,
	joinSeenClears,
	whileWaiting,
} from './session-acts';
import {
	actsOf,
	answeredKeys,
	answersBehind,
	authorityFor,
	belongs,
	commitState,
	diagnostic,
	forget,
	inStorage,
	isDisposed,
	liftKey,
	mirrorable,
	ofAccount,
	ownStream,
	recorded,
	releaseAfter,
	restrictionKeys,
	sendable,
	sendAs,
	storeAnswered,
	storedAnswers,
	timerOf,
	transact,
	unconfigured,
	unstore,
	viewActs,
	withUnrecorded,
} from './session-core-helpers';
import { notify, recompute } from './session-mirror';
import {
	clearedSince,
	handleSendError,
	rejectAct,
	unrecord,
} from './session-sending-errors';
import {
	batchRequest,
	bodyOf,
	needsBody,
	prune,
	readRecord,
	releaseBodies,
	requestBytes,
} from './session-storage';
import {
	aloneCommit,
	currentGen,
	goAhead,
	nextGen,
	persistAfter,
	shareCommit,
	storedRevisionAt,
	syncStored,
} from './session-tabs';
import type {
	Core,
	InFlight,
	Posted,
	SendErrorLoop,
	Supersession,
} from './session-types';
import {
	BODY_WAIT_ATTEMPTS,
	LEASE_POLL_MS,
	MAX_BODY_RETRIES,
	MAX_STALE_VIEW_RETRIES,
} from './session-types';

/** Sends again after `ms`: acts wait on backoff, or a write this flush needed failed. */
const flushLater = function flushLater(core: Core, ms: number): void {
	timerOf(core)?.(() => autoFlush(core), ms);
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
				void flushQuietly(core);
			}
		}, ms);
	}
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
		await core.hooks.fetchState(
			core,
			core.identityToken === null ? 'device' : 'known-person'
		);
	} catch (error) {
		diagnostic(core, 'state-failed', error);
	}
	recompute(core);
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
export const watchOpenActs = function watchOpenActs(core: Core): void {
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
			void (async () => {
				await flushQuietly(core);
				watchOpenActs(core);
			})();
		}
	}, TAB_STALE_MS + 1);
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
		command.action !== 'opt-back-in' ||
		command.step !== 1 ||
		core.cancelledOptBackIns.has(command.requestId)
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
		const {
			acts: batch,
			passUntil,
			retryAt,
		} = planBatch(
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
			// A reload loses the original sender's timer. The normal flush
			// rechecks ownership, ordering and the deadline on every wake.
			const timer = timerOf(core);
			if (
				timer &&
				core.options.autoFlush !== false &&
				retryAt !== undefined &&
				(core.retryWakeAt === undefined || retryAt < core.retryWakeAt)
			) {
				core.retryWakeAt = retryAt;
				timer(
					() => {
						if (core.retryWakeAt === retryAt) {
							core.retryWakeAt = undefined;
							autoFlush(core);
						}
					},
					Math.max(1, retryAt - core.clock.nowMs())
				);
			}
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
	await core.hooks.refresh(core);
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
		await core.hooks.refresh(core);
	}
};

const sendOneBatch = async function sendOneBatch(
	core: Core,
	fence: Fence,
	sent: InFlight,
	state: {
		bodyRetries: Map<string, number>;
		loop: SendErrorLoop;
		refreshedArtifacts: Set<string>;
	}
): Promise<'continue' | 'done' | 'lost'> {
	const posted = await (sent.post ?? { kind: 'unstored' as const });
	if (posted.kind === 'lost') {
		return 'lost';
	}
	if (posted.kind === 'dropped' || posted.kind === 'unstored') {
		diagnostic(core, 'send-deferred', posted.kind);
	}
	if (posted.kind === 'dropped') {
		return 'done';
	}
	if (posted.kind === 'unstored') {
		flushLater(core, backoffMs(1));
		return 'done';
	}
	if (posted.kind === 'cleared') {
		// Another tab's clear that this tab's storage view does not show yet: its acts go with it.
		diagnostic(core, 'cleared', posted.gen);
		core.outbox.observeClear(posted.gen);
		recompute(core, { persist: false });
		return 'continue';
	}
	let response: V3CommandsResponse;
	try {
		response = await posted.response;
	} catch (error) {
		return handleSendError(core, fence, sent, error, state.loop);
	}
	const outcome = await transact(core, (tx) => ({
		held: fence.held(),
		...settleBatch(core, tx, fence, sent, response, state.bodyRetries),
	}));
	recompute(core, { persist: false });
	if (!outcome.settled) {
		return outcome.held ? 'done' : 'lost';
	}
	await refreshAfterBatch(
		core,
		fence,
		sent,
		response,
		outcome,
		state.loop,
		state.refreshedArtifacts
	);
	return 'continue';
};

/**
 * Sends this session's due batches one at a time, in queue order (FIFO per
 * stream, §3.7 rule 2). Acts of another subject, property or mode wait for
 * that session: a batch never carries this session's identity token or
 * transport for them. Each step re-checks the sender lock in the same
 * transaction that reads or changes the outbox, and stops once another tab
 * took it. Returns false when it stopped for that reason.
 */
const sendAll = async function sendAll(
	core: Core,
	fence: Fence
): Promise<boolean> {
	const { transport } = core;
	if (transport === null || unconfigured(core)) {
		return true;
	}
	const state = {
		bodyRetries: new Map<string, number>(),
		loop: {
			staleRetries: 0,
			subjectRotations: 0,
			tokenRefreshes: 0,
		},
		refreshedArtifacts: new Set<string>(),
	};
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
		const next = await sendOneBatch(core, fence, sent, state);
		if (next !== 'continue') {
			return next === 'done';
		}
	}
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

// Not stopped by `dispose()`: a press made just before it is still delivered. Start-up's own send stops.
export const flush = async function flush(core: Core): Promise<void> {
	if (core.transport === null) {
		return;
	}
	await whileWaiting(core, () => flushInOrder(core));
};
