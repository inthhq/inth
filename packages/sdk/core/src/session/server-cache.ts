import type { V3Manifest, V3Wording } from '@inth/sdk-schema/v3';
/**
 * Process-wide schema-3 manifest and wording caches shared between server
 * renders (`firstPaintForRequest`) and same-origin consent routes
 * (`createPoliciesConsentRoute` / `createConsentRoute`).
 *
 * Stored on `globalThis` via `Symbol.for` so separate server route bundles in
 * the same process (for example Next.js App Router layouts and route handlers)
 * reuse the manifest fetched by the first render without another upstream hit.
 */
import { V3_ROUTES } from '@inth/sdk-schema/v3-wire';

import { boundedSet } from '../libs/bounded-map.model';
import {
	forbidsReuse,
	parseCacheDirectiveSeconds,
	readUpstreamAge,
} from '../libs/cache-directive.model';
import { trimTrailingSlash } from '../libs/trim-slash';

/** Default freshness window when upstream omits `s-maxage` / `max-age`. */
export const DEFAULT_SERVER_MANIFEST_MAX_AGE_MS = 60_000;

/** Maximum entries kept in a schema-3 wording cache (FIFO eviction). */
export const MAX_SERVER_WORDING_CACHE_ENTRIES = 256;

/** Freshness metadata stored alongside a cached schema-3 manifest. */
export interface CachedServerManifestMeta {
	readonly fetchedAt: number;
	readonly maxAgeMs: number;
	readonly upstreamAge: number;
	readonly cacheControl?: string;
}

/**
 * Current HTTP `Age` in seconds for a cached schema-3 manifest entry:
 * upstream `Age` plus elapsed whole seconds since it was fetched.
 */
export const cachedServerManifestAge = function cachedServerManifestAge(
	meta: CachedServerManifestMeta | undefined,
	now = Date.now()
): number {
	if (meta === undefined) {
		return 0;
	}
	return (
		meta.upstreamAge + Math.max(0, Math.floor((now - meta.fetchedAt) / 1000))
	);
};

interface ServerPoliciesCache {
	manifests: Map<string, V3Manifest>;
	manifestMeta: WeakMap<
		Map<string, V3Manifest>,
		Map<string, CachedServerManifestMeta>
	>;
	wording: Map<string, V3Wording>;
}

const CACHE_KEY = Symbol.for('@inth/sdk/server-policies-cache');

const cacheSlot = (): ServerPoliciesCache => {
	const holder = globalThis as Record<symbol, ServerPoliciesCache | undefined>;
	let slot = holder[CACHE_KEY];
	if (slot === undefined) {
		const manifests = new Map<string, V3Manifest>();
		const manifestMeta = new WeakMap<
			Map<string, V3Manifest>,
			Map<string, CachedServerManifestMeta>
		>([[manifests, new Map<string, CachedServerManifestMeta>()]]);
		slot = {
			manifestMeta,
			manifests,
			wording: new Map<string, V3Wording>(),
		};
		holder[CACHE_KEY] = slot;
	}
	return slot;
};

const metaMapFor = (
	cache: Map<string, V3Manifest>
): Map<string, CachedServerManifestMeta> => {
	const { manifestMeta } = cacheSlot();
	let meta = manifestMeta.get(cache);
	if (meta === undefined) {
		meta = new Map<string, CachedServerManifestMeta>();
		manifestMeta.set(cache, meta);
	}
	return meta;
};

/** Schema-3 manifests shared across server renders and consent routes. */
export const serverManifestCache: Map<string, V3Manifest> =
	cacheSlot().manifests;

/** Schema-3 wording responses shared across server renders and consent routes. */
export const serverWordingCache: Map<string, V3Wording> = cacheSlot().wording;

/**
 * Canonical cache key for a schema-3 manifest: the explicit `manifestUrl`
 * when set, else `${backendURL}/v1/consent/manifest`.
 */
export const manifestCacheKey = function manifestCacheKey(
	backendURL: string,
	manifestUrl?: string
): string {
	return manifestUrl ?? `${trimTrailingSlash(backendURL)}${V3_ROUTES.manifest}`;
};

/**
 * Freshness TTL in milliseconds derived from upstream `Cache-Control`
 * (`s-maxage`, then `max-age`, adjusted by `Age`), `0` when reuse is
 * forbidden (`no-store`, `no-cache`, `private`), or
 * {@link DEFAULT_SERVER_MANIFEST_MAX_AGE_MS} when no lifetime directive is sent.
 */
export const manifestFreshnessMs = function manifestFreshnessMs(
	cacheControl: string | null | undefined,
	ageHeader?: string | null
): number {
	if (forbidsReuse(cacheControl)) {
		return 0;
	}
	const ttlSeconds =
		parseCacheDirectiveSeconds(cacheControl, 's-maxage') ??
		parseCacheDirectiveSeconds(cacheControl, 'max-age');
	if (ttlSeconds === undefined) {
		return DEFAULT_SERVER_MANIFEST_MAX_AGE_MS;
	}
	const remainingSeconds = ttlSeconds - readUpstreamAge(ageHeader);
	return Math.max(0, remainingSeconds * 1000);
};

/**
 * Reads a cached schema-3 manifest from `cache` when still valid at `now`
 * (neither past `validUntil` nor past its freshness TTL), else `undefined`.
 */
export const readManifestCache = function readManifestCache(
	cache: Map<string, V3Manifest>,
	key: string,
	now = Date.now()
):
	| { manifest: V3Manifest; meta: CachedServerManifestMeta | undefined }
	| undefined {
	const manifest = cache.get(key);
	if (manifest === undefined) {
		return undefined;
	}
	if (manifest.validUntil !== null && now > Date.parse(manifest.validUntil)) {
		return undefined;
	}
	const meta = metaMapFor(cache).get(key);
	if (meta !== undefined && now - meta.fetchedAt >= meta.maxAgeMs) {
		return undefined;
	}
	return { manifest, meta };
};

/**
 * Stores a schema-3 manifest in `cache` with its freshness metadata. Drops the
 * entry instead of caching when `maxAgeMs <= 0` (e.g. `no-store` / `max-age=0`).
 */
export const writeManifestCache = function writeManifestCache(
	cache: Map<string, V3Manifest>,
	key: string,
	manifest: V3Manifest,
	options: {
		now?: number;
		cacheControl?: string | null;
		age?: string | null;
		maxAgeMs?: number;
	} = {}
): void {
	const maxAgeMs =
		options.maxAgeMs ?? manifestFreshnessMs(options.cacheControl, options.age);
	const meta = metaMapFor(cache);
	if (maxAgeMs <= 0) {
		cache.delete(key);
		meta.delete(key);
		return;
	}
	cache.set(key, manifest);
	const entryMeta: {
		fetchedAt: number;
		maxAgeMs: number;
		upstreamAge: number;
		cacheControl?: string;
	} = {
		fetchedAt: options.now ?? Date.now(),
		maxAgeMs,
		upstreamAge: readUpstreamAge(options.age),
	};
	if (options.cacheControl) {
		entryMeta.cacheControl = options.cacheControl;
	}
	meta.set(key, entryMeta);
};

/** Removes `key` and its freshness metadata from `cache`. */
export const deleteManifestCache = function deleteManifestCache(
	cache: Map<string, V3Manifest>,
	key: string
): void {
	cache.delete(key);
	metaMapFor(cache).delete(key);
};

/**
 * Stores a schema-3 wording response in `cache`, keeping the cache bounded to
 * `maxEntries` via FIFO eviction.
 */
export const writeWordingCache = function writeWordingCache(
	cache: Map<string, V3Wording>,
	key: string,
	wording: V3Wording,
	maxEntries = MAX_SERVER_WORDING_CACHE_ENTRIES
): void {
	boundedSet(cache, key, wording, maxEntries);
};

/**
 * Returns the cached schema-3 manifest for `manifestUrl` when still fresh and
 * valid at `now`, else `undefined`.
 */
export const readCachedServerManifest = function readCachedServerManifest(
	manifestUrl: string,
	now = Date.now()
): V3Manifest | undefined {
	return readManifestCache(serverManifestCache, manifestUrl, now)?.manifest;
};

/**
 * Returns the cached schema-3 manifest and its freshness metadata for
 * `manifestUrl` when still fresh and valid at `now`, else `undefined`.
 */
export const readCachedServerManifestEntry =
	function readCachedServerManifestEntry(
		manifestUrl: string,
		now = Date.now()
	):
		| { manifest: V3Manifest; meta: CachedServerManifestMeta | undefined }
		| undefined {
		return readManifestCache(serverManifestCache, manifestUrl, now);
	};

/**
 * Returns the cached schema-3 wording for `(templateSet, language)`, else
 * `undefined`.
 */
export const readCachedServerWording = function readCachedServerWording(
	templateSet: string,
	language: string
): V3Wording | undefined {
	return serverWordingCache.get(`${templateSet}\u0000${language}`);
};

/** Empties the process-wide schema-3 manifest and wording caches. */
export const clearServerPoliciesCache =
	function clearServerPoliciesCache(): void {
		serverManifestCache.clear();
		metaMapFor(serverManifestCache).clear();
		serverWordingCache.clear();
	};
