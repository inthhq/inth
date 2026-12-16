/** Conditional reads of the public schema-3 table. Visitor resolution stays in the transport. */
import type { V3Manifest } from '@inth/sdk-schema/v3';
import { parseV3ManifestWire } from '@inth/sdk-schema/v3-wire';

import { boundedSet } from '../libs/bounded-map.model';
import { forbidsReuse } from '../libs/cache-directive.model';
import { deepFreeze } from '../libs/freeze-data.model';
import {
	identityHeaderOf,
	PUBLIC_REQUEST_HEADERS,
	RENDER_REQUEST_HEADER,
} from '../libs/identity-headers.model';
import { inthVersionHeaders } from '../libs/inth-version-header';
import {
	discardStoredManifest,
	manifestFillsFor,
	manifestValidAt,
	MAX_SERVER_MANIFEST_CACHE_ENTRIES,
	reusableManifestHeaders,
	storedManifest,
	writeManifestCache,
} from './server-cache';
import type { FetchLike } from './transport';

const publicManifestHeaders = new Set(PUBLIC_REQUEST_HEADERS);
publicManifestHeaders.add(RENDER_REQUEST_HEADER);
publicManifestHeaders.delete('if-none-match');
publicManifestHeaders.delete('referer');

/** Ask for JSON on server reads, preserving a caller's explicit media type. */
export const manifestRequestHeaders = (
	headers: Record<string, string>
): Record<string, string> =>
	Object.keys(headers).some((name) => name.toLowerCase() === 'accept')
		? headers
		: { accept: 'application/json', ...headers };

/** Keep plain reads addressable by URL. Never put private header values in a key. */
const serverManifestKey = function serverManifestKey(
	url: string,
	headers: Record<string, string>
): string | undefined {
	const names = Object.keys(headers);
	if (names.length === 0) {
		return url;
	}
	if (identityHeaderOf(names, publicManifestHeaders)) {
		return undefined;
	}
	const defaults = manifestRequestHeaders(inthVersionHeaders());
	const variant = [...new Headers(headers)].filter(
		([name, value]) => defaults[name] !== value
	);
	return variant.length ? `${url}\u0000${JSON.stringify(variant)}` : url;
};

interface ManifestRead {
	manifest: V3Manifest;
	age: string | null;
	cacheControl: string | null;
	shareable: boolean;
}

export interface ManifestFill {
	active: number;
	started: number;
	applied: number;
	stored?: ReturnType<typeof storedManifest>;
	result?: Promise<ManifestRead | undefined>;
}

type UpstreamResponse = Awaited<ReturnType<FetchLike>>;

interface ManifestRequest<R extends UpstreamResponse> {
	cache: Map<string, V3Manifest>;
	/** The public route also validates the full schema before retaining a body. */
	check?: (manifest: V3Manifest) => void;
	key: string;
	now: () => number;
	request: (etag: string | undefined) => Promise<R>;
}

/** A CDN may weaken the tag when compressing a 200, then send the strong tag on 304. */
const entityTag = (value: string | null | undefined) =>
	value && /^(?:W\/)?"[!#-~\u0080-\u00ff]*"$/u.test(value) ? value : undefined;

const validatedManifest = function validatedManifest(
	prior: ReturnType<typeof storedManifest>,
	current: V3Manifest | undefined,
	etag: string | undefined,
	now: number
): V3Manifest {
	const sent = prior?.meta?.etag;
	if (
		!sent ||
		!prior ||
		prior.manifest !== current ||
		sent.replace(/^W\//u, '') !== etag?.replace(/^W\//u, '') ||
		!manifestValidAt(prior.manifest, now)
	) {
		throw new Error('Consent manifest validation failed.');
	}
	return prior.manifest;
};

/** A 304 can omit Cache-Control. Age always starts with this response. */
const responseMetadata = function responseMetadata(
	{ headers }: UpstreamResponse,
	previous: string | undefined
) {
	const age = headers?.get('age') ?? null;
	const etag = entityTag(headers?.get('etag'));
	const cacheControl = headers?.get('cache-control') ?? previous ?? null;
	const storable =
		!forbidsReuse(cacheControl) &&
		reusableManifestHeaders(headers, publicManifestHeaders);
	const shareable =
		storable && /(?:^|,)\s*public\s*(?:,|$)/iu.test(cacheControl ?? '');
	return {
		age,
		cacheControl:
			storable || forbidsReuse(cacheControl)
				? cacheControl
				: 'private, no-store',
		etag,
		shareable,
		storable,
	};
};

const fetchManifest = async function fetchManifest<R extends UpstreamResponse>(
	{ cache, check, key, now, request }: ManifestRequest<R>,
	claim: () => ManifestFill | undefined
): Promise<ManifestRead | { error: R }> {
	const observed = storedManifest(cache, key);
	const discard = (validation = false) => {
		// A 304 for a replaced body says nothing about its replacement.
		if (
			validation &&
			observed?.manifest !== storedManifest(cache, key)?.manifest
		) {
			return;
		}
		// Withdraw an earlier concurrent write too, unless this read was evicted.
		discardStoredManifest(cache, key, claim()?.stored ?? observed);
	};
	const prior =
		observed && manifestValidAt(observed.manifest, now())
			? observed
			: undefined;
	const validator = prior?.meta?.etag;
	const response = await request(validator);
	const unchanged = response.status === 304;
	if (!unchanged && !response.ok) {
		if (response.status === 404) {
			discard();
		}
		return { error: response };
	}
	const { age, cacheControl, etag, shareable, storable } = responseMetadata(
		response,
		unchanged ? prior?.meta?.cacheControl : undefined
	);
	let manifest: V3Manifest;
	try {
		manifest = unchanged
			? validatedManifest(
					prior,
					storedManifest(cache, key)?.manifest,
					etag,
					now()
				)
			: parseV3ManifestWire(await response.json());
		check?.(manifest);
	} catch (error) {
		discard(unchanged);
		throw error;
	}
	if (!storable) {
		discard();
		return { age, cacheControl, manifest, shareable: false };
	}
	const fill = claim();
	if (fill) {
		deepFreeze(manifest);
		writeManifestCache(cache, key, manifest, {
			age,
			cacheControl,
			etag: shareable ? etag : undefined,
			now: now(),
		});
		if (fill.active > 1) {
			fill.stored = storedManifest(cache, key);
		}
	}
	return { age, cacheControl, manifest, shareable };
};

const publicResult = async function publicResult(
	result: Promise<ManifestRead | { error: UpstreamResponse }>,
	current: () => boolean
) {
	try {
		const read = await result;
		return 'manifest' in read && read.shareable && current() ? read : undefined;
	} catch {
		// The caller that made the request handles its failure.
		return undefined;
	}
};

/** Share only a completed public answer. Each caller owns its error response. */
export const readServerManifest = async function readServerManifest<
	R extends UpstreamResponse,
>(input: ManifestRequest<R>): Promise<ManifestRead | { error: R }> {
	const { cache, key, now } = input;
	const fills = manifestFillsFor(cache);
	const pending = fills.get(key)?.result;
	if (pending) {
		const joined = await pending;
		if (joined && manifestValidAt(joined.manifest, now())) {
			return joined;
		}
	}
	// Concurrent Worker reads run independently. Only a response that updates
	// or withdraws the table supersedes an earlier read. An outage does neither.
	const fill: ManifestFill = fills.get(key) ?? {
		active: 0,
		applied: 0,
		started: 0,
	};
	boundedSet(fills, key, fill, MAX_SERVER_MANIFEST_CACHE_ENTRIES);
	fill.active += 1;
	fill.started += 1;
	const order = fill.started;
	const current = () => fills.get(key) === fill && order >= fill.applied;
	const result = fetchManifest(input, () => {
		if (!current()) {
			return undefined;
		}
		fill.applied = order;
		return fill;
	});
	// A Worker cannot depend on I/O owned by a different incoming request.
	// Track response order there, but never retain the promise.
	if (
		globalThis.navigator?.userAgent !== 'Cloudflare-Workers' &&
		!('WebSocketPair' in globalThis)
	) {
		fill.result = publicResult(result, current);
	}
	try {
		return await result;
	} finally {
		fill.active -= 1;
		if (fill.active === 0 && fills.get(key) === fill) {
			fills.delete(key);
		} else if (order === fill.started) {
			delete fill.result;
		}
	}
};

/** The browser entry omits the server request path entirely. */
export const serverManifest = {
	headers: manifestRequestHeaders,
	key: serverManifestKey,
	read: readServerManifest,
};
