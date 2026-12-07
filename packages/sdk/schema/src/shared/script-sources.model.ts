import type { JsonValue } from './policy/policy-rule-fingerprint.model';

/**
 * Where a script registry serves one script, as the manifest and `/v1/consent/init`
 * carry it.
 */
export interface ScriptSourceWire {
	/** The script's URL at the registry. */
	src: string;
	/** Its SRI hash, such as `sha384-…`. */
	integrity: string;
	/**
	 * `data-*` attributes for the script's tag: a string sets one the page
	 * does not set itself, and `null` removes it.
	 */
	attributes?: Record<string, string | null>;
	/**
	 * Inth's primary signature that it released these bytes. Inth rebuilds the
	 * signed statement from the URL its integration would have loaded,
	 * `integrity` and the fields here, then checks it against a key it
	 * ships with. `null`, like an absent field, means the entry has none.
	 */
	signature?: ScriptSignatureWire | null;
	/**
	 * Additional release signatures for this entry, such as a post-quantum
	 * signature paired with `signature` during an algorithm transition. When
	 * current signatures are present across `signature` and `signatures`, Inth
	 * checks every signature whose key it pins and whose algorithm the browser
	 * supports, and requires at least one to verify. When an entry has no
	 * current signatures (absent, empty, or all expired), it follows the
	 * `requireSignatures` setting.
	 */
	signatures?: ScriptSignatureWire[] | null;
	/**
	 * Dotted paths into the integration's own options, such as
	 * `initOptions.sdkServer`. When the options set any of them, the script
	 * does not load, from the registry or the vendor: with that option its
	 * loader downloads code from a server the registry cannot pin. A value
	 * of `undefined`, `null`, `''`, `false` or `0` is unset.
	 */
	refuseIfSet?: string[];
	/**
	 * The vendor URL this entry is a copy of. A script the Inth server sends
	 * on `load` takes the entry only when this equals the URL its manifest
	 * loads; a script declared in code takes it by `id`, as before.
	 */
	upstreamUrl?: string;
}

/**
 * The Inth script registry's `released` signature over one version.
 *
 * The signed bytes are, joined by `\n`: `inth-script-registry-v3`,
 * `released`, the vendor URL as a parsed URL's `href` (without a fragment
 * or a trailing dot on the host), `integrity`, `sha256` and `signedAt`.
 * Inth builds them itself, so a signature over another statement, URL,
 * hash or time does not verify. Such a signature does not expire, so a
 * long-lived build-time manifest keeps verifying; the registry withdraws a
 * release by no longer serving its file.
 *
 * A legacy signature also carries `expiresAt`. Its bytes start with
 * `inth-script-registry-v2` and end with `expiresAt`, and it is used only
 * before `expiresAt` and only when valid for at most 14 days.
 */
export interface ScriptSignatureWire {
	/**
	 * Optional signing algorithm identifier, such as `ecdsa-p256` or `ml-dsa-65`.
	 * Inth always takes the authoritative algorithm from its pinned key entry
	 * and refuses a mismatch when this field is present.
	 */
	algorithm?: string;
	/** The id of the signing key; Inth trusts only keys it ships with. */
	keyId: string;
	/**
	 * The raw signature bytes over the statement, in standard base64:
	 * 64 bytes (`r` then `s`, IEEE P1363) for `ecdsa-p256`, or 3,309 raw
	 * FIPS 204 bytes for `ml-dsa-65`.
	 */
	value: string;
	/** The SHA-256 of the bytes, lowercase hex. */
	sha256: string;
	/** When the release was signed, ISO 8601 with milliseconds in UTC. */
	signedAt: string;
	/**
	 * When a legacy (`inth-script-registry-v2`) signature stops being valid,
	 * ISO 8601 with milliseconds in UTC. Absent on a signature that does not
	 * expire.
	 */
	expiresAt?: string;
}

/**
 * A script registry's sources by script `id`. An entry of `null` means
 * the registry has no version it may serve, so the script does not load.
 */
export type ScriptSourcesWire = Record<string, ScriptSourceWire | null>;

/**
 * Where a script registry serves one file a vendor's loader downloads
 * while it runs, such as LogRocket's logger.
 */
export interface ScriptFileWire {
	/** The file's URL at the registry. */
	src: string;
	/** Its SRI hash, such as `sha384-…`. */
	integrity: string;
}

/**
 * A script registry's files by the exact absolute vendor URL a loader
 * requests. An entry of `null` means the registry holds or rejects that
 * file, so it does not load, and never from the vendor URL either.
 */
export type ScriptFilesWire = Record<string, ScriptFileWire | null>;

/**
 * What the Inth script registry tells Inth, on a manifest or `/v1/consent/init`.
 * Fields Inth does not know are ignored, so a later backend can add them.
 */
export interface ScriptRegistryWire {
	/** Where the registry serves each script, by script `id`. */
	sources?: ScriptSourcesWire;
	/**
	 * Public signing keys referenced by hash-pinned signatures, keyed by
	 * `keyId`, as SubjectPublicKeyInfo in standard base64. Inth hashes each
	 * key with SHA-256 and accepts it only when it matches the pinned digest.
	 */
	keys?: Record<string, string>;
	/**
	 * Files loaders download at run time, keyed by the exact absolute vendor
	 * URL the loader requests.
	 */
	files?: ScriptFilesWire;
	/**
	 * Scripts the project added on the Inth server, to load next to the
	 * scripts the site declares in code, when the site turns on
	 * `remoteScripts`. An empty list means there are none, and clears a
	 * cached one.
	 */
	load?: RemoteScriptWire[];
	/**
	 * `true` when the backend answered but could not read the project's
	 * registry, such as during an incident. It comes without `sources` and
	 * `files`, and differs from no `scriptRegistry` at all, which means the
	 * project has no registry: Inth keeps the last list this browser
	 * received and loads by it, as when `/v1/consent/init` fails. Alongside
	 * a list it is ignored, and the list applies.
	 */
	unavailable?: boolean;
}

/**
 * A script the Inth server tells Inth to load, built from an
 * `@inth/integrations` integration.
 */
export interface RemoteScriptWire {
	/** The vendor slug, which is also the manifest's `vendor` and the script's `id`. */
	id: string;
	/** The `@inth/integrations` registry key, such as `metaPixel`, for debugging. */
	integration: string;
	/**
	 * The integration's resolved manifest: plain JSON that Inth checks
	 * before it runs any of it.
	 */
	manifest: { [key: string]: JsonValue | undefined };
}

/**
 * Whether a `load` entry's manifest runs on a manifest runtime of `level`.
 * A manifest that needs only level 1 carries no `requires`; a newer one
 * carries the level it needs as a whole number from 1. Anything else, such
 * as `requires: 2` on a level 1 runtime or a `requires` that is not a whole
 * number, does not run.
 */
export const runsAtManifestLevel = function runsAtManifestLevel(
	manifest: unknown,
	level: number
): boolean {
	const requires =
		typeof manifest === 'object' && manifest !== null
			? (manifest as { requires?: unknown }).requires
			: undefined;
	return (
		requires === undefined ||
		(Number.isInteger(requires) &&
			(requires as number) >= 1 &&
			(requires as number) <= level)
	);
};

/**
 * `registry` without the `load` entries a manifest runtime of `level` cannot
 * run, for a caller this side serves or resolves a list for, or one no
 * server filtered for this runtime: copied from a static manifest, or kept
 * in a cache. An entry with `requires: 1` loses the field, because a level 1
 * manifest carries no `requires` and a level 1 SDK refuses one that does.
 * Returns `registry` itself when nothing changes. Malformed entries stay for
 * the loader to report.
 */
export const registryForManifestLevel = function registryForManifestLevel<
	Registry extends ScriptRegistryWire | undefined,
>(registry: Registry, level: number): Registry {
	const load = registry?.load;
	if (!Array.isArray(load)) {
		return registry;
	}
	let changed = false;
	const kept: RemoteScriptWire[] = [];
	for (const entry of load) {
		if (typeof entry !== 'object' || entry === null) {
			kept.push(entry);
			continue;
		}
		if (!runsAtManifestLevel(entry.manifest, level)) {
			changed = true;
			continue;
		}
		if (entry.manifest?.requires === 1) {
			const { requires: _levelOne, ...manifest } = entry.manifest;
			kept.push({ ...entry, manifest });
			changed = true;
			continue;
		}
		kept.push(entry);
	}
	return changed ? { ...registry, load: kept } : registry;
};
