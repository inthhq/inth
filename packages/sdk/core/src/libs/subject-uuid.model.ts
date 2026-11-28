/**
 * UUIDv7 identifiers for the `/v1` routes: subject IDs and idempotency keys.
 *
 * @packageDocumentation
 */

const toHex = (byte: number): string => byte.toString(16).padStart(2, '0');

const UUID_V7_MAX_MS = 2 ** 48 - 1;

const randomBytes = (length: number): Uint8Array => {
	const bytes = new Uint8Array(length);
	const webCrypto = (
		globalThis as {
			crypto?: { getRandomValues?: (array: Uint8Array) => Uint8Array };
		}
	).crypto;
	if (typeof webCrypto?.getRandomValues === 'function') {
		return webCrypto.getRandomValues(bytes);
	}
	for (let index = 0; index < length; index += 1) {
		bytes[index] = Math.floor(Math.random() * 256);
	}
	return bytes;
};

/**
 * Makes a UUIDv7: 48 bits of Unix milliseconds, then 74 random bits.
 *
 * @returns A UUIDv7 in lowercase canonical text.
 * @example
 * ```ts
 * generateUuidV7(); // '0193e5a8-6f00-7c3a-8a1b-5d2e7f9a0b1c'
 * ```
 */
export const generateUuidV7 = function generateUuidV7(): string {
	const bytes = randomBytes(16);
	const now = Math.min(Math.max(Math.trunc(Date.now()), 0), UUID_V7_MAX_MS);
	const view = new DataView(bytes.buffer);
	view.setUint16(0, Math.floor(now / 2 ** 32), false);
	view.setUint32(2, now % 2 ** 32, false);
	bytes[6] = ((bytes[6] ?? 0) % 16) + 0x70;
	bytes[8] = ((bytes[8] ?? 0) % 64) + 0x80;
	const hex = Array.from(bytes, toHex).join('');
	return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
};

/**
 * Makes the idempotency key of one user action. Make it once, keep it with
 * the action, and send the same key on every retry.
 *
 * @returns A UUIDv7.
 */
export const createIdempotencyKey = generateUuidV7;
