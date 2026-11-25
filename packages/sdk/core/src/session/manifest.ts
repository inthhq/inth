/**
 * Manifest and offline modes for contract 2 (impl/sdk.md §3.10).
 *
 * The manifest is a pre-resolved table (api.md §3.4): the client looks up
 * the nearest territory containing the visitor's and the row for its age
 * cell; it runs no resolver. A site age range that widens to several cells
 * has no row, and that visitor uses hosted `/init`.
 *
 * - Manifest mode (`createManifestTransport`): the manifest is fetched once
 *   and cached until `validUntil`. `/v1/consent/context` gives the context
 *   token, the bound resolution and the server's policy hash; when the
 *   table gives the same hash the view is built from the manifest, else
 *   from hosted `/init` with the same parameters.
 * - Offline mode (`initFromManifest`): a bundled table in the same format,
 *   for a session with no backend.
 */

import { ageCell } from '@inth/policy-packs/compile';
import type { AgeInput } from '@inth/policy-packs/types';
import {
	encodeAgeParam,
	parseAgeParam,
	parseV2ContextResponse,
	parseV2Manifest,
	V2_FALLBACK_TERRITORY,
} from '@inth/sdk-schema/v2';
import type {
	V2ContextResponse,
	V2InitOutput,
	V2InitQuery,
	V2Manifest,
	V2Resolution,
} from '@inth/sdk-schema/v2';

import { trimTrailingSlash, V1_ROUTES } from '../transports/v1/paths';
import type { FetchLike, V2Transport } from './transport';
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

/** The territory and every territory containing it, nearest first. */
const containing = function containing(
	manifest: V2Manifest,
	territory: string | null
): string[] {
	const chain: string[] = [];
	let current = territory ?? undefined;
	while (current !== undefined && !chain.includes(current)) {
		chain.push(current);
		current = manifest.territories[current]?.parent;
	}
	return [...chain, V2_FALLBACK_TERRITORY];
};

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

/** The parts of an init body the manifest lacks. */
export interface ManifestView {
	policyHash: string;
	resolution: V2Resolution;
	context: V2InitOutput['context'];
	serverTime: string;
}

/**
 * An init body from a manifest row. Throws when the manifest holds no such
 * policy.
 */
export const initFromManifest = function initFromManifest(
	manifest: V2Manifest,
	view: ManifestView
): V2InitOutput {
	const policy = manifest.policies[view.policyHash];
	if (policy === undefined) {
		throw new RangeError(`The manifest has no policy ${view.policyHash}`);
	}
	return {
		ageBounds: manifest.ageBounds,
		artifact: manifest.artifact,
		context: view.context,
		envelopeInputs: manifest.envelopeInputs,
		policy,
		resolution: view.resolution,
		schema: 2,
		scriptRegistry: manifest.scriptRegistry,
		serverTime: view.serverTime,
		wording: manifest.wording,
	};
};

export interface OfflineManifestInput {
	/** The visitor's territory, as the site knows it; `null` reads the fallback row. */
	territory: string | null;
	age?: AgeInput;
	/** Resolution instant (default now); must lie inside the table's validity. */
	at?: number;
}

/**
 * Offline mode: the init body a bundled table gives, for
 * `createConsentSession({ policy })`. Offline sessions send nothing, so its
 * context is a local stand-in valid until `validUntil`.
 *
 * @throws {RangeError} When `at` is outside the table's validity, the age
 * spans several cells, or no row holds.
 */
export const offlineInitFromManifest = function offlineInitFromManifest(
	input: unknown,
	options: OfflineManifestInput
): V2InitOutput {
	const manifest = parseV2Manifest(input);
	const at = options.at ?? Date.now();
	if (
		at < Date.parse(manifest.issuedAt) ||
		at > Date.parse(manifest.validUntil)
	) {
		throw new RangeError('The bundled manifest is not valid at this time');
	}
	const age = options.age ?? 'unknown';
	const policyHash = lookupManifest(manifest, options.territory, age);
	if (policyHash === null) {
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
		resolution: {
			age: { input: age, source: age === 'unknown' ? 'none' : 'site' },
			at: instant,
			packs: [],
			place: { source: 'none', territory: options.territory },
			registration: 'none',
		},
		serverTime: instant,
	});
};

export interface ManifestTransportOptions {
	backendURL: string;
	fetch?: FetchLike;
	testContext?: string | null;
	headers?: Record<string, string>;
	/** Wall clock for the manifest's validity (default `Date.now`). */
	now?: () => number;
}

const queryString = (query: Record<string, string | undefined>): string =>
	new URLSearchParams(
		Object.entries(query).filter(
			(entry): entry is [string, string] => entry[1] !== undefined
		)
	).toString();

/**
 * Manifest mode: `/init` answered from the shared manifest and
 * `/v1/consent/context`, falling back to hosted `/init` when the table and
 * the server disagree or the age spans several cells. `/state` and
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
	let cached: { language: string | undefined; manifest: V2Manifest } | null =
		null;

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
		if (
			cached &&
			cached.language === language &&
			now() <= Date.parse(cached.manifest.validUntil)
		) {
			return cached.manifest;
		}
		const lang = queryString({ lang: language });
		const manifest = parseV2Manifest(
			await getJson(`${V1_ROUTES.manifest}${lang ? `?${lang}` : ''}`)
		);
		cached = { language, manifest };
		return manifest;
	};

	return {
		commands: hosted.commands,
		async init(query: V2InitQuery) {
			const [manifest, context] = await Promise.all([
				manifestFor(query.lang),
				getJson(`${V1_ROUTES.context}?${queryString({ ...query })}`).then(
					(body): V2ContextResponse => parseV2ContextResponse(body)
				),
			]);
			const age =
				query.age === undefined ? 'unknown' : parseAgeParam(query.age);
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
		},
		state: hosted.state,
	};
};
