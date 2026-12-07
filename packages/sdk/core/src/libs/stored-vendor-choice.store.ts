/**
 * Device-local vendor refusal list stored under `<key>-vendors`, in a cookie
 * and in localStorage: the vendors a visitor switched off. The policies
 * session reads it on boot, writes it when code-declared vendor refusals are
 * saved, and removes it on "Accept all", "Reject all", clear, or when no
 * code-declared vendors remain refused.
 *
 * @internal
 */
import {
	hasLegacyNames,
	legacyReaders,
	preloadLegacyReaders,
} from '../session/legacy-read/legacy-readers';
import type { StorageConfig } from './cookie';
import { deleteCookieInEveryScope, writeCookie } from './cookie';
import { localStorageOf } from './local-storage.store';
import { resolveStorageKeys, storageKeyFamilies } from './storage-keys';
import { isValidVendorId } from './vendors';

/** Which browser stores a vendor choice write or removal may touch. @internal */
export interface StoredVendorChoiceTargets {
	readonly cookie?: boolean;
	readonly localStorage?: boolean;
}

/** Minimal stored vendor choice record matching `decodeVendorChoice`. @internal */
export interface StoredVendorChoiceInput {
	readonly confirmedAt: number;
	readonly denied: readonly string[];
	readonly subject?: {
		readonly externalId?: string;
		readonly identityProvider?: string;
		readonly subjectId?: string;
	};
}

/** Input for merging a partial vendor decision map onto `<key>-vendors`. @internal */
export interface MergeStoredVendorChoiceInput {
	readonly confirmedAt: number;
	readonly decisions: ReadonlyMap<string, boolean>;
	readonly fallbackConfirmedAt?: number;
	readonly fallbackDenied?: readonly string[] | null;
	readonly minConfirmedAt?: number;
	readonly now?: number;
	readonly subject?: StoredVendorChoiceInput['subject'];
}

const encodeSubjectCompact = function encodeSubjectCompact(
	subject: StoredVendorChoiceInput['subject']
): string[] {
	if (!subject) {
		return [];
	}
	const fields: string[] = [];
	if (subject.subjectId) {
		fields.push(`sid=${encodeURIComponent(subject.subjectId)}`);
	}
	if (subject.externalId) {
		fields.push(`eid=${encodeURIComponent(subject.externalId)}`);
	}
	if (subject.identityProvider) {
		fields.push(`idp=${encodeURIComponent(subject.identityProvider)}`);
	}
	return fields;
};

/**
 * Removes every stored copy of the vendor list: the configured key and each
 * older key family, in localStorage and in the cookie at every scope.
 *
 * @internal
 */
export const removeStoredVendorChoice = function removeStoredVendorChoice(
	config: StorageConfig | undefined,
	targets: StoredVendorChoiceTargets = {}
): void {
	if (typeof document === 'undefined') {
		return;
	}
	for (const family of storageKeyFamilies(resolveStorageKeys(config))) {
		if (targets.localStorage !== false) {
			try {
				localStorageOf()?.removeItem(family.vendors);
			} catch {
				// Blocked storage holds nothing to remove.
			}
		}
		if (targets.cookie !== false) {
			try {
				deleteCookieInEveryScope(family.vendors, config);
			} catch {
				// Blocked or unavailable document/location holds nothing to remove.
			}
		}
	}
};

/**
 * Writes the device-local vendor denial list under `<key>-vendors` in
 * localStorage (JSON) and in the compact cookie format `readStoredVendorChoice`
 * reads. Removes stored copies when `record.denied` is empty.
 *
 * @internal
 */
export const writeStoredVendorChoice = function writeStoredVendorChoice(
	record: StoredVendorChoiceInput,
	config: StorageConfig | undefined,
	targets: StoredVendorChoiceTargets = {}
): void {
	if (typeof document === 'undefined') {
		return;
	}
	const denied = [
		...new Set(record.denied.filter((id) => isValidVendorId(id))),
	].sort();
	if (denied.length === 0) {
		removeStoredVendorChoice(config, targets);
		return;
	}
	// A later merge reads this list back.
	void preloadLegacyReaders();
	const confirmedAt = Math.trunc(record.confirmedAt);
	const key = resolveStorageKeys(config).vendors;
	if (targets.localStorage !== false) {
		const payload: Record<string, unknown> = {
			confirmedAt,
			denied,
			version: 1,
		};
		if (record.subject && Object.keys(record.subject).length > 0) {
			payload.subject = { ...record.subject };
		}
		try {
			localStorageOf()?.setItem(key, JSON.stringify(payload));
		} catch {
			// Blocked or full storage; the cookie write still runs below.
		}
	}
	if (targets.cookie !== false) {
		const fields = [
			'v=1',
			`t=${confirmedAt}`,
			`d=${denied.map((id) => encodeURIComponent(id)).join('|')}`,
			...encodeSubjectCompact(record.subject),
		];
		try {
			writeCookie(key, fields.join('&'), config);
		} catch {
			// Blocked or unavailable document/location.
		}
	}
};

const addValidVendorIds = (
	target: Set<string>,
	ids: readonly string[]
): void => {
	for (const id of ids) {
		if (isValidVendorId(id)) {
			target.add(id);
		}
	}
};

/**
 * The legacy readers, when a stored list or clear epoch needs them. With
 * neither stored there is nothing to read. With one stored while they are
 * still loading (another tab wrote it since this page started, or this
 * page wrote it moments ago), this merge goes on from the list this page
 * holds, and a later one reads.
 */
const readersFor = (config: StorageConfig | undefined) => {
	if (typeof document === 'undefined') {
		return undefined;
	}
	if (
		legacyReaders.module === undefined &&
		hasLegacyNames(config, ['vendors', 'epoch'])
	) {
		void preloadLegacyReaders();
	}
	return legacyReaders.module;
};

const readStoredVendorBase = (
	input: MergeStoredVendorChoiceInput,
	config: StorageConfig | undefined,
	now: number
): {
	readonly confirmedAt: number;
	readonly denied: Set<string>;
	readonly subject: StoredVendorChoiceInput['subject'];
} => {
	const denied = new Set<string>();
	let storedEpoch = 0;
	let confirmedAt = Math.trunc(input.confirmedAt);
	let { subject } = input;
	let baseFromStorage = false;

	const readers = readersFor(config);
	if (readers) {
		const { readStoredClearEpoch, readStoredVendorChoice } = readers;
		storedEpoch = readStoredClearEpoch(config, now);
		const epoch = Math.max(storedEpoch, input.minConfirmedAt ?? 0);
		const existing = readStoredVendorChoice(config, now, undefined, epoch);
		if (existing?.ok) {
			baseFromStorage = true;
			addValidVendorIds(denied, existing.record.denied);
			confirmedAt = Math.max(confirmedAt, existing.record.confirmedAt);
			subject ??= existing.record.subject;
		}
	}

	const fallbackValid =
		storedEpoch === 0 || (input.fallbackConfirmedAt ?? 0) >= storedEpoch;
	if (!baseFromStorage && input.fallbackDenied && fallbackValid) {
		addValidVendorIds(denied, input.fallbackDenied);
	}

	return { confirmedAt, denied, subject };
};

/**
 * Merges a partial vendor decision map (`false` -> add refusal, `true` -> remove
 * refusal) onto the latest `<key>-vendors` stored on this device, then writes
 * back the merged denial list (or removes `<key>-vendors` when empty).
 *
 * Returns the resulting sorted denied list so the caller stays aligned with
 * cross-tab writes.
 *
 * @internal
 */
export const mergeStoredVendorChoice = function mergeStoredVendorChoice(
	input: MergeStoredVendorChoiceInput,
	config: StorageConfig | undefined,
	targets: StoredVendorChoiceTargets = {}
): readonly string[] {
	const useStorage = targets.cookie !== false || targets.localStorage !== false;
	const now = input.now ?? input.confirmedAt;
	const base = useStorage
		? readStoredVendorBase(input, config, now)
		: {
				confirmedAt: Math.trunc(input.confirmedAt),
				denied: new Set(
					(input.fallbackDenied ?? []).filter((id) => isValidVendorId(id))
				),
				subject: input.subject,
			};

	for (const [id, allowed] of input.decisions) {
		if (!isValidVendorId(id)) {
			continue;
		}
		if (allowed) {
			base.denied.delete(id);
		} else {
			base.denied.add(id);
		}
	}

	const denied = [...base.denied].sort();
	if (useStorage) {
		writeStoredVendorChoice(
			{
				confirmedAt: base.confirmedAt,
				denied,
				subject: base.subject,
			},
			config,
			targets
		);
	}
	return denied;
};
