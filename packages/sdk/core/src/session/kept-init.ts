/**
 * The last `/init` answer a visitor with a stored choice saw, kept so the
 * next page's session can start from it before `/init` answers again, and
 * stay on it when `/init` fails (decision D7).
 *
 * Written only once the visitor has a stored choice, so a visitor who never
 * answered stores nothing. It holds the policy view the backend sent and
 * the clock offset at receipt, no visitor data. A copy past its
 * `validUntil`, older than seven days, or kept for another backend or
 * property is not used.
 *
 * @packageDocumentation
 * @internal
 */

import type { KeyValueStore } from './outbox';
import type { V2View } from './transport';

/** Storage key, as `main`'s browser cache used. */
export const KEPT_INIT_KEY = 'inth-init-policy';

/** Copies older than this are not used, whatever their `validUntil`. */
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

interface StoredKeptInit {
	v: 1;
	/** Backend and property the answer was for. */
	k: string;
	/** Device wall time when it was kept. */
	t: number;
	/** Server time minus device wall time when the answer arrived. */
	o: number;
	/** The answer. */
	view: V2View;
}

/** A kept answer, ready to start from. */
export interface KeptInit {
	view: V2View;
	/** Server time minus device wall time when the answer arrived. */
	offsetMs: number;
}

const upgradeLegacyKeptPolicy = (
	rawPolicy: Record<string, unknown>
): Record<string, unknown> | undefined => {
	if (typeof rawPolicy.settings === 'object' && rawPolicy.settings !== null) {
		return rawPolicy;
	}
	if (typeof rawPolicy.duties !== 'object' || rawPolicy.duties === null) {
		return undefined;
	}
	const { duties, ...restPolicy } = rawPolicy;
	const constraints = Array.isArray(restPolicy.constraints)
		? restPolicy.constraints.map((c: unknown) =>
				typeof c === 'object' &&
				c !== null &&
				(c as { requirement?: unknown }).requirement === 'objectable'
					? { ...(c as Record<string, unknown>), requirement: 'can-object' }
					: c
			)
		: restPolicy.constraints;
	const rights = Array.isArray(restPolicy.rights)
		? restPolicy.rights.map((r: unknown) => {
				if (typeof r !== 'object' || r === null) {
					return r;
				}
				const rec = r as Record<string, unknown>;
				if (!Object.hasOwn(rec, 'twoStepLift')) {
					return r;
				}
				const { twoStepLift, ...restRight } = rec;
				return Object.hasOwn(restRight, 'twoStepOptBackIn')
					? restRight
					: { ...restRight, twoStepOptBackIn: twoStepLift };
			})
		: restPolicy.rights;
	return {
		...restPolicy,
		constraints,
		rights,
		settings: duties,
	};
};

/**
 * The kept answer for `key`, or `undefined` when there is none, it is
 * unreadable, for another key, older than seven days, or past its
 * `validUntil` on the server's timeline (device time plus the kept offset).
 */
export const readKeptInit = function readKeptInit(
	store: KeyValueStore | null,
	key: string,
	wallMs: number
): KeptInit | undefined {
	if (store === null) {
		return undefined;
	}
	let entry: StoredKeptInit | null;
	try {
		entry = JSON.parse(
			store.getItem(KEPT_INIT_KEY) ?? 'null'
		) as StoredKeptInit | null;
	} catch {
		return undefined;
	}
	if (
		entry?.v !== 1 ||
		entry.k !== key ||
		typeof entry.o !== 'number' ||
		typeof entry.t !== 'number' ||
		typeof entry.view !== 'object' ||
		entry.view === null ||
		wallMs - entry.t >= MAX_AGE_MS
	) {
		return undefined;
	}
	const { validUntil } = entry.view as { validUntil?: string | null };
	if (
		typeof validUntil === 'string' &&
		!(wallMs + entry.o <= Date.parse(validUntil))
	) {
		return undefined;
	}
	const rawPolicy = (entry.view as { policy?: Record<string, unknown> }).policy;
	if (typeof rawPolicy !== 'object' || rawPolicy === null) {
		return undefined;
	}
	const upgradedPolicy = upgradeLegacyKeptPolicy(rawPolicy);
	if (!upgradedPolicy) {
		return undefined;
	}
	if (upgradedPolicy === rawPolicy) {
		return { offsetMs: entry.o, view: entry.view };
	}
	return {
		offsetMs: entry.o,
		view: {
			...entry.view,
			policy: upgradedPolicy,
		} as V2View,
	};
};

/** Keeps `view` for `key`. Blocked or full storage keeps nothing. */
export const writeKeptInit = function writeKeptInit(
	store: KeyValueStore | null,
	key: string,
	view: V2View,
	offsetMs: number,
	wallMs: number
): void {
	if (store === null) {
		return;
	}
	const entry: StoredKeptInit = { k: key, o: offsetMs, t: wallMs, v: 1, view };
	try {
		store.setItem(KEPT_INIT_KEY, JSON.stringify(entry));
	} catch {
		// The next page waits for `/init`.
	}
};

/** Drops the kept answer. */
export const dropKeptInit = function dropKeptInit(
	store: KeyValueStore | null
): void {
	try {
		store?.removeItem(KEPT_INIT_KEY);
	} catch {
		// Nothing to do.
	}
};
