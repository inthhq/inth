import { backoffMs } from '../outbox';
import { createTabLock, SENDER_LEASE_MS } from '../sender-lock';
import { diagnostic, ownStream, setTimerOf } from './session-core-helpers';
import { recompute } from './session-mirror';
import {
	keysWith,
	readRecord,
	receiptPrefix,
	receiptsIn,
	releaseBodies,
	removeKey,
	subjectReceipts,
	v3KeyOf,
} from './session-storage';
import { resetSession } from './session-tabs';
import type { Core } from './session-types';
import { EPOCH_COMMIT_ATTEMPTS } from './session-types';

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

const scheduleClearRetry = function scheduleClearRetry(
	core: Core,
	seq: number,
	attempt: number,
	runRetry: () => void
): void {
	const retry = () => {
		// A later clear stores a generation above this one; a page without IndexedDB stores none.
		if (seq === core.clearSeq && core.epoch !== null) {
			runRetry();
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
			scheduleClearRetry(core, seq, attempt, () => {
				void (async () => {
					try {
						await commitClear(core, seq, floor, attempt + 1);
					} catch (retryError) {
						diagnostic(core, 'clear-failed', retryError);
					}
				})();
			});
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

export const clearSession = async function clearSession(
	core: Core
): Promise<void> {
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

/** Without timers a failed clear commit is retried when the page next presses or flushes. */
export const resumeClear = function resumeClear(core: Core): void {
	const retry = core.clearRetry;
	core.clearRetry = null;
	retry?.();
};
