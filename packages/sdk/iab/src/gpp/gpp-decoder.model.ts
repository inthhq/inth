/**
 * GPP string decoding: the inverse of `gpp-encoder.model.ts`, for the
 * sections Inth encodes. The mobile WebView bridge uses it to answer
 * `__gpp` from the GPP string the native core wrote.
 *
 * @packageDocumentation
 */

import type { GPPParsedSubsection } from './gpp-api.model';
import {
	GPC_SUBSECTION,
	GPP_HEADER_ID,
	TCF_EU_PREFIX,
	TCF_EU_SECTION_ID,
	US_SECTIONS,
} from './gpp-sections.model';
import type { GPPFieldSpec, USSectionDefinition } from './gpp-sections.model';

const BASE64_URL =
	'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

/** The bits a base64url string encodes. */
const toBits = function toBits(encoded: string): string {
	let bits = '';
	for (const character of encoded) {
		const value = BASE64_URL.indexOf(character);
		if (value === -1) {
			throw new RangeError(`GPP: "${character}" is not base64url.`);
		}
		bits += value.toString(2).padStart(6, '0');
	}
	return bits;
};

/** Reads bits in order, failing past the end. */
const createReader = function createReader(bits: string) {
	let position = 0;
	const take = (count: number): string => {
		if (position + count > bits.length) {
			throw new RangeError('GPP: the string ends inside a field.');
		}
		const taken = bits.slice(position, position + count);
		position += count;
		return taken;
	};
	return {
		fibonacci: (): number => {
			// Fibonacci code: a 1 after a 1 ends the number.
			const sequence = [1, 2];
			let value = 0;
			let previous = '0';
			for (let index = 0; ; index += 1) {
				const bit = take(1);
				if (bit === '1' && previous === '1') {
					return value;
				}
				if (bit === '1') {
					while (sequence.length <= index) {
						sequence.push((sequence.at(-1) ?? 0) + (sequence.at(-2) ?? 0));
					}
					value += sequence[index] ?? 0;
				}
				previous = bit;
			}
		},
		integer: (count: number): number => Number.parseInt(take(count), 2),
	};
};

type BitReader = ReturnType<typeof createReader>;

/** The inverse of `fibonacciRange`. */
const readFibonacciRange = function readFibonacciRange(
	reader: BitReader
): number[] {
	const groups = reader.integer(12);
	const values: number[] = [];
	let offset = 0;
	for (let group = 0; group < groups; group += 1) {
		const isRange = reader.integer(1) === 1;
		const first = offset + reader.fibonacci();
		const last = isRange ? first + reader.fibonacci() : first;
		for (let value = first; value <= last; value += 1) {
			values.push(value);
		}
		offset = last;
	}
	return values;
};

const readSubsection = function readSubsection(
	fields: readonly GPPFieldSpec[],
	encoded: string
): GPPParsedSubsection {
	const reader = createReader(toBits(encoded));
	const values: GPPParsedSubsection = {};
	for (const [name, bits, count] of fields) {
		values[name] =
			count === undefined
				? reader.integer(bits)
				: Array.from({ length: count }, () => reader.integer(bits));
	}
	return values;
};

/** One section of a GPP string, still encoded. */
export interface DecodedGPPSection {
	id: number;
	/** API prefix, or `null` for a section Inth does not encode. */
	prefix: string | null;
	encoded: string;
}

/**
 * Splits a GPP string into its sections, reading their IDs from the header.
 *
 * @throws {RangeError} When the header is malformed or lists a different
 * number of sections than the string holds.
 */
export const decodeGPPString = function decodeGPPString(
	gppString: string
): DecodedGPPSection[] {
	const [header = '', ...encoded] = gppString.split('~');
	const reader = createReader(toBits(header));
	if (reader.integer(6) !== GPP_HEADER_ID) {
		throw new RangeError('GPP: the string does not start with a header.');
	}
	reader.integer(6);
	const ids = readFibonacciRange(reader);
	if (ids.length !== encoded.length) {
		throw new RangeError('GPP: the header and the sections disagree.');
	}
	return ids.map((id, index) => ({
		encoded: encoded[index] ?? '',
		id,
		prefix:
			id === TCF_EU_SECTION_ID
				? TCF_EU_PREFIX
				: (US_SECTIONS.find((section) => section.id === id)?.prefix ?? null),
	}));
};

/**
 * Decodes a US section into the subsections `parsedSections` holds, in the
 * shape the web CMP publishes: the core fields, then `{ Gpc, SubsectionType }`
 * when the section has a GPC subsection.
 *
 * @throws {RangeError} When the section is malformed.
 */
export const decodeUSSection = function decodeUSSection(
	definition: USSectionDefinition,
	encoded: string
): GPPParsedSubsection[] {
	const [core = '', ...rest] = encoded.split('.');
	const subsections = [readSubsection(definition.core, core)];
	for (const subsection of rest) {
		if (definition.gpc) {
			const gpc = readSubsection(GPC_SUBSECTION, subsection);
			subsections.push({
				Gpc: gpc.Gpc === 1,
				SubsectionType: gpc.SubsectionType,
			});
		}
	}
	return subsections;
};
