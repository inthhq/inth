/**
 * Encoders for every stored record: the JSON written to localStorage and
 * the compact forms written to cookies. Their decoders live in
 * `../../../session/legacy-read/record-codec.model.ts`, which the first load
 * needs to read stored records; these only run on a write, so they load with
 * the write code.
 *
 * The envelope encoders live in `../../../session/legacy-read/envelope-encode.model.ts`
 * so the contract-2 session can write its v3 projection without importing
 * contract 1 persistence.
 *
 * Pure.
 */
import type {
	OptOutHolder,
	OptOutMethod,
	OptOutRecord,
	OptOutRight,
} from '@inth/sdk-schema/types';

import type { OptOutLocalAct } from '../../../libs/opt-out-state.model';
import {
	CATEGORY_CODES,
	field,
	subjectFields,
} from '../../../session/legacy-read/envelope-encode.model';
import type {
	StoredNoticeDismissal,
	StoredOptOutRecord,
	StoredVendorChoice,
} from '../../../session/legacy-read/record-codec.model';

export {
	CATEGORY_CODES,
	encodeStoredConsentEnvelopeCompact,
	encodeStoredConsentEnvelopeJson,
	IAB_CODES,
	SUBJECT_CODES,
} from '../../../session/legacy-read/envelope-encode.model';

const FIELD_SEPARATOR = '&';
const LIST_SEPARATOR = '|';

/** Compact opt-out right codes, in canonical order. @internal */
export const OPT_OUT_RIGHT_CODES = [
	['sale', 'sa'],
	['share', 'sh'],
	['targeted_ads', 'ta'],
] as const satisfies readonly (readonly [OptOutRight, string])[];

/** Compact opt-out method codes. @internal */
export const OPT_OUT_METHOD_CODES = [
	['api', 'a'],
	['button', 'b'],
	['gpc', 'g'],
	['propagated', 'p'],
] as const satisfies readonly (readonly [OptOutMethod, string])[];

/** Compact opt-out holder codes. @internal */
export const OPT_OUT_HOLDER_CODES = [
	['both', 'b'],
	['device', 'd'],
	['person', 'p'],
] as const satisfies readonly (readonly [OptOutHolder, string])[];

/** Compact opt-out local-act codes. @internal */
export const OPT_OUT_LOCAL_ACT_CODES = [
	['button', 'b'],
	['gpc', 'g'],
] as const satisfies readonly (readonly [OptOutLocalAct, string])[];

const OPT_OUT_METHOD_TO_CODE: Readonly<Record<OptOutMethod, string>> =
	Object.fromEntries(OPT_OUT_METHOD_CODES) as Record<OptOutMethod, string>;
const OPT_OUT_HOLDER_TO_CODE: Readonly<Record<OptOutHolder, string>> =
	Object.fromEntries(OPT_OUT_HOLDER_CODES) as Record<OptOutHolder, string>;
const OPT_OUT_LOCAL_ACT_TO_CODE: Readonly<Record<OptOutLocalAct, string>> =
	Object.fromEntries(OPT_OUT_LOCAL_ACT_CODES) as Record<OptOutLocalAct, string>;

// ---------------------------------------------------------------------------
// Notice dismissal
// ---------------------------------------------------------------------------

export const encodeNoticeDismissal = function encodeNoticeDismissal(
	record: StoredNoticeDismissal
): string {
	const encoded: StoredNoticeDismissal = {
		dismissedAt: record.dismissedAt,
		fingerprint: record.fingerprint,
		version: 1,
	};
	if (record.subject) {
		encoded.subject = record.subject;
	}
	return JSON.stringify(encoded);
};

/**
 * Compact notice dismissal for the `<key>-notice` cookie:
 * `v=1&t=<dismissedAt>&f=<uri-encoded fingerprint>`.
 */
export const encodeNoticeDismissalCompact =
	function encodeNoticeDismissalCompact(record: StoredNoticeDismissal): string {
		return [
			field('v', 1),
			field('t', record.dismissedAt),
			field('f', encodeURIComponent(record.fingerprint)),
		].join(FIELD_SEPARATOR);
	};

/** Identity companion for `<key>-notice-subject`, bound to the acknowledgement. */
export const encodeNoticeSubjectCompact = function encodeNoticeSubjectCompact(
	record: StoredNoticeDismissal
): string {
	return [
		encodeNoticeDismissalCompact(record),
		...subjectFields(record.subject),
	].join(FIELD_SEPARATOR);
};

// ---------------------------------------------------------------------------
// Vendor denial list
// ---------------------------------------------------------------------------

export const encodeVendorChoice = function encodeVendorChoice(
	record: StoredVendorChoice
): string {
	const encoded: StoredVendorChoice = {
		confirmedAt: record.confirmedAt,
		denied: [...record.denied].sort(),
		version: 1,
	};
	if (record.granted !== undefined) {
		encoded.granted = [...record.granted].sort();
	}
	if (record.vendorTimes !== undefined) {
		const sortedTimes: Record<string, number> = {};
		for (const id of Object.keys(record.vendorTimes).sort()) {
			const time = record.vendorTimes[id];
			if (time !== undefined) {
				Object.defineProperty(sortedTimes, id, {
					configurable: true,
					enumerable: true,
					value: time,
					writable: true,
				});
			}
		}
		encoded.vendorTimes = sortedTimes;
	}
	if (record.subject && Object.keys(record.subject).length > 0) {
		encoded.subject = { ...record.subject };
	}
	return JSON.stringify(encoded);
};

/**
 * Compact vendor denials for the `<key>-vendors` cookie:
 * `v=1&t=<confirmedAt>&d=<uri-encoded id>|<uri-encoded id>`, followed by the
 * subject fields (`sid`, `eid`, `idp`). The `d` field is omitted when nothing
 * is denied; the declared/granted list stays in localStorage JSON only.
 */
export const encodeVendorChoiceCompact = function encodeVendorChoiceCompact(
	record: StoredVendorChoice
): string {
	const fields = [field('v', 1), field('t', record.confirmedAt)];
	if (record.denied.length > 0) {
		fields.push(
			field(
				'd',
				[...record.denied]
					.sort()
					.map((id) => encodeURIComponent(id))
					.join(LIST_SEPARATOR)
			)
		);
	}
	fields.push(...subjectFields(record.subject));
	return fields.join(FIELD_SEPARATOR);
};

// ---------------------------------------------------------------------------
// Durable opt-out record
// ---------------------------------------------------------------------------

/**
 * Serializes a stored opt-out record to JSON with canonical right order.
 * `categories` is left out: SDKs before it reject the record over a field
 * they do not know, so it goes to its own key
 * ({@link encodeOptOutCategoriesCompact}).
 */
export const encodeOptOutRecord = function encodeOptOutRecord(
	record: StoredOptOutRecord
): string {
	const rightSet = new Set(record.rights);
	const rights = OPT_OUT_RIGHT_CODES.filter(([right]) =>
		rightSet.has(right)
	).map(([right]) => right);
	const encoded: StoredOptOutRecord = {
		heldBy: record.heldBy,
		method: record.method,
		recordedAt: record.recordedAt,
		rights,
		version: 1,
	};
	if (record.subject && Object.keys(record.subject).length > 0) {
		encoded.subject = { ...record.subject };
	}
	if (record.gpcReported) {
		encoded.gpcReported = true;
	}
	if (record.reference) {
		encoded.reference = record.reference;
	}
	if (record.localAct) {
		encoded.localAct = record.localAct;
	}
	if (record.rightsConfirmed) {
		encoded.rightsConfirmed = true;
	}
	return JSON.stringify(encoded);
};

/**
 * Compact durable opt-out for the `<key>-opt-out` cookie:
 * `v=1&r=<sa|sh|ta...>&m=<b|g|a|p>&t=<recordedAt>&h=<d|p|b>`, followed by
 * the subject fields (`sid`, `eid`, `idp`), `g=1` when the browser has
 * already reported its GPC signal, `a=<b|g>` for the local act, and `c=1`
 * when rights were confirmed by the backend. `reference` stays in
 * localStorage only to keep cookie size small.
 */
export const encodeOptOutRecordCompact = function encodeOptOutRecordCompact(
	record: StoredOptOutRecord
): string {
	const rightSet = new Set(record.rights);
	const rights = OPT_OUT_RIGHT_CODES.filter(([right]) =>
		rightSet.has(right)
	).map(([, code]) => code);
	const fields = [
		field('v', 1),
		field('r', rights.join(LIST_SEPARATOR)),
		field('m', OPT_OUT_METHOD_TO_CODE[record.method]),
		field('t', record.recordedAt),
		field('h', OPT_OUT_HOLDER_TO_CODE[record.heldBy]),
		...subjectFields(record.subject),
	];
	if (record.gpcReported) {
		fields.push(field('g', 1));
	}
	if (record.localAct) {
		fields.push(field('a', OPT_OUT_LOCAL_ACT_TO_CODE[record.localAct]));
	}
	if (record.rightsConfirmed) {
		fields.push(field('c', 1));
	}
	return fields.join(FIELD_SEPARATOR);
};

/**
 * The `<key>-opt-out-categories` companion, the same text in the cookie and
 * in localStorage: `v=1&t=<recordedAt>&m=<b|g|a|p>&k=<fn|ex|me|mk...>`,
 * or `null` for a record without its own list (a legacy one). The time and
 * method bind it to the record's act.
 */
export const encodeOptOutCategoriesCompact =
	function encodeOptOutCategoriesCompact(
		record: Pick<OptOutRecord, 'categories' | 'method' | 'recordedAt'>
	): string | null {
		if (record.categories === undefined) {
			return null;
		}
		const withheld = new Set(record.categories);
		return [
			field('v', 1),
			field('t', record.recordedAt),
			field('m', OPT_OUT_METHOD_TO_CODE[record.method]),
			field(
				'k',
				CATEGORY_CODES.filter(([category]) => withheld.has(category))
					.map(([, code]) => code)
					.join(LIST_SEPARATOR)
			),
		].join(FIELD_SEPARATOR);
	};
