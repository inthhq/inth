/**
 * A contract-2 manifest (api.md §3.4) built from the conformance `/init`
 * fixtures: one row per place, valid for a day from `now`. The mock
 * backend serves it in manifest mode and the page bundles it for offline
 * mode.
 */
import { v2InitFor } from '@inth/conformance/fixtures/v2-envelopes';
import type { V2Place } from '@inth/conformance/fixtures/v2-envelopes';
import type { V2Manifest } from '@inth/sdk-schema/v2';

const PLACES: readonly Exclude<V2Place, 'joint'>[] = ['DE', 'GB', 'US-CA'];
const DAY_MS = 24 * 60 * 60 * 1000;

export const sandboxManifest = function sandboxManifest(
	now = Date.now()
): V2Manifest {
	const inits = PLACES.map((place) => v2InitFor(place));
	// DE lists every service; the other places use a subset of them.
	const [de] = inits;
	if (!de) {
		throw new Error('No DE fixture');
	}
	return {
		ageBounds: [],
		artifact: de.artifact,
		contextIssuer: '/v1/consent/context',
		envelopeInputs: de.envelopeInputs,
		issuedAt: new Date(now - 60_000).toISOString(),
		policies: Object.fromEntries(
			inits.map((init) => [init.policy.hash, init.policy])
		),
		schema: 2,
		table: inits.map((init) => [
			init.policy.coverage.territory ?? '',
			'unknown',
			init.policy.hash,
		]),
		territories: Object.fromEntries(PLACES.map((place) => [place, {}])),
		validUntil: new Date(now + DAY_MS).toISOString(),
		wording: de.wording,
	};
};
