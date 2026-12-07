import type {
	Script,
	ScriptSource,
} from '../../libs/script-loader/script.model';
import type { RegistryFiles } from './script-files';
import {
	collectEntrySignatures,
	isRegistrySignatureCurrent,
} from './script-signature.model';
import type {
	RegistryEntryVerdict,
	RegistrySignature,
} from './script-signature.model';

/** Script sources by script `id`, as `scriptLoader.sources` takes them. */
export type ScriptSources = Readonly<Record<string, ScriptSource>>;

/**
 * A source the script registry lists, with Inth's release signature(s).
 * `signature` is absent when the entry has none and `null` when it is
 * malformed; `signatures` holds any additional signatures for other algorithms.
 * `refuseIfSet` names paths into the integration's options that keep the
 * script from loading at all.
 */
export interface RegistrySource extends ScriptSource {
	signature?: RegistrySignature | null;
	signatures?: readonly RegistrySignature[] | null;
	readonly refuseIfSet?: readonly string[];
	/** The vendor URL the entry copies; see `ScriptSourceWire`. */
	upstreamUrl?: string;
}

/**
 * Sources the script registry lists, by script `id`. `null` marks a script
 * the registry lists without a source it can vouch for: it does not load,
 * and never from its own URL either.
 */
export type RegistrySources = Readonly<Record<string, RegistrySource | null>>;

/**
 * Decides a registry entry for `script` by its signature; see
 * `createRegistryVerifier`. `script.src` is still the vendor's URL.
 */
export type RegistryEntryCheck = (
	script: Script,
	entry: RegistrySource,
	registryKeys?: Readonly<Record<string, string>>,
	now?: number
) => RegistryEntryVerdict;

/**
 * Where the registry's list stands, as the loader reads it:
 * - `pending`: still on its way. Scripts it may list wait.
 * - `failed`: it could not be read. Every script loads from its own URL.
 * - `listed`: it arrived.
 */
export type ScriptRegistryState =
	| { readonly status: 'pending' }
	| { readonly status: 'failed' }
	| {
			readonly status: 'listed';
			readonly sources: RegistrySources;
			/** Wire public keys referenced by hash-pinned signatures, by key id. */
			readonly keys?: Readonly<Record<string, string>>;
			/** The files loaders download, by normalised vendor URL. */
			readonly files?: RegistryFiles;
	  };

/** A script the loader does not mount yet, or at all. */
export interface HeldScript {
	script: Script;
	/**
	 * `waiting` until the registry's list arrives and the entry's signature
	 * is checked; `refused` when the list names the script with an entry
	 * Inth cannot check: no https `src`, no integrity hash, or attributes
	 * that are not strings or `null`; `unsigned` when the entry's release
	 * signature is invalid, or missing where one is required; `unparsable`
	 * when a `scriptLoader.sources` entry gives an integrity with no hash a
	 * browser can parse, so the browser would check nothing; `option` when
	 * the entry's `refuseIfSet` names a path the script's integration
	 * options set, or the script carries no options to check.
	 */
	reason: 'option' | 'refused' | 'unparsable' | 'unsigned' | 'waiting';
	/** For `option`, the path its options set. */
	path?: string;
}

/**
 * Whether `options` set `path`, read as a loader reads an option: a value
 * of `undefined`, `null`, `''`, `false`, `0` or `NaN` is unset. Only own
 * properties count.
 */
const setsOption = (options: unknown, path: string): boolean => {
	let value = options;
	for (const key of path.split('.')) {
		if (
			!(value && (typeof value === 'object' || typeof value === 'function')) ||
			!Object.hasOwn(value, key)
		) {
			return false;
		}
		value = (value as Record<string, unknown>)[key];
	}
	return Boolean(value);
};

/**
 * The first `refuseIfSet` path a script's options set. A script that
 * carries no options cannot be checked, so the first path refuses it.
 *
 * @internal
 */
export const refusedOption = (
	script: Pick<Script, 'integrationOptions'>,
	paths: readonly string[] | undefined
): string | undefined => {
	if (!paths?.length) {
		return undefined;
	}
	const options = script.integrationOptions;
	if (!options) {
		return paths[0];
	}
	return paths.find((path) => setsOption(options, path));
};

/** A script list with each script's source applied. */
export interface ResolvedScripts {
	/** Scripts to mount, each pointed at its source. */
	scripts: Script[];
	/** Scripts held back, unchanged. */
	held: HeldScript[];
	/**
	 * When the release signature of each script that loads from a signed
	 * registry entry expires, as a time in milliseconds. A script must not
	 * mount from it after that, though it resolved before.
	 */
	expiresAt: Map<Script, number>;
}

const SRI_STRENGTH: Readonly<Record<string, number>> = {
	sha256: 1,
	sha384: 2,
	sha512: 3,
};

const sriStrength = (token: string): number =>
	SRI_STRENGTH[token.split('-')[0] ?? ''] ?? 0;

/** One SRI hash token of an algorithm browsers check, options allowed. */
const SRI_TOKEN =
	/^sha(?:256|384|512)-[A-Za-z0-9+/_-]+={0,2}(?:\?[\x21-\x7e]*)?$/u;

/**
 * The hashes a browser reads from SRI metadata, options cut. A browser
 * splits it on ASCII whitespace only and skips a token it cannot parse,
 * so a hash next to a non-breaking space is not one.
 *
 * @internal
 */
export const sriHashes = (metadata: string): string[] =>
	metadata
		.split(/[\t\n\f\r ]+/u)
		.filter((token) => SRI_TOKEN.test(token))
		.map((token) => token.split('?')[0] ?? '');

/**
 * Whether a browser checking `pinned` accepts the bytes `integrity`
 * describes. Browsers compare only the pin's hashes of its strongest
 * algorithm, so `sha512-a sha384-b` rejects bytes whose only listed hash
 * is `sha384-b`.
 *
 * @internal
 */
export const pinAllows = (pinned: string, integrity: string): boolean => {
	const pins = sriHashes(pinned);
	const strongest = Math.max(0, ...pins.map(sriStrength));
	const hashes = new Set(sriHashes(integrity));
	return pins.some(
		(token) => sriStrength(token) === strongest && hashes.has(token)
	);
};

/** An attribute name a source may set or remove on a tag. */
const DATA_ATTRIBUTE = /^data-[a-z0-9][a-z0-9._-]*$/u;

/**
 * `attributes`, which already holds the script's own, with a source's tag
 * attributes applied. A string is set unless the script sets that
 * attribute; a `null` removes it. Only `data-*` names apply: a source must
 * not add an event handler or change how the browser fetches the file.
 */
const withTagAttributes = (
	attributes: Record<string, string>,
	own: Readonly<Record<string, string>>,
	tagAttributes: ScriptSource['attributes']
): Record<string, string> => {
	if (!tagAttributes || typeof tagAttributes !== 'object') {
		return attributes;
	}
	const ownNames = new Set(Object.keys(own).map((name) => name.toLowerCase()));
	// One value per name: with two spellings of a name, the later one wins.
	const effective = new Map<string, string | null>();
	for (const [rawName, value] of Object.entries(tagAttributes)) {
		const name = rawName.toLowerCase();
		if (
			DATA_ATTRIBUTE.test(name) &&
			(value === null || typeof value === 'string')
		) {
			effective.set(name, value);
		}
	}
	const removed = new Set<string>();
	const added: [string, string][] = [];
	for (const [name, value] of effective) {
		if (value === null) {
			removed.add(name);
		} else if (!ownNames.has(name)) {
			added.push([name, value]);
		}
	}
	return Object.fromEntries([
		...Object.entries(attributes).filter(
			([name]) => !removed.has(name.toLowerCase())
		),
		...added,
	]);
};

/**
 * Point a script at a source. A script's own `integrity` always stays: it
 * moves to a source that lists the same hash, or one with no hash, and
 * keeps its own URL when the source lists another.
 */
const applySource = (script: Script, source: ScriptSource): Script => {
	if (!(script.src && typeof source.src === 'string' && source.src)) {
		return script;
	}
	const own = script.attributes ?? {};
	// HTML attribute names are case-insensitive: `Integrity` is the same pin
	// as `integrity`, and a source's hash must not replace it on the element.
	const isPin = (name: string): boolean => name.toLowerCase() === 'integrity';
	// With two spellings, the element ends on the last one set.
	const pinned = Object.entries(own).findLast(([name]) => isPin(name))?.[1];
	const ownWithoutPin = Object.fromEntries(
		Object.entries(own).filter(([name]) => !isPin(name))
	);
	const attributes = withTagAttributes(ownWithoutPin, own, source.attributes);
	if (pinned?.trim()) {
		// The script pins its bytes. A source whose hash the pin does not
		// list serves other bytes, so the script keeps its own URL. Either
		// way the pin stays on the element, and the browser refuses any
		// bytes it does not allow, whoever answers at the source's URL.
		if (source.integrity && !pinAllows(pinned, source.integrity)) {
			return script;
		}
		return {
			...script,
			attributes: {
				...attributes,
				crossorigin: 'anonymous',
				integrity: pinned,
			},
			src: source.src,
		};
	}
	if (source.integrity) {
		attributes.integrity = source.integrity;
		attributes.crossorigin = 'anonymous';
	}
	return { ...script, attributes, src: source.src };
};

/**
 * Why the registry's `entry` holds `script` back, or `undefined` when it
 * loads: from the entry, or from its own URL when there is none.
 */
const heldReason = (
	script: Script,
	entry: RegistrySource | null | undefined,
	verify: RegistryEntryCheck | undefined,
	registryKeys: Readonly<Record<string, string>> | undefined,
	now: number
): HeldScript['reason'] | undefined => {
	if (entry === null) {
		return 'refused';
	}
	if (!entry) {
		return undefined;
	}
	const verdict = verify?.(script, entry, registryKeys, now) ?? 'load';
	if (verdict === 'load') {
		return undefined;
	}
	return verdict === 'wait' ? 'waiting' : 'unsigned';
};

/**
 * How the registry's `entry` holds `script` back, or `undefined` when it
 * loads. An entry whose `refuseIfSet` names an option the script's
 * options set refuses it before its signature is checked.
 */
const heldByRegistry = (
	script: Script,
	entry: RegistrySource | null | undefined,
	verify: RegistryEntryCheck | undefined,
	registryKeys: Readonly<Record<string, string>> | undefined,
	remote: boolean,
	now: number
): HeldScript | undefined => {
	const path =
		entry && !remote ? refusedOption(script, entry.refuseIfSet) : undefined;
	if (path !== undefined) {
		// With that option the loader downloads code from a server the
		// registry cannot pin, so neither URL may load it.
		return { path, reason: 'option', script };
	}
	const reason = heldReason(script, entry, verify, registryKeys, now);
	return reason ? { reason, script } : undefined;
};

const earliestSignatureExpiry = (
	entry: RegistrySource,
	now: number
): number | undefined => {
	const signatures = collectEntrySignatures(entry);
	if (!signatures || signatures.length === 0) {
		return undefined;
	}
	let earliest: number | undefined;
	for (const signature of signatures) {
		// A signature with no `expiresAt` does not expire
		if (
			signature.expiresAt === undefined ||
			!isRegistrySignatureCurrent(signature, now)
		) {
			continue;
		}
		const time = Date.parse(signature.expiresAt);
		if (earliest === undefined || time < earliest) {
			earliest = time;
		}
	}
	return earliest;
};

/**
 * The registry's entry for `script`. A script the Inth server sent takes an
 * entry only when its `upstreamUrl` is the URL the script loads; `null`
 * holds it back either way.
 */
const registryEntry = (
	state: ScriptRegistryState,
	script: Script,
	isRemote: ((script: Script) => boolean) | undefined
): RegistrySource | null | undefined => {
	const entry =
		state.status === 'listed' && Object.hasOwn(state.sources, script.id)
			? state.sources[script.id]
			: undefined;
	if (entry && isRemote?.(script) && entry.upstreamUrl !== script.src) {
		return undefined;
	}
	return entry;
};

/**
 * Point each script with an entry in `sources` at that entry's URL, and
 * each other script an integration built at the source the script
 * registry lists for it.
 *
 * Only a script that has a `src` changes: callback-only and inline scripts
 * have no file to replace. The copy keeps every other field, callbacks
 * included. An entry in `sources` wins over the registry's.
 *
 * While the registry's list is pending, an integration's script waits in
 * `held`. Once it arrives, a script the list does not name loads from its
 * own URL, as does every script when the list could not be read. A script
 * the list names with `null` stays held: loading it from its own URL would
 * undo the registry's hold.
 *
 * A registry entry applies only once `verify` lets it load. While its
 * signature is checked the script waits, and an entry it refuses holds
 * the script as `null` does.
 *
 * @param sources - Replacement URLs and integrity hashes by script `id`.
 * @param registry - Reads the registry's list; omit it when the registry
 * is off.
 * @param verify - Checks a registry entry's signature. Without it, every
 * entry loads.
 * @param isRemote - Whether the Inth server sent `script` on `load`. A
 * registry entry pins such a script only when its `upstreamUrl` is the URL
 * the script loads; `null` still holds it back.
 * @returns A function that resolves a script list.
 * @internal
 */
export const createScriptSourceResolver = function createScriptSourceResolver(
	sources: ScriptSources | undefined,
	registry?: () => ScriptRegistryState,
	verify?: RegistryEntryCheck,
	isRemote?: (script: Script) => boolean
): (scripts: readonly Script[]) => ResolvedScripts {
	// The same script and source resolve to the same copy, so resolving the
	// list again when the registry's list arrives does not remount a script
	// whose source did not change.
	const copies = new WeakMap<Script, { copy: Script; source: ScriptSource }>();
	const applyOnce = (script: Script, source: ScriptSource): Script => {
		const cached = copies.get(script);
		if (cached?.source === source) {
			return cached.copy;
		}
		const copy = applySource(script, source);
		copies.set(script, { copy, source });
		return copy;
	};
	return (scripts) => {
		const resolved: ResolvedScripts = {
			expiresAt: new Map(),
			held: [],
			scripts: [],
		};
		const state = registry?.();
		for (const script of scripts) {
			const listed =
				sources && Object.hasOwn(sources, script.id)
					? sources[script.id]
					: undefined;
			if (listed) {
				if (
					script.src &&
					listed.src &&
					listed.integrity !== undefined &&
					sriHashes(listed.integrity).length === 0
				) {
					resolved.held.push({ reason: 'unparsable', script });
				} else {
					resolved.scripts.push(applyOnce(script, listed));
				}
				continue;
			}
			if (!(state && script.integration && script.src)) {
				resolved.scripts.push(script);
				continue;
			}
			if (state.status === 'pending') {
				resolved.held.push({ reason: 'waiting', script });
				continue;
			}
			const entry = registryEntry(state, script, isRemote);
			const registryKeys = state.status === 'listed' ? state.keys : undefined;
			// Share one clock reading between verification and deadline recording
			// so a signature cannot pass `verify` and then be skipped as expired.
			const now = Date.now();
			const held = heldByRegistry(
				script,
				entry,
				verify,
				registryKeys,
				Boolean(isRemote?.(script)),
				now
			);
			if (held) {
				resolved.held.push(held);
			} else if (entry) {
				const copy = applyOnce(script, entry);
				resolved.scripts.push(copy);
				// A pin that does not allow the entry's hash keeps the script on
				// its own URL, so the entry's expiry does not apply to it
				if (copy !== script) {
					const expiresAt = earliestSignatureExpiry(entry, now);
					if (expiresAt !== undefined) {
						resolved.expiresAt.set(copy, expiresAt);
					}
				}
			} else {
				resolved.scripts.push(script);
			}
		}
		return resolved;
	};
};
