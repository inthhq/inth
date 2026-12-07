/**
 * Checks the Inth script registry's `released` signature on an entry
 * before the loader points a script at it.
 *
 * The browser's SRI check proves the bytes match `integrity`, but the
 * registry list that carries `integrity` comes from Inth's backend. The
 * public keys (or their SHA-256 digests, for larger post-quantum keys) ship
 * in this package, so a backend that changes the list cannot make a script
 * load bytes Inth never released. WebCrypto checks it; no library.
 *
 * Inth builds the signed statement itself from the URL the integration
 * would load, the entry's `integrity` and the signature's own fields, so a
 * signature over another statement, URL or hash does not verify.
 */

import { SIGNING_KEYS } from './signing-keys';
import type {
	RegistrySigningAlgorithm,
	RegistrySigningKey,
	RegistrySigningKeys,
} from './signing-keys';

export type {
	RegistrySigningAlgorithm,
	RegistrySigningKey,
	RegistrySigningKeys,
} from './signing-keys';

/** A `released` signature on a registry entry. */
export interface RegistrySignature {
	/** Optional algorithm identifier; authoritative algorithm comes from the pinned key. */
	algorithm?: string;
	keyId: string;
	/** Raw signature bytes in standard base64 (64 bytes for P-256, 3,309 for ML-DSA-65). */
	value: string;
	/** The SHA-256 of the bytes, lowercase hex. */
	sha256: string;
	/** When the release was signed, as ISO 8601. */
	signedAt: string;
	/**
	 * When the signature stops being valid, as ISO 8601. Only a legacy
	 * `inth-script-registry-v2` release carries it; an
	 * `inth-script-registry-v3` release has none and does not expire, so a
	 * long-lived build-time manifest keeps verifying. The registry withdraws
	 * a release by no longer serving its file.
	 */
	expiresAt?: string;
}

/** The format of a legacy release signature, which expires. */
const SIGNING_FORMAT_V2 = 'inth-script-registry-v2';

/** The format of a release signature that does not expire. */
const SIGNING_FORMAT_V3 = 'inth-script-registry-v3';

/**
 * The longest a legacy (`inth-script-registry-v2`) release signature may be
 * valid. Such a signature was signed again before this ran out, and not for
 * a version the registry withdrew.
 */
const MAX_LIFETIME_MS = 14 * 24 * 60 * 60 * 1000;

/**
 * How far ahead of this device's clock a release may say it was signed. A
 * clock can run slow, but a release dated further ahead was not signed by
 * a registry that keeps time.
 */
const MAX_CLOCK_SKEW_MS = 24 * 60 * 60 * 1000;

/**
 * Whether a signature's times let it be used at `now`: `signedAt` parses
 * and is no more than {@link MAX_CLOCK_SKEW_MS} after `now`. A legacy
 * signature with `expiresAt` must also not have expired, and must have
 * been valid for no longer than {@link MAX_LIFETIME_MS}.
 *
 * @internal
 */
export const isRegistrySignatureCurrent = function isRegistrySignatureCurrent(
	signature: Pick<RegistrySignature, 'signedAt' | 'expiresAt'>,
	now: number
): boolean {
	const signedAt = Date.parse(signature.signedAt);
	if (Number.isNaN(signedAt) || signedAt > now + MAX_CLOCK_SKEW_MS) {
		return false;
	}
	if (signature.expiresAt === undefined) {
		return true;
	}
	const expiresAt = Date.parse(signature.expiresAt);
	return (
		!Number.isNaN(expiresAt) &&
		expiresAt > now &&
		expiresAt > signedAt &&
		expiresAt - signedAt <= MAX_LIFETIME_MS
	);
};

/**
 * Whether `signature` has run out and is otherwise well formed: its times
 * parse, its lifetime is within the limit and it was not dated ahead, but
 * `expiresAt` has passed. Only such a signature counts as none where
 * signatures are not required; any other bad time is refused. A signature
 * with no `expiresAt` never runs out.
 *
 * @internal
 */
export const isRegistrySignatureExpired = function isRegistrySignatureExpired(
	signature: Pick<RegistrySignature, 'signedAt' | 'expiresAt'>,
	now = Date.now()
): boolean {
	if (signature.expiresAt === undefined) {
		return false;
	}
	const expiresAt = Date.parse(signature.expiresAt);
	if (Number.isNaN(expiresAt) || expiresAt > now) {
		return false;
	}
	// Judged as at a moment it was current: only the expiry has passed
	return isRegistrySignatureCurrent(signature, expiresAt - 1);
};

/** Expected raw signature byte lengths by algorithm. */
const SIGNATURE_LENGTHS: Readonly<Record<RegistrySigningAlgorithm, number>> = {
	'ecdsa-p256': 64,
	'ml-dsa-65': 3309,
};

const fromBase64 = (value: string): Uint8Array<ArrayBuffer> | null => {
	try {
		return Uint8Array.from(atob(value), (char) => char.charCodeAt(0));
	} catch {
		return null;
	}
};

const toBase64 = (bytes: Uint8Array): string => {
	let binary = '';
	for (const byte of bytes) {
		binary += String.fromCharCode(byte);
	}
	return btoa(binary);
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * A signature as an entry carries it, or `null` when it is malformed.
 * Fields Inth does not know are ignored. An `expiresAt` that is absent or
 * `null` reads as a signature that does not expire.
 *
 * @internal
 */
export const parseRegistrySignature = function parseRegistrySignature(
	value: unknown
): RegistrySignature | null {
	if (!isRecord(value)) {
		return null;
	}
	const {
		algorithm,
		expiresAt,
		keyId,
		sha256,
		signedAt,
		value: signature,
	} = value;
	if (
		typeof keyId !== 'string' ||
		typeof sha256 !== 'string' ||
		typeof signedAt !== 'string' ||
		!(
			expiresAt === undefined ||
			expiresAt === null ||
			typeof expiresAt === 'string'
		) ||
		typeof signature !== 'string' ||
		(algorithm !== undefined &&
			(typeof algorithm !== 'string' || algorithm === ''))
	) {
		return null;
	}
	const parsed: RegistrySignature = {
		keyId,
		sha256,
		signedAt,
		value: signature,
	};
	if (typeof expiresAt === 'string') {
		parsed.expiresAt = expiresAt;
	}
	if (algorithm !== undefined) {
		parsed.algorithm = algorithm;
	}
	return parsed;
};

/** Maximum number of additional signatures accepted on a single registry entry. */
const MAX_ENTRY_SIGNATURES = 8;

/**
 * Additional signatures as an entry carries them, or `null` when the value
 * is not an array of at most {@link MAX_ENTRY_SIGNATURES} valid signatures.
 *
 * @internal
 */
export const parseRegistrySignatures = function parseRegistrySignatures(
	value: unknown
): RegistrySignature[] | null {
	if (!Array.isArray(value) || value.length > MAX_ENTRY_SIGNATURES) {
		return null;
	}
	const parsed: RegistrySignature[] = [];
	for (const item of value) {
		const signature = parseRegistrySignature(item);
		if (signature === null) {
			return null;
		}
		parsed.push(signature);
	}
	return parsed;
};

/**
 * The bytes the registry signs when it releases a version, or `null` when
 * a field cannot be one: a time that does not parse, or a line break that
 * could shift one field into the next. A release with no `expiresAt` is
 * `inth-script-registry-v3` with no expiry line; one with `expiresAt` is
 * the legacy `inth-script-registry-v2`, its expiry last.
 *
 * @internal
 */
export const releaseStatement = function releaseStatement(fields: {
	url: string;
	integrity: string;
	sha256: string;
	signedAt: string;
	expiresAt?: string;
}): Uint8Array<ArrayBuffer> | null {
	const signedAt = Date.parse(fields.signedAt);
	const expiresAt =
		fields.expiresAt === undefined ? undefined : Date.parse(fields.expiresAt);
	if (Number.isNaN(signedAt) || Number.isNaN(expiresAt)) {
		return null;
	}
	const lines = [
		expiresAt === undefined ? SIGNING_FORMAT_V3 : SIGNING_FORMAT_V2,
		'released',
		fields.url,
		fields.integrity,
		fields.sha256,
		new Date(signedAt).toISOString(),
		...(expiresAt === undefined ? [] : [new Date(expiresAt).toISOString()]),
	];
	if (lines.some((line) => /[\r\n]/u.test(line))) {
		return null;
	}
	return new TextEncoder().encode(lines.join('\n'));
};

const importedKeys = new Map<string, Promise<CryptoKey>>();

const importParams = (
	algorithm: RegistrySigningAlgorithm
): EcKeyImportParams | AlgorithmIdentifier =>
	algorithm === 'ml-dsa-65'
		? { name: 'ML-DSA-65' }
		: { name: 'ECDSA', namedCurve: 'P-256' };

const verifyParams = (
	algorithm: RegistrySigningAlgorithm
): EcdsaParams | AlgorithmIdentifier =>
	algorithm === 'ml-dsa-65'
		? { name: 'ML-DSA-65' }
		: { hash: 'SHA-256', name: 'ECDSA' };

const importKeyUncached = async (
	cacheKey: string,
	algorithm: RegistrySigningAlgorithm,
	spkiBytes: Uint8Array<ArrayBuffer>
): Promise<CryptoKey> => {
	try {
		return await crypto.subtle.importKey(
			'spki',
			spkiBytes,
			importParams(algorithm),
			false,
			['verify']
		);
	} catch (error) {
		importedKeys.delete(cacheKey);
		throw error;
	}
};

const pinnedKeyCacheId = (pinned: RegistrySigningKey): string =>
	`${pinned.algorithm}:${'spki' in pinned ? pinned.spki : pinned.spkiSha256}`;

const importKey = (
	pinned: RegistrySigningKey,
	spkiBytes: Uint8Array<ArrayBuffer>
): Promise<CryptoKey> => {
	const cacheKey = pinnedKeyCacheId(pinned);
	let key = importedKeys.get(cacheKey);
	if (!key) {
		key = importKeyUncached(cacheKey, pinned.algorithm, spkiBytes);
		importedKeys.set(cacheKey, key);
	}
	return key;
};

const isUnsupportedError = (error: unknown): boolean =>
	typeof error === 'object' &&
	error !== null &&
	'name' in error &&
	error.name === 'NotSupportedError';

/**
 * Whether this runtime's WebCrypto supports `algorithm`. An empty SPKI import
 * fails with `NotSupportedError` when the algorithm is absent, and `DataError`
 * when the algorithm is implemented.
 */
const isAlgorithmSupported = async (
	algorithm: RegistrySigningAlgorithm
): Promise<boolean> => {
	if (typeof crypto === 'undefined' || !crypto.subtle) {
		return false;
	}
	try {
		await crypto.subtle.importKey(
			'spki',
			new Uint8Array(0),
			importParams(algorithm),
			false,
			['verify']
		);
		return true;
	} catch (error) {
		return !isUnsupportedError(error);
	}
};

/**
 * Resolves the verified SPKI bytes for a pinned key. Inline pins decode
 * directly; hash pins look up the base64 SPKI in `registryKeys[keyId]` and
 * check its SHA-256 against the pinned digest before trusting it.
 */
const resolvePinnedSpki = async (
	pinned: RegistrySigningKey,
	keyId: string,
	registryKeys?: Readonly<Record<string, string>>
): Promise<Uint8Array<ArrayBuffer> | null> => {
	if ('spki' in pinned) {
		const bytes = fromBase64(pinned.spki);
		return bytes && bytes.length > 0 ? bytes : null;
	}
	const wireSpki =
		registryKeys && Object.hasOwn(registryKeys, keyId)
			? registryKeys[keyId]
			: undefined;
	if (typeof wireSpki !== 'string') {
		return null;
	}
	const bytes = fromBase64(wireSpki);
	if (!bytes || bytes.length === 0) {
		return null;
	}
	const digest = toBase64(
		new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
	);
	return digest === pinned.spkiSha256 ? bytes : null;
};

/**
 * The absolute URL a vendor `src` loads from, or `null` when it has none.
 * A protocol-relative URL, such as Microsoft UET's `//bat.bing.com/bat.js`,
 * reads as https, the only scheme the registry serves. A path, such as
 * `/scripts/at.js`, resolves against the page's base URL, as the browser
 * resolves it; a server has no page, so it leaves that entry to the browser.
 * The `href` has no fragment, no empty query and no trailing dot on its
 * host, none of which changes the file a server sends.
 */
const vendorHref = (src: string): string | null => {
	try {
		const url = new URL(
			src.startsWith('//') ? `https:${src}` : src,
			globalThis.document?.baseURI ?? globalThis.location?.href
		);
		url.hash = '';
		// An empty query names the same file; the registry signs the URL
		// without its `?`
		if (url.search === '') {
			url.search = '';
		}
		if (url.hostname.endsWith('.')) {
			url.hostname = url.hostname.slice(0, -1);
		}
		return url.href;
	} catch {
		return null;
	}
};

type SignatureOutcome =
	| { readonly status: 'invalid' }
	| { readonly status: 'unknown-key' }
	| {
			readonly algorithm: RegistrySigningAlgorithm;
			readonly status: 'unsupported';
	  }
	| {
			readonly algorithm: RegistrySigningAlgorithm;
			readonly status: 'valid';
	  };

const verifyOneSignature = async (
	input: {
		url: string;
		integrity: string;
		signature: RegistrySignature;
	},
	keys: RegistrySigningKeys,
	registryKeys?: Readonly<Record<string, string>>,
	now = Date.now()
): Promise<SignatureOutcome> => {
	const pinned = SIGNING_KEYS[keys].get(input.signature.keyId);
	if (!pinned) {
		return { status: 'unknown-key' };
	}
	if (
		input.signature.algorithm !== undefined &&
		input.signature.algorithm !== pinned.algorithm
	) {
		return { status: 'invalid' };
	}
	const signature = fromBase64(input.signature.value);
	const url = vendorHref(input.url);
	if (url === null) {
		return { status: 'invalid' };
	}
	const statement = releaseStatement({
		expiresAt: input.signature.expiresAt,
		integrity: input.integrity,
		sha256: input.signature.sha256,
		signedAt: input.signature.signedAt,
		url,
	});
	if (
		!statement ||
		!isRegistrySignatureCurrent(input.signature, now) ||
		signature?.length !== SIGNATURE_LENGTHS[pinned.algorithm] ||
		typeof crypto === 'undefined' ||
		!crypto.subtle
	) {
		return { status: 'invalid' };
	}
	try {
		const spkiBytes = await resolvePinnedSpki(
			pinned,
			input.signature.keyId,
			registryKeys
		);
		if (!spkiBytes) {
			return { status: 'invalid' };
		}
		const key = await importKey(pinned, spkiBytes);
		const verified = await crypto.subtle.verify(
			verifyParams(pinned.algorithm),
			key,
			signature,
			statement
		);
		return verified
			? { algorithm: pinned.algorithm, status: 'valid' }
			: { status: 'invalid' };
	} catch (error) {
		return isUnsupportedError(error)
			? { algorithm: pinned.algorithm, status: 'unsupported' }
			: { status: 'invalid' };
	}
};

/**
 * Whether `signature` is a key's in `keys` over the `released` statement
 * for `url` and `integrity`, and current: not dated ahead of this clock
 * by more than a day and, for a legacy signature with `expiresAt`, not
 * expired and valid for no longer than 14 days. `url` is the URL the
 * integration would load from
 * the vendor. False for anything malformed, an unknown key, an unsupported
 * WebCrypto algorithm, or a page with no WebCrypto, one that is not a secure
 * context, such as plain http on a host other than localhost; never throws.
 *
 * @internal
 */
export const verifyReleaseSignature = async function verifyReleaseSignature(
	input: {
		url: string;
		integrity: string;
		signature: RegistrySignature;
	},
	keys: RegistrySigningKeys = 'production',
	registryKeys?: Readonly<Record<string, string>>
): Promise<boolean> {
	return (
		(await verifyOneSignature(input, keys, registryKeys)).status === 'valid'
	);
};

/** Algorithms that `SIGNING_KEYS[keys]` requires whenever the browser supports them. */
const requiredAlgorithmsFor = (
	keys: RegistrySigningKeys
): RegistrySigningAlgorithm[] => {
	const required = new Set<RegistrySigningAlgorithm>();
	for (const entry of SIGNING_KEYS[keys].values()) {
		if (entry.required) {
			required.add(entry.algorithm);
		}
	}
	return [...required];
};

/**
 * Verifies a set of current release signatures on one entry. Every signature
 * whose key is pinned and whose algorithm this runtime supports must verify;
 * unknown keys (such as future rotations) and algorithms this browser does
 * not support yet (such as ML-DSA in browsers without WebCrypto PQC) are
 * skipped only when at least one pinned, supported signature verifies. When
 * `SIGNING_KEYS[keys]` marks an algorithm `required: true`, runtimes that
 * support it refuse entries missing a valid signature for that algorithm,
 * preventing hybrid stripping.
 */
const verifyReleaseSignatures = async (
	input: {
		url: string;
		integrity: string;
		signatures: readonly RegistrySignature[];
	},
	keys: RegistrySigningKeys,
	registryKeys: Readonly<Record<string, string>> | undefined,
	now: number
): Promise<boolean> => {
	const outcomes = await Promise.all(
		input.signatures.map((signature) =>
			verifyOneSignature(
				{ integrity: input.integrity, signature, url: input.url },
				keys,
				registryKeys,
				now
			)
		)
	);
	if (
		outcomes.some((outcome) => outcome.status === 'invalid') ||
		!outcomes.some((outcome) => outcome.status === 'valid')
	) {
		return false;
	}
	const verified = new Set(
		outcomes.flatMap((outcome) =>
			outcome.status === 'valid' ? [outcome.algorithm] : []
		)
	);
	const unsupported = new Set(
		outcomes.flatMap((outcome) =>
			outcome.status === 'unsupported' ? [outcome.algorithm] : []
		)
	);
	const missingRequired = requiredAlgorithmsFor(keys).filter(
		(algorithm) => !(verified.has(algorithm) || unsupported.has(algorithm))
	);
	if (missingRequired.length === 0) {
		return true;
	}
	const supported = await Promise.all(
		missingRequired.map((algorithm) => isAlgorithmSupported(algorithm))
	);
	return !supported.some(Boolean);
};

/**
 * Finished checks by {@link checkKey}, shared by every loader. A long-lived
 * server sees each entry the registry sends it, so the map starts over once
 * it holds {@link MAX_SETTLED}. A verifier keeps the verdicts it gave, so
 * only a new verifier, such as a later server render, checks again.
 */
const settled = new Map<string, boolean>();
const MAX_SETTLED = 512;
const running = new Map<string, Promise<boolean>>();

const checkKey = (
	keys: RegistrySigningKeys,
	url: string,
	integrity: string,
	signatures: readonly RegistrySignature[],
	registryKeys?: Readonly<Record<string, string>>
): string =>
	JSON.stringify([
		keys,
		url,
		integrity,
		signatures.map((signature) => [
			signature.algorithm ?? null,
			signature.keyId,
			signature.value,
			signature.sha256,
			signature.signedAt,
			signature.expiresAt ?? null,
			registryKeys && Object.hasOwn(registryKeys, signature.keyId)
				? (registryKeys[signature.keyId] ?? null)
				: null,
		]),
	]);

/** Checks one entry and keeps the result for every loader. */
const runCheck = async (
	key: string,
	input: {
		url: string;
		integrity: string;
		signatures: readonly RegistrySignature[];
	},
	keys: RegistrySigningKeys,
	registryKeys: Readonly<Record<string, string>> | undefined,
	now: number
): Promise<boolean> => {
	const valid = await verifyReleaseSignatures(input, keys, registryKeys, now);
	if (settled.size >= MAX_SETTLED) {
		settled.clear();
	}
	settled.set(key, valid);
	running.delete(key);
	return valid;
};

const notifyWhenDone = async (
	check: Promise<boolean>,
	keep: (valid: boolean) => void,
	onSettled: (() => void) | undefined
): Promise<void> => {
	keep(await check);
	onSettled?.();
};

/**
 * What the loader does with a registry entry: `load` it, `wait` while its
 * signature is checked, or `refuse` it, so the script loads neither from
 * the registry nor from its vendor.
 */
export type RegistryEntryVerdict = 'load' | 'refuse' | 'wait';

/** The part of a registry entry its signature check reads. */
export interface SignedRegistryEntry {
	integrity?: string;
	/** Absent when the entry has none; `null` when it is malformed. */
	signature?: RegistrySignature | null;
	/** Additional release signatures; `null` when malformed. */
	signatures?: readonly RegistrySignature[] | null;
}

/**
 * All signatures attached to `entry`, or `null` when either `signature` or
 * `signatures` is malformed.
 *
 * @internal
 */
export const collectEntrySignatures = function collectEntrySignatures(
	entry: Pick<SignedRegistryEntry, 'signature' | 'signatures'>
): RegistrySignature[] | null {
	if (entry.signature === null || entry.signatures === null) {
		return null;
	}
	const collected: RegistrySignature[] = [];
	if (entry.signature) {
		collected.push(entry.signature);
	}
	if (entry.signatures) {
		for (const signature of entry.signatures) {
			collected.push(signature);
		}
	}
	return collected;
};

/**
 * Decides each registry entry by its signature(s), checking each one once.
 *
 * @param options.requireSignatures - Whether an entry with no signature is
 * refused. An invalid signature is refused either way.
 * @param options.keys - Whose keys to trust.
 * @param options.onSettled - Called when a check the verdict waited on
 * finishes, so the caller can resolve its scripts again.
 * @returns A function from the URL the integration would load, its registry
 * entry, and any wire public keys to a verdict.
 * @internal
 */
export const createRegistryVerifier = function createRegistryVerifier(options: {
	requireSignatures: boolean;
	keys: RegistrySigningKeys;
	onSettled?: () => void;
}): (
	url: string,
	entry: SignedRegistryEntry,
	registryKeys?: Readonly<Record<string, string>>,
	now?: number
) => RegistryEntryVerdict {
	// The checks this verifier waits on, and the verdicts it has given. A
	// verdict stays here when the shared cache starts over, so a loader
	// never waits again on an entry it already decided.
	const watched = new WeakSet<Promise<boolean>>();
	const decided = new Map<string, boolean>();
	return (url, entry, registryKeys, now = Date.now()) => {
		const collected = collectEntrySignatures(entry);
		if (collected === null) {
			return 'refuse';
		}
		if (collected.length === 0) {
			return options.requireSignatures ? 'refuse' : 'load';
		}
		if (typeof entry.integrity !== 'string') {
			return 'refuse';
		}
		const href = vendorHref(url);
		if (href === null) {
			return 'refuse';
		}
		// Read the clock on every call: a verdict kept from before the
		// signature expired must not load it after. A signature that only
		// ran out counts as none, so a build-time snapshot of the list keeps
		// loading by default, and only a site that requires signatures
		// refuses it. Any other bad time is refused, as a bad signature is.
		const current: RegistrySignature[] = [];
		for (const signature of collected) {
			if (isRegistrySignatureCurrent(signature, now)) {
				current.push(signature);
			} else if (!isRegistrySignatureExpired(signature, now)) {
				return 'refuse';
			}
		}
		if (current.length === 0) {
			return options.requireSignatures ? 'refuse' : 'load';
		}
		const key = checkKey(
			options.keys,
			href,
			entry.integrity,
			current,
			registryKeys
		);
		const result = decided.get(key) ?? settled.get(key);
		if (result !== undefined) {
			decided.set(key, result);
			return result ? 'load' : 'refuse';
		}
		let check = running.get(key);
		if (!check) {
			check = runCheck(
				key,
				{ integrity: entry.integrity, signatures: current, url: href },
				options.keys,
				registryKeys,
				now
			);
			running.set(key, check);
		}
		if (!watched.has(check)) {
			watched.add(check);
			void notifyWhenDone(
				check,
				(valid) => decided.set(key, valid),
				options.onSettled
			);
		}
		return 'wait';
	};
};
