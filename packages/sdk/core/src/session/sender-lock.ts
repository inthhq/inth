/**
 * Cross-tab locks (impl/sdk.md §3.7 rule 6): `navigator.locks` when the
 * browser has it, else a lease in storage that other tabs see. With Web
 * Locks the session holds two: the sender lock (one batch in flight, held
 * across a request) and the store lock (held for each synchronous
 * read-modify-write of the shared outbox and record). Without them only
 * the sender lease exists, and it is advisory: each tab writes only its own
 * outbox document, so two holders at once can at worst send an act twice.
 * Lock names carry the outbox key, so a test session has its own.
 *
 * A lease is claimed by writing a unique owner with a fencing token one
 * above every token seen, waiting out a contention window and reading it
 * back: of two tabs that both saw it free, usually only the last writer
 * still finds itself. Every later step re-reads the lease and goes on only
 * while owner and token are still its own. A released lease keeps its
 * token, so tokens only grow. When the lease cannot be written this time,
 * the body runs in this session alone with a private fence: it may send
 * only acts no other tab can see.
 */

import type { KeyValueStore } from './outbox';

export interface LockManagerLike {
	request: (name: string, callback: () => Promise<void>) => Promise<unknown>;
}

/** How long a sender lease lasts without renewal. */
export const SENDER_LEASE_MS = 10_000;
/** How long a store lease lasts: it covers one synchronous change. */
export const STORE_LEASE_MS = 2000;
/** How long a claimant waits before reading its claim back. */
export const SENDER_CONTENTION_MS = 30;

interface Lease {
	owner: string;
	token: number;
	until: number;
}

export type LockMode = 'locks' | 'lease' | 'memory';

export interface Fence {
	/** Whether this holder still holds the lock (always, under `navigator.locks` or in memory). */
	held: () => boolean;
	/** False when the lease could not be written: only this tab's unsaved acts may be sent. */
	shared: boolean;
}

export interface TabLock {
	/**
	 * Runs `body` as the only holder. Returns false when another tab holds
	 * the lease; `retryAt` is then when it lapses.
	 */
	run: (body: (fence: Fence) => Promise<void> | void) => Promise<boolean>;
	retryAt: () => number;
	mode: () => LockMode;
}

export const defaultLocks = (): LockManagerLike | null => {
	try {
		const nav = (globalThis as { navigator?: { locks?: LockManagerLike } })
			.navigator;
		return nav?.locks ?? null;
	} catch {
		return null;
	}
};

const readLease = function readLease(
	store: KeyValueStore,
	key: string
): Lease | null {
	try {
		const raw = store.getItem(key);
		const value = raw === null ? null : (JSON.parse(raw) as Lease);
		return value !== null &&
			typeof value.owner === 'string' &&
			typeof value.until === 'number'
			? { ...value, token: typeof value.token === 'number' ? value.token : 0 }
			: null;
	} catch {
		return null;
	}
};

const ALWAYS: Fence = { held: () => true, shared: true };
const PRIVATE: Fence = { held: () => true, shared: false };

export interface TabLockOptions {
	name: string;
	locks: LockManagerLike | null;
	store: KeyValueStore | null;
	owner: string;
	now: () => number;
	/** Waits out the contention window. */
	pause: (ms: number) => Promise<void>;
	/** Schedules a lease renewal; `null` renews only when the holder checks. */
	setTimer: ((run: () => void, ms: number) => unknown) | null;
	leaseMs: number;
}

export const createTabLock = function createTabLock(
	options: TabLockOptions
): TabLock {
	const { locks, store, owner, now, leaseMs } = options;
	// Called bare: the browser's own `setTimeout` throws when it is called as a method of `options`.
	const { setTimer } = options;
	const leaseKey = `${options.name}-lease`;
	let mode: LockMode = locks === null ? 'lease' : 'locks';
	if (store === null && locks === null) {
		mode = 'memory';
	}
	const shared = mode === 'memory' ? ALWAYS : PRIVATE;
	let highest = 0;
	let blockedUntil = 0;
	let chain: Promise<void> = Promise.resolve();
	const read = (): Lease | null => {
		const lease = store === null ? null : readLease(store, leaseKey);
		highest = Math.max(highest, lease?.token ?? 0);
		return lease;
	};
	const write = (lease: Lease): boolean => {
		try {
			store?.setItem(leaseKey, JSON.stringify(lease));
			return true;
		} catch {
			return false;
		}
	};
	const inMemory = async (
		body: (fence: Fence) => Promise<void> | void,
		fence: Fence
	) => {
		const previous = chain;
		let done: () => void = () => undefined;
		chain = new Promise<void>((resolve) => {
			done = resolve;
		});
		try {
			await previous;
			await body(fence);
		} finally {
			done();
		}
		return true;
	};
	return {
		mode: () => mode,
		retryAt: () => blockedUntil,
		async run(body) {
			if (mode === 'locks' && locks !== null) {
				let entered = false;
				try {
					await locks.request(options.name, async () => {
						entered = true;
						await body(ALWAYS);
					});
				} catch (error) {
					// Web Locks refused (an opaque origin, which has no storage either): nothing is shared to guard.
					if (entered || store !== null) {
						throw error;
					}
					return inMemory(body, ALWAYS);
				}
				return true;
			}
			if (mode === 'memory' || store === null) {
				return inMemory(body, shared);
			}
			const seen = read();
			if (seen !== null && seen.owner !== owner && seen.until > now()) {
				blockedUntil = seen.until;
				return false;
			}
			const token = highest + 1;
			if (!write({ owner, token, until: now() + leaseMs })) {
				// The lease can't be written now: this session sends only what no other tab sees.
				return inMemory(body, PRIVATE);
			}
			await options.pause(SENDER_CONTENTION_MS);
			const claimed = read();
			if (claimed?.owner !== owner || claimed.token !== token) {
				blockedUntil = claimed?.until ?? now();
				return false;
			}
			let done = false;
			// A lapsed lease is lost even before another tab claims it: that tab may be about to.
			const live = (): boolean => {
				const lease = read();
				return (
					lease?.owner === owner && lease.token === token && lease.until > now()
				);
			};
			const renew = () => {
				if (done || !live()) {
					return;
				}
				write({ owner, token, until: now() + leaseMs });
				setTimer?.(renew, leaseMs / 3);
			};
			setTimer?.(renew, leaseMs / 3);
			try {
				await body({
					held: () => {
						if (!live()) {
							return false;
						}
						write({ owner, token, until: now() + leaseMs });
						return true;
					},
					shared: true,
				});
			} finally {
				done = true;
				// Only a lease still live is released: a lapsed one may be another tab's by now.
				if (live()) {
					// Released, token kept: the next claimant's token is higher.
					write({ owner, token, until: 0 });
				}
			}
			return true;
		},
	};
};
