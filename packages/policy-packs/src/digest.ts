/**
 * Typed digests (spec §2 `Hash`): `${artifactType}:${sha256}` over RFC 8785
 * JSON with NFC strings. Unordered sets are sorted by their full canonical
 * element; arrays keep their order unless the caller marks them as a set.
 * The preimage leaves out the object's own digest and signature fields.
 */

export type Hash = string;

const SET = Symbol.for('inth.policy-packs.set');

/** An unordered set: sorted by canonical element before hashing. */
export interface CanonicalSet<T> {
	readonly [SET]: true;
	readonly values: readonly T[];
}

export const canonicalSet = function canonicalSet<T>(
	values: readonly T[]
): CanonicalSet<T> {
	return { [SET]: true, values };
};

const isCanonicalSet = (value: unknown): value is CanonicalSet<unknown> =>
	typeof value === 'object' && value !== null && SET in value;

/** RFC 8785 orders keys by UTF-16 code units, which `<` compares. */
const compareCodeUnits = function compareCodeUnits(
	a: string,
	b: string
): number {
	if (a === b) {
		return 0;
	}
	return a < b ? -1 : 1;
};

const serializeNumber = function serializeNumber(value: number): string {
	if (!Number.isFinite(value)) {
		throw new TypeError('Canonical JSON has no NaN or Infinity');
	}
	// ECMAScript number serialisation is RFC 8785's; -0 becomes 0.
	return Object.is(value, -0) ? '0' : JSON.stringify(value);
};

// oxlint-disable-next-line no-control-regex -- the ASCII range starts at U+0000.
const ASCII = /^[\u0000-\u007f]*$/u;

/**
 * NFC normalisation (sdk.md §1.6 rule 2). ASCII passes unchanged; where
 * `String.prototype.normalize` is missing (some Hermes builds), non-ASCII
 * input throws `NFC_UNAVAILABLE` instead of hashing an unnormalised string.
 */
export const nfc = function nfc(text: string): string {
	if (ASCII.test(text)) {
		return text;
	}
	if (typeof String.prototype.normalize !== 'function') {
		throw new Error('NFC_UNAVAILABLE');
	}
	return text.normalize('NFC');
};

// With the `u` flag a paired surrogate is one code point, so only a lone one matches.
const LONE_SURROGATE = /[\ud800-\udfff]/u;

/** NFC, after rejecting lone surrogates (RFC 8785 §3.2.2.2 requires I-JSON). */
const canonicalString = function canonicalString(text: string): string {
	if (LONE_SURROGATE.test(text)) {
		throw new TypeError('Canonical JSON has no lone surrogates');
	}
	return nfc(text);
};

/** Only plain objects are JSON; a `Date` or `Map` would hash as `{}`. */
const isPlainObject = function isPlainObject(
	value: unknown
): value is Record<string, unknown> {
	if (typeof value !== 'object' || value === null || Array.isArray(value)) {
		return false;
	}
	const proto: unknown = Object.getPrototypeOf(value);
	return proto === Object.prototype || proto === null;
};

/** RFC 8785 canonical JSON, with every string NFC-normalised. */
export const canonicalize = function canonicalize(value: unknown): string {
	/** Canonical items of `values`; a hole would hash like a shorter array. */
	const denseItems = (values: readonly unknown[]): string[] => {
		const items: string[] = [];
		for (let i = 0; i < values.length; i += 1) {
			if (!(i in values)) {
				throw new TypeError('Canonical JSON has no sparse arrays');
			}
			items.push(canonicalize(values[i]));
		}
		return items;
	};
	if (value === null) {
		return 'null';
	}
	if (typeof value === 'string') {
		return JSON.stringify(canonicalString(value));
	}
	if (typeof value === 'number') {
		return serializeNumber(value);
	}
	if (typeof value === 'boolean') {
		return value ? 'true' : 'false';
	}
	if (isCanonicalSet(value)) {
		const items = denseItems(value.values);
		items.sort(compareCodeUnits);
		return `[${items.join(',')}]`;
	}
	if (Array.isArray(value)) {
		return `[${denseItems(value).join(',')}]`;
	}
	if (isPlainObject(value)) {
		const entries = Object.entries(value as Record<string, unknown>)
			.filter(([, entry]) => entry !== undefined)
			.map(([key, entry]) => [canonicalString(key), entry] as const)
			.sort(([a], [b]) => compareCodeUnits(a, b));
		if (entries.some(([key], i) => i > 0 && entries[i - 1]?.[0] === key)) {
			throw new TypeError('Canonical JSON has no duplicate property names');
		}
		return `{${entries.map(([key, entry]) => `${JSON.stringify(key)}:${canonicalize(entry)}`).join(',')}}`;
	}
	throw new TypeError(
		`Canonical JSON has no ${typeof value === 'object' ? 'non-plain object' : typeof value}`
	);
};

/** {@link sameCanonical} of two arrays: the same length, no holes, each item the same. */
const sameCanonicalItems = function sameCanonicalItems(
	a: readonly unknown[],
	b: unknown
): boolean {
	if (!Array.isArray(b) || a.length !== b.length) {
		return false;
	}
	for (let i = 0; i < a.length; i += 1) {
		// oxlint-disable-next-line no-use-before-define -- Mutually recursive with sameCanonical.
		if (!(i in a) || !(i in b) || !sameCanonical(a[i], b[i])) {
			return false;
		}
	}
	return true;
};

/** {@link sameCanonical} of two plain objects: the same ASCII keys with defined values, each the same. */
const sameCanonicalEntries = function sameCanonicalEntries(
	a: Record<string, unknown>,
	b: Record<string, unknown>
): boolean {
	let count = 0;
	for (const key of Object.keys(a)) {
		if (a[key] !== undefined) {
			// oxlint-disable-next-line no-use-before-define -- Mutually recursive with sameCanonical.
			if (!ASCII.test(key) || !sameCanonical(a[key], b[key])) {
				return false;
			}
			count += 1;
		}
	}
	return Object.keys(b).filter((key) => b[key] !== undefined).length === count;
};

/**
 * Whether `a` and `b` canonicalize to the same JSON, decided without
 * building either string. Conservative: `false` for anything
 * {@link canonicalize} would treat specially (canonical sets, non-ASCII
 * keys, lone surrogates, non-finite numbers, non-plain objects), so a
 * caller that falls back to hashing on `false` behaves exactly as before.
 */
export const sameCanonical = function sameCanonical(
	a: unknown,
	b: unknown
): boolean {
	if (typeof a === 'string') {
		return a === b && !LONE_SURROGATE.test(a);
	}
	if (typeof a === 'number') {
		return a === b && Number.isFinite(a);
	}
	if (a === null || typeof a === 'boolean') {
		return a === b;
	}
	if (Array.isArray(a)) {
		return sameCanonicalItems(a, b);
	}
	return (
		isPlainObject(a) &&
		isPlainObject(b) &&
		!isCanonicalSet(a) &&
		!isCanonicalSet(b) &&
		sameCanonicalEntries(a, b)
	);
};

const K = new Uint32Array([
	0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1,
	0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
	0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786,
	0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
	0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147,
	0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
	0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b,
	0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
	0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a,
	0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
	0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

/* oxlint-disable no-bitwise -- SHA-256 and UTF-8 are defined on bits. */
const rotr = (x: number, n: number): number => (x >>> n) | (x << (32 - n));

/**
 * UTF-8 bytes of `text`. Legacy Hermes (React Native 0.83 and earlier) may
 * have no `TextEncoder`, so it is looked up per call, never at load.
 * A lone surrogate encodes as U+FFFD, as `TextEncoder` does.
 */
export const utf8Encode = function utf8Encode(text: string): Uint8Array {
	if (typeof TextEncoder === 'function') {
		return new TextEncoder().encode(text);
	}
	const bytes: number[] = [];
	for (let i = 0; i < text.length; i += 1) {
		let code = text.charCodeAt(i);
		if (code >= 0xd800 && code <= 0xdbff) {
			const next = text.charCodeAt(i + 1);
			if (next >= 0xdc00 && next <= 0xdfff) {
				code = 0x10000 + ((code - 0xd800) << 10) + (next - 0xdc00);
				i += 1;
			} else {
				code = 0xfffd;
			}
		} else if (code >= 0xdc00 && code <= 0xdfff) {
			code = 0xfffd;
		}
		if (code < 0x80) {
			bytes.push(code);
		} else if (code < 0x800) {
			bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
		} else if (code < 0x10000) {
			bytes.push(
				0xe0 | (code >> 12),
				0x80 | ((code >> 6) & 0x3f),
				0x80 | (code & 0x3f)
			);
		} else {
			bytes.push(
				0xf0 | (code >> 18),
				0x80 | ((code >> 12) & 0x3f),
				0x80 | ((code >> 6) & 0x3f),
				0x80 | (code & 0x3f)
			);
		}
	}
	return Uint8Array.from(bytes);
};

/** `TextDecoder` drops one leading BOM; a later U+FEFF is text. */
const fromCodePoints = function fromCodePoints(codes: number[]): string {
	const from = codes[0] === 0xfeff ? 1 : 0;
	let out = '';
	for (let i = from; i < codes.length; i += 4096) {
		out += String.fromCodePoint(...codes.slice(i, i + 4096));
	}
	return out;
};

/**
 * Text of UTF-8 `bytes`, for runtimes without `TextDecoder` (Hermes on
 * React Native 0.83 and earlier). Follows the WHATWG decoder, so each
 * maximal invalid subpart decodes as one U+FFFD, as `TextDecoder` does.
 */
export const utf8Decode = function utf8Decode(bytes: Uint8Array): string {
	if (typeof TextDecoder === 'function') {
		return new TextDecoder().decode(bytes);
	}
	const codes: number[] = [];
	let needed = 0;
	let seen = 0;
	let code = 0;
	let lower = 0x80;
	let upper = 0xbf;
	for (let i = 0; i < bytes.length; i += 1) {
		const byte = bytes[i] as number;
		if (needed === 0) {
			if (byte <= 0x7f) {
				codes.push(byte);
			} else if (byte >= 0xc2 && byte <= 0xdf) {
				needed = 1;
				code = byte & 0x1f;
			} else if (byte >= 0xe0 && byte <= 0xef) {
				lower = byte === 0xe0 ? 0xa0 : 0x80;
				upper = byte === 0xed ? 0x9f : 0xbf;
				needed = 2;
				code = byte & 0x0f;
			} else if (byte >= 0xf0 && byte <= 0xf4) {
				lower = byte === 0xf0 ? 0x90 : 0x80;
				upper = byte === 0xf4 ? 0x8f : 0xbf;
				needed = 3;
				code = byte & 0x07;
			} else {
				codes.push(0xfffd);
			}
			continue;
		}
		if (byte < lower || byte > upper) {
			codes.push(0xfffd);
			needed = 0;
			seen = 0;
			lower = 0x80;
			upper = 0xbf;
			// The byte that broke the sequence starts the next one.
			i -= 1;
			continue;
		}
		lower = 0x80;
		upper = 0xbf;
		code = (code << 6) | (byte & 0x3f);
		seen += 1;
		if (seen === needed) {
			codes.push(code);
			needed = 0;
			seen = 0;
		}
	}
	if (needed > 0) {
		codes.push(0xfffd);
	}
	return fromCodePoints(codes);
};

/** Pure SHA-256 (hex) so digests are synchronous in every runtime. */
export const sha256Hex = function sha256Hex(input: string): string {
	const data = utf8Encode(input);
	const padLen = Math.ceil((data.length + 9) / 64) * 64;
	const padded = new Uint8Array(padLen);
	padded.set(data);
	padded[data.length] = 0x80;
	const view = new DataView(padded.buffer);
	const bitLen = data.length * 8;
	view.setUint32(padLen - 8, Math.floor(bitLen / 2 ** 32), false);
	view.setUint32(padLen - 4, bitLen >>> 0, false);
	const H = new Uint32Array([
		0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c,
		0x1f83d9ab, 0x5be0cd19,
	]);
	const W = new Uint32Array(64);
	for (let off = 0; off < padLen; off += 64) {
		for (let i = 0; i < 16; i += 1) {
			W[i] = view.getUint32(off + i * 4, false);
		}
		for (let i = 16; i < 64; i += 1) {
			const w15 = W[i - 15] as number;
			const w2 = W[i - 2] as number;
			const s0 = rotr(w15, 7) ^ rotr(w15, 18) ^ (w15 >>> 3);
			const s1 = rotr(w2, 17) ^ rotr(w2, 19) ^ (w2 >>> 10);
			W[i] = ((W[i - 16] as number) + s0 + (W[i - 7] as number) + s1) >>> 0;
		}
		let [a, b, c, d, e, f, g, h] = H as unknown as number[];
		for (let i = 0; i < 64; i += 1) {
			const t1 =
				((h as number) +
					(rotr(e as number, 6) ^
						rotr(e as number, 11) ^
						rotr(e as number, 25)) +
					(((e as number) & (f as number)) ^ (~(e as number) & (g as number))) +
					(K[i] as number) +
					(W[i] as number)) >>>
				0;
			const t2 =
				((rotr(a as number, 2) ^
					rotr(a as number, 13) ^
					rotr(a as number, 22)) +
					(((a as number) & (b as number)) ^
						((a as number) & (c as number)) ^
						((b as number) & (c as number)))) >>>
				0;
			h = g;
			g = f;
			f = e;
			e = ((d as number) + t1) >>> 0;
			d = c;
			c = b;
			b = a;
			a = (t1 + t2) >>> 0;
		}
		const next = [a, b, c, d, e, f, g, h] as number[];
		for (let i = 0; i < 8; i += 1) {
			H[i] = ((H[i] as number) + (next[i] as number)) >>> 0;
		}
	}
	return Array.from(H, (w) => w.toString(16).padStart(8, '0')).join('');
};
/* oxlint-enable no-bitwise */

export interface DigestOptions {
	/** Top-level fields left out of the preimage (its own digest, signature). */
	readonly exclude?: readonly string[];
}

/** `${type}:${sha256}` over the canonical preimage. */
export const digest = function digest(
	type: string,
	value: unknown,
	options: DigestOptions = {}
): Hash {
	let preimage = value;
	if (
		options.exclude?.length &&
		isPlainObject(value) &&
		!isCanonicalSet(value)
	) {
		const excluded = new Set(options.exclude);
		preimage = Object.fromEntries(
			Object.entries(value).filter(([key]) => !excluded.has(key))
		);
	}
	return `${type}:${sha256Hex(canonicalize(preimage))}`;
};
