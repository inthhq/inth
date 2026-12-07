import type { HydrationRecords } from '../../consent-kernel.model';
/**
 * Read stored records into the kernel.
 *
 * Synchronous and read-only: the storage read never migrates, mirrors,
 * renews or deletes anything. The first structurally valid consent
 * candidate wins (cookie, then localStorage, under the configured key and
 * then each legacy family), the notice dismissal and vendor denials are
 * read with the same `now`,
 * and everything is applied through `kernel.hydrate()`, which
 * validates again and never emits a choice event.
 */
import type {
	CategoryDecision,
	ConsentSubject,
	ExplicitChoice,
	OptionalConsentCategory,
} from '../../consent-record/types';
import type { InternalKernel } from '../../kernel/kernel-internals.model';
import { readCookieValueFromHeader } from '../../libs/cookie/read-cookie-value-from-header';
import {
	isRecordV4CookieValue,
	resolveRecordKey,
} from '../../libs/storage-keys';
import {
	noticeSinceEpoch,
	optOutSinceEpoch,
	vendorChoiceSinceEpoch,
} from '../../session/legacy-read/epoch.model';
import type {
	StoredIabMetadata,
	StoredNoticeDismissal,
	StoredOptOutRecord,
	StoredVendorChoice,
} from '../../session/legacy-read/record-codec.model';
import {
	consentSinceEpoch,
	readStoredClearEpoch,
	readStoredClearEpochFromCookieHeader,
	readStoredConsentRecord,
	readStoredConsentRecordFromCookieHeader,
	readStoredNoticeDismissal,
	readStoredNoticeDismissalFromCookieHeader,
	readStoredOptOutRecord,
	readStoredOptOutRecordFromCookieHeader,
	readStoredVendorChoice,
	readStoredVendorChoiceFromCookieHeader,
} from '../../session/legacy-read/record-storage.store';
import type { StoredConsentSelection } from '../../session/legacy-read/record-storage.store';
import {
	readStoredAccountLayerDetailed,
	readStoredAccountLayerFromCookieHeader,
} from './account-codec';
import type { StorageConfig } from './persistence.model';

/** Stored records plus the IAB transport metadata the next save preserves. */
export interface StoredRecords {
	/** Unreadable records are omitted so hydration preserves in-memory values. */
	records: HydrationRecords;
	iab: StoredIabMetadata | null;
	/** Whether any valid record was found. */
	found: boolean;
	/** Diagnostics for every inspected consent candidate. */
	candidates: StoredConsentSelection['candidates'];
	/**
	 * The subject the vendor record itself carries, `null` when it carries
	 * none or no vendor record is stored. The envelope's subject wins in
	 * `records.subject`, so this is the only place the vendor copy shows.
	 */
	vendorSubject: ConsentSubject | null;
	/** Subject carried by the opt-out record, independently of other records. */
	optOutSubject?: ConsentSubject | null;
	/** Subject carried by the notice record, independently of other records. */
	noticeSubject?: ConsentSubject | null;
	/**
	 * The subject ID the records carry, `null` when they carry none. The
	 * same ID as `records.subject`, kept for callers that read it here.
	 */
	recordedSubjectId: string | null;
	/**
	 * The record `records.subject` comes from, `null` when no record carries
	 * a subject. A record stored without one, as older versions wrote them,
	 * does not carry it.
	 */
	subjectCarrier: 'choice' | 'vendors' | 'opt-out' | 'notice' | null;
	/**
	 * The clear epoch in force: the newer of the stored epoch and the one
	 * the envelope records, `0` when no clear was ever recorded. Records
	 * above already exclude everything confirmed before it.
	 */
	epoch: number;
	/** True when reading stored account parts threw or encountered undecodable bytes. */
	accountDegraded?: boolean;
	/** True when stored account parts had mixed revisions or incomplete cookie-only parts. */
	accountPartial?: boolean;
}

/**
 * The kernel's own vendor record shape. The stored record also carries the
 * subject and optional granted list, which the kernel vendorChoice validator
 * does not know, so they are split off.
 */
const kernelVendorChoice = function kernelVendorChoice(
	record: StoredVendorChoice | null
): HydrationRecords['vendorChoice'] {
	if (!record) {
		return null;
	}
	const {
		granted: _granted,
		subject: _subject,
		vendorTimes: _vendorTimes,
		...vendorChoice
	} = record;
	return vendorChoice;
};

/** Declared vendor IDs covered by the stored browser vendor record, if known. */
const kernelVendorDeclared = function kernelVendorDeclared(
	record: StoredVendorChoice | null
): HydrationRecords['vendorDeclared'] {
	if (!record || record.vendorTimes === undefined) {
		return undefined;
	}
	return [
		...new Set([...record.denied, ...Object.keys(record.vendorTimes)]),
	].sort();
};

/** Strip storage-only identity before applying a notice to the kernel. */
const kernelNoticeDismissal = function kernelNoticeDismissal(
	record: StoredNoticeDismissal | null
): HydrationRecords['noticeDismissal'] {
	if (!record) {
		return null;
	}
	const { subject: _subject, ...dismissal } = record;
	return dismissal;
};

/** Strip storage-only fields before applying an opt-out record to the kernel. */
const kernelOptOutRecord = function kernelOptOutRecord(
	record: StoredOptOutRecord | null
): HydrationRecords['optOut'] {
	if (!record) {
		return null;
	}
	const {
		gpcReported: _gpcReported,
		localAct: _localAct,
		reference: _reference,
		rightsConfirmed: _rightsConfirmed,
		subject: _subject,
		version: _version,
		...optOut
	} = record;
	return optOut;
};

/**
 * The record that carries the subject among the surviving records: the
 * envelope, else the vendor record, else the opt-out record, else the notice
 * record.
 */
const subjectCarrier = function subjectCarrier(
	selected: StoredConsentSelection['selected'],
	vendorRecord: StoredVendorChoice | null,
	optOutRecord: StoredOptOutRecord | null,
	noticeRecord: StoredNoticeDismissal | null
): StoredRecords['subjectCarrier'] {
	if (selected?.subject) {
		return 'choice';
	}
	if (vendorRecord?.subject) {
		return 'vendors';
	}
	if (optOutRecord?.subject) {
		return 'opt-out';
	}
	return noticeRecord?.subject ? 'notice' : null;
};

/**
 * The subject the surviving records carry: the envelope's, else the vendor
 * record's, else the opt-out record's, else the notice record's.
 */
const recordedSubject = function recordedSubject(
	selected: StoredConsentSelection['selected'],
	vendorRecord: StoredVendorChoice | null,
	optOutRecord: StoredOptOutRecord | null,
	noticeRecord: StoredNoticeDismissal | null
): ConsentSubject | null {
	return (
		selected?.subject ??
		vendorRecord?.subject ??
		optOutRecord?.subject ??
		noticeRecord?.subject ??
		null
	);
};

const validRecord = function validRecord<RecordType>(
	read: { ok: true; record: RecordType } | { ok: false } | null
): RecordType | null {
	return read?.ok ? read.record : null;
};

const attachOptOutMeta = function attachOptOutMeta(
	records: HydrationRecords,
	optOutRecord: StoredOptOutRecord | null
): void {
	if (!optOutRecord) {
		return;
	}
	if (optOutRecord.gpcReported) {
		records.optOutGpcReported = true;
	}
	if (optOutRecord.reference) {
		records.optOutReference = optOutRecord.reference;
	}
	if (optOutRecord.localAct) {
		records.optOutLocalAct = optOutRecord.localAct;
	}
	if (optOutRecord.rightsConfirmed) {
		records.optOutRightsConfirmed = true;
	}
};

/**
 * Builds the records from decoded reads. Anything confirmed before the
 * clear epoch (the newer of the stored epoch and the envelope's own) was
 * cleared and reads as absent, so a record written back by a runtime that
 * missed the clear cannot bring it back.
 */
const attachVendorMeta = function attachVendorMeta(
	records: HydrationRecords,
	vendorRecord: StoredVendorChoice | null
): void {
	const vendorDeclared = kernelVendorDeclared(vendorRecord);
	if (vendorDeclared !== undefined) {
		records.vendorDeclared = vendorDeclared;
	}
	if (vendorRecord?.vendorTimes !== undefined) {
		records.vendorTimes = vendorRecord.vendorTimes;
	}
};

const composeRecords = function composeRecords(
	selection: StoredConsentSelection,
	notice: ReturnType<typeof readStoredNoticeDismissal>,
	vendors: ReturnType<typeof readStoredVendorChoice>,
	optOut: ReturnType<typeof readStoredOptOutRecord>,
	clearEpoch: number,
	now: number
): StoredRecords {
	const epoch = Math.max(clearEpoch, selection.selected?.epoch ?? 0);
	const selected = consentSinceEpoch(selection.selected, clearEpoch);
	const vendorRecord = vendorChoiceSinceEpoch(validRecord(vendors), epoch);
	const optOutRecord = optOutSinceEpoch(validRecord(optOut), epoch);
	const noticeRecord = noticeSinceEpoch(validRecord(notice), epoch);
	const recorded = recordedSubject(
		selected,
		vendorRecord,
		optOutRecord,
		noticeRecord
	);
	const records: HydrationRecords = {
		choice: selected?.choice ?? null,
		noticeDismissal: kernelNoticeDismissal(noticeRecord),
		now,
		optOut: kernelOptOutRecord(optOutRecord),
		subject: recorded,
		vendorChoice: kernelVendorChoice(vendorRecord),
	};
	attachVendorMeta(records, vendorRecord);
	attachOptOutMeta(records, optOutRecord);
	return {
		candidates: selection.candidates,
		epoch,
		found: Boolean(
			selected || vendorRecord || optOutRecord || records.noticeDismissal
		),
		iab: selected?.iab ?? null,
		noticeSubject: noticeRecord?.subject ?? null,
		optOutSubject: optOutRecord?.subject ?? null,
		recordedSubjectId: recorded?.subjectId ?? null,
		records,
		subjectCarrier: subjectCarrier(
			selected,
			vendorRecord,
			optOutRecord,
			noticeRecord
		),
		vendorSubject: vendorRecord?.subject ?? null,
	};
};

/** Whether a consent read found bytes but no candidate decoded. */
const hasUndecodableChoice = function hasUndecodableChoice(
	selection: StoredConsentSelection
): boolean {
	return (
		selection.selected === null &&
		selection.candidates.some(
			(candidate) =>
				candidate.status === 'invalid' || candidate.status === 'unparseable'
		)
	);
};

interface Unreadable {
	choice: boolean;
	notice: boolean;
	optOut: boolean;
	vendors: boolean;
}

/**
 * Also count records whose bytes did not decode as unreadable. A reader
 * returns a failed decode result, not `null`, for such bytes.
 */
const markUndecodable = function markUndecodable(
	unreadable: Unreadable,
	selection: StoredConsentSelection,
	results: Record<'notice' | 'optOut' | 'vendors', { ok: boolean } | null>
): void {
	unreadable.choice ||= hasUndecodableChoice(selection);
	unreadable.notice ||= results.notice?.ok === false;
	unreadable.optOut ||= results.optOut?.ok === false;
	unreadable.vendors ||= results.vendors?.ok === false;
};

/**
 * Shared browser read. With `preserveUndecodable`, a record that is stored
 * but does not decode is omitted like an unavailable one, so the caller
 * keeps its in-memory value instead of treating the bytes as absent.
 */
const readRecords = function readRecords(
	storageConfig: StorageConfig | undefined,
	now: number,
	preserveUndecodable: boolean
): StoredRecords {
	const unreadable: Unreadable = {
		choice: false,
		notice: false,
		optOut: false,
		vendors: false,
	};
	const selection = readStoredConsentRecord(storageConfig, now, () => {
		unreadable.choice = true;
	});
	const notice = readStoredNoticeDismissal(storageConfig, now, () => {
		unreadable.notice = true;
	});
	const clearEpoch = readStoredClearEpoch(storageConfig, now);
	const effectiveEpoch = Math.max(clearEpoch, selection.selected?.epoch ?? 0);
	const vendors = readStoredVendorChoice(
		storageConfig,
		now,
		() => {
			unreadable.vendors = true;
		},
		effectiveEpoch
	);
	const optOut = readStoredOptOutRecord(
		storageConfig,
		now,
		() => {
			unreadable.optOut = true;
		},
		effectiveEpoch
	);
	if (preserveUndecodable) {
		markUndecodable(unreadable, selection, { notice, optOut, vendors });
	}
	const {
		choice: choiceUnavailable,
		notice: noticeUnavailable,
		optOut: optOutUnavailable,
		vendors: vendorsUnavailable,
	} = unreadable;
	const stored = composeRecords(
		selection,
		notice,
		vendors,
		optOut,
		clearEpoch,
		now
	);
	const accountRead = readStoredAccountLayerDetailed(storageConfig);
	stored.accountDegraded = accountRead.degraded;
	stored.accountPartial = accountRead.partial;
	if (accountRead.layer !== null) {
		stored.records.accountLayer = accountRead.layer;
		stored.found = true;
	}
	// An absent value only clears memory when every candidate was readable.
	// A valid record from an available source can still hydrate normally.
	if (!selection.selected && choiceUnavailable) {
		delete stored.records.choice;
		// A readable vendor, opt-out or notice record still supplies the
		// subject it carries, linked identity included.
		if (
			!stored.records.vendorChoice &&
			!stored.records.optOut &&
			stored.subjectCarrier !== 'notice'
		) {
			delete stored.records.subject;
		}
	}
	if (!notice?.ok && noticeUnavailable) {
		delete stored.records.noticeDismissal;
	}
	if (!vendors?.ok && vendorsUnavailable) {
		delete stored.records.vendorChoice;
		delete stored.records.vendorDeclared;
		delete stored.records.vendorTimes;
	}
	if (!optOut?.ok && optOutUnavailable) {
		delete stored.records.optOut;
		delete stored.records.optOutGpcReported;
		delete stored.records.optOutReference;
		delete stored.records.optOutLocalAct;
		delete stored.records.optOutRightsConfirmed;
	}
	return stored;
};

/**
 * Browser read of every stored record at `now`. Never writes.
 */
export const readStoredRecords = function readStoredRecords(
	storageConfig: StorageConfig | undefined,
	now: number
): StoredRecords {
	return readRecords(storageConfig, now, false);
};

/**
 * Browser read for reconciling a running kernel. Like
 * {@link readStoredRecords}, except a record whose bytes are present but do
 * not decode is omitted rather than reported as absent: bytes that cannot
 * be read say nothing about what the visitor decided, so they must not
 * clear a decision the kernel already holds.
 */
export const readStoredRecordsForReconcile =
	function readStoredRecordsForReconcile(
		storageConfig: StorageConfig | undefined,
		now: number
	): StoredRecords {
		return readRecords(storageConfig, now, true);
	};

const V4_COOKIE_MAX_BYTES = 1024;
const V4_MAX_DATE_MS = 8_640_000_000_000_000;
const V4_REQUIRED_FIELDS: readonly string[] = [
	'v',
	'r',
	'p',
	'g',
	'o',
	'x',
	't',
];
const V4_POLICY_FIELD = /^[0-9a-f]{0,16}$/u;
const V4_MASK_FIELD = /^(?:0|[1-9a-f][0-9a-f]*)$/u;
const V4_DELTA_FIELD = /^[0-9a-f]{8}[01]$/u;
const V4_CODES_FIELD = /^[0-9a-f]{8}(?:\.[0-9a-f]{8})*$/u;
const V4_TIME_FIELD = /^[0-9a-z]+$/u;
const V4_OPTIONAL_CATEGORIES: readonly {
	bit: number;
	category: OptionalConsentCategory;
}[] = [
	// Bit 0 is `necessary`; optional categories follow `PURPOSES` order.
	// oxlint-disable-next-line no-bitwise
	{ bit: 1 << 1, category: 'functionality' },
	// oxlint-disable-next-line no-bitwise
	{ bit: 1 << 2, category: 'experience' },
	// oxlint-disable-next-line no-bitwise
	{ bit: 1 << 3, category: 'analytics' },
	// oxlint-disable-next-line no-bitwise
	{ bit: 1 << 4, category: 'marketing' },
];

/**
 * First 8 hex characters of `sha256("purpose:<q>|<q>||<actor>|<scope>")` for
 * every optional category, actor (`subject`/`guardian`/`agent`) and scope
 * (`device`/`known-person`). Keeps `readRequestConsent()` zero-dependency on
 * `@inth/policies` while decoding purpose-level deltas from a v4 cookie.
 */
const V4_PURPOSE_DELTA_HASHES: Readonly<
	Record<string, OptionalConsentCategory>
> = {
	'06e28b0a': 'marketing',
	'0ca431f9': 'experience',
	'17b5fb51': 'marketing',
	'20078c5a': 'analytics',
	'24e2b777': 'functionality',
	'268e805c': 'functionality',
	'28ddc35e': 'functionality',
	'3d61ceb7': 'marketing',
	'5100dc20': 'analytics',
	'59cd8cc3': 'marketing',
	'6751844a': 'experience',
	'9324cdd9': 'experience',
	'938d0b00': 'functionality',
	'95abe861': 'functionality',
	'9b15da75': 'experience',
	b360754d: 'analytics',
	c8952441: 'analytics',
	cc5f32e7: 'experience',
	e35c0494: 'analytics',
	e42362fe: 'experience',
	e6cf3cbd: 'marketing',
	e9cba156: 'marketing',
	ef0d49d1: 'analytics',
	fe96f812: 'functionality',
};

const decodeV4Component = (raw: string): string | null => {
	if (raw.length === 0) {
		return null;
	}
	try {
		const decoded = decodeURIComponent(raw);
		return decoded.length > 0 ? decoded : null;
	} catch {
		return null;
	}
};

const parseV4Deltas = (
	raw: string
): readonly [string, boolean][] | null | undefined => {
	if (raw === '*') {
		return null;
	}
	if (raw === '') {
		return [];
	}
	const deltas: [string, boolean][] = [];
	const seen = new Set<string>();
	for (const part of raw.split('.')) {
		if (!V4_DELTA_FIELD.test(part)) {
			return undefined;
		}
		const hash = part.slice(0, 8);
		if (seen.has(hash)) {
			return undefined;
		}
		seen.add(hash);
		deltas.push([hash, part[8] === '1']);
	}
	return deltas;
};

const parseV4Timestamp = (raw: string): number | null | undefined => {
	if (raw === '') {
		return null;
	}
	if (!V4_TIME_FIELD.test(raw)) {
		return undefined;
	}
	const parsed = Number.parseInt(raw, 36);
	return Number.isSafeInteger(parsed) && parsed >= 0 && parsed <= V4_MAX_DATE_MS
		? parsed
		: undefined;
};

const parseV4CookieFields = function parseV4CookieFields(
	raw: string
): Map<string, string> | null {
	const encoder = new TextEncoder();
	if (raw === '' || encoder.encode(raw).length > V4_COOKIE_MAX_BYTES * 3) {
		return null;
	}
	let value = raw.trim();
	if (!value.startsWith('v=') && value.includes('%')) {
		try {
			value = decodeURIComponent(value);
		} catch {
			return null;
		}
	}
	if (
		!value.startsWith('v=4&') ||
		encoder.encode(value).length > V4_COOKIE_MAX_BYTES
	) {
		return null;
	}
	const fields = new Map<string, string>();
	for (const part of value.split('&')) {
		const index = part.indexOf('=');
		const name = part.slice(0, index);
		if (
			index < 1 ||
			fields.has(name) ||
			(name !== 's' && name !== 'e' && !V4_REQUIRED_FIELDS.includes(name))
		) {
			return null;
		}
		fields.set(name, part.slice(index + 1));
	}
	return fields.get('v') === '4' &&
		V4_REQUIRED_FIELDS.every((name) => fields.has(name))
		? fields
		: null;
};

const parseV4Mask = (raw: string): number | null => {
	if (!V4_MASK_FIELD.test(raw)) {
		return null;
	}
	const mask = Number.parseInt(raw, 16);
	// oxlint-disable-next-line no-bitwise
	return mask < 1 << 5 ? mask : null;
};

const collectV4Deltas = (
	deltas: readonly [string, boolean][]
): {
	granted: Set<OptionalConsentCategory>;
	refused: Set<OptionalConsentCategory>;
	hasUnknownRefusal: boolean;
} => {
	const granted = new Set<OptionalConsentCategory>();
	const refused = new Set<OptionalConsentCategory>();
	let hasUnknownRefusal = false;
	for (const [hash, allowed] of deltas) {
		const category = V4_PURPOSE_DELTA_HASHES[hash];
		if (category !== undefined) {
			(allowed ? granted : refused).add(category);
		} else if (!allowed) {
			hasUnknownRefusal = true;
		}
	}
	return { granted, hasUnknownRefusal, refused };
};

const buildV4CookieChoice = function buildV4CookieChoice(
	mask: number,
	deltas: readonly [string, boolean][],
	allowGrants: boolean,
	lastActAt: number,
	grantAt: number,
	now: number
): ExplicitChoice | null {
	const { granted, hasUnknownRefusal, refused } = collectV4Deltas(deltas);
	const grantsAllowed = allowGrants && !hasUnknownRefusal;
	if (grantsAllowed) {
		for (const { bit, category } of V4_OPTIONAL_CATEGORIES) {
			// oxlint-disable-next-line no-bitwise
			if ((mask & bit) !== 0) {
				granted.add(category);
			}
		}
	}
	const categories: Partial<Record<OptionalConsentCategory, CategoryDecision>> =
		{};
	const refusalConfirmedAt = Math.min(lastActAt, now);
	const grantConfirmedAt = Math.min(grantAt, now);
	// Match `session-storage.ts`'s v3 projection: a v4 cookie carries a
	// truncated schema-3 policy hash rather than a contract-1 `choice-v1`
	// fingerprint, so use `{ kind: 'legacy-v2' }` for compatibility with the
	// contract-1 evaluator.
	const basis = { kind: 'legacy-v2' as const };
	let anyCategory = false;
	for (const { category } of V4_OPTIONAL_CATEGORIES) {
		if (refused.has(category)) {
			categories[category] = {
				basis,
				confirmedAt: refusalConfirmedAt,
				value: false,
			};
			anyCategory = true;
		} else if (grantsAllowed && granted.has(category)) {
			categories[category] = {
				basis,
				confirmedAt: grantConfirmedAt,
				value: true,
			};
			anyCategory = true;
		}
	}
	return anyCategory ? { categories, version: 3 } : null;
};

const isValidV4Restrictions = (raw: string): boolean =>
	raw === '*' || raw === '' || V4_CODES_FIELD.test(raw);

const parseV4EarliestGrant = (
	fields: Map<string, string>,
	lastActAt: number | null | undefined
): number | null | undefined => {
	if (!fields.has('e')) {
		return undefined;
	}
	const parsed = parseV4Timestamp(fields.get('e') ?? '');
	if (
		typeof parsed !== 'number' ||
		typeof lastActAt !== 'number' ||
		parsed > lastActAt
	) {
		return null;
	}
	return parsed;
};

const parseV4SubjectId = (
	fields: Map<string, string>
): string | null | undefined =>
	fields.has('s') ? decodeV4Component(fields.get('s') ?? '') : undefined;

const readV4CookieRecord = function readV4CookieRecord(
	raw: string,
	now: number
): { choice: ExplicitChoice | null; subjectId: string | undefined } {
	const empty = { choice: null, subjectId: undefined };
	const fields = parseV4CookieFields(raw);
	if (fields === null) {
		return empty;
	}
	const policy = fields.get('p') ?? '';
	const rawX = fields.get('x') ?? '';
	const mask = parseV4Mask(fields.get('g') ?? '');
	const revision = decodeV4Component(fields.get('r') ?? '');
	const deltas = parseV4Deltas(fields.get('o') ?? '');
	const lastActAt = parseV4Timestamp(fields.get('t') ?? '');
	const earliestGrantAt = parseV4EarliestGrant(fields, lastActAt);
	const subjectId = parseV4SubjectId(fields);
	const invalid =
		mask === null ||
		revision === null ||
		!V4_POLICY_FIELD.test(policy) ||
		deltas === undefined ||
		lastActAt === undefined ||
		earliestGrantAt === null ||
		subjectId === null ||
		!isValidV4Restrictions(rawX);
	if (invalid) {
		return empty;
	}
	if (deltas === null || rawX === '*' || lastActAt === null) {
		return { choice: null, subjectId };
	}
	return {
		choice: buildV4CookieChoice(
			mask,
			deltas,
			rawX === '',
			lastActAt,
			earliestGrantAt ?? lastActAt,
			now
		),
		subjectId,
	};
};

const composeFromCookieHeader = function composeFromCookieHeader(
	cookieHeader: string | undefined,
	storageConfig: StorageConfig | undefined,
	now: number
): StoredRecords {
	const rawRecordCookie = readCookieValueFromHeader(
		cookieHeader,
		resolveRecordKey(storageConfig)
	);
	if (rawRecordCookie !== undefined && isRecordV4CookieValue(rawRecordCookie)) {
		const { choice: v4Choice, subjectId: v4SubjectId } = readV4CookieRecord(
			rawRecordCookie,
			now
		);
		const accountLayer = readStoredAccountLayerFromCookieHeader(
			cookieHeader,
			storageConfig
		);
		const records: HydrationRecords = {
			choice: v4Choice,
			noticeDismissal: null,
			optOut: null,
			subject: v4SubjectId === undefined ? null : { subjectId: v4SubjectId },
			vendorChoice: null,
		};
		if (accountLayer !== null) {
			records.accountLayer = accountLayer;
		}
		return {
			candidates: [],
			epoch: 0,
			found:
				v4Choice !== null || v4SubjectId !== undefined || accountLayer !== null,
			iab: null,
			noticeSubject: null,
			optOutSubject: null,
			recordedSubjectId: v4SubjectId ?? null,
			records,
			subjectCarrier: v4SubjectId === undefined ? null : 'choice',
			vendorSubject: null,
		};
	}
	const stored = composeRecords(
		readStoredConsentRecordFromCookieHeader(cookieHeader, storageConfig, now),
		readStoredNoticeDismissalFromCookieHeader(cookieHeader, storageConfig, now),
		readStoredVendorChoiceFromCookieHeader(cookieHeader, storageConfig, now),
		readStoredOptOutRecordFromCookieHeader(cookieHeader, storageConfig, now),
		readStoredClearEpochFromCookieHeader(cookieHeader, storageConfig, now),
		now
	);
	const accountLayer = readStoredAccountLayerFromCookieHeader(
		cookieHeader,
		storageConfig
	);
	if (accountLayer !== null) {
		stored.records.accountLayer = accountLayer;
		stored.found = true;
	}
	return stored;
};

/**
 * Server read of every cookie-carried record from a request `Cookie`
 * header at `now`. The choice, the notice projection and the vendor
 * projection are decoded with the same validators
 * the browser uses, so a server render seeded with the result matches the
 * client's hydration.
 */
export const readStoredRecordsFromCookieHeader =
	function readStoredRecordsFromCookieHeader(
		cookieHeader: string | undefined,
		storageConfig: StorageConfig | undefined,
		now: number
	): HydrationRecords {
		return composeFromCookieHeader(cookieHeader, storageConfig, now).records;
	};

/**
 * Read stored records and apply them to the kernel. Returns the read
 * result so the caller can keep the IAB metadata for the next save, or
 * `null` outside the browser. `apply` picks what the kernel gets from the
 * records read; the result is always what storage holds.
 */
export const hydrateFromStorage = function hydrateFromStorage(
	kernel: InternalKernel,
	storageConfig: StorageConfig | undefined,
	now: number,
	apply: (records: HydrationRecords, stored: StoredRecords) => HydrationRecords
): StoredRecords | null {
	if (typeof document === 'undefined') {
		return null;
	}
	// Cookies can remain usable when localStorage is blocked. Let each
	// storage reader guard its own access, including property getters.
	const stored = readStoredRecords(storageConfig, now);
	const result = kernel.hydrate(apply(stored.records, stored));
	if (result.ok === false) {
		// The storage layer already validated; a rejection here means the
		// records changed shape between read and apply. Nothing is applied.
		console.warn('[inth] Stored consent records were rejected.', result.issues);
	}
	return stored;
};
