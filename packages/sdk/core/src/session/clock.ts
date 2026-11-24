/**
 * The session clock (impl/sdk.md §3.4 "Clock"): `serverTime + (now − t0)`,
 * re-anchored on every `/init`. Acts carry `occurredAt` from it and the
 * client evaluates deadlines on it.
 */

export interface SessionClock {
	/** Current instant as UTC RFC 3339 with milliseconds. */
	now: () => string;
	/** Current time in epoch milliseconds on the server's timeline. */
	nowMs: () => number;
	/** The device's wall clock, the one timeline every tab shares (leases, heartbeats). */
	wallMs: () => number;
	/** Re-anchors to a server instant observed now. */
	anchor: (serverTime: string) => void;
}

/** A monotonic millisecond source; `performance.now` in browsers. */
export type MonotonicNow = () => number;

const defaultMonotonic = (): MonotonicNow => {
	const perf = (globalThis as { performance?: { now: () => number } })
		.performance;
	return perf ? () => perf.now() : () => Date.now();
};

export const createSessionClock = function createSessionClock(
	options: { monotonic?: MonotonicNow; wallClock?: () => number } = {}
): SessionClock {
	const monotonic = options.monotonic ?? defaultMonotonic();
	const wall = options.wallClock ?? Date.now;
	let base = wall();
	let t0 = monotonic();
	const nowMs = (): number => base + (monotonic() - t0);
	return {
		anchor(serverTime) {
			const parsed = Date.parse(serverTime);
			if (Number.isFinite(parsed)) {
				base = parsed;
				t0 = monotonic();
			}
		},
		now: () => new Date(nowMs()).toISOString(),
		nowMs,
		wallMs: () => wall(),
	};
};
