/**
 * Manifest and offline modes for contract 2 (impl/sdk.md §3.10).
 *
 * The manifest is a pre-resolved table (api.md §3.4): the client looks up
 * the nearest territory containing the visitor's and the row for its age
 * cell; it runs no resolver. A site age range that widens to several cells
 * has no row, and that visitor uses hosted `/init`.
 *
 * - Manifest mode (`createManifestTransport`): the view is built from the
 *   manifest, cached until `validUntil`, with no context token. When the
 *   session asks for the same view again (before its first write, or once
 *   the token expires) `/v1/consent/context` gives the token, the bound
 *   resolution and the server's policy hash; when the table gives the same
 *   hash the view is rebuilt from the manifest, else from hosted `/init`
 *   with the same parameters. A manifest or context answer that isn't
 *   contract 2 goes to hosted `/init`, which negotiates the contract.
 * - Offline mode (`offlinePolicyFromManifest`): a bundled table in the
 *   same format, kept by the session and asked again for each age.
 */

import type { AgeInput } from '@inth/policy-packs/types';
import { ageCell } from '@inth/policy-packs/vocabulary';
import {
	encodeAgeParam,
	parseAgeParam,
	parseV2ContextResponse,
	parseV2Manifest,
	V2_FALLBACK_TERRITORY,
} from '@inth/sdk-schema/v2';
import type {
	V2InitOutput,
	V2InitQuery,
	V2Manifest,
	V2Resolution,
} from '@inth/sdk-schema/v2';

import { trimTrailingSlash, V1_ROUTES } from '../transports/v1/v1-routes';
import type { FetchLike, V2Transport, V2View } from './transport';
import { createV2Transport, TEST_CONTEXT_HEADER } from './transport';
import { V2RequestError } from './v2-request-error';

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
	manifest: V2Manifest,
	territory: string | null
): string[] {
	const chain: string[] = [];
	let current = territory ?? undefined;
	while (current !== undefined && !chain.includes(current)) {
		chain.push(current);
		current = manifest.territories[current]?.parent ?? isoParent(current);
	}
	return [...chain, V2_FALLBACK_TERRITORY];
};

/** Whether the table holds at `at` (api.md §3.4: from `issuedAt` until `validUntil`). */
const tableValidAt = (manifest: V2Manifest, at: number): boolean =>
	Date.parse(manifest.issuedAt) <= at && at <= Date.parse(manifest.validUntil);

/**
 * The policy hash the table gives a territory and age, or `null` when the
 * age spans several cells or no row holds.
 */
export const lookupManifest = function lookupManifest(
	manifest: V2Manifest,
	territory: string | null,
	age: AgeInput
): string | null {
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
			return row[2];
		}
	}
	return null;
};

/**
 * The policy hash every territory gets for an age, when they all get the
 * same one and the fallback row holds it; else `null`.
 */
const locationFreeLookup = function locationFreeLookup(
	manifest: V2Manifest,
	age: AgeInput
): string | null {
	const cell = manifestAgeCell(age, manifest.ageBounds);
	const rows = manifest.table.filter(([, rowCell]) => rowCell === cell);
	const hashes = new Set(rows.map(([, , hash]) => hash));
	const fallback = rows.some(
		([territory]) => territory === V2_FALLBACK_TERRITORY
	);
	return cell !== null && fallback && hashes.size === 1
		? ([...hashes][0] ?? null)
		: null;
};

/** The parts of an init body the manifest lacks. */
export interface ManifestView {
	policyHash: string;
	resolution: V2Resolution;
	context: V2InitOutput['context'];
	serverTime: string;
}

const bodyFromManifest = function bodyFromManifest(
	manifest: V2Manifest,
	view: Omit<ManifestView, 'context'>
): Omit<V2InitOutput, 'context'> {
	const policy = manifest.policies[view.policyHash];
	if (policy === undefined) {
		throw new RangeError(`The manifest has no policy ${view.policyHash}`);
	}
	return {
		ageBounds: manifest.ageBounds,
		artifact: manifest.artifact,
		envelopeInputs: manifest.envelopeInputs,
		policy,
		resolution: view.resolution,
		schema: 2,
		scriptRegistry: manifest.scriptRegistry,
		serverTime: view.serverTime,
		wording: manifest.wording,
	};
};

/**
 * An init body from a manifest row. Throws when the manifest holds no such
 * policy.
 */
export const initFromManifest = function initFromManifest(
	manifest: V2Manifest,
	view: ManifestView
): V2InitOutput {
	return { ...bodyFromManifest(manifest, view), context: view.context };
};

/** The resolution a client binds locally: the row's age cell, no place source. */
const localResolution = function localResolution(
	cell: string,
	territory: string | null,
	registration: V2Resolution['registration'],
	at: string
): V2Resolution {
	const input = parseAgeParam(cell) ?? 'unknown';
	return {
		age: { input, source: input === 'unknown' ? 'none' : 'site' },
		at,
		packs: [],
		place: { source: 'none', territory },
		registration,
	};
};

export interface OfflineManifestOptions {
	/** The visitor's territory, as the site knows it; `null` reads the fallback row. */
	territory: string | null;
	/** Wall clock for the table's validity (default `Date.now`). */
	now?: () => number;
}

/**
 * Offline mode: the policy a bundled table gives each `/init` query, for
 * `createConsentSession({ policy })`. The session asks again when the age
 * changes and holds every gate closed once the table's `validUntil`
 * passes. Offline sessions send nothing, so each view's context is a local
 * stand-in valid until `validUntil`.
 *
 * @throws {RangeError} From the returned function, when the table is not
 * valid at the time, the age spans several cells, or no row holds.
 */
export const offlinePolicyFromManifest = function offlinePolicyFromManifest(
	input: unknown,
	options: OfflineManifestOptions
): (query: V2InitQuery) => V2InitOutput {
	const manifest = parseV2Manifest(input);
	const now = options.now ?? Date.now;
	return (query) => {
		const at = now();
		if (!tableValidAt(manifest, at)) {
			throw new RangeError('The bundled manifest is not valid at this time');
		}
		const age = parseAgeParam(query.age ?? 'unknown');
		const cell = age === null ? null : manifestAgeCell(age, manifest.ageBounds);
		const policyHash =
			age === null ? null : lookupManifest(manifest, options.territory, age);
		if (cell === null || policyHash === null) {
			throw new RangeError('The bundled manifest has no row for this visitor');
		}
		const instant = new Date(at).toISOString();
		return initFromManifest(manifest, {
			context: {
				expiresAt: manifest.validUntil,
				issuedAt: instant,
				token: 'offline',
			},
			policyHash,
			resolution: localResolution(cell, options.territory, 'none', instant),
			serverTime: instant,
		});
	};
};

export interface ManifestTransportOptions {
	backendURL: string;
	fetch?: FetchLike;
	testContext?: string | null;
	headers?: Record<string, string>;
	/** Wall clock for the manifest's validity (default `Date.now`). */
	now?: () => number;
	/**
	 * The visitor's territory as the site knows it (from its server render,
	 * say). Without it the table answers only when every territory gets the
	 * same row for the visitor's age; otherwise hosted `/init` does.
	 */
	territory?: string | null;
	/**
	 * Manifests shared across transports by language, such as one per
	 * server process; each is read again once its `validUntil` passes.
	 */
	cache?: Map<string, V2Manifest>;
}

const queryString = (query: Record<string, string | undefined>): string =>
	new URLSearchParams(
		Object.entries(query)
			.filter((entry): entry is [string, string] => entry[1] !== undefined)
			.sort(([a], [b]) => (a < b ? -1 : 1))
	).toString();

/**
 * Manifest mode: `/init` answered from the shared manifest, with
 * `/v1/consent/context` only when the session asks for the same view again,
 * and hosted `/init` when the table can't answer, the server resolves
 * another policy, or either answer isn't contract 2. `/state` and
 * `/commands` go to the backend as in hosted mode.
 */
export const createManifestTransport = function createManifestTransport(
	options: ManifestTransportOptions
): V2Transport {
	const hosted = createV2Transport(options);
	const base = trimTrailingSlash(options.backendURL);
	const fetchImpl = options.fetch ?? (globalThis.fetch as unknown as FetchLike);
	const now = options.now ?? Date.now;
	const headers: Record<string, string> = { ...options.headers };
	if (options.testContext) {
		headers[TEST_CONTEXT_HEADER] = options.testContext;
	}
	const cache = options.cache ?? new Map<string, V2Manifest>();
	/** The parameters of the last view, and whether the table built it. */
	let last: { key: string; table: boolean } | null = null;

	const getJson = async function getJson(path: string): Promise<unknown> {
		const response = await fetchImpl(`${base}${path}`, {
			credentials: 'omit',
			headers,
			method: 'GET',
		});
		if (!response.ok) {
			throw new V2RequestError(response.status, 'request_failed');
		}
		return response.json();
	};

	const manifestFor = async function manifestFor(
		language: string | undefined
	): Promise<V2Manifest> {
		const key = `${base} ${language ?? ''}`;
		const cached = cache.get(key);
		if (cached && now() <= Date.parse(cached.validUntil)) {
			return cached;
		}
		const lang = queryString({ lang: language });
		const manifest = parseV2Manifest(
			await getJson(`${V1_ROUTES.manifest}${lang ? `?${lang}` : ''}`)
		);
		cache.set(key, manifest);
		return manifest;
	};

	/** The view the table gives, with no context token; `null` when it can't answer. */
	const fromTable = async function fromTable(
		query: V2InitQuery
	): Promise<V2View | null> {
		let manifest: V2Manifest;
		try {
			manifest = await manifestFor(query.lang);
		} catch {
			return null;
		}
		const age = parseAgeParam(query.age ?? 'unknown');
		const cell = age === null ? null : manifestAgeCell(age, manifest.ageBounds);
		if (age === null || cell === null || !tableValidAt(manifest, now())) {
			return null;
		}
		const territory = options.territory ?? null;
		const policyHash =
			options.territory === undefined
				? locationFreeLookup(manifest, age)
				: lookupManifest(manifest, territory, age);
		if (policyHash === null || !(policyHash in manifest.policies)) {
			return null;
		}
		const at = new Date(now()).toISOString();
		return {
			...bodyFromManifest(manifest, {
				policyHash,
				resolution: localResolution(
					cell,
					territory,
					query.b ? 'unknown' : 'none',
					at
				),
				serverTime: at,
			}),
			context: null,
			validUntil: manifest.validUntil,
		};
	};

	/** `/context`, then the manifest's view when it agrees, else hosted `/init`. */
	const withContext = async function withContext(
		query: V2InitQuery
	): Promise<V2View> {
		let manifest: V2Manifest;
		let context: ReturnType<typeof parseV2ContextResponse>;
		try {
			context = parseV2ContextResponse(
				await getJson(`${V1_ROUTES.context}?${queryString({ ...query })}`)
			);
			manifest = await manifestFor(query.lang);
		} catch {
			return hosted.init(query);
		}
		const age = parseAgeParam(query.age ?? 'unknown');
		const local =
			age === null
				? null
				: lookupManifest(manifest, context.resolution.place.territory, age);
		if (local === null || local !== context.policyHash) {
			return hosted.init(query);
		}
		return initFromManifest(manifest, {
			context: context.context,
			policyHash: local,
			resolution: context.resolution,
			serverTime: context.serverTime,
		});
	};

	return {
		commands: hosted.commands,
		async init(query: V2InitQuery) {
			const key = queryString({ ...query });
			if (last?.key === key && last.table) {
				return withContext(query);
			}
			const local = last?.key === key ? null : await fromTable(query);
			last = { key, table: local !== null };
			return local ?? hosted.init(query);
		},
		state: hosted.state,
	};
};
