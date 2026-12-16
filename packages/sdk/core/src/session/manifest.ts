/**
 * Manifest and offline modes for schema 3 (impl/sdk.md §3.10).
 *
 * The manifest is a pre-resolved table of `[territory, ageCell, policyHash]`
 * rows holding from `issuedAt` to `validUntil` (or unbounded when `validUntil`
 * is `null`), plus a wording reference `{ default, offer, templateSet }` with
 * no text. A site age range that widens to several cells has no row, and that
 * visitor uses hosted `/init`.
 *
 * - Manifest mode (`createManifestTransport`): the view is built from the
 *   manifest plus wording fetched from `/v1/consent/wording` (cached by
 *   `(templateSet, language)`, falling back to `wording.default` when the
 *   requested tag is not offered). When the table or wording cannot answer,
 *   hosted `/init` runs.
 * - Offline mode (`offlinePolicyFromManifest`): a bundled table plus bundled
 *   wording in the same format, kept by the session and asked again for each
 *   age or language.
 */

import type { AgeInput } from '@inth/policies/types';
import { ageCell } from '@inth/policies/vocabulary';
import type {
	V3InitOutput,
	V3InitQuery,
	V3Manifest,
	V3Resolution,
	V3Wording,
} from '@inth/sdk-schema/v3';
import {
	encodeAgeParam,
	expandManifestWording,
	parseAgeParam,
	parseV3ManifestWire as parseV3Manifest,
	parseV3WordingWire as parseV3Wording,
	resolveManifestWordingLanguage,
	V3_FALLBACK_TERRITORY,
	V3_ROUTES,
} from '@inth/sdk-schema/v3-wire';

import { serverManifest } from '#server-manifest';

import { deepFreeze } from '../libs/freeze-data.model';
import {
	initVersionHeaders,
	isBackendManifestUrl,
} from '../libs/inth-version-header';
import { trimTrailingSlash } from '../libs/trim-slash';
import { ConsentRequestError, readRequestError } from './consent-request-error';
import {
	deleteManifestCache,
	manifestCacheKey,
	manifestValidAt,
	readManifestCache,
	reusableManifestHeaders,
	serverManifestCache,
	serverWordingCache,
	shareableManifestUrl,
	staleManifest,
	writeManifestCache,
	writeWordingCache,
} from './server-cache';
import type { FetchLike, V2Transport, V2View } from './transport';
import { createV2Transport, TEST_CONTEXT_HEADER } from './transport';

/**
 * The single age cell `input` widens to in `ageBounds`, in the `age`
 * parameter encoding, or `null` when it spans several cells.
 */
export const manifestAgeCell = function manifestAgeCell(
	input: AgeInput,
	ageBounds: readonly number[]
): string | null {
	if (input === 'unknown') {
		return 'unknown';
	}
	const cell = ageCell(input, ageBounds);
	if (cell === 'unknown') {
		return 'unknown';
	}
	const bounds = [...new Set(ageBounds)].sort((a, b) => a - b);
	const lower = cell.atLeast;
	const next =
		lower === undefined ? bounds[0] : bounds.find((bound) => bound > lower);
	if (cell.below !== next || (lower === undefined && next === undefined)) {
		return null;
	}
	return encodeAgeParam(cell);
};

/** The country an ISO 3166-2 subdivision (`US-CA`) is in. */
const isoParent = (territory: string): string | undefined => {
	const index = territory.indexOf('-');
	return index > 0 ? territory.slice(0, index) : undefined;
};

/**
 * The territory and every territory containing it, nearest first. A
 * subdivision the manifest names no parent for is still in its country.
 */
const containing = function containing(
	manifest: V3Manifest,
	territory: string | null
): string[] {
	const chain: string[] = [];
	let current = territory ?? undefined;
	while (current !== undefined && !chain.includes(current)) {
		chain.push(current);
		current = manifest.territories[current]?.parent ?? isoParent(current);
	}
	return [...chain, V3_FALLBACK_TERRITORY];
};

/**
 * The policy hash and matched table row territory the table gives a territory
 * and age, or `null` when the age spans several cells or no row holds.
 */
export const lookupManifestRow = function lookupManifestRow(
	manifest: V3Manifest,
	territory: string | null,
	age: AgeInput
): { hash: string; row: string } | null {
	const cell = manifestAgeCell(age, manifest.ageBounds);
	if (cell === null) {
		return null;
	}
	for (const candidate of containing(manifest, territory)) {
		const row = manifest.table.find(
			([rowTerritory, rowCell]) =>
				rowTerritory === candidate && rowCell === cell
		);
		if (row) {
			return { hash: row[2], row: row[0] };
		}
	}
	return null;
};

/**
 * The policy hash the table gives a territory and age, or `null` when the
 * age spans several cells or no row holds.
 */
export const lookupManifest = function lookupManifest(
	manifest: V3Manifest,
	territory: string | null,
	age: AgeInput
): string | null {
	return lookupManifestRow(manifest, territory, age)?.hash ?? null;
};

/**
 * The policy hash every territory gets for an age, when they all get the
 * same one and the fallback row holds it; else `null`.
 */
const locationFreeLookup = function locationFreeLookup(
	manifest: V3Manifest,
	age: AgeInput
): string | null {
	const cell = manifestAgeCell(age, manifest.ageBounds);
	const rows = manifest.table.filter(([, rowCell]) => rowCell === cell);
	const hashes = new Set(rows.map(([, , hash]) => hash));
	const fallback = rows.some(
		([territory]) => territory === V3_FALLBACK_TERRITORY
	);
	return cell !== null && fallback && hashes.size === 1
		? ([...hashes][0] ?? null)
		: null;
};

/**
 * Picks the offered language for `requested`: case-insensitive RFC 4647
 * right-truncation lookup (`zh-Hans-CN` -> `zh-Hans` -> `zh`, `fr-CA` -> `fr`),
 * then `ref.default`.
 */
export const resolveWordingLanguage = function resolveWordingLanguage(
	ref: V3Manifest['wording'],
	requested: string | undefined
): string {
	return resolveManifestWordingLanguage(ref, requested);
};

/** The parts of an init body the manifest lacks. */
export interface ManifestView {
	/** Matched table row territory (for example `DE` when resolving `DE-BY`), used to hydrate deduped `policy.coverage.territory`. */
	matchedRow?: string | null;
	policyHash: string;
	resolution: V3Resolution;
	serverTime: string;
	wording: V3Wording;
}

/**
 * An init body from a manifest row and its wording. Throws when the manifest
 * holds no such policy.
 */
export const initFromManifest = function initFromManifest(
	manifest: V3Manifest,
	view: ManifestView
): V3InitOutput {
	const rawPolicy = manifest.policies[view.policyHash];
	if (rawPolicy === undefined) {
		throw new RangeError(`The manifest has no policy ${view.policyHash}`);
	}
	const coverageTerritory =
		view.matchedRow && view.matchedRow !== V3_FALLBACK_TERRITORY
			? view.matchedRow
			: view.resolution.place.territory;
	const policy =
		rawPolicy.coverage.territory === null &&
		(rawPolicy.coverage.status === 'active' ||
			rawPolicy.coverage.status === 'expired') &&
		coverageTerritory !== null
			? {
					...rawPolicy,
					coverage: {
						...rawPolicy.coverage,
						territory: coverageTerritory,
					},
				}
			: rawPolicy;
	const adapters = policy.adapters ?? [];
	const output: V3InitOutput = {
		ageBounds: manifest.ageBounds,
		artifact: manifest.artifact,
		envelopeInputs: { ...manifest.envelopeInputs, adapters },
		policy: policy.adapters === undefined ? { ...policy, adapters } : policy,
		resolution: view.resolution,
		schema: 3,
		scriptRegistry: manifest.scriptRegistry,
		serverTime: view.serverTime,
		wording: view.wording,
	};
	if (manifest.branding !== undefined) {
		output.branding = manifest.branding;
	}
	if (manifest.unclaimed) {
		output.unclaimed = manifest.unclaimed;
	}
	return output;
};

/** The resolution a client binds locally: the row's age cell, no place source. */
const localResolution = function localResolution(
	cell: string,
	territory: string | null,
	registration: V3Resolution['registration'],
	at: string
): V3Resolution {
	const input = parseAgeParam(cell) ?? 'unknown';
	return {
		age: { input, source: input === 'unknown' ? 'none' : 'site' },
		at,
		packs: [],
		place: { source: 'none', territory },
		registration,
	};
};

/** The template set hash for a resolved policy in `manifest`: its own, else the manifest's default. */
const templateSetForPolicy = (
	manifest: V3Manifest,
	policyHash: string
): string =>
	manifest.policies[policyHash]?.templateSet ?? manifest.wording.templateSet;

const wordingRefForPolicy = (
	manifest: V3Manifest,
	policyHash: string
): V3Manifest['wording'] => {
	const templateSet = templateSetForPolicy(manifest, policyHash);
	return templateSet === manifest.wording.templateSet
		? manifest.wording
		: { ...manifest.wording, templateSet };
};

export interface OfflineManifestOptions {
	/** The visitor's territory, as the site knows it; `null` reads the fallback row. */
	territory: string | null;
	/**
	 * Bundled wording for the manifest: one wording object, a map keyed by
	 * BCP 47 tag, or a map keyed by templateSet hash (holding a wording object
	 * or a map keyed by BCP 47 tag). Optional when the manifest carries inline
	 * normalized wording.
	 */
	wording?:
		| V3Wording
		| Readonly<Record<string, V3Wording>>
		| Readonly<Record<string, Readonly<Record<string, V3Wording>>>>;
	/** Wall clock for the table's validity (default `Date.now`). */
	now?: () => number;
}

const isSingleWording = (value: unknown): value is V3Wording =>
	typeof value === 'object' &&
	value !== null &&
	'slots' in value &&
	Array.isArray((value as { slots?: unknown }).slots);

const pickOfflineWording = function pickOfflineWording(
	manifest: V3Manifest,
	policyHash: string,
	source: OfflineManifestOptions['wording'],
	requested: string | undefined
): V3Wording {
	const ref = wordingRefForPolicy(manifest, policyHash);
	if (source === undefined) {
		const inline = expandManifestWording(
			manifest.wording,
			ref.templateSet,
			requested
		);
		if (inline === null) {
			throw new RangeError(
				`Manifest has no inline wording for set ${ref.templateSet}`
			);
		}
		return inline;
	}
	if (isSingleWording(source)) {
		return parseV3Wording(source);
	}
	const bySet = Object.hasOwn(source, ref.templateSet)
		? (source as Record<string, unknown>)[ref.templateSet]
		: undefined;
	if (bySet !== undefined) {
		if (isSingleWording(bySet)) {
			return parseV3Wording(bySet);
		}
		if (typeof bySet === 'object' && bySet !== null) {
			const langMap = bySet as Readonly<Record<string, V3Wording>>;
			const lang = resolveWordingLanguage(ref, requested);
			const raw = langMap[lang] ?? langMap[ref.default];
			if (raw === undefined) {
				throw new RangeError(
					`No bundled wording for set ${ref.templateSet} language ${lang}`
				);
			}
			return parseV3Wording(raw);
		}
	}
	const langMap = source as Readonly<Record<string, V3Wording>>;
	const lang = resolveWordingLanguage(ref, requested);
	const raw = langMap[lang] ?? langMap[ref.default];
	if (raw === undefined) {
		throw new RangeError(`No bundled wording for language ${lang}`);
	}
	return parseV3Wording(raw);
};

/**
 * Offline mode: the policy a bundled table gives each `/init` query, for
 * `createConsentSession({ policy })`. The session asks again when the age or
 * language changes and holds every gate closed once the table's `validUntil`
 * passes (when non-null).
 *
 * @throws {RangeError} From the returned function, when the table is not
 * valid at the time, the age spans several cells, or no row holds.
 */
export const offlinePolicyFromManifest = function offlinePolicyFromManifest(
	input: unknown,
	options: OfflineManifestOptions
): (query: V3InitQuery) => V2View {
	const manifest = parseV3Manifest(input);
	const now = options.now ?? Date.now;
	return (query) => {
		const at = now();
		if (!manifestValidAt(manifest, at)) {
			throw new RangeError('The bundled manifest is not valid at this time');
		}
		const age = parseAgeParam(query.age ?? 'unknown');
		const cell = age === null ? null : manifestAgeCell(age, manifest.ageBounds);
		const matched =
			age === null ? null : lookupManifestRow(manifest, options.territory, age);
		if (cell === null || matched === null) {
			throw new RangeError('The bundled manifest has no row for this visitor');
		}
		const instant = new Date(at).toISOString();
		const wording = pickOfflineWording(
			manifest,
			matched.hash,
			options.wording,
			query.lang
		);
		return {
			...initFromManifest(manifest, {
				matchedRow: matched.row,
				policyHash: matched.hash,
				resolution: localResolution(cell, options.territory, 'none', instant),
				serverTime: instant,
				wording,
			}),
			validUntil: manifest.validUntil,
		};
	};
};

export interface ManifestTransportOptions {
	/**
	 * Package to identify if the manifest falls back to hosted init.
	 * @internal
	 */
	sdkPackage?: string;
	backendURL: string;
	/**
	 * Base URL for `GET /v1/consent/manifest` and `GET /v1/consent/wording`
	 * when it differs from `backendURL` (such as a same-origin `routePrefix`).
	 * Defaults to `backendURL`.
	 */
	manifestBaseURL?: string;
	/**
	 * Explicit URL for `GET /v1/consent/manifest`, overriding
	 * `${manifestBaseURL}/v1/consent/manifest`.
	 */
	manifestUrl?: string;
	/**
	 * Base URL for fallback `GET /v1/consent/init` when it differs from
	 * `backendURL`. Defaults to `backendURL`.
	 */
	initBaseURL?: string;
	fetch?: FetchLike;
	testContext?: string | null;
	headers?: Record<string, string>;
	/** Headers for the server's table request when /init takes different ones. @internal */
	manifestHeaders?: Readonly<Record<string, string>>;
	/** Wall clock for the manifest's validity (default `Date.now`). */
	now?: () => number;
	/**
	 * The visitor's territory as the site knows it (from its server render,
	 * say). Without it the table answers only when every territory gets the
	 * same row for the visitor's age; otherwise hosted `/init` does.
	 */
	territory?: string | null;
	/**
	 * A pre-loaded schema-3 manifest (such as a build-time snapshot). Used
	 * without fetching `/v1/consent/manifest` while it is valid and has not
	 * been invalidated (for example, on a wording 404).
	 */
	snapshot?: V3Manifest;
	/**
	 * Manifests shared across transports, such as one per server process;
	 * each is read again once its `validUntil` passes (when non-null).
	 */
	cache?: Map<string, V3Manifest>;
	/**
	 * Wording responses cached by `(templateSet, language)` across
	 * transports. Immutable per templateSet hash.
	 */
	wordingCache?: Map<string, V3Wording>;
}

const queryString = (query: Record<string, string | undefined>): string =>
	new URLSearchParams(
		Object.entries(query)
			.filter((entry): entry is [string, string] => entry[1] !== undefined)
			.sort(([a], [b]) => (a < b ? -1 : 1))
	).toString();

// A browser's own caches can answer a relative route offline. A server
// with a window shim must never reuse a process-wide entry by path.
const browserCachePath = (url: string, options: ManifestTransportOptions) =>
	typeof window !== 'undefined' &&
	url.startsWith('/') &&
	!url.startsWith('//') &&
	options.cache !== serverManifestCache &&
	options.wordingCache !== serverWordingCache;

/**
 * Construct a transport with an already validated snapshot, if present.
 * @internal
 */
export const parsedManifestTransport = function parsedManifestTransport(
	options: ManifestTransportOptions
): V2Transport {
	const hosted = createV2Transport({ ...options, sdkMode: 'manifest' });
	const manifestBase = trimTrailingSlash(
		options.manifestBaseURL ?? options.backendURL
	);
	const defaultManifestEndpoint = manifestCacheKey(manifestBase);
	const manifestEndpoint = manifestCacheKey(manifestBase, options.manifestUrl);
	const isDefaultManifestEndpoint =
		manifestEndpoint === defaultManifestEndpoint;
	const fetchImpl = options.fetch ?? (globalThis.fetch as unknown as FetchLike);
	const now = options.now ?? Date.now;
	const baseHeaders: Record<string, string> = {
		...(options.manifestHeaders ?? options.headers),
	};
	if (options.testContext) {
		baseHeaders[TEST_CONTEXT_HEADER] = options.testContext;
	}
	const canShare =
		(options.cache !== undefined || options.wordingCache !== undefined) &&
		shareableManifestUrl(manifestEndpoint);
	const shared =
		canShare && typeof window === 'undefined' ? serverManifest : undefined;
	let variant: string | undefined;
	if (shared) {
		variant = shared.key(manifestEndpoint, baseHeaders);
	} else if (
		Object.keys(baseHeaders).length === 0 &&
		(canShare || browserCachePath(manifestEndpoint, options))
	) {
		variant = manifestEndpoint;
	}
	const cacheKey = variant ?? manifestEndpoint;
	const cache =
		(variant === undefined ? undefined : options.cache) ??
		new Map<string, V3Manifest>();
	const wordingCache =
		(variant === undefined ? undefined : options.wordingCache) ??
		new Map<string, V3Wording>();
	let territoryOverride: string | null | undefined;
	let inlineSnapshot = options.snapshot;

	const get = function get(url: string, etag?: string) {
		// Scoped cookies are for the manifest alone, never wording.
		const headers =
			options.manifestHeaders && url !== manifestEndpoint
				? Object.fromEntries(
						Object.entries(baseHeaders).filter(
							([name]) => name.toLowerCase() !== 'cookie'
						)
					)
				: baseHeaders;
		const requestHeaders: Record<string, string> = {
			...(isBackendManifestUrl(url, options.backendURL) &&
				initVersionHeaders(url)),
			...headers,
			...(etag && { 'if-none-match': etag }),
		};
		return fetchImpl(url, {
			credentials: 'same-origin',
			headers:
				shared && url === manifestEndpoint
					? shared.headers(requestHeaders)
					: requestHeaders,
			method: 'GET',
		});
	};

	const getJson = async function getJson(url: string): Promise<unknown> {
		const response = await get(url);
		if (!response.ok) {
			throw await readRequestError(response);
		}
		return await response.json();
	};

	const fetchManifest = async function fetchManifest(): Promise<V3Manifest> {
		if (shared && variant !== undefined) {
			const result = await shared.read({
				cache,
				key: cacheKey,
				now,
				request: (etag) => get(manifestEndpoint, etag),
			});
			if ('error' in result) {
				throw await readRequestError(result.error);
			}
			return result.manifest;
		}
		const response = await get(manifestEndpoint);
		if (!response.ok) {
			throw await readRequestError(response);
		}
		const manifest = parseV3Manifest(await response.json());
		// Server builds with a browser shim can still have a shared render cache.
		if (
			cache === serverManifestCache ||
			(cache === options.cache && options.manifestHeaders)
		) {
			deepFreeze(manifest);
		}
		writeManifestCache(cache, cacheKey, manifest, {
			age: response.headers?.get('age'),
			cacheControl: reusableManifestHeaders(response.headers)
				? response.headers?.get('cache-control')
				: 'no-store',
			now: now(),
		});
		return manifest;
	};

	const manifestFor = async function manifestFor(
		fresh = false
	): Promise<V3Manifest> {
		if (!fresh) {
			const at = now();
			const cached = readManifestCache(cache, cacheKey, at)?.manifest;
			const inlineValid =
				inlineSnapshot !== undefined &&
				(inlineSnapshot.validUntil === null ||
					at <= Date.parse(inlineSnapshot.validUntil));
			if (inlineValid && inlineSnapshot !== undefined) {
				if (
					cached !== undefined &&
					Date.parse(cached.issuedAt) > Date.parse(inlineSnapshot.issuedAt)
				) {
					return cached;
				}
				return inlineSnapshot;
			}
			if (cached !== undefined) {
				return cached;
			}
		}
		try {
			return await fetchManifest();
		} catch (error) {
			if (
				!fresh &&
				!(error instanceof ConsentRequestError && error.status === 404)
			) {
				const stale = staleManifest(cache, cacheKey, now());
				if (stale !== undefined) {
					return stale;
				}
			}
			throw error;
		}
	};

	const wordingFor = async function wordingFor(
		manifest: V3Manifest,
		ref: V3Manifest['wording'],
		requestedLang: string | undefined
	): Promise<V3Wording> {
		const lang = resolveWordingLanguage(ref, requestedLang);
		const key = `${ref.templateSet}\u0000${lang}`;
		const cached = wordingCache.get(key);
		if (cached !== undefined) {
			return cached;
		}
		const inline = expandManifestWording(
			manifest.wording,
			ref.templateSet,
			requestedLang
		);
		if (inline !== null) {
			writeWordingCache(wordingCache, key, inline);
			return inline;
		}
		const qs = queryString({ lang, set: ref.templateSet });
		const wording = parseV3Wording(
			await getJson(`${manifestBase}${V3_ROUTES.wording}?${qs}`)
		);
		writeWordingCache(wordingCache, key, wording);
		return wording;
	};

	const lookupRowForTerritory = (
		manifest: V3Manifest,
		age: AgeInput
	): {
		matchedRow: string | null;
		policyHash: string | null;
		territory: string | null;
	} => {
		const configuredTerritory =
			territoryOverride === undefined ? options.territory : territoryOverride;
		if (configuredTerritory !== undefined) {
			const matched = lookupManifestRow(manifest, configuredTerritory, age);
			return {
				matchedRow: matched?.row ?? null,
				policyHash: matched?.hash ?? null,
				territory: configuredTerritory,
			};
		}
		const locationFree = locationFreeLookup(manifest, age);
		if (locationFree !== null) {
			return {
				matchedRow: V3_FALLBACK_TERRITORY,
				policyHash: locationFree,
				territory: null,
			};
		}
		return { matchedRow: null, policyHash: null, territory: null };
	};

	const resolveRow = (manifest: V3Manifest, query: V3InitQuery) => {
		const age = parseAgeParam(query.age ?? 'unknown');
		const cell = age === null ? null : manifestAgeCell(age, manifest.ageBounds);
		if (age === null || cell === null || !manifestValidAt(manifest, now())) {
			return null;
		}
		const { matchedRow, policyHash, territory } = lookupRowForTerritory(
			manifest,
			age
		);
		if (policyHash === null || !(policyHash in manifest.policies)) {
			return null;
		}
		return { cell, matchedRow, policyHash, territory };
	};

	/** The view the table gives; `null` when the table or wording can't answer. */
	const fromTable = async function fromTable(
		query: V3InitQuery
	): Promise<V2View | null> {
		let manifest: V3Manifest;
		try {
			manifest = await manifestFor();
		} catch (error) {
			// A 404 on the project's default /manifest means the project has no Inth
			// policies switched on. A 404 on a custom/CDN manifestUrl is a manifest
			// miss and falls back to hosted /init.
			if (
				isDefaultManifestEndpoint &&
				error instanceof ConsentRequestError &&
				error.status === 404
			) {
				throw error;
			}
			return null;
		}
		let row = resolveRow(manifest, query);
		if (row === null) {
			return null;
		}
		let wording: V3Wording;
		const initialRef = wordingRefForPolicy(manifest, row.policyHash);
		try {
			wording = await wordingFor(manifest, initialRef, query.lang);
		} catch (error) {
			// A 404 on /wording means the manifest named a wording set the server no
			// longer has: drop the cached manifest, refetch it, then fetch its wording.
			if (!(error instanceof ConsentRequestError) || error.status !== 404) {
				return null;
			}
			const prevSet = initialRef.templateSet;
			const prevLang = resolveWordingLanguage(initialRef, query.lang);
			deleteManifestCache(cache, cacheKey);
			try {
				manifest = await manifestFor(true);
			} catch (manifestError) {
				if (
					isDefaultManifestEndpoint &&
					manifestError instanceof ConsentRequestError &&
					manifestError.status === 404
				) {
					throw manifestError;
				}
				return null;
			}
			row = resolveRow(manifest, query);
			if (row === null) {
				return null;
			}
			const nextRef = wordingRefForPolicy(manifest, row.policyHash);
			const nextLang = resolveWordingLanguage(nextRef, query.lang);
			if (nextRef.templateSet === prevSet && nextLang === prevLang) {
				return null;
			}
			try {
				wording = await wordingFor(manifest, nextRef, query.lang);
			} catch {
				return null;
			}
		}
		const at = new Date(now()).toISOString();
		return {
			...initFromManifest(manifest, {
				matchedRow: row.matchedRow,
				policyHash: row.policyHash,
				resolution: localResolution(
					row.cell,
					row.territory,
					query.b ? 'unknown' : 'none',
					at
				),
				serverTime: at,
				wording,
			}),
			validUntil: manifest.validUntil,
		};
	};

	return {
		commands: hosted.commands,
		impressions: hosted.impressions,
		async init(query: V3InitQuery) {
			const local = await fromTable(query);
			return local ?? hosted.init(query);
		},
		invalidate() {
			inlineSnapshot = undefined;
			deleteManifestCache(cache, cacheKey);
		},
		setTerritory(territory: string | null | undefined) {
			territoryOverride = territory;
			hosted.setTerritory?.(territory);
		},
		state: hosted.state,
	};
};

/**
 * Manifest mode: `/init` answered on the server from the shared manifest
 * (with inline normalized wording, or `/v1/consent/wording` for older
 * manifests), falling back to hosted `/init` when the table or wording cannot
 * answer. `/state` and `/commands` go to the backend as in hosted mode.
 */
export const createManifestTransport = function createManifestTransport(
	options: ManifestTransportOptions
): V2Transport {
	return parsedManifestTransport(
		options.snapshot === undefined
			? options
			: { ...options, snapshot: parseV3Manifest(options.snapshot) }
	);
};
