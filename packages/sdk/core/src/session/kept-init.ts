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

export interface StoredKeptInit {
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

/** Encodes a `/init` answer for inline storage inside record v4. */
export const encodeKeptInit = (
	key: string,
	view: V2View,
	offsetMs: number,
	wallMs: number
): StoredKeptInit => ({ k: key, o: offsetMs, t: wallMs, v: 1, view });

const upgradeLegacyKeptPolicy = (
	rawPolicy: Record<string, unknown>
): Record<string, unknown> | undefined => {
	const hasSettings =
		typeof rawPolicy.settings === 'object' && rawPolicy.settings !== null;
	const hasDuties =
		typeof rawPolicy.duties === 'object' && rawPolicy.duties !== null;
	if (!hasSettings && !hasDuties) {
		return undefined;
	}
	const hasLegacyConstraint =
		Array.isArray(rawPolicy.constraints) &&
		rawPolicy.constraints.some(
			(c: unknown) =>
				typeof c === 'object' &&
				c !== null &&
				(c as { requirement?: unknown }).requirement === 'objectable'
		);
	const hasLegacyRight =
		Array.isArray(rawPolicy.rights) &&
		rawPolicy.rights.some(
			(r: unknown) =>
				typeof r === 'object' && r !== null && Object.hasOwn(r, 'twoStepLift')
		);
	const hasLegacyOperation =
		Array.isArray(rawPolicy.operations) &&
		rawPolicy.operations.some(
			(op: unknown) =>
				typeof op === 'object' &&
				op !== null &&
				Array.isArray((op as { requires?: unknown }).requires) &&
				(op as { requires: unknown[] }).requires.includes('two-step-lift')
		);
	if (
		hasSettings &&
		!hasLegacyConstraint &&
		!hasLegacyRight &&
		!hasLegacyOperation
	) {
		return rawPolicy;
	}
	const { duties, ...restPolicy } = rawPolicy;
	const constraints = hasLegacyConstraint
		? (restPolicy.constraints as unknown[]).map((c: unknown) =>
				typeof c === 'object' &&
				c !== null &&
				(c as { requirement?: unknown }).requirement === 'objectable'
					? { ...(c as Record<string, unknown>), requirement: 'can-object' }
					: c
			)
		: restPolicy.constraints;
	const rights = hasLegacyRight
		? (restPolicy.rights as unknown[]).map((r: unknown) => {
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
	const operations = hasLegacyOperation
		? (restPolicy.operations as unknown[]).map((op: unknown) => {
				if (typeof op !== 'object' || op === null) {
					return op;
				}
				const rec = op as Record<string, unknown>;
				if (
					!Array.isArray(rec.requires) ||
					!rec.requires.includes('two-step-lift')
				) {
					return op;
				}
				return {
					...rec,
					requires: rec.requires.map((r) =>
						r === 'two-step-lift' ? 'two-step-opt-back-in' : r
					),
				};
			})
		: restPolicy.operations;
	return {
		...restPolicy,
		constraints,
		operations,
		rights,
		settings: hasSettings ? rawPolicy.settings : duties,
	};
};

const LEGACY_KEPT_WORDING_SLOTS: Readonly<Record<string, string>> = {
	'confirm.lift': 'confirm.opt-back-in',
	'confirm.lift.description': 'confirm.opt-back-in.description',
	'confirm.lift.yes': 'confirm.opt-back-in.yes',
	'control.lift': 'control.opt-back-in',
};

const upgradeLegacyKeptWording = (
	rawWording: unknown
): { changed: boolean; wording: unknown } => {
	if (typeof rawWording !== 'object' || rawWording === null) {
		return { changed: false, wording: rawWording };
	}
	const wording = rawWording as { slots?: unknown };
	if (!Array.isArray(wording.slots)) {
		return { changed: false, wording: rawWording };
	}
	const hasLegacy = wording.slots.some(
		(entry) =>
			Array.isArray(entry) &&
			typeof entry[0] === 'string' &&
			Object.hasOwn(LEGACY_KEPT_WORDING_SLOTS, entry[0])
	);
	if (!hasLegacy) {
		return { changed: false, wording: rawWording };
	}
	const present = new Set(
		wording.slots
			.filter(
				(e): e is [string, ...unknown[]] =>
					Array.isArray(e) && typeof e[0] === 'string'
			)
			.map((e) => e[0])
	);
	const slots = wording.slots.map((entry) => {
		if (!Array.isArray(entry) || typeof entry[0] !== 'string') {
			return entry;
		}
		const mapped = Object.hasOwn(LEGACY_KEPT_WORDING_SLOTS, entry[0])
			? LEGACY_KEPT_WORDING_SLOTS[entry[0]]
			: undefined;
		if (mapped !== undefined && !present.has(mapped)) {
			present.add(mapped);
			return [mapped, ...entry.slice(1)];
		}
		return entry;
	});
	return { changed: true, wording: { ...wording, slots } };
};

/**
 * Decodes a stored kept `/init` entry for `key`, or `undefined` when absent,
 * unreadable, for another key, older than seven days, or past its
 * `validUntil` on the server's timeline (device time plus the kept offset).
 */
export const decodeKeptInit = function decodeKeptInit(
	raw: unknown,
	key: string,
	wallMs: number
): KeptInit | undefined {
	const entry = raw as Partial<StoredKeptInit> | null | undefined;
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
	const rawWording = (entry.view as { wording?: unknown }).wording;
	const upgradedWording = upgradeLegacyKeptWording(rawWording);
	if (upgradedPolicy === rawPolicy && !upgradedWording.changed) {
		return { offsetMs: entry.o, view: entry.view };
	}
	const nextView: Record<string, unknown> = {
		...entry.view,
		policy: upgradedPolicy,
	};
	if (upgradedWording.changed) {
		nextView.wording = upgradedWording.wording;
	}
	return {
		offsetMs: entry.o,
		view: nextView as unknown as V2View,
	};
};

/**
 * Legacy reader for standalone `inth-init-policy` entries written by earlier
 * SDK versions. Current versions store `keptInit` inline on record v4.
 */
export const readKeptInit = function readKeptInit(
	store: KeyValueStore | null,
	key: string,
	wallMs: number
): KeptInit | undefined {
	if (store === null) {
		return undefined;
	}
	let entry: unknown;
	try {
		entry = JSON.parse(store.getItem(KEPT_INIT_KEY) ?? 'null');
	} catch {
		return undefined;
	}
	return decodeKeptInit(entry, key, wallMs);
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
