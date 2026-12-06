/**
 * Structural validation helpers shared by the record readers.
 *
 * Deterministic and side-effect free. Choice and notice timestamps must be
 * finite, non-negative safe integers in epoch milliseconds no later than the
 * supplied `now`. Durable opt-out timestamps are never rejected for being in
 * the future so a slow device clock does not drop a backend-stamped record.
 *
 * @internal
 */

import {
	OPT_OUT_HOLDERS,
	OPT_OUT_METHODS,
	OPT_OUT_RIGHTS,
} from '@inth/sdk-schema/types';
import type {
	OptOutDeviceRow,
	OptOutHolder,
	OptOutMethod,
	OptOutRecord,
} from '@inth/sdk-schema/types';

import { OPTIONAL_CONSENT_CATEGORIES } from './types';
import type {
	CategoryDecision,
	ChoiceBasis,
	ExplicitChoice,
	NoticeDismissal,
	OptionalConsentCategory,
} from './types';

/** One structural problem found while reading a record. */
export interface RecordIssue {
	code:
		| 'not-an-object'
		| 'unsupported-version'
		| 'unknown-key'
		| 'out-of-scope'
		| 'invalid-boolean'
		| 'invalid-timestamp'
		| 'future-timestamp'
		| 'invalid-fingerprint'
		| 'invalid-identifier'
		| 'invalid-basis'
		| 'invalid-value';
	path: string;
}

/** Largest epoch millisecond value `Date` can represent. */
const MAX_DATE_MS = 8_640_000_000_000_000;

const OPTIONAL_CATEGORY_SET: ReadonlySet<string> = new Set(
	OPTIONAL_CONSENT_CATEGORIES
);

export const isOptionalConsentCategory = function isOptionalConsentCategory(
	value: string
): value is OptionalConsentCategory {
	return OPTIONAL_CATEGORY_SET.has(value);
};

/**
 * Plain object with a plain or null prototype. Class instances and objects
 * with a custom prototype are rejected so inherited fields cannot pose as
 * record data.
 */
export const isPlainRecord = function isPlainRecord(
	value: unknown
): value is Record<string, unknown> {
	if (typeof value !== 'object' || value === null || Array.isArray(value)) {
		return false;
	}
	const prototype = Object.getPrototypeOf(value) as unknown;
	return prototype === Object.prototype || prototype === null;
};

/** All own string keys, including non-enumerable category fields. */
export const ownKeys = function ownKeys(
	value: Record<string, unknown>
): string[] {
	return Object.getOwnPropertyNames(value);
};

/** Own property value, or `undefined` when the key is inherited or absent. */
export const ownValue = function ownValue(
	value: Record<string, unknown>,
	key: string
): unknown {
	return Object.hasOwn(value, key) ? value[key] : undefined;
};

export const isValidTimestamp = function isValidTimestamp(
	value: unknown
): value is number {
	return (
		typeof value === 'number' &&
		Number.isSafeInteger(value) &&
		value >= 0 &&
		value <= MAX_DATE_MS
	);
};

/**
 * Checks an epoch-millisecond timestamp. Returns the issue code when the
 * value is unusable, or `null` when it is valid.
 */
export const checkTimestamp = function checkTimestamp(
	value: unknown,
	now: number
): RecordIssue['code'] | null {
	if (!isValidTimestamp(value)) {
		return 'invalid-timestamp';
	}
	if (value > now) {
		return 'future-timestamp';
	}
	return null;
};

export const isNonEmptyString = function isNonEmptyString(
	value: unknown
): value is string {
	return typeof value === 'string' && value.length > 0;
};

const normalizeBasis = function normalizeBasis(
	value: unknown,
	path: string,
	issues: RecordIssue[]
): ChoiceBasis | null {
	if (!isPlainRecord(value)) {
		issues.push({ code: 'invalid-basis', path });
		return null;
	}
	const kind = ownValue(value, 'kind');
	if (kind === 'choice-v1') {
		const fingerprint = ownValue(value, 'fingerprint');
		if (!isNonEmptyString(fingerprint)) {
			issues.push({ code: 'invalid-fingerprint', path: `${path}.fingerprint` });
			return null;
		}
		return { fingerprint, kind };
	}
	if (kind === 'legacy-v2') {
		const materialFingerprint = ownValue(value, 'materialFingerprint');
		if (materialFingerprint === undefined) {
			return { kind };
		}
		if (!isNonEmptyString(materialFingerprint)) {
			issues.push({
				code: 'invalid-fingerprint',
				path: `${path}.materialFingerprint`,
			});
			return null;
		}
		return { kind, materialFingerprint };
	}
	issues.push({ code: 'invalid-basis', path: `${path}.kind` });
	return null;
};

const normalizeDecision = function normalizeDecision(
	input: unknown,
	path: string,
	now: number,
	issues: RecordIssue[]
): CategoryDecision | null {
	if (!isPlainRecord(input)) {
		issues.push({ code: 'not-an-object', path });
		return null;
	}
	const value = ownValue(input, 'value');
	if (typeof value !== 'boolean') {
		issues.push({ code: 'invalid-boolean', path: `${path}.value` });
	}
	const confirmedAt = ownValue(input, 'confirmedAt');
	const timestampIssue = checkTimestamp(confirmedAt, now);
	if (timestampIssue) {
		issues.push({ code: timestampIssue, path: `${path}.confirmedAt` });
	}
	const basis = normalizeBasis(
		ownValue(input, 'basis'),
		`${path}.basis`,
		issues
	);
	if (
		typeof value !== 'boolean' ||
		typeof confirmedAt !== 'number' ||
		timestampIssue ||
		!basis
	) {
		return null;
	}
	return { basis, confirmedAt, value };
};

/**
 * Result of validating a v3 in-memory record. The whole record is rejected
 * on any structural issue; grants are never salvaged from a broken record.
 */
export type ValidationResult<RecordType> =
	| { ok: true; record: RecordType }
	| { ok: false; issues: RecordIssue[] };

/**
 * Validates a version 3 explicit choice. Unknown versions never fall
 * through to the legacy reader.
 */
export const validateExplicitChoice = function validateExplicitChoice(
	input: unknown,
	now: number
): ValidationResult<ExplicitChoice> {
	const issues: RecordIssue[] = [];
	if (!isPlainRecord(input)) {
		return { issues: [{ code: 'not-an-object', path: '' }], ok: false };
	}
	if (ownValue(input, 'version') !== 3) {
		return {
			issues: [{ code: 'unsupported-version', path: 'version' }],
			ok: false,
		};
	}
	const inputCategories = ownValue(input, 'categories');
	if (!isPlainRecord(inputCategories)) {
		return {
			issues: [{ code: 'not-an-object', path: 'categories' }],
			ok: false,
		};
	}

	const categories: ExplicitChoice['categories'] = {};
	for (const key of ownKeys(inputCategories)) {
		const normalizedKey = key === 'measurement' ? 'analytics' : key;
		if (!isOptionalConsentCategory(normalizedKey)) {
			issues.push({ code: 'unknown-key', path: `categories.${key}` });
			continue;
		}
		const decision = normalizeDecision(
			inputCategories[key],
			`categories.${key}`,
			now,
			issues
		);
		if (decision && (key === 'analytics' || !categories[normalizedKey])) {
			categories[normalizedKey] = decision;
		}
	}

	if (issues.length > 0) {
		return { issues, ok: false };
	}
	return { ok: true, record: { categories, version: 3 } };
};

/** Validates a version 1 notice dismissal. */
export const validateNoticeDismissal = function validateNoticeDismissal(
	input: unknown,
	now: number
): ValidationResult<NoticeDismissal> {
	if (!isPlainRecord(input)) {
		return { issues: [{ code: 'not-an-object', path: '' }], ok: false };
	}
	if (ownValue(input, 'version') !== 1) {
		return {
			issues: [{ code: 'unsupported-version', path: 'version' }],
			ok: false,
		};
	}
	const issues: RecordIssue[] = [];
	const dismissedAt = ownValue(input, 'dismissedAt');
	const fingerprint = ownValue(input, 'fingerprint');
	const timestampIssue = checkTimestamp(dismissedAt, now);
	if (timestampIssue) {
		issues.push({ code: timestampIssue, path: 'dismissedAt' });
	}
	if (!isNonEmptyString(fingerprint)) {
		issues.push({ code: 'invalid-fingerprint', path: 'fingerprint' });
	}
	if (issues.length > 0) {
		return { issues, ok: false };
	}
	return {
		ok: true,
		record: {
			dismissedAt: dismissedAt as number,
			fingerprint: fingerprint as string,
			version: 1,
		},
	};
};

const OPT_OUT_KEYS = [
	'rights',
	'method',
	'recordedAt',
	'heldBy',
	'categories',
] as const;
const OPT_OUT_ANSWER_KEYS = [...OPT_OUT_KEYS, 'device'] as const;
// An older backend also sent `writtenAt`. It is accepted and ignored.
const OPT_OUT_DEVICE_KEYS = ['rights', 'writtenAt'] as const;
const OPT_OUT_METHOD_SET: ReadonlySet<string> = new Set(OPT_OUT_METHODS);
const OPT_OUT_HOLDER_SET: ReadonlySet<string> = new Set(OPT_OUT_HOLDERS);

/**
 * Reads a list of unique names from `allowed`, returned in the order of
 * `allowed`. Pushes an issue for a value that is not an array, and for each
 * unknown or repeated entry.
 */
const readNameList = function readNameList<Name extends string>(
	raw: unknown,
	path: string,
	allowed: readonly Name[],
	issues: RecordIssue[]
): Name[] {
	if (!Array.isArray(raw)) {
		issues.push({ code: 'not-an-object', path });
		return [];
	}
	const seen = new Set<unknown>();
	for (let index = 0; index < raw.length; index += 1) {
		const entry: unknown = index in raw ? raw[index] : undefined;
		if (!allowed.includes(entry as Name) || seen.has(entry)) {
			issues.push({ code: 'invalid-value', path: `${path}[${index}]` });
		}
		seen.add(entry);
	}
	return allowed.filter((name) => seen.has(name));
};

const readOptOutDeviceRow = function readOptOutDeviceRow(
	raw: unknown,
	issues: RecordIssue[]
): OptOutDeviceRow | undefined {
	if (raw === undefined) {
		return undefined;
	}
	if (!isPlainRecord(raw)) {
		issues.push({ code: 'not-an-object', path: 'device' });
		return undefined;
	}
	for (const key of ownKeys(raw)) {
		if (
			!OPT_OUT_DEVICE_KEYS.includes(key as (typeof OPT_OUT_DEVICE_KEYS)[number])
		) {
			issues.push({ code: 'unknown-key', path: `device.${key}` });
		}
	}
	const rights = readNameList(
		ownValue(raw, 'rights'),
		'device.rights',
		OPT_OUT_RIGHTS,
		issues
	);
	if (issues.length > 0) {
		return undefined;
	}
	return { rights };
};

/**
 * Validates a durable opt-out record. Rejects unknown keys, duplicate or
 * unknown rights or categories, unknown methods or holders, and non-integer
 * or negative timestamps. Accepts an empty `rights` list for a local opt-out
 * waiting for the backend's answer. Future timestamps are accepted so a slow
 * device clock never drops a record stamped by the backend. Returns `rights`
 * in canonical order (`sale`, `share`, `targeted_ads`) and `categories`,
 * when present, in canonical category order. An empty `categories` list is
 * kept: unlike a missing one, which marks a record made before the field
 * existed, it withholds nothing of its own.
 */
const validateOptOutFields = function validateOptOutFields(
	input: unknown,
	allowDevice: boolean
): ValidationResult<OptOutRecord & { device?: OptOutDeviceRow }> {
	if (!isPlainRecord(input)) {
		return { issues: [{ code: 'not-an-object', path: '' }], ok: false };
	}
	const issues: RecordIssue[] = [];
	const allowedKeys: readonly string[] = allowDevice
		? OPT_OUT_ANSWER_KEYS
		: OPT_OUT_KEYS;
	for (const key of ownKeys(input)) {
		if (!allowedKeys.includes(key)) {
			issues.push({ code: 'unknown-key', path: key });
		}
	}
	const rights = readNameList(
		ownValue(input, 'rights'),
		'rights',
		OPT_OUT_RIGHTS,
		issues
	);
	const method = ownValue(input, 'method');
	if (typeof method !== 'string' || !OPT_OUT_METHOD_SET.has(method)) {
		issues.push({ code: 'invalid-value', path: 'method' });
	}
	const recordedAt = ownValue(input, 'recordedAt');
	if (!isValidTimestamp(recordedAt)) {
		issues.push({ code: 'invalid-timestamp', path: 'recordedAt' });
	}
	const heldBy = ownValue(input, 'heldBy');
	if (typeof heldBy !== 'string' || !OPT_OUT_HOLDER_SET.has(heldBy)) {
		issues.push({ code: 'invalid-value', path: 'heldBy' });
	}
	const rawCategories = ownValue(input, 'categories');
	const normalizedCategories = Array.isArray(rawCategories)
		? rawCategories.map((entry: unknown) =>
				entry === 'measurement' ? 'analytics' : entry
			)
		: rawCategories;
	const categories =
		normalizedCategories === undefined
			? undefined
			: readNameList(
					normalizedCategories,
					'categories',
					OPTIONAL_CONSENT_CATEGORIES,
					issues
				);
	const device = allowDevice
		? readOptOutDeviceRow(ownValue(input, 'device'), issues)
		: undefined;
	if (issues.length > 0) {
		return { issues, ok: false };
	}
	const record: OptOutRecord & { device?: OptOutDeviceRow } = {
		heldBy: heldBy as OptOutHolder,
		method: method as OptOutMethod,
		recordedAt: recordedAt as number,
		rights,
	};
	if (categories !== undefined) {
		record.categories = categories;
	}
	if (device !== undefined) {
		record.device = device;
	}
	return { ok: true, record };
};

export const validateOptOutRecord = function validateOptOutRecord(
	input: unknown,
	_now?: number
): ValidationResult<OptOutRecord> {
	return validateOptOutFields(input, false);
};

/**
 * Strip the wire-only `device` row before storing an opt-out on the snapshot.
 */
export const stripOptOutDevice = function stripOptOutDevice(
	record: OptOutRecord & { device?: OptOutDeviceRow }
): OptOutRecord {
	const stripped: OptOutRecord = {
		heldBy: record.heldBy,
		method: record.method,
		recordedAt: record.recordedAt,
		rights: [...record.rights],
	};
	if (record.categories !== undefined) {
		stripped.categories = [...record.categories];
	}
	return stripped;
};

/**
 * Validates an effective opt-out answer from a transport or init response,
 * accepting the optional `/v1` `device` row (`{ rights }`).
 */
export const validateOptOutAnswer = function validateOptOutAnswer(
	input: unknown,
	_now?: number
): ValidationResult<OptOutRecord & { device?: OptOutDeviceRow }> {
	return validateOptOutFields(input, true);
};
