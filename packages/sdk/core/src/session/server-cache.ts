import type { V3Manifest, V3Wording } from '@inth/sdk-schema/v3';
/**
 * Process-wide schema-3 manifest and wording caches shared between server
 * renders (`firstPaintForRequest`) and same-origin consent routes
 * (`createPoliciesConsentRoute` / `createConsentRoute`).
 *
 * Stored on `globalThis` via `Symbol.for` so separate server route bundles in
 * the same process (for example Next.js App Router layouts and route handlers)
 * can reuse the same parsed manifest after any required revalidation.
 */
import { V3_ROUTES } from '@inth/sdk-schema/v3-wire';

import { boundedSet, mapFor } from '../libs/bounded-map.model';
import {
	forbidsReuse,
	parseCacheDirectiveSeconds,
	readUpstreamAge,
} from '../libs/cache-directive.model';
import { trimTrailingSlash } from '../libs/trim-slash';
import type { ManifestFill } from './server-manifest';

/** Default freshness window when upstream omits `s-maxage` / `max-age`. */
export const DEFAULT_SERVER_MANIFEST_MAX_AGE_MS = 60_000;

/** Cap both the number of variants and the number of outstanding reads. */
export const MAX_SERVER_MANIFEST_CACHE_ENTRIES = 128;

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

interface StoredMeta extends CachedServerManifestMeta {
	readonly etag?: string;
	/** Absent on older bundles. Replacing a Map entry must also detach its metadata. */
	readonly owner?: WeakSet<V3Manifest>;
}

type ManifestCache = Map<string, V3Manifest>;

interface ServerPoliciesCache {
	manifests: Map<string, V3Manifest>;
	manifestMeta: WeakMap<ManifestCache, Map<string, StoredMeta>>;
	fills?: WeakMap<ManifestCache, Map<string, ManifestFill>>;
	wording: Map<string, V3Wording>;
}

const CACHE_KEY = Symbol.for('@inth/sdk/server-policies-cache');

const cacheSlot = (): ServerPoliciesCache => {
	const holder = globalThis as Record<symbol, ServerPoliciesCache | undefined>;
	let slot = holder[CACHE_KEY];
	if (slot === undefined) {
		slot = {
			manifestMeta: new WeakMap(),
			manifests: new Map(),
			wording: new Map<string, V3Wording>(),
		};
		holder[CACHE_KEY] = slot;
	}
	return slot;
};

const metaMapFor = (cache: ManifestCache) =>
	mapFor(cacheSlot().manifestMeta, cache);

/** Shared across route bundles, even when an older bundle created the slot. */
export const manifestFillsFor = (cache: ManifestCache) =>
	mapFor((cacheSlot().fills ??= new WeakMap()), cache);

/** Schema-3 manifests shared across server renders and consent routes. */
export const serverManifestCache: Map<string, V3Manifest> =
	cacheSlot().manifests;

/** Schema-3 wording responses shared across server renders and consent routes. */
export const serverWordingCache: Map<string, V3Wording> = cacheSlot().wording;

/** An in-process path can name a different project on each request's origin. */
export const shareableManifestUrl = (url: string): boolean => {
	try {
		const { protocol, username, password } = new URL(url);
		return (
			(protocol === 'https:' || protocol === 'http:') && !username && !password
		);
	} catch {
		return false;
	}
};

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

/** The policy window applies even when the origin confirms an ETag. */
export const manifestValidAt = (manifest: V3Manifest, now: number): boolean =>
	Date.parse(manifest.issuedAt) <= now &&
	(manifest.validUntil === null || now <= Date.parse(manifest.validUntil));

/** Compression changes the wire format. Other variants must be part of the key. */
export const reusableManifestHeaders = function reusableManifestHeaders(
	headers: Pick<Headers, 'get'> | undefined,
	keyedHeaders?: ReadonlySet<string>
): boolean {
	if (headers && headers.get('set-cookie') !== null) {
		return false;
	}
	const vary = headers?.get('vary');
	return (
		!vary ||
		vary
			.toLowerCase()
			.split(',')
			.every((value) => {
				const name = value.trim();
				return name === 'accept-encoding' || keyedHeaders?.has(name);
			})
	);
};

// Older server bundles use any body stored under its URL as outage fallback.
// A body that needs validation must stay out of that lookup, including when
// an app passes the same Map to more than one version of the SDK.
const validationKey = (key: string): string => `\u0000${key}`;

const requiresValidation = (meta: CachedServerManifestMeta): boolean =>
	meta.maxAgeMs <= 0 ||
	/(?:^|,)\s*(?:must|proxy)-revalidate\s*(?:,|$)/iu.test(
		meta.cacheControl ?? ''
	);

const removeStoredManifest = (cache: ManifestCache, key: string): void => {
	cache.delete(key);
	cache.delete(validationKey(key));
	metaMapFor(cache).delete(key);
};

/** Identify the exact entry a refresh observes, even if it is expired. */
export const storedManifest = function storedManifest(
	cache: ManifestCache,
	key: string
): { manifest: V3Manifest; meta: StoredMeta | undefined } | undefined {
	const meta = metaMapFor(cache).get(key);
	const manifest = cache.get(key);
	if (manifest) {
		return {
			manifest,
			meta: meta?.owner && !meta.owner.has(manifest) ? undefined : meta,
		};
	}
	const body =
		meta && requiresValidation(meta)
			? cache.get(validationKey(key))
			: undefined;
	return body && meta?.owner?.has(body) ? { manifest: body, meta } : undefined;
};

/**
 * Losing a pending read's slot must not leave a withdrawn policy available
 * for outage fallback. Keep any newer read and its result. A successful
 * 304 replaces the metadata even though it keeps the same parsed object.
 */
export const discardStoredManifest = function discardStoredManifest(
	cache: ManifestCache,
	key: string,
	prior: ReturnType<typeof storedManifest>
): void {
	const current = storedManifest(cache, key);
	if (
		prior &&
		current?.manifest === prior.manifest &&
		current.meta === prior.meta
	) {
		removeStoredManifest(cache, key);
	}
};

/**
 * Reads a cached schema-3 manifest from `cache` when still valid at `now`
 * (neither past `validUntil` nor past its freshness TTL), else `undefined`.
 */
export const readManifestCache = function readManifestCache(
	cache: ManifestCache,
	key: string,
	now = Date.now()
): ReturnType<typeof storedManifest> {
	const entry = storedManifest(cache, key);
	const meta = entry?.meta;
	if (meta && (meta.maxAgeMs <= 0 || now - meta.fetchedAt >= meta.maxAgeMs)) {
		return undefined;
	}
	return entry && manifestValidAt(entry.manifest, now) ? entry : undefined;
};

/** Preserve outage fallback only for entries allowed to serve stale. */
export const staleManifest = function staleManifest(
	cache: ManifestCache,
	key: string,
	now: number
): V3Manifest | undefined {
	const entry = storedManifest(cache, key);
	const meta = entry?.meta;
	if (meta && requiresValidation(meta)) {
		return undefined;
	}
	return entry && manifestValidAt(entry.manifest, now)
		? entry.manifest
		: undefined;
};

/**
 * A public response with an ETag can be kept past its HTTP lifetime for
 * validation. It never counts as a fresh hit when max-age is zero.
 */
export const writeManifestCache = function writeManifestCache(
	cache: Map<string, V3Manifest>,
	key: string,
	manifest: V3Manifest,
	options: {
		now?: number;
		cacheControl?: string | null;
		age?: string | null;
		etag?: string;
		maxAgeMs?: number;
	} = {}
): void {
	const maxAgeMs =
		options.maxAgeMs ?? manifestFreshnessMs(options.cacheControl, options.age);
	if (forbidsReuse(options.cacheControl) || (maxAgeMs <= 0 && !options.etag)) {
		removeStoredManifest(cache, key);
		return;
	}
	const meta: StoredMeta = {
		...(options.cacheControl && { cacheControl: options.cacheControl }),
		...(options.etag && { etag: options.etag }),
		fetchedAt: options.now ?? Date.now(),
		maxAgeMs,
		owner: new WeakSet([manifest]),
		upstreamAge: readUpstreamAge(options.age),
	};
	const validate = requiresValidation(meta);
	cache.delete(validate ? key : validationKey(key));
	boundedSet(
		cache,
		validate ? validationKey(key) : key,
		manifest,
		MAX_SERVER_MANIFEST_CACHE_ENTRIES
	);
	boundedSet(metaMapFor(cache), key, meta, MAX_SERVER_MANIFEST_CACHE_ENTRIES);
};

/** Removes `key` and its freshness metadata from `cache`. */
export const deleteManifestCache = function deleteManifestCache(
	cache: Map<string, V3Manifest>,
	key: string
): void {
	removeStoredManifest(cache, key);
	cacheSlot().fills?.get(cache)?.delete(key);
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
		const entry = readManifestCache(serverManifestCache, manifestUrl, now);
		if (!entry?.meta) {
			return entry;
		}
		// Keep the public cache entry serializable and its validator private.
		const { owner: _owner, etag: _etag, ...meta } = entry.meta;
		return { manifest: entry.manifest, meta };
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
		cacheSlot().fills?.get(serverManifestCache)?.clear();
		serverWordingCache.clear();
	};
