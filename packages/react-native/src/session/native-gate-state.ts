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
	RecordV4,
} from '../protocol/snapshot';
import type { ConsentSession } from './types';

/** Where the state goes: the native module's `setSessionGateState`. */
export type NativeGateSink = (state: string) => void | Promise<void>;

/** What {@link buildNativeGateState} needs besides the session. */
export interface NativeGateContext {
	/** Server clock minus device clock, in milliseconds. */
	readonly clockOffsetMs: number;
	/** The session clock's current instant. */
	readonly now: string;
	/** Semantics flags this SDK implements. */
	readonly semantics: readonly string[];
}

interface ServerNotice {
	readonly deliveredAt?: unknown;
	readonly scope?: unknown;
	readonly version?: unknown;
}

const serverNotices = function serverNotices(
	record: RecordV4
): readonly ServerNotice[] {
	const notices = (record.server as { notices?: unknown } | null)?.notices;
	return Array.isArray(notices) ? (notices as ServerNotice[]) : [];
};

/**
 * The gate state for the session as it is now.
 *
 * @param session - The session.
 * @param context - Clock and semantics.
 * @returns The payload `setSessionGateState` takes, before encoding.
 */
export const buildNativeGateState = function buildNativeGateState(
	session: ConsentSession,
	context: NativeGateContext
): NativeSessionGateState {
	const { policy, record } = session;
	const notices: Record<string, string> = {};
	for (const notice of serverNotices(record)) {
		if (
			notice.scope === 'device' &&
			typeof notice.version === 'string' &&
			typeof notice.deliveredAt === 'string'
		) {
			notices[notice.version] = notice.deliveredAt;
		}
	}
	for (const delivery of Object.values(record.deliveries)) {
		notices[delivery.version] ??= delivery.at;
	}
	const gates: Record<string, NativeSessionGate> = {};
	for (const [key, result] of session.gates) {
		gates[key] = {
			nextChangeAt: result.nextChangeAt,
			open: result.open,
			reasons: result.reasons.map((reason) => reason.kind),
		};
	}
	// The session keeps delivered objection routes to itself; a route is
	// delivered exactly when its objectable gate does not report it missing.
	const objectionRoutes = [
		...new Set(
			(policy?.constraints ?? [])
				.filter((constraint) => constraint.requirement === 'objectable')
				.map((constraint) => constraint.operation)
		),
	]
		.filter(
			(key) =>
				gates[key] !== undefined &&
				!gates[key].reasons.includes('objection-route-undelivered')
		)
		.sort();
	return {
		clockOffsetMs: context.clockOffsetMs,
		contract: 2,
		delivered: { notices, objectionRoutes },
		gates,
		policy,
		record,
		scope: 'device',
		semantics: context.semantics,
		state: session.state,
		status: session.status,
		subjectId: session.subjectId,
		v: 1,
		writtenAt: context.now,
	};
};

/**
 * Hand the native core the gate state now and after every session change,
 * skipping a state identical to the last one sent.
 *
 * @param session - The session.
 * @param sink - The native module's `setSessionGateState`.
 * @param context - Reads the clock and semantics at each change.
 * @param report - Told when the native side rejects a write.
 * @returns A function that stops the updates.
 */
export const connectNativeGate = function connectNativeGate(
	session: ConsentSession,
	sink: NativeGateSink,
	context: () => NativeGateContext,
	report?: (failure: unknown) => void
): () => void {
	const write = async (state: string): Promise<void> => {
		try {
			await sink(state);
		} catch (failure) {
			report?.(failure);
		}
	};
	let last: string | null = null;
	const push = (): void => {
		const state = buildNativeGateState(session, context());
		// The clock fields move on every read; only a change in what it gates is news.
		const key = JSON.stringify({
			...state,
			clockOffsetMs: null,
			writtenAt: null,
		});
		if (key === last) {
			return;
		}
		last = key;
		void write(JSON.stringify(state));
	};
	push();
	return session.subscribe(push);
};
