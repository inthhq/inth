/**
 * Plain-data validation and canonicalization for `iab-tcf` v1 adapter options.
 * Mirrors the TCF 2.2+ shapes (`CreateIABOptions`, `PublisherRestriction`,
 * `AdditionalConsentConfig`) with no import from `@inth/sdk/iab`.
 */

const MIN_CMP_ID = 2;
const MAX_CMP_ID = 4095;
const MIN_CMP_VERSION = 0;
const MAX_CMP_VERSION = 4095;
const MIN_PURPOSE_ID = 1;
const MAX_PURPOSE_ID = 63;
const MIN_VENDOR_ID = 1;
const MAX_VENDOR_ID = 65_535;
const CONSENT_ONLY_PURPOSES = new Set([1, 3, 4, 5, 6]);
const COUNTRY_CODE_PATTERN = /^[A-Za-z]{2}$/u;
const LONE_SURROGATE_PATTERN = /[\ud800-\udfff]/u;

const ALLOWED_TOP_KEYS = new Set([
	'cmpId',
	'cmpVersion',
	'publisherCountryCode',
	'vendors',
	'publisherRestrictions',
	'additionalConsent',
]);

const ALLOWED_RESTRICTION_KEYS = new Set([
	'purposeId',
	'restrictionType',
	'vendorIds',
]);

const ALLOWED_ADDITIONAL_CONSENT_KEYS = new Set(['providers', 'url']);

export interface TcfOptionIssue {
	field: string;
	reason: string;
}

const isPlainObject = (value: unknown): value is Record<string, unknown> => {
	if (value === null || typeof value !== 'object' || Array.isArray(value)) {
		return false;
	}
	const proto: unknown = Object.getPrototypeOf(value);
	return proto === Object.prototype || proto === null;
};

const isIntInRange = (value: unknown, min: number, max: number): boolean =>
	typeof value === 'number' &&
	Number.isFinite(value) &&
	Number.isInteger(value) &&
	value >= min &&
	value <= max;

const isPositiveSafeInt = (value: unknown): value is number =>
	typeof value === 'number' &&
	Number.isFinite(value) &&
	Number.isSafeInteger(value) &&
	value >= 1;

const CONTROL_CHARACTER_PATTERN = /\p{Cc}/u;

const isAbsoluteHttpsUrl = (value: unknown): boolean => {
	if (
		typeof value !== 'string' ||
		value.length === 0 ||
		value.trim() !== value ||
		LONE_SURROGATE_PATTERN.test(value)
	) {
		return false;
	}
	// Written out in full: `https:host/path` has no authority, so a browser
	// resolves it against the page it is on. Control characters are dropped
	// by the URL parser, so the text and the parsed URL would differ
	if (!/^https:\/\//iu.test(value) || CONTROL_CHARACTER_PATTERN.test(value)) {
		return false;
	}
	try {
		const parsed = new URL(value);
		return (
			parsed.protocol === 'https:' &&
			parsed.hostname.length > 0 &&
			// fetch refuses credentials, and a query appended to the URL would
			// land behind a fragment
			parsed.username === '' &&
			parsed.password === '' &&
			parsed.hash === '' &&
			!value.includes('#')
		);
	} catch {
		return false;
	}
};

const validatePositiveIntList = function validatePositiveIntList(
	value: unknown,
	field: string,
	issues: TcfOptionIssue[],
	max = Number.MAX_SAFE_INTEGER
): Set<number> | null {
	if (!Array.isArray(value)) {
		issues.push({ field, reason: 'must be an array of positive integers' });
		return null;
	}
	const seen = new Set<number>();
	for (let i = 0; i < value.length; i += 1) {
		if (!(i in value)) {
			issues.push({
				field,
				reason: 'entries must be positive integers',
			});
			return null;
		}
		const item: unknown = value[i];
		if (!isPositiveSafeInt(item)) {
			issues.push({
				field,
				reason: 'entries must be positive integers',
			});
			return null;
		}
		if (item > max) {
			issues.push({ field, reason: `entries must be at most ${max}` });
			return null;
		}
		if (seen.has(item)) {
			issues.push({ field, reason: `duplicate id ${item}` });
			return null;
		}
		seen.add(item);
	}
	return seen;
};

interface ValidRestriction {
	purposeId: number;
	restrictionType: 0 | 1 | 2;
	vendorIds: number[];
}

const checkRestrictionVendorIds = function checkRestrictionVendorIds(
	vendorIds: unknown,
	prefix: string,
	allowedVendors: ReadonlySet<number> | null,
	issues: TcfOptionIssue[]
): number[] | null {
	if (!Array.isArray(vendorIds) || vendorIds.length === 0) {
		issues.push({
			field: `${prefix}.vendorIds`,
			reason: 'must be a non-empty array of vendor IDs',
		});
		return null;
	}
	const checkedIds: number[] = [];
	let valid = true;
	for (let i = 0; i < vendorIds.length; i += 1) {
		if (!(i in vendorIds)) {
			issues.push({
				field: `${prefix}.vendorIds`,
				reason: `vendor IDs must be integers from ${MIN_VENDOR_ID} to ${MAX_VENDOR_ID}`,
			});
			return null;
		}
		const id: unknown = vendorIds[i];
		if (!isIntInRange(id, MIN_VENDOR_ID, MAX_VENDOR_ID)) {
			issues.push({
				field: `${prefix}.vendorIds`,
				reason: `vendor IDs must be integers from ${MIN_VENDOR_ID} to ${MAX_VENDOR_ID}`,
			});
			return null;
		}
		const vendorId = id as number;
		if (
			allowedVendors !== null &&
			allowedVendors.size > 0 &&
			!allowedVendors.has(vendorId)
		) {
			issues.push({
				field: `${prefix}.vendorIds`,
				reason: `vendor ${vendorId} is not in the vendors allowlist`,
			});
			valid = false;
		}
		checkedIds.push(vendorId);
	}
	return valid ? checkedIds : null;
};

const checkRestrictionEntry = function checkRestrictionEntry(
	entry: unknown,
	index: number,
	allowedVendors: ReadonlySet<number> | null,
	issues: TcfOptionIssue[]
): ValidRestriction | null {
	const prefix = `publisherRestrictions.${index}`;
	if (!isPlainObject(entry)) {
		issues.push({ field: prefix, reason: 'must be an object' });
		return null;
	}
	let valid = true;
	for (const key of Object.keys(entry)) {
		if (!ALLOWED_RESTRICTION_KEYS.has(key)) {
			issues.push({
				field: `${prefix}.${key}`,
				reason: 'unknown restriction field',
			});
			valid = false;
		}
	}
	const { purposeId, restrictionType, vendorIds } = entry;
	if (!isIntInRange(purposeId, MIN_PURPOSE_ID, MAX_PURPOSE_ID)) {
		issues.push({
			field: `${prefix}.purposeId`,
			reason: `must be an integer from ${MIN_PURPOSE_ID} to ${MAX_PURPOSE_ID}`,
		});
		valid = false;
	}
	const validType =
		restrictionType === 0 || restrictionType === 1 || restrictionType === 2;
	if (!validType) {
		issues.push({
			field: `${prefix}.restrictionType`,
			reason:
				restrictionType === 3
					? 'restrictionType 3 is reserved'
					: 'must be 0, 1 or 2',
		});
		valid = false;
	} else if (
		restrictionType === 2 &&
		typeof purposeId === 'number' &&
		CONSENT_ONLY_PURPOSES.has(purposeId)
	) {
		issues.push({
			field: `${prefix}.restrictionType`,
			reason: `purpose ${purposeId} cannot require legitimate interest`,
		});
		valid = false;
	}
	const checkedIds = checkRestrictionVendorIds(
		vendorIds,
		prefix,
		allowedVendors,
		issues
	);
	if (!valid || checkedIds === null) {
		return null;
	}
	return {
		purposeId: purposeId as number,
		restrictionType: restrictionType as 0 | 1 | 2,
		vendorIds: checkedIds,
	};
};

const checkRestrictions = function checkRestrictions(
	value: unknown,
	allowedVendors: ReadonlySet<number> | null,
	issues: TcfOptionIssue[]
): ValidRestriction[] | null {
	if (!Array.isArray(value)) {
		issues.push({
			field: 'publisherRestrictions',
			reason: 'must be an array',
		});
		return null;
	}
	const byVendorPurpose = new Map<string, number>();
	const groups = new Map<string, ValidRestriction>();
	let valid = true;
	for (let index = 0; index < value.length; index += 1) {
		if (!(index in value)) {
			// A hole ends the check: a sparse list could otherwise cost one
			// diagnostic per missing position
			issues.push({
				field: `publisherRestrictions.${index}`,
				reason: 'must be an object',
			});
			return null;
		}
		const checked = checkRestrictionEntry(
			value[index],
			index,
			allowedVendors,
			issues
		);
		if (checked === null) {
			valid = false;
			continue;
		}
		const { purposeId, restrictionType, vendorIds } = checked;
		const groupKey = `${purposeId}-${restrictionType}`;
		const group = groups.get(groupKey) ?? {
			purposeId,
			restrictionType,
			vendorIds: [],
		};
		groups.set(groupKey, group);
		for (const vendorId of vendorIds) {
			const vpKey = `${vendorId}-${purposeId}`;
			const existing = byVendorPurpose.get(vpKey);
			if (existing !== undefined && existing !== restrictionType) {
				issues.push({
					field: `publisherRestrictions.${index}.vendorIds`,
					reason: `conflicting restriction types for vendor ${vendorId} and purpose ${purposeId}`,
				});
				valid = false;
			} else if (existing === undefined) {
				byVendorPurpose.set(vpKey, restrictionType);
				group.vendorIds.push(vendorId);
			}
		}
	}
	if (!valid) {
		return null;
	}
	return [...groups.values()]
		.map((group) => ({
			...group,
			vendorIds: [...group.vendorIds].sort((a, b) => a - b),
		}))
		.sort(
			(a, b) =>
				a.purposeId - b.purposeId || a.restrictionType - b.restrictionType
		);
};

const validateAdditionalConsent = function validateAdditionalConsent(
	value: unknown,
	issues: TcfOptionIssue[]
): void {
	if (!isPlainObject(value)) {
		issues.push({
			field: 'additionalConsent',
			reason: 'must be an object',
		});
		return;
	}
	for (const key of Object.keys(value)) {
		if (!ALLOWED_ADDITIONAL_CONSENT_KEYS.has(key)) {
			issues.push({
				field: `additionalConsent.${key}`,
				reason: 'unknown additionalConsent option',
			});
		}
	}
	validatePositiveIntList(
		value.providers,
		'additionalConsent.providers',
		issues
	);
	if (value.url !== undefined && !isAbsoluteHttpsUrl(value.url)) {
		issues.push({
			field: 'additionalConsent.url',
			reason: 'must be an absolute https: URL',
		});
	}
};

/** Validates `iab-tcf` v1 adapter options; returns every issue found. */
export const validateIabTcfOptions = function validateIabTcfOptions(
	options: unknown
): TcfOptionIssue[] {
	if (!isPlainObject(options)) {
		return [{ field: '', reason: 'iab-tcf requires options with cmpId' }];
	}
	const issues: TcfOptionIssue[] = [];
	for (const key of Object.keys(options)) {
		if (!ALLOWED_TOP_KEYS.has(key)) {
			issues.push({ field: key, reason: 'unknown iab-tcf option' });
		}
	}
	if (!isIntInRange(options.cmpId, MIN_CMP_ID, MAX_CMP_ID)) {
		issues.push({
			field: 'cmpId',
			reason: `must be an integer from ${MIN_CMP_ID} to ${MAX_CMP_ID}`,
		});
	}
	if (
		options.cmpVersion !== undefined &&
		!isIntInRange(options.cmpVersion, MIN_CMP_VERSION, MAX_CMP_VERSION)
	) {
		issues.push({
			field: 'cmpVersion',
			reason: `must be an integer from ${MIN_CMP_VERSION} to ${MAX_CMP_VERSION}`,
		});
	}
	if (
		options.publisherCountryCode !== undefined &&
		(typeof options.publisherCountryCode !== 'string' ||
			!COUNTRY_CODE_PATTERN.test(options.publisherCountryCode))
	) {
		issues.push({
			field: 'publisherCountryCode',
			reason: 'must be two ASCII letters',
		});
	}
	let allowedVendors: Set<number> | null = null;
	if (options.vendors !== undefined) {
		allowedVendors = validatePositiveIntList(
			options.vendors,
			'vendors',
			issues,
			MAX_VENDOR_ID
		);
	}
	if (options.publisherRestrictions !== undefined) {
		checkRestrictions(options.publisherRestrictions, allowedVendors, issues);
	}
	if (options.additionalConsent !== undefined) {
		validateAdditionalConsent(options.additionalConsent, issues);
	}
	return issues;
};

const sortFiniteNumbers = (items: unknown): unknown => {
	if (!Array.isArray(items)) {
		return items;
	}
	const nums: number[] = [];
	for (let i = 0; i < items.length; i += 1) {
		if (!(i in items)) {
			return items;
		}
		const item: unknown = items[i];
		if (typeof item !== 'number' || !Number.isFinite(item)) {
			return items;
		}
		nums.push(item);
	}
	return nums.sort((a, b) => a - b);
};

/**
 * Canonicalizes valid `iab-tcf` options: upper-cases `publisherCountryCode`,
 * sorts `vendors` and `additionalConsent.providers`, merges and sorts
 * `publisherRestrictions`, and drops empty `vendors` / `publisherRestrictions`
 * so they hash identically to absent.
 */
export const canonicalIabTcfOptions = function canonicalIabTcfOptions(
	options: Record<string, unknown>
): Record<string, unknown> {
	const out: Record<string, unknown> = { ...options };
	if (
		typeof out.publisherCountryCode === 'string' &&
		COUNTRY_CODE_PATTERN.test(out.publisherCountryCode)
	) {
		out.publisherCountryCode = out.publisherCountryCode.toUpperCase();
	}
	if (out.vendors !== undefined) {
		const sorted = sortFiniteNumbers(out.vendors);
		if (Array.isArray(sorted) && sorted.length === 0) {
			delete out.vendors;
		} else {
			out.vendors = sorted;
		}
	}
	if (out.publisherRestrictions !== undefined) {
		const normalized = checkRestrictions(out.publisherRestrictions, null, []);
		if (normalized !== null) {
			if (normalized.length === 0) {
				delete out.publisherRestrictions;
			} else {
				out.publisherRestrictions = normalized;
			}
		}
	}
	if (isPlainObject(out.additionalConsent)) {
		const ac: Record<string, unknown> = { ...out.additionalConsent };
		if (ac.providers !== undefined) {
			ac.providers = sortFiniteNumbers(ac.providers);
		}
		out.additionalConsent = ac;
	}
	return out;
};
