/**
 * What the native core stores for its pre-JS gate (impl/sdk.md §4.7).
 *
 * Ad and analytics SDKs read permission on the main thread before
 * JavaScript starts. Under contract 2 the session that decides runs in
 * JavaScript, so after every change it hands the native core the last
 * `ClientPolicy`, record v4 and the rest of the gate's input, and the gates
 * it computed. See {@link NativeSessionGateState} for how a native reader
 * uses them.
 */

import type {
	NativeSessionGate,
	NativeSessionGateState,
} from '../protocol/consent-snapshot.model';
import type { ConsentSession } from './types';

/**
 * Where the state goes: the native module's `setSessionGateState`, with its
 * `clearSessionGateState` as `clear` when the binary has one. `clear`
 * removes the contract-2 state, so the pre-JS gate reads contract 1 again.
 */
export type NativeGateSink = ((state: string) => void | Promise<void>) & {
	readonly clear?: () => void | Promise<void>;
};

/** What {@link buildNativeGateState} needs besides the session. */
export interface NativeGateContext {
	/** Server clock minus device clock, in milliseconds. */
	readonly clockOffsetMs: number;
	/** The session clock's current instant, used before the first policy. */
	readonly now: string;
	/** Semantics flags this SDK implements. */
	readonly semantics: readonly string[];
}

/**
 * The gate state for the session as it is now.
 *
 * `state`, `delivered` and `writtenAt` are the session's own gate input:
 * grants of a scope still being read are left out and observed signals are
 * applied, so `gate(key, …)` over them at `writtenAt` gives `gates[key]`.
 *
 * @param session - The session.
 * @param context - Clock and semantics.
 * @returns The payload `setSessionGateState` takes, before encoding.
 */
export const buildNativeGateState = function buildNativeGateState(
	session: ConsentSession,
	context: NativeGateContext
): NativeSessionGateState {
	const { policy } = session;
	const input = session.gateInput?.input;
	// Adapter records (a TC string, say) are no gate input: native keeps
	// this state on disk for the pre-JS gate, which never reads them, so
	// they are left out. The buckets stay, empty, so the shape does not move.
	const state = {
		...(input?.state ?? session.state),
		adapters: { device: {}, 'known-person': {} },
	};
	const record = {
		...session.record,
		server: session.record.server && {
			...session.record.server,
			adapters: { device: [], 'known-person': [] },
		},
	};
	const gates: Record<string, NativeSessionGate> = {};
	for (const [key, result] of session.gates) {
		gates[key] = {
			nextChangeAt: result.nextChangeAt,
			open: result.open,
			reasons: result.reasons.map((reason) => reason.kind),
		};
	}
	return {
		clockOffsetMs: context.clockOffsetMs,
		contract: 2,
		delivered: {
			notices: { ...input?.delivered.notices },
			objectionRoutes: [...(input?.delivered.objectionRoutes ?? [])].sort(),
		},
		gates,
		hold: session.gateInput?.hold ?? null,
		policy,
		record,
		scope: 'device',
		semantics: input?.semantics ?? context.semantics,
		state,
		status: session.status,
		subjectId: session.subjectId,
		v: 1,
		writtenAt: input?.at ?? context.now,
	};
};

/** Longest wait between retries of a failed native write. */
const MAX_RETRY_MS = 60_000;

/** What {@link connectNativeGate} reports and schedules with. */
export interface NativeGateWriter {
	/** Told when the native side rejects a write; the write is retried. */
	readonly report?: (failure: unknown) => void;
	/** Told once when a session on contract 1 finds no `clear` to call. */
	readonly reportUnclearable?: () => void;
	/** Schedules a retry. Default: `setTimeout`. */
	readonly setTimer?: (run: () => void, ms: number) => () => void;
}

const defaultTimer = (run: () => void, ms: number): (() => void) => {
	const id = setTimeout(run, ms);
	return () => {
		clearTimeout(id);
	};
};

/** One native sink's writes, whichever session makes them. */
interface Lane {
	/** The writer allowed to start writes; a newer connection replaces it. */
	owner: object | null;
	/** Settles once the write in flight, from any writer, has; `null` while none is. */
	settled: Promise<void> | null;
	/** Gates native may hold open: the last acknowledged state's, and any failed write's since, from any writer. */
	exposed: ReadonlySet<string>;
}

const lanes = new WeakMap<NativeGateSink, Lane>();

interface Write {
	readonly key: string;
	/** The JSON to set, or `null` to clear. */
	readonly json: string | null;
	/** Open gates by key, as the write leaves them. */
	readonly open: ReadonlySet<string>;
}

const CLEAR: Write = { json: null, key: 'clear', open: new Set() };

const writeOf = (state: NativeSessionGateState): Write => ({
	json: JSON.stringify(state),
	// The clock fields move on every read; only a change in what it gates is news.
	key: JSON.stringify({ ...state, clockOffsetMs: null, writtenAt: null }),
	open: new Set(
		Object.entries(state.gates)
			.filter(([, gate]) => gate.open)
			.map(([gateKey]) => gateKey)
	),
});

/** One writer on a sink's lane. */
interface LaneWriter {
	/** The write waiting, else the one in flight, else the last acknowledged. */
	readonly latest: () => Write | null;
	readonly send: (write: Write) => void;
	readonly stop: () => void;
}

/**
 * Take over `sink`'s lane: writes go one at a time in the order they were
 * sent, only the latest waiting is written, a rejected write is retried
 * with backoff, and one that closes a gate native may hold open goes as
 * soon as the write in flight settles. A newer writer on the same sink
 * replaces this one, which then starts no more writes.
 */
const takeLane = function takeLane(
	sink: NativeGateSink,
	writer: NativeGateWriter
): LaneWriter {
	const setTimer = writer.setTimer ?? defaultTimer;
	let lane = lanes.get(sink);
	if (lane === undefined) {
		lane = { exposed: new Set(), owner: null, settled: null };
		lanes.set(sink, lane);
	}
	const own = lane;
	const owner = {};
	own.owner = owner;
	let acknowledged: Write | null = null;
	let sending: Write | null = null;
	let waiting: Write | null = null;
	let cancelRetry: (() => void) | null = null;
	let failures = 0;
	let stopped = false;
	/** Whether `write` closes a gate native may hold open, or clears. */
	const restricts = (write: Write | null): boolean =>
		write !== null &&
		(write === CLEAR || [...own.exposed].some((key) => !write.open.has(key)));
	const pump = async (): Promise<void> => {
		const write = waiting;
		if (stopped || own.owner !== owner || sending !== null || write === null) {
			return;
		}
		if (cancelRetry !== null) {
			if (!restricts(write)) {
				return;
			}
			cancelRetry();
			cancelRetry = null;
		}
		waiting = null;
		if (write.key === acknowledged?.key) {
			return;
		}
		sending = write;
		let failed = false;
		const previous = own.settled;
		// Behind another writer's write in flight on this sink, else at once.
		const attempt = (async () => {
			if (previous !== null) {
				await previous;
			}
			await (write.json === null ? sink.clear?.() : sink(write.json));
		})();
		const settled = (async () => {
			try {
				await attempt;
			} catch {
				// Settled either way; the writer that made it handles the failure.
			}
		})();
		own.settled = settled;
		try {
			await attempt;
			acknowledged = write;
			own.exposed = write.open;
			failures = 0;
		} catch (failure) {
			failed = true;
			own.exposed = new Set([...own.exposed, ...write.open]);
			writer.report?.(failure);
			waiting ??= write;
			failures += 1;
		} finally {
			sending = null;
			if (own.settled === settled) {
				own.settled = null;
			}
		}
		if (!failed || restricts(waiting === write ? null : waiting)) {
			await pump();
		} else if (!stopped) {
			cancelRetry = setTimer(
				() => {
					cancelRetry = null;
					void pump();
				},
				Math.min(MAX_RETRY_MS, 1000 * 2 ** (failures - 1))
			);
		}
	};
	return {
		latest: () => waiting ?? sending ?? acknowledged,
		send(write) {
			waiting = write;
			void pump();
		},
		stop() {
			stopped = true;
			cancelRetry?.();
			cancelRetry = null;
		},
	};
};

/**
 * Hand the native core one gate state on `sink`'s lane, retried with
 * backoff until native acknowledges it or a newer writer takes the lane.
 *
 * @param sink - The native module's `setSessionGateState`.
 * @param state - The state to write.
 * @param writer - Failure reports and retry timer.
 * @returns A function that stops the retries.
 */
export const writeNativeGateOnce = function writeNativeGateOnce(
	sink: NativeGateSink,
	state: NativeSessionGateState,
	writer: NativeGateWriter = {}
): () => void {
	const lane = takeLane(sink, writer);
	lane.send(writeOf(state));
	return lane.stop;
};

/**
 * Hand the native core the gate state now and after every session change.
 *
 * Writes go one at a time per sink in the order they were built, and only
 * the latest one waiting is sent, so an older state never lands after a
 * newer one, also across sessions: a newer connection on the same sink
 * replaces the older writer, and its first write waits for the older one's
 * write in flight. A write counts once native acknowledged it; a rejected
 * write is retried with backoff, and a state is skipped only when native
 * already acknowledged that same state. A state that closes a gate the last
 * acknowledged one left open does not wait for a retry's backoff: it goes
 * as soon as the write in flight settles. When a session is on contract 1,
 * native's contract-2 state is cleared.
 *
 * @param session - The session.
 * @param sink - The native module's `setSessionGateState`.
 * @param context - Reads the clock and semantics at each change.
 * @param writer - Failure reports and retry timer.
 * @returns A function that stops the updates.
 */
export const connectNativeGate = function connectNativeGate(
	session: ConsentSession,
	sink: NativeGateSink,
	context: () => NativeGateContext,
	writer: NativeGateWriter = {}
): () => void {
	const lane = takeLane(sink, writer);
	let unclearableReported = false;
	const push = (): void => {
		if (session.contract === 1) {
			if (sink.clear === undefined) {
				if (!unclearableReported) {
					unclearableReported = true;
					writer.reportUnclearable?.();
				}
				return;
			}
			if (CLEAR !== lane.latest()) {
				lane.send(CLEAR);
			}
			return;
		}
		const write = writeOf(buildNativeGateState(session, context()));
		if (write.key !== lane.latest()?.key) {
			lane.send(write);
		}
	};
	push();
	const unsubscribe = session.subscribe(push);
	return () => {
		lane.stop();
		unsubscribe();
	};
};
